import {useEffect,useRef,useState,useCallback} from 'react';
import {DEFAULTS,detect,TF} from './strategy.js';
import {universe,candles,openStream,openTradeStream,updateBars,completeFrames,demoMarket,history} from './market.js';
import {newAccount,submit,advance} from './paper.js';
import {read,write} from './storage.js';
export function useEngine(){
 const [settings,setSettings]=useState(DEFAULTS),[model,setModel]=useState(null),[list,setList]=useState([]),[frames,setFrames]=useState({}),[results,setResults]=useState({}),[mode,setMode]=useState('offline'),[status,setStatus]=useState('Idle · connect to Binance'),[progress,setProgress]=useState(0),[account,setAccount]=useState(newAccount()),[ready,setReady]=useState(false),[lastUpdate,setLastUpdate]=useState(null),[storageError,setStorageError]=useState('');
 const refs=useRef({data:{},account:newAccount(),settings:DEFAULTS,model:null,mode:'offline',controller:null,ws:null,tradeWs:null,prices:{},generation:0,results:{},lastScans:{},fresh:{},tradeOK:false,marketOK:false,accountSource:'live',lastMarket:0,lastTrade:0});
 const r=refs.current;
 const persist=useCallback((p)=>{r.account=p;setAccount(p);if(r.accountSource==='live')write('account',p).catch(()=>setStorageError('Unable to save trade history locally'));},[]);
 useEffect(()=>{Promise.all([read('settings'),read('account'),read('model')]).then(([s,a,m])=>{if(s)setSettings({...DEFAULTS,...s});if(a){r.account=a;setAccount(a)}if(m)setModel(m);}).catch(()=>setStorageError('Browser storage unavailable')).finally(()=>setReady(true));return()=>{r.generation++;r.controller?.abort();r.ws?.close();r.tradeWs?.close();};},[]);
 useEffect(()=>{r.settings=settings;if(ready)write('settings',settings).catch(()=>setStorageError('Settings not saved'));},[settings,ready]);
 useEffect(()=>{r.model=model;if(ready)write('model',model).catch(()=>setStorageError('Model not saved'));},[model,ready]);
 function stop(){r.generation++;r.controller?.abort();r.ws?.close();r.tradeWs?.close();r.tradeOK=false;r.marketOK=false;r.mode='offline';setMode('offline');setStatus('Paused · no new signals');}
 function scan(symbol,allowOrders){
  const now=Date.now(), data=completeFrames(r.data[symbol]||{},now);
  const last=data['5m']?.at(-1);
  if(!last)return;
  if(allowOrders&&(now-last.t-TF['5m']>90000||!r.tradeOK||!r.marketOK))return;
  if(allowOrders&&['15m','1h','4h'].some(tf=>data[tf]?.at(-1)?.t!==Math.floor((last.t+TF['5m'])/TF[tf])*TF[tf]-TF[tf]))return;
  const out=detect(symbol,data,r.settings,r.model);
  r.results[symbol]=out;
  if(allowOrders&&last.t!==r.lastScans[symbol]&&out.signal){
   const next=submit(r.account,out.signal,r.settings,now,r.prices);
   if(next.trades.length!==r.account.trades.length)persist(next);
  }
  r.lastScans[symbol]=last.t;
 }
 function refresh(){setFrames({...r.data});setResults({...r.results});setLastUpdate(Date.now());setList(prev=>prev.map(x=>({...x,price:r.prices[x.symbol]??x.price})));}
 async function connect(){
  stop();const gen=++r.generation,ctl=new AbortController();r.controller=ctl;
  r.mode='loading';setMode('loading');setStatus('Connecting to public futures market…');setProgress(0);
  r.data={};r.results={};r.lastScans={};r.prices={};setFrames({});setResults({});setList([]);
  try{
   const saved=await read('account').catch(()=>null);
   if(gen!==r.generation)return;r.accountSource='live';r.account=saved||newAccount(r.settings.balance);setAccount(r.account);
   const top=await universe(ctl.signal);if(!top.length)throw Error('No eligible contracts found');if(gen!==r.generation)return;
   const tracked=[...new Set([...top.map(x=>x.symbol),...r.account.trades.filter(t=>['OPEN','PENDING'].includes(t.status)).map(t=>t.symbol)])];
   setList(top);let done=0;
   // Limit parallel calls. The open candle is retained for charting, never for signals.
   for(let i=0;i<tracked.length;i+=3){
    await Promise.all(tracked.slice(i,i+3).map(async symbol=>{
     const entries=await Promise.all(['5m','15m','1h','4h'].map(async tf=>[tf,await candles(symbol,tf,200,ctl.signal)]));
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
     if(old.length&&(c.t>old.at(-1).t+TF[tf]||(c.t>old.at(-1).t&&!old.at(-1).closed))){r.tradeOK=false;setStatus('Candle gap detected · reconnect required');r.ws?.close();r.tradeWs?.close();return;}
     r.data[symbol][tf]=updateBars(old,c);if(tf==='5m')r.prices[symbol]=c.c;if(c.closed&&top.some(x=>x.symbol===symbol))scan(symbol,r.tradeOK&&r.marketOK);
    },s=>{if(gen!==r.generation)return;r.marketOK=s==='connected';if(s==='connected'&&r.tradeOK)setStatus('Live · scanning closed candles');if(s!=='connected'){r.tradeOK=false;r.tradeWs?.close();setStatus('Market feed '+s+' · reconnect required');}});
   };open();
  }catch(e){if(gen!==r.generation)return;r.mode='offline';setMode('offline');setStatus('Connection failed: '+e.message);setProgress(0);}
 }
 function demo(){stop();r.mode='demo';setMode('demo');setStatus('DEMO · synthetic data · not live');const {data,list}=demoMarket();r.data=data;r.prices=Object.fromEntries(list.map(x=>[x.symbol,x.price]));r.results={};r.lastScans={};r.accountSource='demo';r.account=newAccount(r.settings.balance);setAccount(r.account);setList(list);for(const s of list)scan(s.symbol,false);refresh();}
 useEffect(()=>{const timer=setInterval(()=>{if(r.mode==='live'){if((r.marketOK&&Date.now()-r.lastMarket>30000)||(r.tradeOK&&Date.now()-r.lastTrade>30000)){r.tradeOK=false;r.marketOK=false;r.ws?.close();r.tradeWs?.close();setStatus('Stale feed · reconnect required');}refresh();setAccount({...r.account});if(r.tradeOK)write('account',r.account).catch(()=>{});}},1500);return()=>clearInterval(timer);},[]);
 function reset(){persist(newAccount(settings.balance))}
 return {settings,setSettings,model,setModel,list,frames,results,mode,status,progress,account,ready,lastUpdate,storageError,connect,stop,demo,reset};
}
