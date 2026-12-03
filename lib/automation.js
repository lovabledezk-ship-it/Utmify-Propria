'use strict';
const {db,getSettings,setSetting,tx,lock}=require('./db');
const meta=require('./meta');
const n=v=>Number(v||0);
async function status(uid){
 const [s,accounts,connections,wa,integrations,orders,chat,proposals]=await Promise.all([
  getSettings(uid),
  db.prepare("SELECT a.id,a.name,a.last_sync,a.sync_attempt_at,a.last_error,p.oauth_expires_ms FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.enabled=1 AND a.id NOT LIKE 'act_demo%' ORDER BY a.name").all(uid),
  db.prepare("SELECT COUNT(*) AS total,COUNT(*) FILTER(WHERE enabled AND last_event_at IS NOT NULL) AS receiving FROM trackfy.wa_connections WHERE user_id=? AND enabled=true").get(uid),
  db.prepare("SELECT w.verified_at IS NOT NULL AS verified,w.config_id IS NOT NULL AS configured,EXISTS(SELECT 1 FROM trackfy.meta_login_config m WHERE m.app_id=w.app_id AND m.config_id=w.config_id) AS wrong_config FROM trackfy.wa_apps w WHERE w.platform_app LIMIT 1").get(),
  db.prepare("SELECT COUNT(*) AS total,COUNT(*) FILTER(WHERE events>0) AS receiving,MAX(last_event) AS last_event FROM integrations WHERE user_id=?").get(uid),
  db.prepare("SELECT COUNT(*) AS total,COUNT(*) FILTER(WHERE status='approved') AS paid,COUNT(*) FILTER(WHERE status='approved' AND capi_status LIKE 'enviado%') AS sent,COUNT(*) FILTER(WHERE status='approved' AND capi_status LIKE 'erro:%') AS capi_errors,COUNT(*) FILTER(WHERE status='approved' AND ad_id IS NULL AND campaign_id IS NULL AND adset_id IS NULL) AS no_ids,MAX(updated_at) AS latest FROM orders WHERE user_id=? AND platform<>'demo' AND created_at>=?").get(uid,new Date(Date.now()-7*86400000).toISOString()),
  db.prepare("SELECT COUNT(*) AS total FROM trackfy.mcp_grants WHERE user_id=? AND NOT revoked AND refresh_expires>?").get(uid,Date.now()),
  db.prepare("SELECT COUNT(*) AS total FROM trackfy.mcp_proposals WHERE user_id=? AND state='ready' AND expires_ms>?").get(uid,Date.now())
 ]);
 return {checked_at:new Date().toISOString(),automatic:s.auto_sync!=='0',interval_minutes:15,schedule:'daily',accounts:accounts.map(a=>({id:a.id,name:a.name,last_sync:a.last_sync,last_attempt:a.sync_attempt_at,has_error:!!a.last_error,expired:!!(a.oauth_expires_ms&&a.oauth_expires_ms<=Date.now()),expires_soon:!!(a.oauth_expires_ms&&a.oauth_expires_ms>Date.now()&&a.oauth_expires_ms-Date.now()<7*86400000)})),whatsapp:{connected:n(connections?.total),receiving:n(connections?.receiving),webhook_verified:!!wa?.verified,configuration_ready:!!wa?.configured&&!wa?.wrong_config,wrong_config:!!wa?.wrong_config},payments:{integrations:n(integrations?.total),receiving:n(integrations?.receiving),last_event:integrations?.last_event||null,recent_orders:n(orders?.total),recent_paid:n(orders?.paid),latest:orders?.latest||null,no_ids:n(orders?.no_ids)},pixel:{enabled:s.capi_enabled==='1',mode:s.capi_mode||'manual',sent:n(orders?.sent),errors:n(orders?.capi_errors)},chatgpt:{connected:n(chat?.total),pending:n(proposals?.total)}};
}
function register(route,send){
 route('GET','/api/automation/status',async(req,res,{user})=>send(res,200,await status(user.id)));
 route('PUT','/api/automation/settings',async(req,res,{user,body})=>{
  if(typeof body.enabled!=='boolean')throw Object.assign(Error('Configuração inválida.'),{status:400});
  await setSetting(user.id,'auto_sync',body.enabled?'1':'0');
  send(res,200,{ok:true,enabled:body.enabled});
 });
}
module.exports={register,status};
