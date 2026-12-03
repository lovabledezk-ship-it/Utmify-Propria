'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const meta=require('./meta');
const HOST='https://trackfy-nu.vercel.app',RESOURCE=HOST+'/api/mcp',SCOPE='trackfy.campaigns',CALLBACK='https://chatgpt.com/connector_platform_oauth_redirect',REDIR=/^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,150}$/;
const hex=(n=32)=>crypto.randomBytes(n).toString('hex'),hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex'),now=()=>new Date().toISOString(),err=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const str=(v,n=200)=>typeof v==='string'?v.trim().slice(0,n):'',validId=v=>/^\d{5,30}$/.test(v||''),validAccount=v=>/^act_\d{5,30}$/.test(v||'');
const validRedirect=s=>s===CALLBACK||REDIR.test(s||'');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&crypto.timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
const root=()=>{if(!process.env.CRON_SECRET||process.env.CRON_SECRET.length<20)err('Configuração indisponível.',503);return process.env.CRON_SECRET;};
const signature=(payload,user,req)=>crypto.createHmac('sha256',root()).update(payload+'\n'+user.id+'\n'+hash(req.headers.cookie||'')).digest('hex');
const authHeader=()=> 'Bearer resource_metadata="'+HOST+'/.well-known/oauth-protected-resource/api/mcp", scope="'+SCOPE+'"';
const oauthMeta={issuer:HOST,authorization_endpoint:HOST+'/api/oauth/authorize',token_endpoint:HOST+'/api/oauth/token',registration_endpoint:HOST+'/api/oauth/register',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],scopes_supported:[SCOPE],authorization_response_iss_parameter_supported:true};
const resourceMeta={resource:RESOURCE,authorization_servers:[HOST],scopes_supported:[SCOPE],bearer_methods_supported:['header'],resource_name:'Trackfy'};
const clientBy=id=>db.prepare('SELECT * FROM trackfy.mcp_clients WHERE id=?').get(id);
const grantByToken=async token=>/^[a-f0-9]{64}$/.test(token||'')?db.prepare('SELECT id,user_id,client_id,access_expires,refresh_expires FROM trackfy.mcp_grants WHERE access_hash=? AND revoked=false AND access_expires>?').get(hash(token),Date.now()):null;
function authParams(query){
 const q=Object.fromEntries(query);
 if(q.response_type!=='code'||!q.client_id||!validRedirect(q.redirect_uri)||q.code_challenge_method!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge||'')||q.scope&&q.scope!==SCOPE||q.resource&&q.resource!==RESOURCE||typeof q.state!=='string'||q.state.length>2048)err('Solicitação OAuth inválida.');
 return {client_id:q.client_id,redirect_uri:q.redirect_uri,code_challenge:q.code_challenge,state:q.state,resource:RESOURCE,scope:SCOPE};
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function html(send,res,body,script){
 const nonce=crypto.randomBytes(18).toString('base64');
 send(res,200,'<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Trackfy | Autorizar ChatGPT</title><style nonce="'+nonce+'">body{font:16px system-ui;background:#10131a;color:#f1f5f9;margin:0;padding:24px}main{max-width:460px;margin:8vh auto;padding:28px;background:#1a202b;border-radius:14px}h1{font-size:24px}p,li{line-height:1.5;color:#cbd5e1}label{display:block;margin:12px 0}input,button{box-sizing:border-box;width:100%;padding:12px;margin-top:5px;border-radius:8px;font:inherit}input{border:1px solid #526174;background:#10131a;color:white}button{border:0;background:#2563eb;color:white;cursor:pointer}button.secondary{background:#394454}#error{color:#fca5a5}</style><main><h1>Trackfy · ChatGPT</h1>'+body+'<p id="error" role="alert"></p></main><script nonce="'+nonce+'">'+script+'</script></html>',{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"});
}
function tokenResult(access,refresh){return {access_token:access,refresh_token:refresh,token_type:'Bearer',expires_in:3600,scope:SCOPE};}
const oauthError=(send,res,error='invalid_grant',status=400)=>send(res,status,{error});
const schema=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const text=(description)=>({type:'string',description});
const enumS=(values,description)=>({type:'string',enum:values,description});
const tool=(name,description,inputSchema,readOnly=true)=>({name,description,inputSchema,annotations:{readOnlyHint:readOnly,destructiveHint:false,idempotentHint:readOnly,openWorldHint:false},securitySchemes:[{type:'oauth2',scopes:[SCOPE]}],_meta:{securitySchemes:[{type:'oauth2',scopes:[SCOPE]}]}});
const objectives=['OUTCOME_SALES','OUTCOME_TRAFFIC','OUTCOME_LEADS','OUTCOME_ENGAGEMENT','OUTCOME_AWARENESS'];
const tools=[
 tool('list_ad_accounts','Lista as contas de anúncios Meta autorizadas pelo usuário conectado, sem credenciais.',schema()),
 tool('list_campaigns','Lista campanhas sincronizadas, com gastos em centavos e resultados no intervalo. Consulte list_ad_accounts antes; datas YYYY-MM-DD.',schema({account_id:text('ID act_ da conta'),from:text('Data inicial YYYY-MM-DD'),to:text('Data final YYYY-MM-DD')},['account_id','from','to'])),
 tool('propose_campaign_status','Prepara alteração de status de uma campanha existente. NÃO executa: o usuário deve aprovar no Trackfy.',schema({campaign_id:text('ID real da campanha'),status:enumS(['ACTIVE','PAUSED'],'Novo status')},['campaign_id','status']),false),
 tool('propose_campaign_budget','Prepara alteração de orçamento diário de uma campanha que já possui orçamento diário. Valor em centavos da moeda da conta. Não executa; aprovação no Trackfy.',schema({campaign_id:text('ID da campanha'),daily_budget_cents:{type:'integer',minimum:1,maximum:100000000}},['campaign_id','daily_budget_cents']),false),
 tool('propose_create_campaign','Prepara criação somente da estrutura de campanha PAUSADA, sem anúncios/conjuntos e sem gasto. O usuário revisa e aprova no Trackfy. Não use para categorias especiais.',schema({account_id:text('ID act_ da conta'),name:text('Nome da campanha'),objective:enumS(objectives,'Objetivo Meta'),no_special_category:{type:'boolean',description:'Verdadeiro somente se o usuário confirmou que não é categoria especial'}},['account_id','name','objective','no_special_category']),false),
 tool('propose_create_pixel','Prepara criação de pixel na conta autorizada; execução depende de permissões e suporte Meta. Não instala código no site. Aprovação no Trackfy.',schema({account_id:text('ID act_ da conta'),name:text('Nome do pixel')},['account_id','name']),false),
 tool('get_proposal_status','Consulta o resultado de uma proposta criada pelo ChatGPT para esta conta.',schema({proposal_id:text('ID retornado na proposta')},['proposal_id'])),
 tool('tracking_setup','Consulta se o rastreamento de compras via CAPI foi configurado e fornece parâmetros UTM; não revela tokens nem dados pessoais.',schema())
];
async function account(uid,id){
 if(!validAccount(id))err('Conta inválida.');
 const a=await db.prepare('SELECT a.id,a.name,a.currency,p.token FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.id=? AND a.enabled=1').get(uid,id);
 if(!a?.token)err('Conta não conectada ou não autorizada.',403);
 return a;
}
async function campaign(uid,id){
 if(!validId(id))err('ID da campanha inválido.');
 const e=await db.prepare("SELECT e.id,e.name,e.status,e.daily_budget,e.account_id FROM entities e WHERE e.user_id=? AND e.id=? AND e.level='campaign'").get(uid,id);
 if(!e)err('Campanha não encontrada.',404);
 return e;
}
async function snapshot(uid,id){
 const local=await campaign(uid,id),a=await account(uid,local.account_id);
 let live;try{live=await meta.graph(id,a.token,{fields:'id,name,status,daily_budget,account_id'});}catch{err('Não foi possível verificar a campanha na Meta.',502);}
 if(String(live.id)!==id||'act_'+String(live.account_id).replace(/^act_/,'')!==a.id)err('Campanha não pertence à conta selecionada.',403);
 return {campaign_id:id,account_id:a.id,account_name:a.name,currency:a.currency,name:String(live.name||local.name).slice(0,150),status:live.status,budget:Number(live.daily_budget)||null};
}
function dateRange(from,to){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(to||'')||!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||from>to||Date.parse(to)-Date.parse(from)>90*86400000)err('Informe intervalo válido de até 91 dias.');
}
async function createProposal(g,kind,payload){
 const id=hex(16),expires=Date.now()+30*60000;
 await tx(async()=>{await lock('mcp-proposal:'+g.user_id);const n=(await db.prepare('SELECT COUNT(*) AS n FROM trackfy.mcp_proposals WHERE user_id=? AND created_at>=?').get(g.user_id,now().slice(0,10))).n;if(n>=50)err('Limite diário de propostas atingido.',429);await db.prepare("INSERT INTO trackfy.mcp_proposals(id,user_id,grant_id,kind,payload,state,created_at,expires_ms) VALUES (?,?,?,?,?,'ready',?,?)").run(id,g.user_id,g.id,kind,JSON.stringify(payload),now(),expires);});
 return {proposal_id:id,state:'ready',kind,review:payload,expires_at:new Date(expires).toISOString(),approval_url:HOST+'/#/chatgpt?proposal='+id,message:'Nenhuma alteração foi aplicada. Peça ao usuário que abra o link, revise e aprove.'};
}
async function call(g,name,b){
 const uid=g.user_id;
 if(name==='list_ad_accounts')return {accounts:await db.prepare("SELECT a.id,a.name,a.currency,a.last_sync FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.enabled=1 AND a.id NOT LIKE 'act_demo%' ORDER BY a.name LIMIT 100").all(uid)};
 if(name==='list_campaigns'){
  const a=await account(uid,b.account_id);dateRange(b.from,b.to);
  const rows=await db.prepare("SELECT e.id,e.name,e.status,e.effective_status,e.daily_budget,COALESCE(SUM(i.spend),0) AS spend_cents,COALESCE(SUM(i.impressions),0) AS impressions,COALESCE(SUM(i.clicks),0) AS clicks,COALESCE(SUM(i.fb_purchases),0) AS meta_reported_purchases FROM entities e LEFT JOIN insights i ON i.user_id=e.user_id AND i.campaign_id=e.id AND i.account_id=e.account_id AND i.date BETWEEN ? AND ? WHERE e.user_id=? AND e.account_id=? AND e.level='campaign' GROUP BY e.id,e.name,e.status,e.effective_status,e.daily_budget ORDER BY spend_cents DESC LIMIT 100").all(b.from,b.to,uid,a.id);
  const sales=await db.prepare("SELECT campaign_id,COUNT(*) AS approved_orders,SUM(amount) AS revenue_cents FROM orders WHERE user_id=? AND status='approved' AND approved_at>=? AND approved_at<? AND campaign_id IS NOT NULL GROUP BY campaign_id").all(uid,b.from+'T03:00:00.000Z',new Date(Date.parse(b.to+'T03:00:00Z')+86400000).toISOString());
  const by=new Map(sales.map(s=>[s.campaign_id,s]));return {account:{id:a.id,name:a.name,currency:a.currency},from:b.from,to:b.to,campaigns:rows.map(r=>({...r,approved_orders:by.get(r.id)?.approved_orders||0,revenue_cents:by.get(r.id)?.revenue_cents||0})),note:'Dados sincronizados, não necessariamente em tempo real; vendas do Trackfy atribuídas por ID da campanha, Meta pode usar outra janela de atribuição. Vendas em centavos de reais, no fuso de Brasília; gastos na moeda da conta.'};
 }
 if(name==='tracking_setup'){
  const {getSettings}=require('./db'),s=await getSettings(uid);return {pixel_id:s.pixel_id||null,capi_enabled:s.capi_enabled==='1',capi_mode:s.capi_mode||'manual',capi_token_configured:s.capi_mode==='auto'?!!s.capi_account_id&&!!s.capi_profile_id:!!s.capi_token,utm_parameters:'utm_source=facebook&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}',script_url:HOST+'/utms.js',dashboard_url:HOST+'/#/utms',note:'Configuração não comprova recebimento de eventos. Instale no site com consentimento e integre o webhook de pagamento.'};
 }
 if(name==='get_proposal_status'){
  if(!/^[a-f0-9]{32}$/.test(b.proposal_id||''))err('Proposta inválida.');
  const p=await db.prepare('SELECT id,kind,state,result,expires_ms FROM trackfy.mcp_proposals WHERE id=? AND user_id=? AND grant_id=?').get(b.proposal_id,uid,g.id);if(!p)err('Proposta não encontrada.',404);return p;
 }
 if(name==='propose_campaign_status'||name==='propose_campaign_budget'){
  const s=await snapshot(uid,b.campaign_id);if(!['ACTIVE','PAUSED'].includes(s.status))err('Somente campanhas ativas ou pausadas podem ser alteradas.');
  if(name==='propose_campaign_status'){if(!['ACTIVE','PAUSED'].includes(b.status)||s.status===b.status)err('Status inválido ou já aplicado.');return createProposal(g,'status',{...s,new_status:b.status});}
  if(!s.budget||!Number.isSafeInteger(b.daily_budget_cents)||b.daily_budget_cents<1||b.daily_budget_cents>100000000||s.budget===b.daily_budget_cents)err('Orçamento inválido, igual ao atual ou campanha sem orçamento diário.');
  return createProposal(g,'budget',{...s,new_budget:b.daily_budget_cents});
 }
 if(name==='propose_create_campaign'||name==='propose_create_pixel'){
  const a=await account(uid,b.account_id),n=str(b.name,120);if(!n)err('Informe o nome.');
  const payload={account_id:a.id,account_name:a.name,currency:a.currency,name:n};
  if(name==='propose_create_campaign'){if(!objectives.includes(b.objective)||b.no_special_category!==true)err('Objetivo inválido ou categoria especial não confirmada.');return createProposal(g,'campaign',{...payload,objective:b.objective,status:'PAUSED'});}
  return createProposal(g,'pixel',payload);
 }
 err('Ferramenta não encontrada.',404);
}
async function applyProposal(user,p){
 const b=JSON.parse(p.payload),a=await account(user.id,b.account_id);
 if(p.kind==='status'||p.kind==='budget'){
  const fresh=await snapshot(user.id,b.campaign_id);
  if(fresh.account_id!==b.account_id||fresh.status!==b.status||fresh.budget!==b.budget||fresh.currency!==b.currency)err('A campanha mudou após a proposta. Gere uma nova proposta.',409);
  await meta.graph(b.campaign_id,a.token,p.kind==='status'?{status:b.new_status}:{daily_budget:String(b.new_budget)},'POST');
  const checked=await snapshot(user.id,b.campaign_id);
  if(p.kind==='status'&&checked.status!==b.new_status||p.kind==='budget'&&checked.budget!==b.new_budget)err('A Meta ainda não confirmou a alteração.',502);
  if(p.kind==='status')await db.prepare('UPDATE entities SET status=? WHERE user_id=? AND id=?').run(checked.status,user.id,b.campaign_id);
  else await db.prepare('UPDATE entities SET daily_budget=? WHERE user_id=? AND id=?').run(checked.budget,user.id,b.campaign_id);
  return checked;
 }
 const params=p.kind==='campaign'?{name:b.name,objective:b.objective,buying_type:'AUCTION',status:'PAUSED',special_ad_categories:'["NONE"]'}:{name:b.name};
 const r=await meta.graph(a.id+'/'+(p.kind==='campaign'?'campaigns':'adspixels'),a.token,params,'POST');
 const id=String(r.id||'');if(!validId(id))err('A Meta não confirmou a criação.',502);
 const checked=await meta.graph(id,a.token,{fields:p.kind==='campaign'?'id,name,status':'id,name'});
 if(String(checked.id)!==id||p.kind==='campaign'&&checked.status!=='PAUSED')err('Criação enviada, mas a Meta não confirmou os dados.',502);
 return checked;
}
function register(route,send,throttle){
 route('GET','/.well-known/oauth-protected-resource/api/mcp',async(req,res)=>send(res,200,resourceMeta),{auth:false});
 route('GET','/.well-known/oauth-protected-resource',async(req,res)=>send(res,200,resourceMeta),{auth:false});
 route('GET','/.well-known/oauth-authorization-server',async(req,res)=>send(res,200,oauthMeta),{auth:false});
 route('POST','/api/oauth/register',async(req,res,{body})=>{
  await throttle(req,'mcp-register',20);
  const redirects=body.redirect_uris;
  if(!Array.isArray(redirects)||redirects.length!==1||!validRedirect(redirects[0])||body.token_endpoint_auth_method&&body.token_endpoint_auth_method!=='none')return oauthError(send,res,'invalid_client_metadata');
  const id=hex(24);await db.prepare('INSERT INTO trackfy.mcp_clients(id,redirect_uri,created_at) VALUES (?,?,?)').run(id,redirects[0],now());
  send(res,201,{client_id:id,redirect_uris:redirects,client_id_issued_at:Math.floor(Date.now()/1000),client_name:'ChatGPT Trackfy',token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code'],scope:SCOPE});
 },{auth:false});
 route('GET','/api/oauth/authorize',async(req,res,{user,query})=>{
  const q=authParams(query),c=await clientBy(q.client_id);if(!c||c.redirect_uri!==q.redirect_uri)err('Cliente OAuth inválido.',400);
  if(!user)return html(send,res,'<p>Entre com sua conta do Trackfy para autorizar o ChatGPT.</p><form id="login"><label>E-mail<input type="email" name="email" autocomplete="email" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><button>Entrar</button></form>',"document.getElementById('login').onsubmit=async e=>{e.preventDefault();const f=e.target;f.querySelector('button').disabled=true;try{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});if(!r.ok){const j=await r.json();throw Error(j.error||'Falha no login');}location.reload();}catch(e){document.getElementById('error').textContent=e.message;f.querySelector('button').disabled=false;}};");
  const payload=Buffer.from(JSON.stringify({...q,exp:Date.now()+10*60000})).toString('base64url'),proof=signature(payload,user,req);
  html(send,res,'<p>Conectando a conta <b>'+escape(user.name)+'</b>.</p><ul><li>Consultar contas, campanhas, gastos e vendas agregadas.</li><li>Preparar propostas de status, orçamento, campanha e pixel.</li><li>Alterações reais precisam ser aprovadas no painel do Trackfy.</li><li>Você pode revogar o acesso a qualquer momento.</li></ul><button id="allow">Autorizar ChatGPT</button><button class="secondary" id="deny">Cancelar</button><p><a style="color:#9bbcff" href="'+HOST+'/#/chatgpt" target="_blank" rel="noopener">Ver integrações</a></p>',"const payload="+JSON.stringify(payload)+",proof="+JSON.stringify(proof)+";async function decide(allow){document.getElementById('allow').disabled=true;document.getElementById('deny').disabled=true;try{const r=await fetch('/api/oauth/approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,proof,allow})});const j=await r.json();if(!r.ok)throw Error(j.error||'Não autorizado');location.assign(j.redirect);}catch(e){document.getElementById('error').textContent=e.message;document.getElementById('allow').disabled=false;document.getElementById('deny').disabled=false;}}document.getElementById('allow').onclick=()=>decide(true);document.getElementById('deny').onclick=()=>decide(false);");
 },{auth:false});
 route('POST','/api/oauth/approve',async(req,res,{user,body})=>{
  if(req.headers.origin!==HOST||typeof body.payload!=='string'||body.payload.length>10000||!eq(body.proof,signature(body.payload,user,req)))err('Autorização inválida.',403);
  let q;try{q=JSON.parse(Buffer.from(body.payload,'base64url').toString('utf8'));}catch{err('Autorização inválida.');}
  const c=await clientBy(q.client_id);if(!c||c.redirect_uri!==q.redirect_uri||!validRedirect(q.redirect_uri)||q.exp<Date.now()||q.resource!==RESOURCE)err('Autorização expirada.');
  const u=new URL(q.redirect_uri);u.searchParams.set('iss',HOST);u.searchParams.set('state',q.state);
  if(body.allow!==true)u.searchParams.set('error','access_denied');else{
   const code=hex();await db.prepare('INSERT INTO trackfy.mcp_codes(hash,client_id,user_id,redirect_uri,challenge,expires_ms) VALUES (?,?,?,?,?,?)').run(hash(code),q.client_id,user.id,q.redirect_uri,q.code_challenge,Date.now()+120000);u.searchParams.set('code',code);
  }
  send(res,200,{redirect:u.toString()});
 });
 route('POST','/api/oauth/token',async(req,res,{body})=>{
  const b=Buffer.isBuffer(body)?Object.fromEntries(new URLSearchParams(body.toString('utf8'))):body,c=await clientBy(b.client_id||'');
  if(!c||b.resource&&b.resource!==RESOURCE)return oauthError(send,res,'invalid_client');
  const a=hex(),r=hex(),t=Date.now();let result;
  await tx(async()=>{
   if(b.grant_type==='authorization_code'){
    if(!/^[a-f0-9]{64}$/.test(b.code||'')||!/^[A-Za-z0-9._~-]{43,128}$/.test(b.code_verifier||'')||b.redirect_uri!==c.redirect_uri)return;
    const code=await db.prepare('SELECT * FROM trackfy.mcp_codes WHERE hash=? AND client_id=? FOR UPDATE').get(hash(b.code),c.id);
    if(!code||code.expires_ms<=t||code.redirect_uri!==b.redirect_uri||!eq(code.challenge,crypto.createHash('sha256').update(b.code_verifier).digest('base64url')))return;
    await db.prepare('DELETE FROM trackfy.mcp_codes WHERE hash=?').run(hash(b.code));
    await db.prepare('INSERT INTO trackfy.mcp_grants(id,user_id,client_id,access_hash,refresh_hash,access_expires,refresh_expires,created_at) VALUES (?,?,?,?,?,?,?,?)').run(hex(16),code.user_id,c.id,hash(a),hash(r),t+3600000,t+30*86400000,now());result=tokenResult(a,r);
   }else if(b.grant_type==='refresh_token'&&/^[a-f0-9]{64}$/.test(b.refresh_token||'')){
    const g=await db.prepare('SELECT id,refresh_expires FROM trackfy.mcp_grants WHERE refresh_hash=? AND client_id=? AND revoked=false FOR UPDATE').get(hash(b.refresh_token),c.id);
    if(!g||g.refresh_expires<=t||b.scope&&b.scope!==SCOPE)return;
    await db.prepare('UPDATE trackfy.mcp_grants SET access_hash=?,refresh_hash=?,access_expires=?,refresh_expires=? WHERE id=?').run(hash(a),hash(r),t+3600000,t+30*86400000,g.id);result=tokenResult(a,r);
   }
  });
  if(!result)return oauthError(send,res);send(res,200,result);
 },{auth:false,raw:true});
 route('GET','/api/mcp',async(req,res)=>send(res,405,{error:'Use MCP Streamable HTTP POST.'},{Allow:'POST'}),{auth:false});
 route('POST','/api/mcp',async(req,res,{body})=>{
  if(req.headers.origin&&!['https://chatgpt.com',HOST].includes(req.headers.origin))return send(res,403,{error:'Origem inválida.'});
  if(!body||body.jsonrpc!=='2.0'||typeof body.method!=='string')return send(res,400,{jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}});
  if(body.id===undefined)return send(res,202,'');
  const answer=result=>send(res,200,{jsonrpc:'2.0',id:body.id,result}),error=(code,message)=>send(res,200,{jsonrpc:'2.0',id:body.id,error:{code,message}});
  if(body.method==='initialize'){const v=body.params?.protocolVersion;return answer({protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(v)?v:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'trackfy',version:'1.0.0'},instructions:'Dados privados exigem OAuth. Alterações são propostas, nunca executadas sem aprovação no painel Trackfy.'});}
  if(body.method==='ping')return answer({});
  if(body.method==='tools/list')return answer({tools});
  if(body.method!=='tools/call')return error(-32601,'Method not found');
  const bearer=/^Bearer ([a-f0-9]{64})$/i.exec(String(req.headers.authorization||''));
  const g=bearer?await grantByToken(bearer[1]):null;
  if(!g)return send(res,401,{error:'invalid_token'},{'WWW-Authenticate':authHeader()});
  try{const result=await call(g,body.params?.name,body.params?.arguments||{});return answer({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});}
  catch(e){return answer({content:[{type:'text',text:e.status?e.message:'Falha ao consultar o Trackfy.'}],isError:true});}
 },{auth:false});
 route('GET','/api/chatgpt',async(req,res,{user})=>{
  const grants=await db.prepare('SELECT id,created_at,access_expires,refresh_expires,revoked FROM trackfy.mcp_grants WHERE user_id=? ORDER BY created_at DESC LIMIT 30').all(user.id);
  const proposals=await db.prepare('SELECT id,kind,payload,state,result,created_at,expires_ms FROM trackfy.mcp_proposals WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(user.id);
  const accounts=await db.prepare("SELECT a.id,a.name,a.currency,a.last_sync FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.enabled=1 AND a.id NOT LIKE 'act_demo%' ORDER BY a.name LIMIT 100").all(user.id);
  send(res,200,{grants,accounts,checked_at:now(),proposals:proposals.map(p=>({...p,payload:JSON.parse(p.payload),result:p.result?JSON.parse(p.result):null}))});
 });
 route('POST','/api/chatgpt/revoke',async(req,res,{user,body})=>{
  if(req.headers.origin!==HOST)err('Origem inválida.',403);
  await db.prepare('UPDATE trackfy.mcp_grants SET revoked=true WHERE user_id=? AND id=?').run(user.id,str(body.id,32));
  await db.prepare("UPDATE trackfy.mcp_proposals SET state='cancelled' WHERE user_id=? AND grant_id=? AND state='ready'").run(user.id,str(body.id,32));send(res,200,{ok:true});
 });
 route('POST','/api/chatgpt/proposals/:id',async(req,res,{user,body,params})=>{
  if(req.headers.origin!==HOST||!['approve','cancel'].includes(body.action)||!/^[a-f0-9]{32}$/.test(params.id))err('Solicitação inválida.',403);
  const p=await db.prepare('SELECT p.* FROM trackfy.mcp_proposals p JOIN trackfy.mcp_grants g ON g.id=p.grant_id AND g.user_id=p.user_id WHERE p.id=? AND p.user_id=? AND g.revoked=false AND g.refresh_expires>?').get(params.id,user.id,Date.now());
  if(!p||p.state!=='ready'||p.expires_ms<=Date.now())err('Proposta expirada, cancelada ou já processada.',409);
  const next=body.action==='cancel'?'cancelled':'sending';
  if(!(await db.prepare("UPDATE trackfy.mcp_proposals SET state=? WHERE id=? AND user_id=? AND state='ready' AND expires_ms>? AND EXISTS(SELECT 1 FROM trackfy.mcp_grants g WHERE g.id=trackfy.mcp_proposals.grant_id AND g.user_id=trackfy.mcp_proposals.user_id AND NOT g.revoked AND g.refresh_expires>?)").run(next,p.id,user.id,Date.now(),Date.now())).changes)err('Proposta já processada.',409);
  if(next==='cancelled')return send(res,200,{ok:true});
  let result;
  try{result=await applyProposal(user,p);}catch(e){await db.prepare("UPDATE trackfy.mcp_proposals SET state='uncertain',result=? WHERE id=? AND user_id=?").run(JSON.stringify({error:e.status?e.message:'A Meta não confirmou a ação. Confira o Gerenciador de Anúncios antes de repetir.'}),p.id,user.id);return send(res,502,{error:'A ação não foi confirmada. Veja o histórico e confira a Meta antes de repetir.'});}
  await db.prepare("UPDATE trackfy.mcp_proposals SET state='done',result=? WHERE id=? AND user_id=?").run(JSON.stringify(result),p.id,user.id);send(res,200,{ok:true,result});
 });
}
module.exports={register,authParams,validRedirect,tools,resourceMeta,oauthMeta,dateRange,call};
