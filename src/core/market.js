import {TF,aggregate} from './strategy.js';
export const BASE='https://fapi.binance.com';
const SOCKET='wss://fstream.binance.com/market/stream?streams=';
export async function api(path,params={},signal){
 const url=new URL(BASE+path);Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,String(v)));
 const timeout=AbortSignal.timeout(20000);const res=await fetch(url,{signal:signal?AbortSignal.any([signal,timeout]):timeout,cache:'no-store'});
 if(!res.ok)throw new Error('Binance HTTP '+res.status+' ('+path+')');
 return res.json();
}
export function parseKline(k){return {t:Number(k[0]),o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5],closed:Number(k[6])<Date.now()};}
export async function universe(signal,count=20){
 const [info,tickers]=await Promise.all([api('/fapi/v1/exchangeInfo',{},signal),api('/fapi/v1/ticker/24hr',{},signal)]);
 const allowed=new Set(info.symbols.filter(s=>s.status==='TRADING'&&s.contractType==='PERPETUAL'&&s.quoteAsset==='USDT').map(s=>s.symbol));
 return tickers.filter(x=>allowed.has(x.symbol)).sort((a,b)=>+b.quoteVolume-+a.quoteVolume).slice(0,Math.max(20,Math.min(50,count))).map(x=>({symbol:x.symbol,price:+x.lastPrice,change:+x.priceChangePercent,volume:+x.quoteVolume}));
}
export async function candles(symbol,interval,limit=180,signal,extra={}){
 return (await api('/fapi/v1/klines',{symbol,interval,limit,...extra},signal)).map(parseKline);
}
export async function history(symbol,interval,start,end,signal,onProgress=()=>{}){
 let cursor=start,out=[];
 while(cursor<end){
  const chunk=await candles(symbol,interval,1500,signal,{startTime:cursor,endTime:end});
  if(!chunk.length)break;
  out.push(...chunk.filter(c=>c.closed&&c.t>=start&&c.t+TF[interval]<=end));
  const next=chunk.at(-1).t+TF[interval];if(next<=cursor)break;cursor=next;
  onProgress(Math.min(1,(cursor-start)/(end-start)));
  if(chunk.length<1500)break;
  await new Promise(r=>setTimeout(r,200));
 }
 return out;
}
export function openStream(symbols,onEvent,onStatus){
 const streams=symbols.flatMap(s=>['3m','5m','15m','1h','4h'].map(tf=>s.toLowerCase()+'@kline_'+tf));
 const ws=new WebSocket(SOCKET+streams.join('/'));
 ws.onopen=()=>onStatus('connected');
 ws.onerror=()=>onStatus('connection error');
 ws.onclose=()=>onStatus('disconnected');
 ws.onmessage=e=>{try{const d=JSON.parse(e.data).data;if(d?.k){const k=d.k;onEvent(d.s,k.i,{t:k.t,o:+k.o,h:+k.h,l:+k.l,c:+k.c,v:+k.v,closed:k.x},d.E);}}catch{}};
 return ws;
}
export function openTradeStream(symbols,onTrade,onStatus){
 if(!symbols.length)return null;
 const ws=new WebSocket(SOCKET+symbols.map(s=>s.toLowerCase()+'@aggTrade').join('/'));
 ws.onopen=()=>onStatus('connected');ws.onclose=()=>onStatus('disconnected');ws.onerror=()=>onStatus('connection error');
 ws.onmessage=e=>{try{const d=JSON.parse(e.data).data;if(d?.e==='aggTrade')onTrade(d.s,+d.p,d.T);}catch{}};
 return ws;
}
export function updateBars(a,c,cap=600){const arr=[...a];if(arr.at(-1)?.t===c.t)arr[arr.length-1]=c;else if(!arr.length||arr.at(-1).t<c.t)arr.push(c);return arr.slice(-cap);}
export function completeFrames(frames,now=Date.now()){return Object.fromEntries(Object.entries(frames).map(([tf,a])=>[tf,a.filter(c=>c.closed&&c.t+TF[tf]<=now)]));}
const demoSymbols=['BTC','ETH','SOL','XRP','BNB','DOGE','ADA','AVAX','LINK','SUI','DOT','LTC','BCH','NEAR','TRX','TON','UNI','APT','ARB','OP'];
export function demoHistory(symbol,days=20,tf='5m'){
 let seed=[...symbol].reduce((a,c)=>a+c.charCodeAt(0),17),r=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 const step=TF[tf],n=Math.ceil(days*86400000/step),end=Math.floor(Date.now()/step)*step,start=end-n*step;
 let p=symbol==='BTCUSDT'?95000:symbol==='ETHUSDT'?3300:symbol==='SOLUSDT'?180:10+r()*100;
 const out=[];for(let i=0;i<n;i++){const o=p;const drift=Math.sin(i/110)*0.00022+Math.sin(i/710)*0.00013;p=Math.max(.01,o*(1+drift+(r()-.5)*.004));out.push({t:start+i*step,o,c:p,h:Math.max(o,p)*(1+r()*.0018),l:Math.min(o,p)*(1-r()*.0018),v:100+r()*500,closed:true});}return out;
}
export function demoMarket(count=20){
 const data={},list=[];const names=[...demoSymbols,'MATIC','ATOM','FIL','INJ','AAVE','STX','IMX','GRT','ALGO','ETC','EOS','XLM','ICP','RUNE','THETA','VET','HBAR','FLOW','FTM','SAND','MANA','AXS','EGLD','KAVA','CHZ','CRV','SNX','ZEC','NEO','COMP'];for(const b of names.slice(0,count)){const symbol=b+'USDT',a=demoHistory(symbol,12,'1m');const f=Object.fromEntries(['3m','5m','15m','1h','4h'].map(tf=>[tf,aggregate(a,TF[tf],Infinity,60000).slice(-300)]));data[symbol]=f;const price=a.at(-1).c;list.push({symbol,price,change:(price/a.at(-1441).c-1)*100,volume:null});}return {data,list};
}
