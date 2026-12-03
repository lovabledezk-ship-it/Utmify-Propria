'use strict';
// Integracao com a Marketing API do Meta (Facebook Ads).
const { db, tx } = require('./db');

const API_VERSION = process.env.META_API_VERSION || 'v23.0';
const GRAPH = `https://graph.facebook.com/${API_VERSION}`;
module.exports.GRAPH = GRAPH;

async function graph(path, token, params = {}, method = 'GET') {
  const url = new URL(path.startsWith('http') ? path : `${GRAPH}/${path.replace(/^\//, '')}`);
  if (url.protocol !== 'https:' || url.hostname !== 'graph.facebook.com') throw new Error('Destino inválido do Meta');
  const credentials=require('./meta-login').unsealToken(token);
  token=credentials.token;
  if(credentials.proof)params={...params,appsecret_proof:credentials.proof};
  if(token)url.searchParams.delete('access_token');
  let body;
  if (method === 'GET') {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : v);
    if (token && !url.searchParams.has('access_token')) url.searchParams.set('access_token', token);
  } else {
    body = new URLSearchParams({ ...params, access_token: token });
  }
  const r = await fetch(url, { method, body, signal: AbortSignal.timeout(15000), redirect:'error' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = new Error(j.error?.error_user_msg || j.error?.message || `Erro ${r.status} na API do Meta`);
    e.code = j.error?.code;
    throw e;
  }
  return j;
}

async function graphAll(path, token, params) {
  const out = [];
  let j = await graph(path, token, params);
  out.push(...(j.data || []));
  let guard = 0;
  while (j.paging?.next && guard++ < 200) {
    j = await graph(j.paging.next, token);
    out.push(...(j.data || []));
  }
  if(j.paging?.next)throw new Error('Paginação Meta excedeu o limite seguro.');
  return out;
}

const actId = (id) => (String(id).startsWith('act_') ? String(id) : `act_${id}`);
const money = (v) => Math.round(parseFloat(v || 0) * 100);
const intv = (v) => parseInt(v || 0, 10) || 0;
function action(actions, ...types) {
  let n = 0;
  for (const a of actions || []) if (types.includes(a.action_type)) n = Math.max(n, intv(a.value));
  return n;
}

// Valida o token e retorna o usuario + contas de anuncio disponiveis
async function fetchProfile(token) {
  const me = await graph('me', token, { fields: 'id,name' });
  const accounts = await graphAll('me/adaccounts', token, { fields: 'id,name,currency,timezone_name,account_status', limit: 200 });
  return { me, accounts };
}

async function saveAccounts(userId, profileId, accounts) {
  const stmt = db.prepare(`INSERT INTO ad_accounts (user_id, id, profile_id, name, currency, timezone, account_status, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(user_id, id) DO UPDATE SET profile_id = excluded.profile_id, name = excluded.name, currency = excluded.currency,
      timezone = excluded.timezone, account_status = excluded.account_status`);
  await tx(async () => { for (const a of accounts) await stmt.run(userId, actId(a.id), profileId, a.name, a.currency, a.timezone_name, a.account_status ?? null); });
}

function localDate(offsetH, daysAgo = 0) {
  const d = new Date(Date.now() + offsetH * 3600e3 - daysAgo * 86400e3);
  return d.toISOString().slice(0, 10);
}

// Sincroniza estrutura (campanhas/conjuntos/anuncios) e metricas diarias de uma conta
async function syncAccount(userId, account, token, days = 3) {
  const act = actId(account.id);
  const now = new Date().toISOString();
  const statusFields = 'id,name,status,effective_status';
  const [campaigns, adsets, ads] = await Promise.all([
    graphAll(`${act}/campaigns`, token, { fields: `${statusFields},daily_budget,lifetime_budget`, limit: 500 }),
    graphAll(`${act}/adsets`, token, { fields: `${statusFields},daily_budget,lifetime_budget,campaign_id`, limit: 500 }),
    graphAll(`${act}/ads`, token, { fields: `${statusFields},adset_id,campaign_id`, limit: 500 }),
  ]);
  const until = localDate(-3, 0);
  const since = localDate(-3, Math.max(0, days - 1));
  const rows = await graphAll(`${act}/insights`, token, {
    level: 'ad', time_increment: 1, time_range: { since, until }, limit: 500,
    fields: 'date_start,campaign_id,adset_id,ad_id,spend,impressions,clicks,inline_link_clicks,actions',
  });

  const ent = db.prepare(`INSERT INTO entities (user_id, id, level, account_id, campaign_id, adset_id, name, status, effective_status, daily_budget, lifetime_budget, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET level = excluded.level, account_id = excluded.account_id, campaign_id = excluded.campaign_id,
      adset_id = excluded.adset_id, name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
      daily_budget = excluded.daily_budget, lifetime_budget = excluded.lifetime_budget, updated_at = excluded.updated_at`);
  const ins = db.prepare(`INSERT INTO insights (user_id, date, ad_id, adset_id, campaign_id, account_id, spend, impressions, clicks, link_clicks, lpv, ic, fb_purchases)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date, ad_id) DO UPDATE SET spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks,
      link_clicks = excluded.link_clicks, lpv = excluded.lpv, ic = excluded.ic, fb_purchases = excluded.fb_purchases`);
  const budget = (v) => (v ? intv(v) : null);

  await tx(async () => {
    for (const c of campaigns) await ent.run(userId, c.id, 'campaign', act, c.id, null, c.name, c.status, c.effective_status, budget(c.daily_budget), budget(c.lifetime_budget), now);
    for (const s of adsets) await ent.run(userId, s.id, 'adset', act, s.campaign_id, s.id, s.name, s.status, s.effective_status, budget(s.daily_budget), budget(s.lifetime_budget), now);
    for (const a of ads) await ent.run(userId, a.id, 'ad', act, a.campaign_id, a.adset_id, a.name, a.status, a.effective_status, null, null, now);
    await db.prepare('DELETE FROM insights WHERE user_id = ? AND account_id = ? AND date BETWEEN ? AND ?').run(userId, act, since, until);
    for (const r of rows) {
      await ins.run(userId, r.date_start, r.ad_id, r.adset_id, r.campaign_id, act, money(r.spend), intv(r.impressions), intv(r.clicks), intv(r.inline_link_clicks),
        action(r.actions, 'landing_page_view', 'omni_landing_page_view'),
        action(r.actions, 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout', 'omni_initiated_checkout'),
        action(r.actions, 'purchase', 'offsite_conversion.fb_pixel_purchase', 'omni_purchase'));
    }
    await db.prepare('UPDATE ad_accounts SET last_sync = ?, last_error = NULL WHERE user_id = ? AND id = ?').run(now, userId, act);
  });
  return { campaigns: campaigns.length, adsets: adsets.length, ads: ads.length, rows: rows.length };
}

const running = new Set();
async function syncUser(userId, days = 3) {
  if (running.has(userId)) return { skipped: true };
  running.add(userId);
  const results = [];
  try {
    const accounts = await db.prepare(`SELECT a.*, p.token FROM ad_accounts a JOIN meta_profiles p ON p.id = a.profile_id AND p.user_id=a.user_id
      WHERE a.user_id = ? AND a.enabled = 1 AND a.id NOT LIKE 'act_demo%'`).all(userId);
    for (const a of accounts) {
      try {
        results.push({ account: a.id, ...(await syncAccount(userId, a, a.token, days)) });
      } catch (e) {
        await db.prepare('UPDATE ad_accounts SET last_error = ? WHERE user_id = ? AND id = ?').run(e.message, userId, a.id);
        results.push({ account: a.id, error: e.message });
      }
    }
  } finally {
    running.delete(userId);
  }
  return { results };
}

async function tokenForEntity(userId, entityId) {
  return db.prepare(`SELECT e.*, p.token FROM entities e
    LEFT JOIN ad_accounts a ON a.user_id = e.user_id AND a.id = e.account_id
    LEFT JOIN meta_profiles p ON p.id = a.profile_id AND p.user_id=e.user_id
    WHERE e.user_id = ? AND e.id = ?`).get(userId, entityId);
}

// Liga/desliga campanha, conjunto ou anuncio
async function setStatus(userId, entityId, status) {
  const e = await tokenForEntity(userId, entityId);
  if (!e) throw new Error('Item não encontrado.');
  if (!['ACTIVE', 'PAUSED'].includes(status)) throw new Error('Status inválido.');
  if (!String(e.account_id).startsWith('act_demo')) {
    if (!e.token) throw new Error('Conta sem perfil do Meta conectado.');
    await graph(entityId, e.token, { status }, 'POST');
  }
  await db.prepare('UPDATE entities SET status = ?, effective_status = ? WHERE user_id = ? AND id = ?').run(status, status, userId, entityId);
}

// Altera o orcamento diario (em centavos)
async function setBudget(userId, entityId, dailyBudget) {
  const e = await tokenForEntity(userId, entityId);
  if (!e) throw new Error('Item não encontrado.');
  if (!e.daily_budget) throw new Error('Este item não usa orçamento diário (verifique se o orçamento está na campanha ou no conjunto).');
  if (!(dailyBudget > 0)) throw new Error('Orçamento inválido.');
  if (!String(e.account_id).startsWith('act_demo')) {
    if (!e.token) throw new Error('Conta sem perfil do Meta conectado.');
    await graph(entityId, e.token, { daily_budget: String(Math.round(dailyBudget)) }, 'POST');
  }
  await db.prepare('UPDATE entities SET daily_budget = ? WHERE user_id = ? AND id = ?').run(Math.round(dailyBudget), userId, entityId);
}

Object.assign(module.exports, { graph, fetchProfile, saveAccounts, syncUser, setStatus, setBudget, actId, API_VERSION });
