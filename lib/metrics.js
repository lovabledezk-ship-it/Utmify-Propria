'use strict';
// Calculo de todas as metricas do dashboard e da tela de campanhas.
const { db, getSettings } = require('./db');
const { extractName } = require('./parsers');

async function ctx(userId, from, to, options={}) {
  const [s,productRows]=await Promise.all([getSettings(userId),options.products===false?Promise.resolve([]):db.prepare('SELECT name, cost FROM products WHERE user_id = ?').all(userId)]);
  const off = Number.isFinite(Number(s.tz_offset)) ? Number(s.tz_offset) : -3;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const startISO = new Date(Date.UTC(fy, fm - 1, fd) - off * 3600e3).toISOString();
  const endISO = new Date(Date.UTC(ty, tm - 1, td + 1) - off * 3600e3).toISOString();
  let fees = {};
  try { fees = JSON.parse(s.gateway_fees || '{}'); } catch { /* ignora */ }
  const costs = Object.fromEntries(productRows.map((r) => [r.name, r.cost]));
  return {
    s, off, from, to, startISO, endISO, fees, costs,
    taxPct: Number(s.tax_pct) || 0,
    adTaxPct: Number(s.ad_tax_pct) || 0,
    local: (iso) => new Date(Date.parse(iso) + off * 3600e3),
  };
}

function feeOf(c, o) {
  if (o.gateway_fee != null) return o.gateway_fee;
  const f = c.fees[o.platform] || {};
  return Math.round(o.amount * (Number(f.pct) || 0) / 100 + (Number(f.fixed) || 0) * 100);
}

async function loadEntities(userId) {
  const rows = await db.prepare('SELECT id, level, account_id, campaign_id, adset_id, name, status, effective_status, daily_budget, lifetime_budget FROM entities WHERE user_id = ?').all(userId);
  const byId = new Map();
  const byName = { campaign: new Map(), adset: new Map(), ad: new Map() };
  for (const e of rows) {
    byId.set(e.id, e);
    if(e.name&&byName[e.level]){const key=e.name.trim().toLowerCase();const map=byName[e.level];map.set(key,map.has(key)?null:e);}
  }
  return { rows, byId, byName };
}

// Descobre conta/campanha/conjunto/anuncio de um pedido (por ID nas UTMs, ou pelo nome como fallback)
function attribute(o, ents) {
  let ad = o.ad_id, adset = o.adset_id, campaign = o.campaign_id;
  const byNm = (lvl, v) => { const n = extractName(v); return n ? ents.byName[lvl].get(n.toLowerCase())?.id : undefined; };
  if (!ad && o.utm_content) ad = byNm('ad', o.utm_content);
  if (!adset && o.utm_medium) adset = byNm('adset', o.utm_medium);
  if (!campaign && o.utm_campaign) campaign = byNm('campaign', o.utm_campaign);
  const ea=ad&&ents.byId.get(ad),es=adset&&ents.byId.get(adset),ec=campaign&&ents.byId.get(campaign);
  const empty={account:null,campaign:null,adset:null,ad:null};
  if(ea&&ea.level!=='ad'||es&&es.level!=='adset'||ec&&ec.level!=='campaign')return empty;
  if(ea&&(adset&&ea.adset_id&&adset!==ea.adset_id||campaign&&ea.campaign_id&&campaign!==ea.campaign_id))return empty;
  if(es&&campaign&&es.campaign_id&&campaign!==es.campaign_id)return empty;
  const accountIds=new Set([ea?.account_id,es?.account_id,ec?.account_id].filter(Boolean));
  if(accountIds.size>1)return empty;
  if(ea){adset=adset||ea.adset_id;campaign=campaign||ea.campaign_id;}
  if(es)campaign=campaign||es.campaign_id;
  const eSet=adset&&ents.byId.get(adset),eCamp=campaign&&ents.byId.get(campaign);
  const account=eCamp?.account_id||eSet?.account_id||ea?.account_id||null;
  return {account,campaign:campaign||null,adset:adset||null,ad:ad||null};
}

async function loadOrders(userId, c, ents, account) {
  const rows = await db.prepare('SELECT platform,status,payment_method,amount,gateway_fee,product_name,utm_source,utm_campaign,utm_medium,utm_content,campaign_id,adset_id,ad_id,created_at FROM orders WHERE user_id = ? AND created_at >= ? AND created_at < ?').all(userId, c.startISO, c.endISO);
  const out = [];
  for (const o of rows) {
    o.attr = attribute(o, ents);
    if (account && account !== 'all' && o.attr.account !== account) continue;
    o.fee = feeOf(c, o);
    o.net = o.amount - o.fee;
    o.tax = Math.round(o.amount * c.taxPct / 100);
    o.cost = c.costs[o.product_name] || 0;
    out.push(o);
  }
  return out;
}

async function loadInsights(userId, c, account) {
  const params = [userId, c.from, c.to];
  let where = 'user_id = ? AND date BETWEEN ? AND ?';
  if (account && account !== 'all') { where += ' AND account_id = ?'; params.push(account); }
  else where += ` AND account_id IN (SELECT id FROM ad_accounts WHERE user_id = ${Number(userId)} AND enabled = 1)`;
  return db.prepare(`SELECT * FROM insights WHERE ${where}`).all(...params);
}

const div = (a, b) => (b ? a / b : null);

async function dashboard(userId, { from, to, account }) {
  const [c,ents,ins,expenseRow]=await Promise.all([ctx(userId,from,to),loadEntities(userId),loadInsights(userId,{from,to},account),db.prepare('SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE user_id = ? AND date BETWEEN ? AND ?').get(userId,from,to)]);
  const orders=await loadOrders(userId,c,ents,account);

  const k = {
    revenue_gross: 0, revenue_net: 0, gateway_fees: 0, taxes: 0, product_costs: 0, approved_count: 0,
    pending_amount: 0, pending_count: 0, refunded_amount: 0, refunded_count: 0, chargeback_amount: 0, chargeback_count: 0,
    refused_count: 0, total_count: orders.length,
    spend_raw: 0, impressions: 0, clicks: 0, link_clicks: 0, lpv: 0, ic: 0, fb_purchases: 0,
  };
  const methods = {};
  const products = new Map();
  const sources = new Map();
  const hourly = Array.from({ length: 24 }, () => ({ count: 0, revenue: 0 }));
  const daily = new Map();
  const dayKey = (d) => d.toISOString().slice(0, 10);
  for (let d = new Date(from + 'T00:00:00Z'); dayKey(d) <= to; d = new Date(d.getTime() + 86400e3)) daily.set(dayKey(d), { revenue: 0, spend: 0, profit: 0, sales: 0 });

  for (const o of orders) {
    const m = (methods[o.payment_method] ||= { total_count: 0, approved_count: 0, approved_amount: 0 });
    m.total_count++;
    if (o.status === 'approved') {
      k.approved_count++; k.revenue_gross += o.amount; k.revenue_net += o.net; k.gateway_fees += o.fee; k.taxes += o.tax; k.product_costs += o.cost;
      m.approved_count++; m.approved_amount += o.net;
      const p = products.get(o.product_name) || { name: o.product_name, count: 0, revenue: 0 };
      p.count++; p.revenue += o.net; products.set(o.product_name, p);
      const srcName = o.utm_source || (o.attr.campaign ? 'FB' : 'Sem origem');
      const s = sources.get(srcName) || { name: srcName, count: 0, revenue: 0 };
      s.count++; s.revenue += o.net; sources.set(srcName, s);
      const ld = c.local(o.created_at);
      const h = hourly[ld.getUTCHours()]; h.count++; h.revenue += o.net;
      const dd = daily.get(dayKey(ld));
      if (dd) { dd.revenue += o.net; dd.sales++; dd.profit += o.net - o.tax - o.cost; }
    } else if (o.status === 'pending') { k.pending_count++; k.pending_amount += o.amount; }
    else if (o.status === 'refunded') { k.refunded_count++; k.refunded_amount += o.amount; }
    else if (o.status === 'chargeback') { k.chargeback_count++; k.chargeback_amount += o.amount; }
    else if (o.status === 'refused') k.refused_count++;
  }
  for (const r of ins) {
    k.spend_raw += r.spend; k.impressions += r.impressions; k.clicks += r.clicks; k.link_clicks += r.link_clicks; k.lpv += r.lpv; k.ic += r.ic; k.fb_purchases += r.fb_purchases;
    const dd = daily.get(r.date);
    if (dd) { const sp = Math.round(r.spend * (1 + c.adTaxPct / 100)); dd.spend += sp; dd.profit -= sp; }
  }
  const expenses = expenseRow.t;
  const spend = Math.round(k.spend_raw * (1 + c.adTaxPct / 100));
  const profit = k.revenue_net - spend - k.taxes - k.product_costs - expenses;
  const finished = k.approved_count + k.refunded_count + k.chargeback_count;

  for (const m of Object.values(methods)) m.rate = div(m.approved_count, m.total_count);

  return {
    cards: {
      ...k, spend, ad_taxes: spend - k.spend_raw, expenses, profit,
      roas: div(k.revenue_net, spend),
      margin: div(profit, k.revenue_net),
      roi: div(profit, spend + k.product_costs + expenses),
      cpa: div(spend, k.approved_count),
      ticket: div(k.revenue_gross, k.approved_count),
      refund_rate: div(k.refunded_count, finished),
      chargeback_rate: div(k.chargeback_count, finished),
      approval_rate: div(k.approved_count, k.total_count),
      ctr: div(k.link_clicks, k.impressions),
      cpc: div(spend, k.link_clicks),
      cpm: div(spend * 1000, k.impressions),
      cpi: div(spend, k.ic),
      conv_rate: div(k.approved_count, k.ic),
    },
    methods,
    products: [...products.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    sources: [...sources.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    hourly,
    daily: [...daily.entries()].map(([date, v]) => ({ date, ...v })),
    funnel: { impressions: k.impressions, link_clicks: k.link_clicks, lpv: k.lpv, ic: k.ic, sales: k.approved_count },
  };
}

// Tabela de campanhas, no estilo do Gerenciador de Anuncios
async function campaigns(userId, { from, to, account, level = 'campaign', parents = [] }) {
  const [c,ents,ins,accounts]=await Promise.all([ctx(userId,from,to),loadEntities(userId),loadInsights(userId,{from,to},account),db.prepare('SELECT id, name, currency, enabled, last_sync, last_error FROM ad_accounts WHERE user_id = ? AND enabled = 1').all(userId)]);
  const orders=await loadOrders(userId,c,ents,account);

  const keyOf = { account: 'account_id', campaign: 'campaign_id', adset: 'adset_id', ad: 'ad_id' }[level];
  const attrKey = { account: 'account', campaign: 'campaign', adset: 'adset', ad: 'ad' }[level];
  const parentSet = new Set(parents);
  const parentOk = (e) => {
    if (!parentSet.size) return true;
    if (level === 'campaign') return parentSet.has(e.account_id);
    return parentSet.has(e.campaign_id) || parentSet.has(e.adset_id) || parentSet.has(e.account_id);
  };

  const rows = new Map();
  const blank = (base) => ({
    ...base, spend_raw: 0, impressions: 0, clicks: 0, link_clicks: 0, lpv: 0, ic: 0, fb_purchases: 0,
    sales: 0, pending: 0, refunded: 0, gross: 0, revenue: 0, taxes: 0, costs: 0,
  });
  const ensure = (id) => {
    if (rows.has(id)) return rows.get(id);
    let base;
    if (level === 'account') {
      const a = accounts.find((x) => x.id === id);
      if (!a) return null;
      base = { id, name: a.name, level, account_id: id, status: 'ACTIVE', effective_status: 'ACTIVE', last_sync: a.last_sync, last_error: a.last_error };
    } else {
      const e = ents.byId.get(id);
      if (!e || e.level !== level || !parentOk(e)) return null;
      if (account && account !== 'all' && e.account_id !== account) return null;
      base = { ...e };
      if (level !== 'campaign') base.campaign_name = ents.byId.get(e.campaign_id)?.name;
      if (level === 'ad') base.adset_name = ents.byId.get(e.adset_id)?.name;
    }
    const r = blank(base);
    rows.set(id, r);
    return r;
  };

  // Itens ativos aparecem mesmo sem gasto no periodo
  if (level === 'account') accounts.forEach((a) => { if (!account || account === 'all' || a.id === account) ensure(a.id); });
  else for (const e of ents.rows) if (e.level === level && e.effective_status === 'ACTIVE') ensure(e.id);

  for (const i of ins) {
    const r = ensure(i[keyOf]);
    if (!r) continue;
    r.spend_raw += i.spend; r.impressions += i.impressions; r.clicks += i.clicks; r.link_clicks += i.link_clicks; r.lpv += i.lpv; r.ic += i.ic; r.fb_purchases += i.fb_purchases;
  }

  const unattributed = { sales: 0, revenue: 0, pending: 0 };
  for (const o of orders) {
    const id = o.attr[attrKey];
    const r = id ? ensure(id) : null;
    if (!r) {
      if (!parentSet.size) {
        if (o.status === 'approved') { unattributed.sales++; unattributed.revenue += o.net; }
        else if (o.status === 'pending') unattributed.pending++;
      }
      continue;
    }
    if (o.status === 'approved') { r.sales++; r.gross += o.amount; r.revenue += o.net; r.taxes += o.tax; r.costs += o.cost; }
    else if (o.status === 'pending') r.pending++;
    else if (o.status === 'refunded' || o.status === 'chargeback') r.refunded++;
  }

  const finish = (r) => {
    r.spend = Math.round(r.spend_raw * (1 + c.adTaxPct / 100));
    r.profit = r.revenue - r.spend - r.taxes - r.costs;
    r.roas = div(r.revenue, r.spend);
    r.cpa = div(r.spend, r.sales);
    r.margin = div(r.profit, r.revenue);
    r.roi = div(r.profit, r.spend + r.costs);
    r.ctr = div(r.link_clicks, r.impressions);
    r.cpc = div(r.spend, r.link_clicks);
    r.cpm = div(r.spend * 1000, r.impressions);
    r.cpi = div(r.spend, r.ic);
    r.ic_rate = div(r.ic, r.lpv || r.link_clicks);
    r.conv_rate = div(r.sales, r.ic);
    return r;
  };
  const list = [...rows.values()].map(finish).sort((a, b) => b.spend - a.spend || b.revenue - a.revenue);
  const total = finish(list.reduce((t, r) => {
    for (const f of ['spend_raw', 'impressions', 'clicks', 'link_clicks', 'lpv', 'ic', 'fb_purchases', 'sales', 'pending', 'refunded', 'gross', 'revenue', 'taxes', 'costs']) t[f] += r[f];
    return t;
  }, blank({ id: 'total', name: 'Total' })));

  return { level, rows: list, total, unattributed };
}

module.exports = { dashboard, campaigns, attribute, loadEntities, ctx, feeOf };
