'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),http=require('node:http');
const {db}=require('../lib/db'),meta=require('../lib/meta'),{handler}=require('../server');
test('Performance: bulk upsert usa parâmetros e deduplica IDs em lotes de 100',async t=>{
 const calls=[];
 t.mock.method(db,'prepare',sql=>({async run(...args){calls.push({sql,args});return {changes:args.length/2};}}));
 const rows=Array.from({length:205},(_,i)=>[String(i),'Nome '+i]);
 rows.push(['0','Nome final']);
 await meta.upsertBatches('INSERT INTO entities(id,name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',rows,r=>r[0]);
 assert.equal(calls.length,3);assert.equal(calls[0].args.length,200);assert.deepEqual(calls[0].args.slice(0,2),['0','Nome final']);
 assert.equal(calls[0].sql.match(/\?/g).length,200);assert.equal(calls[2].args.length,10);assert.ok(!calls[0].sql.includes('Nome final'));
});
test('Performance: leitura em lote autentica uma vez, limita rotas e mantém isolamento',async t=>{
 let sessions=0;const calls=[];
 t.mock.method(db,'prepare',sql=>({async get(...args){if(sql.includes('FROM sessions')){sessions++;return {id:7,role:'client',name:'Fixture',email:'fixture@example.invalid',expires:Date.now()+60000};}throw Error('Unexpected SQL');},async all(...args){calls.push({sql,args});assert.equal(args[0],7);return [];}}));
 const srv=http.createServer(handler);await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
 const url=paths=>base+'/api/panel/read?'+new URLSearchParams(paths.map(p=>['path',p]));
 try{
  let r=await fetch(url(['/api/meta/accounts','/api/meta/profiles']),{headers:{cookie:'sid=fixture'}});
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{data:[{accounts:[]},{profiles:[]}]});assert.equal(sessions,1);assert.equal(calls.length,2);
  assert.equal((await fetch(url(['/api/admin/clients']),{headers:{cookie:'sid=fixture'}})).status,403);
  assert.equal((await fetch(url(['/api/cron/sync']),{headers:{cookie:'sid=fixture'}})).status,400);
  assert.equal((await fetch(url(['/api/meta/accounts','/api/meta/accounts']),{headers:{cookie:'sid=fixture'}})).status,400);
  assert.equal((await fetch(url(['/api/meta/accounts']))).status,401);
  // Simulate the Vercel rewrite and a wildcard parameter added by a proxy.
  const rewritten=base+'/api/handler?'+new URLSearchParams({__route:'/api/panel/read',path:'panel/read',reads:JSON.stringify(['/api/meta/accounts','/api/meta/profiles'])});
  r=await fetch(rewritten,{headers:{cookie:'sid=fixture'}});
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{data:[{accounts:[]},{profiles:[]}]});
  for(const reads of ['[null]','{}','not-json','["/api/meta/accounts","/api/meta/accounts"]','["/api/cron/sync"]']){
   assert.equal((await fetch(base+'/api/panel/read?'+new URLSearchParams({reads}),{headers:{cookie:'sid=fixture'}})).status,400);
  }

 }finally{await new Promise(r=>srv.close(r));}
});
test('Performance: cache privado deduplica consultas e invalida ao salvar, não guarda token ou pedidos',async()=>{
 const src=fs.readFileSync(require('node:path').join(__dirname,'../public/app.js'),'utf8');
 const start=src.indexOf('const READ_TTL='),end=src.indexOf('\nfunction modal(',start);
 assert.ok(start>=0&&end>start);
 let calls=0;
 const ctx=vm.createContext({state:{user:{id:7}},structuredClone,URLSearchParams,fetch:async()=>{calls++;return {ok:true,status:200,json:async()=>({n:calls})};},renderAuth(){}});
 vm.runInContext(src.slice(start,end)+'\nthis.api=api;this.clear=invalidateReads;',ctx);
 await Promise.all([ctx.api('/api/dashboard?from=2026-12-03'),ctx.api('/api/dashboard?from=2026-12-03')]);assert.equal(calls,1);
 await ctx.api('/api/dashboard?from=2026-12-03');assert.equal(calls,1);
 await ctx.api('/api/settings');await ctx.api('/api/settings');assert.equal(calls,3);
 await ctx.api('/api/orders');await ctx.api('/api/orders');assert.equal(calls,5);
 await ctx.api('/api/settings',{method:'PUT',body:{}});await ctx.api('/api/dashboard?from=2026-12-03');assert.equal(calls,7);
 ctx.state.user={id:8};await ctx.api('/api/dashboard?from=2026-12-03');assert.equal(calls,8);
 ctx.clear();await ctx.api('/api/dashboard?from=2026-12-03');assert.equal(calls,9);
});

test('Performance: painel abre com fallback autenticado se agrupamento falhar',async()=>{
 const src=fs.readFileSync(require('node:path').join(__dirname,'../public/app.js'),'utf8');
 const start=src.indexOf('const READ_TTL='),end=src.indexOf('\nfunction modal(',start);
 let calls=[],status=400;
 const ctx=vm.createContext({state:{user:{id:7}},structuredClone,URLSearchParams,fetch:async url=>{
  calls.push(url);
  if(url.startsWith('/api/panel/read?')){
   const q=new URLSearchParams(url.split('?')[1]);
   assert.deepEqual(JSON.parse(q.get('reads')),['/api/settings','/api/meta/accounts']);
   return {ok:false,status,json:async()=>({error:'Consulta de painel inválida.'})};
  }
  return {ok:true,status:200,json:async()=>url==='/api/settings'?{tz_offset:'-3'}:{accounts:[]}};
 },renderAuth(){}});
 vm.runInContext(src.slice(start,end)+'\nthis.batch=readBatch;',ctx);
 const data=await ctx.batch(['/api/settings','/api/meta/accounts']);
 assert.equal(data[0].tz_offset,'-3');assert.equal(data[1].accounts.length,0);assert.equal(calls.length,3);
 // Once a proxy incompatibility is detected, subsequent reads skip the failed batch.
 calls=[];await ctx.batch(['/api/settings','/api/meta/accounts']);assert.equal(calls.length,2);
 vm.runInContext('batchAvailable=true',ctx);
 calls=[];status=403;
 await assert.rejects(ctx.batch(['/api/settings','/api/meta/accounts']),e=>e.status===403);
 assert.equal(calls.length,1);
 calls=[];status=503;
 await assert.rejects(ctx.batch(['/api/settings','/api/meta/accounts']),e=>e.status===503);
 assert.equal(calls.length,1);
});

test('Performance: bootstrap usa uma consulta de sessão e uma de dados, sem expor credenciais Meta',async t=>{
 let count=0;const calls=[];
 t.mock.method(db,'prepare',sql=>({async get(...args){
   count++;calls.push({sql,args});
   if(sql.includes('FROM sessions'))return {id:7,role:'client',name:'Fixture',email:'fixture@example.invalid',api_token:'fixture-order-key',expires:Date.now()+60000};
   if(sql.includes('jsonb_object_agg')){assert.deepEqual(args,[7,7]);assert.match(sql,/p.user_id=aa.user_id/);return {settings:{tz_offset:'-3',capi_token:'secret-test-token',private:'not-public'},accounts:[{id:'act_123456',name:'Fixture',enabled:1,profile_id:2}]};}
   if(sql.includes('SELECT 1 FROM users'))return {exists:1};
   throw Error('Unexpected SQL');
 }}));
 const srv=http.createServer(handler);await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
 try{
  let r=await fetch(base+'/api/panel/bootstrap',{headers:{cookie:'sid=fixture'}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
  const j=await r.json();assert.equal(j.user.id,7);assert.equal(j.settings.capi_token,'••••oken');assert.equal(j.settings.private,undefined);assert.equal(j.settings.api_token,'fixture-order-key');assert.equal(j.accounts.length,1);assert.equal(count,2);
  r=await fetch(base+'/api/panel/bootstrap');assert.equal(r.status,200);const guest=await r.json();assert.equal(guest.user,null);assert.equal(guest.settings,undefined);assert.equal(guest.accounts,undefined);assert.equal(count,3);
 }finally{await new Promise(r=>srv.close(r));}
});
