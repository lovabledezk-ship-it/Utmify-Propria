'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const wa=require('../lib/whatsapp'),{db}=require('../lib/db'),{handler}=require('../server');
const id='abcdef0123456789abcdef01',phone='1234567890123',secret='example-app-secret-not-real-12345',root='example-encryption-key-not-real-12345';
const now=new Date(),ts=String(Math.floor(now.getTime()/1000));
function fixture(){return {object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:phone},contacts:[{wa_id:'5511999999999',profile:{name:'Cliente teste'}}],messages:[{id:'wamid.TEST1',from:'5511999999999',type:'text',timestamp:ts,text:{body:'Olá! Quero saber mais.'},referral:{source_type:'ad',source_id:'120000000000001',ctwa_clid:'test-ctwa-id'}},{id:'wamid.TEST2',from:'5511999999999',type:'audio',timestamp:ts}]}}]}]};}
test('WhatsApp nativo: captura mensagens e anúncio do payload oficial',()=>{
 const events=wa.parseMessages(fixture(),phone,now);
 assert.equal(events.length,2);assert.equal(events[0].src,'120000000000001');assert.equal(events[0].click,'test-ctwa-id');assert.equal(events[0].alias,'Cliente teste');assert.equal(events[0].preview,'Olá! Quero saber mais.');assert.equal(events[1].preview,null);assert.equal(events[1].sourceType,null);
 assert.deepEqual(wa.parseMessages(fixture(),'other',now),[]);
 assert.deepEqual(wa.parseMessages({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:phone},statuses:[{id:'status'}]}}]}]},phone,now),[]);
});
test('WhatsApp nativo: HMAC valida os bytes originais; segredo criptografado',()=>{
 const raw=Buffer.from(' { "object" : "whatsapp_business_account" } \n');
 const sig='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal(wa.validSignature(raw,sig,secret),true);
 assert.equal(wa.validSignature(Buffer.from(JSON.stringify(JSON.parse(raw))),sig,secret),false);
 assert.equal(wa.validSignature(raw,'sha256=bad',secret),false);
 const cipher=wa.encrypt(secret,root,id);assert.ok(!cipher.includes(secret));assert.equal(wa.decrypt(cipher,root,id),secret);assert.throws(()=>wa.decrypt(cipher,root,'different'));
 assert.notEqual(wa.verifyToken(id,root),wa.verifyToken('different',root));
});
test('WhatsApp nativo: verificação HTTP, assinatura de corpo bruto e gestão protegida',async t=>{
 const previous=process.env.CRON_SECRET;process.env.CRON_SECRET=root;
 const conn={id,enabled:true,phone_number_id:phone,secret_cipher:wa.encrypt(secret,root,id),user_id:1};let verified=false;
 t.mock.method(db,'prepare',sql=>({
  async get(){if(sql.includes('wa_connections'))return conn;throw Error('Unexpected SQL');},
  async run(){if(sql.includes('verified_at'))verified=true;else throw Error('Unexpected SQL');return {changes:1};}
 }));
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const url=base+'/api/wa/webhook/'+id;
  const q=new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':wa.verifyToken(id,root),'hub.challenge':'123456'});
  let res=await fetch(url+'?'+q);assert.equal(res.status,200);assert.equal(await res.text(),'123456');assert.equal(verified,true);
  q.set('hub.verify_token','wrong');assert.equal((await fetch(url+'?'+q)).status,403);
  const raw=' { "object" : "whatsapp_business_account", "entry" : [] } \n';
  const sig='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
  assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':sig},body:raw})).status,200);
  assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':sig},body:raw+' '})).status,403);
  assert.equal((await fetch(base+'/api/wa/connections')).status,401);
  assert.equal((await fetch(base+'/api/wa/report')).status,401);
 }finally{await new Promise(r=>server.close(r));if(previous===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=previous;}
});
