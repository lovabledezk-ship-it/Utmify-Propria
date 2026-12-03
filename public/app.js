'use strict';
/* Nome, cores e textos vem do marca.json (o servidor injeta window.MARCA no index.html) */
const MARCA = Object.assign({ nome: 'MeuTrack', slogan: 'rastreamento de anúncios', titulo_login: '', texto_login: '', cor: '#2f6bff', cor2: '#7c3aed', id: 'meutrack' }, window.MARCA || {});
const MARCA_ID = MARCA.id || 'painel';
/* ================= utilidades ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = (c) => (c == null || !isFinite(c) ? '—' : BRL.format(c / 100));
const moneyShort = (c) => {
  const v = c / 100;
  if (Math.abs(v) >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + 'M';
  if (Math.abs(v) >= 1e3) return 'R$ ' + (v / 1e3).toFixed(1).replace('.', ',') + 'k';
  return 'R$ ' + Math.round(v);
};
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR'));
const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d).replace('.', ',') + '%');
const ratio = (v) => (v == null || !isFinite(v) ? '—' : v.toFixed(2).replace('.', ','));
const cls = (v) => (v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(MARCA_ID + '_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(MARCA_ID + '_' + k, JSON.stringify(v)); } catch { /* sem storage */ } },
};
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const I = {
  whatsapp: '<path fill="#25D366" stroke="none" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.049-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.095 3.2 5.076 4.487.709.306 1.262.489 1.693.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347M12.05 21.785h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.265c.001-5.45 4.436-9.884 9.888-9.884a9.82 9.82 0 0 1 6.988 2.897 9.82 9.82 0 0 1 2.893 6.994c-.002 5.45-4.437 9.884-9.885 9.884M20.464 3.488A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.9 11.9 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.82 11.82 0 0 0-3.479-8.413Z"/>',
  // OpenAI Blossom; used solely to identify the ChatGPT integration.
  chatgpt: '<path fill="#fff" stroke="none" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 01-8.5 8.5 9 9 0 01-4.1-1L3 21l1.8-5.2A8.5 8.5 0 1121 11.5z"/><path d="M8 8c1 4 3 6 7 7"/>',
  dash: '<path d="M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z"/>',
  ads: '<path d="M3 11l18-8-8 18-2-8z"/>',
  cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 002 1.6h9.7a2 2 0 002-1.6L23 6H6"/>',
  link: '<path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v4a6 6 0 01-12 0V8z"/>',
  percent: '<line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  money: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/>',
  trend: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  wallet: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 13h2M2 10h20M6 6V4h12v2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.5 9a9 9 0 0114.8-3.4L23 10M1 14l4.6 4.4A9 9 0 0020.5 15"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  out: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  down: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.5 5.1L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.5-6.9A2 2 0 0016.8 4H7.2a2 2 0 00-1.7 1.1z"/>',
  chev: '<polyline points="6 9 12 15 18 9"/>',
};
const icon = (n, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${I[n]}</svg>`;

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

// Short-lived private memory cache. Never persist credentials, settings,
// webhook URLs, messages, or customer records to browser storage.
const READ_TTL=45000,READ_LIMIT=24,readCache=new Map(),pendingReads=new Map();
const CACHE_PATHS=new Set(['/api/dashboard','/api/campaigns','/api/automation/status','/api/meta/accounts','/api/meta/profiles','/api/products','/api/expenses']);
let readGeneration=0,batchAvailable=true;
function invalidateReads(){readGeneration++;readCache.clear();pendingReads.clear();}
function cacheable(url){return CACHE_PATHS.has(url.split('?')[0]);}
async function api(url, opts = {}) {
 const method=opts.method||(opts.body?'POST':'GET'),uid=state.user?.id;
 const auto=method==='POST'&&url==='/api/meta/sync'&&opts.body?.automatic===true;
 const mutation=method!=='GET'&&!auto;
 if(mutation)invalidateReads();
 const useCache=method==='GET'&&!!uid&&cacheable(url)&&!opts.fresh;
 const key=uid+':'+url,gen=readGeneration;
 if(useCache){
  const hit=readCache.get(key);
  if(hit&&Date.now()-hit.at<READ_TTL)return structuredClone(hit.value);
  if(pendingReads.has(key))return structuredClone(await pendingReads.get(key));
 }
 const request=(async()=>{
  let r;
  try{
   const signal=method==='GET'&&typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(12000):undefined;
   r=await fetch(url,{method,headers:opts.body?{'Content-Type':'application/json'}:{},body:opts.body?JSON.stringify(opts.body):undefined,cache:'no-store',signal});
  }catch(e){
   if(e.name==='TimeoutError'||e.name==='AbortError')throw Object.assign(Error('O servidor demorou a responder. Tente novamente.'),{status:503});
   throw e;
  }
  const j=await r.json().catch(()=>({}));
  if(r.status===401&&!url.startsWith('/api/auth')){
   if(state.user?.id===uid){invalidateReads();state.user=null;renderAuth();}
   throw Object.assign(new Error(j.error||'Sessão expirada'),{status:401});
  }
  if(!r.ok)throw Object.assign(new Error(j.error||'Erro '+r.status),{status:r.status});
  if(uid&&state.user?.id!==uid&&!url.startsWith('/api/auth'))throw new Error('Sessão alterada');
  if(mutation||(auto&&j.results?.some(x=>!x.skipped)))invalidateReads();
  if(useCache&&gen===readGeneration&&uid===state.user?.id){
   readCache.delete(key);readCache.set(key,{at:Date.now(),value:j});
   while(readCache.size>READ_LIMIT)readCache.delete(readCache.keys().next().value);
  }
  return j;
 })();
 if(useCache)pendingReads.set(key,request);
 try{return useCache?structuredClone(await request):await request;}
 finally{if(useCache&&pendingReads.get(key)===request)pendingReads.delete(key);}
}
async function readBatch(paths){
 const uid=state.user?.id;
 if(!batchAvailable)return Promise.all(paths.map(p=>api(p,{fresh:true})));
 const query=new URLSearchParams({reads:JSON.stringify(paths)});
 try{
  const r=await api('/api/panel/read?'+query);
  if(!Array.isArray(r.data)||r.data.length!==paths.length)throw Object.assign(Error('Resposta de painel inválida.'),{status:400});
  return r.data;
 }catch(e){
  if(![400,404,405].includes(e.status)||!uid||state.user?.id!==uid)throw e;
  batchAvailable=false;
  // Compatibility fallback: ordinary authenticated reads are still supported
  // if a proxy/rewrite loses parameters or the batch endpoint is unavailable.
  return Promise.all(paths.map(p=>api(p,{fresh:true})));
 }
}

function modal(title, bodyHtml, { okText = 'Salvar', onOk, wide = false, hideOk = false } = {}) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="${wide ? 'max-width:640px' : ''}"><h2>${esc(title)}</h2><div class="mbody">${bodyHtml}</div>
    <div class="actions"><button class="btn ghost" data-x>${hideOk ? 'Fechar' : 'Cancelar'}</button>${hideOk ? '' : `<button class="btn primary" data-ok>${esc(okText)}</button>`}</div></div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  $('[data-x]', bg).onclick = close;
  const ok = $('[data-ok]', bg);
  if (ok) ok.onclick = async () => {
    ok.disabled = true;
    try { if ((await onOk?.(bg)) !== false) close(); } catch (e) { toast(e.message, 'err'); } finally { ok.disabled = false; }
  };
  const first = $('input, select, textarea', bg);
  if (first) setTimeout(() => first.focus(), 30);
  return bg;
}

function copy(text) {
  (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast('Copiado!', 'ok')).catch(() => {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('Copiado!', 'ok');
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]');
  if (b) copy(b.dataset.copy);
});

/* ================= estado e periodo ================= */
const state = {
  user: null,
  settings: null,
  tz: -3,
  preset: store.get('preset', 'today'),
  from: store.get('from', null),
  to: store.get('to', null),
  account: store.get('account', 'all'),
  accounts: [],
  level: store.get('level', 'campaign'),
  sel: { account: new Set(), campaign: new Set(), adset: new Set() },
  sort: store.get('sort', { key: 'spend', dir: -1 }),
  campSearch: '',
  campStatus: store.get('campStatus', 'all'),
  orders: { status: 'all', method: 'all', q: '', page: 1 },
  charts: [],
  timer: null,
  autoBusy:false,syncBusy:false,routeBusy:false,autoCheckAt:0,routeId:0,
};

const PRESETS = [
  ['today', 'Hoje'], ['yesterday', 'Ontem'], ['7d', 'Últimos 7 dias'], ['14d', 'Últimos 14 dias'], ['30d', 'Últimos 30 dias'],
  ['month', 'Este mês'], ['lastmonth', 'Mês passado'], ['custom', 'Personalizado'],
];
const ymd = (d) => d.toISOString().slice(0, 10);
function todayLocal() { return new Date(Date.now() + state.tz * 3600e3); }
function computeRange() {
  const t = todayLocal();
  const day = (n) => ymd(new Date(t.getTime() - n * 86400e3));
  switch (state.preset) {
    case 'yesterday': return [day(1), day(1)];
    case '7d': return [day(6), day(0)];
    case '14d': return [day(13), day(0)];
    case '30d': return [day(29), day(0)];
    case 'month': return [ymd(t).slice(0, 8) + '01', day(0)];
    case 'lastmonth': {
      const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
      const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0));
      return [ymd(first), ymd(last)];
    }
    case 'custom': if (state.from && state.to) return [state.from, state.to]; return [day(0), day(0)];
    default: return [day(0), day(0)];
  }
}
const brDate = (s) => s.split('-').reverse().join('/');
function rangeLabel() {
  const [f, t] = computeRange();
  const p = PRESETS.find((x) => x[0] === state.preset);
  if (state.preset !== 'custom' && p) return p[1];
  return f === t ? brDate(f) : `${brDate(f)} - ${brDate(t)}`;
}
function qs(extra = {}) {
  const [from, to] = computeRange();
  return new URLSearchParams({ from, to, account: state.account, ...extra }).toString();
}
function localTime(iso) {
  const d = new Date(Date.parse(iso) + state.tz * 3600e3);
  return d.toISOString().slice(0, 16).replace('T', ' ').split(' ').map((p, i) => (i === 0 ? brDate(p) : p)).join(' ');
}

/* ================= autenticacao ================= */
async function boot() {
  $('#app').innerHTML='<div class="loading"><div class="spin"></div><p>Carregando Trackfy...</p></div>';
  try {
    let me;
    try{me=await api('/api/panel/bootstrap');}catch(e){if(e.status!==404)throw e;me=await api('/api/auth/me');}
    invalidateReads();batchAvailable=true;state.autoCheckAt=0;state.user=me.user;
    state.firstAdmin=!me.hasUsers;
    if(!me.user)return renderAuth(!me.hasUsers&&me.cadastro!==false,me.cadastro!==false);
    if(me.settings&&Array.isArray(me.accounts))applyBasics(me.settings,me.accounts);
    else await loadBasics();
    renderShell();
    route();
  } catch (e) {
    if(e.status===401){renderAuth();return;}
    $('#app').innerHTML = `<div class="loading"><div>Não foi possível conectar ao servidor: ${esc(e.message)}<div style="margin-top:14px"><button class="btn primary" id="retryBoot">Tentar novamente</button></div></div></div>`;
    $('#retryBoot').onclick=()=>boot();
  }
}
async function loadBasics() {
  const [s, a] = await readBatch(['/api/settings','/api/meta/accounts']);
  applyBasics(s,a.accounts);
}
function applyBasics(s,accounts){
  state.settings=s;
  state.tz=Number.isFinite(Number(s.tz_offset))&&s.tz_offset!==''?Number(s.tz_offset):-3;
  state.accounts=accounts.filter(x=>x.enabled);
  if (state.account !== 'all' && !state.accounts.some((x) => x.id === state.account)) state.account = 'all';
}

function renderAuth(register = false, podeCadastrar = true) {
  invalidateReads();state.routeBusy=false;state.routeId++;clearInterval(state.timer);
  const feats = ['Faturamento, gastos, lucro e ROAS em tempo real', 'Vendas cruzadas por campanha, conjunto e anúncio', 'Liga/desliga e orçamento direto pelo painel', 'Webhooks: Kiwify, Hotmart, Eduzz, Perfect Pay e mais', 'Envio de compras para a API de Conversões do Meta'];
  $('#app').innerHTML = `
  <div class="auth">
    <div class="auth-side">
      <div class="brand" style="padding:0">${logo()} ${esc(MARCA.nome)}</div>
      <div>
        <h2>${esc(MARCA.titulo_login)}</h2>
        <p>${esc(MARCA.texto_login)}</p>
        <div class="auth-feats">${feats.map((f) => `<div>${icon('check')} ${f}</div>`).join('')}</div>
      </div>
      <div class="dim" style="font-size:12px">${esc(MARCA.nome)} · ${esc(MARCA.slogan)}</div>
    </div>
    <div class="auth-form">
      <form id="authForm">
        <h1>${register ? 'Criar sua conta' : 'Entrar'}</h1>
        <p class="muted" style="margin:0 0 22px">${register ? (state.firstAdmin?'Crie o usuário administrador do seu painel.':'Crie sua conta individual com o convite recebido do Trackfy.') : 'Acesse seu painel de rastreamento.'}</p>
        ${register ? '<div class="field"><label>Nome</label><input class="input" name="name" required></div>' : ''}
        <div class="field"><label>E-mail</label><input class="input" type="email" name="email" required autocomplete="email"></div>
        <div class="field"><label>Senha</label><input class="input" type="password" name="password" required minlength="${register ? 12 : 1}" maxlength="128" autocomplete="${register ? 'new-password' : 'current-password'}"></div>
        ${register ? (state.firstAdmin?'<div class="field"><label>Código de configuração</label><input class="input" type="password" name="setup_key" required autocomplete="new-password"></div>':'<div class="field"><label>Código de convite</label><input class="input" name="invite_token" required autocomplete="off" maxlength="64" placeholder="Código fornecido pelo administrador"></div>') : ''}
        <button class="btn primary" style="width:100%;padding:11px" type="submit">${register ? 'Criar conta' : 'Entrar'}</button>
        ${!register && !podeCadastrar ? '' : `<p class="muted" style="text-align:center;margin-top:16px">${register ? 'Já tem conta?' : 'Ainda não tem conta?'} <a href="#" id="authSwitch">${register ? 'Entrar' : 'Criar conta'}</a></p>`}
      </form>
    </div>
  </div>`;
  if ($('#authSwitch')) $('#authSwitch').onclick = (e) => { e.preventDefault(); renderAuth(!register, podeCadastrar); };
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    try {
      await api(register ? '/api/auth/register' : '/api/auth/login', { body: data });
      boot();
    } catch (err) { toast(err.message, 'err'); }
  };
}
const logo = () => `<div class="brand-logo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-7 4 4 8-10"/></svg></div>`;

/* ================= layout ================= */
const PAGES = {
  dashboard: { title: 'Resumo', icon: 'dash', render: pageDashboard, filters: true },
  automacao: { title: 'Automação', icon: 'refresh', render: pageAutomation },
  campanhas: { title: 'Campanhas', icon: 'ads', render: pageCampaigns, filters: true },
  vendas: { title: 'Vendas', icon: 'cart', render: pageOrders, filters: true },
  x1: { title: 'WhatsApp X1', icon: 'whatsapp', render: pageX1 },
  chatgpt: { title: 'ChatGPT', icon: 'chatgpt', render: pageChatGPT },
  utms: { title: 'UTMs', icon: 'link', render: pageUtms },
  integracoes: { title: 'Integrações', icon: 'plug', render: pageIntegrations },
  taxas: { title: 'Taxas e Custos', icon: 'percent', render: pageTaxes },
  config: { title: 'Configurações', icon: 'cog', render: pageSettings },
  admin: { title: 'Administração', icon: 'cog', render: pageAdmin },
};

function renderShell() {
  const u = state.user;
  const nav = (k) => `<a href="#/${k}" data-page="${k}">${icon(PAGES[k].icon)} ${PAGES[k].title}</a>`;
  $('#app').innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="brand">${logo()} ${esc(MARCA.nome)}</div>
      <nav class="nav">
        <div class="nav-label">Análise</div>
        ${['dashboard', 'campanhas', 'vendas'].map(nav).join('')}
        <div class="nav-label">Rastreamento</div>
        ${['automacao', 'x1', 'utms', 'integracoes', 'chatgpt'].map(nav).join('')}
        <div class="nav-label">Conta</div>
        ${['taxas', 'config'].map(nav).join('')}
        ${u.role==='admin'?'<div class="nav-label">Plataforma</div>'+nav('admin'):''}
      </nav>
      <div class="sidebar-foot">
        <div class="avatar">${esc(u.name[0]?.toUpperCase())}</div>
        <div class="who"><b>${esc(u.name)}</b><span>${esc(u.email)}</span></div>
        <button class="btn ghost sm" id="logout" title="Sair">${icon('out')}</button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="btn ghost sm menu-btn" id="menuBtn">${icon('menu')}</button>
        <h1 id="pageTitle"></h1>
        <div class="row" id="filters"></div>
      </header>
      <main class="content" id="content"></main>
    </div>
  </div>`;
  $('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); state.user = null; renderAuth(); };
  $('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
  clearInterval(state.timer);state.timer=setInterval(()=>autoTick(),60000);
}

function renderFilters(show) {
  const f = $('#filters');
  if (!show) { f.innerHTML = ''; return; }
  const [from, to] = computeRange();
  f.innerHTML = `
    <select class="input" id="accSel" style="width:auto;min-width:180px">
      <option value="all">Todas as contas</option>
      ${state.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === state.account ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
    </select>
    <div class="date-pop">
      <button class="btn date-btn" id="dateBtn">${icon('cal')} <span>${esc(rangeLabel())}</span> ${icon('chev')}</button>
      <div class="pop" id="datePop">
        ${PRESETS.filter((p) => p[0] !== 'custom').map(([k, l]) => `<button class="opt ${state.preset === k ? 'on' : ''}" data-preset="${k}">${l}</button>`).join('')}
        <div class="custom">
          <input type="date" class="input" id="dFrom" value="${from}">
          <input type="date" class="input" id="dTo" value="${to}">
          <button class="btn primary sm" id="dApply">Aplicar período</button>
        </div>
      </div>
    </div>
    <button class="btn" id="refreshBtn" title="Atualizar">${icon('refresh')}</button>`;
  $('#accSel').onchange = (e) => { state.account = e.target.value; store.set('account', state.account); route(); };
  $('#dateBtn').onclick = (e) => { e.stopPropagation(); $('#datePop').classList.toggle('open'); };
  $('#datePop').onclick = (e) => e.stopPropagation();
  $$('[data-preset]').forEach((b) => b.onclick = () => { setPreset(b.dataset.preset); });
  $('#dApply').onclick = () => {
    const a = $('#dFrom').value, b = $('#dTo').value;
    if (!a || !b) return;
    state.from = a <= b ? a : b; state.to = a <= b ? b : a;
    store.set('from', state.from); store.set('to', state.to);
    setPreset('custom');
  };
  $('#refreshBtn').onclick = () => {invalidateReads();route();};
}
document.addEventListener('click', () => $('#datePop')?.classList.remove('open'));
function setPreset(p) { state.preset = p; store.set('preset', p); route(); }

function currentPage() {
  const k = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
  return PAGES[k] && (k!=='admin'||state.user?.role==='admin') ? k : 'dashboard';
}
async function route() {
  if (!state.user) return;
  const renderId=++state.routeId;state.routeBusy=true;state.lastNavAt=Date.now();
  state.charts = [];
  const k = currentPage();
  const p = PAGES[k];
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === k));
  $('#sidebar')?.classList.remove('open');
  $('#pageTitle').textContent = p.title;
  document.title = `${p.title} · ${MARCA.nome}`;
  renderFilters(p.filters);
  let c=$('#content');
  if(c.dataset.page!==k||c.dataset.rendering==='1'){
    const fresh=document.createElement('main');fresh.id='content';fresh.className='content';fresh.innerHTML='<div class="loading"><div class="spin"></div></div>';c.replaceWith(fresh);c=fresh;
  }
  c.dataset.page=k;c.dataset.rendering='1';
  try { await p.render(c); } catch (e) { if(renderId===state.routeId&&state.user)c.innerHTML='<div class="empty"><h4>Erro ao carregar</h4>'+esc(e.message)+'<div style="margin-top:12px"><button class="btn" id="retryPage">Tentar novamente</button></div></div>';const retry=$('#retryPage',c);if(retry)retry.onclick=()=>route(); }
  finally{c.dataset.rendering='0';if(renderId===state.routeId)state.routeBusy=false;}
}
const AUTO_REFRESH_PAGES=new Set(['dashboard','campanhas','vendas','x1','automacao']);
function canAutoRefresh(){
 if(!state.user||state.routeBusy||document.hidden||!AUTO_REFRESH_PAGES.has(currentPage()))return false;
 if($('.modal-bg')||$('.date-pop .pop.open')||document.activeElement?.matches('input,select,textarea,[contenteditable="true"]'))return false;
 if(currentPage()==='campanhas'&&Object.values(state.sel).some(v=>v.size))return false;
 if(window.getSelection?.()?.toString())return false;
 return true;
}
function prefetchPage(page){
 if(!state.user||!state.settings||document.hidden||page===currentPage()||navigator.connection?.saveData)return;
 const url=page==='dashboard'?'/api/dashboard?'+qs():page==='campanhas'?'/api/campaigns?'+qs({level:state.level,parents:parentsFor(state.level).join(',')}):page==='automacao'?'/api/automation/status':null;
 if(url)api(url).catch(()=>{});
}
async function autoSyncDue(){
 if(state.syncBusy||!state.user||document.hidden||state.settings?.auto_sync==='0'||Date.now()-state.autoCheckAt<55000)return;
 const now=Date.now(),due=state.accounts.some(a=>a.profile_id&&!a.id.startsWith('act_demo')&&(!a.sync_attempt_at&&!a.last_sync||now-Date.parse(a.sync_attempt_at||a.last_sync)>=15*60000));
 if(!due)return;
 const uid=state.user.id;state.syncBusy=true;state.autoCheckAt=now;
 try{
  const r=await api('/api/meta/sync',{body:{automatic:true}});
  if(state.user?.id===uid&&r.results?.some(x=>!x.skipped)){
   await loadBasics();
   if(canAutoRefresh()&&Date.now()-state.lastNavAt>15000)await route();
  }else if(state.user?.id===uid){await loadBasics();}
 }catch(e){/* Keep navigation responsive; errors remain available in diagnostics. */}
 finally{state.syncBusy=false;}
}
async function autoTick(){
 if(state.autoBusy||state.syncBusy||!canAutoRefresh())return;
 const uid=state.user.id;state.autoBusy=true;
 try{if(state.user?.id===uid)await route();}
 finally{state.autoBusy=false;}
 if(state.user?.id===uid)autoSyncDue();
}
window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)autoTick();});
window.addEventListener('resize', debounce(() => state.charts.forEach((fn) => fn()), 150));

/* ================= graficos (SVG) ================= */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
const tip = $('#tooltip');
function showTip(e, html) {
  tip.innerHTML = html; tip.style.display = 'block';
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + 14, y = e.clientY - h - 10;
  if (x + w > innerWidth - 8) x = e.clientX - w - 14;
  if (y < 8) y = e.clientY + 16;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
const hideTip = () => { tip.style.display = 'none'; };

// series: [{ key, label, color, area }]
function lineChart(el, data, series, { label, fmt = moneyShort, tipFmt = money } = {}) {
  const draw = () => {
    const W = el.clientWidth || 600, H = el.clientHeight || 260;
    const pad = { l: 62, r: 12, t: 12, b: 26 };
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    let max = 0, min = 0;
    for (const d of data) for (const s of series) { max = Math.max(max, d[s.key]); min = Math.min(min, d[s.key]); }
    max = niceMax(max); min = min < 0 ? -niceMax(-min) : 0;
    const y = (v) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;
    const x = (i) => pad.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
    const ticks = 4;
    let g = '';
    for (let i = 0; i <= ticks; i++) {
      const v = min + ((max - min) * i) / ticks;
      g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" ${v === 0 ? '' : 'stroke-dasharray="3 4"'}/>`;
      g += `<text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    }
    const step = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 70))));
    data.forEach((d, i) => { if (i % step === 0 || i === data.length - 1) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(label(d))}</text>`; });
    let defs = '', paths = '';
    series.forEach((s, si) => {
      const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d[s.key]).toFixed(1)}`);
      if (s.area) {
        defs += `<linearGradient id="g${si}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".35"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`;
        paths += `<path d="M${pts.join('L')}L${x(data.length - 1)},${y(Math.max(0, min))}L${x(0)},${y(Math.max(0, min))}Z" fill="url(#g${si})"/>`;
      }
      paths += `<path d="M${pts.join('L')}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (data.length <= 31) paths += data.map((d, i) => `<circle cx="${x(i)}" cy="${y(d[s.key])}" r="2.5" fill="${s.color}"/>`).join('');
    });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${g}${paths}<line id="hov" y1="${pad.t}" y2="${pad.t + ih}" stroke="var(--line2)" style="display:none"/><rect x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}" fill="transparent" id="ov"/></svg>`;
    const ov = $('#ov', el), hov = $('#hov', el);
    ov.onmousemove = (e) => {
      const r = el.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(data.length - 1, Math.round(((px - pad.l) / iw) * (data.length - 1))));
      hov.setAttribute('x1', x(i)); hov.setAttribute('x2', x(i)); hov.style.display = '';
      showTip(e, `<b>${esc(label(data[i], true))}</b>` + series.map((s) => `<div><span style="color:${s.color}">● ${s.label}</span><span>${tipFmt(data[i][s.key])}</span></div>`).join(''));
    };
    ov.onmouseleave = () => { hov.style.display = 'none'; hideTip(); };
  };
  draw();
  state.charts.push(draw);
}

function barChart(el, data, { value, label, color = 'var(--blue)', fmt = num, tipHtml }) {
  const draw = () => {
    const W = el.clientWidth || 600, H = el.clientHeight || 200;
    const pad = { l: 36, r: 6, t: 10, b: 22 };
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const max = niceMax(Math.max(...data.map(value), 1));
    const bw = iw / data.length;
    let g = '';
    for (let i = 0; i <= 3; i++) {
      const v = (max * i) / 3, yy = pad.t + ih - (v / max) * ih;
      g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}" stroke="var(--line)" stroke-dasharray="3 4"/><text x="${pad.l - 6}" y="${yy + 4}" text-anchor="end">${fmt(v)}</text>`;
    }
    data.forEach((d, i) => {
      const h = (value(d) / max) * ih;
      g += `<rect data-i="${i}" x="${pad.l + i * bw + bw * 0.18}" y="${pad.t + ih - h}" width="${bw * 0.64}" height="${Math.max(h, value(d) ? 2 : 0)}" rx="3" fill="${color}" opacity=".9"/>`;
      g += `<rect data-i="${i}" x="${pad.l + i * bw}" y="${pad.t}" width="${bw}" height="${ih}" fill="transparent"/>`;
      if (data.length <= 12 || i % 2 === 0) g += `<text x="${pad.l + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(label(d, i))}</text>`;
    });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${g}</svg>`;
    $$('rect[data-i]', el).forEach((r) => {
      r.onmousemove = (e) => showTip(e, tipHtml(data[r.dataset.i], Number(r.dataset.i)));
      r.onmouseleave = hideTip;
    });
  };
  draw();
  state.charts.push(draw);
}

function donut(segments) {
  const total = segments.reduce((t, s) => t + s.value, 0) || 1;
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = segments.map((s) => {
    const len = (s.value / total) * C;
    const a = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${s.color}" stroke-width="16" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`;
    off += len;
    return a;
  }).join('');
  return `<svg viewBox="0 0 140 140"><circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--bg2)" stroke-width="16"/>${arcs}</svg>`;
}

/* ================= paginas ================= */
const kpi = (label, value, { hint = '', ico, color = 'var(--blue)', klass = '', vclass = '' } = {}) => `
  <div class="card kpi ${klass}">
    ${ico ? `<div class="ico" style="background:color-mix(in srgb, ${color} 15%, transparent);color:${color}">${icon(ico)}</div>` : ''}
    <div class="label">${label}</div>
    <div class="value ${vclass}">${value}</div>
    ${hint ? `<div class="hint">${hint}</div>` : ''}
  </div>`;

const METHOD_INFO = {
  pix: { name: 'Pix', color: '#06b6d4' },
  credit_card: { name: 'Cartão de crédito', color: MARCA.cor },
  boleto: { name: 'Boleto', color: '#f59e0b' },
  other: { name: 'Outros', color: '#8a97b8' },
};

async function pageDashboard(c) {
  const renderKey=qs();const d=await api('/api/dashboard?'+renderKey);
  if(currentPage()!=='dashboard'||renderKey!==qs())return;
  const k = d.cards;
  const [from, to] = computeRange();
  const noData = !k.total_count && !k.spend;
  const noAccounts = !state.accounts.length;

  c.innerHTML = `
    ${noData ? `<div class="alert" style="margin-bottom:14px">${noAccounts
      ? `Nenhuma conta de anúncio conectada ainda. <a href="#/integracoes">Conecte o Meta Ads e suas plataformas</a> ou <a href="#" id="loadDemo">carregue dados de demonstração</a> para ver o painel funcionando.`
      : 'Nenhuma venda ou gasto no período selecionado.'}</div>` : ''}
    <div class="grid kpis">
      ${kpi('Faturamento Líquido', money(k.revenue_net), { ico: 'money', klass: 'hl big', hint: `Bruto: ${money(k.revenue_gross)}` })}
      ${kpi('Gastos com anúncios', money(k.spend), { ico: 'ads', color: 'var(--red)', hint: k.ad_taxes ? `Inclui ${money(k.ad_taxes)} de imposto` : `${num(k.impressions)} impressões` })}
      ${kpi('ROAS', ratio(k.roas), { ico: 'target', color: 'var(--purple)', vclass: k.roas == null ? '' : k.roas >= 1 ? 'pos' : 'neg', hint: 'Faturamento líquido ÷ gastos' })}
      ${kpi('Lucro', money(k.profit), { ico: 'trend', color: 'var(--green)', vclass: cls(k.profit), hint: `Margem ${pct(k.margin)}` })}
    </div>
    <div class="grid kpis section">
      ${kpi('Vendas aprovadas', num(k.approved_count), { ico: 'cart', color: 'var(--cyan)', hint: `Aprovação geral ${pct(k.approval_rate)}` })}
      ${kpi('Vendas pendentes', money(k.pending_amount), { ico: 'clock', color: 'var(--yellow)', hint: `${num(k.pending_count)} pedidos aguardando pagamento` })}
      ${kpi('ROI', pct(k.roi), { ico: 'percent', color: 'var(--blue2)', vclass: cls(k.roi), hint: 'Lucro ÷ (gastos + custos)' })}
      ${kpi('CPA', money(k.cpa), { ico: 'wallet', color: 'var(--purple)', hint: `Ticket médio ${money(k.ticket)}` })}
    </div>
    <div class="grid mini-kpis section">
      ${kpi('Reembolsos', money(k.refunded_amount), { hint: `${num(k.refunded_count)} · taxa ${pct(k.refund_rate)}` })}
      ${kpi('Chargebacks', money(k.chargeback_amount), { hint: `${num(k.chargeback_count)} · taxa ${pct(k.chargeback_rate)}` })}
      ${kpi('Taxas de gateway', money(k.gateway_fees))}
      ${kpi('Impostos', money(k.taxes))}
      ${kpi('Custos de produto', money(k.product_costs))}
      ${kpi('Despesas adicionais', money(k.expenses))}
    </div>
    <div class="grid charts section">
      <div class="card">
        <h3>${from === to ? 'Vendas por horário' : 'Faturamento x Gastos x Lucro'}
          <span class="sub legend">${from === to
            ? '<span><i style="background:var(--blue)"></i>Faturamento líquido</span>'
            : '<span><i style="background:var(--blue)"></i>Faturamento</span><span><i style="background:#ef4444"></i>Gastos</span><span><i style="background:#22c55e"></i>Lucro</span>'}</span></h3>
        <div class="chart" id="mainChart"></div>
      </div>
      <div class="card">
        <h3>Vendas por pagamento</h3>
        <div class="donut-wrap" id="methods"></div>
      </div>
    </div>
    <div class="grid three section">
      <div class="card"><h3>Funil</h3><div class="funnel" id="funnel"></div></div>
      <div class="card"><h3>Vendas por produto</h3><div class="bar-list" id="products"></div></div>
      <div class="card"><h3>Vendas por origem <span class="sub">utm_source</span></h3><div class="bar-list" id="sources"></div></div>
    </div>
    ${from !== to ? `<div class="card section"><h3>Vendas por horário <span class="sub">período inteiro</span></h3><div class="chart" style="height:200px" id="hourChart"></div></div>` : ''}
    <div class="grid mini-kpis section">
      ${kpi('CPM', money(k.cpm))}
      ${kpi('CTR (link)', pct(k.ctr, 2))}
      ${kpi('CPC (link)', money(k.cpc))}
      ${kpi('Custo por IC', money(k.cpi))}
      ${kpi('Conversão IC → venda', pct(k.conv_rate))}
      ${kpi('Compras no Meta', num(k.fb_purchases), { hint: 'Reportadas pelo pixel' })}
    </div>`;

  $('#loadDemo')?.addEventListener('click', async (e) => { e.preventDefault(); await loadDemoData(); });

  const hourTip = (h, i) => `<b>${String(i).padStart(2, '0')}:00 - ${String(i).padStart(2, '0')}:59</b><div><span>Vendas</span><span>${num(h.count)}</span></div><div><span>Faturamento</span><span>${money(h.revenue)}</span></div>`;
  if (from === to) {
    barChart($('#mainChart'), d.hourly, { value: (h) => h.revenue, label: (h, i) => String(i).padStart(2, '0') + 'h', fmt: moneyShort, tipHtml: hourTip });
  } else {
    lineChart($('#mainChart'), d.daily, [
      { key: 'revenue', label: 'Faturamento', color: MARCA.cor, area: true },
      { key: 'spend', label: 'Gastos', color: '#ef4444' },
      { key: 'profit', label: 'Lucro', color: '#22c55e' },
    ], { label: (x, long) => (long ? brDate(x.date) : brDate(x.date).slice(0, 5)) });
    barChart($('#hourChart'), d.hourly, { value: (h) => h.count, label: (h, i) => String(i).padStart(2, '0') + 'h', tipHtml: hourTip });
  }

  const ms = Object.entries(d.methods).sort((a, b) => b[1].approved_amount - a[1].approved_amount);
  $('#methods').innerHTML = ms.length ? `${donut(ms.map(([m, v]) => ({ value: v.approved_amount, color: METHOD_INFO[m]?.color || '#888' })))}
    <div class="grow">${ms.map(([m, v]) => `<div class="method"><i class="dot" style="background:${METHOD_INFO[m]?.color}"></i>
      <div class="name">${METHOD_INFO[m]?.name || m}<small>Aprovação ${pct(v.rate)} (${v.approved_count}/${v.total_count})</small></div>
      <div class="val">${money(v.approved_amount)}</div></div>`).join('')}</div>` : '<div class="empty" style="padding:30px;width:100%">Sem vendas no período</div>';

  const f = d.funnel;
  const steps = [['Impressões', f.impressions], ['Cliques no link', f.link_clicks], ['Visualizações da página', f.lpv], ['Checkouts iniciados', f.ic], ['Vendas', f.sales]];
  $('#funnel').innerHTML = steps.map(([l, v], i) => {
    const w = steps[0][1] ? Math.max(2, (Math.log10(v + 1) / Math.log10(steps[0][1] + 1)) * 100) : 0;
    const rate = i && steps[i - 1][1] ? v / steps[i - 1][1] : null;
    return `<div class="step"><span class="muted">${l}</span><div class="bar"><i style="width:${w}%">${num(v)}</i></div><span class="rate">${i ? pct(rate) : ''}</span></div>`;
  }).join('');

  const bars = (list) => {
    if (!list.length) return '<div class="dim">Sem vendas no período</div>';
    const max = list[0].revenue || 1;
    return list.map((p) => `<div class="bar-item"><div class="top"><span>${esc(p.name)}</span><span><b>${money(p.revenue)}</b> <span class="dim">· ${p.count}</span></span></div><div class="bar"><i style="width:${(p.revenue / max) * 100}%"></i></div></div>`).join('');
  };
  $('#products').innerHTML = bars(d.products);
  $('#sources').innerHTML = bars(d.sources);

  // atualizacao automatica a cada 60s quando o periodo inclui hoje

}

async function loadDemoData() {
  toast('Gerando dados de demonstração...');
  const r = await api('/api/demo/load', { method: 'POST' });
  await loadBasics();
  toast(`Pronto! ${num(r.orders)} pedidos de exemplo criados.`, 'ok');
  route();
}

/* ---------- Campanhas ---------- */
const LEVELS = [['account', 'Contas'], ['campaign', 'Campanhas'], ['adset', 'Conjuntos'], ['ad', 'Anúncios']];
const COLS = [
  { key: 'budget', label: 'Orçamento', fmt: null },
  { key: 'sales', label: 'Vendas', fmt: num },
  { key: 'pending', label: 'Pendentes', fmt: num },
  { key: 'cpa', label: 'CPA', fmt: money },
  { key: 'spend', label: 'Gastos', fmt: money },
  { key: 'revenue', label: 'Faturamento', fmt: money },
  { key: 'profit', label: 'Lucro', fmt: money, color: true },
  { key: 'roas', label: 'ROAS', fmt: ratio, roas: true },
  { key: 'margin', label: 'Margem', fmt: (v) => pct(v), color: true },
  { key: 'roi', label: 'ROI', fmt: (v) => pct(v), color: true },
  { key: 'ic', label: 'IC', fmt: num },
  { key: 'cpi', label: 'Custo/IC', fmt: money },
  { key: 'conv_rate', label: 'Conv. IC', fmt: (v) => pct(v) },
  { key: 'cpc', label: 'CPC', fmt: money },
  { key: 'ctr', label: 'CTR', fmt: (v) => pct(v, 2) },
  { key: 'cpm', label: 'CPM', fmt: money },
  { key: 'impressions', label: 'Impressões', fmt: num },
  { key: 'link_clicks', label: 'Cliques', fmt: num },
  { key: 'fb_purchases', label: 'Compras (Meta)', fmt: num },
];

function parentsFor(level) {
  const s = state.sel;
  if (level === 'campaign') return [...s.account];
  if (level === 'adset') return s.campaign.size ? [...s.campaign] : [...s.account];
  if (level === 'ad') return s.adset.size ? [...s.adset] : s.campaign.size ? [...s.campaign] : [...s.account];
  return [];
}

async function pageCampaigns(c) {
  const level = state.level;
  const renderKey=qs({level,parents:parentsFor(level).join(',')});
  const data=await api('/api/campaigns?'+renderKey);
  if(currentPage()!=='campanhas'||renderKey!==qs({level:state.level,parents:parentsFor(state.level).join(',')}))return;
  const hasAccounts = state.accounts.length > 0;
  const sel = state.sel[level];

  let rows = data.rows;
  const q = state.campSearch.trim().toLowerCase();
  if (q) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(q) || String(r.id).includes(q));
  if (state.campStatus !== 'all' && level !== 'account') rows = rows.filter((r) => (state.campStatus === 'active') === (r.effective_status === 'ACTIVE'));
  const { key, dir } = state.sort;
  const sortVal = (r) => (key === 'name' ? (r.name || '').toLowerCase() : key === 'budget' ? (r.daily_budget || r.lifetime_budget || 0) : (r[key] ?? -Infinity));
  rows = [...rows].sort((a, b) => { const x = sortVal(a), y = sortVal(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; });

  const lastSync = state.accounts.map((a) => a.last_sync).filter(Boolean).sort().pop();
  const errors = state.accounts.filter((a) => a.last_error);

  c.innerHTML = `
    <div class="tabs">${LEVELS.map(([l, n]) => `<button data-level="${l}" class="${l === level ? 'on' : ''}">${n}${state.sel[l]?.size ? `<span class="count">${state.sel[l].size}</span>` : ''}</button>`).join('')}</div>
    ${errors.length ? `<div class="alert warn" style="margin-bottom:12px">Erro ao sincronizar ${errors.map((a) => `<b>${esc(a.name)}</b>: ${esc(a.last_error)}`).join(' · ')}</div>` : ''}
    <div class="row" style="margin-bottom:14px">
      <input class="input" id="campSearch" placeholder="Buscar por nome ou ID..." style="max-width:300px" value="${esc(state.campSearch)}">
      ${level !== 'account' ? `<div class="seg" id="statusSeg">${[['all', 'Todos'], ['active', 'Ativos'], ['paused', 'Pausados']].map(([k, l]) => `<button data-st="${k}" class="${state.campStatus === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
      ${parentsFor(level).length ? `<button class="btn sm ghost" id="clearSel">Limpar filtros de seleção ✕</button>` : ''}
      <div class="grow"></div>
      <span class="dim" style="font-size:12px">${lastSync ? 'Sincronizado ' + localTime(lastSync) : ''}</span>
      <button class="btn" id="syncBtn" ${hasAccounts ? '' : 'disabled'}>${icon('refresh')} Sincronizar Meta</button>
    </div>
    ${!hasAccounts ? `<div class="card empty">${icon('ads')}<h4>Nenhuma conta de anúncio ativa</h4><p>Conecte seu perfil do Facebook em <a href="#/integracoes">Integrações</a> e ative as contas de anúncio,<br>ou <a href="#" id="loadDemo2">carregue dados de demonstração</a>.</p></div>` : `
    <div class="table-wrap">
      <table>
        <thead><tr>
          <th class="l sticky-col nosort" style="width:1%">${level !== 'account' ? '' : ''}</th>
          <th class="l ${key === 'name' ? 'sorted' : ''}" data-sort="name">Nome ${key === 'name' ? (dir > 0 ? '↑' : '↓') : ''}</th>
          ${COLS.map((col) => (col.key === 'budget' && level === 'account' ? '' : `<th data-sort="${col.key}" class="${key === col.key ? 'sorted' : ''}">${col.label} ${key === col.key ? (dir > 0 ? '↑' : '↓') : ''}</th>`)).join('')}
        </tr></thead>
        <tbody>${rows.length ? rows.map((r) => campRow(r, level, sel)).join('') : `<tr><td colspan="${COLS.length + 2}" class="empty" style="text-align:center">Nenhum item com dados no período.</td></tr>`}</tbody>
        <tfoot><tr><td class="sticky-col"></td><td class="l">Total (${rows.length})</td>${COLS.map((col) => (col.key === 'budget' ? (level === 'account' ? '' : '<td></td>') : `<td class="${col.color ? cls(data.total[col.key]) : col.roas ? (data.total.roas >= 1 ? 'pos' : data.total.roas != null ? 'neg' : '') : ''}">${col.fmt(data.total[col.key])}</td>`)).join('')}</tr></tfoot>
      </table>
    </div>
    ${data.unattributed.sales ? `<p class="dim" style="font-size:12px;margin-top:10px">+ ${num(data.unattributed.sales)} vendas (${money(data.unattributed.revenue)}) sem atribuição a anúncios no período — verifique se os parâmetros de UTM estão configurados em <a href="#/utms">UTMs</a>.</p>` : ''}`}`;

  $$('[data-level]', c).forEach((b) => b.onclick = () => { state.level = b.dataset.level; store.set('level', state.level); route(); });
  const search = $('#campSearch', c);
  search.oninput = debounce(() => { state.campSearch = search.value; pageCampaigns(c).then(() => { const s = $('#campSearch', c); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }); }, 250);
  $$('[data-st]', c).forEach((b) => b.onclick = () => { state.campStatus = b.dataset.st; store.set('campStatus', state.campStatus); pageCampaigns(c); });
  $('#clearSel', c)?.addEventListener('click', () => { state.sel.account.clear(); state.sel.campaign.clear(); state.sel.adset.clear(); pageCampaigns(c); });
  $('#loadDemo2', c)?.addEventListener('click', async (e) => { e.preventDefault(); await loadDemoData(); });
  $('#syncBtn', c).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = '<span class="spin"></span> Sincronizando...';
    try {
      const r = await api('/api/meta/sync', { body: { days: 7 } });
      const errs = (r.results || []).filter((x) => x.error);
      if (errs.length) toast(`Erro: ${errs[0].error}`, 'err'); else toast('Dados do Meta atualizados!', 'ok');
      await loadBasics();
    } catch (err) { toast(err.message, 'err'); }
    pageCampaigns(c);
  };
  $$('th[data-sort]', c).forEach((th) => th.onclick = () => {
    const k = th.dataset.sort;
    state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : (k === 'name' ? 1 : -1) };
    store.set('sort', state.sort);
    pageCampaigns(c);
  });
  $$('input[data-selid]', c).forEach((ch) => ch.onchange = () => {
    if (ch.checked) sel.add(ch.dataset.selid); else sel.delete(ch.dataset.selid);
    ch.closest('tr').classList.toggle('sel', ch.checked);
    $(`[data-level="${level}"]`, c).innerHTML = `${LEVELS.find((l) => l[0] === level)[1]}${sel.size ? `<span class="count">${sel.size}</span>` : ''}`;
  });
  $$('[data-drill]', c).forEach((a) => a.onclick = (e) => {
    e.preventDefault();
    const next = { account: 'campaign', campaign: 'adset', adset: 'ad' }[level];
    if (!next) return;
    sel.clear(); sel.add(a.dataset.drill);
    if (level === 'account') { state.sel.campaign.clear(); state.sel.adset.clear(); }
    if (level === 'campaign') state.sel.adset.clear();
    state.level = next; store.set('level', next);
    route();
  });
  $$('input[data-toggle]', c).forEach((t) => t.onchange = async () => {
    const status = t.checked ? 'ACTIVE' : 'PAUSED';
    t.disabled = true;
    try {
      await api(`/api/meta/entity/${t.dataset.toggle}/status`, { body: { status } });
      toast(status === 'ACTIVE' ? 'Ativado no Meta Ads' : 'Pausado no Meta Ads', 'ok');
    } catch (err) { t.checked = !t.checked; toast(err.message, 'err'); }
    t.disabled = false;
  });
  $$('[data-budget]', c).forEach((b) => b.onclick = () => {
    const cur = Number(b.dataset.value) / 100;
    modal('Alterar orçamento diário', `<p class="muted" style="margin-top:0">${esc(b.dataset.name)}</p>
      <div class="field"><label>Novo orçamento diário (R$)</label><input class="input" id="newBudget" type="number" min="1" step="0.01" value="${cur.toFixed(2)}"></div>
      <div class="row">${[-20, -10, 10, 20, 50].map((p) => `<button class="btn sm" data-bump="${p}">${p > 0 ? '+' : ''}${p}%</button>`).join('')}</div>`, {
      onOk: async (m) => {
        const v = Math.round(Number($('#newBudget', m).value) * 100);
        await api(`/api/meta/entity/${b.dataset.budget}/budget`, { body: { daily_budget: v } });
        toast('Orçamento atualizado!', 'ok');
        pageCampaigns(c);
      },
    });
    $$('[data-bump]').forEach((x) => x.onclick = () => { $('#newBudget').value = (cur * (1 + Number(x.dataset.bump) / 100)).toFixed(2); });
  });
}

function campRow(r, level, sel) {
  const active = r.effective_status === 'ACTIVE';
  const statusLabel = { ACTIVE: 'Ativo', PAUSED: 'Pausado', CAMPAIGN_PAUSED: 'Campanha pausada', ADSET_PAUSED: 'Conjunto pausado', ARCHIVED: 'Arquivado', DELETED: 'Excluído', WITH_ISSUES: 'Com problemas', DISAPPROVED: 'Reprovado', PENDING_REVIEW: 'Em análise', IN_PROCESS: 'Processando' }[r.effective_status] || r.effective_status || '';
  const sub = level === 'adset' ? r.campaign_name : level === 'ad' ? r.adset_name : level === 'account' ? r.id : statusLabel;
  const budget = r.daily_budget ? `<span class="budget" data-budget="${r.id}" data-value="${r.daily_budget}" data-name="${esc(r.name)}">${money(r.daily_budget)}<span class="dim">/dia</span></span>`
    : r.lifetime_budget ? `${money(r.lifetime_budget)} <span class="dim">total</span>` : `<span class="dim">${level === 'adset' ? 'CBO' : level === 'campaign' ? 'ABO' : '—'}</span>`;
  return `<tr class="${sel.has(r.id) ? 'sel' : ''}">
    <td class="l sticky-col"><div class="row" style="gap:10px;flex-wrap:nowrap">
      <input type="checkbox" class="check" data-selid="${esc(r.id)}" ${sel.has(r.id) ? 'checked' : ''}>
      ${level !== 'account' ? `<label class="switch" title="${esc(statusLabel)}"><input type="checkbox" data-toggle="${esc(r.id)}" ${r.status === 'ACTIVE' ? 'checked' : ''}><span></span></label>` : ''}
    </div></td>
    <td class="l"><div class="name-cell"><div class="nm">${level !== 'ad' ? `<a href="#" data-drill="${esc(r.id)}"><b>${esc(r.name)}</b></a>` : `<b>${esc(r.name)}</b>`}<small>${esc(sub || '')}${level !== 'account' && level !== 'campaign' && !active ? ` · ${esc(statusLabel)}` : ''}</small></div></div></td>
    ${COLS.map((col) => {
      if (col.key === 'budget') return level === 'account' ? '' : `<td>${budget}</td>`;
      const v = r[col.key];
      const k = col.color ? cls(v) : col.roas ? (v == null ? '' : v >= 1 ? 'pos' : 'neg') : '';
      return `<td class="${k}">${col.fmt(v)}</td>`;
    }).join('')}
  </tr>`;
}

/* ---------- Vendas ---------- */
const STATUS = { approved: 'Aprovada', pending: 'Pendente', refunded: 'Reembolsada', chargeback: 'Chargeback', refused: 'Recusada' };
async function pageOrders(c) {
  const o = state.orders;
  const renderKey=qs({status:o.status,method:o.method,q:o.q,page:o.page});
  const d=await api('/api/orders?'+renderKey);
  if(currentPage()!=='vendas'||renderKey!==qs({status:o.status,method:o.method,q:o.q,page:o.page}))return;
  c.innerHTML = `
    <div class="row" style="margin-bottom:14px">
      <input class="input" id="oq" placeholder="Buscar cliente, e-mail, produto, campanha..." style="max-width:320px" value="${esc(o.q)}">
      <select class="input" id="ost" style="width:auto"><option value="all">Todos os status</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select class="input" id="omt" style="width:auto"><option value="all">Todos os pagamentos</option>${Object.entries(METHOD_INFO).map(([k, v]) => `<option value="${k}" ${o.method === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
      <div class="grow"></div>
      <a class="btn" href="/api/orders.csv?${qs({ status: o.status, method: o.method, q: o.q })}">${icon('down')} Exportar CSV</a>
    </div>
    ${d.rows.length ? `<div class="table-wrap"><table>
      <thead><tr><th class="l nosort">Data</th><th class="l nosort">Produto</th><th class="l nosort">Cliente</th><th class="l nosort">Status</th><th class="l nosort">Pagamento</th><th class="nosort">Valor</th><th class="nosort">Líquido</th><th class="l nosort">Origem</th><th class="l nosort">Campanha</th><th class="l nosort">Anúncio</th></tr></thead>
      <tbody>${d.rows.map((r, i) => `<tr data-i="${i}" style="cursor:pointer">
        <td class="l">${localTime(r.created_at)}</td>
        <td class="l">${esc(r.product_name)}</td>
        <td class="l">${esc(r.customer_name || '—')}<br><small class="dim">${esc(r.customer_email || '')}</small></td>
        <td class="l"><span class="badge ${r.status}">${STATUS[r.status] || r.status}</span></td>
        <td class="l">${METHOD_INFO[r.payment_method]?.name || r.payment_method}</td>
        <td>${money(r.amount)}</td><td>${money(r.net)}</td>
        <td class="l">${esc(r.utm_source || '—')}</td>
        <td class="l" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc((r.utm_campaign || '—').split('|')[0])}</td>
        <td class="l" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc((r.utm_content || '—').split('|')[0])}</td>
      </tr>`).join('')}</tbody></table></div>
      <div class="pager"><span>${num(d.total)} pedidos</span><div class="row">
        <button class="btn sm" id="prev" ${d.page <= 1 ? 'disabled' : ''}>Anterior</button><span>Página ${d.page} de ${d.pages}</span><button class="btn sm" id="next" ${d.page >= d.pages ? 'disabled' : ''}>Próxima</button>
      </div></div>`
    : `<div class="card empty">${icon('inbox')}<h4>Nenhuma venda encontrada</h4><p>As vendas chegam pelos webhooks configurados em <a href="#/integracoes">Integrações</a>.</p></div>`}`;

  const reload = () => pageOrders(c);
  const q = $('#oq', c);
  q.oninput = debounce(() => { o.q = q.value; o.page = 1; reload().then(() => { const s = $('#oq', c); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }); }, 300);
  $('#ost', c).onchange = (e) => { o.status = e.target.value; o.page = 1; reload(); };
  $('#omt', c).onchange = (e) => { o.method = e.target.value; o.page = 1; reload(); };
  $('#prev', c)?.addEventListener('click', () => { o.page--; reload(); });
  $('#next', c)?.addEventListener('click', () => { o.page++; reload(); });
  $$('tbody tr[data-i]', c).forEach((tr) => tr.onclick = () => orderDetail(d.rows[tr.dataset.i]));
}
function orderDetail(r) {
  const line = (k, v) => `<div class="row" style="justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);flex-wrap:nowrap"><span class="muted">${k}</span><span style="text-align:right;word-break:break-all">${v}</span></div>`;
  modal(`Pedido ${r.external_id}`, [
    line('Status', `<span class="badge ${r.status}">${STATUS[r.status]}</span>`),
    line('Plataforma', esc(r.platform)),
    line('Data', localTime(r.created_at)),
    r.approved_at ? line('Aprovado em', localTime(r.approved_at)) : '',
    line('Produto', esc(r.product_name)),
    line('Valor', money(r.amount)),
    line('Taxa do gateway', money(r.fee)),
    line('Pagamento', METHOD_INFO[r.payment_method]?.name || r.payment_method),
    line('Cliente', esc(r.customer_name || '—')),
    line('E-mail', esc(r.customer_email || '—')),
    line('Telefone', esc(r.customer_phone || '—')),
    line('utm_source', esc(r.utm_source || '—')),
    line('utm_campaign', esc(r.utm_campaign || '—')),
    line('utm_medium', esc(r.utm_medium || '—')),
    line('utm_content', esc(r.utm_content || '—')),
    line('utm_term', esc(r.utm_term || '—')),
    r.src ? line('src', esc(r.src)) : '',
    r.sck ? line('sck', esc(r.sck)) : '',
    r.capi_status ? line('API de Conversões', esc(r.capi_status)) : '',
  ].join(''), { hideOk: true, wide: true });
}

/* ---------- UTMs ---------- */
const META_UTM = 'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}';
const copyBox = (text) => `<div class="copy-row"><div class="code">${esc(text)}</div><button class="btn" data-copy="${esc(text)}">${icon('copy')} Copiar</button></div>`;
async function pageUtms(c) {
  const base = state.settings.base_url;
  const script = `<script src="${base}/utms.js" async></script>`;
  c.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h3>1. Parâmetros de URL no Meta Ads</h3>
        <p class="muted" style="margin-top:0">Cole este texto no campo <b>Parâmetros de URL</b> de <b>todos os anúncios</b> (nível do anúncio → Rastreamento). É ele que liga cada venda à campanha, conjunto e anúncio exatos.</p>
        ${copyBox(META_UTM)}
        <ol class="steps" style="margin-top:16px">
          <li>No Gerenciador de Anúncios, selecione os anúncios e clique em <b>Editar</b>.</li>
          <li>Role até <b>Rastreamento → Parâmetros de URL</b> e cole o texto acima.</li>
          <li>Publique. Dica: dá para editar vários anúncios de uma vez.</li>
        </ol>
      </div>
      <div class="card">
        <h3>2. Script de UTMs na página</h3>
        <p class="muted" style="margin-top:0">Cole no <b>&lt;head&gt;</b> da sua página de vendas / presell. Ele guarda as UTMs e repassa automaticamente para os links do checkout (inclusive <b>src/sck</b> da Hotmart).</p>
        <div id="utmScriptBox">${copyBox(script)}</div><div class="field" style="margin-top:14px"><label>Domínios do checkout externo (opcional)</label><input class="input" id="utmHosts" placeholder="pay.exemplo.com, checkout.exemplo.com"><small>O script só repassa UTMs no próprio domínio ou nos domínios autorizados aqui. Instale após o consentimento quando necessário.</small></div><button class="btn sm" id="utmPrepare">Preparar código do site</button>
        <div class="alert warn" style="margin-top:14px">O script precisa ser carregado de um endereço público. Configure a <b>URL pública</b> do seu servidor em <a href="#/config">Configurações</a> (hoje: <b>${esc(base)}</b>).</div>
      </div>
    </div>
    <div class="grid two section">
      <div class="card">
        <h3>Gerador de link com UTM</h3>
        <div class="field"><label>Origem</label><select class="input" id="gSrc">
          <option value="FB">Facebook / Instagram Ads (parâmetros dinâmicos)</option>
          <option value="google">Google Ads</option><option value="tiktok">TikTok Ads</option><option value="kwai">Kwai Ads</option><option value="manual">Manual</option></select></div>
        <div class="field"><label>URL da página</label><input class="input" id="gUrl" placeholder="https://seusite.com/oferta"></div>
        <div id="gManual" style="display:none">
          <div class="two grid"><div class="field"><label>utm_source</label><input class="input" id="mS" value="instagram"></div><div class="field"><label>utm_campaign</label><input class="input" id="mC" value="bio"></div></div>
          <div class="two grid"><div class="field"><label>utm_medium</label><input class="input" id="mM"></div><div class="field"><label>utm_content</label><input class="input" id="mT"></div></div>
        </div>
        <div class="field"><label>Resultado</label><div id="gOut"></div></div>
      </div>
      <div class="card">
        <h3>Testar URL</h3>
        <p class="muted" style="margin-top:0">Cole a URL de destino de um anúncio (ou de uma venda) para conferir se os IDs estão sendo capturados.</p>
        <div class="field"><input class="input" id="tUrl" placeholder="https://seusite.com/?utm_source=FB&utm_campaign=..."></div>
        <div id="tOut"></div>
      </div>
    </div>`;

  $('#utmPrepare',c).onclick=()=>{
    const raw=$('#utmHosts',c).value.split(/[,;\s]+/).filter(Boolean);
    const hosts=[];
    for(const h of raw){
      try{const u=new URL(h.includes('://')?h:'https://'+h);if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||!u.hostname.includes('.'))throw Error();hosts.push(u.hostname.toLowerCase());}
      catch{toast('Informe apenas domínios HTTPS válidos, sem caminhos.','err');return;}
    }
    const tag=hosts.length?'<script>window.TRACKFY_CHECKOUT_DOMAINS = '+JSON.stringify([...new Set(hosts)])+';</script>\n'+script:script;
    $('#utmScriptBox',c).innerHTML=copyBox(tag);toast('Código preparado. Copie e instale no site.','ok');
  };
  const TEMPL = {
    FB: META_UTM,
    google: 'utm_source=google&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={keyword}',
    tiktok: 'utm_source=tiktok&utm_campaign=__CAMPAIGN_NAME__|__CAMPAIGN_ID__&utm_medium=__AID_NAME__|__AID__&utm_content=__CID_NAME__|__CID__&utm_term=__PLACEMENT__',
    kwai: 'utm_source=kwai&utm_campaign={{campaign_name}}|{{campaign_id}}&utm_medium={{adset_name}}|{{adset_id}}&utm_content={{creative_name}}|{{creative_id}}',
  };
  const gen = () => {
    const src = $('#gSrc').value;
    $('#gManual').style.display = src === 'manual' ? '' : 'none';
    let params = TEMPL[src];
    if (src === 'manual') params = new URLSearchParams(Object.fromEntries([['utm_source', $('#mS').value], ['utm_campaign', $('#mC').value], ['utm_medium', $('#mM').value], ['utm_content', $('#mT').value]].filter((p) => p[1]))).toString();
    const u = $('#gUrl').value.trim();
    const out = u ? `${u}${u.includes('?') ? '&' : '?'}${params}` : params;
    $('#gOut').innerHTML = copyBox(out);
  };
  $$('#gSrc, #gUrl, #mS, #mC, #mM, #mT').forEach((el) => el.oninput = gen);
  gen();
  $('#tUrl').oninput = () => {
    let u;
    try { u = new URL($('#tUrl').value.trim()); } catch { $('#tOut').innerHTML = ''; return; }
    const id = (v) => (String(v || '').match(/(\d{6,})\s*$/) || [])[1];
    const rows = [['utm_source', u.searchParams.get('utm_source')], ['Campanha', u.searchParams.get('utm_campaign')], ['Conjunto', u.searchParams.get('utm_medium')], ['Anúncio', u.searchParams.get('utm_content')], ['Posicionamento', u.searchParams.get('utm_term')]];
    $('#tOut').innerHTML = rows.map(([k, v], i) => `<div class="method"><div class="name">${k}<small>${esc(v || 'não encontrado')}</small></div><div class="val">${i >= 1 && i <= 3 ? (id(v) ? `<span class="badge approved">ID ${id(v)}</span>` : '<span class="badge refused">sem ID</span>') : v ? '<span class="badge approved">ok</span>' : '<span class="badge refused">faltando</span>'}</div></div>`).join('');
  };
}

/* ---------- Integracoes ---------- */
const PLAT_COLORS = { kiwify: '#22c55e', hotmart: '#f04e23', eduzz: '#1e40af', perfectpay: '#0ea5e9', monetizze: '#f59e0b', braip: '#7c3aed', cakto: '#10b981', ticto: '#6366f1', yampi: '#db2777', greenn: '#16a34a', lastlink: '#111827', pagtrust: '#0f766e', generic: '#475569' };
const PLAT_HELP = {
  kiwify: 'Kiwify → Apps → Webhooks → Criar webhook. Cole a URL e marque todos os eventos (compra aprovada, pix gerado, boleto gerado, reembolso, chargeback, recusada).',
  hotmart: 'Hotmart → Ferramentas → Webhook (API e Notificações) → Cadastrar webhook. Versão 2.0.0 e todos os eventos de compra.',
  eduzz: 'Eduzz (Órbita) → Configurações → Webhook/Notificações. Cole a URL e selecione os eventos de fatura.',
  perfectpay: 'Perfect Pay → Ferramentas → Webhook → Adicionar. Cole a URL e selecione todos os status.',
};
async function pageIntegrations(c) {
  const [prof, acc, integ, fb] = await readBatch(['/api/meta/profiles','/api/meta/accounts','/api/integrations','/api/meta/login/config']);
  if(currentPage()!=='integracoes')return;
  const fbResult=new URLSearchParams(location.hash.split('?')[1]||'').get('facebook');
  if(fbResult){const messages={connected:'Facebook conectado! Ative as contas de anúncio que deseja acompanhar.',session:'Sua sessão expirou. Entre no Trackfy e tente novamente.',invalid:'Autorização expirada ou inválida. Tente novamente.',cancelled:'Autorização cancelada.',different:'Você autorizou outro perfil. Use Conectar com Facebook para adicioná-lo.',noaccounts:'Nenhuma conta de anúncios autorizada foi encontrada.',failed:'A Meta não confirmou a conexão. Confira permissões e configuração do aplicativo.'};toast(messages[fbResult]||'Confira a conexão.',fbResult==='connected'?'ok':'err');history.replaceState(null,'',location.pathname+location.search+'#/integracoes');}
  const s = state.settings;
  const accounts = acc.accounts;
  c.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h3><span class="plat-logo" style="background:#1877f2;width:28px;height:28px;font-size:13px">f</span> Meta Ads <span class="sub"><button class="btn sm primary" id="addProfile" style="background:#1877f2;border-color:#1877f2;color:white">Conectar com Facebook</button></span></h3>
        ${!fb.configured?`<p class="muted">Login direto ainda não ativado. ${state.user?.role==='admin'?'<a href="#/admin">Configurar uma única vez na Administração</a>.':'Aguarde a ativação pelo administrador.'}</p>`:''}
        <p class="muted" style="font-size:12px">Entre pelo Facebook e autorize suas contas de anúncios. Não precisa copiar token.</p>
        ${prof.profiles.length ? prof.profiles.map((p) => `<div class="list-item"><div class="avatar">${esc(p.name[0])}</div><div class="grow"><b>${esc(p.name)}</b><small>${p.connection_type==='facebook'?'Login Facebook':'Token manual'} · Conectado em ${localTime(p.created_at)}${p.oauth_expires_ms?` · ${p.oauth_expires_ms<=Date.now()?'Expirado':'Válido até '+new Date(p.oauth_expires_ms).toLocaleDateString('pt-BR')}`:''}</small></div>
          <button class="btn sm" data-reprof="${p.id}" data-connection="${esc(p.connection_type||'manual')}">${p.connection_type==='facebook'?'Reconectar':'Atualizar token'}</button><button class="btn sm danger" data-delprof="${p.id}">${icon('trash')}</button></div>`).join('')
        : '<p class="muted">Nenhum perfil conectado. Conecte um perfil do Facebook com acesso às suas contas de anúncio.</p>'}
        <button class="btn sm" id="addProfileManual" style="margin-top:8px">Conectar por token (avançado)</button>
        <h3 style="margin-top:18px">Contas de anúncio <span class="sub">${accounts.filter((a) => a.enabled).length} ativas</span></h3>
        ${accounts.length ? accounts.map((a) => `<div class="list-item">
          <label class="switch"><input type="checkbox" data-acc="${esc(a.id)}" ${a.enabled ? 'checked' : ''}><span></span></label>
          <div class="grow"><b>${esc(a.name)}</b><small>${esc(a.id)} · ${esc(a.currency || '')} ${a.profile_name ? '· ' + esc(a.profile_name) : a.id.startsWith('act_demo') ? '· demonstração' : ''}
            ${a.last_error ? `<span class="neg"> · ${esc(a.last_error)}</span>` : a.last_sync ? ` · sincronizada ${localTime(a.last_sync)}` : ''}</small></div>
          ${a.account_status && a.account_status !== 1 ? '<span class="badge refused">Inativa/bloqueada</span>' : ''}
        </div>`).join('') : '<p class="dim">As contas aparecem aqui depois de conectar um perfil.</p>'}
        ${accounts.some((a) => a.enabled && !a.id.startsWith('act_demo')) ? `<div class="row" style="margin-top:14px"><select class="input" id="syncDays" style="width:auto"><option value="3">Últimos 3 dias</option><option value="7" selected>Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option></select><button class="btn" id="syncNow">${icon('refresh')} Sincronizar agora</button></div>
          <p class="dim" style="font-size:12px">Atualização automática: a cada 15 min por conta enquanto o painel está aberto, mais a rotina diária no servidor. <a href="#/automacao">Ver diagnóstico</a>.</p>` : ''}
      </div>
      <div class="card">
        <h3>Plataformas de venda e gateways (webhooks) <span class="sub"><button class="btn sm primary" id="addInteg">${icon('plus')} Nova integração</button></span></h3>
        ${integ.integrations.length ? integ.integrations.map((i) => `<div class="list-item" style="flex-wrap:wrap">
          <div class="plat-logo" style="background:${PLAT_COLORS[i.platform] || '#475569'}">${esc(i.platform_name[0])}</div>
          <div class="grow"><b>${esc(i.name)}</b><small>${esc(i.platform_name)} · ${num(i.events)} eventos${i.last_event ? ' · último ' + localTime(i.last_event) : ' · aguardando o primeiro evento'}</small></div>
          <button class="btn sm danger" data-delinteg="${i.id}">${icon('trash')}</button>
          <div style="width:100%">${copyBox(i.url)}<label class="row" style="margin:10px 0"><input type="checkbox" data-x1gateway="${i.id}" ${i.x1_phone_match?'checked':''}> Integração exclusiva de WhatsApp X1 — vincular por telefone</label><small class="muted">Ative somente se este webhook receber apenas vendas X1. O telefone e a data do pedido são necessários; referências explícitas funcionam sem esta opção.</small>${PLAT_HELP[i.platform] ? `<p class="dim" style="font-size:12px;margin:8px 0 0">${PLAT_HELP[i.platform]}</p>` : ''}</div>
        </div>`).join('') : `<p class="muted">Crie uma integração para seu checkout ou gateway. Cada uma gera uma URL de webhook para importar pagamentos. Para WhatsApp X1, utilize uma referência de atendimento ou uma integração exclusiva com telefone do comprador.</p>`}
        ${/localhost|127\.0\.0\.1/.test(s.base_url) ? '<div class="alert warn" style="margin-top:12px">Sua URL é <b>localhost</b>: as plataformas não conseguem enviar webhooks para ela. Publique o servidor (VPS, Railway, Render) ou use um túnel (cloudflared / ngrok) e configure a URL pública em Configurações.</div>' : ''}
      </div>
    </div>
    <div class="grid two section">
      <div class="card">
        <h3>API de Conversões do Meta (Pixel) <span class="sub"><span class="badge ${s.capi_enabled==='1'?'approved':'pending'}">${s.capi_enabled==='1'?'Envio habilitado':'Desativado'}</span></span></h3>
        <p class="muted">Envie compras aprovadas da loja ao pixel escolhido, usando a autorização do Facebook. E-mail e telefone são protegidos por hash antes do envio.</p>
        <div class="field"><label>Modo de configuração</label><select class="input" id="capiMode"><option value="auto" ${s.capi_mode==='auto'||(!s.capi_mode&&!s.pixel_id)?'selected':''}>Automático — conexão Facebook</option><option value="manual" ${s.capi_mode==='manual'||(!s.capi_mode&&s.pixel_id)?'selected':''}>Manual — token da API de Conversões</option></select></div>
        <div id="capiAuto">
          <div class="field"><label>Conta de anúncios conectada</label><select class="input" id="capiAccount"><option value="">Selecione a conta</option>${accounts.filter(a=>a.enabled&&a.profile_id&&!a.id.startsWith('act_demo')).map(a=>'<option value="'+esc(a.id)+'" '+(s.capi_account_id===a.id?'selected':'')+'>'+esc(a.name)+' · '+esc(a.id)+'</option>').join('')}</select></div>
          <div class="field"><label>Pixel / conjunto de dados</label><select class="input" id="capiPixel"><option value="">Selecione a conta primeiro</option></select><div class="row" style="margin-top:8px"><button class="btn sm" id="capiRefresh">Buscar pixels</button><button class="btn sm" id="capiCreate">Criar pixel</button></div><small id="capiStatus">Escolha a conta para consultar os pixels autorizados.</small></div>
          <label class="row" style="margin:12px 0"><input type="checkbox" id="capiUnattributed" ${s.capi_include_unattributed==='1'?'checked':''}> Enviar também compras sem UTMs (somente se pertencerem à mesma loja)</label>
          <p class="muted" style="font-size:12px">Pedidos de outras contas de anúncio ou sem correspondência segura não são enviados a este pixel. Se a Meta não aceitar a credencial do perfil para a API de Conversões, reconecte o perfil ou use o modo manual.</p>
        </div>
        <div id="capiManual" hidden>
          <div class="field"><label>ID do Pixel</label><input class="input" id="pixelId" value="${esc(s.capi_mode==='auto'?s.capi_manual_pixel_id||'':s.pixel_id)}" placeholder="123456789012345"></div>
          <div class="field"><label>Token da API de Conversões</label><input type="password" autocomplete="new-password" class="input" id="capiToken" placeholder="${s.capi_token?'Token anterior salvo — deixe em branco para mantê-lo no mesmo pixel':'EAAB...'}"><small>Gerenciador de Eventos → seu pixel → Configurações → Gerar token de acesso.</small></div>
        </div>
        <div class="row" style="margin:14px 0"><label class="switch"><input type="checkbox" id="capiOn" ${s.capi_enabled==='1'?'checked':''}><span></span></label> Enviar compras aprovadas para o Pixel</div>
        <p class="muted" style="font-size:12px">A seleção confirma acesso de leitura ao pixel; o envio só será confirmado após uma compra real. Use consentimento e a mesma identificação de evento no site para deduplicar eventos de navegador e servidor.</p>
        <button class="btn primary" id="saveCapi">Salvar / ativar rastreamento</button>
      </div>
      <div class="card">
        <h3>API de pedidos</h3>
        <p class="muted" style="margin-top:0">Use para enviar vendas de qualquer checkout próprio ou plataforma sem integração nativa.</p>
        <div class="field"><label>Token (header <b>x-api-token</b>)</label>${copyBox(s.api_token)}</div>
        <div class="field"><label>Exemplo</label><div class="code">POST ${esc(s.base_url)}/api/v1/orders
x-api-token: ${esc(s.api_token)}
Content-Type: application/json

{
  "order_id": "PED-1001",
  "platform": "meucheckout",
  "status": "approved",        // pending | approved | refused | refunded | chargeback
  "payment_method": "pix",     // pix | credit_card | boleto
  "amount_cents": 9700,
  "gateway_fee_cents": 450,
  "product_name": "Meu Produto",
  "customer": { "name": "Maria", "email": "maria@email.com", "phone": "11999999999" },
  "tracking": { "utm_source": "FB", "utm_campaign": "Campanha|1202...", "utm_medium": "Conjunto|1202...", "utm_content": "Anuncio|1202..." },
  "created_at": "2026-10-26T14:30:00-03:00"
}</div></div>
        <p class="muted">Para vendas X1, envie <code>tracking.x1_lead_code</code> com a referência do atendimento. Para vincular pelo telefone, informe <code>tracking.channel</code> como <code>whatsapp_x1</code>, além de <code>customer.phone</code> e <code>created_at</code>. Use o mesmo order_id em todos os eventos do pagamento.</p><button class="btn sm" id="regenToken">Gerar novo token</button>
      </div>
    </div>`;

  const reload = () => pageIntegrations(c);
  const profileModal = () => modal('Conectar perfil do Facebook', `
    <ol class="steps">
      <li>Acesse <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a> (ou crie um <b>Usuário do sistema</b> no Business Manager para um token que não expira).</li>
      <li>Selecione seu app e adicione as permissões <b>ads_read</b>, <b>ads_management</b> e <b>business_management</b>.</li>
      <li>Clique em <b>Generate Access Token</b>, autorize e copie o token.</li>
    </ol>
    <div class="field"><label>Token de acesso</label><input type="password" class="input" id="tok" autocomplete="new-password" placeholder="EAAB..."></div>
    <div class="alert">O token fica salvo apenas no seu servidor e é usado para ler métricas e ligar/desligar/alterar orçamento dos anúncios.</div>`, {
    okText: 'Conectar',
    onOk: async (m) => {
      const r = await api('/api/meta/profiles', { body: { token: $('#tok', m).value } });
      toast(`${r.profile.name} conectado · ${r.accounts} contas encontradas. Ative as contas que deseja acompanhar.`, 'ok');
      reload();
    },
  });
  const facebookLogin=async (button,profileId=null)=>{
    if(!fb.configured){
      modal('Login Facebook indisponível','<p>O administrador precisa ativar o Login do Facebook para Empresas uma única vez. Depois, basta autorizar sua conta no Facebook.</p>'+(state.user?.role==='admin'?'<a class="btn primary" href="#/admin" id="fbGoAdmin">Configurar integração da plataforma</a>':''),{hideOk:true});
      const l=$('#fbGoAdmin');if(l)l.onclick=()=>l.closest('.modal-bg')?.remove();return;
    }
    button.disabled=true;
    try{const r=await api('/api/meta/login/start',{body:{profile_id:profileId}});const u=new URL(r.url);if(u.origin!=='https://www.facebook.com')throw Error('Endereço de autorização inválido.');location.assign(u.href);}
    catch(e){toast(e.message,'err');button.disabled=false;}
  };
  $('#addProfile',c).onclick=e=>facebookLogin(e.currentTarget);
  $('#addProfileManual',c).onclick=profileModal;
  $$('[data-reprof]',c).forEach(b=>b.onclick=()=>b.dataset.connection==='facebook'?facebookLogin(b,Number(b.dataset.reprof)):profileModal());
  $$('[data-delprof]', c).forEach((b) => b.onclick = () => modal('Remover perfil', '<p>As contas deste perfil deixarão de ser sincronizadas. Os dados já importados continuam salvos.</p>', {
    okText: 'Remover', onOk: async () => { await api(`/api/meta/profiles/${b.dataset.delprof}`, { method: 'DELETE' }); await loadBasics(); reload(); },
  }));
  $$('[data-acc]', c).forEach((t) => t.onchange = async () => {
    await api(`/api/meta/accounts/${encodeURIComponent(t.dataset.acc)}`, { method: 'PUT', body: { enabled: t.checked } });
    await loadBasics();
    if (t.checked && !t.dataset.acc.startsWith('act_demo')) {
      toast('Conta ativada. Importando os últimos 30 dias...');
      try { await api('/api/meta/sync', { body: { days: 30 } }); toast('Importação concluída!', 'ok'); } catch (e) { toast(e.message, 'err'); }
      await loadBasics();
      reload();
    }
  });
  $('#syncNow', c)?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = '<span class="spin"></span> Sincronizando...';
    try {
      const r = await api('/api/meta/sync', { body: { days: Number($('#syncDays', c).value) } });
      const errs = (r.results || []).filter((x) => x.error);
      toast(errs.length ? `Erro: ${errs[0].error}` : 'Sincronizado!', errs.length ? 'err' : 'ok');
    } catch (err) { toast(err.message, 'err'); }
    await loadBasics(); reload();
  });
  $('#addInteg', c).onclick = () => modal('Nova integração', `
    <div class="field"><label>Plataforma</label><select class="input" id="ip">${Object.entries(integ.platforms).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
    <div class="field"><label>Nome (opcional)</label><input class="input" id="in" placeholder="Ex.: Checkout WhatsApp"></div><label class="row"><input type="checkbox" id="x1gatewayNew"> Recebe somente pagamentos X1 — ativar correspondência por telefone</label><p class="muted">Para qualquer integração, a referência de atendimento é a forma mais segura. Use a opção genérica apenas se o webhook fornecer pedido, status, valor, telefone e data em um formato reconhecido.</p>`, {
    okText: 'Criar', onOk: async (m) => { await api('/api/integrations', { body: { platform: $('#ip', m).value, name: $('#in', m).value, x1_phone_match: $('#x1gatewayNew',m).checked } }); toast('Integração criada! Copie a URL e cole na plataforma.', 'ok'); reload(); },
  });
  $$('[data-x1gateway]',c).forEach(t=>t.onchange=async()=>{const enabled=t.checked;t.disabled=true;try{await api('/api/integrations/'+t.dataset.x1gateway+'/x1',{method:'PUT',body:{enabled}});toast(enabled?'Vínculo automático por telefone ativado nesta integração X1.':'Vínculo por telefone desativado. Referências continuam funcionando.','ok');}catch(e){t.checked=!enabled;toast(e.message,'err');}finally{t.disabled=false;}});
  $$('[data-delinteg]', c).forEach((b) => b.onclick = () => modal('Excluir integração', '<p>A URL deixará de receber vendas. As vendas já recebidas continuam salvas.</p>', {
    okText: 'Excluir', onOk: async () => { await api(`/api/integrations/${b.dataset.delinteg}`, { method: 'DELETE' }); reload(); },
  }));
  const pm=$('#capiMode',c),pa=$('#capiAccount',c),pp=$('#capiPixel',c),ps=$('#capiStatus',c),pr=$('#capiRefresh',c),pc=$('#capiCreate',c),save=$('#saveCapi',c);
  let pixelRequest=0;
  const fillPixels=(list,preferred)=>{pp.innerHTML='<option value="">Selecione o pixel</option>'+list.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+' · '+esc(p.id)+'</option>').join('');pp.value=list.some(p=>p.id===preferred)?preferred:list.length===1?list[0].id:'';};
  const fetchPixels=async(preferred='')=>{
   const account=pa.value,seq=++pixelRequest;pp.innerHTML='<option value="">Buscando pixels...</option>';pp.disabled=true;pr.disabled=true;pc.disabled=true;
   if(!account){pp.innerHTML='<option value="">Selecione a conta primeiro</option>';ps.textContent='Selecione uma conta de anúncios ativa. Se não houver, conecte o Facebook acima.';pr.disabled=false;return;}
   ps.textContent='Consultando a Meta...';
   try{const r=await api('/api/meta/pixels?account_id='+encodeURIComponent(account));if(seq!==pixelRequest)return;fillPixels(r.pixels,preferred);ps.textContent=r.pixels.length?r.pixels.length+' pixel(s) autorizado(s). Selecione o pixel da loja.':'Nenhum pixel disponível. Crie um pixel ou autorize o acesso na Meta.';}
   catch(e){if(seq!==pixelRequest)return;pp.innerHTML='<option value="">Não foi possível consultar</option>';ps.textContent=e.message;}
   finally{if(seq===pixelRequest){pp.disabled=false;pr.disabled=false;pc.disabled=false;}}
  };
  const changeMode=()=>{$('#capiAuto',c).hidden=pm.value==='manual';$('#capiManual',c).hidden=pm.value!=='manual';if(pm.value==='auto'&&pa.value)fetchPixels(s.capi_account_id===pa.value?s.pixel_id:'');};
  pm.onchange=changeMode;
  pa.onchange=()=>fetchPixels(s.capi_account_id===pa.value?s.pixel_id:'');
  pr.onclick=()=>fetchPixels(pp.value);
  pc.onclick=()=>{const account=pa.value;if(!account){toast('Selecione a conta de anúncios primeiro.','err');return;}
   modal('Criar pixel na Meta','<p>Será criado um novo pixel na conta selecionada. Isso não instala o pixel no site nem ativa o envio de compras.</p><div class="field"><label>Nome do pixel</label><input class="input" id="newPixelName" maxlength="100" placeholder="Pixel da minha loja"></div>',{okText:'Confirmar criação',onOk:async m=>{const r=await api('/api/meta/pixels',{body:{account_id:account,name:$('#newPixelName',m).value.trim(),confirmed:true}});toast('Pixel criado. Selecione e salve para habilitar.','ok');if(pa.value===account)await fetchPixels(r.pixel.id);}});
  };
  save.onclick=async()=>{
   const enabled=$('#capiOn',c).checked,mode=pm.value==='manual'?'manual':'auto';
   const payload=enabled?{enabled,mode,confirmed:true,pixel_id:mode==='auto'?pp.value:$('#pixelId',c).value.trim(),...(mode==='auto'?{account_id:pa.value,include_unattributed:$('#capiUnattributed',c).checked}:{token:$('#capiToken',c).value.trim()})}:{enabled:false};
   if(enabled&&!payload.pixel_id){toast('Selecione um pixel válido.','err');return;}
   const apply=async()=>{save.disabled=true;try{await api('/api/meta/capi',{method:'PUT',body:payload});await loadBasics();toast(enabled?'Configuração salva. Recebimento depende da primeira compra real.':'Envio de conversões desativado.','ok');await reload();}catch(e){toast(e.message,'err');}finally{save.disabled=false;}};
   if(!enabled){await apply();return;}
   modal('Ativar envio de conversões','<p>Você autoriza o Trackfy a enviar as próximas compras aprovadas da loja e identificadores protegidos por hash ao pixel <b>'+esc(payload.pixel_id)+'</b> da Meta. Confirme que pertence à loja e que existe base legal para compartilhar esses dados.</p><p class="muted">O modo automático usa a credencial da conta conectada, se a Meta permitir o envio. Nenhum evento de teste será criado.</p>',{okText:'Autorizar e ativar',onOk:apply});
  };
  if(!s.capi_mode&&!s.pixel_id)pm.value='auto';
  if(!pa.value&&accounts.filter(a=>a.enabled&&a.profile_id&&!a.id.startsWith('act_demo')).length===1)pa.value=accounts.filter(a=>a.enabled&&a.profile_id&&!a.id.startsWith('act_demo'))[0].id;
  changeMode();
  $('#regenToken', c).onclick = () => modal('Gerar novo token', '<p>O token atual vai parar de funcionar imediatamente.</p>', {
    okText: 'Gerar', onOk: async () => { await api('/api/user/api-token', { method: 'POST' }); await loadBasics(); reload(); },
  });
}

/* ---------- Taxas e custos ---------- */
async function pageAutomation(c){
 const d=await api('/api/automation/status');if(currentPage()!=='automacao')return;
 const a=d.accounts,p=d.payments,w=d.whatsapp,px=d.pixel,ch=d.chatgpt;
 const good=a.filter(x=>!x.expired&&!x.has_error&&x.last_sync&&Date.now()-Date.parse(x.last_sync)<86400000).length;
 const row=(title,kind,body,href,label)=>'<div class="card x1-section"><div class="row"><h3>'+esc(title)+'</h3><div class="grow"></div><span class="badge '+(kind==='ok'?'approved':'pending')+'">'+(kind==='ok'?'Em funcionamento':kind==='pending'?'Pendente':'Atenção')+'</span></div><p class="muted">'+esc(body)+'</p>'+(href?'<a class="btn sm" href="'+href+'">'+esc(label||'Configurar')+'</a>':'')+'</div>';
 c.innerHTML='<div class="x1-head"><div><h2>Central de automação</h2><p class="muted">Acompanhe integrações, dados recebidos e ações que ainda dependem de autorização. Diagnóstico em '+esc(localTime(d.checked_at))+'.</p></div><button class="btn" id="autoReload">'+icon('refresh')+' Atualizar</button></div>'+
 '<div class="card x1-section"><div class="row"><h3>Sincronização automática Meta Ads</h3><div class="grow"></div><span class="badge '+(d.automatic?'approved':'pending')+'">'+(d.automatic?'Ativada':'Pausada')+'</span></div><p class="muted">Com o painel aberto, tenta atualizar contas ativas a cada 15 minutos, respeitando limites de tempo. Com o painel fechado, a rotina diária da Vercel processa as contas disponíveis. A atualização do painel ocorre a cada minuto, sem interferir na edição.</p><label class="row"><input type="checkbox" id="autoEnabled" '+(d.automatic?'checked':'')+'> Manter sincronização automática</label><div class="row" style="margin-top:12px"><button class="btn primary" id="autoRun">Sincronizar agora</button><a class="btn" href="#/integracoes">Gerenciar contas</a></div>'+
 (a.length?'<div class="table-wrap" style="margin-top:16px"><table><thead><tr><th class="l">Conta</th><th>Última atualização</th><th>Última tentativa</th><th class="l">Estado</th></tr></thead><tbody>'+a.map(x=>'<tr><td class="l">'+esc(x.name)+'</td><td>'+esc(x.last_sync?localTime(x.last_sync):'Nunca')+'</td><td>'+esc(x.last_attempt?localTime(x.last_attempt):'—')+'</td><td class="l">'+esc(x.expired?'Reconectar Facebook':x.has_error?'Falha na sincronização':x.expires_soon?'Autorização vence em breve':!x.last_sync?'Aguardando sincronização':'Conectada')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">Conecte e ative uma conta de anúncios em Integrações.</p>')+'</div>'+
 '<div class="grid two">'+
 row('Pagamentos e vendas',p.recent_orders||p.receiving?'ok':'pending',p.integrations+' integração(ões) cadastrada(s), '+p.receiving+' com eventos recebidos. '+p.recent_orders+' pedidos nos últimos 7 dias. '+(p.latest?'Última atualização: '+localTime(p.latest)+'.':'Conecte seu checkout/gateway para receber pagamentos.'),'#/integracoes','Configurar gateway')+
 row('WhatsApp X1',w.receiving?'ok':w.wrong_config?'warning':'pending',w.wrong_config?'Configuration ID do WhatsApp está igual ao do Facebook Ads. É necessário um Embedded Signup exclusivo.':w.receiving?w.receiving+' número(s) já receberam eventos.':w.connected?'Número autorizado; aguardando mensagens reais.':w.webhook_verified?'Webhook verificado; falta concluir autorização de um número.':'Webhook e autorização pendentes.','#/x1','Ver WhatsApp')+
 row('Pixel e API de Conversões',!px.enabled?'pending':px.errors?'warning':px.sent?'ok':'pending',!px.enabled?'Selecione e autorize um pixel em Integrações.':'Envio habilitado ('+px.mode+'). '+px.sent+' envio(s) confirmado(s) pela Meta e '+px.errors+' erro(s) entre os pedidos dos últimos 7 dias. '+(!px.sent?'Aguardando compra real.':''),'#/integracoes','Gerenciar Pixel')+
 row('UTMs e atribuição',p.no_ids?'warning':p.recent_paid?'ok':'pending',p.no_ids+' de '+p.recent_paid+' compra(s) aprovada(s) nos últimos 7 dias sem IDs explícitos de anúncio/campanha/conjunto. Instale o script no site e configure os parâmetros nos anúncios.','#/utms','Configurar UTMs')+
 row('ChatGPT',ch.connected?'ok':'pending',ch.connected+' autorização(ões) ativa(s), '+ch.pending+' proposta(s) aguardando aprovação. Alterações de campanha e orçamento exigem confirmação.','#/chatgpt','Abrir ChatGPT')+
 row('Taxas e custos','pending','Taxas informadas pelo gateway prevalecem; as demais usam os valores configurados. Impostos e custos de produtos precisam refletir as condições reais da empresa.','#/taxas','Conferir custos')+'</div>';
 $('#autoReload',c).onclick=()=>{invalidateReads();pageAutomation(c);};
 $('#autoEnabled',c).onchange=async e=>{const input=e.currentTarget,enabled=input.checked;input.disabled=true;try{await api('/api/automation/settings',{method:'PUT',body:{enabled}});await loadBasics();await pageAutomation(c);toast(enabled?'Automação ativada':'Automação pausada','ok');}catch(err){input.checked=!enabled;toast(err.message,'err');}finally{input.disabled=false;}};
 $('#autoRun',c).onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{const r=await api('/api/meta/sync',{body:{days:7}});await loadBasics();await pageAutomation(c);toast(r.results?.some(x=>x.error)?'Sincronização com pendências; confira os estados.':r.skipped?'Nenhuma conta disponível ou tentativa recente.':'Sincronização concluída.',r.results?.some(x=>x.error)?'err':'ok');}catch(err){toast(err.message,'err');}finally{b.disabled=false;}};
}

async function pageTaxes(c) {
  const [p, e, integ] = await readBatch(['/api/products','/api/expenses','/api/integrations']);
  const s = state.settings;
  let fees = {};
  try { fees = JSON.parse(s.gateway_fees || '{}'); } catch { /* ignora */ }
  const reais = (cents) => (cents / 100).toFixed(2);
  c.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h3>Impostos</h3>
        <div class="field"><label>Imposto sobre o faturamento (%)</label><input class="input" type="number" step="0.01" min="0" id="taxPct" value="${esc(s.tax_pct)}"><small>Ex.: Simples Nacional 6%. Calculado sobre o faturamento bruto das vendas aprovadas.</small></div>
        <div class="field"><label>Imposto sobre gastos com anúncios (%)</label><input class="input" type="number" step="0.01" min="0" id="adTax" value="${esc(s.ad_tax_pct)}"><small>Somado ao gasto do Meta (ex.: 13,83% de impostos cobrados nos anúncios no Brasil). Deixe 0 se já estiver incluso.</small></div>
        <button class="btn primary" id="saveTax">Salvar impostos</button>
      </div>
      <div class="card">
        <h3>Taxas de gateway <span class="sub">usadas quando o webhook não informa a taxa</span></h3>
        <table style="font-size:13px"><thead><tr><th class="l nosort" style="position:static">Plataforma</th><th class="nosort" style="position:static">% por venda</th><th class="nosort" style="position:static">Fixo (R$)</th></tr></thead><tbody>
        ${Object.entries(integ.platforms).map(([k, v]) => `<tr><td class="l">${esc(v)}</td>
          <td><input class="input" style="width:90px;padding:6px 8px" type="number" step="0.01" min="0" data-feepct="${k}" value="${fees[k]?.pct ?? ''}" placeholder="0"></td>
          <td><input class="input" style="width:90px;padding:6px 8px" type="number" step="0.01" min="0" data-feefix="${k}" value="${fees[k]?.fixed ?? ''}" placeholder="0"></td></tr>`).join('')}
        </tbody></table>
        <button class="btn primary" id="saveFees" style="margin-top:12px">Salvar taxas</button>
      </div>
    </div>
    <div class="grid two section">
      <div class="card">
        <h3>Custo dos produtos <span class="sub">por venda aprovada</span></h3>
        ${p.products.length ? `${p.products.map((x, i) => `<div class="list-item"><div class="grow"><b>${esc(x.name)}</b><small>${num(x.sales)} vendas aprovadas</small></div>
          <span class="dim">R$</span><input class="input" style="width:110px" type="number" step="0.01" min="0" data-cost="${i}" value="${reais(x.cost)}"></div>`).join('')}
          <button class="btn primary" id="saveCosts" style="margin-top:12px">Salvar custos</button>` : '<p class="muted">Os produtos aparecem aqui assim que a primeira venda chegar. Use para frete, produção, comissão de coprodutor etc.</p>'}
      </div>
      <div class="card">
        <h3>Despesas adicionais</h3>
        <p class="muted" style="margin-top:0">Ferramentas, equipe, criativos... entram no cálculo do lucro do dia informado.</p>
        <div class="row" style="flex-wrap:nowrap;margin-bottom:10px">
          <input class="input" type="date" id="exDate" value="${ymd(todayLocal())}" style="width:150px">
          <input class="input" id="exDesc" placeholder="Descrição">
          <input class="input" type="number" step="0.01" min="0" id="exAmt" placeholder="R$" style="width:110px">
          <button class="btn primary" id="addEx">${icon('plus')}</button>
        </div>
        ${e.expenses.map((x) => `<div class="list-item"><div class="grow"><b>${esc(x.description)}</b><small>${brDate(x.date)}</small></div><b>${money(x.amount)}</b><button class="btn sm ghost" data-delex="${x.id}">${icon('trash')}</button></div>`).join('') || '<p class="dim">Nenhuma despesa lançada.</p>'}
      </div>
    </div>`;

  const saveSettings = async (body, msg) => { await api('/api/settings', { method: 'PUT', body }); await loadBasics(); toast(msg, 'ok'); };
  $('#saveTax', c).onclick = () => saveSettings({ tax_pct: $('#taxPct', c).value || '0', ad_tax_pct: $('#adTax', c).value || '0' }, 'Impostos salvos!');
  $('#saveFees', c).onclick = () => {
    const out = {};
    $$('[data-feepct]', c).forEach((i) => {
      const k = i.dataset.feepct, fix = $(`[data-feefix="${k}"]`, c).value;
      if (i.value || fix) out[k] = { pct: Number(i.value) || 0, fixed: Number(fix) || 0 };
    });
    saveSettings({ gateway_fees: out }, 'Taxas salvas!');
  };
  $('#saveCosts', c)?.addEventListener('click', async () => {
    await api('/api/products', { method: 'PUT', body: { products: $$('[data-cost]', c).map((i) => ({ name: p.products[i.dataset.cost].name, cost: Math.round(Number(i.value || 0) * 100) })) } });
    toast('Custos salvos!', 'ok');
  });
  $('#addEx', c).onclick = async () => {
    try {
      await api('/api/expenses', { body: { date: $('#exDate', c).value, description: $('#exDesc', c).value.trim(), amount: Math.round(Number($('#exAmt', c).value) * 100) } });
      pageTaxes(c);
    } catch (err) { toast(err.message, 'err'); }
  };
  $$('[data-delex]', c).forEach((b) => b.onclick = async () => { await api(`/api/expenses/${b.dataset.delex}`, { method: 'DELETE' }); pageTaxes(c); });
}

/* ---------- Configuracoes ---------- */
async function pageSettings(c) {
  const s = state.settings;
  c.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h3>Servidor</h3>
        <div class="field"><label>URL pública</label><input class="input" id="pubUrl" value="${esc(s.public_url)}" placeholder="https://track.seudominio.com"><small>Endereço pelo qual as plataformas e sua página acessam este servidor. Usado nas URLs de webhook e no script de UTMs. Atual: ${esc(s.base_url)}</small></div>
        <div class="field"><label>Fuso horário</label><select class="input" id="tz">
          ${[[-2, 'Fernando de Noronha (UTC-2)'], [-3, 'Brasília (UTC-3)'], [-4, 'Manaus / Cuiabá (UTC-4)'], [-5, 'Acre (UTC-5)'], [0, 'UTC'], [1, 'Lisboa inverno (UTC+0/+1)']].map(([v, l]) => `<option value="${v}" ${Number(s.tz_offset) === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <button class="btn primary" id="saveSrv">Salvar</button>
      </div>
      <div class="card">
        <h3>Perfil</h3>
        <div class="field"><label>Nome</label><input class="input" id="pName" value="${esc(state.user.name)}"></div>
        <button class="btn" id="saveName">Salvar nome</button>
        <h3 style="margin-top:22px">Alterar senha</h3>
        <div class="field"><input class="input" type="password" id="pwCur" placeholder="Senha atual"></div>
        <div class="field"><input class="input" type="password" id="pwNew" placeholder="Nova senha (mín. 12 caracteres)"></div>
        <button class="btn" id="savePw">Alterar senha</button>
      </div>
    </div>
    <div class="card section">
      <h3>Dados de demonstração</h3>
      <p class="muted" style="margin-top:0">Cria 2 contas de anúncio fictícias com campanhas, conjuntos, anúncios, métricas e vendas dos últimos 30 dias para você explorar o painel. Não afeta seus dados reais.</p>
      <div class="row"><button class="btn primary" id="demoLoad">Carregar demonstração</button><button class="btn danger" id="demoClear">Remover demonstração</button></div>
    </div>`;
  $('#saveSrv', c).onclick = async () => {
    await api('/api/settings', { method: 'PUT', body: { public_url: $('#pubUrl', c).value.trim(), tz_offset: $('#tz', c).value } });
    await loadBasics(); toast('Configurações salvas!', 'ok'); pageSettings(c);
  };
  $('#saveName', c).onclick = async () => {
    await api('/api/user', { method: 'PUT', body: { name: $('#pName', c).value } });
    state.user.name = $('#pName', c).value; renderShell(); route(); toast('Nome atualizado!', 'ok');
  };
  $('#savePw', c).onclick = async () => {
    try { await api('/api/user/password', { body: { current: $('#pwCur', c).value, password: $('#pwNew', c).value } }); toast('Senha alterada!', 'ok'); $('#pwCur', c).value = $('#pwNew', c).value = ''; } catch (e) { toast(e.message, 'err'); }
  };
  $('#demoLoad', c).onclick = loadDemoData;
  $('#demoClear', c).onclick = async () => { await api('/api/demo/clear', { method: 'POST' }); await loadBasics(); toast('Dados de demonstração removidos.', 'ok'); };
}

/* ---------- WhatsApp X1 ---------- */
const X1_STAGES={clicked:'Clique registrado',confirmed:'Conversa confirmada',negotiating:'Em negociação',lost:'Perdido',payment_pending:'Pagamento pendente',sold:'Venda aprovada',refunded:'Reembolsada',chargeback:'Chargeback',refused:'Recusada'};
const x1state={q:'',stage:'',page:1,from:null,to:null,connection:''};
const x1Field=(label,name,value='',placeholder='',type='text')=>'<div class="field"><label>'+esc(label)+'</label><input class="input" name="'+name+'" type="'+type+'" value="'+esc(value)+'" placeholder="'+esc(placeholder)+'"></div>';
const x1Value=(root,name)=>$('[name="'+name+'"]',root)?.value||'';
function x1Edit(c,l){
 const labels=['confirmed','negotiating','lost'];
 modal('Atendimento '+l.code,x1Field('Nome ou apelido do cliente (opcional)','alias',l.alias||'')+
 '<div class="field"><label>Etapa</label><select name="stage" class="input">'+labels.map(k=>'<option value="'+k+'" '+(l.stage===k?'selected':'')+'>'+X1_STAGES[k]+'</option>').join('')+'</select></div><p class="muted">A mensagem recebida já confirma o atendimento. Atualize apenas a etapa da negociação.</p>',
 {onOk:async bg=>{await api('/api/x1/leads/'+l.code,{method:'PUT',body:{stage:x1Value(bg,'stage'),alias:x1Value(bg,'alias')}});toast('Atendimento atualizado','ok');await pageX1(c);}});
}
function x1Sale(c,l){
 modal('Vincular venda — '+l.code,'<div class="alert">Se o pagamento já existe na aba Vendas, vincule o pedido existente. Registre manualmente somente pagamentos diretos que não foram importados.</div>'+
 '<div class="field"><label>Tipo de registro</label><select class="input" name="mode"><option value="existing">Vincular pedido existente</option><option value="manual">Registrar venda direta paga</option></select></div>'+
 '<div data-x1existing>'+x1Field('Plataforma (identificador)','platform','upgamer','upgamer, kiwify...')+x1Field('ID externo do pedido','external_id','','Identificador exibido no detalhe da venda')+'</div>'+
 '<div data-x1manual hidden>'+x1Field('Produto','product_name')+x1Field('Valor recebido (R$)','amount','','75,00')+x1Field('Taxa efetiva do pagamento (R$)','fee','0,00')+
 '<div class="field"><label>Pagamento</label><select class="input" name="payment_method"><option value="pix">PIX</option><option value="credit_card">Cartão</option><option value="boleto">Boleto</option><option value="other">Outro</option></select></div><label class="row"><input type="checkbox" name="confirmed"> Confirmo que recebi este pagamento e ele não foi importado por outra integração.</label></div>',
 {wide:true,okText:'Salvar venda',onOk:async bg=>{
  const mode=x1Value(bg,'mode'),cents=v=>{const s=v.trim().replace(',','.');return /^\d+(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;};
  const body=mode==='existing'?{mode,platform:x1Value(bg,'platform'),external_id:x1Value(bg,'external_id')}:{mode,product_name:x1Value(bg,'product_name'),amount_cents:cents(x1Value(bg,'amount')),gateway_fee_cents:cents(x1Value(bg,'fee')),payment_method:x1Value(bg,'payment_method'),confirmed:$('[name="confirmed"]',bg).checked};
  await api('/api/x1/leads/'+l.code+'/sale',{body});toast('Venda vinculada ao atendimento','ok');await pageX1(c);
 }});
 const bg=$$('.modal-bg').at(-1),select=$('[name="mode"]',bg);select.onchange=()=>{$('[data-x1existing]',bg).hidden=select.value!=='existing';$('[data-x1manual]',bg).hidden=select.value!=='manual';};
}

/* Recebimento nativo de mensagens do WhatsApp Business */
let waSdkPromise=null,waSdkApp=null;
function waSdk(app){
 if(waSdkPromise&&waSdkApp===app.app_id)return waSdkPromise;
 waSdkApp=app.app_id;
 waSdkPromise=new Promise((resolve,reject)=>{
  const init=()=>{try{window.FB.init({appId:app.app_id,autoLogAppEvents:false,xfbml:false,version:app.graph_version});resolve(window.FB);}catch{reject(new Error('Não foi possível iniciar o SDK Meta.'));}};
  if(window.FB){init();return;}
  window.fbAsyncInit=init;
  const script=document.createElement('script');script.src='https://connect.facebook.net/pt_BR/sdk.js';script.async=true;script.defer=true;script.crossOrigin='anonymous';
  script.onerror=()=>reject(new Error('O SDK Meta não carregou. Confira o bloqueador de anúncios.'));
  document.head.appendChild(script);
  setTimeout(()=>reject(new Error('O SDK Meta demorou a responder. Recarregue a página.')),15000);
 }).catch(e=>{waSdkPromise=null;throw e;});
 return waSdkPromise;
}
function waCentralConfig(c,app){
 const field=(label,name,val,placeholder)=>x1Field(label,name,val,placeholder);
 modal(app?'Configurar aplicativo Meta':'Conectar Meta uma única vez',
 '<div class="alert">Cadastre o aplicativo Meta que será usado para todos os seus números. Use um aplicativo dedicado ou confira se não há outro webhook em produção antes de alterá-lo.</div>'+
 field('Nome do aplicativo','label',app?.label||'Meta WhatsApp','Loster Ads')+
 (app?'<p class="muted">App ID: '+esc(app.app_id)+'</p>':field('App ID','app_id','','ID numérico em Configurações → Básico'))+
 '<div class="field"><label>App Secret '+(app?'(opcional para trocar)':'')+'</label><input class="input" type="password" name="app_secret" autocomplete="new-password" placeholder="Chave de 32 caracteres do aplicativo"></div>'+
 field('Configuration ID — Embedded Signup v4','config_id',app?.config_id||'','Login do Facebook para Empresas → Configurações')+
 '<p class="muted">O Configuration ID pode ser preenchido depois. A chave fica criptografada no servidor. Nunca coloque senha do Facebook ou do WhatsApp neste campo.</p>'+
 '<a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir Meta for Developers ↗</a>',
 {wide:true,okText:'Salvar aplicativo',onOk:async bg=>{
  const body={};for(const k of ['label','app_id','app_secret','config_id'])body[k]=x1Value(bg,k);
  const d=await api('/api/wa/app',{method:app?'PUT':'POST',body});await waRefresh(c);waCentralSetup(d.app);toast('Aplicativo salvo','ok');
 }});
}
function waCentralSetup(app){
 modal('Webhook central — configurar uma única vez',
 '<div class="alert">Copie a URL e o token para a área Configurar webhooks do seu aplicativo Meta. O mesmo webhook receberá eventos de todos os números autorizados vinculados.</div>'+
 '<div class="field"><label>URL de callback</label>'+copyBox(location.origin+app.callback_path)+'</div>'+
 '<div class="field"><label>Token de verificação</label><div class="copy-row"><input class="input" type="password" readonly value="'+esc(app.verify_token)+'"><button class="btn" data-copy="'+esc(app.verify_token)+'">Copiar</button></div></div>'+
 '<ol class="steps"><li>Clique em Verificar e salvar na Meta.</li><li>Assine o objeto WhatsApp Business Account e os campos messages e account_update. Para coexistência, a Meta também exige history, smb_app_state_sync e smb_message_echoes.</li><li>Publique o aplicativo quando estiver pronto e autorizado. Volte ao Trackfy e clique em Atualizar.</li></ol>'+
 '<p class="muted">O Trackfy usa messages para registrar novas mensagens recebidas. Não importa o histórico nem envia mensagens. A Meta pode exigir configuração adicional de coexistência.</p><a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir aplicativo na Meta ↗</a>',
 {wide:true,hideOk:true});
}
function waResult(c,d){
 const results=d.result||[],count=results.reduce((n,r)=>n+r.added+r.existing,0);
 const pending=results.some(r=>!r.subscribed);
 const lines=results.flatMap(r=>r.phones||[]).map(p=>'<div class="row"><b>+'+esc(p.phone)+'</b><small class="muted">'+esc(p.platform_type||'Status a verificar')+' · '+esc(p.verification||'')+'</small></div>').join('');
 modal('Resultado da autorização',
 '<h3>'+count+' número(s) importado(s)</h3>'+lines+
 (pending?'<div class="alert">A Meta não confirmou a inscrição de uma ou mais contas. Confira as permissões e tente autorizar novamente. Nenhum número é marcado como recebendo até chegar uma mensagem real.</div>':'<p>As contas importadas foram inscritas no webhook. Envie uma mensagem de outro telefone para validar a captura.</p>')+
 '<p class="muted">Números novos que ainda não estejam registrados para a Cloud API precisam concluir o registro na Meta. Números em coexistência não devem ser registrados novamente. Nenhum número foi migrado ou desconectado pelo Trackfy.</p>',{wide:true,hideOk:true});
 waRefresh(c).catch(e=>toast(e.message,'err'));
}
function waImportManual(c,app){
 if(!app.verified_at){waCentralSetup(app);return;}
 modal('Importar números já autorizados',
 '<p>Use uma conta WhatsApp empresarial (WABA) e um token empresarial autorizado no mesmo aplicativo Meta. Todos os números acessíveis dessa WABA serão importados.</p>'+
 x1Field('ID da conta WhatsApp (WABA ID)','waba_id','','Identificador numérico no Gerenciador do WhatsApp')+
 '<div class="field"><label>Token de acesso empresarial</label><input class="input" name="access_token" type="password" autocomplete="new-password"></div>'+
 '<label class="row wa-privacy"><input type="checkbox" name="save_preview"> Guardar prévias de mensagens por até 30 dias</label>'+
 '<p class="muted">O token é usado no servidor para listar e inscrever os números, sem armazenamento permanente. Permissões: whatsapp_business_management e whatsapp_business_messaging.</p>',
 {wide:true,okText:'Importar todos os números autorizados',onOk:async bg=>{
 const d=await api('/api/wa/app/import',{body:{waba_id:x1Value(bg,'waba_id'),access_token:x1Value(bg,'access_token'),import_all:true,save_preview:$('[name="save_preview"]',bg).checked}});waResult(c,d);
 }});
}
function waEmbedded(c,app){
 if(!app||!app.verified_at||!app.config_id||app.config_conflict){
  const isAdmin=state.user?.role==='admin';
  modal('Conexão WhatsApp indisponível','<p>'+esc(app?.config_conflict?'O Configuration ID do Facebook Ads foi reutilizado no WhatsApp. Cadastre uma configuração Embedded Signup exclusiva.':'O serviço oficial do WhatsApp precisa ser ativado uma única vez pela administração do Trackfy.')+'</p><p>Quando estiver pronto, você poderá autorizar seu número sem informar chaves ou IDs.</p>'+(isAdmin?'<a class="btn primary" href="#/admin" id="waGoAdmin">Abrir configuração da plataforma</a>':''),{hideOk:true});
  const link=$('#waGoAdmin');if(link)link.onclick=()=>link.closest('.modal-bg')?.remove();
  return;
 }
 const bg=modal('Conectar WhatsApp com Facebook',
 '<p>Autorize os números pelo fluxo oficial da Meta. Se o número já usa o WhatsApp Business, escolha a opção de conectar a conta existente, quando disponibilizada.</p>'+
 '<div class="alert">A Meta pode desconectar dispositivos vinculados e alterar alguns recursos do aplicativo durante a coexistência. Leia as condições antes de confirmar. O Trackfy não solicita a sua senha, não importa conversas antigas e não envia mensagens.</div>'+
 '<label class="row wa-privacy"><input type="checkbox" name="save_preview"> Guardar prévias de mensagens de entrada por até 30 dias</label>'+
 '<label class="row wa-privacy"><input type="checkbox" name="import_all"> Importar todos os números autorizados da conta selecionada</label>'+
 '<div id="wa-sdk-state" class="muted">Carregando autorização da Meta...</div>'+
 '<button type="button" id="wa-sdk-start" class="btn primary" style="width:100%;margin-top:12px;background:#1877f2;border-color:#1877f2" disabled>Continuar com Facebook</button>'+
 '<p class="muted">Caso a Meta não ofereça a opção de coexistência, não migre o número sem avaliar o impacto no atendimento.</p>',
 {wide:true,hideOk:true});
 const button=$('#wa-sdk-start',bg),status=$('#wa-sdk-state',bg);
 waSdk(app).then(FB=>{
  if(!bg.isConnected)return;status.textContent='Autorização pronta.';button.disabled=false;
  button.onclick=()=>{
   button.disabled=true;status.textContent='Conclua a autorização na janela da Meta.';
   let eventData=null,ticket=null,complete=false,timeout;
   const options={save_preview:$('[name="save_preview"]',bg).checked,import_all:$('[name="import_all"]',bg).checked};
   const stop=()=>{window.removeEventListener('message',onEvent);clearTimeout(timeout);};
   const fail=e=>{if(complete)return;complete=true;stop();if(bg.isConnected){status.textContent=e;button.disabled=false;}};
   const finish=async()=>{
    if(complete||!ticket||!eventData)return;
    const d=eventData.data||{};
    if(!d.waba_id&&!(Array.isArray(d.waba_ids)&&d.waba_ids.length)){fail('A Meta não retornou uma conta WhatsApp. Tente novamente.');return;}
    if(!options.import_all&&!d.phone_number_id){fail('O fluxo não retornou um número específico. Autorize novamente com a importação de todos os números.');return;}
    complete=true;stop();if(bg.isConnected)status.textContent='Importando números autorizados...';
    try{const r=await api('/api/wa/app/import',{body:{ticket,waba_id:d.waba_id,waba_ids:d.waba_ids,phone_number_id:d.phone_number_id,...options}});bg.remove();waResult(c,r);}
    catch(e){if(bg.isConnected){status.textContent=e.message;button.disabled=false;}}
   };
   function onEvent(e){
    let host;try{const u=new URL(e.origin);if(u.protocol!=='https:')return;host=u.hostname;}catch{return;}
    if(host!=='facebook.com'&&!host.endsWith('.facebook.com'))return;
    let d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data;}catch{return;}
    if(d?.type!=='WA_EMBEDDED_SIGNUP')return;
    if(['FINISH','FINISH_ONLY_WABA','FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING','FINISH_GRANT_ONLY_API_ACCESS'].includes(d.event)){eventData=d;finish();}
    else if(d.event==='CANCEL')fail('Autorização cancelada. Você pode tentar novamente.');
    else if(d.event==='ERROR')fail('A Meta retornou um erro na autorização. Confira seu aplicativo.');
   }
   window.addEventListener('message',onEvent);timeout=setTimeout(()=>fail('A autorização expirou. Tente novamente.'),10*60000);
   try{FB.login(async response=>{
    if(complete)return;
    const code=response?.authResponse?.code;if(!code){fail('A autorização não foi concluída. Clique em Finalizar na janela da Meta.');return;}
    // Exchange immediately: the Meta code expires in about 30 seconds.
    try{const r=await api('/api/wa/app/exchange',{body:{code}});ticket=r.ticket;finish();}
    catch(e){fail(e.message);}
   },{config_id:app.config_id,response_type:'code',override_default_response_type:true,extras:{setup:{},featureType:'whatsapp_business_app_onboarding'}});}catch(e){fail('Não foi possível abrir a autorização Meta. Confira as configurações de OAuth.');}
  };
 }).catch(e=>{if(bg.isConnected)status.textContent=e.message;});
}
function waSetup(conn){
 const callback=location.origin+conn.callback_path;
 modal('Ativar recebimento na Meta',
 '<div class="alert">Este é o endereço do webhook do seu aplicativo, não um link para anúncios ou clientes.</div>'+
 '<ol class="steps"><li>Abra o aplicativo Meta que tem o WhatsApp Business conectado.</li><li>Em WhatsApp → Configuração ou Webhooks, cole a URL de callback e o token de verificação abaixo.</li><li>Clique em Verificar e salvar e assine o campo <b>messages</b> (objeto WhatsApp Business Account). Confirme que o aplicativo está inscrito na conta WABA do número.</li><li>Envie uma mensagem real de outro telefone para o número conectado.</li></ol>'+
 '<div class="field"><label>URL de callback</label>'+copyBox(callback)+'</div>'+
 '<div class="field"><label>Token de verificação (não compartilhar publicamente)</label><div class="copy-row"><input class="input" type="password" readonly value="'+esc(conn.verify_token)+'"><button class="btn" data-copy="'+esc(conn.verify_token)+'">Copiar</button></div></div>'+
 '<p class="muted">A URL é exclusiva desta conexão. Use um app Meta dedicado ou configure o roteamento de webhooks corretamente se já usa outro serviço no mesmo app. Não sobrescreva webhooks em produção sem revisar.</p>'+
 '<a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir painel de aplicativos da Meta ↗</a>',
 {wide:true,hideOk:true});
}
function waSettings(c,conn){
 modal('Configurar '+conn.label,
 '<label class="row wa-privacy"><input type="checkbox" name="save_preview" '+(conn.save_preview?'checked':'')+'> Guardar prévias por até 30 dias</label>'+
 (conn.app_ref?'':'<div class="field"><label>Novo App Secret (opcional, somente para atualização)</label><input class="input" type="password" name="app_secret" autocomplete="new-password"></div>')+
 '<p class="muted">Desativar prévias impede novos textos de serem armazenados. As prévias antigas seguem a retenção. Trocar o App Secret exige verificar novamente o webhook.</p>',
 {onOk:async bg=>{await api('/api/wa/connections/'+conn.id,{method:'PUT',body:{save_preview:$('[name="save_preview"]',bg).checked,app_secret:x1Value(bg,'app_secret')}});await pageX1(c);toast('Configurações salvas','ok');}});
}
async function waMessages(l){
 const d=await api('/api/wa/leads/'+l.code+'/messages');
 modal('Mensagens recebidas — '+(l.alias||l.wa_contact_id||l.code),
 '<p class="muted">Últimas 50 mensagens de entrada registradas. Anexos não são baixados; textos podem ter sido desativados ou expirado.</p>'+
 (d.messages.length?'<div class="wa-thread">'+d.messages.map(m=>'<div class="wa-bubble"><small class="muted">'+esc(localTime(m.event_at))+' · '+esc(m.kind)+'</small><div>'+esc(m.preview||'Prévia não disponível')+'</div></div>').join('')+'</div>':'<p class="muted">Nenhuma mensagem encontrada.</p>'),
 {wide:true,hideOk:true});
}
async function pageX1(c){
 const x=x1state,today=ymd(todayLocal());x.from||=today;x.to||=today;
 const [data,conns,central,payments]=await readBatch(['/api/wa/report?'+new URLSearchParams({from:x.from,to:x.to,q:x.q,stage:x.stage,page:x.page,connection:x.connection||''}),'/api/wa/connections','/api/wa/app','/api/integrations']);
 if(currentPage()!=='x1')return;
 const app=central.app,isAdmin=state.user?.role==='admin',k=data.summary,connections=conns.connections,active=connections.filter(v=>v.enabled&&v.last_event_at).length,waReady=!!(app?.verified_at&&app?.config_id&&!app?.config_conflict);
 const stageOpts=Object.entries(X1_STAGES).filter(([s])=>s!=='clicked');
 const source=l=>l.wa_source_type==='ad'?'Meta Ads':l.wa_source_type==='post'?'Post Meta':'Sem origem de anúncio';
 const connectionStatus=v=>!v.enabled?'Pausada':v.last_event_at?'Recebendo mensagens':(v.app_ref?app?.verified_at:v.verified_at)?'Aguardando mensagem':'Aguardando verificação na Meta';
 c.innerHTML='<div class="x1-head"><div><h2 style="display:flex;align-items:center;gap:10px">'+icon('whatsapp','aria-hidden="true" style="width:22px;height:22px;flex-shrink:0"')+' WhatsApp X1</h2><p class="muted">Recebimento direto das mensagens e atribuição das vendas aos anúncios, sem links de rastreamento.</p></div><button class="btn primary" id="wanew">'+icon('plus')+' Conectar WhatsApp</button></div>'+
 (!waReady?'<div class="alert" style="margin-bottom:16px"><b>Ativação do WhatsApp pendente.</b> '+(isAdmin?'Conclua a configuração única da plataforma em <a href="#/admin">Administração</a>.':'Aguarde a ativação pelo administrador.')+' Não será necessário preencher chaves ou IDs para conectar cada número.</div>':'')+
 '<div class="card x1-section wa-connections"><div class="row"><h3>Conexões WhatsApp Business</h3><div class="grow"></div><span class="badge '+(active?'approved':'pending')+'">'+num(active)+' recebendo</span></div>'+
 (connections.length?'<div class="wa-connection-grid">'+connections.map((v,i)=>'<div class="wa-connection"><div class="row"><b>'+esc(v.label)+'</b><div class="grow"></div><span class="badge '+(v.enabled&&v.last_event_at?'approved':'pending')+'">'+esc(connectionStatus(v))+'</span></div><p class="muted">+'+esc(v.phone)+' · ID '+esc(v.phone_number_id)+'</p><small class="dim">'+(v.last_event_at?'Último evento: '+esc(localTime(v.last_event_at)):'Nenhuma mensagem recebida ainda')+'</small><div class="row" style="margin-top:12px">'+(!v.app_ref?'<button class="btn sm" data-wasetup="'+i+'">Configurar webhook antigo</button>':'')+'<button class="btn sm" data-waedit="'+i+'">Configurações</button><button class="btn sm" data-watoggle="'+i+'">'+(v.enabled?'Pausar':'Ativar')+'</button></div></div>').join('')+'</div>':'<div class="empty"><h4>Conecte seu número de WhatsApp Business</h4><p>'+(waReady?'Autorize seu número na janela oficial da Meta.':'A conexão por número ficará disponível quando a plataforma for ativada.')+'</p><button class="btn primary" id="wastart">Conectar meu WhatsApp</button></div>')+'</div>'+
 '<div class="card x1-section"><div class="row"><h3>Rastreamento automático de pagamentos</h3><div class="grow"></div><span class="badge approved">Ativo no servidor</span></div><p class="muted">Os pagamentos importados podem ser vinculados ao atendimento pelo código de referência ou, para webhooks exclusivos X1, pelo telefone e uma conversa inequívoca nos 7 dias anteriores ao pedido.</p><div class="row"><span>'+num(payments.integrations.length)+' integração(ões) de venda cadastrada(s)</span><span>· '+num(payments.integrations.filter(i=>i.x1_phone_match).length)+' exclusiva(s) X1</span><span>· '+num(k.auto_sold||0)+' venda(s) vinculada(s) automaticamente no período</span></div><p class="muted" style="margin-top:10px">'+(payments.integrations.length?'Configure o webhook no seu checkout/gateway. Se o vínculo for ambíguo, use o registro manual.':'Conecte seu checkout/gateway em Integrações para começar a receber pagamentos. Também é possível usar a API de pedidos.')+'</p><a class="btn primary" href="#/integracoes">Configurar pagamentos</a></div>'+
 '<div class="row x1-filter" style="margin-top:18px"><label>De <input type="date" class="input" id="x1from" value="'+esc(x.from)+'"></label><label>Até <input type="date" class="input" id="x1to" value="'+esc(x.to)+'"></label><label>Número <select class="input" id="wafilter"><option value="">Todos os números</option>'+connections.map(v=>'<option value="'+esc(v.id)+'" '+(x.connection===v.id?'selected':'')+'>'+esc(v.label)+' · +'+esc(v.phone)+'</option>').join('')+'</select></label><button class="btn" id="x1apply">'+icon('refresh')+' Atualizar</button></div>'+
 '<div class="grid kpis">'+kpi('Mensagens recebidas',num(k.messages),{ico:'chat',hint:'Eventos reais recebidos do WhatsApp'})+kpi('Novos atendimentos',num(k.leads),{ico:'check',hint:num(k.ad_leads)+' com origem Meta Ads'})+kpi('Vendas aprovadas',num(k.sold),{ico:'cart',hint:'Conversão: '+pct(k.leads?k.sold/k.leads:null)})+kpi('Faturamento bruto',money(k.revenue),{ico:'money',klass:'hl big',hint:num(k.pending)+' pagamento(s) pendente(s)'})+'</div>'+
 '<div class="card x1-section"><h3>Desempenho por anúncio</h3><p class="muted">A origem é identificada pelo ID de anúncio enviado no primeiro contato. O custo usa o gasto total sincronizado do anúncio no período (não dividido por número).</p>'+
 (data.ads.length?'<div class="table-wrap"><table><thead><tr><th class="l">Anúncio / campanha</th><th>Atendimentos</th><th>Gasto</th><th>Custo/atendimento</th><th>Vendas</th><th>Faturamento</th></tr></thead><tbody>'+data.ads.map(a=>'<tr><td class="l"><b>'+esc(a.ad_name||a.ad_id||'ID não informado')+'</b><br><small class="dim">'+esc(a.campaign_name||'Campanha não sincronizada')+'</small></td><td>'+num(a.leads)+'</td><td>'+money(a.spend)+'</td><td>'+money(a.spend==null||!a.leads?null:a.spend/a.leads)+'</td><td>'+num(a.sold)+'</td><td>'+money(a.revenue)+'</td></tr>').join('')+'</tbody></table></div>':'<div class="empty"><h4>Nenhum atendimento de anúncio no período</h4><p>Os dados aparecem conforme o Meta enviar a origem do anúncio.</p></div>')+'</div>'+
 '<div class="card x1-section"><h3>Atendimentos recebidos</h3><p class="muted">Acompanhe os contatos reais. Os pagamentos importados são vinculados automaticamente quando houver referência ou correspondência inequívoca; você também pode vincular manualmente.</p>'+
 '<div class="row"><input class="input" id="x1q" style="max-width:340px" placeholder="Nome, telefone, código ou ID do anúncio" value="'+esc(x.q)+'"><select class="input" id="x1stage" style="width:auto"><option value="">Todas as etapas</option>'+stageOpts.map(([s,n])=>'<option value="'+s+'" '+(x.stage===s?'selected':'')+'>'+n+'</option>').join('')+'</select><button class="btn" id="x1search">Buscar</button></div>'+
 (data.leads.length?'<div class="table-wrap" style="margin-top:16px"><table><thead><tr><th class="l">Cliente / última mensagem</th><th class="l">Origem / anúncio</th><th>Mensagens</th><th class="l">Etapa</th><th>Valor</th><th class="l">Ações</th></tr></thead><tbody>'+data.leads.map((l,i)=>'<tr><td class="l"><b>'+esc(l.alias||l.wa_contact_id||l.code)+'</b><br><small class="dim">'+esc(l.wa_contact_id||'')+' · '+esc(l.connection_label)+'</small><br><small>'+esc(l.preview||'Prévia não disponível')+'</small><br><small class="dim">'+esc(localTime(l.wa_last_message_at))+'</small></td><td class="l">'+esc(source(l))+'<br><small>'+esc(l.ad_name||l.wa_source_id||'—')+'</small><br><small class="dim">'+esc(l.campaign_name||'')+'</small></td><td>'+num(l.wa_message_count)+'</td><td class="l"><span class="badge '+(l.status==='sold'?'approved':l.status==='payment_pending'?'pending':'')+'">'+esc(l.status==='confirmed'?'Novo atendimento':X1_STAGES[l.status]||l.status)+'</span></td><td>'+money(l.order_amount)+'</td><td class="l"><div class="row"><button class="btn sm" data-wamessages="'+i+'">Mensagens</button>'+(!l.order_id?'<button class="btn sm" data-x1edit="'+i+'">Etapa</button><button class="btn sm" data-x1ref="'+i+'">Referência de pagamento</button><button class="btn sm primary" data-x1sale="'+i+'">Venda</button>':'<small>'+esc(l.platform)+' · '+esc(l.external_id)+'<br>'+esc(l.payment_match==='reference'?'Automático · referência':l.payment_match==='phone'?'Automático · telefone':'Vínculo manual/antigo')+'</small>')+'</div></td></tr>').join('')+'</tbody></table></div><div class="pager"><span>'+num(data.total)+' atendimentos · Página '+data.page+' de '+data.pages+'</span><div class="row"><button id="x1prev" class="btn sm" '+(data.page<=1?'disabled':'')+'>Anterior</button><button id="x1next" class="btn sm" '+(data.page>=data.pages?'disabled':'')+'>Próxima</button></div></div>':'<div class="empty"><h4>Nenhuma mensagem recebida no filtro</h4><p>Conecte e autorize seu WhatsApp Business para iniciar a captura.</p></div>')+
 '</div><p class="muted x1-note">O painel conta mensagens por data de envio, e novos atendimentos e vendas pelo início da conversa. Conversas sem referência do Meta não recebem atribuição inventada. Só as novas mensagens após a autorização são capturadas; não há importação de histórico. Vendas dependem de confirmação pelo checkout/gateway ou registro manual. Cada atendimento comporta um pedido vinculado. A correspondência por telefone é inferida; a referência é preferível. O Trackfy não envia mensagens automaticamente.</p>';
 $('#wanew',c).onclick=()=>waEmbedded(c,app);$('#wastart',c)?.addEventListener('click',()=>waEmbedded(c,app));

 const refresh=()=>{x.from=$('#x1from',c).value;x.to=$('#x1to',c).value;x.connection=$('#wafilter',c).value;x.q=$('#x1q',c).value.trim();x.stage=$('#x1stage',c).value;x.page=1;pageX1(c).catch(e=>toast(e.message,'err'));};
 $('#x1apply',c).onclick=refresh;$('#wafilter',c).onchange=refresh;$('#x1search',c).onclick=refresh;$('#x1q',c).onkeydown=e=>{if(e.key==='Enter')refresh();};$('#x1stage',c).onchange=refresh;
 $('#x1prev',c)?.addEventListener('click',()=>{x.page--;pageX1(c).catch(e=>toast(e.message,'err'));});$('#x1next',c)?.addEventListener('click',()=>{x.page++;pageX1(c).catch(e=>toast(e.message,'err'));});
 $$('[data-wasetup]',c).forEach(b=>b.onclick=()=>waSetup(connections[Number(b.dataset.wasetup)]));
 $$('[data-waedit]',c).forEach(b=>b.onclick=()=>waSettings(c,connections[Number(b.dataset.waedit)]));
 $$('[data-watoggle]',c).forEach(b=>b.onclick=async()=>{const v=connections[Number(b.dataset.watoggle)];b.disabled=true;try{await api('/api/wa/connections/'+v.id,{method:'PUT',body:{enabled:!v.enabled}});await pageX1(c);}catch(e){toast(e.message,'err');b.disabled=false;}});
 $$('[data-wamessages]',c).forEach(b=>b.onclick=()=>waMessages(data.leads[Number(b.dataset.wamessages)]).catch(e=>toast(e.message,'err')));
 $$('[data-x1edit]',c).forEach(b=>b.onclick=()=>x1Edit(c,data.leads[Number(b.dataset.x1edit)]));
 $$('[data-x1ref]',c).forEach(b=>b.onclick=()=>{const l=data.leads[Number(b.dataset.x1ref)];modal('Referência de pagamento','<p>Informe esta referência no campo tracking.x1_lead_code ou external_reference da cobrança/checkout, se a integração repassar esse campo no webhook. Use a mesma referência para todos os eventos deste pedido.</p>'+copyBox(l.code)+'<p class="muted">Não é um link nem uma cobrança PIX. O pagamento deve ser criado no seu gateway. O Trackfy recebe e vincula o status automaticamente.</p>',{hideOk:true});});
 $$('[data-x1sale]',c).forEach(b=>b.onclick=()=>x1Sale(c,data.leads[Number(b.dataset.x1sale)]));
}

async function pageAdmin(c){
 if(state.user?.role!=='admin')return;
 const [d,a,fb]=await readBatch(['/api/admin/clients','/api/wa/app','/api/meta/login/config']);
 if(currentPage()!=='admin')return;
 const app=a.app;
 c.innerHTML='<div class="x1-head"><div><h2>Administração do Trackfy</h2><p class="muted">Uma integração oficial para todos os clientes. Cada usuário tem seu próprio painel.</p></div><button class="btn primary" id="inviteClient">Convidar cliente</button></div>'+
 '<div class="card x1-section"><div class="row"><h3>Meta — integração da plataforma</h3><div class="grow"></div><span class="badge '+(app?.verified_at&&app?.config_id&&!app?.config_conflict?'approved':'pending')+'">'+(app?.verified_at&&app?.config_id&&!app?.config_conflict?'Configuração local pronta':'Configuração pendente')+'</span></div>'+
 '<p class="muted">Configuração única para todos os usuários, inclusive o administrador. Depois de concluir estas etapas, basta conectar o número na aba WhatsApp X1.</p><div style="margin:12px 0"><p>'+(app?'✓':'○')+' 1. Aplicativo Meta cadastrado</p><p>'+(app?.config_id&&!app?.config_conflict?'✓':'○')+' 2. Embedded Signup configurado</p><p>'+(app?.verified_at?'✓':'○')+' 3. Webhook central verificado</p></div>'+
 (app?'<p><b>'+esc(app.label)+'</b> · App ID '+esc(app.app_id)+'</p><p class="muted">'+(app.config_conflict?'Configuration ID incompatível: igual ao do Facebook Ads':app.config_id?'Configuration ID cadastrado':'Configuration ID pendente')+' · '+(app.verified_at?'Webhook verificado':'Webhook não verificado')+'</p>':'<p>Nenhum aplicativo Meta cadastrado.</p>')+
 '<div class="row"><button class="btn primary" id="platformMeta">'+(app?'Editar Meta':'Configurar Meta')+'</button>'+(app?'<button class="btn" id="platformWebhook">Webhook central</button><button class="btn" id="platformImport">Importar meus números</button>':'')+'</div>'+
 '<p class="muted" style="margin-bottom:0;margin-top:12px">Para liberar empresas externas, conclua a verificação da empresa, o cadastro como provedor de tecnologia, App Review e o acesso avançado às permissões na Meta. <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir Meta for Developers</a></p></div>'+
 '<div class="card x1-section"><div class="row"><h3>Facebook Ads — login direto</h3><div class="grow"></div><span class="badge '+(fb.configured?'approved':'pending')+'">'+(fb.configured?'Credenciais cadastradas':'Configuração pendente')+'</span></div><p>Ative o Login do Facebook para Empresas uma única vez. Os clientes conectam seus perfis em Integrações, autorizando as contas na Meta, sem copiar tokens.</p><button class="btn primary" id="platformFacebook">'+(fb.configured?'Editar Login Facebook':'Configurar Login Facebook')+'</button><p class="muted" style="margin-top:12px">Na Meta, crie uma configuração de Login do Facebook para Empresas com token de usuário, permissões ads_read e ads_management, e cadastre o endereço de retorno OAuth abaixo. Para clientes externos, é necessário obter a aprovação da Meta. Use o mesmo aplicativo Meta, se ele já tiver as permissões necessárias.</p><div class="field"><label>URI de redirecionamento OAuth</label>'+copyBox(fb.callback)+'</div><a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir Meta for Developers</a></div>'+
 '<div class="card x1-section"><h3>Usuários da plataforma</h3><p class="muted">Acesso inicial por convite individual, válido por 48 horas e vinculado ao e-mail. Cada cliente mantém seus próprios números, mensagens, campanhas e vendas.</p>'+
 '<div class="table-wrap"><table><thead><tr><th class="l">Nome</th><th class="l">E-mail</th><th class="l">Acesso</th><th>Números</th></tr></thead><tbody>'+d.clients.map(u=>'<tr><td class="l">'+esc(u.name)+'</td><td class="l">'+esc(u.email)+'</td><td class="l">'+(u.role==='admin'?'Administrador':'Cliente')+'</td><td>'+num(u.numbers)+'</td></tr>').join('')+'</tbody></table></div></div>';
 $('#platformFacebook',c).onclick=()=>modal('Configurar Login Facebook',
 '<p>Esta configuração é exclusiva do administrador. No aplicativo Meta, habilite Marketing API e Login do Facebook para Empresas. Crie uma configuração com token de usuário e permissões ads_read e ads_management. Cadastre a URI abaixo no OAuth do aplicativo.</p><div class="field"><label>URI de redirecionamento</label>'+copyBox(fb.callback)+'</div>'+
 x1Field('App ID','app_id',fb.app_id||'','ID do aplicativo Meta')+
 x1Field('Configuration ID do Login Facebook','config_id',fb.config_id||'','Não use o ID do Embedded Signup do WhatsApp')+
 '<div class="field"><label>App Secret '+(fb.configured?'(opcional para manter a chave atual)':'')+'</label><input class="input" type="password" name="app_secret" autocomplete="new-password" placeholder="Chave secreta do aplicativo Meta"></div><p class="muted">O segredo fica criptografado no servidor. Nunca informe sua senha pessoal. Salvar os dados não significa que a Meta já aprovou a integração.</p><a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir Meta for Developers</a>',
 {wide:true,okText:'Salvar configuração',onOk:async bg=>{await api('/api/meta/login/config',{method:'PUT',body:{app_id:x1Value(bg,'app_id'),config_id:x1Value(bg,'config_id'),app_secret:x1Value(bg,'app_secret')}});toast('Configuração salva. Teste o login em Integrações.','ok');await pageAdmin(c);}});
 $('#platformMeta',c).onclick=()=>waCentralConfig(c,app);
 $('#platformWebhook',c)?.addEventListener('click',()=>waCentralSetup(app));
 $('#platformImport',c)?.addEventListener('click',()=>waImportManual(c,app));
 $('#inviteClient',c).onclick=()=>modal('Convidar cliente','<p>Crie um convite para o e-mail do cliente. Envie o código somente à pessoa autorizada.</p>'+x1Field('E-mail do cliente','email','','cliente@empresa.com','email'),{okText:'Gerar convite',onOk:async bg=>{
  const r=await api('/api/admin/invites',{body:{email:x1Value(bg,'email')}});
  modal('Convite criado','<p>Envie o endereço do Trackfy e este código para o cliente. Válido por 48 horas e para um único cadastro.</p>'+copyBox(location.origin)+'<div class="field"><label>Código de convite</label>'+copyBox(r.invite_token)+'</div>',{wide:true,hideOk:true});
 }});
}
function waRefresh(c){return currentPage()==='admin'?pageAdmin(c):pageX1(c);}

async function pageChatGPT(c){
 const d=await api('/api/chatgpt');if(currentPage()!=='chatgpt')return;
 const focus=new URLSearchParams(location.hash.split('?')[1]||'').get('proposal');
 const current=Date.now(),labels={ready:'Aguardando aprovação',sending:'Enviando',done:'Concluída',uncertain:'Não confirmada',cancelled:'Cancelada'};
 const actionNames={status:'Alterar status',budget:'Alterar orçamento diário',campaign:'Criar campanha pausada',pixel:'Criar pixel'};
 const formatMoney=(n,currency)=>{if(!Number.isFinite(n))return 'Não informado';try{return new Intl.NumberFormat('pt-BR',{style:'currency',currency:currency||'BRL'}).format(n/100);}catch{return (n/100).toFixed(2)+' '+(currency||'');}};
 const ready=d.proposals.filter(p=>p.state==='ready'&&p.expires_ms>current);
 const active=d.grants.filter(g=>!g.revoked&&g.refresh_expires>current);
 const count=active.length, valid=active.some(g=>g.access_expires>current), accounts=Array.isArray(d.accounts)?d.accounts:[];
 const prompts=['Analise minhas campanhas dos últimos 7 dias.','Prepare uma campanha de vendas pausada.','Proponha pausar a campanha que eu escolher.','Confira a configuração do pixel e das UTMs.'];
 const endpoint='https://trackfy-nu.vercel.app/api/mcp';
 const detail=p=>{
  const b=p.payload;return '<b>'+esc(b.name)+'</b><p class="muted" style="margin:4px 0">Conta: '+esc(b.account_name)+' · '+esc(b.account_id)+'</p>'+
  (p.kind==='status'?'<p>'+esc(b.status)+' → <b>'+esc(b.new_status)+'</b>'+(b.budget?' · Orçamento atual: '+esc(formatMoney(b.budget,b.currency)):'')+'</p>':p.kind==='budget'?'<p>'+esc(formatMoney(b.budget,b.currency))+' → <b>'+esc(formatMoney(b.new_budget,b.currency))+'</b> / dia</p>':p.kind==='campaign'?'<p>Objetivo: '+esc(b.objective)+' · <b>PAUSADA</b> (sem anúncios ou gasto)</p>':'<p>Cria o pixel na Meta; não instala o rastreamento no site.</p>');
 };
 c.innerHTML='<div class="x1-head"><div><h2 style="display:flex;align-items:center;gap:10px">'+icon('chatgpt','aria-hidden="true" style="width:22px;height:22px;flex-shrink:0"')+' ChatGPT · Trackfy Web</h2><p class="muted">Gerencie suas campanhas diretamente no ChatGPT pelo navegador. Sem aplicativo de computador ou chave de API OpenAI.</p></div><span class="badge '+(count?'approved':'pending')+'">'+(count?'Conectado':'Não conectado')+'</span></div>'+
 '<div class="card x1-section"><div class="row"><h3>Como conectar o plugin pelo navegador</h3><div class="grow"></div><span class="badge '+(count?'approved':'pending')+'">'+(count?'Autorizado':'Aguardando autorização')+'</span></div>'+
 '<p class="muted">Use o ChatGPT Web no Chrome ou outro navegador. Não instale extensões nem o aplicativo de computador. Não é necessário criar uma chave de API da OpenAI.</p>'+
 '<div class="grid two"><div><h4>1. Abra os Plugins do ChatGPT</h4><p>Entre na sua conta ChatGPT e abra a página de Plugins.</p><a href="https://chatgpt.com/plugins" class="btn primary" target="_blank" rel="noopener noreferrer">Abrir Plugins do ChatGPT</a><p class="muted" style="margin-top:8px">Se o Trackfy já estiver disponível e autorizado, pule para o passo 4.</p>'+
 '<h4>2. Adicione o Trackfy</h4><p>Clique no botão <b>+</b> → <b>Adicionar servidor MCP personalizado</b>. Preencha exatamente os dados abaixo:</p>'+
 '<div class="field"><label>Nome</label>'+copyBox('Trackfy')+'</div>'+
 '<div class="field"><label>Descrição (opcional)</label>'+copyBox('Gerencie campanhas Meta Ads e consulte vendas e rastreamento.')+'</div>'+
 '<div class="field"><label>Conexão — URL HTTPS do servidor MCP</label>'+copyBox(endpoint)+'</div>'+
 '<div class="field"><label>Autenticação</label>'+copyBox('OAuth')+'</div>'+
 '<p>Leia o aviso de segurança, marque que deseja continuar e clique em <b>Criar como plugin</b>. Revise as ferramentas detectadas.</p></div>'+
 '<div><h4>3. Autorize sua conta Trackfy</h4><p>Abra o Trackfy no ChatGPT e use a opção de conectar ou instalar, quando exibida. Entre com seu próprio e-mail e senha do Trackfy na página de autorização e clique em <b>Autorizar ChatGPT</b>.</p><p class="muted">O login ocorre no domínio oficial do Trackfy. Nunca cole senhas ou tokens no chat.</p>'+
 '<h4>4. Teste em uma conversa</h4><p>Abra uma nova conversa no ChatGPT, digite <b>@Trackfy</b> e selecione o plugin. Envie o comando de teste:</p>'+copyBox('Liste minhas contas de anúncios e campanhas no Trackfy.')+
 '<a href="https://chatgpt.com/" class="btn primary" target="_blank" rel="noopener noreferrer">Abrir ChatGPT Web</a>'+
 '<h4 style="margin-top:18px">5. Confira a conexão</h4><p>Volte a esta página e clique em Atualizar conexão. O status abaixo usa a autorização registrada no Trackfy; a consulta no chat confirma que as ferramentas estão acessíveis.</p>'+
 '<div class="alert"><b>'+(count?'Conta autorizada via OAuth':'Nenhuma conexão autorizada')+'</b><p style="margin:6px 0 0">'+(count?(valid?'Token de acesso válido.':'A autorização está ativa; o ChatGPT pode precisar renovar o token.'):'Complete o login e a autorização no ChatGPT.')+'</p></div>'+
 '<p class="muted">Última verificação: '+esc(localTime(d.checked_at||new Date().toISOString()))+'</p><button id="mcpCheck" class="btn sm">Atualizar conexão</button></div></div>'+
 '<details style="margin-top:16px"><summary>Não aparece o botão + ou não consigo conectar?</summary><p>O cadastro de servidores MCP personalizados com suporte completo depende do plano e das permissões do espaço de trabalho. No Business, administradores e proprietários podem criar; no Enterprise/Edu, também podem existir desenvolvedores autorizados. Se o administrador já publicou o app no seu workspace, procure-o em Plugins. A integração personalizada não está garantida para contas gratuitas.</p><p>Se abrir uma página que pede o aplicativo de computador, volte a Plugins e use Adicionar servidor MCP personalizado no navegador. O link de um plugin privado de outra pessoa não garante acesso à sua conta.</p><a href="https://help.openai.com/pt-br/articles/12584461-connecting-custom-mcp-servers-in-chatgpt" target="_blank" rel="noopener noreferrer">Guia oficial da OpenAI</a></details>'+
 '<p class="muted" style="margin-top:12px">A conexão do ChatGPT serve para gerenciar campanhas, pixels e consultar configurações de rastreamento. A ativação do WhatsApp Business é independente e continua na área WhatsApp X1. ChatGPT e o símbolo da OpenAI são marcas da OpenAI; o Trackfy é uma integração independente.</p></div>'+
 '<div class="card x1-section"><h3>Comandos rápidos</h3><div class="grid two">'+prompts.map(t=>'<div style="margin-bottom:12px"><p style="margin-bottom:5px">'+esc(t)+'</p><button class="btn sm" data-copy="'+esc(t)+'">Copiar comando</button></div>').join('')+'</div><p class="muted">Cole o comando no ChatGPT com @Trackfy selecionado. Alterações reais precisam de aprovação no Trackfy.</p></div>'+
 '<div class="card x1-section"><h3>Contas Meta disponíveis ('+num(accounts.length)+')</h3>'+
 (accounts.length?accounts.map(a=>'<div class="row" style="padding:10px 0"><div><b>'+esc(a.name)+'</b><p class="muted" style="margin:0">'+esc(a.currency)+' · '+(a.last_sync?'Última sincronização: '+esc(localTime(a.last_sync)):'Ainda não sincronizada')+'</p></div><div class="grow"></div><span class="badge approved">Vinculada</span></div>').join(''):'<p class="muted">Nenhuma conta Meta real habilitada. Conecte uma em Integrações.</p>')+'</div>'+
 '<div class="card x1-section"><div class="row"><h3>Propostas do ChatGPT</h3><div class="grow"></div><span class="badge pending">'+num(ready.length)+' pendente(s)</span><button id="mcpRefresh" class="btn sm">Atualizar</button></div>'+
 (d.proposals.length?d.proposals.map(p=>'<div class="wa-connection" '+(p.id===focus?'id="mcpFocus" style="border:2px solid var(--blue)"':'')+'><div class="row"><b>'+esc(actionNames[p.kind]||p.kind)+'</b><div class="grow"></div><span class="badge '+(p.state==='done'?'approved':p.state==='ready'?'pending':'')+'">'+esc(p.state==='ready'&&p.expires_ms<=current?'Expirada':labels[p.state]||p.state)+'</span></div>'+detail(p)+'<small class="muted">'+esc(localTime(p.created_at))+'</small>'+
 (p.result?'<p class="muted" style="overflow-wrap:anywhere">'+esc(p.result.error||('Meta confirmou · ID '+(p.result.id||p.result.campaign_id||'—')))+'</p>':'')+
 (p.state==='ready'&&p.expires_ms>current?'<div class="row" style="margin-top:12px"><button class="btn sm primary" data-mcp-approve="'+p.id+'">Revisar e aprovar</button><button class="btn sm" data-mcp-cancel="'+p.id+'">Cancelar</button></div>':'')+'</div>').join(''):'<div class="empty"><h4>Nenhuma proposta</h4><p>Peça uma alteração de campanha pelo ChatGPT para revisar aqui.</p></div>')+'</div>'+
 '<div class="card x1-section"><h3>Conexões autorizadas</h3><p class="muted">Revogue o acesso a qualquer momento. Isso cancela as propostas pendentes desta conexão.</p>'+
 (d.grants.length?d.grants.map(g=>'<div class="row" style="padding:10px 0"><div><b>ChatGPT</b><p class="muted" style="margin:0">'+esc(localTime(g.created_at))+' · '+(g.revoked?'Revogada':g.refresh_expires<=current?'Expirada':g.access_expires>current?'Autorizada · token válido':'Autorizada · renovação necessária')+'</p></div><div class="grow"></div>'+(!g.revoked&&g.refresh_expires>current?'<button class="btn sm" data-mcp-revoke="'+g.id+'">Revogar</button>':'')+'</div>').join(''):'<p>Nenhuma conexão autorizada ainda.</p>')+'</div>';
 const refresh=()=>pageChatGPT(c).catch(e=>toast(e.message,'err'));
 $('#mcpRefresh',c).onclick=refresh;$('#mcpCheck',c).onclick=refresh;
 if(focus)$('#mcpFocus',c)?.scrollIntoView({block:'center',behavior:'smooth'});
 $$('[data-mcp-approve]',c).forEach(b=>b.onclick=()=>{
  const p=d.proposals.find(x=>x.id===b.dataset.mcpApprove);if(!p)return;
  modal('Confirmar alteração na Meta',detail(p)+(p.kind==='budget'||p.kind==='status'&&p.payload.new_status==='ACTIVE'?'<div class="alert">Esta alteração pode aumentar o gasto ou iniciar a veiculação de anúncios. Confira o orçamento e confirme somente se deseja aplicar.</div>':'<p>Esta ação será enviada à conta Meta selecionada.</p>'),
  {okText:'Aprovar e executar',onOk:async()=>{try{await api('/api/chatgpt/proposals/'+p.id,{body:{action:'approve'}});toast('Alteração confirmada pela Meta','ok');}finally{await pageChatGPT(c);}}});
 });
 $$('[data-mcp-cancel]',c).forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api('/api/chatgpt/proposals/'+b.dataset.mcpCancel,{body:{action:'cancel'}});await pageChatGPT(c);}catch(e){toast(e.message,'err');b.disabled=false;}});
 $$('[data-mcp-revoke]',c).forEach(b=>b.onclick=()=>modal('Revogar conexão','<p>O ChatGPT perderá o acesso a esta conta Trackfy e as propostas ainda pendentes serão canceladas.</p>',{okText:'Revogar acesso',onOk:async()=>{await api('/api/chatgpt/revoke',{body:{id:b.dataset.mcpRevoke}});await pageChatGPT(c);}}));
}

boot();
