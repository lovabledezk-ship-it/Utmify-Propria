'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, getSettings, setSetting, DEFAULT_SETTINGS, tx, lock } = require('./lib/db');
const meta = require('./lib/meta');
const { PLATFORMS, normalizeOrder } = require('./lib/parsers');
const { upsertOrder, sendPurchaseToCapi } = require('./lib/orders');
const metrics = require('./lib/metrics');
const demo = require('./lib/demo');
const marca = require('./lib/marca');

const PORT = Number(process.env.PORT) || Number(marca.porta) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

// ---------- utilidades ----------
const randomToken = (n = 24) => crypto.randomBytes(n).toString('hex');
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !/^[a-f0-9]{128}$/i.test(hash || '')) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}
function send(res, code, data, headers = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(code, { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Content-Type': typeof data === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...headers });
  res.end(body);
}
class HttpError extends Error { constructor(code, msg) { super(msg); this.status = code; } }
async function readRawBody(req) {
  if (Number(req.headers['content-length']||0)>1048576) throw new HttpError(413,'Payload muito grande');
  const chunks=[];let size=0;
  // Do not access the Vercel req.body getter: verify Meta HMAC on the original bytes.
  for await (const chunk of req) {
    const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    size+=b.length;if(size>1048576)throw new HttpError(413,'Payload muito grande');
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}
function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
      const raw = String(req.body);
      if (Buffer.byteLength(raw)>1048576) throw new HttpError(413,'Payload muito grande');
      try { return Promise.resolve(JSON.parse(raw)); } catch { return Promise.resolve(formToObject(raw)); }
    }
    if (typeof req.body === 'object') return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1048576) { reject(new HttpError(413, 'Payload muito grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const type = req.headers['content-type'] || '';
      if (!raw) return resolve({});
      try {
        if (type.includes('application/x-www-form-urlencoded')) return resolve(formToObject(raw));
        return resolve(JSON.parse(raw));
      } catch {
        try { return resolve(formToObject(raw)); } catch { return resolve({ raw }); }
      }
    });
    req.on('error', reject);
  });
}
// a[b][c]=1 -> { a: { b: { c: '1' } } }
function formToObject(raw) {
  const out = Object.create(null);
  for (const [k, v] of new URLSearchParams(raw)) {
    const keys = k.split(/[[\]]+/).filter(Boolean);
    if (!keys.length || keys.some(k => ['__proto__','constructor','prototype'].includes(k))) continue;
    let o = out;
    keys.forEach((key, i) => { if (i === keys.length - 1) o[key] = v; else o = o[key] = (o[key] && typeof o[key] === 'object' ? o[key] : Object.create(null)); });
  }
  return out;
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));
}
async function currentUser(req) {
  const t = cookies(req).sid;
  if (!t) return null;
  const s = await db.prepare('SELECT u.id, u.name, u.email, u.api_token, u.role, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(t);
  if (!s || s.expires < Date.now()) return null;
  return s;
}
async function baseUrl(req, userId, existingSettings) {
  const s = existingSettings || (userId ? await getSettings(userId) : {});
  if (s.public_url) return s.public_url.replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}
async function localToday(userId) {
  const raw=(await getSettings(userId)).tz_offset;const off=raw!==''&&Number.isFinite(Number(raw))?Number(raw):-3;
  return new Date(Date.now() + off * 3600e3).toISOString().slice(0, 10);
}
async function period(q, userId) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(q.get('from') || '') ? q.get('from') : await localToday(userId);
  const to = re.test(q.get('to') || '') ? q.get('to') : from;
  const a = Date.parse(from+'T00:00:00Z'), b = Date.parse(to+'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b-a)>366*86400000) throw new HttpError(400,'Período inválido ou maior que 366 dias.');
  return from <= to ? { from, to } : { from: to, to: from };
}

// ---------- rotas ----------
const routes = [];
const route = (method, pattern, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, handler, auth: opts.auth !== false, raw: opts.raw === true });
};

// Autenticacao
function safeEqual(a,b) {
  if (typeof a!=='string'||typeof b!=='string') return false;
  const aa=crypto.createHash('sha256').update(a).digest(), bb=crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aa,bb);
}
async function throttle(req, group, limit) {
  const ip = String(req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown').slice(0,100);
  const key=crypto.createHash('sha256').update(group+':'+ip).digest('hex');
  return tx(async () => {
    await lock('login:'+key);
    const now=Date.now(), row=await db.prepare('SELECT attempts, until_ms FROM login_limits WHERE key = ?').get(key);
    if(row && row.until_ms>now && row.attempts>=limit) throw new HttpError(429,'Muitas tentativas. Tente novamente em 15 minutos.');
    const attempts=row && row.until_ms>now ? row.attempts+1 : 1;
    await db.prepare('INSERT INTO login_limits (key, attempts, until_ms) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET attempts=excluded.attempts, until_ms=excluded.until_ms').run(key,attempts,row && row.until_ms>now ? row.until_ms : now+900000);
  });
}
route('POST', '/api/auth/register', async (req,res,{body}) => {
  await throttle(req,'register',10);
  const { name,email,password,setup_key } = body;
  if (typeof name!=='string'||!name.trim()||name.length>100||typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email.trim())||email.length>254||typeof password!=='string'||password.length<12||password.length>128) throw new HttpError(400,'Informe nome, e-mail válido e uma senha de 12 a 128 caracteres.');
  const userId=await tx(async () => {
    await lock('trackfy:first-admin');
    const normalized=email.toLowerCase().trim(), now=new Date().toISOString();
    const hasUsers=!!(await db.prepare('SELECT 1 FROM users LIMIT 1').get());
    let inviteHash=null;
    if(!hasUsers){
      if(!process.env.TRACKFY_SETUP_KEY||process.env.TRACKFY_SETUP_KEY.length<20||!safeEqual(setup_key,process.env.TRACKFY_SETUP_KEY))throw new HttpError(403,'Código de configuração inválido.');
    }else{
      const token=typeof body.invite_token==='string'?body.invite_token.trim():'';
      if(!/^[a-f0-9]{64}$/.test(token))throw new HttpError(403,'Informe um convite válido do Trackfy.');
      inviteHash=crypto.createHash('sha256').update(token).digest('hex');
      const invite=await db.prepare('SELECT email,expires_ms,used_at FROM trackfy.client_invites WHERE token_hash=? FOR UPDATE').get(inviteHash);
      if(!invite||invite.used_at||invite.expires_ms<=Date.now()||invite.email!==normalized)throw new HttpError(403,'Convite inválido, expirado ou não corresponde ao e-mail.');
    }
    if(await db.prepare('SELECT 1 FROM users WHERE email=?').get(normalized))throw new HttpError(409,'Já existe uma conta para este e-mail. Entre com sua senha.');
    const r=await db.prepare('INSERT INTO users (name,email,pass_hash,api_token,created_at,role) VALUES (?, ?, ?, ?, ?, ?)').run(name.trim(),normalized,hashPassword(password),randomToken(32),now,hasUsers?'client':'admin');
    if(inviteHash)await db.prepare('UPDATE trackfy.client_invites SET used_at=? WHERE token_hash=?').run(now,inviteHash);
    return r.lastInsertRowid;
  });
  return login(res,userId);
},{auth:false});
route('POST','/api/auth/login',async (req,res,{body})=>{
  await throttle(req,'login',30);
  const email=String(body.email||'').toLowerCase().trim(), password=String(body.password||'');
  if(password.length>128||email.length>254) throw new HttpError(401,'E-mail ou senha incorretos.');
  const u=await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if(!u||!checkPassword(password,u.pass_hash)) throw new HttpError(401,'E-mail ou senha incorretos.');
  return login(res,u.id);
},{auth:false});

async function login(res, userId) {
  const token = randomToken(32);
  const days = 7;
  await db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(token, userId, Date.now() + days * 86400e3);
  send(res, 200, { ok: true }, { 'Set-Cookie': `sid=${token}; HttpOnly; Path=/; SameSite=Lax; ${process.env.VERCEL ? 'Secure; ' : ''}Max-Age=${days * 86400}` });
}

route('POST', '/api/auth/logout', async (req, res) => {
  await db.prepare('DELETE FROM sessions WHERE token = ?').run(cookies(req).sid || '');
  send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; Path=/; Max-Age=0' });
}, { auth: false });

route('GET', '/api/auth/me', async (req, res, { user }) => {
  const hasUsers = !!user || !!(await db.prepare('SELECT 1 FROM users LIMIT 1').get());
  const cadastro = hasUsers || !!process.env.TRACKFY_SETUP_KEY;
  if (!user) return send(res, 200, { user: null, hasUsers, cadastro });
  send(res, 200, { user: { id: user.id, name: user.name, email: user.email, role:user.role }, hasUsers, cadastro });
}, { auth: false });

// One authenticated bootstrap, with settings and account metadata from one SQL
// statement. Never send Meta access tokens or full CAPI credentials.
route('GET','/api/panel/bootstrap',async(req,res,{user})=>{
 if(!user){
  const hasUsers=!!(await db.prepare('SELECT 1 FROM users LIMIT 1').get());
  return send(res,200,{user:null,hasUsers,cadastro:hasUsers||!!process.env.TRACKFY_SETUP_KEY});
 }
 const row=await db.prepare("SELECT COALESCE((SELECT jsonb_object_agg(key,value) FROM settings WHERE user_id=?),'{}'::jsonb) AS settings,COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.enabled DESC,a.name) FROM (SELECT aa.id,aa.name,aa.currency,aa.timezone,aa.account_status,aa.enabled,aa.last_sync,aa.last_error,aa.sync_attempt_at,aa.profile_id,p.name AS profile_name FROM ad_accounts aa LEFT JOIN meta_profiles p ON p.id=aa.profile_id AND p.user_id=aa.user_id WHERE aa.user_id=?) a),'[]'::jsonb) AS accounts").get(user.id,user.id);
 const s={...DEFAULT_SETTINGS};
 for(const [k,v] of Object.entries(row.settings||{}))if(Object.hasOwn(DEFAULT_SETTINGS,k))s[k]=v;
 const settings={...s,capi_token:s.capi_token?'••••'+s.capi_token.slice(-4):'',api_token:user.api_token,base_url:await baseUrl(req,user.id,s),platforms:PLATFORMS};
 send(res,200,{user:{id:user.id,name:user.name,email:user.email,role:user.role},hasUsers:true,cadastro:true,settings,accounts:row.accounts||[]});
},{auth:false});

function requirePlatformAdmin(user){if(user?.role!=='admin')throw new HttpError(403,'Acesso exclusivo do administrador.');}
route('GET','/api/admin/clients',async(req,res,{user})=>{
 requirePlatformAdmin(user);
 const rows=await db.prepare("SELECT u.id,u.name,u.email,u.role,u.created_at,(SELECT COUNT(*) FROM trackfy.wa_connections w WHERE w.user_id=u.id) AS numbers FROM users u ORDER BY u.created_at DESC LIMIT 500").all();
 send(res,200,{clients:rows});
});
route('POST','/api/admin/invites',async(req,res,{user,body})=>{
 requirePlatformAdmin(user);await throttle(req,'invite',30);
 const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
 if(email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw new HttpError(400,'Informe um e-mail válido.');
 if(await db.prepare('SELECT 1 FROM users WHERE email=?').get(email))throw new HttpError(409,'Este cliente já possui conta.');
 const token=randomToken(32),hash=crypto.createHash('sha256').update(token).digest('hex'),now=new Date().toISOString(),expires=Date.now()+48*3600000;
 await tx(async()=>{await lock('invite:'+email);await db.prepare('UPDATE trackfy.client_invites SET used_at=? WHERE email=? AND used_at IS NULL').run(now,email);await db.prepare('INSERT INTO trackfy.client_invites(token_hash,email,created_by,created_at,expires_ms) VALUES (?,?,?,?,?)').run(hash,email,user.id,now,expires);});
 send(res,201,{invite_token:token,expires_at:new Date(expires).toISOString()});
});
route('POST', '/api/user/password', async (req, res, { user, body }) => {
  const u = await db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(user.id);
  if (!checkPassword(String(body.current || ''), u.pass_hash)) throw new HttpError(400, 'Senha atual incorreta.');
  if (typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 128) throw new HttpError(400,'A nova senha deve ter 12 a 128 caracteres.');
  await db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(body.password), user.id);
  send(res, 200, { ok: true });
});

route('PUT', '/api/user', async (req, res, { user, body }) => {
  if (body.name) await db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(body.name).trim(), user.id);
  send(res, 200, { ok: true });
});

route('POST', '/api/user/api-token', async (req, res, { user }) => {
  const t = randomToken(32);
  await db.prepare('UPDATE users SET api_token = ? WHERE id = ?').run(t, user.id);
  send(res, 200, { api_token: t });
});

// Configuracoes
route('GET', '/api/settings', async (req, res, { user }) => {
  const s = await getSettings(user.id);
  send(res, 200, { ...s, capi_token: s.capi_token ? '••••' + s.capi_token.slice(-4) : '', api_token: user.api_token, base_url: await baseUrl(req,user.id,s), platforms: PLATFORMS });
});
route('PUT', '/api/settings', async (req, res, { user, body }) => {
  const current=await getSettings(user.id);
  const protectedCapi=['capi_mode','capi_account_id','capi_profile_id','capi_include_unattributed','capi_manual_pixel_id'];
  if(current.capi_mode==='auto'&&['pixel_id','capi_token','capi_enabled'].some(k=>k in body))throw new HttpError(409,'Use a configuração de Pixel em Integrações.');
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (!(k in body)||protectedCapi.includes(k)) continue;
    if (k === 'capi_token' && String(body[k]).startsWith('••••')) continue;
    const v = k === 'gateway_fees' && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k];
    await setSetting(user.id,k,v);
  }
  if(('pixel_id' in body||'capi_token' in body)&&current.capi_mode!=='auto'){
    await setSetting(user.id,'capi_mode','manual');
    await setSetting(user.id,'capi_manual_pixel_id',('pixel_id' in body?String(body.pixel_id):current.pixel_id)||'');
  }
  send(res, 200, { ok: true });
});

// Dashboard e campanhas
route('GET', '/api/dashboard', async (req, res, { user, query }) => {
  send(res, 200, await metrics.dashboard(user.id, { ...await period(query, user.id), account: query.get('account') || 'all' }));
});
route('GET', '/api/campaigns', async (req, res, { user, query }) => {
  const level = ['account', 'campaign', 'adset', 'ad'].includes(query.get('level')) ? query.get('level') : 'campaign';
  const parents = (query.get('parents') || '').split(',').filter(Boolean);
  send(res, 200, await metrics.campaigns(user.id, { ...await period(query, user.id), account: query.get('account') || 'all', level, parents }));
});

// Meta Ads
route('GET', '/api/meta/profiles', async (req, res, { user }) => {
  const profiles = await db.prepare('SELECT id, name, fb_user_id, created_at, connection_type, oauth_expires_ms FROM meta_profiles WHERE user_id = ?').all(user.id);
  send(res, 200, { profiles });
});
route('POST', '/api/meta/profiles', async (req, res, { user, body }) => {
  const token = String(body.token || '').trim();
  if (!token) throw new HttpError(400, 'Informe o token de acesso.');
  let info;
  try { info = await meta.fetchProfile(token); } catch (e) { throw new HttpError(400, `Token inválido: ${e.message}`); }
  const existing = await db.prepare('SELECT id FROM meta_profiles WHERE user_id = ? AND fb_user_id = ?').get(user.id, info.me.id);
  let id;
  if (existing) { await db.prepare('UPDATE meta_profiles SET token = ?, name = ?, connection_type = \'manual\', oauth_expires_ms = NULL WHERE id = ? AND user_id = ?').run(token, info.me.name, existing.id, user.id); id = existing.id; }
  else id = Number((await db.prepare('INSERT INTO meta_profiles (user_id, name, token, fb_user_id, created_at) VALUES (?, ?, ?, ?, ?)').run(user.id, info.me.name, token, info.me.id, new Date().toISOString())).lastInsertRowid);
  await meta.saveAccounts(user.id, id, info.accounts);
  send(res, 200, { ok: true, profile: { id, name: info.me.name }, accounts: info.accounts.length });
});
route('DELETE', '/api/meta/profiles/:id', async (req, res, { user, params }) => {
  await db.prepare('UPDATE ad_accounts SET enabled = 0, profile_id = NULL WHERE user_id = ? AND profile_id = ?').run(user.id, params.id);
  await db.prepare('DELETE FROM meta_profiles WHERE user_id = ? AND id = ?').run(user.id, params.id);
  send(res, 200, { ok: true });
});
route('GET', '/api/meta/accounts', async (req, res, { user }) => {
  const accounts = await db.prepare(`SELECT a.id, a.name, a.currency, a.timezone, a.account_status, a.enabled, a.last_sync, a.last_error, a.sync_attempt_at, a.profile_id, p.name AS profile_name
    FROM ad_accounts a LEFT JOIN meta_profiles p ON p.id = a.profile_id AND p.user_id=a.user_id WHERE a.user_id = ? ORDER BY a.enabled DESC, a.name`).all(user.id);
  send(res, 200, { accounts });
});
route('PUT', '/api/meta/accounts/:id', async (req, res, { user, params, body }) => {
  await db.prepare('UPDATE ad_accounts SET enabled = ? WHERE user_id = ? AND id = ?').run(body.enabled ? 1 : 0, user.id, decodeURIComponent(params.id));
  send(res, 200, { ok: true });
});
route('POST', '/api/meta/sync', async (req, res, { user, body }) => {
  const days = Math.min(90, Math.max(1, Math.floor(Number(body.days)) || 7));
  if(body.automatic===true){const s=await getSettings(user.id);if(s.auto_sync==='0')return send(res,200,{skipped:true,results:[]});}
  send(res, 200, await meta.syncUser(user.id, days,{automatic:body.automatic===true}));
});
route('POST', '/api/meta/entity/:id/status', async (req, res, { user, params, body }) => {
  try { await meta.setStatus(user.id, params.id, body.status); } catch (e) { throw new HttpError(400, e.message); }
  send(res, 200, { ok: true });
});
route('POST', '/api/meta/entity/:id/budget', async (req, res, { user, params, body }) => {
  try { await meta.setBudget(user.id, params.id, Number(body.daily_budget)); } catch (e) { throw new HttpError(400, e.message); }
  send(res, 200, { ok: true });
});

// Vendas
async function ordersQuery(user, query) {
  const { from, to } = await period(query,user.id);
  const c = await metrics.ctx(user.id,from,to,{products:false});
  const where = ['user_id = ?', 'created_at >= ?', 'created_at < ?'];
  const params = [user.id, c.startISO, c.endISO];
  const status = query.get('status');
  if (status && status !== 'all') { where.push('status = ?'); params.push(status); }
  const method = query.get('method');
  if (method && method !== 'all') { where.push('payment_method = ?'); params.push(method); }
  const q = (query.get('q') || '').trim();
  if (q) {
    where.push('(external_id LIKE ? OR customer_name LIKE ? OR customer_email LIKE ? OR product_name LIKE ? OR utm_campaign LIKE ? OR utm_content LIKE ?)');
    params.push(...Array(6).fill(`%${q}%`));
  }
  return { c, sql: `FROM orders WHERE ${where.join(' AND ')}`, params };
}
route('GET', '/api/orders', async (req, res, { user, query }) => {
  const { c, sql, params } = await ordersQuery(user, query);
  const page = Math.max(1, Math.min(100000, Math.floor(Number(query.get('page')) || 1)));
  const per = 50;
  const [{n:total},rows] = await Promise.all([db.prepare(`SELECT COUNT(*) AS n ${sql}`).get(...params),db.prepare(`SELECT id, platform, external_id, status, payment_method, amount, gateway_fee, product_name, customer_name, customer_email, customer_phone,
    utm_source, utm_campaign, utm_medium, utm_content, utm_term, src, sck, campaign_id, adset_id, ad_id, created_at, approved_at, capi_status ${sql} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, per, (page - 1) * per)]);
  for (const r of rows) { r.fee = metrics.feeOf(c, r); r.net = r.amount - r.fee; }
  send(res, 200, { rows, total, page, pages: Math.max(1, Math.ceil(total / per)) });
});
route('GET', '/api/orders.csv', async (req, res, { user, query }) => {
  const { c, sql, params } = await ordersQuery(user, query);
  const rows = await db.prepare(`SELECT * ${sql} ORDER BY created_at DESC`).all(...params);
  const cols = ['created_at', 'platform', 'external_id', 'status', 'payment_method', 'amount', 'fee', 'net', 'product_name', 'customer_name', 'customer_email', 'customer_phone', 'utm_source', 'utm_campaign', 'utm_medium', 'utm_content', 'utm_term'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.join(';')];
  for (const r of rows) {
    r.fee = metrics.feeOf(c, r); r.net = r.amount - r.fee;
    lines.push(cols.map((k) => (['amount', 'fee', 'net'].includes(k) ? (r[k] / 100).toFixed(2).replace('.', ',') : esc(k === 'created_at' ? c.local(r[k]).toISOString().slice(0, 19).replace('T', ' ') : r[k]))).join(';'));
  }
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="vendas.csv"' });
  res.end('﻿' + lines.join('\n'));
});

// Integracoes (webhooks)
route('GET', '/api/integrations', async (req, res, { user }) => {
  const [base,items] = await Promise.all([baseUrl(req,user.id),db.prepare('SELECT * FROM integrations WHERE user_id = ? ORDER BY id DESC').all(user.id)]);
  const rows = items
    .map((r) => ({ ...r, url: `${base}/webhook/${r.token}`, platform_name: PLATFORMS[r.platform] || r.platform }));
  send(res, 200, { integrations: rows, platforms: PLATFORMS });
});
route('POST', '/api/integrations', async (req, res, { user, body }) => {
  if (!PLATFORMS[body.platform]) throw new HttpError(400, 'Plataforma inválida.');
  await db.prepare('INSERT INTO integrations (user_id, platform, name, token, created_at, x1_phone_match) VALUES (?, ?, ?, ?, ?, ?)')
    .run(user.id, body.platform, String(body.name || PLATFORMS[body.platform]).trim(), randomToken(16), new Date().toISOString(), body.x1_phone_match===true);
  send(res, 200, { ok: true });
});
route('PUT', '/api/integrations/:id/x1', async (req,res,{user,params,body})=>{
  if(typeof body.enabled!=='boolean'||!/^\d+$/.test(params.id))throw new HttpError(400,'Configuração inválida.');
  const r=await db.prepare('UPDATE integrations SET x1_phone_match=? WHERE user_id=? AND id=?').run(body.enabled,user.id,params.id);
  if(!r.changes)throw new HttpError(404,'Integração não encontrada.');
  send(res,200,{ok:true});
});
route('DELETE', '/api/integrations/:id', async (req, res, { user, params }) => {
  await db.prepare('DELETE FROM integrations WHERE user_id = ? AND id = ?').run(user.id, params.id);
  send(res, 200, { ok: true });
});

// Produtos (custos) e despesas
route('GET', '/api/products', async (req, res, { user }) => {
  const rows = await db.prepare(`SELECT o.product_name AS name, COUNT(*) AS sales, COALESCE(p.cost, 0) AS cost FROM orders o
    LEFT JOIN products p ON p.user_id = o.user_id AND p.name = o.product_name WHERE o.user_id = ? AND o.status = 'approved' GROUP BY o.product_name, p.cost
    UNION SELECT name, 0, cost FROM products WHERE user_id = ? AND name NOT IN (SELECT product_name FROM orders WHERE user_id = ? AND status = 'approved' AND product_name IS NOT NULL)
    ORDER BY sales DESC`).all(user.id, user.id, user.id);
  send(res, 200, { products: rows });
});
route('PUT', '/api/products', async (req, res, { user, body }) => {
  const stmt = db.prepare('INSERT INTO products (user_id, name, cost) VALUES (?, ?, ?) ON CONFLICT(user_id, name) DO UPDATE SET cost = excluded.cost');
  for (const p of body.products || []) if (p.name) await stmt.run(user.id, String(p.name), Math.max(0, Math.round(Number(p.cost) || 0)));
  send(res, 200, { ok: true });
});
route('GET', '/api/expenses', async (req, res, { user }) => {
  send(res, 200, { expenses: await db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY date DESC LIMIT 500').all(user.id) });
});
route('POST', '/api/expenses', async (req, res, { user, body }) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '') || !body.description || !(Number(body.amount) > 0)) throw new HttpError(400, 'Preencha data, descrição e valor.');
  await db.prepare('INSERT INTO expenses (user_id, date, description, amount) VALUES (?, ?, ?, ?)').run(user.id, body.date, String(body.description), Math.round(Number(body.amount)));
  send(res, 200, { ok: true });
});
route('DELETE', '/api/expenses/:id', async (req, res, { user, params }) => {
  await db.prepare('DELETE FROM expenses WHERE user_id = ? AND id = ?').run(user.id, params.id);
  send(res, 200, { ok: true });
});

// Dados de demonstracao
route('POST', '/api/demo/load', async (req, res, { user }) => send(res, 200, await demo.loadDemo(user.id)));
route('POST', '/api/demo/clear', async (req, res, { user }) => { await demo.clearDemo(user.id); send(res, 200, { ok: true }); });

// Webhook das plataformas: POST /webhook/:token
route('POST', '/webhook/:token', async (req, res, { params, body }) => {
  const integ = await db.prepare('SELECT * FROM integrations WHERE token = ?').get(params.token);
  if (!integ) throw new HttpError(404, 'Integração não encontrada.');
  const o = normalizeOrder(integ.platform, body);
  if (!o.external_id) {
    // eventos de teste/ping das plataformas
    await db.prepare('UPDATE integrations SET last_event = ?, events = events + 1 WHERE id = ?').run(new Date().toISOString(), integ.id);
    return send(res, 200, { ok: true, ignored: 'sem id de pedido' });
  }
  const { order, becameApproved, result:x1, isX1 } = await require('./lib/x1-payments').ingest(integ.user_id, integ.platform, o, integ.id, body, integ.x1_phone_match===true);
  await db.prepare('UPDATE integrations SET last_event = ?, events = events + 1 WHERE id = ?').run(new Date().toISOString(), integ.id);
  if (becameApproved && !isX1) await sendPurchaseToCapi(integ.user_id, order).catch(() => {});
  send(res, 200, { ok: true, order_id: order.id, status: order.status, x1_attribution:x1 });
}, { auth: false });
route('GET', '/webhook/:token', async (req, res, { params }) => {
  const integ = await db.prepare('SELECT id FROM integrations WHERE token = ?').get(params.token);
  send(res, integ ? 200 : 404, { ok: !!integ });
}, { auth: false });

// API publica de pedidos: POST /api/v1/orders  (header x-api-token)
route('POST', '/api/v1/orders', async (req, res, { body }) => {
  const token = req.headers['x-api-token'];
  const u = token && await db.prepare('SELECT id FROM users WHERE api_token = ?').get(String(token));
  if (!u) throw new HttpError(401, 'x-api-token inválido.');
  if(typeof body.order_id!=='string'||!body.order_id.trim()||body.order_id.length>200||!['pending','approved','refused','refunded','chargeback'].includes(body.status)) throw new HttpError(400,'Pedido ou status inválido.');
  if (!Number.isSafeInteger(body.amount_cents)||body.amount_cents<0) throw new HttpError(400,'amount_cents deve ser um inteiro não negativo.');
  if(body.gateway_fee_cents!=null&&(!Number.isSafeInteger(body.gateway_fee_cents)||body.gateway_fee_cents<0)) throw new HttpError(400,'Taxa inválida.');
  const o = normalizeOrder('api', body);
  const platform = String(body.platform || 'api').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'api';
  if(platform==='demo'||platform.length>64) throw new HttpError(400,'Plataforma inválida.');
  const { order, becameApproved, result:x1, isX1 } = await require('./lib/x1-payments').ingest(u.id, platform, o, null, body);
  if (becameApproved && !isX1) await sendPurchaseToCapi(u.id, order).catch(() => {});
  send(res, 200, { ok: true, order_id: order.id, status: order.status, x1_attribution:x1 });
}, { auth: false });

// ---------- servidor ----------
// index.html com o nome e as cores do marca.json
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function indexHtml() {
  const favicon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='${marca.cor_principal}'/><path d='M8 21l5-6 4 4 7-9' stroke='white' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>`)}`;
  const publico = { nome: marca.nome, slogan: marca.slogan, titulo_login: marca.titulo_login, texto_login: marca.texto_login, cor: marca.cor_principal, cor2: marca.cor_secundaria, id: marca.id };
  return fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
    .replaceAll('{{NOME}}', escHtml(marca.nome))
    .replaceAll('{{FAVICON}}', favicon)
    .replaceAll('{{CORES}}', `:root{--blue:${marca.cor_principal};--blue2:${marca.cor_clara};--brand2:${marca.cor_secundaria}}`)
    .replaceAll('{{MARCA_JSON}}', JSON.stringify(publico).replace(/</g, '\\u003c'));
}

function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Proibido');
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC_DIR, 'index.html');
  const ext = path.extname(file);
  if (file === path.join(PUBLIC_DIR, 'index.html')) {
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    return res.end(indexHtml());
  }
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (pathname === '/utms.js') Object.assign(headers, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
  else headers['Cache-Control'] = 'no-cache';
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

async function handler(req,res) {
  const url = new URL(req.url,'http://localhost');
  // A Vercel reescreve as rotas para uma única função.
  if(url.pathname==='/api/handler' && url.searchParams.has('__route')) {
    url.pathname=url.searchParams.get('__route');
    url.searchParams.delete('__route');
  }
  if (url.pathname==='/api/health' && req.method==='GET') {
    try { await db.prepare('SELECT 1 AS ok FROM users LIMIT 1').get(); return send(res,200,{ok:true,database:true}); }
    catch { return send(res,503,{ok:false,database:false}); }
  }
  if (['POST','PUT','DELETE','PATCH'].includes(req.method) && req.headers.origin && !url.pathname.startsWith('/webhook/') && !url.pathname.startsWith('/api/wa/webhook/') && !url.pathname.startsWith('/api/wa/app-webhook/') && url.pathname!='/api/v1/orders' && !['/api/mcp','/api/oauth/register','/api/oauth/token'].includes(url.pathname)) {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    try { if (new URL(req.headers.origin).host!==host) return send(res,403,{error:'Origem inválida'}); } catch { return send(res,403,{error:'Origem inválida'}); }
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-api-token', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
    return res.end();
  }
  const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
  if (!r) {
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
    return send(res, 404, { error: 'Rota não encontrada' });
  }
  try {
    const m = url.pathname.match(r.re);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
    const user = r.raw ? null : await currentUser(req);
    if (r.auth && !user) throw new HttpError(401, 'Faça login para continuar.');
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? (r.raw ? await readRawBody(req) : await readBody(req)) : {};
    await r.handler(req, res, { user, params, body, query: url.searchParams });
  } catch (e) {
    if (!e.status || e.status>=500) console.error('Trackfy request failed', e.code || e.name);
    if (!res.headersSent) send(res, e.status || 500, {error:e.status ? e.message : 'Erro interno. Consulte os logs do painel.'});
  }
}
route('GET','/api/cron/sync',async(req,res)=>{
  if(!process.env.CRON_SECRET || !safeEqual(req.headers.authorization,'Bearer '+process.env.CRON_SECRET)) throw new HttpError(401,'Não autorizado.');
  const results=await meta.syncScheduled();
  await db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  await db.prepare('DELETE FROM login_limits WHERE until_ms < ?').run(Date.now());
  await require('./lib/whatsapp').cleanup();
  send(res,200,{ok:true,results});
},{auth:false});
require('./lib/x1').register(route,send);
require('./lib/whatsapp').register(route,send);
require('./lib/whatsapp-central').register(route,send);
require('./lib/chatgpt-mcp').register(route,send,throttle);
require('./lib/meta-login').register(route,send,throttle);
require('./lib/pixels').register(route,send,throttle);
require('./lib/automation').register(route,send);
// Batch only explicitly enumerated read-only panel resources. One session check
// for the whole screen; preserve the original endpoint's ownership/role checks.
const PANEL_READS=new Set(['/api/settings','/api/meta/accounts','/api/meta/profiles','/api/meta/login/config','/api/integrations','/api/products','/api/expenses','/api/wa/report','/api/wa/connections','/api/wa/app','/api/admin/clients']);
route('GET','/api/panel/read',async(req,res,{user,query})=>{
 // A single JSON query value survives the production rewrite without
 // colliding with its :path* capture or losing repeated query parameters.
 let paths;
 const packed=query.getAll('reads');
 if(packed.length){
  if(packed.length!==1||packed[0].length>6500)throw new HttpError(400,'Consulta de painel inválida.');
  try{paths=JSON.parse(packed[0]);}catch{throw new HttpError(400,'Consulta de painel inválida.');}
 }else paths=query.getAll('path');
 if(!Array.isArray(paths)||!paths.length||paths.length>5||paths.some(p=>typeof p!=='string')||new Set(paths).size!==paths.length)throw new HttpError(400,'Consulta de painel inválida.');
 const jobs=paths.map(path=>{
  if(path.length>1200||!path.startsWith('/api/')||path.startsWith('//'))throw new HttpError(400,'Consulta de painel inválida.');
  const url=new URL(path,'http://panel.local');
  if(url.origin!=='http://panel.local'||!PANEL_READS.has(url.pathname)||url.hash||(url.search&&url.pathname!=='/api/wa/report'))throw new HttpError(400,'Consulta de painel não permitida.');
  if(url.pathname==='/api/admin/clients'&&user.role!=='admin')throw new HttpError(403,'Acesso exclusivo do administrador.');
  const r=routes.find(x=>x.method==='GET'&&x.auth&&!x.raw&&x.re.test(url.pathname));
  if(!r)throw new HttpError(400,'Consulta indisponível.');
  return {r,url};
 });
 const data=await Promise.all(jobs.map(async({r,url})=>{
  let status=500,body='';
  const capture={writeHead(code){status=code;},end(value){body=String(value??'');}};
  await r.handler(req,capture,{user,params:{},body:{},query:url.searchParams});
  const parsed=JSON.parse(body);
  if(status!==200)throw new HttpError(status,parsed.error||'Falha ao carregar painel.');
  return parsed;
 }));
 send(res,200,{data});
});
module.exports={handler,indexHtml};
if(require.main===module){
  const server=http.createServer(handler);
  server.listen(PORT,()=>console.log('Trackfy rodando na porta '+PORT));
}
