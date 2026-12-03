'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const {encrypt,decrypt}=require('./whatsapp');
const {upsertOrder}=require('./orders');
const {mapMethod}=require('./parsers');
const {GRAPH}=require('./meta');
const events=['PageView','ViewContent','AddToCart','InitiateCheckout','Lead'];
const idRe=/^[a-f0-9]{32}$/;
const clean=(v,n=250)=>typeof v==='string'?v.trim().slice(0,n):'';
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const now=()=>new Date().toISOString(),day=()=>new Date(Date.now()-10800000).toISOString().slice(0,10);
const keys=['utm_source','utm_campaign','utm_medium','utm_content','utm_term'];
const sha=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const root=()=>{if(!process.env.CRON_SECRET||process.env.CRON_SECRET.length<20)bad('Configuração segura indisponível.',503);return process.env.CRON_SECRET;};
const serverKey=id=>crypto.createHmac('sha256',root()).update('trackfy:site-order:'+id).digest('hex');
function originOf(v){
 let u;try{u=new URL(v);}catch{bad('Informe a URL HTTPS do site.');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||u.hostname==='localhost')bad('Informe um domínio HTTPS público.');
 return u.origin;
}
function trackOf(b){const t=b?.tracking||{};return Object.fromEntries(keys.map(k=>[k,clean(t[k],250)||null]));}
function serverOrder(b){
 const platform=clean(b.platform,64).toLowerCase(),id=clean(b.order_id,160),status=b.status;
 if(!/^[a-z0-9_-]{1,64}$/.test(platform)||platform==='demo'||!id||!['pending','approved','refused','refunded','chargeback'].includes(status)||!Number.isSafeInteger(b.amount_cents)||b.amount_cents<0||b.amount_cents>1000000000)bad('Pedido, plataforma, status ou valor inválido.');
 if(b.gateway_fee_cents!=null&&(!Number.isSafeInteger(b.gateway_fee_cents)||b.gateway_fee_cents<0||b.gateway_fee_cents>b.amount_cents))bad('Taxa inválida.');
 const created=Date.parse(b.created_at),approved=Date.parse(b.approved_at);
 if(!Number.isFinite(created)||created>Date.now()+300000||status==='approved'&&(!Number.isFinite(approved)||approved<created||approved>Date.now()+300000))bad('Datas do pedido inválidas.');
 return {platform,order:{external_id:id,status,amount:b.amount_cents,gateway_fee:b.gateway_fee_cents??null,payment_method:mapMethod(b.payment_method),product_name:clean(b.product_name,200)||'Produto',product_id:clean(String(b.product_id||''),100)||null,created_at:new Date(created).toISOString(),approved_at:status==='approved'?new Date(approved).toISOString():null,...(b.marketing_consent===true?trackOf(b):{})},eventId:platform+'_'+id};
}
async function ownerSite(id,uid){
 if(!idRe.test(id))bad('Site não encontrado.',404);
 const site=await db.prepare('SELECT * FROM trackfy.sites WHERE id=? AND user_id=?').get(id,uid);
 if(!site)bad('Site não encontrado.',404);return site;
}
async function publicSite(id){if(!idRe.test(id))bad('Site não encontrado.',404);const s=await db.prepare('SELECT * FROM trackfy.sites WHERE id=? AND enabled=true').get(id);if(!s)bad('Site indisponível.',404);return s;}
const sitePublic=s=>({id:s.id,label:s.label,origin:s.origin,pixel_id:s.pixel_id,enabled:s.enabled,capi_configured:!!s.capi_cipher,created_at:s.created_at});
async function storeEvent(site,event){
 return tx(async()=>{
  await lock('site-event:'+site.id+':'+event.name+':'+event.id);
  const old=await db.prepare('SELECT event_id,capi_status FROM trackfy.site_events WHERE site_id=? AND event_name=? AND event_id=?').get(site.id,event.name,event.id);
  if(old)return {duplicate:true,capi_status:old.capi_status};
  if(event.source==='browser'){
   const d=day();await lock('site-usage:'+site.id+':'+d);
   const n=(await db.prepare('SELECT events FROM trackfy.site_daily_usage WHERE site_id=? AND day=?').get(site.id,d))?.events||0;
   if(n>=20000)bad('Limite diário de eventos do navegador atingido.',429);
   await db.prepare('INSERT INTO trackfy.site_daily_usage(site_id,day,events) VALUES(?,?,1) ON CONFLICT(site_id,day) DO UPDATE SET events=trackfy.site_daily_usage.events+1').run(site.id,d);
  }
  await db.prepare('INSERT INTO trackfy.site_events(site_id,event_id,event_name,event_at,received_at,day,source,utm_source,utm_campaign,utm_medium,utm_content,utm_term,order_id,amount_cents,capi_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(site.id,event.id,event.name,event.at,now(),new Date(Date.parse(event.at)-10800000).toISOString().slice(0,10),event.source,...keys.map(k=>event.tracking[k]||null),event.order_id??null,event.amount_cents??null,event.capi_status??null);
  return {duplicate:false,capi_status:event.capi_status??null};
 });
}
function capiEvent(site,order,b,eventId){
 if(b.marketing_consent!==true||!site.pixel_id||!site.capi_cipher)return null;
 const userAgent=clean(b.client_user_agent,500);
 if(!userAgent)return null;
 const timestamp=Math.floor(Date.parse(order.approved_at)/1000),t=Math.floor(Date.now()/1000);
 if(!Number.isFinite(timestamp)||timestamp>t||timestamp<t-7*86400)return null;
 const user_data={client_user_agent:userAgent};
 const email=clean(b.customer_email,254).toLowerCase(),phone=clean(b.customer_phone,40).replace(/\D/g,'');
 if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))user_data.em=[sha(email)];
 if(/^[1-9]\d{9,14}$/.test(phone))user_data.ph=[sha(phone)];
 for(const k of ['fbp','fbc']){const v=clean(b.tracking?.[k],250);if(/^fb\.1\.\d{10,14}\.[\w.-]+$/.test(v))user_data[k]=v;}
 if(!user_data.em&&!user_data.ph&&!user_data.fbp&&!user_data.fbc)return null;
 let sourceUrl=site.origin;
 if(b.event_source_url){try{const u=new URL(b.event_source_url);if(u.origin===site.origin)sourceUrl=u.origin+u.pathname.slice(0,400);}catch{}}
 return {event_name:'Purchase',event_time:timestamp,event_id:eventId,action_source:'website',event_source_url:sourceUrl,user_data,custom_data:{currency:/^[A-Z]{3}$/.test(b.currency||'')?b.currency:'BRL',value:order.amount/100,content_ids:[order.product_id||order.product_name]}};
}
async function sendCapi(site,event){
 try{const token=decrypt(site.capi_cipher,root(),'site-capi:'+site.id);
  const r=await fetch(GRAPH+'/'+site.pixel_id+'/events',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({data:[event]}),signal:AbortSignal.timeout(12000),redirect:'error'});
  const j=await r.json();return r.ok&&!j.error&&Number(j.events_received)>0?'sent':'error';
 }catch{return 'uncertain';}
}
function register(route,send){
 route('GET','/api/sites',async(req,res,{user})=>{
  const rows=await db.prepare('SELECT * FROM trackfy.sites WHERE user_id=? ORDER BY created_at DESC').all(user.id);
  send(res,200,{sites:rows.map(sitePublic)});
 });
 route('POST','/api/sites',async(req,res,{user,body})=>{
  const label=clean(body.label,100),origin=originOf(body.origin),pixel=clean(body.pixel_id,30)||null;
  if(!label||pixel&&!/^\d{5,30}$/.test(pixel))bad('Nome e ID de pixel válidos são necessários.');
  const id=crypto.randomBytes(16).toString('hex');
  await tx(async()=>{await lock('site-origin:'+user.id+':'+origin);if(await db.prepare('SELECT id FROM trackfy.sites WHERE user_id=? AND origin=?').get(user.id,origin))bad('Este domínio já está cadastrado.',409);await db.prepare('INSERT INTO trackfy.sites(id,user_id,label,origin,pixel_id,created_at) VALUES (?,?,?,?,?,?)').run(id,user.id,label,origin,pixel,now());});
  send(res,201,{id});
 });
 route('PUT','/api/sites/:id',async(req,res,{user,body,params})=>{
  const s=await ownerSite(params.id,user.id),pixel=clean(body.pixel_id,30)||null,key=clean(body.capi_token,4000);
  if(pixel&&!/^\d{5,30}$/.test(pixel)||key&&!pixel)bad('ID de pixel inválido.');
  const cipher=body.clear_capi===true?null:key?encrypt(key,root(),'site-capi:'+s.id):pixel===s.pixel_id?s.capi_cipher:null;
  await db.prepare('UPDATE trackfy.sites SET pixel_id=?,capi_cipher=?,enabled=? WHERE id=? AND user_id=?').run(pixel,cipher,typeof body.enabled==='boolean'?body.enabled:s.enabled,s.id,user.id);send(res,200,{ok:true});
 });
 route('GET','/api/sites/:id/install',async(req,res,{user,params})=>{
  const s=await ownerSite(params.id,user.id);send(res,200,{site:sitePublic(s),server_key:serverKey(s.id),browser_path:'/site-tracker.js',order_path:'/api/sites/'+s.id+'/order'});
 });
 route('POST','/api/sites/:id/collect',async(req,res,{params,body})=>{
  const s=await publicSite(params.id);
  if(req.headers.origin!==s.origin)bad('Origem não autorizada.',403);
  if(body.marketing_consent!==true||!events.includes(body.event_name)||!(/^[a-zA-Z0-9_-]{8,100}$/.test(body.event_id||'')))bad('Evento de navegador inválido.');
  const r=await storeEvent(s,{name:body.event_name,id:body.event_id,at:now(),source:'browser',tracking:trackOf(body)});
  send(res,200,{ok:true,duplicate:r.duplicate},{'Access-Control-Allow-Origin':s.origin,Vary:'Origin'});
 },{auth:false});
 route('POST','/api/sites/:id/order',async(req,res,{params,body})=>{
  const s=await publicSite(params.id),key=req.headers['x-api-token'];
  if(typeof key!=='string'||!crypto.timingSafeEqual(Buffer.from(sha(key)),Buffer.from(sha(serverKey(s.id)))))bad('Chave de integração inválida.',401);
  const p=serverOrder(body);
  const r=await tx(async()=>{
   await lock('order:'+JSON.stringify([s.user_id,p.platform,p.order.external_id]));
   const existing=await db.prepare('SELECT id FROM orders WHERE user_id=? AND platform=? AND external_id=?').get(s.user_id,p.platform,p.order.external_id);
   if(existing&&await db.prepare('SELECT 1 FROM trackfy.site_events WHERE order_id=? AND site_id<>? LIMIT 1').get(existing.id,s.id))bad('Pedido já vinculado a outro site.',409);
   const result=await upsertOrder(s.user_id,p.platform,p.order);
   const o=result.order,name={pending:'PaymentPending',approved:'Purchase',refused:'PaymentRefused',refunded:'Refund',chargeback:'Chargeback'}[o.status];
   const ce=result.becameApproved?capiEvent(s,o,body,p.eventId):null;
   const stored=await storeEvent(s,{name,id:p.eventId,at:o.status==='approved'?o.approved_at:now(),source:'server',tracking:body.marketing_consent===true?trackOf(body):{},order_id:o.id,amount_cents:o.amount,capi_status:ce?'sending':null});
   return {order:o,ce:stored.duplicate?null:ce,duplicate:stored.duplicate,capi_status:stored.capi_status};
  });
  if(r.ce){r.capi_status=await sendCapi(s,r.ce);await db.prepare("UPDATE trackfy.site_events SET capi_status=? WHERE site_id=? AND event_name='Purchase' AND event_id=?").run(r.capi_status,s.id,p.eventId);}
  send(res,200,{ok:true,status:r.order.status,order_id:r.order.id,event_id:p.eventId,value:r.order.amount/100,currency:/^[A-Z]{3}$/.test(body.currency||'')?body.currency:'BRL',duplicate:r.duplicate,capi_status:r.capi_status});
 },{auth:false});
 route('GET','/api/sites/:id/report',async(req,res,{user,params,query})=>{
  const s=await ownerSite(params.id,user.id),from=query.get('from')||day(),to=query.get('to')||day();
  const valid=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
  if(!valid(from)||!valid(to)||from>to||Date.parse(to)-Date.parse(from)>366*86400000)bad('Período inválido.');
  const counts=await db.prepare("SELECT v.event_name,COUNT(*) AS n,COUNT(*) FILTER(WHERE v.capi_status='sent') AS capi_sent,COUNT(*) FILTER(WHERE v.capi_status IN ('error','uncertain','sending')) AS capi_issues FROM trackfy.site_events v LEFT JOIN orders o ON o.id=v.order_id AND o.user_id=? WHERE v.site_id=? AND v.day BETWEEN ? AND ? AND (v.event_name<>'Purchase' OR o.status='approved') GROUP BY v.event_name").all(user.id,s.id,from,to);
  const last=await db.prepare('SELECT event_name,event_at,source,capi_status,utm_source,utm_campaign FROM trackfy.site_events WHERE site_id=? AND day BETWEEN ? AND ? ORDER BY received_at DESC LIMIT 50').all(s.id,from,to);
  send(res,200,{counts,last});
 });
}
async function cleanup(){const d=new Date(Date.now()-90*86400000).toISOString();await db.prepare("DELETE FROM trackfy.site_events WHERE source='browser' AND received_at<?").run(d);await db.prepare('DELETE FROM trackfy.site_daily_usage WHERE day<?').run(d.slice(0,10));}
module.exports={register,cleanup,originOf,serverOrder,capiEvent,events};
