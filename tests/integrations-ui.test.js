'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
function functionSource(name,next){
 const a=source.indexOf('async function '+name+'('),b=source.indexOf('async function '+next+'(',a+1);
 assert.ok(a>=0&&b>a);return source.slice(a,b);
}
function screen(page,fixtures){
 let html='',calls=[],nodes=new Map();
 const c={
  get innerHTML(){return html;},
  set innerHTML(value){html=value;nodes=new Map();},
  querySelector(selector){
   if(selector.startsWith('#')&&!html.includes('id="'+selector.slice(1)+'"'))return null;
   if(selector.startsWith('[data-'))return this.querySelectorAll(selector)[0]||null;
   if(!nodes.has(selector))nodes.set(selector,{dataset:{},addEventListener(event,handler){this['on'+event]=handler;},value:'',checked:false});
   return nodes.get(selector);
  },
  querySelectorAll(selector){
   const attr=selector.match(/^\[(data-[a-z0-9-]+)\]$/)?.[1];
   if(!attr)return [];
   if(!nodes.has(selector)){
    const matches=[...html.matchAll(new RegExp(attr+'="([^"]*)"','g'))];
    nodes.set(selector,matches.map(m=>({dataset:{[attr.slice(5)]:m[1],connection:'manual'},checked:false,addEventListener(event,handler){this['on'+event]=handler;}})));
   }
   return nodes.get(selector);
  }
 };
 const ctx=vm.createContext({
  c,URLSearchParams,URL,location:{hash:'#/'+page,pathname:'/',search:''},history:{replaceState(){}},
  currentPage:()=>page,api:async(url,opts)=>{calls.push({url,opts});if(!opts){const key=url.split('?')[0];assert.ok(Object.hasOwn(fixtures,key),'Unexpected API: '+key);return fixtures[key];}return {ok:true};},
  state:{user:{role:'admin'},settings:{base_url:'https://example.com',api_token:'fixture'}},x1state:{from:'2026-12-03',to:'2026-12-03',q:'',stage:'',page:1,connection:''},
  ymd:()=> '2026-12-03',todayLocal:()=>new Date(),X1_STAGES:{confirmed:'Novo',sold:'Venda',payment_pending:'Pendente'},PLAT_COLORS:{},PLAT_HELP:{},
  esc:s=>String(s??''),num:v=>String(v??0),money:v=>String(v??0),pct:v=>String(v??0),localTime:s=>String(s??''),icon:()=>'',kpi:()=>'',copyBox:s=>String(s??''),
  toast(){},modal(){},loadBasics:async()=>{},waEmbedded(){},waSetup(){},waSettings(){},waMessages:async()=>{},x1Edit(){},x1Sale(){},
 });
 ctx.readBatch=paths=>Promise.all(paths.map(p=>ctx.api(p)));
 // Use the exact production single-element and collection helper definitions.
 vm.runInContext(source.split('\n').filter(l=>/^const \$\$? = /.test(l)).join('\n'),ctx);
 const fn=page==='integracoes'?'pageIntegrations':'pageX1',next=page==='integracoes'?'pageTaxes':'pageAdmin';
 return {c,calls,run:()=>vm.runInContext(functionSource(fn,next)+'\n'+fn+'(c)',ctx)};
}
test('Interface: Integrações abre sem perfis nem gateways e mantém botões de conexão',async()=>{
 const x=screen('integracoes',{'/api/meta/profiles':{profiles:[]},'/api/meta/accounts':{accounts:[]},'/api/integrations':{integrations:[],platforms:{generic:'Genérico'}},'/api/meta/login/config':{configured:true}});
 await x.run();
 assert.match(x.c.innerHTML,/Conectar com Facebook/);
 assert.equal(typeof x.c.querySelector('#addInteg').onclick,'function');
});
test('Interface: Integrações abre com perfil e gateway e envia configuração X1',async()=>{
 const x=screen('integracoes',{'/api/meta/profiles':{profiles:[{id:2,name:'Perfil teste',connection_type:'manual'}]},'/api/meta/accounts':{accounts:[]},'/api/integrations':{integrations:[{id:3,name:'Gateway teste',platform:'generic',platform_name:'Genérico',url:'https://example.com/webhook/fixture',events:0}],platforms:{generic:'Genérico'}},'/api/meta/login/config':{configured:true}});
 await x.run();
 assert.equal(typeof x.c.querySelectorAll('[data-reprof]')[0].onclick,'function');
 assert.equal(typeof x.c.querySelectorAll('[data-delinteg]')[0].onclick,'function');
 const checkbox=x.c.querySelectorAll('[data-x1gateway]')[0];checkbox.checked=true;await checkbox.onchange();
 const r=x.calls.at(-1);assert.equal(r.url,'/api/integrations/3/x1');assert.equal(r.opts.method,'PUT');assert.equal(r.opts.body.enabled,true);
});
test('Interface: WhatsApp X1 abre sem atendimentos e com atendimento disponível',async()=>{
 for(const leads of [[],[{code:'TF-1234567890ABCDEF',alias:'Contato',wa_contact_id:'5551999999999',wa_source_type:'ad',wa_source_id:'123456789',connection_label:'Teste',status:'confirmed'}]]){
  const x=screen('x1',{'/api/wa/report':{summary:{messages:0,leads:leads.length,ad_leads:0,sold:0,revenue:0,pending:0,auto_sold:0},ads:[],leads,total:leads.length,page:1,pages:1},'/api/wa/connections':{connections:[]},'/api/wa/app':{app:null},'/api/integrations':{integrations:[]}});
  await x.run();assert.match(x.c.innerHTML,/Rastreamento automático de pagamentos/);
  if(leads.length){assert.equal(typeof x.c.querySelectorAll('[data-x1ref]')[0].onclick,'function');assert.equal(typeof x.c.querySelectorAll('[data-x1sale]')[0].onclick,'function');}
 }
});
