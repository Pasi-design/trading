// Pure functions, shared between live scanning and historical replay.
// All input candles must be finalized, ordered, with t as open time in ms.
export const VERSION='SMC-2.0';
export const TF={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
export const DEFAULTS={balance:25,risk:1,maxPositions:2,maxRisk:2,dailyLoss:2,fee:0.05,slippage:0.02,score:80,minNetRR:1.2,marketCount:20,entryMode:'both',setups:['sweep','continuation','orderblock','breakout'],correlationLimit:0.80,correlationFilter:true,cooldown:15,expiry:12,maxHold:144,minGap:0.05,displacement:0.7,room:true,aiEnabled:false,aiMin:0.70};
export const FEATURES=['trend4','trend1','sweepStrength','displacement','gapSize','volumeRatio','orderBlock','premium','volatility','room','short','setupSweep','setupContinuation','setupOrderblock','setupBreakout','tf3','trendRegime'];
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
export function aggregate(a,ms,cutoff=Infinity,baseMs=TF['5m']){
 const out=[];let b;
 for(const c of a){
  if(c.t+baseMs>cutoff)break;
  const t=Math.floor(c.t/ms)*ms;
  if(!b||b.t!==t){if(b&&b.n===ms/baseMs&&b.t+ms<=cutoff)out.push(b);b={...c,t,n:0,v:0};}
  b.h=Math.max(b.h,c.h);b.l=Math.min(b.l,c.l);b.c=c.c;b.v+=c.v;b.n++;
 }
 if(b&&b.n===ms/baseMs&&b.t+ms<=cutoff)out.push(b);
 return out;
}
export function probability(model,features){
 if(!model||model.version!==VERSION||JSON.stringify(model.features)!==JSON.stringify(FEATURES))return null;
 if(![model.mean,model.scale,model.coef].every(x=>Array.isArray(x)&&x.length===FEATURES.length&&x.every(Number.isFinite))||!model.scale.every(x=>x>0)||!Number.isFinite(model.intercept))return null;
 let z=model.intercept;
 FEATURES.forEach((k,i)=>z+=((features[k]-model.mean[i])/model.scale[i])*model.coef[i]);
 return Number.isFinite(z)?1/(1+Math.exp(-Math.max(-40,Math.min(40,z)))):null;
}
function legacySweep(symbol,frames,settings=DEFAULTS,model=null,tf='5m'){
 const a=frames[tf]||[], last=a.at(-1), b1=bias(frames['1h']||[]),b4=bias(frames['4h']||[]);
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
  const signal={id:symbol+'-'+direction+'-'+sw.t+'-'+last.t,symbol,side:direction,time:last.t+TF[tf],sweepTime:sw.t,entry,stop,tp,top,bottom,liquidity:level,mss,ob:ob?{top:ob.h,bottom:ob.l}:null,opposing:opp,rr:2,score,probability:p,checks,features,version:VERSION};
  const ok=score>=settings.score&&(!settings.aiEnabled||(p!==null&&p>=settings.aiMin));
  return {...base,score,status:ok?'SIGNAL':'FILTERED',reason:ok?'Confirmed setup':score<settings.score?'Below quality threshold':'ML filter rejected / unavailable',signal:ok?signal:null,candidate:signal};
 }
 return {...base,reason:'No confirmed sweep + MSS'};
}

export const SETUPS={sweep:'Liquidity reversal',continuation:'Trend continuation',orderblock:'Order block retest',breakout:'Breakout retest'};
export function entryFrames(settings=DEFAULTS){return settings.entryMode==='3m'?['3m']:settings.entryMode==='5m'?['5m']:['3m','5m'];}
export function regime(a){
 const r=a.slice(-24);if(r.length<24)return 'unknown';
 const change=Math.abs(r.at(-1).c-r[0].c),path=r.slice(1).reduce((n,c,i)=>n+Math.abs(c.c-r[i].c),0);
 const vol=atr(r)/r.at(-1).c;
 return vol>.025?'volatile':path&&change/path>=.24?'trending':'ranging';
}
// Only opposing levels not already crossed by the signal candle are considered.
// Older levels must still be intact on the 15m data, not historical obstructions.
function intactTarget(frames,d,last,now){
 const bars=frames['15m']||[],p=pivots(bars.slice(-80));
 const levels=(d===1?p.h:p.l).filter(x=>d*(x.v-last.c)>0&&!bars.some(b=>b.t>x.t&&(d===1?b.h>=x.v:b.l<=x.v)));
 return levels.map(x=>x.v).sort((a,b)=>d*(a-b))[0];
}
function structuralBreak(a,d,from,A,displacement){
 // Confirm a crossing of a pivot available before the break.
 for(let i=a.length-2;i>=Math.max(14,from);i--){
  const p=pivots(a.slice(Math.max(0,i-65),i));
  const level=(d===1?p.h:p.l).at(-1)?.v;
  if(level==null||d*(a[i].c-level)<=0||d*(a[i-1].c-level)>0||d*(a[i].c-a[i].o)<A*displacement)continue;
  return {i,level,p};
 }
 return null;
}
function familyRaw(a,d,A,settings,setup){
 const n=a.length,last=a.at(-1),prior=a.at(-2);
 const br=structuralBreak(a,d,n-12,A,settings.displacement*.75);
 if(!br)return null;
 const {i,level}=br,breakBar=a[i];
 const gap=d===1?last.l-a.at(-3).h:a.at(-3).l-last.h;
 const obIndex=Array.from({length:Math.min(6,i)},(_,j)=>i-j-1).find(j=>d*(a[j].c-a[j].o)<0);
 const ob=obIndex==null?null:a[obIndex];
 let entry,stop,top,bottom,anchor=breakBar.t,confirmation;
 if(setup==='continuation'){
  if(n-1-i>3||gap<A*settings.minGap||d*(prior.c-prior.o)<=0)return null;
  top=d===1?last.l:a.at(-3).l;bottom=d===1?a.at(-3).h:last.h;entry=(top+bottom)/2;
  const opposite=(d===1?br.p.l:br.p.h).at(-1)?.v;
  if(opposite==null)return null;
  const local=d===1?Math.min(...a.slice(Math.max(0,i-3),i+1).map(c=>c.l)):Math.max(...a.slice(Math.max(0,i-3),i+1).map(c=>c.h));
  stop=(d===1?Math.min(opposite,local):Math.max(opposite,local))-d*A*.1;
  confirmation='BOS + directional FVG';
 }else if(setup==='orderblock'){
  if(!ob||n-1-i<2)return null;
  top=ob.h;bottom=ob.l;
  const touch=last.l<=top&&last.h>=bottom, reject=d===1?last.c>top&&last.c>last.o:last.c<bottom&&last.c<last.o;
  if(!touch||!reject||a.slice(i+1,-1).some(c=>d===1?c.c<bottom:c.c>top))return null;
  entry=(top+bottom)/2;stop=(d===1?Math.min(bottom,last.l):Math.max(top,last.h))-d*A*.1;
  confirmation='Displacement origin retest + rejection';
 }else{
  if(n-1-i<2)return null;
  const tol=A*.22;
  if(!(d===1?last.l<=level+tol&&last.l>=level-A*.8&&last.c>level&&last.c>last.o:last.h>=level-tol&&last.h<=level+A*.8&&last.c<level&&last.c<last.o))return null;
  if(a.slice(i+1,-1).some(c=>d*(c.c-level)<-tol))return null;
  entry=level;top=level+tol;bottom=level-tol;stop=(d===1?Math.min(last.l,bottom):Math.max(last.h,top))-d*A*.1;
  confirmation='Confirmed breakout + level retest';
 }
 return {entry,stop,top,bottom,anchor,liquidity:level,mss:level,ob:ob?{top:ob.h,bottom:ob.l}:null,displacement:Math.abs(breakBar.c-breakBar.o)/A,gapSize:Math.max(0,gap/A),confirmation};
}
function makeCandidate(symbol,frames,tf,settings,model,setup,raw,d,b1,b4,r){
 const a=frames[tf],last=a.at(-1),A=atr(a),dist=d*(raw.entry-raw.stop),tp=raw.entry+d*dist*2;
 if(!(dist>0&&raw.stop>0&&tp>0&&d*(last.c-raw.entry)>0&&dist/A>=.18&&dist/A<=8))return null;
 const opp=intactTarget(frames,d,last),room=opp==null||d*(opp-tp)>=0;
 const volRatio=last.v/(mean(a.slice(-21,-1).map(c=>c.v))||1),vol=A/last.c;
 const range=a.slice(-36),mid=(Math.max(...range.map(c=>c.h))+Math.min(...range.map(c=>c.l)))/2;
 const premium=d*(raw.entry-mid)<=0,ob=!!raw.ob&&raw.bottom<=raw.ob.top&&raw.top>=raw.ob.bottom;
 const context=setup==='sweep'?r!=='volatile':r==='trending';
 const checks=[['Required setup structure',true,45],['1H structure aligns',b1===d,10],['4H structure aligns',b4===d,10],['Relative volume ≥ 1.15',volRatio>=1.15,10],['Clear target room',room,10],['Market regime matches',context,5],['Premium / discount',premium,5],['Volatility in range',vol>=.0002&&vol<=.015,5]];
 const score=checks.reduce((s,x)=>s+(x[1]?x[2]:0),0);
 const features={trend4:+(b4===d),trend1:+(b1===d),sweepStrength:raw.sweepStrength||0,displacement:raw.displacement,gapSize:raw.gapSize,volumeRatio:volRatio,orderBlock:+ob,premium:+premium,volatility:vol,room:+room,short:+(d===-1),setupSweep:+(setup==='sweep'),setupContinuation:+(setup==='continuation'),setupOrderblock:+(setup==='orderblock'),setupBreakout:+(setup==='breakout'),tf3:+(tf==='3m'),trendRegime:+(r==='trending')};
 const time=last.t+TF[tf],p=probability(model,features),side=d===1?'LONG':'SHORT';
 const estimatedReward=2*dist-(raw.entry+tp)*settings.fee/100,estimatedRisk=dist+(raw.entry+raw.stop)*settings.fee/100+raw.stop*settings.slippage/100,estimatedNetRR=estimatedReward/estimatedRisk;
 const blocked=(settings.room&&!room)?'Target obstructed':estimatedNetRR<settings.minNetRR?'Estimated net RR too low':score<settings.score?'Below quality threshold':settings.aiEnabled&&(model?.validation?.perSetup?.[setup]?.approved!==true||p===null||p<settings.aiMin)?'ML filter rejected / insufficient setup evidence':null;
 return {...raw,id:[symbol,side,setup,tf,raw.anchor,time].join('-'),symbol,side,setup,tf,regime:r,time,sweepTime:raw.anchor,tp,opposing:opp,rr:2,estimatedNetRR,score,probability:p,modelApproved:model?.validation?.perSetup?.[setup]?.approved===true,checks,features,version:VERSION,blocked};
}
export function detect(symbol,frames,settings=DEFAULTS,model=null){
 settings={...DEFAULTS,...settings};
 const b1=bias(frames['1h']||[]),b4=bias(frames['4h']||[]),r=regime(frames['15m']||[]),candidates=[];
 const direction=b1===1?'LONG':b1===-1?'SHORT':'NEUTRAL';
 for(const tf of entryFrames(settings)){
  const a=frames[tf]||[],last=a.at(-1);if(!last||a.length<40||r==='volatile')continue;
  // Continuation/retest models require aligned 1H; reversals use the same conservative bias.
  const d=b1;if(!d||b4===-d)continue;
  const A=atr(a);if(!(A>0))continue;
  for(const setup of settings.setups){
   let raw;
   if(setup==='sweep'){
    const old=legacySweep(symbol,frames,{...settings,score:0,room:false,aiEnabled:false},null,tf).candidate;
    if(old)raw={...old,anchor:old.sweepTime,sweepStrength:old.features.sweepStrength,displacement:old.features.displacement,gapSize:old.features.gapSize,confirmation:'Liquidity sweep + MSS + FVG'};
   }else if(SETUPS[setup]&&r!=='unknown')raw=familyRaw(a,d,A,settings,setup);
   if(raw){const c=makeCandidate(symbol,frames,tf,settings,model,setup,raw,d,b1,b4,r);if(c)candidates.push(c);}
  }
 }
 candidates.sort((a,b)=>b.score-a.score||b.time-a.time||a.setup.localeCompare(b.setup));
 const signals=candidates.filter(c=>!c.blocked),candidate=signals[0]||candidates[0];
 return {symbol,bias1:b1,bias4:b4,direction,regime:r,score:candidate?.score||0,status:signals.length?'SIGNAL':candidate?'FILTERED':'NO TRADE',reason:signals.length?'Confirmed '+SETUPS[candidate.setup]:candidate?.blocked|| (r==='volatile'?'Volatility pause':'Waiting for aligned setup'),signal:signals[0]||null,candidate,candidates,signals};
}
export function correlation(a=[],b=[]){
 const map=new Map(b.slice(-61).map((x,i,arr)=>[x.t,i?Math.log(x.c/arr[i-1].c):null]));
 const pairs=a.slice(-61).map((x,i,arr)=>[i?Math.log(x.c/arr[i-1].c):null,map.get(x.t)]).filter(x=>x.every(Number.isFinite));
 if(pairs.length<25)return null;
 const mx=mean(pairs.map(x=>x[0])),my=mean(pairs.map(x=>x[1]));
 let xy=0,xx=0,yy=0;for(const [x,y] of pairs){xy+=(x-mx)*(y-my);xx+=(x-mx)**2;yy+=(y-my)**2;}
 return xx&&yy?xy/Math.sqrt(xx*yy):null;
}
