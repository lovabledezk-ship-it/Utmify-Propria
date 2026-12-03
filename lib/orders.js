'use strict';
const crypto = require('node:crypto');
const { db, getSettings, tx, lock } = require('./db');
const { extractId } = require('./parsers');
const { GRAPH } = require('./meta');

const STATUS_RANK = { pending: 0, refused: 1, approved: 2, refunded: 3, chargeback: 3 };

// Insere ou atualiza o pedido. Retorna { order, becameApproved }.
async function upsertOrder(userId, platform, o, integrationId = null, raw = null) {
  return tx(async () => {
  await lock('order:'+JSON.stringify([userId,platform,o.external_id]));
  if (!o.external_id) throw new Error('Pedido sem identificador (order_id/transaction).');
  const now = new Date().toISOString();
  const existing = await db.prepare('SELECT * FROM orders WHERE user_id = ? AND platform = ? AND external_id = ?').get(userId, platform, o.external_id);

  const ids = {
    campaign_id: extractId(o.utm_campaign),
    adset_id: extractId(o.utm_medium),
    ad_id: extractId(o.utm_content),
  };

  if (!existing) {
    const row = {
      user_id: userId, integration_id: integrationId, platform, external_id: o.external_id,
      status: o.status || 'pending', payment_method: o.payment_method || 'other', amount: o.amount || 0,
      gateway_fee: o.gateway_fee ?? null, product_id: o.product_id != null ? String(o.product_id) : null,
      product_name: o.product_name || 'Produto sem nome', customer_name: o.customer_name || null,
      customer_email: o.customer_email || null, customer_phone: o.customer_phone ? String(o.customer_phone) : null,
      utm_source: o.utm_source || null, utm_campaign: o.utm_campaign || null, utm_medium: o.utm_medium || null,
      utm_content: o.utm_content || null, utm_term: o.utm_term || null, src: o.src || null, sck: o.sck || null,
      ...ids,
      created_at: o.created_at || now,
      approved_at: o.status === 'approved' ? (o.approved_at || now) : null,
      refunded_at: (o.status === 'refunded' || o.status === 'chargeback') ? now : null,
      updated_at: now, raw: raw ? JSON.stringify(raw).slice(0, 20000) : null,
    };
    const cols = Object.keys(row);
    await db.prepare(`INSERT INTO orders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]));
    const order = await db.prepare('SELECT * FROM orders WHERE user_id = ? AND platform = ? AND external_id = ?').get(userId, platform, o.external_id);
    return { order, becameApproved: order.status === 'approved' };
  }

  // Nao deixa um evento atrasado (ex.: "aguardando pagamento") rebaixar um pedido ja aprovado
  let status = existing.status;
  if (o.status && (STATUS_RANK[o.status] >= STATUS_RANK[existing.status] || existing.status === 'pending')) status = o.status;

  const upd = {
    status,
    payment_method: o.payment_method && o.payment_method !== 'other' ? o.payment_method : existing.payment_method,
    amount: o.amount || existing.amount,
    gateway_fee: o.gateway_fee ?? existing.gateway_fee,
    product_name: o.product_name || existing.product_name,
    customer_name: o.customer_name || existing.customer_name,
    customer_email: o.customer_email || existing.customer_email,
    customer_phone: o.customer_phone ? String(o.customer_phone) : existing.customer_phone,
    utm_source: existing.utm_source || o.utm_source || null,
    utm_campaign: existing.utm_campaign || o.utm_campaign || null,
    utm_medium: existing.utm_medium || o.utm_medium || null,
    utm_content: existing.utm_content || o.utm_content || null,
    utm_term: existing.utm_term || o.utm_term || null,
    campaign_id: existing.campaign_id || ids.campaign_id,
    adset_id: existing.adset_id || ids.adset_id,
    ad_id: existing.ad_id || ids.ad_id,
    approved_at: status === 'approved' && !existing.approved_at ? (o.approved_at || now) : existing.approved_at,
    refunded_at: (status === 'refunded' || status === 'chargeback') && !existing.refunded_at ? now : existing.refunded_at,
    updated_at: now,
  };
  const cols = Object.keys(upd);
  await db.prepare(`UPDATE orders SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => upd[c]), existing.id);
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').get(existing.id);
  return { order, becameApproved: existing.status !== 'approved' && order.status === 'approved' };
  });
}

// ---------- API de Conversoes (CAPI) ----------
const sha = (v) => crypto.createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex');

async function sendPurchaseToCapi(userId, order) {
  const s = await getSettings(userId);
  if (s.capi_enabled !== '1' || !s.pixel_id || !s.capi_token) return;
  const user_data = {};
  if (order.customer_email) user_data.em = [sha(order.customer_email)];
  if (order.customer_phone) {
    let ph = String(order.customer_phone).replace(/\D/g, '');
    if (ph.length <= 11) ph = '55' + ph;
    user_data.ph = [sha(ph)];
  }
  if (order.customer_name) {
    const [fn, ...rest] = order.customer_name.trim().split(/\s+/);
    user_data.fn = [sha(fn)];
    if (rest.length) user_data.ln = [sha(rest[rest.length - 1])];
  }
  user_data.external_id = [sha(order.customer_email || order.external_id)];
  user_data.country = [sha('br')];

  const body = {
    data: [{
      event_name: 'Purchase',
      event_time: Math.floor(Date.parse(order.approved_at || order.created_at) / 1000),
      event_id: `${order.platform}_${order.external_id}`,
      action_source: 'website',
      user_data,
      custom_data: { currency: s.currency || 'BRL', value: order.amount / 100, content_name: order.product_name, content_ids: [order.product_id || order.product_name] },
    }],
    access_token: s.capi_token,
  };
  let status;
  try {
    const r = await fetch(`${GRAPH}/${encodeURIComponent(s.pixel_id)}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000), redirect:'error',
    });
    const j = await r.json().catch(() => ({}));
    status = r.ok ? `enviado (${j.events_received ?? 1})` : `erro: ${j.error?.message || r.status}`;
  } catch (e) {
    status = `erro: ${e.message}`;
  }
  await db.prepare('UPDATE orders SET capi_status = ? WHERE id = ?').run(status, order.id);
}

module.exports = { upsertOrder, sendPurchaseToCapi };
