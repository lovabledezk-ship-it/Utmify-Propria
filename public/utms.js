/* Script de UTMs do painel de rastreamento
 * Cole na <head> da sua pagina de vendas/presell:
 *   <script src="https://SEU-DOMINIO/utms.js" async></script>
 * Ele guarda as UTMs do anuncio e repassa automaticamente para todos os links e formularios
 * (checkout), para que a venda chegue no webhook com a origem correta.
 */
(function () {
  'use strict';
  var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'fbclid', 'gclid', 'ttclid', 'src', 'sck', 'xcod'];
  var STORE = 'trk_utms';
  var DAYS = 30;
  // Sites that use a consent manager can explicitly defer tracking until permission.
  if(window.TRACKFY_CONSENT===false)return;
  function fresh(v){return v&&typeof v.t==='number'&&v.t<=Date.now()&&Date.now()-v.t<DAYS*864e5&&v.p&&typeof v.p==='object'?v:null;}
  function allowedUrl(href){
    try{var u=new URL(href,window.location.href),allowed=Array.isArray(window.TRACKFY_CHECKOUT_DOMAINS)?window.TRACKFY_CHECKOUT_DOMAINS:[];
      if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null;
      return u.origin===window.location.origin||(u.protocol==='https:'&&allowed.some(function(host){return typeof host==='string'&&host.trim().toLowerCase()===u.hostname.toLowerCase();}))?u:null;
    }catch(e){return null;}
  }

  function readStore() {
    try {
      var v = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (fresh(v)) return v;
    } catch (e) { /* sem localStorage */ }
    var m = document.cookie.match(new RegExp('(?:^|; )' + STORE + '=([^;]*)'));
    if (m) { try { var v=JSON.parse(decodeURIComponent(m[1]));if(fresh(v))return v; } catch (e) { /* ignora */ } }
    return null;
  }
  function writeStore(p) {
    var stored={t:Date.now(),p:p};
    try { localStorage.setItem(STORE, JSON.stringify(stored)); } catch (e) { /* ignora */ }
    try { document.cookie = STORE + '=' + encodeURIComponent(JSON.stringify(stored)) + '; path=/; max-age=' + DAYS * 86400 + '; SameSite=Lax'+(location.protocol==='https:'?'; Secure':''); } catch (e) { /* ignora */ }
  }

  var url = new URL(window.location.href);
  var fromUrl = {};
  KEYS.forEach(function (k) { var v = url.searchParams.get(k); if (v&&v.length<=500&&!/\{\{|\}\}/.test(v)) fromUrl[k] = v; });
  // Ultimo clique: se chegou com UTMs novas, elas substituem as antigas
  var previous=readStore();
  var newClick=!!(fromUrl.utm_source||fromUrl.utm_campaign||fromUrl.utm_id||fromUrl.fbclid||fromUrl.gclid||fromUrl.ttclid||fromUrl.src||fromUrl.sck||fromUrl.xcod);
  var params=newClick?fromUrl:Object.assign({},previous?previous.p:{},fromUrl);
  if(newClick||(!previous&&Object.keys(fromUrl).length))writeStore(params);
  if (!Object.keys(params).length) return;

  function lastId(v) { var m = String(v || '').match(/(\d{6,})\s*$/); return m ? m[1] : ''; }
  // Hotmart so repassa src/sck: envia um sck compacto com os IDs do anuncio
  var compactSck = [params.utm_source || '', lastId(params.utm_campaign), lastId(params.utm_medium), lastId(params.utm_content)].join('|');

  function decorate(href) {
    if (!href || /^(#|mailto:|tel:|javascript:|whatsapp:)/i.test(href)) return href;
    var u=allowedUrl(href);
    if(!u||window.TRACKFY_CONSENT===false)return href;
    var changed = false;
    KEYS.forEach(function (k) {
      if (params[k] && !u.searchParams.has(k)) { u.searchParams.set(k, params[k]); changed = true; }
    });
    if (/(^|\.)hotmart\.com$/i.test(u.hostname)) {
      if (!u.searchParams.has('src') && params.utm_source) { u.searchParams.set('src', params.utm_source); changed = true; }
      if (lastId(params.utm_campaign)) { u.searchParams.set('sck', compactSck); changed = true; }
    }
    return changed ? u.toString() : href;
  }

  function run(root) {
    var links = (root || document).querySelectorAll ? (root || document).querySelectorAll('a[href]') : [];
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var h = a.getAttribute('href');
      var nh = decorate(h);
      if (nh !== h) a.setAttribute('href', nh);
    }
    var forms = (root || document).querySelectorAll ? (root || document).querySelectorAll('form') : [];
    for (var j = 0; j < forms.length; j++) {
      var f = forms[j];
      if(window.TRACKFY_CONSENT===false||!allowedUrl(f.getAttribute('action')||window.location.href))continue;
      var overrides=f.querySelectorAll('[formaction]');
      if(Array.prototype.some.call(overrides,function(btn){return !allowedUrl(btn.getAttribute('formaction')||window.location.href);}))continue;
      KEYS.forEach(function (k) {
        if (!params[k] || f.querySelector('input[name="' + k + '"]')) return;
        var inp = document.createElement('input');
        inp.type = 'hidden'; inp.name = k; inp.value = params[k]; inp.setAttribute('data-trackfy-utm','1');
        f.appendChild(inp);
      });
    }
  }

  // Botoes que redirecionam via JS (window.open / location)
  var origOpen = window.open;
  window.open = function (u) { if(arguments.length&&typeof u==='string')arguments[0]=decorate(u);return origOpen.apply(window, arguments); };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) { var h = a.getAttribute('href'); var nh = decorate(h); if (nh !== h) a.setAttribute('href', nh); }
  }, true);

  document.addEventListener('submit',function(e){
    var f=e.target,action=e.submitter&&e.submitter.hasAttribute('formaction')?e.submitter.getAttribute('formaction'):f.getAttribute('action');
    if(window.TRACKFY_CONSENT===false||!allowedUrl(action||window.location.href))Array.prototype.forEach.call(f.querySelectorAll('[data-trackfy-utm]'),function(inp){inp.remove();});
  },true);
  window.Rastreio = { params: params, decorate: decorate, refresh: function () { run(document); } };

  function start() {
    run(document);
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          for (var j = 0; j < muts[i].addedNodes.length; j++) {
            var n = muts[i].addedNodes[j];
            if (n.nodeType === 1) { if (n.tagName === 'A' || n.tagName === 'FORM') run(n.parentNode || document); else run(n); }
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
