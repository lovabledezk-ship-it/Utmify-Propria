'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const central=require('../lib/whatsapp-central'),wa=require('../lib/whatsapp'),{db}=require('../lib/db'),{handler}=require('../server');
const id='abcdef0123456789abcdef02',appId='12345678900001',waba='12345678900002',phone='12345678900003',phone2='12345678900004',root='test-only-root-secret-1234567890',secret='123456789abcdef0123456789abcdef0';
const change=p=>({field:'messages',value:{metadata:{phone_number_id:p},messages:[{id:'wamid.TEST',from:'5511999999999',type:'text',timestamp:String(Math.floor(Date.now()/1000)),text:{body:'teste'}}]}});
test('Central WhatsApp: roteia cada número por WABA, não mistura contas',()=>{
 const d={object:'whatsapp_business_account',entry:[{id:waba,changes:[change(phone),change(phone2),change(phone),{field:'history',value:{}}]},{id:'12345678900005',changes:[change(phone)]}]};
 const targets=central.routeTargets(d);assert.equal(targets.length,3);
 assert.equal(targets[0].waba,waba);assert.equal(targets[0].phone,phone);assert.equal(targets[0].entry.length,2);assert.equal(targets[1].phone,phone2);
 assert.deepEqual(central.routeTargets({object:'page',entry:d.entry}),[]);
 assert.deepEqual(central.idsFrom({waba_id:waba,waba_ids:[waba,'12345678900005']}),[waba,'12345678900005']);
 assert.throws(()=>central.idsFrom({waba_id:'https://example.invalid'}));
});
test('Central WhatsApp: Graph API host fixo, token no servidor e erros sem segredos',async()=>{
 const result=await central.graph('oauth/access_token',{query:{client_id:appId,client_secret:'test-secret',code:'test-code'},fetchImpl:async(url,opts)=>{
  assert.equal(url.origin,'https://graph.facebook.com');assert.equal(url.pathname,'/v27.0/oauth/access_token');assert.equal(url.searchParams.get('code'),'test-code');assert.equal(opts.redirect,'error');return new Response(JSON.stringify({access_token:'test-token'}));
 }});
 assert.equal(result.access_token,'test-token');
 await assert.rejects(central.graph('123/phone_numbers',{token:'test-token',secret,fetchImpl:async(url,opts)=>{assert.equal(opts.headers.Authorization,'Bearer test-token');assert.ok(url.searchParams.get('appsecret_proof'));return new Response(JSON.stringify({error:{code:190,message:'sensitive-token'}}),{status:400});}}),e=>e.message.includes('190')&&!e.message.includes('sensitive-token'));
});
test('Central WhatsApp: webhook valida assinatura, WABA e número; gestão privada',async t=>{
 const prev=process.env.CRON_SECRET;process.env.CRON_SECRET=root;
 const app={id,user_id:1,app_id:appId,platform_app:true,secret_cipher:wa.encrypt(secret,root,id)};const looked=[];
 t.mock.method(db,'prepare',sql=>({
  async get(...args){if(sql.includes('wa_apps'))return app;if(sql.includes('wa_connections')){looked.push(args);return undefined;}throw Error('Unexpected SQL');},
  async run(){if(sql.includes('verified_at'))return {changes:1};throw Error('Unexpected SQL');}
 }));
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const url=base+'/api/wa/app-webhook/'+id,q=new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':wa.verifyToken('app:'+id,root),'hub.challenge':'1234'});
  let res=await fetch(url+'?'+q);assert.equal(res.status,200);assert.equal(await res.text(),'1234');
  q.set('hub.verify_token','wrong');assert.equal((await fetch(url+'?'+q)).status,403);
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:waba,changes:[change(phone),change(phone2)]}]});
  const sig='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
  res=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':sig},body:raw});assert.equal(res.status,200);assert.deepEqual(looked,[[id,waba,phone],[id,waba,phone2]]);
  assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':sig},body:raw+' '})).status,403);
  assert.equal((await fetch(base+'/api/wa/app')).status,401);
  assert.equal((await fetch(base+'/api/wa/app/import',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
 }finally{await new Promise(r=>server.close(r));if(prev===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=prev;}
});

test('Plataforma: clientes não recebem segredo ou token de verificação e não alteram Meta',async t=>{
 const prev=process.env.CRON_SECRET;process.env.CRON_SECRET=root;
 const app={id,user_id:1,app_id:appId,config_id:'12345678900006',label:'Trackfy',platform_app:true,verified_at:'2026-12-03',secret_cipher:wa.encrypt(secret,root,id)};
 let conflict=false;
 t.mock.method(db,'prepare',sql=>({async get(...args){
  if(sql.includes('FROM sessions'))return {id:args[0]==='admin-session'?1:2,role:args[0]==='admin-session'?'admin':'client',name:'Fixture',email:'fixture@example.invalid',expires:Date.now()+60000};
  if(sql.includes('wa_apps'))return app;
  if(sql.includes('meta_login_config')){assert.deepEqual(args,[app.app_id,app.config_id]);return conflict?{exists:1}:undefined;}
  throw Error('Unexpected SQL: '+sql);
 }}));
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const request=(path,session='client-session',body,method)=>fetch(base+path,{method:method||(body?'POST':'GET'),headers:{cookie:'sid='+session,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  let r=await request('/api/wa/app');assert.equal(r.status,200);const client=(await r.json()).app;assert.equal(client.app_id,appId);assert.equal(client.config_id,app.config_id);assert.equal(client.verify_token,undefined);assert.equal(client.callback_path,undefined);assert.equal(client.secret_cipher,undefined);assert.equal(client.config_conflict,false);
  r=await request('/api/wa/app','admin-session');assert.equal(r.status,200);const admin=(await r.json()).app;assert.ok(admin.verify_token);assert.ok(admin.callback_path);assert.equal(admin.secret_cipher,undefined);
  conflict=true;
  const blocked=await (await request('/api/wa/app')).json();assert.equal(blocked.app.config_conflict,true);assert.equal(blocked.app.config_id,null);
  const blockedAdmin=await (await request('/api/wa/app','admin-session')).json();assert.equal(blockedAdmin.app.config_conflict,true);assert.equal(blockedAdmin.app.config_id,app.config_id);
  assert.equal((await request('/api/wa/app/exchange','client-session',{code:'test-code'})).status,409);
  conflict=false;
  assert.equal((await request('/api/wa/app','client-session',{})).status,403);
  assert.equal((await request('/api/wa/app','client-session',{},'PUT')).status,403);
  assert.equal((await request('/api/wa/app/import','client-session',{access_token:'fixture'})).status,403);
  assert.equal((await request('/api/wa/connections','client-session',{})).status,403);
  assert.equal((await request('/api/admin/clients')).status,403);
  assert.equal((await request('/api/admin/invites','client-session',{})).status,403);
  const ticket=central.ticketFor(app,'test-token',2);assert.equal(central.readTicket(app,ticket,2),'test-token');assert.throws(()=>central.readTicket(app,ticket,1));
 }finally{await new Promise(r=>server.close(r));if(prev===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=prev;}
});
