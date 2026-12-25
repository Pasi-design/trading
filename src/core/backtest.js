import {detect,aggregate,TF,DEFAULTS} from './strategy.js';
import {newAccount,submit,advance,stats} from './paper.js';
export function replay(symbol,candles,start,settings=DEFAULTS,model=null){
 let account=newAccount(settings.balance),lastSetup=null;
 const rows=[], candidates=[]; const hi={};
 for(const tf of ['15m','1h','4h'])hi[tf]=aggregate(candles,TF[tf]);
 const pointers={'15m':0,'1h':0,'4h':0};
 for(let i=40;i<candles.length;i++){
  const c=candles[i],now=c.t+TF['5m'];
  account=advance(account,symbol,c,now,'candle');
  if(now<start)continue;
  const frames={'5m':candles.slice(Math.max(0,i-199),i+1)};
  for(const tf of ['15m','1h','4h']){while(pointers[tf]<hi[tf].length&&hi[tf][pointers[tf]].t+TF[tf]<=now)pointers[tf]++;frames[tf]=hi[tf].slice(Math.max(0,pointers[tf]-120),pointers[tf]);}
  const result=detect(symbol,frames,{...settings,score:0,aiEnabled:false});
  const sig=result.signal;
  if(!sig||lastSetup===sig.sweepTime)continue;
  lastSetup=sig.sweepTime;candidates.push({sig,i});
  const accepted=detect(symbol,frames,settings,model).signal;
  if(accepted)account=submit(account,accepted,settings,now,{[symbol]:c.c});
 }
 // Independent labels of every candidate, not just trades allowed by account limits.
 for(const {sig,i} of candidates){
  let single=submit(newAccount(settings.balance),sig,{...settings,maxPositions:1},sig.time);
  for(let j=i+1;j<Math.min(candles.length,i+settings.expiry+settings.maxHold+2);j++){
   const c=candles[j];single=advance(single,symbol,c,c.t+TF['5m'],'candle');
   if(!['PENDING','OPEN'].includes(single.trades[0]?.status))break;
  }
  const t=single.trades[0];if(t&&['TP','SL','TIMEOUT'].includes(t.status))rows.push({symbol,time:sig.time,end:t.closed,label:t.status==='TP'?1:0,score:sig.score,features:sig.features});
 }
 return {account,metrics:stats(account),rows,candidates:candidates.length};
}
