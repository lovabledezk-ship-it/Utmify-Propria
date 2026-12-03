'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {db}=require('../lib/db');
const p=require('../lib/pixels'),meta=require('../lib/meta'),orders=require('../lib/orders');
const {handler}=require('../server');
const accountId='act_12345678901',pixelId='12345678902',token='fixture-token',account={id:accountId,profile_id:5,enabled:1,token,oauth_expires_ms:Date.now()+3600000};
test('Pixel automático: lista ativos sem devolver credenciais e respeita paginação',async()=>{
 let n=0;
 const result=await p.pixels(account,async(path,cred,params)=>{
  assert.equal(path,accountId+'/adspixels');assert.equal(cred,token);
  if(!n++){assert.equal(params.after,undefined);return {data:[{id:pixelId,name:'Loja',access_token:'private'},{id:'invalid'}],paging:{next:'https://graph.facebook.com/next',cursors:{after:'page2'}}};}
  assert.equal(params.after,'page2');return {data:[{id:pixelId,name:'Loja'},{id:'12345678903',name:'Outro'}]};
 });
 assert.deepEqual(result,[{id:pixelId,name:'Loja'},{id:'12345678903',name:'Outro'}]);
});
test('Pixel automático: conta deve pertencer ao usuário e autorização deve estar válida',async t=>{
 let row=account;
 t.mock.method(db,'prepare',sql=>({async get(...args){assert.match(sql,/p.user_id=a.user_id/);assert.deepEqual(args,[7,accountId]);return row;}}));
 assert.equal((await p.account(7,accountId)).profile_id,5);
 row=undefined;await assert.rejects(p.account(7,accountId),/Ative uma conta/);
 row={...account,oauth_expires_ms:1};await assert.rejects(p.account(7,accountId),/expirada/);
 await assert.rejects(p.account(7,'act_demo'),/válida/);
});
test('Pixel automático: exige conta e perfil corretos e bloqueia atribuição a outra conta',async t=>{
 let rows=[{account_id:accountId}];
 t.mock.method(db,'prepare',sql=>({async get(){return account;},async all(...args){assert.equal(args[0],7);return rows;}}));
 const s={capi_account_id:accountId,capi_profile_id:'5',capi_include_unattributed:'0'};
 assert.deepEqual(await p.automaticCredential(7,s,{ad_id:'12345'}),{token});
 rows=[{account_id:'act_99999999'}];assert.ok((await p.automaticCredential(7,s,{ad_id:'12345'})).skip);
 assert.ok((await p.automaticCredential(7,s,{})).skip);
 assert.deepEqual(await p.automaticCredential(7,{...s,capi_include_unattributed:'1'},{}),{token});
 await assert.rejects(p.automaticCredential(7,{...s,capi_profile_id:'6'},{}),/Perfil alterado/);
});
test('Pixel automático: evento Purchase real normalizado, credencial no servidor, ID estável e retorno explícito da Meta',async t=>{
 const writes=[];
 const settings={capi_enabled:'1',capi_mode:'auto',pixel_id:pixelId,capi_account_id:accountId,capi_profile_id:'5',capi_include_unattributed:'1'};
 t.mock.method(db,'prepare',sql=>({
  async all(){if(sql.includes('FROM settings'))return Object.entries(settings).map(([key,value])=>({key,value}));throw Error('unexpected query');},
  async get(){return account;},
  async run(...args){writes.push(args);return {changes:1};}
 }));
 let received=1;
 const g=t.mock.method(meta,'graph',async(path,credential,params,method)=>{
  assert.equal(path,pixelId+'/events');assert.equal(credential,token);assert.equal(method,'POST');
  const event=JSON.parse(params.data)[0];assert.equal(event.event_name,'Purchase');assert.equal(event.event_id,'api_test-order');assert.equal(event.custom_data.value,75);assert.equal(event.action_source,'website');assert.notEqual(event.user_data.em[0],'test@example.com');return {events_received:received};
 });
 const order={id:9,platform:'api',external_id:'test-order',status:'approved',amount:7500,customer_email:'test@example.com',product_name:'Fixture',approved_at:'2026-12-03T12:00:00Z'};
 await orders.sendPurchaseToCapi(7,order);assert.equal(g.mock.callCount(),1);assert.deepEqual(writes[0],['enviado (1)',9,7]);
 await orders.sendPurchaseToCapi(7,{...order,status:'pending'});assert.equal(g.mock.callCount(),1);
 received=0;await orders.sendPurchaseToCapi(7,order);assert.match(writes.at(-1)[0],/^erro:/);
});
test('Pixel automático: endpoints de leitura, criação e configuração exigem sessão',async()=>{
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{assert.equal((await fetch(base+'/api/meta/pixels?account_id='+accountId)).status,401);
 for(const [path,method] of [['/api/meta/pixels','POST'],['/api/meta/capi','PUT']])assert.equal((await fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
 }finally{await new Promise(r=>server.close(r));}
});
