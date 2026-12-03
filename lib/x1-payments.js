'use strict';
const {db,tx,lock}=require('./db');
const {upsertOrder}=require('./orders');
const {extractId}=require('./parsers');
const CODE=/^TF-[A-F0-9]{16}$/;
const FIELDS=['utm_source','utm_campaign','utm_medium','utm_content','utm_term'];
const X1_SOURCE=new Set(['whatsapp','whatsapp_x1','meta_ads','meta_post']);
const norm=v=>typeof v==='string'?v.trim().toUpperCase():'';
function reference(body={},order={}){
 const explicit=[body.x1_lead_code,body.tracking?.x1_lead_code,body.metadata?.x1_lead_code,body.data?.metadata?.x1_lead_code].filter(v=>v!==undefined&&v!==null&&v!=='');
 const optional=[body.external_reference,body.data?.external_reference,order.external_id].map(norm).filter(v=>CODE.test(v));
 const codes=[...new Set([...explicit.map(norm),...optional])];
 if(!codes.length)return {code:null,invalid:false};
 if(codes.length!==1||!CODE.test(codes[0]))return {code:null,invalid:true};
 return {code:codes[0],invalid:false};
}
function phones(value){
 if(typeof value!=='string'&&typeof value!=='number')return [];
 const raw=String(value).trim();if(!/^\+?[\d ().-]+$/.test(raw))return [];
 const digits=raw.replace(/\D/g,'');if(!/^[1-9]\d{7,14}$/.test(digits))return [];
 // Match international numbers exactly; a Brazilian national number with DDD
 // can also match the same digits prefixed by 55. Never strip/add a ninth digit.
 const out=[digits];if(!raw.startsWith('+')&&(digits.length===10||digits.length===11))out.push('55'+digits);
 return out;
}
function explicitChannel(body={}){
 return [body.channel,body.tracking?.channel,body.metadata?.channel].some(v=>v==='whatsapp_x1');
}
function conflict(order,lead,method){
 const ids=[['campaign_id','utm_campaign'],['adset_id','utm_medium'],['ad_id','utm_content']];
 for(const [id,utm] of ids){
  const a=order[id]||extractId(order[utm]);
  const b=extractId(lead[utm])||(id==='ad_id'&&lead.wa_source_type==='ad'?lead.wa_source_id:null);
  if(a&&(!b||String(a)!==String(b)))return true;
 }
 if(method==='phone'&&order.utm_source&&!X1_SOURCE.has(String(order.utm_source).toLowerCase()))return true;
 return false;
}
function decision(order,candidates,method){
 if(!candidates.length)return 'not_found';
 if(candidates.length!==1)return 'ambiguous';
 const lead=candidates[0];
 if(lead.order_id&&lead.order_id!==order.id)return 'already_used';
 if(lead.stage==='lost'||lead.stage==='clicked'||!lead.wa_connection_id)return 'not_eligible';
 if(Date.parse(lead.created_at)>Date.parse(order.created_at))return 'before_contact';
 if(conflict(order,lead,method))return 'conflict';
 return 'matched';
}
async function attach(uid,order,normalized,body,phoneEnabled){
 const ref=reference(body,normalized);
 const linked=await db.prepare('SELECT code,payment_match FROM trackfy.x1_leads WHERE user_id=? AND order_id=? AND wa_connection_id IS NOT NULL').get(uid,order.id);
 if(linked)return {order,result:{status:'linked',method:linked.payment_match||'manual'},isX1:true};
 const isX1=!!(ref.code||ref.invalid||phoneEnabled||explicitChannel(body));
 const no=status=>({order,result:{status},isX1});
 if(!isX1)return no('not_requested');
 if(ref.invalid)return no('invalid_reference');
 if(!['pending','approved'].includes(order.status)||!(order.amount>0))return no('not_eligible');
 let candidates=[],method='reference';
 if(ref.code){
  candidates=await db.prepare('SELECT x.* FROM trackfy.x1_leads x WHERE x.user_id=? AND x.code=? AND x.wa_connection_id IS NOT NULL FOR UPDATE OF x').all(uid,ref.code);
 }else{
  method='phone';
  const numbers=phones(order.customer_phone),date=Date.parse(order.created_at);
  // Phone attribution only for an explicitly X1-only integration/checkout,
  // with a supplied order timestamp and a recent actual inbound message.
  if(!numbers.length||!normalized.created_at||!Number.isFinite(date))return no('missing_phone_or_date');
  const cutoff=new Date(date-7*86400000).toISOString();
  candidates=await db.prepare('SELECT x.* FROM trackfy.x1_leads x WHERE x.user_id=? AND x.wa_connection_id IS NOT NULL AND x.wa_contact_id IN (?,?) AND x.created_at<=? AND EXISTS(SELECT 1 FROM trackfy.wa_events v WHERE v.lead_code=x.code AND v.connection_id=x.wa_connection_id AND v.event_at>=? AND v.event_at<=?) ORDER BY x.created_at DESC LIMIT 2 FOR UPDATE OF x').all(uid,numbers[0],numbers[1]||numbers[0],order.created_at,cutoff,order.created_at);
 }
 const status=decision(order,candidates,method);if(status!=='matched')return no(status);
 const x=candidates[0],ids=[extractId(x.utm_campaign),extractId(x.utm_medium),extractId(x.utm_content)||(x.wa_source_type==='ad'?x.wa_source_id:null)];
 // Keep attribution already present, and never overwrite conflicting IDs.
 await db.prepare("UPDATE orders SET utm_source=COALESCE(NULLIF(utm_source,''),?),utm_campaign=COALESCE(NULLIF(utm_campaign,''),?),utm_medium=COALESCE(NULLIF(utm_medium,''),?),utm_content=COALESCE(NULLIF(utm_content,''),?),utm_term=COALESCE(NULLIF(utm_term,''),?),campaign_id=COALESCE(NULLIF(campaign_id,''),?),adset_id=COALESCE(NULLIF(adset_id,''),?),ad_id=COALESCE(NULLIF(ad_id,''),?) WHERE id=? AND user_id=?").run(...FIELDS.map(k=>x[k]||null),...ids,order.id,uid);
 const updated=await db.prepare("UPDATE trackfy.x1_leads SET order_id=?,payment_match=?,stage='confirmed',updated_at=? WHERE code=? AND user_id=? AND order_id IS NULL").run(order.id,method,new Date().toISOString(),x.code,uid);
 if(!updated.changes)throw Object.assign(new Error('Conflito ao vincular atendimento. Reenvie o evento.'),{status:409});
 return {order:await db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(order.id,uid),result:{status:'linked',method},isX1:true};
}
async function ingest(uid,platform,normalized,integrationId,body,phoneEnabled=false){
 return tx(async()=>{
  // Serialize payment attribution and manual X1 sales per account. Existing
  // order upsert has a second lock and unique platform/external ID constraint.
  await lock('x1-payment-user:'+uid);
  const r=await upsertOrder(uid,platform,normalized,integrationId,body);
  const a=await attach(uid,r.order,normalized,body,phoneEnabled);
  return {...r,...a};
 });
}
module.exports={ingest,attach,reference,phones,explicitChannel,conflict,decision};
