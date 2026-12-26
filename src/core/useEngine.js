import {useEffect,useRef,useState,useCallback} from 'react';
import {DEFAULTS,detect,TF,correlation,entryFrames} from './strategy.js';
import {universe,candles,openStream,openTradeStream,updateBars,completeFrames,demoMarket,history} from './market.js';
import {newAccount,submit,advance} from './paper.js';
import {read,write} from './storage.js';
export function useEngine(){
 const [settings,setSettings]=useState(DEFAULTS),[model,setModel]=useState(null),[list,setList]=useState([]),[frames,setFrames]=useState({}),[results,setResults]=useState({}),[mode,setMode]=useState('offline'),[status,setStatus]=useState('Idle · connect to Binance'),[progress,setProgress]=useState(0),[account,setAccount]=useState(newAccount()),[ready,setReady]=useState(false),[lastUpdate,setLastUpdate]=useState(null),[storageError,setStorageError]=useState(''),[counts,setCounts]=useState({detected:0,eligible:0,submitted:0,blocked:0});
 const refs=useRef({data:{},account:newAccount(),settings:DEFAULTS,model:null,mode:'offline',controller:null,ws:null,tradeWs:null,prices:{},generation:0,results:{},lastScans:{},seen:new Set(),counts:{detected:0,eligible:0,submitted:0,blocked:0},fresh:{},recovering:new Map(),tradeOK:false,marketOK:false,accountSource:'live',lastMarket:0,lastTrade:0});
 const r=refs.current;
 const persist=useCallback((p)=>{r.account=p;setAccount(p);if(r.accountSource==='live')write('account',p).catch(()=>setStorageError('Unable to save trade history locally'));},[]);
 useEffect(()=>{Promise.all([read('settings'),read('account'),read('model')]).then(([s,a,m])=>{if(s)setSettings({...DEFAULTS,...s});if(a){r.account=a;setAccount(a)}if(m)setModel(m);}).catch(()=>setStorageError('Browser storage unavailable')).finally(()=>setReady(true));return()=>{r.generation++;r.controller?.abort();r.ws?.close();r.tradeWs?.close();};},[]);
 useEffect(()=>{r.settings=settings;if(ready)write('settings',settings).catch(()=>setStorageError('Settings not saved'));},[settings,ready]);
 useEffect(()=>{r.model=model;if(ready)write('model',model).catch(()=>setStorageError('Model not saved'));},[model,ready]);
 function stop(){r.generation++;r.controller?.abort();r.ws?.close();r.tradeWs?.close();r.tradeOK=false;r.marketOK=false;r.mode='offline';setMode('offline');setStatus('Paused · no new signals');}
 function scan(symbol,allowOrders){
  const now=Date.now(),data=completeFrames(r.data[symbol]||{},now),all=[];
  if([...r.recovering.keys()].some(k=>k.startsWith(symbol+'|')))return;
  for(const tf of entryFrames(r.settings)){
   const last=data[tf]?.at(-1);if(!last)continue;
   const close=last.t+TF[tf], key=symbol+'|'+tf;
   // Use higher timeframe data finalized at the entry bar close, never later.
   const frames={...data};for(const h of ['15m','1h','4h'])frames[h]=(data[h]||[]).filter(c=>c.t+TF[h]<=close);
   const complete=h=>{const bars=(frames[h]||[]).slice(-100);return bars.length>=40&&bars.every((c,i)=>!i||c.t===bars[i-1].t+TF[h]);};
   const fresh=now-close<=90000&&complete(tf)&&['15m','1h','4h'].every(h=>complete(h)&&frames[h]?.at(-1)?.t===Math.floor(close/TF[h])*TF[h]-TF[h]);
   if(allowOrders&&!fresh)continue;
   const out=detect(symbol,frames,{...r.settings,entryMode:tf},r.model);all.push(out);
   if(allowOrders&&r.tradeOK&&r.marketOK&&last.t!==r.lastScans[key]){
    for(const candidate of out.candidates){
     const id=[candidate.symbol,candidate.setup,candidate.tf,candidate.sweepTime,candidate.side].join('|');
     if(r.seen.has(id))continue;r.seen.add(id);r.counts.detected++;
     if(candidate.blocked)continue;r.counts.eligible++;
     const correlated=r.settings.correlationFilter&&r.account.trades.some(t=>['OPEN','PENDING'].includes(t.status)&&t.symbol!==symbol&&t.side===candidate.side&&((correlation(data['5m'],completeFrames(r.data[t.symbol]||{},now)['5m'])??0)>=r.settings.correlationLimit));
     if(correlated){r.counts.blocked++;continue;}
     const next=submit(r.account,candidate,r.settings,now,r.prices);
     if(next.trades.length!==r.account.trades.length){persist(next);r.counts.submitted++;}else r.counts.blocked++;
    }
   }
   r.lastScans[key]=last.t;
  }
  if(all.length){const ranked=all.sort((a,b)=>Number(!!b.signal)-Number(!!a.signal)||b.score-a.score);r.results[symbol]={...ranked[0],candidates:ranked.flatMap(x=>x.candidates),signals:ranked.flatMap(x=>x.signals)};}
 }
 function refresh(){setFrames({...r.data});setResults({...r.results});setLastUpdate(Date.now());setCounts({...r.counts});setList(prev=>prev.map(x=>({...x,price:r.prices[x.symbol]??x.price})));}
 async function connect(){
  stop();const gen=++r.generation,ctl=new AbortController();r.controller=ctl;
  r.mode='loading';setMode('loading');setStatus('Connecting to public futures market…');setProgress(0);
  r.data={};r.results={};r.recovering=new Map();r.lastScans={};r.seen=new Set();r.counts={detected:0,eligible:0,submitted:0,blocked:0};setCounts({...r.counts});r.prices={};setFrames({});setResults({});setList([]);
  try{
   const saved=await read('account').catch(()=>null);
   if(gen!==r.generation)return;r.accountSource='live';r.account=saved||newAccount(r.settings.balance);setAccount(r.account);
   const top=await universe(ctl.signal,r.settings.marketCount);if(!top.length)throw Error('No eligible contracts found');if(gen!==r.generation)return;
   const tracked=[...new Set([...top.map(x=>x.symbol),...r.account.trades.filter(t=>['OPEN','PENDING'].includes(t.status)).map(t=>t.symbol)])];
   setList(top);let done=0;
   // Limit parallel calls. The open candle is retained for charting, never for signals.
   for(let i=0;i<tracked.length;i+=3){
    await Promise.all(tracked.slice(i,i+3).map(async symbol=>{
     const entries=await Promise.all(['3m','5m','15m','1h','4h'].map(async tf=>[tf,await candles(symbol,tf,200,ctl.signal)]));
     if(gen!==r.generation)return;r.data[symbol]=Object.fromEntries(entries);r.prices[symbol]=r.data[symbol]['5m'].at(-1)?.c;done++;setProgress(done/tracked.length);scan(symbol,false);
    }));
    await new Promise(x=>setTimeout(x,130));
   }
   if(gen!==r.generation)return;
   // Recover only existing simulated orders; never create retroactive live signals.
   for(const symbol of tracked){
    const active=r.account.trades.filter(t=>t.symbol===symbol&&['OPEN','PENDING'].includes(t.status));
    if(!active.length)continue;
    const from=Math.min(...active.map(t=>t.lastChecked));if(Date.now()-from>7*86400000)throw Error('Paper recovery exceeds seven days. Export/reset account or recover before reconnecting.');
    // Ignore the partially elapsed first minute; live missed ticks cannot be reconstructed exactly.
    const back=await history(symbol,'1m',Math.ceil(from/60000)*60000,Date.now(),ctl.signal);
    const expected=Math.max(0,Math.floor(Date.now()/60000)-Math.ceil(from/60000));
    if(back.length<expected)throw Error('Incomplete recovery data for '+symbol);
    let p=r.account;for(const c of back)p=advance(p,symbol,c,c.t+60000,'candle');persist(p);
   }
   if(gen!==r.generation)return;
   r.mode='live';r.lastMarket=Date.now();r.lastTrade=Date.now();setMode('live');refresh();
   const open=()=>{
    if(gen!==r.generation)return;
    r.tradeWs=openTradeStream(tracked,(symbol,price,when)=>{
     if(gen!==r.generation||!r.tradeOK)return;
     r.lastTrade=Date.now();r.prices[symbol]=price;
     if(!r.account.trades.some(t=>t.symbol===symbol&&['OPEN','PENDING'].includes(t.status)))return;
     const old=r.account,next=advance(old,symbol,{o:price,h:price,l:price,c:price},when,'tick');r.account=next;
     if(next.trades.some((t,i)=>t.status!==old.trades[i]?.status))persist(next);
    },s=>{if(gen!==r.generation)return;r.tradeOK=s==='connected';if(!r.tradeOK){setStatus('Execution feed interrupted · reconnect required');r.ws?.close();}else if(r.marketOK)setStatus('Live · scanning closed candles');});
    r.ws=openStream(tracked,(symbol,tf,c,when)=>{
     if(gen!==r.generation)return;
     r.lastMarket=Date.now();const old=r.data[symbol]?.[tf]||[];
     const key=symbol+'|'+tf;
     if(r.recovering.has(key)){r.recovering.set(key,c);return;}
     if(old.length&&(c.t>old.at(-1).t+TF[tf]||(c.t>old.at(-1).t&&!old.at(-1).closed))){
      // A delayed bootstrap or missing candle is repaired for this symbol only.
      // Never create signals for the repaired historical interval.
      r.recovering.set(key,c);r.results[symbol]={...r.results[symbol],signal:null,signals:[],candidate:null,candidates:[],status:'RESYNC',reason:'Recovering missing candles'};
      candles(symbol,tf,200,ctl.signal).then(bars=>{
       if(gen!==r.generation)return;
       const latest=r.recovering.get(key);r.recovering.delete(key);
       if(!bars.length||!latest||latest.t>bars.at(-1).t+TF[tf]||(latest.t>bars.at(-1).t&&!bars.at(-1).closed))throw Error('Incomplete candle recovery');
       r.data[symbol][tf]=updateBars(bars,latest);
       scan(symbol,false);
      }).catch(()=>{if(gen!==r.generation)return;r.recovering.delete(key);r.tradeOK=false;r.marketOK=false;r.ws?.close();r.tradeWs?.close();setStatus('Candle recovery failed · reconnect required');});
      return;
     }
     r.data[symbol][tf]=updateBars(old,c);if(tf==='5m')r.prices[symbol]=c.c;if(c.closed&&top.some(x=>x.symbol===symbol))scan(symbol,r.tradeOK&&r.marketOK);
    },s=>{if(gen!==r.generation)return;r.marketOK=s==='connected';if(s==='connected'&&r.tradeOK)setStatus('Live · scanning closed candles');if(s!=='connected'){r.tradeOK=false;r.tradeWs?.close();setStatus('Market feed '+s+' · reconnect required');}});
   };open();
  }catch(e){if(gen!==r.generation)return;r.mode='offline';setMode('offline');setStatus('Connection failed: '+e.message);setProgress(0);}
 }
 function demo(){stop();r.mode='demo';setMode('demo');setStatus('DEMO · synthetic data · not live');const {data,list}=demoMarket(r.settings.marketCount);r.data=data;r.prices=Object.fromEntries(list.map(x=>[x.symbol,x.price]));r.results={};r.lastScans={};r.seen=new Set();r.counts={detected:0,eligible:0,submitted:0,blocked:0};r.accountSource='demo';r.account=newAccount(r.settings.balance);setAccount(r.account);setList(list);for(const s of list)scan(s.symbol,false);refresh();}
 useEffect(()=>{const timer=setInterval(()=>{if(r.mode==='live'){if((r.marketOK&&Date.now()-r.lastMarket>30000)||(r.tradeOK&&Date.now()-r.lastTrade>30000)){r.tradeOK=false;r.marketOK=false;r.ws?.close();r.tradeWs?.close();setStatus('Stale feed · reconnect required');}refresh();setAccount({...r.account});if(r.tradeOK)write('account',r.account).catch(()=>{});}},1500);return()=>clearInterval(timer);},[]);
 function reset(){persist(newAccount(settings.balance))}
 return {settings,setSettings,model,setModel,list,frames,results,mode,status,progress,account,counts,ready,lastUpdate,storageError,connect,stop,demo,reset};
}
