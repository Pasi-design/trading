// Pure functions, shared between live scanning and historical replay.
// All input candles must be finalized, ordered, with t as open time in ms.
export const VERSION='SMC-1.0';
export const TF={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
export const DEFAULTS={balance:25,risk:1,maxPositions:2,maxRisk:2,dailyLoss:2,fee:0.05,slippage:0.02,score:90,expiry:12,maxHold:144,minGap:0.05,displacement:0.7,room:true,aiEnabled:false,aiMin:0.70};
export const FEATURES=['trend4','trend1','sweepStrength','displacement','gapSize','volumeRatio','orderBlock','premium','volatility','room','short'];
export const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
export function atr(a,n=14){return mean(a.slice(-n).map((c,i,arr)=>Math.max(c.h-c.l,Math.abs(c.h-(arr[i-1]?.c??c.o)),Math.abs(c.l-(arr[i-1]?.c??c.o)))));}
export function pivots(a,n=2){
 const h=[],l=[];
 for(let i=n;i<a.length-n;i++){
  const w=a.slice(i-n,i+n+1),c=a[i];
  if(w.every((x,j)=>j===n||x.h<c.h))h.push({v:c.h,t:c.t,known:a[i+n].t});
  if(w.every((x,j)=>j===n||x.l>c.l))l.push({v:c.l,t:c.t,known:a[i+n].t});
 }
 return {h,l};
}
export function bias(a){
 const {h,l}=pivots(a.slice(-100));
 if(h.length<2||l.length<2)return 0;
 return h.at(-1).v>h.at(-2).v&&l.at(-1).v>l.at(-2).v?1:h.at(-1).v<h.at(-2).v&&l.at(-1).v<l.at(-2).v?-1:0;
}
export function aggregate(a,ms,cutoff=Infinity){
 const out=[];let b;
 for(const c of a){
  if(c.t+TF['5m']>cutoff)break;
  const t=Math.floor(c.t/ms)*ms;
  if(!b||b.t!==t){if(b&&b.n===ms/TF['5m']&&b.t+ms<=cutoff)out.push(b);b={...c,t,n:0,v:0};}
  b.h=Math.max(b.h,c.h);b.l=Math.min(b.l,c.l);b.c=c.c;b.v+=c.v;b.n++;
 }
 if(b&&b.n===ms/TF['5m']&&b.t+ms<=cutoff)out.push(b);
 return out;
}
export function probability(model,features){
 if(!model||model.version!==VERSION||JSON.stringify(model.features)!==JSON.stringify(FEATURES))return null;
 if(![model.mean,model.scale,model.coef].every(x=>Array.isArray(x)&&x.length===FEATURES.length&&x.every(Number.isFinite))||!model.scale.every(x=>x>0)||!Number.isFinite(model.intercept))return null;
 let z=model.intercept;
 FEATURES.forEach((k,i)=>z+=((features[k]-model.mean[i])/model.scale[i])*model.coef[i]);
 return Number.isFinite(z)?1/(1+Math.exp(-Math.max(-40,Math.min(40,z)))):null;
}
export function detect(symbol,frames,settings=DEFAULTS,model=null){
 const a=frames['5m']||[], last=a.at(-1), b1=bias(frames['1h']||[]),b4=bias(frames['4h']||[]);
 const direction=b1===1?'LONG':b1===-1?'SHORT':'NEUTRAL';
 const base={symbol,bias1:b1,bias4:b4,direction,status:'NO TRADE',reason:'Waiting for aligned structure',score:0,signal:null};
 if(!last||a.length<40||!b1||b4===-b1)return base;
 const d=b1, A=atr(a); if(!(A>0))return base;
 const gap=d===1?last.l-a.at(-3).h:a.at(-3).l-last.h;
 if(gap<A*settings.minGap||d*(a.at(-2).c-a.at(-2).o)<=0)return {...base,reason:'Waiting for displacement FVG'};
 // A sweep has to precede a close through a pivot known before the sweep.
 for(let si=a.length-3;si>=Math.max(15,a.length-16);si--){
  const sw=a[si], liq=pivots((frames['15m']||[]).filter(c=>c.t+TF['15m']<=sw.t).slice(-100));
  const level=(d===1?liq.l:liq.h).at(-1)?.v;
  if(level==null||!(d===1?sw.l<level&&sw.c>level:sw.h>level&&sw.c<level))continue;
  const local=pivots(a.slice(Math.max(0,si-70),si)), mss=(d===1?local.h:local.l).at(-1)?.v;
  if(mss==null||d*(sw.c-mss)>=0)continue;
  if(a.slice(si+1).some(c=>d===1?c.l<sw.l:c.h>sw.h))continue;
  let mi=-1;
  for(let i=si+1;i<a.length;i++){
   if(d*(a[i].c-mss)>0&&d*(a[i-1].c-mss)<=0){mi=i;break;}
  }
  if(mi<0||a.length-1-mi>3||d*(a[mi].c-a[mi].o)<A*settings.displacement)continue;
  const top=d===1?last.l:a.at(-3).l,bottom=d===1?a.at(-3).h:last.h,entry=(top+bottom)/2;
  const stop=d===1?sw.l-A*0.1:sw.h+A*0.1,dist=d*(entry-stop),tp=entry+d*dist*2;
  if(!(dist>0&&tp>0&&stop>0&&d*(last.c-entry)>0))continue;
  const opp=(d===1?liq.h:liq.l).map(x=>x.v).filter(v=>d*(v-entry)>0).sort((x,y)=>d*(x-y))[0];
  const room=opp==null||d*(opp-tp)>=0;
  if(settings.room&&!room)return {...base,reason:'Target obstructed by opposing liquidity'};
  const rangeH=Math.max(...a.slice(si-12,si+1).map(c=>c.h)),rangeL=Math.min(...a.slice(si-12,si+1).map(c=>c.l));
  const premium=d===1?entry<=(rangeH+rangeL)/2:entry>=(rangeH+rangeL)/2;
  const ob=a.slice(si,mi).reverse().find(c=>d*(c.c-c.o)<0);
  const obValid=!!ob&&bottom<=ob.h&&top>=ob.l;
  const volRatio=last.v/(mean(a.slice(-21,-1).map(c=>c.v))||1);
  const vol=A/last.c, volatility=vol>=0.00035&&vol<=0.012;
  const checks=[['Trend alignment',true,b4===d?20:10],['Liquidity sweep',true,15],['Structure shift',true,15],['Displacement FVG',true,15],['Volume confirmation',volRatio>=1.2,10],['Order block overlap',obValid,10],['Premium / discount',premium,10],['Volatility filter',volatility,5]];
  const score=checks.reduce((s,x)=>s+(x[1]?x[2]:0),0);
  const features={trend4:b4===d?1:0,trend1:1,sweepStrength:Math.abs((d===1?sw.l:sw.h)-level)/A,displacement:Math.abs(a[mi].c-a[mi].o)/A,gapSize:gap/A,volumeRatio:volRatio,orderBlock:+obValid,premium:+premium,volatility:vol,room:+room,short:+(d===-1)};
  const p=probability(model,features);
  const signal={id:symbol+'-'+direction+'-'+sw.t+'-'+last.t,symbol,side:direction,time:last.t+TF['5m'],sweepTime:sw.t,entry,stop,tp,top,bottom,liquidity:level,mss,ob:ob?{top:ob.h,bottom:ob.l}:null,opposing:opp,rr:2,score,probability:p,checks,features,version:VERSION};
  const ok=score>=settings.score&&(!settings.aiEnabled||(p!==null&&p>=settings.aiMin));
  return {...base,score,status:ok?'SIGNAL':'FILTERED',reason:ok?'Confirmed setup':score<settings.score?'Below quality threshold':'ML filter rejected / unavailable',signal:ok?signal:null,candidate:signal};
 }
 return {...base,reason:'No confirmed sweep + MSS'};
}
