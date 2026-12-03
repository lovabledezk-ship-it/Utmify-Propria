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
