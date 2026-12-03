/* Trackfy — script de rastreamento com consentimento explícito. */
(function(){
 'use strict';
 var script=document.currentScript,site=script&&script.dataset.site,pixel=script&&script.dataset.pixel;
 if(!script||!/^[a-f0-9]{32}$/.test(site||'')||window.Trackfy)return;
 var base=new URL(script.src).origin,allowed=['PageView','ViewContent','AddToCart','InitiateCheckout','Lead'],keys=['utm_source','utm_campaign','utm_medium','utm_content','utm_term'],consent=false,started=false,params={},store='trackfy_utm_'+site;
 var pixelValid=/^\d{5,30}$/.test(pixel||''),initialized=false;
 function id(){return crypto.randomUUID().replace(/-/g,'');}
 function capture(){
  var old={};try{var v=JSON.parse(localStorage.getItem(store)||'null');if(v&&v.exp>Date.now())old=v.params||{};}catch(e){}
  var url=new URL(location.href),fresh={};keys.forEach(function(k){var v=url.searchParams.get(k);if(v)fresh[k]=v.slice(0,250);});
  params=fresh.utm_source||fresh.utm_campaign?fresh:Object.assign({},old,fresh);
  try{localStorage.setItem(store,JSON.stringify({exp:Date.now()+30*86400000,params:params}));}catch(e){}
 }
 function cookie(name){var v=document.cookie.split('; ').find(function(c){return c.indexOf(name+'=')===0;});return v?v.slice(name.length+1):undefined;}
 function tracking(){if(!consent)return {};var p=Object.assign({},params);var fbp=cookie('_fbp'),fbc=cookie('_fbc');if(fbp)p.fbp=fbp;if(fbc)p.fbc=fbc;return p;}
 function initPixel(){
  if(!pixelValid||initialized)return;
  if(!window.fbq){
   var q=window.fbq=function(){q.callMethod?q.callMethod.apply(q,arguments):q.queue.push(arguments);};q.queue=[];q.push=q;q.loaded=true;q.version='2.0';window._fbq=q;
   var t=document.createElement('script');t.async=true;t.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(t);
  }
  window.fbq('consent','grant');window.fbq('init',pixel);initialized=true;
 }
 function track(name,data){
  if(!consent||allowed.indexOf(name)<0)return null;
  data=data||{};var eid=/^[a-zA-Z0-9_-]{8,100}$/.test(data.event_id||'')?data.event_id:id();
  capture();var clean={};if(Number.isFinite(data.value)&&data.value>=0)clean.value=data.value;if(/^[A-Z]{3}$/.test(data.currency||''))clean.currency=data.currency;
  if(Array.isArray(data.content_ids))clean.content_ids=data.content_ids.slice(0,20).map(String);if(name==='ViewContent'||name==='AddToCart'||name==='InitiateCheckout')clean.content_type='product';
  if(pixelValid){initPixel();window.fbq('trackSingle',pixel,name,clean,{eventID:eid});}
  fetch(base+'/api/sites/'+site+'/collect',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',keepalive:true,body:JSON.stringify({event_name:name,event_id:eid,marketing_consent:true,tracking:tracking()})}).catch(function(){});
  return eid;
 }
 window.Trackfy={
  grantConsent:function(){consent=true;capture();initPixel();if(!started){started=true;track('PageView');}},
  revokeConsent:function(){consent=false;params={};started=false;try{localStorage.removeItem(store);}catch(e){}if(initialized&&window.fbq)window.fbq('consent','revoke');},
  tracking:tracking,track:track,
  purchase:function(receipt){
   // Use only the receipt returned by your own authenticated payment-confirmation backend.
   // The Trackfy collector never accepts Purchase from browsers.
   if(!consent||!pixelValid||!receipt||receipt.status!=='approved'||typeof receipt.event_id!=='string'||receipt.event_id.length>225||!Number.isFinite(receipt.value)||receipt.value<0||!/^[A-Z]{3}$/.test(receipt.currency||''))return false;
   var key='trackfy_purchase_'+site+'_'+receipt.event_id;try{if(sessionStorage.getItem(key))return false;}catch(e){}
   initPixel();window.fbq('trackSingle',pixel,'Purchase',{value:receipt.value,currency:receipt.currency},{eventID:receipt.event_id});try{sessionStorage.setItem(key,'1');}catch(e){}return true;
  }
 };
})();
