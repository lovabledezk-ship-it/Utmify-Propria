'use strict';
// Normaliza os webhooks de cada plataforma para um formato unico de pedido.

const PLATFORMS = {
  upgamer: 'UpGamer',
  kiwify: 'Kiwify',
  hotmart: 'Hotmart',
  eduzz: 'Eduzz',
  perfectpay: 'Perfect Pay',
  monetizze: 'Monetizze',
  braip: 'Braip',
  cakto: 'Cakto',
  ticto: 'Ticto',
  yampi: 'Yampi',
  greenn: 'Greenn',
  lastlink: 'Lastlink',
  pagtrust: 'PagTrust',
  generic: 'Outra plataforma (genérico)',
};

// ---------- helpers ----------
function get(obj, p) {
  return p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function pick(obj, ...paths) {
  for (const p of paths) {
    const v = get(obj, p);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}
// Busca recursiva por nome de chave (fallback para plataformas sem parser dedicado)
function deepFind(obj, re, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return undefined;
  for (const [k, v] of Object.entries(obj)) {
    if (re.test(k) && v !== null && v !== '' && typeof v !== 'object') return v;
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const r = deepFind(v, re, depth + 1);
      if (r !== undefined) return r;
    }
  }
  return undefined;
}
// Valor em reais (97, "97.00", "97,00", "1.297,90") -> centavos
function reaisToCents(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v).trim().replace(/[^\d.,-]/g, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
}
function intCents(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = parseInt(String(v).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : undefined;
}
function toISO(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'number' || /^\d{10,13}$/.test(String(v))) {
    const n = Number(v);
    return new Date(n < 1e12 ? n * 1000 : n).toISOString();
  }
  let s = String(v).trim();
  // "2026-10-20 14:33:10" sem fuso -> assume horario de Brasilia
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) s = s.replace(' ', 'T') + '-03:00';
  // "20/10/2026 14:33:10"
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (br) s = `${br[3]}-${br[2]}-${br[1]}T${br[4] || '00'}:${br[5] || '00'}:${br[6] || '00'}-03:00`;
  const d = new Date(s);
  return isNaN(d) ? undefined : d.toISOString();
}

function mapStatus(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/[ .-]+/g,'_');
  if (!s) return 'pending';
  if(/not_?(?:approved|authorized|authorised|paid|completed)|un(?:approved|authorized|authorised|paid)|incomplete|pre_?approved|pre_?authorized|partially_?paid|partial_?payment|inactive/.test(s))return 'pending';
  if (/unpaid|not.?paid|waiting|pending|awaiting|aguardando|pendente|processing/.test(s)) return 'pending';
  if (/charge.?back|chargedback|contestad|dispute|protest/.test(s)) return 'chargeback';
  if (/refund|reembols|devolvid|estorn/.test(s)) return 'refunded';
  if (/refus|recusad|reject|cancel|expired|expirad|fail|negad|declin|abandon/.test(s)) return 'refused';
  if (/(?:^|_)(?:paid|approved|aprovad[oa]|completed?|conclu[ií]d[oa]|pag[oa]|finalizad[oa]|succeeded)(?:$|_)/.test(s)) return 'approved';
  return 'pending';
}

function mapMethod(v) {
  const s = String(v ?? '').toLowerCase();
  if (/pix/.test(s)) return 'pix';
  if (/billet|boleto|bank_slip|ticket/.test(s)) return 'boleto';
  if (/card|cart|credit|credito|crédito/.test(s)) return 'credit_card';
  return 'other';
}

function utmsFrom(o) {
  return {
    utm_source: pick(o, 'utm_source', 'source'),
    utm_campaign: pick(o, 'utm_campaign', 'campaign'),
    utm_medium: pick(o, 'utm_medium', 'medium'),
    utm_content: pick(o, 'utm_content', 'content'),
    utm_term: pick(o, 'utm_term', 'term'),
    src: pick(o, 'src'),
    sck: pick(o, 'sck', 'xcod'),
  };
}

// ---------- parsers dedicados ----------
function kiwify(b) {
  const c = b.Commissions || {};
  const t = b.TrackingParameters || {};
  const p = b.Product || {};
  const cu = b.Customer || {};
  return {
    external_id: pick(b, 'order_id', 'order_ref'),
    status: mapStatus(b.order_status || b.webhook_event_type),
    payment_method: mapMethod(b.payment_method),
    amount: intCents(c.charge_amount) ?? intCents(c.product_base_price),
    gateway_fee: intCents(c.kiwify_fee),
    product_id: p.product_id,
    product_name: p.product_name,
    customer_name: cu.full_name || cu.first_name,
    customer_email: cu.email,
    customer_phone: cu.mobile,
    ...utmsFrom(t),
    created_at: toISO(b.created_at),
    approved_at: toISO(b.approved_date),
  };
}

function hotmart(b) {
  // Postback 2.0 (JSON)
  if (b.data && (b.event || b.data.purchase)) {
    const d = b.data;
    const pu = d.purchase || {};
    const origin = pu.origin || {};
    const market = (d.commissions || []).find((c) => String(c.source).toUpperCase() === 'MARKETPLACE');
    const status = /CHARGEBACK|PROTEST/.test(b.event) ? 'chargeback'
      : /REFUND/.test(b.event) ? 'refunded'
      : /CANCELED|EXPIRED/.test(b.event) ? 'refused'
      : /APPROVED|COMPLETE/.test(b.event) ? 'approved'
      : mapStatus(pu.status || b.event);
    return {
      external_id: pu.transaction,
      status,
      payment_method: mapMethod(get(pu, 'payment.type')),
      amount: reaisToCents(pick(pu, 'full_price.value', 'price.value')),
      gateway_fee: market ? reaisToCents(market.value) : undefined,
      product_id: get(d, 'product.id'),
      product_name: get(d, 'product.name'),
      customer_name: get(d, 'buyer.name'),
      customer_email: get(d, 'buyer.email'),
      customer_phone: pick(d, 'buyer.checkout_phone', 'buyer.phone'),
      ...decodeSck(origin.sck || origin.xcod),
      src: origin.src,
      sck: origin.sck || origin.xcod,
      created_at: toISO(pu.order_date),
      approved_at: toISO(pu.approved_date),
    };
  }
  // Postback 1.0 (form)
  return {
    external_id: b.transaction,
    status: mapStatus(b.status),
    payment_method: mapMethod(b.payment_type),
    amount: reaisToCents(b.full_price || b.price),
    product_id: b.prod,
    product_name: b.prod_name,
    customer_name: b.name,
    customer_email: b.email,
    customer_phone: b.phone_checkout_number || b.phone_number,
    ...decodeSck(b.sck || b.xcod),
    src: b.src,
    sck: b.sck || b.xcod,
    created_at: toISO(b.purchase_date),
    approved_at: toISO(b.confirmation_purchase_date),
  };
}

function eduzz(b) {
  // MyEduzz (novo formato JSON)
  if (b.event && b.data) {
    const d = b.data;
    const item = (d.items || [])[0] || {};
    const u = d.utm || d.tracker || {};
    return {
      external_id: d.id,
      status: mapStatus(d.status || b.event),
      payment_method: mapMethod(d.paymentMethod || d.payment_method),
      amount: reaisToCents(pick(d, 'paid.value', 'price.value', 'total.value')),
      product_id: item.productId || item.id,
      product_name: item.name,
      customer_name: get(d, 'buyer.name'),
      customer_email: get(d, 'buyer.email'),
      customer_phone: pick(d, 'buyer.cellphone', 'buyer.phone'),
      ...utmsFrom(u),
      created_at: toISO(d.createdAt),
      approved_at: toISO(d.paidAt),
    };
  }
  // Formato legado (form)
  const st = String(b.trans_status ?? b.edz_fat_status ?? '');
  const statusMap = { 1: 'pending', 3: 'approved', 4: 'refused', 6: 'pending', 7: 'refunded', 9: 'refused', 10: 'refused', 11: 'pending', 15: 'pending' };
  const pm = String(b.trans_paymentmethod ?? '');
  return {
    external_id: b.trans_cod || b.edz_fat_cod,
    status: statusMap[st] || mapStatus(st),
    payment_method: /^(1|13)$/.test(pm) ? 'boleto' : /^(53)$/.test(pm) ? 'pix' : mapMethod(b.trans_paymentmethod_name || pm || 'card'),
    amount: reaisToCents(b.trans_value || b.trans_paid),
    product_id: b.product_cod,
    product_name: b.product_name,
    customer_name: b.cus_name,
    customer_email: b.cus_email,
    customer_phone: b.cus_cel || b.cus_tel,
    ...utmsFrom(b),
    created_at: toISO(b.trans_createdate),
    approved_at: toISO(b.trans_paiddate),
  };
}

function perfectpay(b) {
  const statusMap = { 1: 'pending', 2: 'approved', 3: 'pending', 4: 'chargeback', 5: 'refused', 6: 'refused', 7: 'refunded', 8: 'approved', 9: 'chargeback', 10: 'approved', 11: 'refused', 12: 'pending', 13: 'refused', 16: 'pending' };
  const methodMap = { 1: 'credit_card', 2: 'boleto', 4: 'credit_card', 6: 'credit_card', 7: 'pix' };
  const m = b.metadata || {};
  return {
    external_id: b.code,
    status: statusMap[b.sale_status_enum] || mapStatus(b.sale_status_detail || b.sale_status_enum_key),
    payment_method: methodMap[b.payment_type_enum] || mapMethod(b.payment_type_enum_key || b.payment_type),
    amount: reaisToCents(b.sale_amount),
    product_id: get(b, 'product.code'),
    product_name: get(b, 'product.name'),
    customer_name: get(b, 'customer.full_name'),
    customer_email: get(b, 'customer.email'),
    customer_phone: [get(b, 'customer.phone_area_code'), get(b, 'customer.phone_number')].filter(Boolean).join('') || undefined,
    ...utmsFrom(m),
    created_at: toISO(b.date_created),
    approved_at: toISO(b.date_approved),
  };
}

// Plataformas sem parser dedicado: busca pelos nomes de campo mais comuns.
function generic(b) {
  const amountCents = deepFind(b, /^(amount_cents|price_in_cents|priceincents|total_cents|amount_in_cents)$/i);
  const amountReais = deepFind(b, /^(amount|total|total_price|price|value|valor|sale_amount|trans_value|paid_value|charge_amount)$/i);
  const feeCents = deepFind(b, /^(gateway_fee_cents|fee_cents|gatewayfeeincents)$/i);
  return {
    external_id: deepFind(b, /^(order_id|orderid|transaction|transaction_id|transaction_code|code|sale_id|id|trans_cod|purchase_id)$/i),
    status: mapStatus(deepFind(b, /^(status|order_status|sale_status|payment_status|trans_status|event|type)$/i)),
    payment_method: mapMethod(deepFind(b, /^(payment_method|paymentmethod|payment_type|method|forma_pagamento|paymenttype)$/i)),
    amount: amountCents !== undefined ? intCents(amountCents) : reaisToCents(amountReais),
    gateway_fee: feeCents !== undefined ? intCents(feeCents) : undefined,
    product_id: deepFind(b, /^(product_id|productid|product_code|prod|product_cod)$/i),
    product_name: deepFind(b, /^(product_name|productname|prod_name|offer_name|product_title|plan_name)$/i)
      || (typeof b.product === 'object' ? (b.product.name || b.product.title) : undefined),
    customer_name: deepFind(b, /^(customer_name|full_name|buyer_name|name|cus_name|client_name)$/i),
    customer_email: deepFind(b, /^(email|customer_email|buyer_email|cus_email)$/i),
    customer_phone: deepFind(b, /^(phone|mobile|cellphone|phone_number|customer_phone|cus_cel|whatsapp)$/i),
    utm_source: deepFind(b, /^utm_?source$/i),
    utm_campaign: deepFind(b, /^utm_?campaign$/i),
    utm_medium: deepFind(b, /^utm_?medium$/i),
    utm_content: deepFind(b, /^utm_?content$/i),
    utm_term: deepFind(b, /^utm_?term$/i),
    src: deepFind(b, /^src$/i),
    sck: deepFind(b, /^(sck|xcod)$/i),
    created_at: toISO(deepFind(b, /^(created_at|createdat|order_date|date_created|sale_date|created|data_pedido)$/i)),
    approved_at: toISO(deepFind(b, /^(approved_at|approved_date|paid_at|paidat|date_approved|data_aprovacao)$/i)),
  };
}

// Formato da API propria (POST /api/v1/orders)
function api(b) {
  const t = b.tracking || b.utms || {};
  return {
    external_id: b.order_id,
    status: mapStatus(b.status),
    payment_method: mapMethod(b.payment_method),
    amount: b.amount_cents !== undefined ? intCents(b.amount_cents) : reaisToCents(b.amount),
    gateway_fee: b.gateway_fee_cents !== undefined ? intCents(b.gateway_fee_cents) : reaisToCents(b.gateway_fee),
    product_id: b.product_id,
    product_name: b.product_name,
    customer_name: get(b, 'customer.name') || b.customer_name,
    customer_email: get(b, 'customer.email') || b.customer_email,
    customer_phone: get(b, 'customer.phone') || b.customer_phone,
    ...utmsFrom({ ...b, ...t }),
    created_at: toISO(b.created_at),
    approved_at: toISO(b.approved_at),
  };
}

// O script de UTMs envia para Hotmart um sck compacto: source|campaignId|adsetId|adId
function decodeSck(sck) {
  if (!sck) return {};
  const parts = String(sck).split(/\||::|__/);
  if (parts.length >= 4 && parts.slice(1, 4).every((p) => /^\d{5,}$/.test(p) || p === '')) {
    return { utm_source: parts[0] || undefined, utm_campaign: parts[1] ? `|${parts[1]}` : undefined, utm_medium: parts[2] ? `|${parts[2]}` : undefined, utm_content: parts[3] ? `|${parts[3]}` : undefined };
  }
  return {};
}

const PARSERS = { kiwify, hotmart, eduzz, perfectpay, api };

function normalizeOrder(platform, body) {
  const fn = PARSERS[platform] || generic;
  let o = fn(body || {});
  // Completa campos que o parser dedicado nao achou com a busca generica
  if (fn !== generic) {
    const g = generic(body || {});
    for (const k of Object.keys(g)) if (o[k] === undefined || o[k] === null || o[k] === '') o[k] = g[k];
  }
  if (o.external_id !== undefined) o.external_id = String(o.external_id);
  return o;
}

// "Nome da campanha|1202345678901" -> "1202345678901"
function extractId(v) {
  if (!v) return null;
  const s = String(v).trim();
  const m = s.match(/(?:^|\|)\s*(\d{6,})\s*$/);
  return m ? m[1] : null;
}
function extractName(v) {
  if (!v) return null;
  const s = String(v).trim();
  const i = s.lastIndexOf('|');
  return (i >= 0 ? s.slice(0, i) : s).trim() || null;
}

module.exports = { PLATFORMS, normalizeOrder, extractId, extractName, mapStatus, mapMethod };
