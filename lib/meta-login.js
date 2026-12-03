'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const {encrypt,decrypt}=require('./whatsapp');
const meta=require('./meta');
const HOST='https://trackfy-nu.vercel.app',CALLBACK=HOST+'/api/meta/login/callback';
const digits=/^\d{5,30}$/,hex=/^[a-f0-9]{64}$/;
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const err=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const root=()=>{const k=process.env.CRON_SECRET;if(!k||k.length<20)err('Configuração segura indisponível.',503);return k;};
const admin=u=>{if(u?.role!=='admin')err('Acesso exclusivo do administrador.',403);};
const clean=(s,n=200)=>typeof s==='string'?s.trim().slice(0,n):'';
const config=()=>db.prepare('SELECT * FROM trackfy.meta_login_config WHERE singleton=true').get();
const sessionHash=req=>hash((req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('sid='))||'');
function publicConfig(c,u){return {configured:!!c,...(u.role==='admin'?{app_id:c?.app_id||'',config_id:c?.config_id||'',callback:CALLBACK}:{})};}
function loginUrl(c,state){
 const url=new URL('https://www.facebook.com/'+meta.API_VERSION+'/dialog/oauth');
 url.search=new URLSearchParams({client_id:c.app_id,config_id:c.config_id,redirect_uri:CALLBACK,response_type:'code',state,display:'page'}).toString();
 return url.href;
}
function sealToken(token,secret){
 const proof=crypto.createHmac('sha256',secret).update(token).digest('hex');
 return 'enc-meta-v1:'+encrypt(JSON.stringify({token,proof}),root(),'meta-user-token');
}
function unsealToken(token){
 if(typeof token!=='string'||!token.startsWith('enc-meta-v1:'))return {token,proof:null};
 const d=JSON.parse(decrypt(token.slice('enc-meta-v1:'.length),root(),'meta-user-token'));
 if(typeof d.token!=='string'||!hex.test(d.proof||''))err('Token inválido. Reconecte o Facebook.',403);
 return d;
}
async function graphGet(path,params,token,fetchImpl=fetch){
 const u=new URL(meta.GRAPH+'/'+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
 let j,r;try{r=await fetchImpl(u,{headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(12000),redirect:'error'});j=await r.json();}catch{err('Não foi possível consultar a Meta.',502);}
 if(!r.ok||j.error)err('Meta não autorizou a operação. Confira a configuração e as permissões.',400);
 return j;
}
async function exchange(c,code,fetchImpl=fetch){
 const secret=decrypt(c.secret_cipher,root(),'meta-login:'+c.app_id);
 const j=await graphGet('oauth/access_token',{client_id:c.app_id,client_secret:secret,redirect_uri:CALLBACK,code},null,fetchImpl);
 if(typeof j.access_token!=='string'||!j.access_token)err('A Meta não retornou autorização.');
 let token=j.access_token;
 // Use the longer-lived user token when Meta allows the exchange. Business tokens may already have longer expiry.
 try{const long=await graphGet('oauth/access_token',{grant_type:'fb_exchange_token',client_id:c.app_id,client_secret:secret,fb_exchange_token:token},null,fetchImpl);if(typeof long.access_token==='string'&&long.access_token)token=long.access_token;}catch{}
 const checked=await graphGet('debug_token',{input_token:token},c.app_id+'|'+secret,fetchImpl),d=checked.data;
 if(!d?.is_valid||String(d.app_id)!==c.app_id||!Array.isArray(d.scopes)||!d.scopes.includes('ads_management')||!d.scopes.includes('ads_read')&&!d.scopes.includes('ads_management'))err('A autorização não inclui o gerenciamento de anúncios.');
 const expires=Number(d.expires_at),dataExpires=Number(d.data_access_expires_at);
 const limits=[expires,dataExpires].filter(n=>Number.isSafeInteger(n)&&n>0);
 const expiresMs=limits.length?Math.min(...limits)*1000:null;
 if(expiresMs&&expiresMs<=Date.now())err('Autorização expirada.');
 return {token:sealToken(token,secret),expiresMs,fbId:String(d.user_id||'')};
}
async function persist(user,auth,info,target){
 const me=info.me,uid=user.id;
 if(!digits.test(String(me?.id||''))||!clean(me?.name)||auth.fbId&&auth.fbId!==String(me.id)||!Array.isArray(info.accounts))err('Identidade Meta inválida.');
 const accounts=info.accounts.filter(a=>/^act_\d{5,30}$/.test(String(a.id||''))&&typeof a.name==='string'&&/^[A-Z]{3}$/.test(a.currency||''));
 return tx(async()=>{
  await lock('meta-facebook:'+uid);
  if(target){
   const wanted=await db.prepare('SELECT id,fb_user_id FROM meta_profiles WHERE user_id=? AND id=?').get(uid,target);
   if(!wanted||String(wanted.fb_user_id)!==String(me.id))err('O perfil autorizado é diferente. Conecte-o como um novo perfil.',409);
  }
  let profile=await db.prepare('SELECT id FROM meta_profiles WHERE user_id=? AND fb_user_id=?').get(uid,String(me.id));
  if(profile)await db.prepare("UPDATE meta_profiles SET token=?,name=?,connection_type='facebook',oauth_expires_ms=? WHERE user_id=? AND id=?").run(auth.token,clean(me.name),auth.expiresMs,uid,profile.id);
  else {const r=await db.prepare("INSERT INTO meta_profiles(user_id,name,token,fb_user_id,created_at,connection_type,oauth_expires_ms) VALUES(?,?,?,?,?,'facebook',?)").run(uid,clean(me.name),auth.token,String(me.id),new Date().toISOString(),auth.expiresMs);profile={id:r.lastInsertRowid};}
  // Keep accounts already attached to a different profile, and do not activate new accounts automatically.
  const stmt=db.prepare("INSERT INTO ad_accounts(user_id,id,profile_id,name,currency,timezone,account_status,enabled) VALUES(?,?,?,?,?,?,?,0) ON CONFLICT(user_id,id) DO UPDATE SET profile_id=excluded.profile_id,name=excluded.name,currency=excluded.currency,timezone=excluded.timezone,account_status=excluded.account_status WHERE trackfy.ad_accounts.profile_id IS NULL OR trackfy.ad_accounts.profile_id=excluded.profile_id");
  for(const a of accounts)await stmt.run(uid,a.id,profile.id,clean(a.name,200),a.currency,clean(a.timezone_name,100)||null,Number.isSafeInteger(a.account_status)?a.account_status:null);
  const old=await db.prepare('SELECT id FROM ad_accounts WHERE user_id=? AND profile_id=?').all(uid,profile.id),allowed=new Set(accounts.map(a=>a.id));
  for(const a of old)if(!allowed.has(a.id))await db.prepare('UPDATE ad_accounts SET enabled=0,profile_id=NULL WHERE user_id=? AND id=? AND profile_id=?').run(uid,a.id,profile.id);
  return {profile:profile.id,accounts:accounts.length};
 });
}
function register(route,send,throttle){
 route('GET','/api/meta/login/config',async(req,res,{user})=>send(res,200,publicConfig(await config(),user)));
 route('PUT','/api/meta/login/config',async(req,res,{user,body})=>{
  admin(user);
  const old=await config(),appId=clean(body.app_id,30),configId=clean(body.config_id,30),secret=clean(body.app_secret,128);
  if(!digits.test(appId)||!digits.test(configId)||secret&&!/^[a-f0-9]{32}$/i.test(secret)||!secret&&(!old||old.app_id!==appId))err('Informe App ID, Configuration ID e App Secret válidos.');
  const cipher=secret?encrypt(secret,root(),'meta-login:'+appId):old.secret_cipher;
  await db.prepare('INSERT INTO trackfy.meta_login_config(singleton,app_id,config_id,secret_cipher,updated_at) VALUES(true,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET app_id=excluded.app_id,config_id=excluded.config_id,secret_cipher=excluded.secret_cipher,updated_at=excluded.updated_at').run(appId,configId,cipher,new Date().toISOString());
  send(res,200,publicConfig(await config(),user));
 });
 route('POST','/api/meta/login/start',async(req,res,{user,body})=>{
  if(req.headers.origin!==HOST)err('Origem inválida.',403);
  await throttle(req,'facebook-login',30);
  const c=await config();if(!c)err('Login Facebook ainda não ativado pelo administrador.',503);
  const target=body.profile_id==null?null:Number(body.profile_id);
  if(target!==null&&(!Number.isSafeInteger(target)||target<1||!await db.prepare('SELECT id FROM meta_profiles WHERE user_id=? AND id=?').get(user.id,target)))err('Perfil não encontrado.',404);
  const state=crypto.randomBytes(32).toString('hex');
  await db.prepare('DELETE FROM trackfy.meta_login_states WHERE expires_ms<?').run(Date.now());
  await db.prepare('INSERT INTO trackfy.meta_login_states(state_hash,user_id,session_hash,config_stamp,profile_id,expires_ms) VALUES(?,?,?,?,?,?)').run(hash(state),user.id,sessionHash(req),c.updated_at,target,Date.now()+10*60000);
  send(res,200,{url:loginUrl(c,state)});
 });
 route('GET','/api/meta/login/callback',async(req,res,{user,query})=>{
  const done=status=>send(res,303,'',{'Location':HOST+'/#/integracoes?facebook='+status,'Referrer-Policy':'no-referrer'});
  if(!user)return done('session');
  const state=query.get('state');if(!hex.test(state||''))return done('invalid');
  const row=await tx(async()=>{
   const r=await db.prepare('SELECT * FROM trackfy.meta_login_states WHERE state_hash=? AND user_id=? AND session_hash=? AND expires_ms>? FOR UPDATE').get(hash(state),user.id,sessionHash(req),Date.now());
   if(r)await db.prepare('DELETE FROM trackfy.meta_login_states WHERE state_hash=?').run(hash(state));return r;
  });
  if(!row)return done('invalid');
  if(query.has('error'))return done('cancelled');
  const code=query.get('code'),c=await config();
  if(!c||c.updated_at!==row.config_stamp||!code||code.length>8000)return done('invalid');
  try{
   const auth=await exchange(c,code),info=await meta.fetchProfile(auth.token);
   if(!info.accounts.length)return done('noaccounts');
   await persist(user,auth,info,row.profile_id);return done('connected');
  }catch(e){return done(e.status===409?'different':'failed');}
 },{auth:false});
}
module.exports={register,publicConfig,loginUrl,exchange,sealToken,unsealToken,sessionHash,CALLBACK,persist};
