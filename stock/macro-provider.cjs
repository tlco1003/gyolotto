"use strict";
const {textBounded}=require('./industry-provider.cjs');
const SPEC=Object.freeze({
  policyRate:{id:'DFF',unit:'percent, effective federal funds rate, daily',frequency:'daily',source:'Federal Reserve Board'},
  yieldSpread:{id:'T10Y2Y',unit:'percentage points, 10-year minus 2-year Treasury',frequency:'daily',source:'Federal Reserve Board via FRED'},
  cpi:{id:'CPIAUCSL',unit:'index 1982-1984=100, seasonally adjusted',frequency:'monthly',source:'Bureau of Labor Statistics'},
  unemployment:{id:'UNRATE',unit:'percent, seasonally adjusted',frequency:'monthly',source:'Bureau of Labor Statistics'}
});
function parseMacroCsv(text,spec,asOf){
 const lines=text.trim().split(/\r?\n/),header=lines.shift()?.replace(/^\uFEFF/,'');
 if(header!=='observation_date,'+spec.id||lines.length>2000)throw Error('macro CSV schema mismatch');
 const seen=new Set(),rows=[];
 for(const line of lines){const a=line.split(','),d=a[0],date=new Date(d+'T00:00:00Z');
  if(a.length!==2||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==d||seen.has(d)||spec.frequency==='monthly'&&!d.endsWith('-01'))throw Error('macro invalid observation');
  seen.add(d);if(a[1]==='.'||a[1]==='')continue;
  const v=Number(a[1]);if(!/^-?\d+(?:\.\d+)?$/.test(a[1])||!Number.isFinite(v)||spec.id==='CPIAUCSL'&&v<=0||spec.id==='UNRATE'&&(v<0||v>100)||spec.id==='DFF'&&v<0)throw Error('macro invalid value');
  if(d<=asOf)rows.push({period:d,value:v});
 }
 rows.sort((a,b)=>a.period.localeCompare(b.period));if(!rows.length)throw Error('macro source has no observations');return rows;
}
async function fetchMacro(asOf,{fetchImpl=fetch,clock=Date.now}={}){
 const observedAt=new Date(clock()).toISOString();if(asOf!==observedAt.slice(0,10))throw Error('macro current snapshot only; publication vintages not verified');
 const series={};
 for(const [key,spec] of Object.entries(SPEC)){
  const url=new URL('https://fred.stlouisfed.org/graph/fredgraph.csv');url.searchParams.set('id',spec.id);url.searchParams.set('cosd',String(Number(asOf.slice(0,4))-(spec.frequency==='daily'?1:3))+'-01-01');
  let r;try{r=await fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(15000)})}catch{throw Error('macro source network unavailable')}
  const rows=parseMacroCsv(await textBounded(r,64*1024),spec,asOf),last=rows.at(-1),prior=rows.at(-2),yearAgo=rows.find(x=>x.period===String(Number(last.period.slice(0,4))-1)+last.period.slice(4));
  series[key]={...spec,url:'https://fred.stlouisfed.org/series/'+spec.id,latest:last,previous:prior??null,change:prior?last.value-prior.value:null,changeUnit:spec.id==='CPIAUCSL'?'index points':'percentage points',observations:rows.length,yearAgo:yearAgo??null,yearOverYearPercent:spec.id==='CPIAUCSL'&&yearAgo?(last.value/yearAgo.value-1)*100:null,availabilityDate:null,rows:rows.slice(-24)};
 }
 return {scope:'US macroeconomic context',asOf,observedAt,series,source:'Federal Reserve / BLS observations via FRED; current revised snapshot',availability:'observation periods are not publication dates; actual publication vintage unavailable',pointInTimeVerified:false,tradeReady:false};
}
module.exports={SPEC,parseMacroCsv,fetchMacro};
