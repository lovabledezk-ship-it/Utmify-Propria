'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const mcp=require('../lib/chatgpt-mcp'),{db}=require('../lib/db'),{handler}=require('../server');
const host='https://trackfy-nu.vercel.app',resource=host+'/api/mcp',redirect='https://chatgpt.com/connector_platform_oauth_redirect';
test('ChatGPT MCP: valida PKCE, recurso e redirecionamento oficial',()=>{
 const q=new URLSearchParams({client_id:'fixture',response_type:'code',redirect_uri:redirect,state:'state',scope:'trackfy.campaigns',resource,code_challenge_method:'S256',code_challenge:'a'.repeat(43)});
 assert.equal(mcp.authParams(q).resource,resource);assert.equal(mcp.oauthMeta.issuer,host);assert.equal(mcp.resourceMeta.resource,resource);
 q.set('redirect_uri','https://chatgpt.com.evil.invalid/connector_platform_oauth_redirect');assert.throws(()=>mcp.authParams(q));q.set('redirect_uri',redirect);
 q.set('code_challenge_method','plain');assert.throws(()=>mcp.authParams(q));q.set('code_challenge_method','S256');q.set('resource','https://evil.invalid');assert.throws(()=>mcp.authParams(q));
 assert.equal(mcp.validRedirect('https://chatgpt.com/connector/oauth/AbC_123'),true);assert.equal(mcp.validRedirect(redirect+'?x=1'),false);
});
test('ChatGPT MCP: catálogo de ferramentas e autenticação antes de consultar dados',async t=>{
 const fixture='a'.repeat(64),digest=crypto.createHash('sha256').update(fixture).digest('hex'),queries=[];
 t.mock.method(db,'prepare',sql=>({
  async get(...args){queries.push([sql,args]);if(sql.includes('mcp_grants')&&args[0]===digest)return {id:'g',user_id:42,client_id:'c'};if(sql.includes('ad_accounts'))return undefined;return undefined;},
  async all(...args){queries.push([sql,args]);if(sql.includes('ad_accounts'))return [{id:'act_123456',name:'Fixture',currency:'BRL'}];throw Error('unexpected SQL');}
 }));
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  let r=await fetch(base+'/.well-known/oauth-protected-resource/api/mcp');assert.equal(r.status,200);assert.equal((await r.json()).resource,resource);
  r=await fetch(base+'/.well-known/oauth-authorization-server');assert.equal((await r.json()).code_challenge_methods_supported[0],'S256');
  const rpc=(method,params={},token,origin)=>fetch(base+'/api/mcp',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  r=await rpc('initialize',{protocolVersion:'2025-03-26'});assert.equal((await r.json()).result.protocolVersion,'2025-03-26');
  r=await rpc('tools/list');const list=(await r.json()).result.tools;assert.ok(list.some(t=>t.name==='propose_campaign_budget'&&!t.annotations.readOnlyHint));assert.ok(list.every(t=>t.securitySchemes[0].type==='oauth2'));
  r=await rpc('tools/call',{name:'list_ad_accounts'});assert.equal(r.status,401);assert.ok(r.headers.get('www-authenticate').includes('resource_metadata'));
  r=await rpc('tools/call',{name:'list_ad_accounts'},fixture);assert.equal(r.status,200);assert.equal((await r.json()).result.structuredContent.accounts[0].id,'act_123456');assert.ok(queries.some(([s,a])=>s.includes('ad_accounts')&&a[0]===42));
  r=await rpc('tools/call',{name:'list_campaigns',arguments:{account_id:'act_999999',from:'2026-12-01',to:'2026-12-03'}},fixture);assert.equal((await r.json()).result.isError,true);
  r=await rpc('tools/list',{},undefined,'https://evil.invalid');assert.equal(r.status,403);
  assert.equal((await fetch(base+'/api/chatgpt')).status,401);
  assert.equal((await fetch(base+'/api/chatgpt/proposals/'+'a'.repeat(32),{method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"approve"}'})).status,401);
 }finally{await new Promise(r=>server.close(r));}
});
test('ChatGPT MCP: limita período e não expõe operação de execução no catálogo',()=>{
 assert.throws(()=>mcp.dateRange('2026-01-01','2026-12-03'));
 assert.throws(()=>mcp.dateRange('2026-12-03','2026-12-01'));
 assert.doesNotThrow(()=>mcp.dateRange('2026-12-01','2026-12-03'));
 assert.ok(!mcp.tools.some(t=>/execute|approve|publish/.test(t.name)));
});
