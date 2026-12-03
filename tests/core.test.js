'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {normalizeOrder,mapStatus,extractId}=require('../lib/parsers');
const {compile}=require('../lib/db');
const {feeOf}=require('../lib/metrics');
const {handler,indexHtml}=require('../server');
test('pedido Pix de 289 reais em centavos, com atribuição',()=>{
 const o=normalizeOrder('api',{order_id:'pix-289',status:'pending',payment_method:'pix',amount_cents:28900,tracking:{utm_campaign:'Campanha|120000001',utm_content:'120000002'}});
 assert.equal(o.external_id,'pix-289');assert.equal(o.status,'pending');assert.equal(o.amount,28900);assert.equal(extractId(o.utm_content),'120000002');
 assert.equal(mapStatus('unpaid'),'pending');assert.equal(mapStatus('paid'),'approved');
});
test('taxa padrão UpGamer e taxa real prevalece',()=>{
 const c={fees:{upgamer:{pct:4,fixed:.8}}};
 assert.equal(feeOf(c,{platform:'upgamer',amount:28900}),1236);
 assert.equal(feeOf(c,{platform:'upgamer',amount:28900,gateway_fee:1000}),1000);
});
test('consultas parametrizadas e esquema privado',()=>{
 assert.equal(compile('SELECT * FROM orders WHERE user_id=? AND external_id=?'),'SELECT * FROM trackfy.orders WHERE user_id=$1 AND external_id=$2');
 assert.equal(compile('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'),'INSERT INTO trackfy.settings (key,value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
});
test('marca renderizada no HTML',()=>{const html=indexHtml();assert.match(html,/<title>Trackfy<\/title>/);assert.doesNotMatch(html,/\{\{MARCA_JSON\}\}/);});
test('API privada exige sessão e webhook exige token',async()=>{
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try {
  const base='http://127.0.0.1:'+server.address().port;
  const privateRes=await fetch(base+'/api/dashboard');assert.equal(privateRes.status,401);
  const rewritten=await fetch(base+'/api/handler?__route=/api/dashboard');assert.equal(rewritten.status,401);
  const missing=await fetch(base+'/api/v1/orders',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(missing.status,401);
  const cron=await fetch(base+'/api/cron/sync');assert.equal(cron.status,401);
 }finally{await new Promise(r=>server.close(r));}
});
