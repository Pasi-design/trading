import {detect,aggregate,TF,DEFAULTS,SETUPS} from './strategy.js';
import {newAccount,submit,advance,stats} from './paper.js';
const key=s=>[s.symbol,s.setup,s.tf,s.sweepTime,s.side].join('|');
function eligible(s,c){return s.score>=c.score&&s.estimatedNetRR>=c.minNetRR&&(!c.room||s.features.room===1)&&(!c.aiEnabled||(s.modelApproved===true&&s.probability!==null&&s.probability>=c.aiMin))&&c.setups.includes(s.setup);}
function simulation(symbol,candles,events,start,end,settings,base){
 let account=newAccount(settings.balance),detected=0,accepted=0;
 const byIndex=new Map();for(const e of events){if(!byIndex.has(e.i))byIndex.set(e.i,[]);byIndex.get(e.i).push(e.sig);}
 for(let i=0;i<candles.length;i++){
  const c=candles[i],now=c.t+base;
  if(now<start||now>=end)continue;
  if(account.trades.some(t=>['PENDING','OPEN'].includes(t.status)))account=advance(account,symbol,c,now,'candle');
  const candidates=(byIndex.get(i)||[]).filter(s=>settings.setups.includes(s.setup));detected+=candidates.length;
  const selected=candidates.filter(s=>eligible(s,settings));accepted+=selected.length;
  for(const sig of selected)account=submit(account,sig,settings,now,{[symbol]:c.c});
 }
 return {account,metrics:stats(account),detected,accepted};
}
export function replay(symbol,candles,start,settings=DEFAULTS,model=null,tf='5m'){
 settings={...DEFAULTS,...settings,entryMode:tf};const base=TF[tf];
 const hi={},pointers={'15m':0,'1h':0,'4h':0},events=[],seen=new Set(),rows=[];
 for(const h of Object.keys(pointers))hi[h]=aggregate(candles,TF[h],Infinity,base);
 for(let i=40;i<candles.length;i++){
  const now=candles[i].t+base;if(now<start)continue;
  const frames={[tf]:candles.slice(Math.max(0,i-199),i+1)};
  for(const h of Object.keys(pointers)){while(pointers[h]<hi[h].length&&hi[h][pointers[h]].t+TF[h]<=now)pointers[h]++;frames[h]=hi[h].slice(Math.max(0,pointers[h]-120),pointers[h]);}
  const r=detect(symbol,frames,{...settings,setups:Object.keys(SETUPS),score:0,room:false,aiEnabled:false},model);
  for(const sig of r.candidates){const id=key(sig);if(seen.has(id))continue;seen.add(id);events.push({sig,i});}
 }
 const end=(candles.at(-1)?.t??start)+base+1;
 const main=simulation(symbol,candles,events,start,end,settings,base);
 const boundary=start+(end-start)*.7;
 const scenarios=[{name:'V2 sweep only · 90',config:{...settings,score:90,setups:['sweep'],aiEnabled:false}},...[70,75,80,85,90].map(score=>({name:'All models · '+score,config:{...settings,score,setups:Object.keys(SETUPS),aiEnabled:false}})),...Object.entries(SETUPS).map(([setup,name])=>({name:name+' · '+settings.score,config:{...settings,setups:[setup],aiEnabled:false}}))];
 const comparison=scenarios.map(({name,config})=>{const a=simulation(symbol,candles,events,start,boundary,config,base),b=simulation(symbol,candles,events,boundary,end,config,base);return {name,train:{...a.metrics,curve:undefined,accepted:a.accepted,detected:a.detected},holdout:{...b.metrics,curve:undefined,accepted:b.accepted,detected:b.detected}};});
 // Label every candidate independently, using only later bars. Unfilled and unfinished candidates excluded.
 for(const {sig,i} of events){
  let single=submit(newAccount(settings.balance),sig,{...settings,maxPositions:1},sig.time);
  const maxBars=Math.ceil((settings.expiry+settings.maxHold)*TF['5m']/base)+3;
  for(let j=i+1;j<Math.min(candles.length,i+maxBars);j++){
   const c=candles[j];single=advance(single,symbol,c,c.t+base,'candle');
   if(!['PENDING','OPEN'].includes(single.trades[0]?.status))break;
  }
  const t=single.trades[0];if(t&&['TP','SL','TIMEOUT'].includes(t.status))rows.push({symbol,time:sig.time,end:t.closed,label:t.status==='TP'?1:0,score:sig.score,features:sig.features,setup:sig.setup,tf});
 }
 return {...main,rows,candidates:events.length,comparison,boundary,tf};
}
