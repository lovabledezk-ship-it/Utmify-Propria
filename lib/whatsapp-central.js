'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const {encrypt,decrypt,verifyToken,validSignature,parseMessages,capture}=require('./whatsapp');
const VERSION='v27.0',digit=/^\d{5,30}$/,idRe=/^[a-f0-9]{24}$/;
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const str=(v,n=250)=>typeof v==='string'?v.trim().slice(0,n):'';
function root(){const s=process.env.CRON_SECRET;if(!s||s.length<20)bad('Integração indisponível.',503);return s;}
function safeEq(a,b){return typeof a==='string'&&typeof b==='string'&&crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());}
const platformApp=()=>db.prepare('SELECT * FROM trackfy.wa_apps WHERE platform_app=true').get();
const requireAdmin=user=>{if(user?.role!=='admin')bad('Somente o administrador do Trackfy pode alterar esta integração.',403);};
const readApp=id=>db.prepare('SELECT * FROM trackfy.wa_apps WHERE id=?').get(id);
const appPublic=(a,admin=false)=>a?{app_id:a.app_id,config_id:a.config_id,verified_at:!!a.verified_at,graph_version:VERSION,...(admin?{id:a.id,label:a.label,last_event_at:a.last_event_at,callback_path:'/api/wa/app-webhook/'+a.id,verify_token:verifyToken('app:'+a.id,root())}:{})}:null;
function idsFrom(body){
 const vals=[body?.waba_id,...(Array.isArray(body?.waba_ids)?body.waba_ids:[])].filter(Boolean);
 const ids=[...new Set(vals.map(String))];if(!ids.length||ids.length>10||!ids.every(x=>digit.test(x)))bad('Selecione uma conta WhatsApp empresarial válida.');return ids;
}
function ticketFor(app,token,uid){
 return encrypt(JSON.stringify({user:uid,app:app.app_id,token,exp:Date.now()+5*60000}),root(),'wa-ticket:'+app.id);
}
function readTicket(app,ticket,uid){
 let d;try{d=JSON.parse(decrypt(str(ticket,20000),root(),'wa-ticket:'+app.id));}catch{bad('Autorização inválida. Abra a conexão com a Meta novamente.');}
 if(d.user!==uid||d.app!==app.app_id||!Number.isSafeInteger(d.exp)||d.exp<Date.now()||!d.token)bad('Autorização expirada. Abra a conexão novamente.');
 return d.token;
}
async function graph(path,{token,query={},method='GET',body,secret,fetchImpl=fetch}={}){
 const u=new URL('https://graph.facebook.com/'+VERSION+'/'+path);
 for(const [k,v] of Object.entries(query))if(v!=null)u.searchParams.set(k,String(v));
 if(token&&secret)u.searchParams.set('appsecret_proof',crypto.createHmac('sha256',secret).update(token).digest('hex'));
 let r,j;try{
  r=await fetchImpl(u,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000),redirect:'error'});
  j=await r.json();
 }catch{bad('A Meta não respondeu. Tente novamente.',502);}
 if(!r.ok||j.error){const code=Number(j.error?.code);bad('Meta recusou a solicitação'+(Number.isSafeInteger(code)?' (código '+code+')':'')+'. Confira permissões, configuração do aplicativo e número autorizado.',400);}
 return j;
}
async function validateToken(app,token,secret){
 const j=await graph('debug_token',{token:app.app_id+'|'+secret,query:{input_token:token}});
 if(!j.data?.is_valid||String(j.data.app_id)!==app.app_id)bad('O token não pertence ao aplicativo Meta cadastrado.');
 const scopes=Array.isArray(j.data.scopes)?j.data.scopes:[];
 if(!scopes.includes('whatsapp_business_management')||!scopes.includes('whatsapp_business_messaging'))bad('Autorize whatsapp_business_management e whatsapp_business_messaging na Meta.');
 return Array.isArray(j.data.granular_scopes)?j.data.granular_scopes:[];
}
async function getPhones(waba,token,secret){
 const out=[];let after=null;
 for(let n=0;n<10;n++){
  const j=await graph(waba+'/phone_numbers',{token,secret,query:{fields:'id,display_phone_number,verified_name,code_verification_status,platform_type',limit:100,after}});
  if(!Array.isArray(j.data))bad('Não foi possível listar os números autorizados.');
  for(const p of j.data){
   const id=String(p.id||''),phone=String(p.display_phone_number||'').replace(/\D/g,'');
   if(digit.test(id)&&/^[1-9]\d{7,14}$/.test(phone))out.push({phone_number_id:id,phone,label:str(p.verified_name,100)||'WhatsApp +'+phone,platform_type:str(p.platform_type,30),verification:str(p.code_verification_status,30)});
  }
  after=j.paging?.next&&j.paging?.cursors?.after;if(!after)return out;
 }
 bad('Conta com muitos números. Reduza os ativos autorizados e tente novamente.');
}
async function addPhones(app,waba,phones,savePreview,uid){
 return tx(async()=>{
 await lock('wa-waba:'+app.id+':'+waba);
 const owner=await db.prepare('SELECT user_id FROM trackfy.wa_waba_owners WHERE app_ref=? AND waba_id=?').get(app.id,waba);
 if(owner&&owner.user_id!==uid)bad('Esta conta WhatsApp já está vinculada a outro usuário do Trackfy.',409);
 if(!owner)await db.prepare('INSERT INTO trackfy.wa_waba_owners(app_ref,waba_id,user_id,created_at) VALUES (?,?,?,?)').run(app.id,waba,uid,new Date().toISOString());
 let added=0,existing=0;
 for(const p of phones){
  const result=await tx(async()=>{
   await lock('wa-phone:'+p.phone_number_id);
   const old=await db.prepare('SELECT id,user_id,app_ref,waba_id FROM trackfy.wa_connections WHERE phone_number_id=?').get(p.phone_number_id);
   if(old){
    if(old.user_id!==uid||old.app_ref&&old.app_ref!==app.id||old.waba_id&&old.waba_id!==waba)bad('Número já associado a outra conexão.',409);
    if(!old.app_ref)await db.prepare('UPDATE trackfy.wa_connections SET app_ref=?,waba_id=? WHERE id=? AND user_id=?').run(app.id,waba,old.id,uid);
    return false;
   }
   const id=crypto.randomBytes(12).toString('hex'),now=new Date().toISOString();
   await db.prepare("INSERT INTO trackfy.x1_links (slug,user_id,name,phone,message,active,created_at) VALUES (?,?,?,?,'Integração nativa WhatsApp',false,?)").run(id,uid,p.label,p.phone,now);
   // The central app owns the signing secret. This placeholder is not an auth credential and the legacy route rejects central rows.
   await db.prepare('INSERT INTO trackfy.wa_connections (id,user_id,phone_number_id,label,phone,secret_cipher,save_preview,created_at,app_ref,waba_id) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,uid,p.phone_number_id,p.label,p.phone,'central',savePreview===true,now,app.id,waba);
   return true;
  });if(result)added++;else existing++;
 }
 return {added,existing};
 });
}
function routeTargets(data){
 const seen=new Map();
 if(data?.object!=='whatsapp_business_account'||!Array.isArray(data.entry))return [];
 for(const e of data.entry){
  const waba=String(e?.id||'');if(!digit.test(waba)||!Array.isArray(e.changes))continue;
  for(const c of e.changes){const phone=String(c?.value?.metadata?.phone_number_id||'');if(c?.field!=='messages'||!digit.test(phone)||!Array.isArray(c.value.messages))continue;const k=waba+':'+phone;if(!seen.has(k))seen.set(k,{waba,phone,entry:[]});seen.get(k).entry.push({id:waba,changes:[c]});}
 }
 return [...seen.values()];
}
function register(route,send){
 async function duplicateConfig(a){
  if(!a?.config_id)return false;
  return !!(await db.prepare('SELECT 1 FROM trackfy.meta_login_config WHERE app_id=? AND config_id=?').get(a.app_id,a.config_id));
 }
 route('GET','/api/wa/app',async(req,res,{user})=>{
  const a=await platformApp(),pub=appPublic(a,user.role==='admin'),wrong=await duplicateConfig(a);
  if(pub){pub.config_conflict=wrong;if(wrong&&user.role!=='admin')pub.config_id=null;}
  send(res,200,{app:pub});
 });
 route('POST','/api/wa/app',async(req,res,{user,body})=>{
  requireAdmin(user);
  const label=str(body.label,100)||'Meta WhatsApp',appId=str(body.app_id,30),config=str(body.config_id,30)||null,secret=str(body.app_secret,256);
  if(!digit.test(appId)||config&&!digit.test(config)||!(/^[a-f0-9]{32}$/i.test(secret)))bad('Informe o App ID numérico, o Configuration ID (se disponível) e o App Secret de 32 caracteres.');
  const id=crypto.randomBytes(12).toString('hex');
  await tx(async()=>{
   await lock('wa-platform-singleton');await lock('wa-app-meta:'+appId);
   if(await platformApp())bad('Já existe um aplicativo. Use Configurar Meta para editar.',409);
   if(await db.prepare('SELECT id FROM trackfy.wa_apps WHERE app_id=?').get(appId))bad('Este aplicativo já está vinculado.',409);
   await db.prepare('INSERT INTO trackfy.wa_apps (id,user_id,app_id,config_id,label,secret_cipher,created_at,platform_app) VALUES (?,?,?,?,?,?,?,true)').run(id,user.id,appId,config,label,encrypt(secret,root(),id),new Date().toISOString());
  });send(res,201,{app:appPublic(await platformApp(),true)});
 });
 route('PUT','/api/wa/app',async(req,res,{user,body})=>{
  requireAdmin(user);
  const app=await platformApp();if(!app)bad('Cadastre o aplicativo Meta primeiro.',404);
  const config=str(body.config_id,30)||null,label=str(body.label,100)||app.label,secret=str(body.app_secret,256);
  if(config&&!digit.test(config)||secret&&!/^[a-f0-9]{32}$/i.test(secret))bad('Configuration ID ou App Secret inválido.');
  if(secret)await db.prepare('UPDATE trackfy.wa_apps SET config_id=?,label=?,secret_cipher=?,verified_at=NULL WHERE id=? AND user_id=?').run(config,label,encrypt(secret,root(),app.id),app.id,user.id);
  else await db.prepare('UPDATE trackfy.wa_apps SET config_id=?,label=? WHERE id=? AND user_id=?').run(config,label,app.id,user.id);
  send(res,200,{app:appPublic(await platformApp(),true)});
 });
 route('POST','/api/wa/app/exchange',async(req,res,{user,body})=>{
  const app=await platformApp(),code=str(body.code,8000);
  if(!app?.config_id||!app.verified_at||!code)bad('Configure o aplicativo, o webhook e o Embedded Signup antes de autorizar.');
  if(await duplicateConfig(app))bad('A configuração do Facebook Ads não é válida para o WhatsApp. O administrador precisa cadastrar um Embedded Signup exclusivo.',409);
  const secret=decrypt(app.secret_cipher,root(),app.id);
  const j=await graph('oauth/access_token',{query:{client_id:app.app_id,client_secret:secret,code}});
  if(typeof j.access_token!=='string'||!j.access_token)bad('A Meta não retornou um token válido.');
  await validateToken(app,j.access_token,secret);
  // Only an opaque encrypted ticket is returned, bound to this app and user for 5 minutes.
  send(res,200,{ticket:ticketFor(app,j.access_token,user.id)});
 });
 route('POST','/api/wa/app/import',async(req,res,{user,body})=>{
  const app=await platformApp();if(!app?.verified_at)bad('Verifique o webhook central na Meta antes de importar.');
  const secret=decrypt(app.secret_cipher,root(),app.id);
  if(!body.ticket)requireAdmin(user);
  const token=body.ticket?readTicket(app,body.ticket,user.id):str(body.access_token,8000);
  if(!token)bad('Autorize a conta na Meta ou informe um token empresarial válido.');
  const ids=idsFrom(body),grants=await validateToken(app,token,secret);
  const targets=new Set(grants.filter(g=>g.scope==='whatsapp_business_management'||g.scope==='whatsapp_business_messaging').flatMap(g=>Array.isArray(g.target_ids)?g.target_ids.map(String):[]));
  if(targets.size&&ids.some(w=>!targets.has(w)))bad('A conta WhatsApp não foi autorizada por este login.',403);
  // Graph phone_numbers and subscribed_apps also enforce the caller's asset permissions.
  const result=[];
  for(const waba of ids){
   const phones=await getPhones(waba,token,secret);
   const wanted=str(body.phone_number_id,30);
   if(wanted&&!phones.some(p=>p.phone_number_id===wanted)&&ids.length===1)bad('Número não encontrado na conta autorizada.');
   // Import all phone numbers only when user explicitly chose to do so.
   const selected=body.import_all===true?phones:phones.filter(p=>p.phone_number_id===wanted);
   if(!selected.length){result.push({waba,added:0,existing:0,subscribed:false,numbers:0});continue;}
   const r=await addPhones(app,waba,selected,body.save_preview===true,user.id);
   let subscribed=false;
   try{const j=await graph(waba+'/subscribed_apps',{token,secret,method:'POST'});subscribed=j.success===true;}catch{ /* Local imports remain visible; UI reports subscription failure. */ }
   result.push({waba,...r,subscribed,numbers:selected.length,phones:selected.map(p=>({id:p.phone_number_id,phone:p.phone,platform_type:p.platform_type,verification:p.verification}))});
  }
  send(res,200,{ok:true,result});
 });
 route('GET','/api/wa/app-webhook/:id',async(req,res,{params,query})=>{
  if(!idRe.test(params.id))bad('Aplicativo não encontrado.',404);
  const app=await readApp(params.id);if(!app||app.platform_app!==true)bad('Aplicativo não encontrado.',404);
  const challenge=query.get('hub.challenge');
  if(query.get('hub.mode')!=='subscribe'||!challenge||challenge.length>500||!safeEq(query.get('hub.verify_token'),verifyToken('app:'+app.id,root())))bad('Verificação inválida.',403);
  await db.prepare('UPDATE trackfy.wa_apps SET verified_at=? WHERE id=?').run(new Date().toISOString(),app.id);
  send(res,200,challenge);
 },{auth:false});
 route('POST','/api/wa/app-webhook/:id',async(req,res,{params,body})=>{
  if(!idRe.test(params.id))bad('Aplicativo não encontrado.',404);
  const app=await readApp(params.id);if(!app||app.platform_app!==true)bad('Aplicativo não encontrado.',404);
  const secret=decrypt(app.secret_cipher,root(),app.id);
  if(!validSignature(body,req.headers['x-hub-signature-256'],secret))bad('Assinatura inválida.',403);
  let data;try{data=JSON.parse(body.toString('utf8'));}catch{bad('JSON inválido.');}
  let count=0;
  for(const t of routeTargets(data)){
   const c=await db.prepare('SELECT * FROM trackfy.wa_connections WHERE app_ref=? AND waba_id=? AND phone_number_id=? AND enabled=true').get(app.id,t.waba,t.phone);
   if(c)count+=await capture(c,parseMessages({object:'whatsapp_business_account',entry:t.entry},t.phone));
  }
  if(count)await db.prepare('UPDATE trackfy.wa_apps SET last_event_at=? WHERE id=?').run(new Date().toISOString(),app.id);
  send(res,200,{ok:true});
 },{auth:false,raw:true});
}
module.exports={register,routeTargets,idsFrom,graph,appPublic,requireAdmin,ticketFor,readTicket};
