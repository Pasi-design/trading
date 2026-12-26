import test from 'node:test';import assert from 'node:assert/strict';
import {DEFAULTS,TF,bias,pivots,aggregate,detect,probability,FEATURES,VERSION,correlation} from '../src/core/strategy.js';
import {newAccount,submit,advance,stats} from '../src/core/paper.js';
import {demoHistory} from '../src/core/market.js';
import {replay} from '../src/core/backtest.js';
const s={...DEFAULTS,balance:1000,score:0,fee:0,slippage:0};
const sig={id:'x',symbol:'BTCUSDT',side:'LONG',entry:100,stop:95,tp:110,time:100000000,sweepTime:99999999,score:95,checks:[],features:{}};
test('confirmed pivots only; no future bars',()=>{const a=[1,2,5,2,1].map((h,i)=>({t:i,h,l:-h}));assert.equal(pivots(a.slice(0,4)).h.length,0);assert.equal(pivots(a).h[0].v,5)});
test('aggregation excludes incomplete buckets',()=>{const a=Array.from({length:5},(_,i)=>({t:i*300000,o:1,h:3,l:0,c:2,v:1}));assert.equal(aggregate(a,900000).length,1);assert.equal(aggregate(a,900000,600000).length,0);assert.equal(aggregate(a,900000)[0].v,3)});
test('pending signal does not open until entry touched',()=>{let p=submit(newAccount(1000),sig,s);assert.equal(p.trades[0].status,'PENDING');p=advance(p,sig.symbol,{o:102,h:104,l:101,c:103},sig.time+1000);assert.equal(p.trades[0].status,'PENDING');p=advance(p,sig.symbol,{o:100,h:100,l:100,c:100},sig.time+2000,'tick');assert.equal(p.trades[0].status,'OPEN');p=advance(p,sig.symbol,{o:110,h:110,l:110,c:110},sig.time+3000,'tick');assert.equal(p.trades[0].status,'TP');assert.equal(p.balance,1020);assert.equal(stats(p).rate,100)});
test('conservative SL when same candle touches both levels',()=>{let p=submit(newAccount(1000),sig,s);p=advance(p,sig.symbol,{o:101,h:112,l:94,c:101},sig.time+300000);assert.equal(p.trades[0].status,'SL');assert.equal(p.balance,990)});
test('short profit and duplicate protection',()=>{const short={...sig,side:'SHORT',entry:100,stop:105,tp:90};let p=submit(newAccount(1000),short,s);p=submit(p,short,s);assert.equal(p.trades.length,1);p=advance(p,short.symbol,{o:100,h:100,l:100,c:100},sig.time+1,'tick');p=advance(p,short.symbol,{o:90,h:90,l:90,c:90},sig.time+2,'tick');assert.equal(p.balance,1020)});
test('expiry and fees',()=>{let p=submit(newAccount(1000),sig,{...s,expiry:1});p=advance(p,sig.symbol,{o:101,h:101,l:101,c:101},sig.time+300000);assert.equal(p.trades[0].status,'EXPIRED');assert.equal(stats(p).closed,0);let q=submit(newAccount(1000),sig,{...s,fee:.1});q=advance(q,sig.symbol,{o:100,h:100,l:100,c:100},sig.time+1,'tick');q=advance(q,sig.symbol,{o:110,h:110,l:110,c:110},sig.time+2,'tick');assert.ok(q.trades[0].pnl<20)});
test('model validation and probability',()=>{const f=Object.fromEntries(FEATURES.map(k=>[k,0]));assert.equal(probability(null,f),null);const model={version:VERSION,features:FEATURES,mean:FEATURES.map(()=>0),scale:FEATURES.map(()=>1),coef:FEATURES.map(()=>1),intercept:0};assert.equal(probability(model,f),.5);assert.equal(probability({...model,scale:[]},f),null)});
test('replay is deterministic and 2R for all generated trades',()=>{const a=demoHistory('BTCUSDT',10),start=a[0].t+3*86400000;const x=replay('BTCUSDT',a,start,s),y=replay('BTCUSDT',a,start,s);assert.deepEqual(x,y);for(const t of x.account.trades)assert.ok(Math.abs(Math.abs(t.tp-t.entry)/Math.abs(t.entry-t.stop)-2)<1e-8)});
test('positive SMC fixture generates 2R signal; crossed liquidity no longer blocks',()=>{
 const base=Date.UTC(2025,0,2),mk=(arr,step,t)=>arr.map((v,i)=>({t:t+i*step,o:v-.2,c:v+.2,h:v+.6,l:v-.6,v:100,closed:true}));
 const trend=mk([100,102,105,102,99,103,108,104,101,105,111,107,103,107,114,110],3600000,base-20*3600000);
 const liq=mk([103,102,101,99,102,104,105,104,103,102,103,104,105,104,103],900000,base-20*900000);
 const a=mk(Array.from({length:45},(_,i)=>103+Math.sin(i*.5)*1.2),300000,base-45*300000);
 a.push(...[{o:102,c:103,h:103.5,l:98},{o:103,c:105.7,h:106,l:103},{o:106,c:108,h:108.5,l:105.8}].map((b,i)=>({...b,t:base+i*300000,v:180,closed:true})));
 const frames={'5m':a,'15m':liq,'1h':trend,'4h':trend};
 const out=detect('BTCUSDT',frames,{...DEFAULTS,score:0,room:false,displacement:.1});
 assert.equal(out.signal.side,'LONG');assert.equal(out.signal.entry,104.65);
 assert.ok(Math.abs((out.signal.tp-out.signal.entry)/(out.signal.entry-out.signal.stop)-2)<1e-9);
 assert.ok(detect('BTCUSDT',frames,{...DEFAULTS,score:0,room:true,displacement:.1}).signal);
 assert.equal(detect('BTCUSDT',{...frames,'5m':a.slice(0,-1)},{...DEFAULTS,score:0,room:false,displacement:.1}).signal,null);
});
test('three independent new setup families emit causal 2R entries on confirmed fixture',()=>{
 const base=Date.UTC(2025,0,2),mk=(arr,step,t)=>arr.map((v,i)=>({t:t+i*step,o:v-.2,c:v+.2,h:v+.6,l:v-.6,v:100,closed:true}));
 const trend=mk([100,102,105,102,99,103,108,104,101,105,111,107,103,107,114,110],3600000,base-20*3600000);
 const liq=mk(Array.from({length:30},(_,i)=>95+i*.18+Math.sin(i*.6)*.7),900000,base-35*900000);
 const fixtures={
 continuation:[{o:103,c:102.8,h:103.3,l:102.5},{o:103,c:106,h:106.1,l:102.8},{o:106.2,c:107,h:107.4,l:105.8}],
 orderblock:[{o:103.8,c:103,h:104,l:102.7},{o:103,c:106,h:106.3,l:102.9},{o:106,c:105.5,h:106.5,l:105.2},{o:103.8,c:105.3,h:105.5,l:103.2}],
 breakout:[{o:103.8,c:103,h:104,l:102.7},{o:103,c:106,h:106.3,l:102.9},{o:106,c:105.8,h:106.5,l:105.5},{o:104.9,c:105.8,h:106,l:104.6}]};
 for(const tf of ['3m','5m'])for(const [setup,bars] of Object.entries(fixtures)){
  const step=TF[tf],a=mk(Array.from({length:45},(_,i)=>103+Math.sin(i*.5)*1.2),step,base-45*step);
  const frames={[tf]:[...a,...bars.map((b,i)=>({...b,t:base+i*step,v:180,closed:true}))],'15m':liq,'1h':trend,'4h':trend};
  const out=detect('BTCUSDT',frames,{...DEFAULTS,entryMode:tf,score:0,room:false,displacement:.1,setups:[setup]});
  assert.equal(out.signal.setup,setup);assert.equal(out.signal.tf,tf);
  const t=out.signal;assert.ok(Math.abs((t.tp-t.entry)/(t.entry-t.stop)-2)<1e-9);
  assert.equal(t.time,frames[tf].at(-1).t+step);
  assert.equal(detect('BTCUSDT',{...frames,[tf]:frames[tf].slice(0,-1)},{...DEFAULTS,entryMode:tf,score:0,room:false,displacement:.1,setups:[setup]}).signal,null);
 }
});
test('3m aggregation and comparable chronological periods',()=>{
 const a=demoHistory('BTCUSDT',10,'3m');const b=aggregate(a,TF['15m'],Infinity,TF['3m']);assert.ok(b.length>500);assert.equal(b[0].n,5);
 const r=replay('BTCUSDT',a,a[0].t+3*86400000,s,null,'3m');assert.equal(r.tf,'3m');assert.equal(r.comparison.length,10);assert.ok(r.boundary>a[0].t);
 for(const c of r.comparison){assert.ok(c.train.detected>=c.train.accepted);assert.ok(c.holdout.accepted>=c.holdout.submitted);}
});
test('correlation uses matched completed timestamps and refuses sparse data',()=>{
 const a=Array.from({length:60},(_,i)=>({t:i*300000,c:100+Math.sin(i*.4)*2+i*.1}));assert.ok(correlation(a,a)>.999);assert.equal(correlation(a,a.slice(0,10)),null);
});
test('cooldown prevents re-entry even across different setup families',()=>{
 let p=submit(newAccount(1000),sig,s);p=advance(p,sig.symbol,{o:100,h:100,l:100,c:100},sig.time+1,'tick');p=advance(p,sig.symbol,{o:110,h:110,l:110,c:110},sig.time+2,'tick');const other={...sig,id:'different',setup:'breakout',sweepTime:100000001,time:sig.time+3};
 assert.equal(submit(p,other,s,other.time).trades.length,1);
});
test('estimated after-cost reward/risk can reject expensive candidates',()=>{
 const a=demoHistory('BTCUSDT',10,'3m'),start=a[0].t+3*86400000;
 const low=replay('BTCUSDT',a,start,{...s,minNetRR:0,fee:0,slippage:0},null,'3m');
 const high=replay('BTCUSDT',a,start,{...s,minNetRR:1.9,fee:1,slippage:1},null,'3m');
 assert.equal(low.candidates,high.candidates);
 assert.ok(high.accepted<=low.accepted);
});
