'use strict';
const {db,tx,lock,getSettings,setSetting}=require('./db');
const meta=require('./meta');
const ACCOUNT=/^act_\d{5,30}$/,PIXEL=/^\d{5,30}$/;
const HOST='https://trackfy-nu.vercel.app';
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const string=(v)=>typeof v==='string'?v.trim():'';
function graphError(e){
 if(Number(e.code)===190)return 'Autorização Meta expirada ou revogada. Reconecte o Facebook.';
 if([10,200,270,294].includes(Number(e.code)))return 'A Meta não concedeu acesso suficiente ao pixel. Confira as permissões e o acesso ao ativo.';
 return 'A Meta não confirmou a operação. Confira o Gerenciador de Eventos e tente novamente.';
}
async function account(uid,id){
 if(!ACCOUNT.test(id||''))bad('Selecione uma conta de anúncios válida.');
 const row=await db.prepare('SELECT a.id,a.name,a.enabled,a.profile_id,p.token,p.oauth_expires_ms FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.id=?').get(uid,id);
 if(!row?.token||!row.enabled)bad('Ative uma conta de anúncios conectada ao seu perfil Meta.',403);
 if(row.oauth_expires_ms&&row.oauth_expires_ms<=Date.now())bad('Autorização expirada. Reconecte o Facebook.',403);
 return row;
}
async function pixels(a,graph=meta.graph){
 const byId=new Map();
 let cursor=null;
 for(let i=0;i<10;i++){
  const page=await graph(a.id+'/adspixels',a.token,{fields:'id,name',limit:100,...(cursor?{after:cursor}:{})});
  for(const p of Array.isArray(page.data)?page.data:[]){
   if(PIXEL.test(String(p.id||'')))byId.set(String(p.id),{id:String(p.id),name:String(p.name||'Pixel '+p.id).slice(0,200)});
  }
  if(!page.paging?.next)return [...byId.values()];
  const next=page.paging?.cursors?.after;if(!next||next===cursor)bad('A Meta retornou uma lista incompleta. Tente novamente.',502);cursor=next;
 }
 bad('A lista de pixels excedeu o limite da consulta.',502);
}
async function checkedPixels(a){
 try{return await pixels(a);}catch(e){if(e.status)throw e;bad(graphError(e),502);}
}
async function configure(uid,b){
 if(typeof b.enabled!=='boolean')bad('Informe se o envio de conversões está ativo.');
 if(!b.enabled){
  await tx(async()=>{await lock('capi-settings:'+uid);await setSetting(uid,'capi_enabled','0');});
  return {enabled:false};
 }
 if(b.confirmed!==true)bad('Confirme o compartilhamento de conversões com o pixel escolhido.');
 const id=string(b.pixel_id);if(!PIXEL.test(id))bad('Selecione um pixel válido.');
 if(b.mode==='auto'){
  const a=await account(uid,string(b.account_id)),list=await checkedPixels(a);
  if(!list.some(p=>p.id===id))bad('O pixel não está disponível na conta selecionada.',403);
  await tx(async()=>{await lock('capi-settings:'+uid);
   const current=await account(uid,a.id);if(current.profile_id!==a.profile_id||current.token!==a.token)bad('A conexão mudou. Selecione o pixel novamente.',409);
   const previous=await getSettings(uid);
   if(previous.capi_token&&previous.pixel_id&&!previous.capi_manual_pixel_id&&previous.capi_mode!=='auto')await setSetting(uid,'capi_manual_pixel_id',previous.pixel_id);
   await setSetting(uid,'capi_mode','auto');await setSetting(uid,'capi_account_id',a.id);await setSetting(uid,'capi_profile_id',a.profile_id);
   await setSetting(uid,'capi_include_unattributed',b.include_unattributed===true?'1':'0');
   await setSetting(uid,'pixel_id',id);await setSetting(uid,'capi_enabled','1');
  });
  return {enabled:true,mode:'auto',pixel_id:id,access:'list_verified',delivery:'pending_real_event'};
 }
 if(b.mode!=='manual')bad('Modo inválido.');
 await tx(async()=>{await lock('capi-settings:'+uid);
  const s=await getSettings(uid),entered=string(b.token);
  // Do not reuse a saved token with a different pixel without explicit entry.
  const token=entered||((s.capi_manual_pixel_id||(!s.capi_mode?s.pixel_id:''))===id?s.capi_token:'');
  if(!token||token.length>4096||token.startsWith('••••')||/\s/.test(token))bad('Informe o token da API de Conversões deste pixel.');
  await setSetting(uid,'capi_token',token);await setSetting(uid,'capi_manual_pixel_id',id);await setSetting(uid,'pixel_id',id);
  await setSetting(uid,'capi_mode','manual');await setSetting(uid,'capi_enabled','1');
 });
 return {enabled:true,mode:'manual',pixel_id:id,delivery:'pending_real_event'};
}
async function automaticCredential(uid,s,order){
 const a=await account(uid,s.capi_account_id);
 if(String(a.profile_id)!==String(s.capi_profile_id))bad('Perfil alterado. Selecione novamente o pixel.',403);
 const ids=[order.ad_id,order.adset_id,order.campaign_id].filter(Boolean);
 if(ids.length){
  const rows=await db.prepare('SELECT DISTINCT account_id FROM entities WHERE user_id=? AND id IN (?,?,?)').all(uid,order.ad_id||'',order.adset_id||'',order.campaign_id||'');
  if(!rows.length||rows.some(r=>r.account_id!==a.id))return {skip:'Pedido sem correspondência segura com a conta de anúncios selecionada.'};
 }else if(s.capi_include_unattributed!=='1')return {skip:'Pedido sem atribuição; envio de vendas sem UTMs desativado.'};
 return {token:a.token};
}
function register(route,send,throttle){
 route('GET','/api/meta/pixels',async(req,res,{user,query})=>{
  const a=await account(user.id,query.get('account_id'));send(res,200,{pixels:await checkedPixels(a)});
 });
 route('POST','/api/meta/pixels',async(req,res,{user,body})=>{
  if(body.confirmed!==true)bad('Confirme a criação do pixel na Meta.');
  await throttle(req,'pixel-create:'+user.id,10);
  const name=string(body.name);if(!name||name.length>100)bad('Informe um nome de até 100 caracteres.');
  const id=string(body.account_id);
  const result=await tx(async()=>{
   await lock('pixel-create:'+user.id+':'+id);
   const a=await account(user.id,id),list=await checkedPixels(a);
   if(list.some(p=>p.name.toLowerCase()===name.toLowerCase()))bad('Já existe um pixel com esse nome. Selecione o existente.',409);
   let r;try{r=await meta.graph(a.id+'/adspixels',a.token,{name},'POST');}catch(e){bad(graphError(e)+' Antes de repetir, atualize a lista para conferir se o pixel foi criado.',502);}
   if(!PIXEL.test(String(r.id||'')))bad('Criação não confirmada. Atualize a lista antes de repetir.',502);
   return {id:String(r.id),name};
  });
  send(res,201,{pixel:result});
 });
 route('PUT','/api/meta/capi',async(req,res,{user,body})=>{
  send(res,200,await configure(user.id,body));
 });
}
module.exports={register,account,pixels,configure,automaticCredential,graphError};
