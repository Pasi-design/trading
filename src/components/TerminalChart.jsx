import React,{useEffect,useRef} from 'react';
import {createChart,CandlestickSeries,HistogramSeries,ColorType,LineStyle} from 'lightweight-charts';
export default function TerminalChart({bars=[],signal,theme='dark',symbol='BTCUSDT',tf='5m'}){
 const el=useRef(),ctx=useRef();
 useEffect(()=>{
  const dark=theme==='dark',bg=dark?'#141923':'#ffffff',text=dark?'#9aa8bf':'#536075',grid=dark?'#1e2635':'#edf0f5';
  const chart=createChart(el.current,{width:el.current.clientWidth,height:Math.max(290,el.current.clientHeight),localization:{locale:'en-US'},layout:{background:{type:ColorType.Solid,color:bg},textColor:text,attributionLogo:true},grid:{vertLines:{color:grid},horzLines:{color:grid}},timeScale:{timeVisible:true,secondsVisible:false,borderColor:grid},rightPriceScale:{borderColor:grid},crosshair:{mode:0}});
  const cs=chart.addSeries(CandlestickSeries,{upColor:'#26bc98',downColor:'#ef707d',borderVisible:false,wickUpColor:'#26bc98',wickDownColor:'#ef707d'});
  const vol=chart.addSeries(HistogramSeries,{priceFormat:{type:'volume'},priceScaleId:'',lastValueVisible:false,priceLineVisible:false});vol.priceScale().applyOptions({scaleMargins:{top:.83,bottom:0}});
  const ro=new ResizeObserver(()=>chart.resize(el.current.clientWidth,Math.max(290,el.current.clientHeight)));ro.observe(el.current);
  ctx.current={chart,cs,vol,lines:[],key:null};return()=>{ro.disconnect();chart.remove();ctx.current=null};
 },[theme]);
 useEffect(()=>{
  const c=ctx.current;if(!c)return;
  const key=symbol+tf,arr=bars.map(b=>({time:b.t/1000,open:b.o,high:b.h,low:b.l,close:b.c}));
  const last=bars.at(-1)?.c??100;const precision=last<.01?8:last<1?6:last<100?4:2;c.cs.applyOptions({priceFormat:{type:'price',precision,minMove:10**(-precision)}});c.cs.setData(arr);c.vol.setData(bars.map(b=>({time:b.t/1000,value:b.v,color:b.c>=b.o?'#26bc9845':'#ef707d45'})));
  if(c.key!==key&&arr.length){c.chart.timeScale().setVisibleLogicalRange({from:Math.max(0,arr.length-100),to:arr.length+4});c.key=key;}
  c.lines.forEach(l=>c.cs.removePriceLine(l));c.lines=[];
  if(signal){for(const [label,price,color] of [['Entry',signal.entry,'#66a7ff'],['Take profit',signal.tp,'#20bc94'],['Stop loss',signal.stop,'#ef707d'],['FVG high',signal.top,'#a78bfa'],['FVG low',signal.bottom,'#a78bfa'],['Liquidity',signal.liquidity,'#e5aa5a'],['MSS',signal.mss,'#a3adbc']])if(Number.isFinite(price))c.lines.push(c.cs.createPriceLine({price,color,title:label,lineWidth:1,lineStyle:LineStyle.Dashed,axisLabelVisible:true}));}
 },[bars,signal,symbol,tf,theme]);
 return <div className="chart-container" ref={el}/>;
}
