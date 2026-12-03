'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {phoneOf,tracking,redirectUrl,seal,unseal}=require('../lib/x1');
const {handler}=require('../server');
const code='TF-1234567890ABCDEF',slug='0123456789abcdef01234567',secret='test-only-secret-12345678901234567890';
test('WhatsApp X1: valida telefone, código e URL de destino',()=>{
 assert.equal(phoneOf('+55 (51) 99999-9999'),'5551999999999');
 assert.throws(()=>phoneOf('https://evil.example'));
 const u=new URL(redirectUrl('5551999999999','Olá!',code));assert.equal(u.origin,'https://wa.me');assert.equal(u.pathname,'/5551999999999');assert.match(u.searchParams.get('text'),/TF-1234567890ABCDEF/);assert.throws(()=>redirectUrl('5551999999999','Oi','bad'));
});
test('WhatsApp X1: UTMs dinâmicas prevalecem e placeholders são ignorados',()=>{
 const t=tracking({utm_source:'facebook',utm_campaign:'fixa'},new URLSearchParams('utm_campaign=Campanha%7C123456789&utm_content=%7B%7Bad.id%7D%7D'));
 assert.equal(t.utm_source,'facebook');assert.equal(t.utm_campaign,'Campanha|123456789');assert.equal(t.utm_content,null);
});
test('WhatsApp X1: ticket assinado, expiração, vínculo ao link',()=>{
 const d={slug,code,exp:Date.now()+60000,t:{utm_source:'facebook'}},t=seal(d,secret);assert.deepEqual(unseal(t,secret,slug),d);
 assert.throws(()=>unseal(t+'x',secret,slug));assert.throws(()=>unseal(t,secret,'ffffffffffffffffffffffff'));assert.throws(()=>unseal(seal({...d,exp:0},secret),secret,slug));
});
test('WhatsApp X1: API de gestão exige login; link inválido retorna 404',async()=>{
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 const base='http://127.0.0.1:'+server.address().port;for(const p of ['/api/x1/links','/api/x1/report','/api/handler?__route=/api/x1/links'])assert.equal((await fetch(base+p)).status,401);
 assert.equal((await fetch(base+'/api/x1/go/invalid')).status,404);
 }finally{await new Promise(r=>server.close(r));}
});
