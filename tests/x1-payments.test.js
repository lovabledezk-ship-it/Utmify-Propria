'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {db}=require('../lib/db');
const {reference,phones,decision,attach,explicitChannel}=require('../lib/x1-payments');
const CODE='TF-1234567890ABCDEF',OTHER='TF-0000000000000000';
const order={id:44,user_id:7,created_at:'2026-12-03T12:00:00.000Z',status:'approved',amount:7500,customer_phone:'+55 (51) 99999-9999'};
const lead={code:CODE,user_id:7,created_at:'2026-12-03T11:00:00.000Z',wa_connection_id:'fixture',stage:'confirmed',order_id:null,wa_source_type:'ad',wa_source_id:'123456789',utm_source:'meta_ads',utm_campaign:'Campaign|1234567890',utm_medium:'Set|1234567891',utm_content:'Ad|123456789'};
test('X1 pagamentos: referência explícita, conflito e telefone normalizado',()=>{
 assert.deepEqual(reference({tracking:{x1_lead_code:CODE}},{}),{code:CODE,invalid:false});
 assert.equal(reference({data:{external_reference:CODE}},{}).code,CODE);
 assert.equal(reference({x1_lead_code:CODE,metadata:{x1_lead_code:OTHER}},{}).invalid,true);
 assert.equal(reference({x1_lead_code:'invalid'},{}).invalid,true);
 assert.deepEqual(phones('+55 (51) 99999-9999'),['5551999999999']);
 assert.deepEqual(phones('51999999999'),['51999999999','5551999999999']);
 assert.deepEqual(phones('http://example.com/12345678'),[]);
 assert.equal(explicitChannel({tracking:{channel:'whatsapp_x1'}}),true);
 assert.equal(explicitChannel({tracking:{channel:'website'}}),false);
});
test('X1 pagamentos: recusa ambiguidades, pedidos já vinculados e UTMs incompatíveis',()=>{
 assert.equal(decision(order,[lead],'reference'),'matched');
 assert.equal(decision(order,[lead,{...lead,code:OTHER}],'phone'),'ambiguous');
 assert.equal(decision(order,[{...lead,order_id:43}],'reference'),'already_used');
 assert.equal(decision(order,[{...lead,created_at:'2026-12-04T00:00:00.000Z'}],'reference'),'before_contact');
 assert.equal(decision({...order,ad_id:'987654321'},[lead],'reference'),'conflict');
 assert.equal(decision({...order,utm_source:'google'},[lead],'phone'),'conflict');
 assert.equal(decision(order,[{...lead,stage:'lost'}],'phone'),'not_eligible');
});
test('X1 pagamentos: nenhum vínculo para vendas comuns; referência exige titularidade e replica UTMs sem sobrescrever',async t=>{
 const calls=[];let linked=false;
 t.mock.method(db,'prepare',sql=>({
  async get(...args){calls.push([sql,args]);if(sql.includes('SELECT code,payment_match'))return linked?{code:CODE,payment_match:'reference'}:undefined;if(sql.includes('SELECT * FROM orders'))return {...order,ad_id:'123456789'};throw Error('unexpected query');},
  async all(...args){calls.push([sql,args]);if(sql.includes('x.code=?')){assert.deepEqual(args,[7,CODE]);return [lead];}throw Error('unexpected query');},
  async run(...args){calls.push([sql,args]);if(sql.includes('SET order_id='))linked=true;return {changes:1};}
 }));
 const ordinary=await attach(7,order,order,{},false);assert.equal(ordinary.result.status,'not_requested');assert.equal(ordinary.isX1,false);
 const matched=await attach(7,order,order,{tracking:{x1_lead_code:CODE}},false);
 assert.equal(matched.result.status,'linked');assert.equal(matched.result.method,'reference');assert.equal(matched.order.ad_id,'123456789');
 const written=calls.filter(([s])=>s.startsWith('UPDATE'));assert.equal(written.length,2);assert.ok(written[0][0].includes('WHERE id=? AND user_id=?'));assert.deepEqual(written[0][1].slice(-2),[44,7]);assert.equal(written[1][1][1],'reference');
 const repeat=await attach(7,{...order,status:'refunded'},order,{},false);assert.equal(repeat.result.status,'linked');assert.equal(repeat.isX1,true);
 assert.equal(calls.filter(([s])=>s.startsWith('UPDATE')).length,2);
});
test('X1 pagamentos: correspondência pelo telefone só no canal X1 com data fornecida e mensagem anterior',async t=>{
 let candidates=[lead];const calls=[];
 t.mock.method(db,'prepare',sql=>({
  async get(){return undefined;},
  async all(...args){calls.push([sql,args]);assert.ok(sql.includes('v.event_at<=?'));assert.deepEqual(args,[7,'5551999999999','5551999999999',order.created_at,'2026-11-26T12:00:00.000Z',order.created_at]);return candidates;},
  async run(){throw Error('ambiguous lead must not be written');}
 }));
 assert.equal((await attach(7,order,{}, {},true)).result.status,'missing_phone_or_date');
 candidates=[lead,{...lead,code:OTHER}];
 const r=await attach(7,order,order,{},true);assert.equal(r.result.status,'ambiguous');assert.equal(calls.length,1);
});
