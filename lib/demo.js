'use strict';
const {db,tx,lock}=require('./db');
async function clearDemo(userId){
  return tx(async()=>{
    await lock('demo:'+userId);
    await db.prepare("DELETE FROM insights WHERE user_id=? AND account_id='act_demo_trackfy'").run(userId);
    await db.prepare("DELETE FROM entities WHERE user_id=? AND account_id='act_demo_trackfy'").run(userId);
    await db.prepare("DELETE FROM ad_accounts WHERE user_id=? AND id='act_demo_trackfy'").run(userId);
    await db.prepare("DELETE FROM orders WHERE user_id=? AND platform='demo'").run(userId);
  });
}
async function loadDemo(userId){
 return tx(async()=>{
  await clearDemo(userId);
  const account='act_demo_trackfy', now=new Date().toISOString(), entities=[], insights=[], orders=[];
  await db.prepare("INSERT INTO ad_accounts (user_id,id,name,currency,timezone,account_status,enabled,last_sync) VALUES (?,?,'Conta de demonstração','BRL','America/Sao_Paulo',1,1,?)").run(userId,account,now);
  for(let c=0;c<3;c++){
    const campaign='demo_campaign_'+c, set='demo_set_'+c;
    entities.push([userId,campaign,'campaign',account,campaign,null,'Campanha exemplo '+(c+1),'ACTIVE','ACTIVE',15000,now]);
    entities.push([userId,set,'adset',account,campaign,set,'Conjunto '+(c+1),'ACTIVE','ACTIVE',null,now]);
    for(let a=0;a<2;a++){
      const ad='demo_ad_'+c+'_'+a;
      entities.push([userId,ad,'ad',account,campaign,set,'Criativo '+(a+1),'ACTIVE','ACTIVE',null,now]);
      for(let d=0;d<14;d++){
        const date=new Date(Date.now()-d*86400000-10800000).toISOString().slice(0,10);
        const spend=1200+200*c+170*a+((d*337)%800), gross=7500+2500*c;
        const count=(d+c+a)%3;
        insights.push([userId,date,ad,set,campaign,account,spend,1000+d*31,20+d,15+d,12+d,3+count,count]);
        for(let n=0;n<count+1;n++){
          const status=n<count?'approved':'pending', created=date+'T12:00:00.000Z';
          orders.push([userId,'demo','demo_'+c+'_'+a+'_'+d+'_'+n,status,'pix',gross,Math.round(gross*.04)+80,'Produto exemplo '+(c+1),'facebook',campaign,set,ad,created,status==='approved'?created:null,now]);
        }
      }
    }
  }
  await db.bulk('entities',['user_id','id','level','account_id','campaign_id','adset_id','name','status','effective_status','daily_budget','updated_at'],entities);
  await db.bulk('insights',['user_id','date','ad_id','adset_id','campaign_id','account_id','spend','impressions','clicks','link_clicks','lpv','ic','fb_purchases'],insights);
  await db.bulk('orders',['user_id','platform','external_id','status','payment_method','amount','gateway_fee','product_name','utm_source','campaign_id','adset_id','ad_id','created_at','approved_at','updated_at'],orders);
  return {orders:orders.length};
 });
}
module.exports={loadDemo,clearDemo};
