'use strict';
const crypto=require('node:crypto');
const {db,tx,lock}=require('./db');
const {encrypt,decrypt}=require('./whatsapp');
const meta=require('./meta');
const models=['gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol','gpt-6.2-astra'];
const objectives=['OUTCOME_SALES','OUTCOME_TRAFFIC','OUTCOME_LEADS','OUTCOME_ENGAGEMENT','OUTCOME_AWARENESS'];
const clean=(v,n=250)=>typeof v==='string'?v.trim().slice(0,n):'';
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const admin=u=>{if(u?.role!=='admin')bad('Acesso exclusivo do administrador.',403);};
const root=()=>{if(!process.env.CRON_SECRET||process.env.CRON_SECRET.length<20)bad('Configuração segura indisponível.',503);return process.env.CRON_SECRET;};
const day=()=>new Date().toISOString().slice(0,10);
const config=()=>db.prepare('SELECT * FROM trackfy.ai_config WHERE singleton=true').get();
function publicConfig(c,u){
 return {available:!!c&&(u.role==='admin'||c.clients_enabled),configured:!!c,model:c?.model||models[0],...(u.role==='admin'?{clients_enabled:!!c?.clients_enabled,daily_limit:c?.daily_limit||30,models}:{})};
}
async function reserve(uid,limit){
 return tx(async()=>{
  await lock('ai-global:'+day());
  const d=day(),total=(await db.prepare('SELECT COALESCE(SUM(requests),0) AS n FROM trackfy.ai_usage WHERE day=?').get(d)).n;
  const own=(await db.prepare('SELECT requests FROM trackfy.ai_usage WHERE user_id=? AND day=?').get(uid,d))?.requests||0;
  if(total>=limit||own>=Math.min(limit,15))bad('Limite diário de uso da IA atingido.',429);
  await db.prepare('INSERT INTO trackfy.ai_usage(user_id,day,requests) VALUES (?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET requests=trackfy.ai_usage.requests+1').run(uid,d);
 });
}
function requestBody(prompt,history,model){
 const input=history.slice(-6).filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string').map(m=>({role:m.role,content:clean(m.content,4000)}));
 input.push({role:'user',content:prompt});
 return {model,store:false,max_output_tokens:2500,reasoning:{effort:'low'},text:{format:{type:'json_schema',name:'trackfy_assistant',strict:true,schema:{type:'object',properties:{answer:{type:'string'},proposal:{type:'object',properties:{kind:{type:'string',enum:['none','campaign','pixel']},name:{type:'string'},objective:{type:'string',enum:['',...objectives]}},required:['kind','name','objective'],additionalProperties:false}},required:['answer','proposal'],additionalProperties:false}}},instructions:'Você é o assistente de marketing do Trackfy. Responda em português do Brasil. Ajude a estruturar campanhas Meta Ads, criativos, UTMs, Pixel, CAPI e rastreamento de sites. Diferencie recomendações de ações reais. Não afirme ter publicado, conectado, verificado ou instalado algo; não invente IDs, métricas ou dados do site. Solicite informações faltantes. Não peça senhas, chaves, dados pessoais de consumidores ou tokens. Considere consentimento, políticas de anúncios e categorias especiais; nunca recomende evasão de revisão. Para compras, use confirmação de pagamento no servidor e event_id idêntico no navegador e servidor. Você não possui acesso a sites, contas, ferramentas externas nem pode executar alterações. Se sugerir uma campanha, descreva nome, objetivo, orçamento sugerido, público, criativos, destino, parâmetros e validações, como um plano para revisão. Quando o usuário pedir criação de campanha ou pixel, preencha proposal com tipo, nome e objetivo compatível; use none para outras perguntas. O sistema apresenta a sugestão para aprovação, jamais executa automaticamente. Não inclua código executável em proposal.',input};
}
async function ask(prompt,history,model,key,fetchImpl=fetch){
 const body=requestBody(prompt,history,model);let r,j;
 try{r=await fetchImpl('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(40000),redirect:'error'});j=await r.json();}catch{bad('A API da OpenAI não respondeu. Verifique a conexão.',502);}
 if(!r.ok||j.error)bad(r.status===429?'Limite ou saldo da API OpenAI indisponível.':r.status===401?'Chave OpenAI inválida. O administrador deve atualizar a configuração.':'A API OpenAI recusou a solicitação. Verifique modelo e faturamento.',r.status===429?429:502);
 const text=(j.output||[]).flatMap(x=>x.type==='message'?(x.content||[]).filter(c=>c.type==='output_text').map(c=>c.text):[]).join('\n').trim();
 if(!text)bad('A IA não retornou texto. Tente uma solicitação mais específica.',502);
 let parsed;try{parsed=JSON.parse(text);}catch{if(j.status==='incomplete')bad('Resposta interrompida pelo limite de tokens. Peça uma resposta mais curta.',502);bad('Resposta inesperada da IA. Tente novamente.',502);}
 const p=parsed.proposal||{};
 const proposal=['campaign','pixel'].includes(p.kind)&&clean(p.name,120)&&(p.kind==='pixel'||objectives.includes(p.objective))?{kind:p.kind,name:clean(p.name,120),objective:p.objective}:null;
 if(!clean(parsed.answer,16000))bad('Resposta vazia da IA.',502);
 return {text:clean(parsed.answer,16000),proposal,incomplete:j.status==='incomplete'};
}
function actionPayload(b){
 const kind=b.kind,account=clean(b.account_id,40),name=clean(b.name,120);
 if(!['campaign','pixel'].includes(kind)||!/^act_\d{5,30}$/.test(account)||!name)bad('Informe conta de anúncios real, nome e tipo de ação.');
 if(kind==='pixel')return {kind,account_id:account,params:{name}};
 if(!objectives.includes(b.objective))bad('Objetivo inválido.');
 if(b.no_special_category!==true)bad('Confirme que a campanha não pertence a uma categoria especial. Caso pertença, crie-a no Gerenciador de Anúncios.');
 return {kind,account_id:account,params:{name,objective:b.objective,status:'PAUSED',special_ad_categories:'[]',is_adset_budget_sharing_enabled:'0'}};
}
async function account(uid,id){
 const a=await db.prepare('SELECT a.id,a.name,a.currency,p.token FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.id=? AND a.enabled=1').get(uid,id);
 if(!a?.token)bad('Conta real não conectada ou não ativada no Trackfy.',403);
 return a;
}
function register(route,send){
 route('GET','/api/ai/status',async(req,res,{user})=>send(res,200,publicConfig(await config(),user)));
 route('PUT','/api/ai/config',async(req,res,{user,body})=>{
  admin(user);const current=await config(),key=clean(body.api_key,500),model=clean(body.model,50),limit=Number(body.daily_limit);
  if(!models.includes(model)||!Number.isSafeInteger(limit)||limit<1||limit>200||key&&!/^sk-[A-Za-z0-9_-]{15,}$/.test(key)||!key&&!current)bad('Informe uma chave de API, modelo e limite diário válidos.');
  const cipher=key?encrypt(key,root(),'trackfy-openai'):current.secret_cipher;
  await db.prepare('INSERT INTO trackfy.ai_config(singleton,secret_cipher,model,clients_enabled,daily_limit,updated_at) VALUES(true,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET secret_cipher=excluded.secret_cipher,model=excluded.model,clients_enabled=excluded.clients_enabled,daily_limit=excluded.daily_limit,updated_at=excluded.updated_at').run(cipher,model,body.clients_enabled===true,limit,new Date().toISOString());
  send(res,200,publicConfig(await config(),user));
 });
 route('POST','/api/ai/chat',async(req,res,{user,body})=>{
  const c=await config();if(!c||user.role!=='admin'&&!c.clients_enabled)bad('Assistente IA ainda não habilitado pelo administrador.',403);
  const prompt=clean(body.prompt,6000);if(!prompt)bad('Escreva uma solicitação.');
  const history=Array.isArray(body.history)?body.history:[];
  await reserve(user.id,c.daily_limit);
  const key=decrypt(c.secret_cipher,root(),'trackfy-openai');
  send(res,200,await ask(prompt,history,c.model,key));
 });
 route('GET','/api/ai/accounts',async(req,res,{user})=>{
  const rows=await db.prepare("SELECT a.id,a.name,a.currency FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.enabled=1 AND a.id NOT LIKE 'act_demo%' ORDER BY a.name").all(user.id);
  send(res,200,{accounts:rows});
 });
 route('GET','/api/ai/pixels',async(req,res,{user,query})=>{
  const a=await account(user.id,clean(query.get('account'),40));
  try{const j=await meta.graph(a.id+'/adspixels',a.token,{fields:'id,name',limit:100});send(res,200,{pixels:(j.data||[]).filter(p=>/^\d{5,30}$/.test(String(p.id))).map(p=>({id:String(p.id),name:clean(p.name,120)})),more:!!j.paging?.next});}
  catch{bad('Não foi possível listar os pixels. Verifique as permissões da conta Meta.',400);}
 });
 route('GET','/api/ai/actions',async(req,res,{user})=>{
  const rows=await db.prepare('SELECT id,kind,account_id,payload,state,external_id,created_at FROM trackfy.ai_actions WHERE user_id=? ORDER BY created_at DESC LIMIT 50').all(user.id);
  send(res,200,{actions:rows.map(r=>({...r,payload:JSON.parse(r.payload)}))});
 });
 route('POST','/api/ai/actions',async(req,res,{user,body})=>{
  const p=actionPayload(body);await account(user.id,p.account_id);
  const id=crypto.randomBytes(16).toString('hex'),now=new Date().toISOString();
  await tx(async()=>{await lock('ai-actions:'+user.id);const n=(await db.prepare('SELECT COUNT(*) AS n FROM trackfy.ai_actions WHERE user_id=? AND created_at>=?').get(user.id,day())).n;if(n>=30)bad('Limite diário de ações atingido.',429);await db.prepare("INSERT INTO trackfy.ai_actions(id,user_id,kind,account_id,payload,state,created_at,updated_at) VALUES (?,?,?,?,?,'ready',?,?)").run(id,user.id,p.kind,p.account_id,JSON.stringify(p.params),now,now);});
  send(res,201,{id,...p});
 });
 route('POST','/api/ai/actions/:id/execute',async(req,res,{user,body,params})=>{
  if(body.confirmed!==true||!/^[a-f0-9]{32}$/.test(params.id))bad('Confirme a ação revisada.');
  const action=await db.prepare('SELECT * FROM trackfy.ai_actions WHERE id=? AND user_id=?').get(params.id,user.id);
  if(!action)bad('Ação não encontrada.',404);
  if(action.state!=='ready')bad('Esta ação já foi enviada. Confira o histórico e a Meta antes de repetir.',409);
  const a=await account(user.id,action.account_id);
  const changed=await db.prepare("UPDATE trackfy.ai_actions SET state='sending',updated_at=? WHERE id=? AND user_id=? AND state='ready'").run(new Date().toISOString(),action.id,user.id);
  if(!changed.changes)bad('Ação já iniciada.',409);
  let id;
  try{const p=JSON.parse(action.payload);const j=await meta.graph(a.id+'/'+(action.kind==='campaign'?'campaigns':'adspixels'),a.token,p,'POST');id=String(j.id||'');if(!/^\d{5,30}$/.test(id))throw Error('Missing ID');}
  catch{await db.prepare("UPDATE trackfy.ai_actions SET state='uncertain',updated_at=? WHERE id=? AND user_id=?").run(new Date().toISOString(),action.id,user.id);bad('A Meta não confirmou a criação. Confira permissões e o Gerenciador de Anúncios antes de tentar novamente. O endpoint de criação de pixel pode não estar disponível para sua conta.',502);}
  await db.prepare("UPDATE trackfy.ai_actions SET state='created',external_id=?,updated_at=? WHERE id=? AND user_id=?").run(id,new Date().toISOString(),action.id,user.id);
  send(res,200,{ok:true,id,kind:action.kind,status:action.kind==='campaign'?'PAUSED':'created'});
 });
}
module.exports={register,actionPayload,requestBody,ask,publicConfig};
