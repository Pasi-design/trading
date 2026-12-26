import {DEFAULTS,TF} from './strategy.js';
export function newAccount(balance=25){return {initial:balance,balance,trades:[],lastDay:null,dayStart:balance};}
const day=t=>new Date(t).toISOString().slice(0,10);
const dir=t=>t.side==='LONG'?1:-1;
const cost=(price,qty,s)=>price*qty*s.fee/100;
export function equity(p,prices={}){return p.balance+p.trades.filter(t=>t.status==='OPEN').reduce((v,t)=>v+dir(t)*((prices[t.symbol]??t.fill)-t.fill)*t.qty,0);}
export function submit(p,signal,s=DEFAULTS,now=signal.time,prices={}){
 const q=structuredClone(p); const active=q.trades.filter(t=>['PENDING','OPEN'].includes(t.status));
 if(q.lastDay!==day(now)){q.lastDay=day(now);q.dayStart=equity(q,prices);}
 const eq=equity(q,prices);
 if(active.length>=s.maxPositions||eq<=q.dayStart*(1-s.dailyLoss/100)||q.trades.some(t=>t.id===signal.id||t.symbol===signal.symbol&&((t.sweepTime===signal.sweepTime&&t.setup===signal.setup)||['PENDING','OPEN'].includes(t.status))))return q;
 if(q.trades.some(t=>t.symbol===signal.symbol&&now-t.submitted>=0&&now-t.submitted<(s.cooldown??15)*60000))return q;
 const entry=signal.entry,dist=Math.abs(entry-signal.stop);
 const risk=Math.min(eq*s.risk/100,eq*s.maxRisk/100-active.reduce((x,t)=>x+t.risk,0));
 const reserved=active.reduce((x,t)=>x+(t.fill??t.entry)*t.qty,0);
 const qty=Math.min(risk/(dist+entry*(2*s.fee+s.slippage)/100),Math.max(0,eq*0.95-reserved)/entry);
 if(!(qty>0&&dist>0))return q;
 q.trades.push({...signal,status:'PENDING',qty,risk:qty*(dist+entry*(2*s.fee+s.slippage)/100),expires:now+s.expiry*TF['5m'],maxHold:s.maxHold*TF['5m'],feeRate:s.fee,slipRate:s.slippage,submitted:now,lastChecked:now});
 return q;
}
function close(q,t,price,when,reason){
 const fee=price*t.qty*t.feeRate/100;
 const gross=dir(t)*(price-t.fill)*t.qty;
 q.balance+=gross-fee;
 Object.assign(t,{status:reason,exit:price,closed:when,pnl:gross-fee-t.entryFee});
}
export function advance(p,symbol,bar,when=bar.t,mode='candle'){
 const q=structuredClone(p);
 for(const t of q.trades){
  if(t.symbol!==symbol||!['PENDING','OPEN'].includes(t.status)||when<=t.lastChecked)continue;
  const d=dir(t),slip=t.slipRate/100;
  if(t.status==='PENDING'){
   if(when>=t.expires){t.status='EXPIRED';t.closed=when;continue;}
   const hit=d===1?bar.l<=t.entry:bar.h>=t.entry;
   if(!hit){t.lastChecked=when;continue;}
   t.fill=t.entry;t.entryFee=t.fill*t.qty*t.feeRate/100;q.balance-=t.entryFee;t.opened=when;t.status='OPEN';
   // Candle high/low ordering is unknown. Never credit same-bar TP on a new candle fill.
   if(mode==='candle'&&(d===1?bar.l<=t.stop:bar.h>=t.stop)){close(q,t,t.stop*(1-d*slip),when,'SL');continue;}
   if(mode==='candle'){t.lastChecked=when;continue;}
  }
  if(t.status==='OPEN'){
   const stopHit=d===1?bar.l<=t.stop:bar.h>=t.stop;
   const tpHit=d===1?bar.h>=t.tp:bar.l<=t.tp;
   if(stopHit){const raw=d===1?Math.min(t.stop,bar.o):Math.max(t.stop,bar.o);close(q,t,raw*(1-d*slip),when,'SL');}
   else if(tpHit)close(q,t,t.tp,when,'TP');
   else if(when-t.opened>=t.maxHold)close(q,t,bar.c*(1-d*slip),when,'TIMEOUT');
  }
  t.lastChecked=when;
 }
 return q;
}
export function stats(p){
 const closed=p.trades.filter(t=>Number.isFinite(t.pnl)), wins=closed.filter(t=>t.pnl>0),losses=closed.filter(t=>t.pnl<0);
 let peak=p.initial,bal=p.initial,dd=0;const curve=[{t:0,value:bal}];
 for(const t of [...closed].sort((a,b)=>a.closed-b.closed)){bal+=t.pnl;peak=Math.max(peak,bal);dd=Math.max(dd,(peak-bal)/peak*100);curve.push({t:t.closed,value:bal});}
 const gp=wins.reduce((s,t)=>s+t.pnl,0),gl=-losses.reduce((s,t)=>s+t.pnl,0);
 return {closed:closed.length,wins:wins.length,losses:losses.length,rate:closed.length?wins.length/closed.length*100:null,pf:gl?gp/gl:null,pnl:closed.reduce((s,t)=>s+t.pnl,0),dd,curve,submitted:p.trades.length,filled:p.trades.filter(t=>t.opened!=null).length,expired:p.trades.filter(t=>t.status==='EXPIRED').length,expectancy:closed.length?(gp-gl)/closed.length:null};
}
