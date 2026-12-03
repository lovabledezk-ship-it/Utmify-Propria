'use strict';
const postgres = require('postgres');
const { AsyncLocalStorage } = require('node:async_hooks');
const scope = new AsyncLocalStorage();
let pool;
const names = 'users|sessions|settings|meta_profiles|ad_accounts|entities|insights|integrations|orders|products|expenses|login_limits';
function client() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw Object.assign(new Error('Banco ainda não configurado.'), {status:503});
    pool = postgres(process.env.DATABASE_URL, {
      max: 2, prepare: false, ssl: 'require', connect_timeout: 5, idle_timeout: 15, max_lifetime: 120,
      types: { integer64: { to:20, from:[20,1700], serialize: String, parse: value => {
        const n = Number(value); if (!Number.isSafeInteger(n)) throw new Error('Valor fora do limite seguro'); return n;
      } } },
    });
  }
  return scope.getStore() || pool;
}
function compile(query) {
  let i=0;
  return query.replace(new RegExp('\\b(FROM|JOIN|INTO|UPDATE|TABLE)\\s+(' + names + ')\\b','gi'), '$1 trackfy.$2')
    .replace(/\?/g, () => '$' + (++i));
}
function query(text, params=[]) {
  return client().unsafe(compile(text), params.map(v => v === undefined ? null : v));
}
// Bound read latency, including time spent waiting for a pooled connection.
async function read(text,params){
  const q=query(text,params);
  let timer;
  try{
    return await Promise.race([q,new Promise((_,reject)=>{
      timer=setTimeout(()=>{
        try{Promise.resolve(q.cancel()).catch(()=>{});}catch{}
        reject(Object.assign(Error('Banco demorou a responder. Tente novamente.'),{status:503,code:'READ_TIMEOUT'}));
      },8000);
      timer.unref?.();
    })]);
  }finally{clearTimeout(timer);}
}
const db = {
  prepare(text) {
    return {
      async all(...params) { return Array.from(await read(text, params)); },
      async get(...params) { return (await read(text, params))[0]; },
      async run(...params) {
        const withId = /^\s*INSERT\s+INTO\s+(users|meta_profiles)\s*\(/i.test(text);
        const rows = await query(text + (withId ? ' RETURNING id' : ''), params);
        return {changes:rows.count, lastInsertRowid:rows[0]?.id};
      }
    };
  },
  async bulk(table, columns, rows) {
    if (!new RegExp('^(?:'+names+')$').test(table) || !columns.every(k => /^[a-z_]+$/.test(k))) throw new Error('Invalid bulk');
    for (let i=0;i<rows.length;i+=150) {
      const chunk = rows.slice(i,i+150);
      const values = chunk.map(row => '(' + row.map(() => '?').join(',') + ')').join(',');
      await query('INSERT INTO '+table+' ('+columns.join(',')+') VALUES '+values,chunk.flat());
    }
  }
};
async function tx(fn) {
  if (scope.getStore()) return fn();
  return client().begin(connection => scope.run(connection,fn));
}
async function lock(key) {
  if (!scope.getStore()) throw new Error('Lock outside transaction');
  await query('SELECT pg_advisory_xact_lock(hashtextextended(?,0))',[String(key)]);
}
const DEFAULT_SETTINGS = {
  tax_pct: '0',            // imposto sobre faturamento bruto (%)
  ad_tax_pct: '0',         // imposto cobrado sobre o gasto em anuncios (%)
  tz_offset: '-3',         // fuso horario (Brasilia)
  public_url: '',          // URL publica usada nos links de webhook
  currency: 'BRL',
  auto_sync: '1',
  capi_enabled: '0',
  capi_mode: '',
  capi_account_id: '',
  capi_profile_id: '',
  capi_include_unattributed: '0',
  capi_manual_pixel_id: '',
  pixel_id: '',
  capi_token: '',
  gateway_fees: '{"upgamer":{"pct":4,"fixed":0.8}}',      // { plataforma: { pct, fixed } } quando o webhook nao informa a taxa
};
async function getSettings(userId) {
  const rows = await db.prepare('SELECT key, value FROM settings WHERE user_id = ?').all(userId);
  const out = {...DEFAULT_SETTINGS};
  for (const r of rows) if (Object.hasOwn(DEFAULT_SETTINGS,r.key)) out[r.key]=r.value;
  return out;
}
async function setSetting(userId,key,value) {
  await db.prepare('INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(userId,key,value==null?null:String(value));
}
module.exports = {db,tx,lock,getSettings,setSetting,DEFAULT_SETTINGS,compile};
