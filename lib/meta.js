'use strict';
// Integracao com a Marketing API do Meta (Facebook Ads).
const { db, tx } = require('./db');
const crypto=require('node:crypto');
const AUTO_INTERVAL_MS=15*60000, MANUAL_INTERVAL_MS=60000;

const API_VERSION = process.env.META_API_VERSION || 'v23.0';
const GRAPH = `https://graph.facebook.com/${API_VERSION}`;
module.exports.GRAPH = GRAPH;

async function graph(path, token, params = {}, method = 'GET', deadline = null) {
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
  const remaining=deadline?deadline-Date.now():15000;
  if(remaining<=0)throw Object.assign(new Error('Tempo limite de sincronização.'),{code:'SYNC_TIMEOUT'});
  const r = await fetch(url, { method, body, signal: AbortSignal.timeout(Math.max(1,Math.min(15000,remaining))), redirect:'error' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = new Error(j.error?.error_user_msg || j.error?.message || `Erro ${r.status} na API do Meta`);
    e.code = j.error?.code;
    throw e;
  }
  return j;
}

async function graphAll(path, token, params, deadline=null) {
  const out = [];
  let j = await graph(path, token, params,'GET',deadline);
  out.push(...(j.data || []));
  let guard = 0;
  while (j.paging?.next && guard++ < 200) {
    j = await graph(j.paging.next, token,{},'GET',deadline);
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
// Reduce round trips inside the transaction. Preserve last-write-wins for
// repeated IDs returned across Meta pages and keep parameters bound.
async function upsertBatches(sql,rows,keyOf){
 const unique=[...new Map(rows.map(row=>[keyOf(row),row])).values()];
 const marker=/VALUES\s*\((?:\s*\?\s*,?)+\)/i;
 if(!marker.test(sql))throw Error('Invalid batch insert');
 for(let i=0;i<unique.length;i+=100){
  const chunk=unique.slice(i,i+100),values=chunk.map(r=>'('+r.map(()=>'?').join(',')+')').join(',');
  await db.prepare(sql.replace(marker,'VALUES '+values)).run(...chunk.flat());
 }
}
async function syncAccount(userId, account, token, days = 3, leaseId, deadline) {
  const act = actId(account.id);
  const now = new Date().toISOString();
  const statusFields = 'id,name,status,effective_status';
  const [campaigns, adsets, ads] = await Promise.all([
    graphAll(`${act}/campaigns`, token, { fields: `${statusFields},daily_budget,lifetime_budget`, limit: 500 },deadline),
    graphAll(`${act}/adsets`, token, { fields: `${statusFields},daily_budget,lifetime_budget,campaign_id`, limit: 500 },deadline),
    graphAll(`${act}/ads`, token, { fields: `${statusFields},adset_id,campaign_id`, limit: 500 },deadline),
  ]);
  const until = accountLocalDate(account.timezone,0);
  const since = accountLocalDate(account.timezone,Math.max(0,days-1));
  const rows = await graphAll(`${act}/insights`, token, {
    level: 'ad', time_increment: 1, time_range: { since, until }, limit: 500,
    fields: 'date_start,campaign_id,adset_id,ad_id,spend,impressions,clicks,inline_link_clicks,actions',
  },deadline);
  if(Date.now()>deadline)throw Object.assign(new Error('Tempo limite de sincronização.'),{code:'SYNC_TIMEOUT'});

  const ent = `INSERT INTO entities (user_id, id, level, account_id, campaign_id, adset_id, name, status, effective_status, daily_budget, lifetime_budget, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET level = excluded.level, account_id = excluded.account_id, campaign_id = excluded.campaign_id,
      adset_id = excluded.adset_id, name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
      daily_budget = excluded.daily_budget, lifetime_budget = excluded.lifetime_budget, updated_at = excluded.updated_at`;
  const ins = `INSERT INTO insights (user_id, date, ad_id, adset_id, campaign_id, account_id, spend, impressions, clicks, link_clicks, lpv, ic, fb_purchases)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date, ad_id) DO UPDATE SET spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks,
      link_clicks = excluded.link_clicks, lpv = excluded.lpv, ic = excluded.ic, fb_purchases = excluded.fb_purchases`;
  const budget = (v) => (v ? intv(v) : null);

  await tx(async () => {
    const current=await db.prepare('SELECT a.enabled,a.profile_id,a.sync_lease_id,p.token FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.id=? FOR UPDATE OF a').get(userId,act);
    if(!current||!current.enabled||current.profile_id!==account.profile_id||current.sync_lease_id!==leaseId||current.token!==token)throw Object.assign(new Error('Conexão alterada durante a sincronização.'),{code:'SYNC_CHANGED'});
    const entityRows=[
      ...campaigns.map(c=>[userId,c.id,'campaign',act,c.id,null,c.name,c.status,c.effective_status,budget(c.daily_budget),budget(c.lifetime_budget),now]),
      ...adsets.map(a=>[userId,a.id,'adset',act,a.campaign_id,a.id,a.name,a.status,a.effective_status,budget(a.daily_budget),budget(a.lifetime_budget),now]),
      ...ads.map(a=>[userId,a.id,'ad',act,a.campaign_id,a.adset_id,a.name,a.status,a.effective_status,null,null,now])
    ];
    await upsertBatches(ent,entityRows,r=>String(r[1]));
    await db.prepare('DELETE FROM insights WHERE user_id = ? AND account_id = ? AND date BETWEEN ? AND ?').run(userId, act, since, until);
    const insightRows=rows.map(r=>[userId,r.date_start,r.ad_id,r.adset_id,r.campaign_id,act,money(r.spend),intv(r.impressions),intv(r.clicks),intv(r.inline_link_clicks),
      action(r.actions,'landing_page_view','omni_landing_page_view'),
      action(r.actions,'initiate_checkout','offsite_conversion.fb_pixel_initiate_checkout','omni_initiated_checkout'),
      action(r.actions,'purchase','offsite_conversion.fb_pixel_purchase','omni_purchase')]);
    await upsertBatches(ins,insightRows,r=>JSON.stringify([r[1],r[2]]));
    await db.prepare('UPDATE ad_accounts SET last_sync = ?, last_error = NULL WHERE user_id = ? AND id = ?').run(now, userId, act);
  });
  return { campaigns: campaigns.length, adsets: adsets.length, ads: ads.length, rows: rows.length };
}

function accountLocalDate(zone,daysAgo=0,now=Date.now()){
 try{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone||'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
  return new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)-daysAgo)).toISOString().slice(0,10);
 }catch{return new Date(now-3*3600000-daysAgo*86400000).toISOString().slice(0,10);}
}
function syncDays(lastSync,now=Date.now()){
 const last=Date.parse(lastSync||'');
 if(!Number.isFinite(last))return 30;
 return Math.max(3,Math.min(30,Math.ceil((now-last)/86400000)+2));
}
function syncError(e){
 if(Number(e.code)===190)return 'Autorização expirada ou revogada. Reconecte o Facebook.';
 if([10,200,294].includes(Number(e.code)))return 'A Meta não concedeu acesso suficiente à conta. Confira as permissões.';
 if(e.code==='SYNC_CHANGED')return 'Conexão alterada. Sincronize novamente.';
 if(e.code==='SYNC_TIMEOUT'||e.name==='TimeoutError'||e.name==='AbortError')return 'A Meta demorou a responder. Nova tentativa automática na próxima janela.';
 return 'Não foi possível sincronizar esta conta com a Meta. Tente novamente.';
}
async function syncOne(a,days,automatic,deadline){
 const now=Date.now(),leaseId=crypto.randomUUID(),cutoff=new Date(now-(automatic?AUTO_INTERVAL_MS:MANUAL_INTERVAL_MS)).toISOString();
 if(deadline-now<4000)return {account:a.id,skipped:true};
 const claim=await db.prepare('UPDATE ad_accounts SET sync_attempt_at=?,sync_lease_until_ms=?,sync_lease_id=? WHERE user_id=? AND id=? AND profile_id=? AND enabled=1 AND sync_lease_until_ms<=? AND (sync_attempt_at IS NULL OR sync_attempt_at<=?)').run(new Date(now).toISOString(),now+120000,leaseId,a.user_id,a.id,a.profile_id,now,cutoff);
 if(!claim.changes)return {account:a.id,skipped:true};
 try{
  if(a.oauth_expires_ms&&a.oauth_expires_ms<=now)throw Object.assign(new Error('Autorização expirada'),{code:190});
  return {account:a.id,...await syncAccount(a.user_id,a,a.token,automatic?syncDays(a.last_sync,now):days,leaseId,deadline)};
 }catch(e){
  const error=syncError(e);
  await db.prepare('UPDATE ad_accounts SET last_error=? WHERE user_id=? AND id=? AND sync_lease_id=?').run(error,a.user_id,a.id,leaseId);
  return {account:a.id,error};
 }finally{
  await db.prepare('UPDATE ad_accounts SET sync_lease_until_ms=0,sync_lease_id=NULL WHERE user_id=? AND id=? AND sync_lease_id=?').run(a.user_id,a.id,leaseId);
 }
}
async function syncUser(userId,days=3,options={}){
 const automatic=options.automatic===true,now=Date.now(),deadline=now+Math.min(45000,options.budgetMs||45000);
 const filter=automatic?' AND (a.sync_attempt_at IS NULL OR a.sync_attempt_at<=?) AND a.sync_lease_until_ms<=?':'';
 const args=automatic?[userId,new Date(now-AUTO_INTERVAL_MS).toISOString(),now]:[userId];
 const accounts=await db.prepare("SELECT a.*,p.token,p.oauth_expires_ms FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.user_id=? AND a.enabled=1 AND a.id NOT LIKE 'act_demo%'"+filter+" ORDER BY a.sync_attempt_at NULLS FIRST,a.id"+(automatic?' LIMIT 1':'')).all(...args);
 const results=[];
 for(const a of accounts){if(deadline-Date.now()<4000)break;results.push(await syncOne(a,days,automatic,deadline));}
 return {results,remaining:Math.max(0,accounts.length-results.length),skipped:!results.length||results.every(r=>r.skipped)};
}
async function syncScheduled(){
 const now=Date.now(),deadline=now+40000;
 const accounts=await db.prepare("SELECT a.*,p.token,p.oauth_expires_ms FROM ad_accounts a JOIN meta_profiles p ON p.id=a.profile_id AND p.user_id=a.user_id WHERE a.enabled=1 AND a.id NOT LIKE 'act_demo%' AND NOT EXISTS(SELECT 1 FROM settings s WHERE s.user_id=a.user_id AND s.key='auto_sync' AND s.value='0') AND a.sync_lease_until_ms<=? AND (a.sync_attempt_at IS NULL OR a.sync_attempt_at<=?) ORDER BY a.sync_attempt_at NULLS FIRST,a.user_id,a.id LIMIT 25").all(now,new Date(now-AUTO_INTERVAL_MS).toISOString());
 const results=[];
 for(const a of accounts){if(deadline-Date.now()<4000)break;results.push(await syncOne(a,3,true,deadline));}
 return {processed:results.length,errors:results.filter(r=>r.error).length,remaining:Math.max(0,accounts.length-results.length)};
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

Object.assign(module.exports, { graph, fetchProfile, saveAccounts, syncUser, setStatus, setBudget, actId, API_VERSION,syncScheduled,syncDays,accountLocalDate,syncError,AUTO_INTERVAL_MS,upsertBatches });
