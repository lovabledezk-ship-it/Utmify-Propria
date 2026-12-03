'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const {upsertOrder}=require('./orders');
const {extractId}=require('./parsers');
const {ctx}=require('./metrics');
const keys=['utm_source','utm_campaign','utm_medium','utm_content','utm_term'];
const slugPattern=/^[a-f0-9]{24}$/;
const codePattern=/^TF-[A-F0-9]{16}$/;
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(v,n=250)=>typeof v==='string'?v.trim().slice(0,n):'';
const phoneOf=v=>{const p=clean(v,40).replace(/[\s()+.-]/g,'');if(!/^[1-9]\d{7,14}$/.test(p))bad('Informe o número com DDI e DDD, somente números.');return p;};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function tracking(link,query){
 return Object.fromEntries(keys.map(k=>{const v=clean(query?.get(k));return [k,(v&&!/\{\{|\}\}/.test(v)?v:clean(link[k]))||(k==='utm_source'?'whatsapp':null)];}));
}
function redirectUrl(phone,message,code){
 if(!codePattern.test(code))bad('Código inválido');
 const u=new URL('https://wa.me/'+phoneOf(phone));u.searchParams.set('text',clean(message,500)+'\n\nCódigo de atendimento: '+code);return u.href;
}
function seal(data,secret){
 if(!secret||secret.length<20)bad('Rastreamento temporariamente indisponível.',503);
 const p=Buffer.from(JSON.stringify(data)).toString('base64url');
 return p+'.'+crypto.createHmac('sha256',secret).update('trackfy-x1:'+p).digest('base64url');
}
function unseal(token,secret,slug){
 if(typeof token!=='string'||token.length>5000||!secret)bad('Link inválido.');
 const [p,s,...rest]=token.split('.');
 if(!p||!s||rest.length)bad('Link inválido.');
 const mac=crypto.createHmac('sha256',secret).update('trackfy-x1:'+p).digest();
 const got=Buffer.from(s,'base64url');if(got.length!==mac.length||!crypto.timingSafeEqual(got,mac))bad('Link inválido.');
 let d;try{d=JSON.parse(Buffer.from(p,'base64url').toString('utf8'));}catch{bad('Link inválido.');}
 if(d.slug!==slug||!codePattern.test(d.code)||!Number.isSafeInteger(d.exp)||d.exp<Date.now())bad('Link expirado. Abra o link original novamente.');
 return d;
}
const linkBySlug=slug=>db.prepare('SELECT * FROM trackfy.x1_links WHERE slug=? AND active=true').get(slug);
const statusSql="CASE WHEN o.status='approved' THEN 'sold' WHEN o.status='pending' THEN 'payment_pending' WHEN o.status IN ('refunded','chargeback','refused') THEN o.status ELSE x.stage END";
function register(route,send){
 route('GET','/api/x1/links',async(req,res,{user})=>{
  const rows=await db.prepare('SELECT slug,name,phone,message,utm_source,utm_campaign,utm_medium,utm_content,utm_term,active,created_at FROM trackfy.x1_links WHERE user_id=? ORDER BY created_at DESC').all(user.id);
  send(res,200,{links:rows});
 });
 route('POST','/api/x1/links',async(req,res,{user,body})=>{
  const name=clean(body.name,100),phone=phoneOf(body.phone),message=clean(body.message,500)||'Olá! Tenho interesse, gostaria de saber mais.';
  if(!name)bad('Informe um nome para o link.');
  const slug=crypto.randomBytes(12).toString('hex'),t=tracking(body);
  await db.prepare('INSERT INTO trackfy.x1_links (slug,user_id,name,phone,message,utm_source,utm_campaign,utm_medium,utm_content,utm_term,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(slug,user.id,name,phone,message,...keys.map(k=>t[k]),new Date().toISOString());
  send(res,201,{ok:true,slug});
 });
 route('PUT','/api/x1/links/:slug',async(req,res,{user,params,body})=>{
  if(!slugPattern.test(params.slug)||typeof body.active!=='boolean')bad('Link inválido.');
  const r=await db.prepare('UPDATE trackfy.x1_links SET active=? WHERE slug=? AND user_id=?').run(body.active,params.slug,user.id);
  if(!r.changes)bad('Link não encontrado.',404);send(res,200,{ok:true});
 });
 // Public landing: previews and crawlers that only perform GET are not counted.
 route('GET','/api/x1/go/:slug',async(req,res,{params,query})=>{
  if(!slugPattern.test(params.slug))bad('Link não encontrado.',404);
  const l=await linkBySlug(params.slug);if(!l)bad('Link indisponível.',404);
  const t=tracking(l,query),code='TF-'+crypto.randomBytes(8).toString('hex').toUpperCase();
  const token=seal({slug:l.slug,code,exp:Date.now()+3600000,t},process.env.CRON_SECRET);
  const page='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Continuar no WhatsApp</title><style>body{margin:0;background:#0b1019;color:#eef2f7;font:16px system-ui;display:grid;min-height:100vh;place-items:center}main{padding:32px;max-width:390px;text-align:center}h1{font-size:26px}p{color:#aeb8c8;line-height:1.5}button{border:0;border-radius:12px;padding:16px 24px;background:#25d366;color:#082414;font:700 16px system-ui;cursor:pointer;width:100%}small{color:#8994a8;display:block;margin-top:20px}</style></head><body><main><h1>Atendimento no WhatsApp</h1><p>Continue para conversar com a equipe. Um código de atendimento será incluído na mensagem para identificar a origem do seu contato.</p><form method="post" action="/api/x1/go/'+l.slug+'"><input type="hidden" name="ticket" value="'+esc(token)+'"><button type="submit">Abrir WhatsApp</button></form><small>Rastreamento por Trackfy. Nenhuma conversa é lida por este link.</small></main></body></html>';
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://wa.me https://*.whatsapp.com; frame-ancestors 'none'; base-uri 'none'"});res.end(page);
 },{auth:false});
 route('POST','/api/x1/go/:slug',async(req,res,{params,body})=>{
  if(!slugPattern.test(params.slug))bad('Link inválido.',404);
  const d=unseal(body.ticket,process.env.CRON_SECRET,params.slug),l=await linkBySlug(params.slug);if(!l)bad('Link indisponível.',404);
  const now=new Date().toISOString();
  await db.prepare("INSERT INTO trackfy.x1_leads (code,user_id,link_slug,utm_source,utm_campaign,utm_medium,utm_content,utm_term,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING").run(d.code,l.user_id,l.slug,...keys.map(k=>d.t?.[k]||null),now,now);
  res.writeHead(303,{Location:redirectUrl(l.phone,l.message,d.code),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();
 },{auth:false});
 route('GET','/api/x1/report',async(req,res,{user,query})=>{
  const today=new Date(Date.now()-10800000).toISOString().slice(0,10),from=query.get('from')||today,to=query.get('to')||today;
  const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  if(!valid(from)||!valid(to)||from>to||Date.parse(to)-Date.parse(from)>366*86400000)bad('Período inválido.');
  const c=await ctx(user.id,from,to),p=[user.id,c.startISO,c.endISO];
  const rows=await db.prepare("SELECT l.slug,l.name,l.active,COUNT(x.code) AS clicks,COUNT(x.code) FILTER (WHERE x.stage <> 'clicked' OR x.order_id IS NOT NULL) AS confirmed,COUNT(x.code) FILTER (WHERE o.status='approved') AS sold,COALESCE(SUM(o.amount) FILTER (WHERE o.status='approved'),0) AS revenue,COUNT(x.code) FILTER (WHERE o.status='pending') AS pending FROM trackfy.x1_links l LEFT JOIN trackfy.x1_leads x ON x.link_slug=l.slug AND x.user_id=l.user_id AND x.created_at>=? AND x.created_at<? LEFT JOIN orders o ON o.id=x.order_id AND o.user_id=l.user_id WHERE l.user_id=? GROUP BY l.slug,l.name,l.active ORDER BY l.name").all(c.startISO,c.endISO,user.id);
  const q=clean(query.get('q'),100),stage=clean(query.get('stage'),30),page=Math.max(1,Math.min(10000,Math.floor(Number(query.get('page'))||1)));
  const args=[...p],w=['x.user_id=?','x.created_at>=?','x.created_at<?'];
  // A known code may be looked up regardless of the selected period.
  if(codePattern.test(q.toUpperCase())){w.splice(1,2,'x.code=?');args.splice(1,2,q.toUpperCase());}
  else if(q){w.push("(x.code ILIKE ? OR COALESCE(x.alias,'') ILIKE ? OR l.name ILIKE ? OR COALESCE(x.utm_campaign,'') ILIKE ?)");args.push(...Array(4).fill('%'+q+'%'));}
  if(['clicked','confirmed','negotiating','lost','sold','payment_pending','refunded','chargeback','refused'].includes(stage)){w.push('('+statusSql+')=?');args.push(stage);}
  const join=' FROM trackfy.x1_leads x JOIN trackfy.x1_links l ON l.slug=x.link_slug AND l.user_id=x.user_id LEFT JOIN orders o ON o.id=x.order_id AND o.user_id=x.user_id WHERE '+w.join(' AND ');
  const total=(await db.prepare('SELECT COUNT(*) AS n'+join).get(...args)).n;
  const leads=await db.prepare('SELECT x.code,x.alias,x.stage,x.created_at,x.updated_at,x.utm_source,x.utm_campaign,x.utm_medium,x.utm_content,x.utm_term,x.order_id,l.name AS link_name,o.external_id,o.platform,o.status AS order_status,o.amount AS order_amount,'+statusSql+' AS status'+join+' ORDER BY x.created_at DESC LIMIT 50 OFFSET ?').all(...args,(page-1)*50);
  const summary=rows.reduce((s,r)=>{for(const k of Object.keys(s))s[k]+=Number(r[k]||0);return s;},{clicks:0,confirmed:0,sold:0,revenue:0,pending:0});
  send(res,200,{summary,links:rows,leads,total,page,pages:Math.max(1,Math.ceil(total/50))});
 });
 route('PUT','/api/x1/leads/:code',async(req,res,{user,params,body})=>{
  const code=params.code.toUpperCase();if(!codePattern.test(code)||!['clicked','confirmed','negotiating','lost'].includes(body.stage))bad('Etapa inválida.');
  await tx(async()=>{
   await lock('x1:'+code);
   const x=await db.prepare('SELECT order_id FROM trackfy.x1_leads WHERE code=? AND user_id=?').get(code,user.id);if(!x)bad('Atendimento não encontrado.',404);
   if(x.order_id)bad('O status é determinado pelo pedido vinculado.');
   await db.prepare('UPDATE trackfy.x1_leads SET stage=?,alias=?,updated_at=? WHERE code=? AND user_id=?').run(body.stage,clean(body.alias,100)||null,new Date().toISOString(),code,user.id);
  });send(res,200,{ok:true});
 });
 route('POST','/api/x1/leads/:code/sale',async(req,res,{user,params,body})=>{
  const code=params.code.toUpperCase();if(!codePattern.test(code))bad('Código inválido.');
  const result=await tx(async()=>{
   await lock('x1-payment-user:'+user.id);
   await lock('x1:'+code);
   const x=await db.prepare('SELECT * FROM trackfy.x1_leads WHERE code=? AND user_id=?').get(code,user.id);
   if(!x)bad('Atendimento não encontrado.',404);
   if(x.order_id)return {order_id:x.order_id,already_linked:true};
   let order;
   if(body.mode==='existing'){
    const platform=clean(body.platform,64).toLowerCase(),external=clean(body.external_id,200);
    if(!platform||!external)bad('Informe a plataforma e o identificador do pedido.');
    order=await db.prepare('SELECT * FROM orders WHERE user_id=? AND platform=? AND external_id=? FOR UPDATE').get(user.id,platform,external);
    if(!order)bad('Pedido não encontrado. Confira na aba Vendas.',404);
    const linked=await db.prepare('SELECT code FROM trackfy.x1_leads WHERE order_id=?').get(order.id);
    if(linked)bad('Este pedido já está vinculado a outro atendimento.',409);
    await db.prepare("UPDATE orders SET utm_source=COALESCE(NULLIF(utm_source,''),?),utm_campaign=COALESCE(NULLIF(utm_campaign,''),?),utm_medium=COALESCE(NULLIF(utm_medium,''),?),utm_content=COALESCE(NULLIF(utm_content,''),?),utm_term=COALESCE(NULLIF(utm_term,''),?),campaign_id=COALESCE(NULLIF(campaign_id,''),?),adset_id=COALESCE(NULLIF(adset_id,''),?),ad_id=COALESCE(NULLIF(ad_id,''),?) WHERE id=? AND user_id=?").run(...keys.map(k=>x[k]),extractId(x.utm_campaign),extractId(x.utm_medium),extractId(x.utm_content),order.id,user.id);
   }else if(body.mode==='manual'){
    const product=clean(body.product_name,200),amount=body.amount_cents,fee=body.gateway_fee_cents??0;
    if(body.confirmed!==true||!product||!Number.isSafeInteger(amount)||amount<1||amount>100000000||!Number.isSafeInteger(fee)||fee<0||fee>amount||!['pix','credit_card','boleto','other'].includes(body.payment_method))bad('Informe uma venda paga, produto, valor e forma de pagamento válidos.');
    const now=new Date().toISOString();
    // One stable sale ID per lead. No CAPI is fired by this manual route.
    const r=await upsertOrder(user.id,'whatsapp_x1',{external_id:code,status:'approved',payment_method:body.payment_method,amount,gateway_fee:fee,product_name:product,customer_name:x.alias||null,created_at:now,approved_at:now,...Object.fromEntries(keys.map(k=>[k,x[k]]))});
    order=r.order;
   }else bad('Selecione o tipo de registro.');
   await db.prepare("UPDATE trackfy.x1_leads SET order_id=?,payment_match='manual',stage='confirmed',updated_at=? WHERE code=? AND user_id=?").run(order.id,new Date().toISOString(),code,user.id);
   return {order_id:order.id};
  });send(res,200,{ok:true,...result});
 });
}
module.exports={register,tracking,phoneOf,redirectUrl,seal,unseal};
