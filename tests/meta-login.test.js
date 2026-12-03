'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const login=require('../lib/meta-login'),meta=require('../lib/meta'),wa=require('../lib/whatsapp'),{db}=require('../lib/db'),{handler}=require('../server');
const app='123456789012345',conf='123456789012346',secret='a'.repeat(32),root='fixture-root-key-for-trackfy-tests-only',state='b'.repeat(64);
test('Facebook OAuth: login oficial com config, callback fixo e estado; segredo não retorna ao cliente',()=>{
 const c={app_id:app,config_id:conf,secret_cipher:'private',updated_at:'fixture'};
 const u=new URL(login.loginUrl(c,state));
 assert.equal(u.origin,'https://www.facebook.com');assert.equal(u.searchParams.get('client_id'),app);assert.equal(u.searchParams.get('config_id'),conf);assert.equal(u.searchParams.get('response_type'),'code');assert.equal(u.searchParams.get('redirect_uri'),login.CALLBACK);assert.equal(u.searchParams.get('state'),state);assert.equal(u.searchParams.has('client_secret'),false);
 assert.deepEqual(login.publicConfig(c,{role:'client'}),{configured:true});assert.equal(login.publicConfig(c,{role:'admin'}).secret_cipher,undefined);
 assert.notEqual(login.sessionHash({headers:{cookie:'sid=one'}}),login.sessionHash({headers:{cookie:'sid=two'}}));
});
test('Facebook OAuth: troca código no servidor, valida app e escopo, cifra token; Graph envia token e prova corretos',async t=>{
 const old=process.env.CRON_SECRET;process.env.CRON_SECRET=root;
 try{
 const c={app_id:app,config_id:conf,secret_cipher:wa.encrypt(secret,root,'meta-login:'+app)};
 let count=0;
 const fake=async(u,opts)=>{assert.equal(u.origin,'https://graph.facebook.com');assert.equal(opts.redirect,'error');count++;
 if(count===1){assert.equal(u.searchParams.get('redirect_uri'),login.CALLBACK);assert.equal(u.searchParams.get('code'),'fixture-code');return new Response(JSON.stringify({access_token:'short'}));}
 if(count===2){assert.equal(u.searchParams.get('fb_exchange_token'),'short');return new Response(JSON.stringify({access_token:'long'}));}
 assert.equal(u.searchParams.get('input_token'),'long');assert.equal(opts.headers.Authorization,'Bearer '+app+'|'+secret);
 return new Response(JSON.stringify({data:{is_valid:true,app_id:app,user_id:'123456789012347',scopes:['ads_read','ads_management'],expires_at:Math.floor(Date.now()/1000)+3600}}));};
 const a=await login.exchange(c,'fixture-code',fake);
 assert.equal(count,3);assert.ok(a.token.startsWith('enc-meta-v1:'));assert.ok(!a.token.includes('fixture-code'));assert.equal(login.unsealToken(a.token).token,'long');
 assert.deepEqual(login.unsealToken('legacy-token'),{token:'legacy-token',proof:null});
 t.mock.method(globalThis,'fetch',async(u,opts)=>{assert.equal(u.searchParams.get('access_token'),'long');assert.equal(u.searchParams.get('appsecret_proof'),crypto.createHmac('sha256',secret).update('long').digest('hex'));return new Response(JSON.stringify({id:'123456789012347'}));});
 await meta.graph('me',a.token,{fields:'id'});
 count=0;
 await assert.rejects(login.exchange(c,'fixture-code',async(u,opts)=>{if(++count===3)return new Response(JSON.stringify({data:{is_valid:true,app_id:'999999',scopes:['ads_management']}}));return new Response(JSON.stringify({access_token:'fixture'}));}),/autorização/i);
 }finally{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old;}
});
test('Facebook OAuth: endpoints protegidos e retorno sem sessão não importa dados',async t=>{
 t.mock.method(db,'prepare',sql=>({async get(){throw Error('unexpected database lookup');}}));
 const srv=http.createServer(handler);await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
 try{
 assert.equal((await fetch(base+'/api/meta/login/config')).status,401);
 assert.equal((await fetch(base+'/api/meta/login/start',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
 const r=await fetch(base+'/api/meta/login/callback?state='+state+'&code=fixture',{redirect:'manual'});
 assert.equal(r.status,303);assert.match(r.headers.get('location'),/#\/integracoes\?facebook=session$/);
 }finally{await new Promise(r=>srv.close(r));}
});
