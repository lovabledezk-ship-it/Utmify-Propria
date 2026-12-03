'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const {ctx}=require('./metrics');
const {phoneOf}=require('./x1');
const idRe=/^[a-f0-9]{24}$/;
const leadRe=/^TF-[A-F0-9]{16}$/;
const digits=/^\d{5,30}$/;
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(v,n=250)=>typeof v==='string'?v.trim().slice(0,n):'';
function root(){const s=process.env.CRON_SECRET;if(!s||s.length<20)bad('Integração temporariamente indisponível.',503);return s;}
function key(secret){return crypto.createHmac('sha256',secret).update('trackfy:whatsapp:encryption:v1').digest();}
function encrypt(value,secret,id){
 const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key(secret),iv);c.setAAD(Buffer.from(id));
 return [iv,c.update(value,'utf8'),c.final(),c.getAuthTag()].map(b=>b.toString('base64url')).join('.');
}
function decrypt(value,secret,id){
 const [iv,a,b,tag]=value.split('.').map(x=>Buffer.from(x,'base64url'));
 const d=crypto.createDecipheriv('aes-256-gcm',key(secret),iv);d.setAAD(Buffer.from(id));d.setAuthTag(tag);
 return Buffer.concat([d.update(Buffer.concat([a,b])),d.final()]).toString('utf8');
}
function verifyToken(id,secret){return crypto.createHmac('sha256',secret).update('trackfy:whatsapp:verify:'+id).digest('hex');}
function eq(a,b){if(typeof a!=='string'||typeof b!=='string')return false;return crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());}
function validSignature(raw,signature,appSecret){
 return Buffer.isBuffer(raw)&&typeof signature==='string'&&/^sha256=[0-9a-f]{64}$/i.test(signature)&&eq(signature.toLowerCase(),'sha256='+crypto.createHmac('sha256',appSecret).update(raw).digest('hex'));
}
function parseMessages(body,phoneId,now=new Date()){
 if(body?.object!=='whatsapp_business_account'||!Array.isArray(body.entry))return [];
 const out=[];
 for(const e of body.entry){if(!Array.isArray(e?.changes))continue;for(const c of e.changes){
  if(c?.field!=='messages'||String(c.value?.metadata?.phone_number_id)!==phoneId||!Array.isArray(c.value?.messages))continue;
  const contacts=Array.isArray(c.value.contacts)?c.value.contacts:[];
  for(const m of c.value.messages){
   const id=clean(m?.id,400),contact=clean(m?.from||m?.from_user_id,150),kind=clean(m?.type,40);
   if(!id||!contact||!kind||kind==='reaction'||kind==='system'||kind==='unsupported')continue;
   const ts=Number(m.timestamp),date=new Date(ts*1000);
   if(!Number.isSafeInteger(ts)||ts<=0||!Number.isFinite(date.getTime())||date.getTime()>now.getTime()+300000)continue;
   const r=m.referral||{},sourceType=['ad','post'].includes(r.source_type)?r.source_type:null;
   const src=sourceType&&digits.test(String(r.source_id||''))?String(r.source_id):null;
   const click=sourceType==='ad'?clean(r.ctwa_clid,500)||null:null;
   const profile=contacts.find(p=>p.wa_id===contact||p.user_id===contact);
   let preview=null;
   if(kind==='text')preview=clean(m.text?.body,500)||null;
   else if(kind==='button')preview=clean(m.button?.text,500)||null;
   else if(kind==='interactive')preview=clean(m.interactive?.button_reply?.title||m.interactive?.list_reply?.title,500)||null;
   else if(['image','video','document'].includes(kind))preview=clean(m[kind]?.caption,500)||null;
   out.push({id,contact,kind,at:date.toISOString(),alias:clean(profile?.profile?.name,100)||null,sourceType,src,click,preview});
  }
 }}
 return out.sort((a,b)=>a.at.localeCompare(b.at));
}
async function capture(conn,events){
 let n=0;
 for(const e of events){
  const done=await tx(async()=>{
   await lock('wa-msg:'+conn.id+':'+e.id);await lock('wa-contact:'+conn.id+':'+e.contact);
   if(await db.prepare('SELECT 1 FROM trackfy.wa_events WHERE connection_id=? AND message_id=?').get(conn.id,e.id))return false;
   // Check permission again inside the write transaction.
   const active=await db.prepare('SELECT enabled,save_preview FROM trackfy.wa_connections WHERE id=? AND user_id=? FOR SHARE').get(conn.id,conn.user_id);
   if(!active?.enabled)return false;
   let lead=e.click?await db.prepare('SELECT * FROM trackfy.x1_leads WHERE wa_connection_id=? AND wa_contact_id=? AND wa_click_id=?').get(conn.id,e.contact,e.click):null;
   const recent=lead||await db.prepare('SELECT x.*,o.status AS order_status FROM trackfy.x1_leads x LEFT JOIN orders o ON o.id=x.order_id AND o.user_id=x.user_id WHERE x.wa_connection_id=? AND x.wa_contact_id=? AND x.created_at<=? ORDER BY x.created_at DESC LIMIT 1').get(conn.id,e.contact,e.at);
   if(!lead&&recent){
    const freshClick=e.click&&e.click!==recent.wa_click_id;
    const freshSource=e.src&&(recent.wa_source_id!==e.src||recent.order_id||recent.stage==='lost');
    if(!freshClick&&!freshSource)lead=recent;
   }
   if(!lead){
    const code='TF-'+crypto.randomBytes(8).toString('hex').toUpperCase();
    const ad=e.sourceType==='ad'&&e.src?await db.prepare("SELECT e.id,e.name,e.campaign_id,e.adset_id,c.name AS campaign_name,s.name AS adset_name FROM entities e LEFT JOIN entities c ON c.user_id=e.user_id AND c.id=e.campaign_id LEFT JOIN entities s ON s.user_id=e.user_id AND s.id=e.adset_id WHERE e.user_id=? AND e.id=? AND e.level='ad'").get(conn.user_id,e.src):null;
    const named=(name,id)=>id?(name||'')+'|'+id:null;
    await db.prepare("INSERT INTO trackfy.x1_leads (code,user_id,link_slug,stage,alias,utm_source,utm_campaign,utm_medium,utm_content,created_at,updated_at,wa_connection_id,wa_contact_id,wa_source_type,wa_source_id,wa_click_id,wa_last_message_at) VALUES (?,?,?,'confirmed',?,?,?,?,?,?,?,?,?,?,?,?,?)").run(code,conn.user_id,conn.id,e.alias,e.sourceType==='ad'?'meta_ads':e.sourceType==='post'?'meta_post':'whatsapp',named(ad?.campaign_name,ad?.campaign_id),named(ad?.adset_name,ad?.adset_id),e.sourceType==='ad'?named(ad?.name,e.src):null,e.at,new Date().toISOString(),conn.id,e.contact,e.sourceType,e.src,e.click,e.at);
    lead={code};
   }
   await db.prepare('INSERT INTO trackfy.wa_events(connection_id,message_id,lead_code,event_at,kind,preview,received_at) VALUES(?,?,?,?,?,?,?)').run(conn.id,e.id,lead.code,e.at,e.kind,active.save_preview?e.preview:null,new Date().toISOString());
   await db.prepare('UPDATE trackfy.x1_leads SET wa_message_count=wa_message_count+1,wa_last_message_at=GREATEST(wa_last_message_at,?),updated_at=?,alias=COALESCE(alias,?) WHERE code=? AND user_id=?').run(e.at,new Date().toISOString(),e.alias,lead.code,conn.user_id);
   return true;
  });if(done)n++;
 }
 if(n)await db.prepare('UPDATE trackfy.wa_connections SET last_event_at=? WHERE id=?').run(new Date().toISOString(),conn.id);
 return n;
}
const publicFields='id,label,phone,phone_number_id,enabled,save_preview,verified_at,last_event_at,created_at,app_ref,waba_id';
const statusSql="CASE WHEN o.status='approved' THEN 'sold' WHEN o.status='pending' THEN 'payment_pending' WHEN o.status IN ('refunded','chargeback','refused') THEN o.status ELSE x.stage END";
function register(route,send){
 route('GET','/api/wa/connections',async(req,res,{user})=>{
  const rows=await db.prepare('SELECT '+publicFields+' FROM trackfy.wa_connections WHERE user_id=? ORDER BY created_at DESC').all(user.id);
  send(res,200,{connections:rows.map(c=>c.app_ref?c:({...c,verify_token:verifyToken(c.id,root()),callback_path:'/api/wa/webhook/'+c.id}))});
 });
 route('POST','/api/wa/connections',async(req,res,{user,body})=>{
  if(user.role!=='admin')bad('Conecte seu número pela autorização oficial da Meta.',403);
  const label=clean(body.label,100),phone=phoneOf(body.phone),phoneId=clean(body.phone_number_id,30),secret=clean(body.app_secret,256);
  if(!label||!digits.test(phoneId)||secret.length<16)bad('Informe nome, telefone, ID do número e App Secret da Meta.');
  const id=crypto.randomBytes(12).toString('hex'),now=new Date().toISOString();
  await tx(async()=>{
   await lock('wa-phone:'+phoneId);
   if(await db.prepare('SELECT 1 FROM trackfy.wa_connections WHERE phone_number_id=?').get(phoneId))bad('Este ID de número já está cadastrado.',409);
   await db.prepare("INSERT INTO trackfy.x1_links (slug,user_id,name,phone,message,active,created_at) VALUES (?,?,?,?,'Integração nativa WhatsApp',false,?)").run(id,user.id,label,phone,now);
   await db.prepare('INSERT INTO trackfy.wa_connections (id,user_id,phone_number_id,label,phone,secret_cipher,save_preview,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,user.id,phoneId,label,phone,encrypt(secret,root(),id),body.save_preview===true,now);
  });send(res,201,{ok:true,id});
 });
 route('PUT','/api/wa/connections/:id',async(req,res,{user,params,body})=>{
  if(!idRe.test(params.id))bad('Conexão inválida.',404);
  const sets=[],values=[];
  if(typeof body.enabled==='boolean'){sets.push('enabled=?');values.push(body.enabled);}
  if(typeof body.save_preview==='boolean'){sets.push('save_preview=?');values.push(body.save_preview);}
  if(typeof body.app_secret==='string'&&body.app_secret.trim()){const existing=await db.prepare('SELECT app_ref FROM trackfy.wa_connections WHERE id=? AND user_id=?').get(params.id,user.id);if(existing?.app_ref)bad('Atualize a chave no aplicativo Meta central.');const s=clean(body.app_secret,256);if(s.length<16)bad('App Secret inválido.');sets.push('secret_cipher=?','verified_at=NULL','last_event_at=NULL');values.push(encrypt(s,root(),params.id));}
  if(!sets.length)bad('Nenhuma alteração.');
  const r=await db.prepare('UPDATE trackfy.wa_connections SET '+sets.join(',')+' WHERE id=? AND user_id=?').run(...values,params.id,user.id);
  if(!r.changes)bad('Conexão não encontrada.',404);
  send(res,200,{ok:true});
 });
 route('GET','/api/wa/webhook/:id',async(req,res,{params,query})=>{
  if(!idRe.test(params.id))bad('Conexão não encontrada.',404);
  const conn=await db.prepare('SELECT id,enabled FROM trackfy.wa_connections WHERE id=? AND app_ref IS NULL').get(params.id);
  if(!conn||!conn.enabled)bad('Conexão indisponível.',404);
  const challenge=query.get('hub.challenge');
  if(query.get('hub.mode')!=='subscribe'||!challenge||challenge.length>500||!eq(query.get('hub.verify_token'),verifyToken(conn.id,root())))bad('Verificação inválida.',403);
  await db.prepare('UPDATE trackfy.wa_connections SET verified_at=? WHERE id=?').run(new Date().toISOString(),conn.id);
  send(res,200,challenge);
 },{auth:false});
 route('POST','/api/wa/webhook/:id',async(req,res,{params,body})=>{
  if(!idRe.test(params.id))bad('Conexão não encontrada.',404);
  const conn=await db.prepare('SELECT * FROM trackfy.wa_connections WHERE id=?').get(params.id);
  if(!conn||conn.app_ref)bad('Conexão não encontrada.',404);
  const secret=decrypt(conn.secret_cipher,root(),conn.id);
  if(!validSignature(body,req.headers['x-hub-signature-256'],secret))bad('Assinatura inválida.',403);
  let data;try{data=JSON.parse(body.toString('utf8'));}catch{bad('JSON inválido.');}
  if(conn.enabled)await capture(conn,parseMessages(data,conn.phone_number_id));
  send(res,200,{ok:true});
 },{auth:false,raw:true});
 route('GET','/api/wa/report',async(req,res,{user,query})=>{
  const today=new Date(Date.now()-10800000).toISOString().slice(0,10),from=query.get('from')||today,to=query.get('to')||today;
  const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  if(!valid(from)||!valid(to)||from>to||Date.parse(to)-Date.parse(from)>366*86400000)bad('Período inválido.');
  const c=await ctx(user.id,from,to,{products:false}),p=[user.id,c.startISO,c.endISO];
  const connection=clean(query.get('connection'),24);if(connection&&!idRe.test(connection))bad('Número inválido.');
  const connectionFilter=connection?' AND x.wa_connection_id=?':'';const params=connection?[...p,connection]:p;
  const join=' FROM trackfy.x1_leads x JOIN trackfy.wa_connections w ON w.id=x.wa_connection_id AND w.user_id=x.user_id LEFT JOIN orders o ON o.id=x.order_id AND o.user_id=x.user_id';
  const summaryQuery=db.prepare("SELECT COUNT(*) AS leads,COUNT(*) FILTER(WHERE x.wa_source_type='ad') AS ad_leads,COUNT(*) FILTER(WHERE o.status='approved') AS sold,COALESCE(SUM(o.amount) FILTER(WHERE o.status='approved'),0) AS revenue,COUNT(*) FILTER(WHERE o.status='pending') AS pending,COUNT(*) FILTER(WHERE o.status='approved' AND x.payment_match IN ('phone','reference')) AS auto_sold"+join+' WHERE x.user_id=? AND x.created_at>=? AND x.created_at<?'+connectionFilter).get(...params);
  const messageQuery=db.prepare('SELECT COUNT(*) AS n FROM trackfy.wa_events v JOIN trackfy.wa_connections w ON w.id=v.connection_id WHERE w.user_id=? AND v.event_at>=? AND v.event_at<?'+(connection?' AND w.id=?':'')).get(...params);
  const adsQuery=db.prepare("SELECT x.wa_source_id AS ad_id,COALESCE(e.name,MAX(x.utm_content),x.wa_source_id) AS ad_name,c.name AS campaign_name,s.name AS adset_name,COUNT(*) AS leads,COUNT(*) FILTER(WHERE o.status='approved') AS sold,COALESCE(SUM(o.amount) FILTER(WHERE o.status='approved'),0) AS revenue"+join+" LEFT JOIN entities e ON e.user_id=x.user_id AND e.id=x.wa_source_id AND e.level='ad' LEFT JOIN entities c ON c.user_id=e.user_id AND c.id=e.campaign_id LEFT JOIN entities s ON s.user_id=e.user_id AND s.id=e.adset_id WHERE x.user_id=? AND x.created_at>=? AND x.created_at<? AND x.wa_source_type='ad'"+connectionFilter+" GROUP BY x.wa_source_id,e.name,c.name,s.name ORDER BY leads DESC LIMIT 200").all(...params);
  const spendQuery=db.prepare('SELECT ad_id,SUM(spend) AS spend FROM insights WHERE user_id=? AND date BETWEEN ? AND ? GROUP BY ad_id').all(user.id,from,to);

  const q=clean(query.get('q'),150),stage=clean(query.get('stage'),30),page=Math.max(1,Math.min(10000,Math.floor(Number(query.get('page'))||1)));
  const args=[...p],w=['x.user_id=?','x.wa_last_message_at>=?','x.wa_last_message_at<?'];
  if(leadRe.test(q.toUpperCase())){w.splice(1,2,'x.code=?');args.splice(1,2,q.toUpperCase());}
  else if(q){w.push("(COALESCE(x.alias,'') ILIKE ? OR x.wa_contact_id ILIKE ? OR COALESCE(x.wa_source_id,'') ILIKE ? OR w.label ILIKE ?)");args.push(...Array(4).fill('%'+q+'%'));}
  if(connection){w.push('x.wa_connection_id=?');args.push(connection);}
  if(['confirmed','negotiating','lost','sold','payment_pending','refunded','chargeback','refused'].includes(stage)){w.push('('+statusSql+')=?');args.push(stage);}
  const where=' WHERE '+w.join(' AND ');
  const totalQuery=db.prepare('SELECT COUNT(*) AS n'+join+where).get(...args);
  const rowsQuery=db.prepare('SELECT x.code,x.alias,x.stage,x.created_at,x.wa_last_message_at,x.wa_message_count,x.wa_contact_id,x.wa_source_type,x.wa_source_id,x.utm_campaign,x.utm_content,x.order_id,x.payment_match,w.label AS connection_label,o.external_id,o.platform,o.amount AS order_amount,'+statusSql+' AS status,e.name AS ad_name,ce.name AS campaign_name,(SELECT v.preview FROM trackfy.wa_events v WHERE v.lead_code=x.code ORDER BY v.event_at DESC,v.message_id DESC LIMIT 1) AS preview'+join+' LEFT JOIN entities e ON e.user_id=x.user_id AND e.id=x.wa_source_id AND e.level=\'ad\' LEFT JOIN entities ce ON ce.user_id=e.user_id AND ce.id=e.campaign_id'+where+' ORDER BY x.wa_last_message_at DESC LIMIT 50 OFFSET ?').all(...args,(page-1)*50);
  const [summary,messages,ads,spend,{n:total},rows]=await Promise.all([summaryQuery,messageQuery,adsQuery,spendQuery,totalQuery,rowsQuery]);
  summary.messages=messages.n;const byAd=new Map(spend.map(r=>[r.ad_id,r.spend]));for(const a of ads)a.spend=a.ad_id&&byAd.has(a.ad_id)?byAd.get(a.ad_id):null;
  send(res,200,{summary,ads,leads:rows,total,page,pages:Math.max(1,Math.ceil(total/50))});
 });
 route('GET','/api/wa/leads/:code/messages',async(req,res,{user,params})=>{
  if(!leadRe.test(params.code))bad('Atendimento não encontrado.',404);
  const rows=await db.prepare('SELECT v.event_at,v.kind,v.preview FROM trackfy.wa_events v JOIN trackfy.x1_leads x ON x.code=v.lead_code WHERE x.code=? AND x.user_id=? ORDER BY v.event_at DESC LIMIT 50').all(params.code,user.id);
  send(res,200,{messages:rows.reverse()});
 });
}
async function cleanup(){const cutoff=new Date(Date.now()-30*86400000).toISOString();await db.prepare('UPDATE trackfy.wa_events SET preview=NULL WHERE preview IS NOT NULL AND received_at<?').run(cutoff);}
module.exports={register,cleanup,encrypt,decrypt,verifyToken,validSignature,parseMessages,capture};
