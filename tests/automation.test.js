'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),http=require('node:http');
const meta=require('../lib/meta'),{db}=require('../lib/db'),{mapStatus}=require('../lib/parsers'),metrics=require('../lib/metrics'),{handler}=require('../server');
test('Automação: datas Meta seguem o fuso da conta e recuperam períodos recentes',()=>{
 const now=Date.parse('2026-12-03T01:30:00Z');
 assert.equal(meta.accountLocalDate('America/Sao_Paulo',0,now),'2026-12-02');
 assert.equal(meta.accountLocalDate('Europe/Lisbon',1,now),'2026-12-02');
 assert.equal(meta.syncDays(null,now),30);
 assert.equal(meta.syncDays('2026-12-02T00:00:00Z',now),4);
 assert.equal(meta.syncDays('2026-10-01T00:00:00Z',now),30);
});
test('Automação: sincronizações concorrentes não iniciam uma segunda importação',async t=>{
 const calls=[];
 t.mock.method(db,'prepare',sql=>({
  async all(...args){calls.push({sql,args});return [{id:'act_123456',user_id:1,profile_id:2,token:'fixture'}];},
  async run(...args){calls.push({sql,args});return {changes:0};}
 }));
 const r=await meta.syncUser(1,7,{automatic:true});
 assert.equal(r.skipped,true);assert.equal(r.results[0].skipped,true);
 assert.match(calls[0].sql,/LIMIT 1/);
 assert.match(calls[1].sql,/sync_lease_until_ms<=/);
 assert.equal(calls[1].args[3],1);
});
test('Automação: cron considera somente contas elegíveis e automação não pausada',async t=>{
 t.mock.method(db,'prepare',sql=>({async all(){assert.match(sql,/s.key='auto_sync' AND s.value='0'/);assert.match(sql,/sync_lease_until_ms<=/);return [];}}));
 assert.deepEqual(await meta.syncScheduled(),{processed:0,errors:0,remaining:0});
});
test('Vendas: não interpreta status genéricos ou incompletos como confirmação',()=>{
 for(const s of ['inactive','active','authorized','unauthorized','not approved','incomplete','pre-approved','partially_paid','unpaid','waiting_payment'])assert.equal(mapStatus(s),'pending',s);
 for(const s of ['approved','paid','order.approved','purchase_complete','pago','aprovada','succeeded'])assert.equal(mapStatus(s),'approved',s);
 assert.equal(mapStatus('chargeback'),'chargeback');assert.equal(mapStatus('refunded'),'refunded');
});
test('Atribuição: nomes duplicados e IDs conflitantes não inventam a campanha',async t=>{
 const e=[{id:'100001',level:'campaign',name:'Vendas',account_id:'act_1'},{id:'100002',level:'campaign',name:'Vendas',account_id:'act_2'},{id:'100003',level:'ad',name:'Anuncio',account_id:'act_1',campaign_id:'100001',adset_id:'100004'},{id:'100004',level:'adset',name:'Conjunto',account_id:'act_1',campaign_id:'100001'}];
 t.mock.method(db,'prepare',()=>({async all(){return e;}}));
 const ents=await metrics.loadEntities(1);
 assert.equal(metrics.attribute({utm_campaign:'Vendas'},ents).account,null);
 assert.equal(metrics.attribute({ad_id:'100003'},ents).campaign,'100001');
 assert.equal(metrics.attribute({ad_id:'100003',campaign_id:'100002'},ents).account,null);
});
const utm=fs.readFileSync(path.join(__dirname,'../public/utms.js'),'utf8');
function script({url='https://loja.example/?utm_source=FB&utm_campaign=Campanha%7C123456',allowed=[],old=null,consent=true}={}){
 let saved=old, writes=0,cookie='',listeners={};
 const location=new URL(url),window={location,open(){},TRACKFY_CHECKOUT_DOMAINS:allowed,TRACKFY_CONSENT:consent};
 const doc={readyState:'loading',addEventListener(n,cb){listeners[n]=cb;},get cookie(){return cookie;},set cookie(v){cookie=v;}};
 const ctx={URL,window,location,document:doc,localStorage:{getItem(){return saved&&JSON.stringify(saved);},setItem(k,v){saved=JSON.parse(v);writes++;}}};
 vm.runInNewContext(utm,ctx);return {window,doc,listeners,get writes(){return writes;},get saved(){return saved;}};
}
test('UTMs: somente domínios autorizados, não aceita placeholders e não prolonga retenção ao navegar',()=>{
 const a=script({allowed:['pay.example']});
 const d=a.window.Rastreio.decorate;
 assert.equal(new URL(d('/checkout')).searchParams.get('utm_source'),'FB');
 assert.equal(new URL(d('https://pay.example/p')).searchParams.get('utm_source'),'FB');
 assert.equal(d('https://other.example/p'),'https://other.example/p');
 assert.equal(d('https://pay.example.other.test/p'),'https://pay.example.other.test/p');
 assert.equal(d('http://pay.example/p'),'http://pay.example/p');
 assert.equal(a.writes,1);
 const b=script({url:'https://loja.example/produto',old:a.saved});assert.equal(b.writes,0);
 const expired=script({url:'https://loja.example/produto',old:{t:Date.now()-31*86400000,p:{utm_source:'FB'}}});assert.equal(expired.window.Rastreio,undefined);
 const refused=script({consent:false});assert.equal(refused.writes,0);assert.equal(refused.window.Rastreio,undefined);
 const newGoogle=script({url:'https://loja.example/?gclid=google-click',old:a.saved});assert.equal(newGoogle.saved.p.utm_source,undefined);
});
test('UTMs: formulário externo não recebe identificadores e alterações de destino são bloqueadas no envio',()=>{
 const a=script({allowed:['pay.example']});
 function form(action){
  const inputs=[];
  return {inputs,getAttribute:k=>k==='action'?action:null,querySelector:()=>null,querySelectorAll:s=>s==='[formaction]'?[]:inputs,appendChild(v){inputs.push(v);}};
 }
 const own=form('/checkout'),external=form('https://untrusted.example/collect'),allowed=form('https://pay.example/cart');
 a.doc.querySelectorAll=s=>s==='form'?[own,external,allowed]:[];
 a.doc.createElement=()=>({setAttribute(){},remove(){this.removed=true;}});
 a.window.Rastreio.refresh();
 assert.ok(own.inputs.length);assert.ok(allowed.inputs.length);assert.equal(external.inputs.length,0);
 a.listeners.submit({target:own,submitter:{hasAttribute:()=>true,getAttribute:()=> 'https://untrusted.example/collect'}});
 assert.ok(own.inputs.every(i=>i.removed));
});
test('Automação: diagnóstico e configurações exigem login, cron exige credencial',async()=>{
 const s=http.createServer(handler);await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
 try{assert.equal((await fetch(base+'/api/automation/status')).status,401);assert.equal((await fetch(base+'/api/automation/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:'{"enabled":true}'})).status,401);assert.equal((await fetch(base+'/api/cron/sync')).status,401);}
 finally{await new Promise(r=>s.close(r));}
});
