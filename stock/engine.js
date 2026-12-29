(() => { // Keep stock internals out of the lottery page global scope.
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length, clamp=x=>Math.max(-1,Math.min(1,x));
function strategyEvaluator(a,fee){
const f=i=>{let c=a[i][1],p=a.slice(i-60,i),v=mean(p.slice(-20).map(x=>x[2])),rs=p.slice(1).map((x,j)=>x[1]/p[j][1]-1),m=mean(rs),vol=Math.sqrt(mean(rs.map(x=>(x-m)**2)));return [clamp(5*(c/a[i-20][1]-1)),clamp(5*(c/mean(p.map(x=>x[1]))-1)),clamp(10*(c/Math.max(...p.map(x=>x[1]))-1)),v?clamp(a[i][2]/v-1):0,clamp(-vol*10)]};
const fs=a.map((x,i)=>i>=60?f(i):null),score=(i,w)=>fs[i].reduce((s,x,j)=>s+x*w[j],0)/w.reduce((s,x)=>s+x,0);
function ev(w,b,e){let eq=1,peak=1,dd=0,pos=0,trades=0,curve=[1];for(let i=b;i<e;i++){let n=score(i-1,w)>0?1:0;trades+=Math.abs(n-pos);eq*=1-Math.abs(n-pos)*fee;dd=Math.max(dd,1-eq/peak);curve.push(eq);eq*=1+n*(a[i+1][1]/a[i][1]-1);pos=n;peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak);curve.push(eq)}eq*=1-pos*fee;trades+=pos;curve.push(eq);return {ret:eq-1,dd:Math.max(dd,1-eq/peak),trades,curve}}
return {f,fs,score,ev};
}
function optimizeWeights(obj){let w=[1,1,1,1,1],best=w.slice(),s=obj(w),bs=s,T=.25,seed=42;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};for(let i=0;i<300;i++){if(i&&i%75===0){w=best.slice();s=bs;T=.15}let c=w.map(x=>i%15===0?.05+rnd():Math.max(.05,Math.min(2,x+(rnd()*2-1)*.2))),q=obj(c);if(q>=s||rnd()<Math.exp((q-s)/T)){w=c;s=q}if(q>bs){best=c;bs=q}T*=.99}return best}
function run(a,fee){
const {f,fs,score,ev}=strategyEvaluator(a,fee);
const tune=end=>optimizeWeights(w=>{const r=ev(w,61,end);return r.ret-r.dd});
const split=Math.floor(a.length*.75),last=a.length-1,best=tune(split-1),folds=[];let eq=1,peak=1,dd=0,curve=[1],trades=0;const step=Math.max(1,Math.ceil((last-split)/4));for(let b=split;b<last;b+=step){let e=Math.min(last,b+step),w=tune(b-1),r=ev(w,b,e);folds.push({from:a[b][0],to:a[e][0],ret:r.ret,weights:w});for(let x of r.curve.slice(1)){let y=eq*x;peak=Math.max(peak,y);dd=Math.max(dd,1-y/peak);curve.push(y)}eq*=1+r.ret;trades+=r.trades}
const states=fs.map(x=>!x?null:x[0]>.05?2:x[0]<-.05?0:1),matrix=Array.from({length:3},()=>[0,0,0]);for(let i=61;i<=last;i++)matrix[states[i-1]][states[i]]++;const transition=matrix.map(row=>{let n=row.reduce((s,x)=>s+x,0);return n?row.map(x=>x/n):[null,null,null]});return {weights:best,signals:f(last),score:score(last,best),test:ev(best,split,last),baseline:ev([1,1,1,1,1],split,last),hold:a[last][1]/a[split][1]-1,from:a[split][0],to:a[last][0],folds,walk:{ret:eq-1,dd,trades,curve},transition,state:states[last],prices:a.map(x=>x[1])}}

function crossSectionValidation(universe,{trainUntil,testFrom,testTo,fee=.0015,minTrain=120,minTest=60}={}){
 const day=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 if(![trainUntil,testFrom,testTo].every(day)||!(trainUntil<testFrom&&testFrom<testTo)||!Number.isFinite(fee)||fee<0||fee>=.05||!Number.isInteger(minTrain)||minTrain<120||!Number.isInteger(minTest)||minTest<60)throw Error("invalid independent evaluation policy");
 if(!Array.isArray(universe)||universe.length>10||new Set(universe.map(x=>x.id)).size!==universe.length||universe.some(x=>!["train","holdout"].includes(x.role)))throw Error("invalid independent instrument groups");
 const criteria={minTrainSymbols:3,minHoldoutSymbols:2,minTrainObservations:minTrain,minHoldoutIntervals:minTest,trainUntil,testFrom,testTo,fee},train=[],holdout=[],missing=[];
 for(const x of universe){if(!x.id||!Array.isArray(x.rows)||x.rows.some((r,i)=>!Array.isArray(r)||!day(r[0])||!Number.isFinite(r[1])||r[1]<=0||!Number.isFinite(r[2])||r[2]<0||i&&r[0]<=x.rows[i-1][0])){missing.push({symbol:x.id,reason:"invalid observed rows"});continue}
  const a=x.rows.filter(r=>r[0]<=(x.role==="train"?trainUntil:testTo));
  if(x.role==="train"){if(a.length<minTrain){missing.push({symbol:x.id,reason:"insufficient training observations"});continue}train.push({id:x.id,a,ev:strategyEvaluator(a,fee).ev,provenance:x.basis||"unspecified"})}
  else{const begin=a.findIndex(r=>r[0]>=testFrom),end=a.length-1;if(begin<61||end-begin<minTest){missing.push({symbol:x.id,reason:"insufficient held-out intervals or warmup"});continue}holdout.push({id:x.id,a,begin,end,ev:strategyEvaluator(a,fee).ev,provenance:x.basis||"unspecified"})}
 }
 const counts={train:train.length,holdout:holdout.length},base={criteria,counts,missing,tradeReady:false,pointInTimeVerified:false,method:"one frozen weight vector trained only on earlier data from distinct instruments; holdout never retuned"};
 if(missing.length||train.length<3||holdout.length<2)return {...base,status:"insufficient independent evidence",weights:null,results:[]};
 const calendar=holdout[0].a.slice(holdout[0].begin,holdout[0].end+1).map(x=>x[0]).join("|");
 if(holdout.some(x=>x.a.slice(x.begin,x.end+1).map(r=>r[0]).join("|")!==calendar))return {...base,status:"unmatched held-out trading dates",weights:null,results:[]};
 const weights=optimizeWeights(w=>mean(train.map(x=>{const r=x.ev(w,61,x.a.length-1);return r.ret-r.dd})));
 const results=holdout.map(x=>{const r=x.ev(weights,x.begin,x.end),b=x.ev([1,1,1,1,1],x.begin,x.end),hold=(1-fee)**2*x.a[x.end][1]/x.a[x.begin][1]-1;return {symbol:x.id,from:x.a[x.begin][0],to:x.a[x.end][0],intervals:x.end-x.begin,strategyReturn:r.ret,equalWeightReturn:b.ret,netBuyHoldReturn:hold,maxDrawdown:r.dd,trades:r.trades,excessVsHold:r.ret-hold,excessVsBaseline:r.ret-b.ret,basis:x.provenance}});
 const summary={meanStrategyReturn:mean(results.map(x=>x.strategyReturn)),meanNetBuyHoldReturn:mean(results.map(x=>x.netBuyHoldReturn)),meanBaselineReturn:mean(results.map(x=>x.equalWeightReturn)),worstDrawdown:Math.max(...results.map(x=>x.maxDrawdown)),symbolsBeatingBoth:results.filter(x=>x.excessVsHold>0&&x.excessVsBaseline>0).length};
 return {...base,status:"independent research evaluation; not deployment approval",weights,results,summary,observedOutperformance:summary.meanStrategyReturn>summary.meanNetBuyHoldReturn&&summary.meanStrategyReturn>summary.meanBaselineReturn,limitation:"arithmetic mean of individual hypothetical returns; not a portfolio, no calibrated statistical confidence or live execution evidence"};
}

function outlook(a,fee){
 const n=a.length-1,c=a[n][1], horizons=[5,20,60,120,252,504,756], rows=[];
 const regime=i=>{let p=a[i][1]/a[i-20][1]-1,ma=mean(a.slice(i-59,i+1).map(x=>x[1]));return p>.01&&a[i][1]>ma?1:p<-.01&&a[i][1]<ma?-1:0};
 const state=regime(n),high=Math.max(...a.slice(n-60,n).map(x=>x[1])),ma=mean(a.slice(n-59,n+1).map(x=>x[1]));
 for(const h of horizons){let samples=[];for(let i=60;i+h<=n;i+=h){if(regime(i)!==state)continue;let ret=(1-fee)**2*a[i+h][1]/a[i][1]-1,peak=a[i][1],dd=0;for(let j=i+1;j<=i+h;j++){peak=Math.max(peak,a[j][1]);dd=Math.max(dd,1-a[j][1]/peak)}samples.push({ret,dd})}if(samples.length<10){rows.push({h,count:samples.length,eligible:false});continue}let sorted=samples.map(x=>x.ret).sort((x,y)=>x-y),q=p=>sorted[Math.floor((sorted.length-1)*p)],avg=mean(sorted),risk=mean(samples.map(x=>x.dd));rows.push({h,count:samples.length,eligible:true,avg,median:q(.5),low:sorted[Math.max(0,Math.floor((sorted.length+1)*.1)-1)],high:sorted[Math.min(sorted.length-1,Math.ceil((sorted.length+1)*.9)-1)],win:sorted.filter(x=>x>0).length/sorted.length,risk,utility:(avg-risk)/Math.sqrt(h)})}
 const best=rows.filter(x=>x.eligible&&x.avg>0&&x.utility>0).sort((x,y)=>y.utility-x.utility)[0]||null;
 return {state,close:c,breakout:c>high,priorHigh:high,ma,rows,best,entry:state===1&&c>high&&best?'진입 검토':state===-1?'신규 진입 제외':'관찰',exit:state===-1?'추세 훼손: 보유 가설 재검토':'추세 기준 유지',score:best?best.utility:null};
}


function fundamentals(rows,asOf){const a=rows.filter(x=>(x.publicationPrecision==="date-only"?x.published<asOf:x.published<=asOf)&&x.period<=asOf&&!["guidance","earnings-release"].includes(x.recordKind)).sort((x,y)=>x.period.localeCompare(y.period)||x.published.localeCompare(y.published));const byPeriod=new Map(),ambiguousPeriods=[];for(const x of a){if(!byPeriod.has(x.period))byPeriod.set(x.period,[]);byPeriod.get(x.period).push(x)}const unique=[];for(const [period,versions] of byPeriod){const last=versions.at(-1),tie=versions.filter(x=>x.published===last.published);if(tie.length>1&&tie.some(x=>x.publicationPrecision==="date-only")){ambiguousPeriods.push(period);continue}unique.push(last)}const c=unique.at(-1),p=unique.at(-2);if(!c)return {status:"missing",ambiguousPeriods};const ratio=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&y>0?x/y:null;return {status:"observed",period:c.period,ambiguousPeriods,equity:c.equity,capitalStable:Number.isFinite(c.equity)?c.equity>0:null,turnaround:p&&Number.isFinite(p.operatingIncome)&&Number.isFinite(c.operatingIncome)?p.operatingIncome<0&&c.operatingIncome>0:null,revenueGrowth:p&&Number.isFinite(c.revenue)&&p.revenue>0?c.revenue/p.revenue-1:null,operatingMargin:ratio(c.operatingIncome,c.revenue),debtEquity:ratio(c.liabilities,c.equity),currentRatio:ratio(c.currentAssets,c.currentLiabilities),freeCashFlow:Number.isFinite(c.operatingCashFlow)&&Number.isFinite(c.capex)&&c.capex>=0?c.operatingCashFlow-c.capex:null}}
function validateOutlook(a,fee,h=20){let records=[];for(let i=120;i+h<a.length;i+=h){const p=outlook(a.slice(0,i+1),fee),q=p.rows.find(x=>x.h===h);if(!q?.eligible)continue;const realized=(1-fee)**2*a[i+h][1]/a[i][1]-1;records.push({date:a[i][0],predicted:q.avg,realized,covered:realized>=q.low&&realized<=q.high})}return {h,count:records.length,mae:records.length?mean(records.map(x=>Math.abs(x.predicted-x.realized))):null,coverage:records.length?mean(records.map(x=>+x.covered)):null,records}}

function discover(universe,fee=.0015,asOf,policy={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(asOf))throw Error("asOf date required");
 if(!Number.isFinite(fee)||fee<0||fee>=.05)throw Error("invalid fee");
 const seen=new Set(),results=[];
 for(const item of universe){const id=item.id;if(typeof id!=="string"||!id||seen.has(id))throw Error("unique symbol required");seen.add(id);
 const reasons=[],unverified=[];if(item.tradable===false){results.push({id,status:"excluded",reasons:["not tradable"],tradeReady:false});continue}if(item.tradable!==true)unverified.push("tradability not verified");if(item.pointInTimeVerified!==true)unverified.push("point-in-time evidence not verified");
 const a=item.prices.filter(x=>x[0]<=asOf).slice().sort((x,y)=>x[0].localeCompare(y[0]));
 if(a.length<120||new Set(a.map(x=>x[0])).size!==a.length||a.some(x=>!Number.isFinite(x[1])||x[1]<=0||!Number.isFinite(x[2])||x[2]<0)){results.push({id,status:"insufficient",reasons:["invalid or insufficient price history"],missing:unverified,tradeReady:false});continue}
 const p=outlook(a,fee),f=fundamentals(item.financials||[],asOf);
 if(f.capitalStable===false)reasons.push("nonpositive equity");
 if(p.state===-1)reasons.push("downtrend");
 const missing=f.status!=="observed"||f.capitalStable===null||f.operatingMargin===null||f.revenueGrowth===null||unverified.length>0;
 const growth=f.turnaround===true||(f.revenueGrowth>0&&f.operatingMargin>0);
 const status=reasons.length?"excluded":missing?"unverified":!growth?"watch":p.entry==="진입 검토"?"candidate":"watch";
 const range=p.best?{low:p.close*(1+p.best.low)/(1-fee)**2,median:p.close*(1+p.best.median)/(1-fee)**2,high:p.close*(1+p.best.high)/(1-fee)**2}:null;
 results.push({id,status,reasons,missing:unverified,asOf,priceDate:a.at(-1)[0],financial:f,price:p,score:p.score,range:status==="candidate"?range:null,holdingDays:status==="candidate"?p.best?.h??null:null,tradeReady:false});
 }
 const order={candidate:0,watch:1,unverified:2,insufficient:3,excluded:4};
 return results.sort((a,b)=>order[a.status]-order[b.status]||(b.score??-Infinity)-(a.score??-Infinity)||a.id.localeCompare(b.id));
}

function portfolio(series,asOf,opts={}){
 const cap=opts.maxWeight??.35,iterations=opts.iterations??2000;
 if(!Number.isFinite(cap)||cap<=0||cap>1||!Number.isInteger(iterations)||iterations<1||iterations>10000)throw Error("invalid portfolio policy");
 const ids=series.map(x=>x.id);if(new Set(ids).size!==ids.length||!ids.length||ids.length*cap<1-1e-10)throw Error("infeasible diversification cap");
 const maps=series.map(x=>new Map(x.prices.filter(p=>p[0]<=asOf).map(p=>[p[0],p[1]])));
 const dates=[...maps[0].keys()].filter(d=>maps.every(m=>m.has(d))).sort().slice(-253);
 if(dates.length<61)throw Error("60 aligned returns required");
 const returns=maps.map(m=>dates.slice(1).map((d,i)=>{const a=m.get(dates[i]),b=m.get(d);if(!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<=0)throw Error("invalid price");return b/a-1}));
 const mu=returns.map(mean),cov=returns.map((a,i)=>returns.map((b,j)=>a.reduce((z,x,k)=>z+(x-mu[i])*(b[k]-mu[j]),0)/(a.length-1)*252));
 const corr=cov.map((a,i)=>a.map((x,j)=>cov[i][i]>0&&cov[j][j]>0?x/Math.sqrt(cov[i][i]*cov[j][j]):null));
 const risk=w=>w.reduce((z,x,i)=>z+x*w.reduce((v,y,j)=>v+y*cov[i][j],0),0);
 let w=ids.map(()=>1/ids.length),best=risk(w),seed=42;
 const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(let k=0;k<iterations;k++){const i=Math.floor(rnd()*w.length),j=Math.floor(rnd()*w.length);if(i===j)continue;const lim=Math.min(w[i],cap-w[j]),q=cov[i][i]+cov[j][j]-2*cov[i][j],g=k=>w.reduce((z,x,m)=>z+x*cov[k][m],0),d=q>0?Math.max(0,Math.min(lim,(g(i)-g(j))/q)):0;const c=w.slice();c[i]-=d;c[j]+=d;const v=risk(c);if(v<best){w=c;best=v}}
 return {ids,weights:w,observations:dates.length-1,from:dates[0],to:dates.at(-1),covariance:cov,correlation:corr,annualVolatility:Math.sqrt(Math.max(0,best)),equalWeightVolatility:Math.sqrt(Math.max(0,risk(ids.map(()=>1/ids.length)))),historicalAnnualMean:w.reduce((z,x,i)=>z+x*mu[i]*252,0),method:"historical minimum variance heuristic"};
}

function assessQuote(q,now=Date.now(),maxAgeMs=120000){
 if(!q||typeof q.symbol!=="string"||!q.symbol||!Number.isFinite(q.price)||q.price<=0||!Number.isFinite(q.volume)||q.volume<0)throw Error("invalid quote");
 const t=Date.parse(q.exchangeTimestamp||""),age=now-t;
 const fresh=q.entitlement==="realtime"&&q.marketState==="open"&&Number.isFinite(t)&&age>=0&&age<=maxAgeMs;
 return {...q,ageMs:Number.isFinite(age)?age:null,fresh,tradeReady:false,status:fresh?"fresh observation":q.marketState==="closed"?"market closed":"delayed or unverified"};
}
function quoteFromAlpha(data,symbol,receivedAt=new Date().toISOString()){
 const q=data["Global Quote"];if(!q||q["01. symbol"]?.toUpperCase()!==symbol.toUpperCase())throw Error("quote unavailable or symbol mismatch");
 const price=Number(q["05. price"]),volume=Number(q["06. volume"]);if(!q["05. price"]||!q["06. volume"])throw Error("missing quote fields");
 return assessQuote({symbol,price,volume,tradingDay:q["07. latest trading day"],receivedAt,source:"Alpha Vantage GLOBAL_QUOTE",exchangeTimestamp:null,entitlement:"unverified",marketState:"unknown"});
}

function technical(a){if(a.length<60)throw Error("60 prices required");const c=a.map(x=>x[1]);if(c.some(x=>!Number.isFinite(x)||x<=0))throw Error("invalid close");const ema=(v,n)=>{let x=mean(v.slice(0,n)),out=Array(n-1).fill(null).concat(x);for(let i=n;i<v.length;i++){x+=(v[i]-x)*2/(n+1);out.push(x)}return out};let gains=[],losses=[];for(let i=1;i<c.length;i++){let d=c[i]-c[i-1];gains.push(Math.max(0,d));losses.push(Math.max(0,-d))}let g=mean(gains.slice(0,14)),l=mean(losses.slice(0,14));for(let i=14;i<gains.length;i++){g=(13*g+gains[i])/14;l=(13*l+losses[i])/14}const e12=ema(c,12),e26=ema(c,26),mac=e26.slice(25).map((x,i)=>e12[i+25]-x),signal=ema(mac,9).at(-1),m=mac.at(-1);return {rsi14:l===0?g===0?50:100:100-100/(1+g/l),macd:m,signal,histogram:m-signal,sma:Object.fromEntries([5,20,60,120,200].map(n=>[n,c.length>=n?mean(c.slice(-n)):null])),high252:c.length>=252?Math.max(...c.slice(-252)):null}}
function validateHorizons(a,fee){return [5,20,60,120,252,504,756].map(h=>validateOutlook(a,fee,h))}
function industryStructure(rows,asOf){const a=rows.filter(x=>x.published<=asOf&&x.period<=asOf).sort((x,y)=>x.period.localeCompare(y.period)||x.published.localeCompare(y.published));const b=[...new Map(a.map(x=>[x.period,x])).values()],c=b.at(-1),p=b.at(-2);if(!p||!c)return {status:"insufficient"};const growth=k=>Number.isFinite(c[k])&&Number.isFinite(p[k])&&p[k]>0?c[k]/p[k]-1:null;return {status:"observed",period:c.period,demandGrowth:growth("demand"),productionGrowth:growth("production"),exportsGrowth:growth("exports"),capacityGrowth:growth("capacity"),revenueGrowth:growth("revenue"),capexGrowth:growth("capex"),utilization:Number.isFinite(c.reportedUtilization)?c.reportedUtilization:c.demandCapacityComparable===false?null:Number.isFinite(c.demand)&&c.capacity>0?c.demand/c.capacity:null}}

function watchlist(candidates,held=[],limit=20){if(!Number.isInteger(limit)||limit<1)throw Error("invalid limit");const ids=[...new Set(held)];if(ids.length>limit)throw Error("held positions exceed subscription capacity");for(const x of candidates){if(ids.length>=limit)break;if(x.status==="candidate"&&!ids.includes(x.id))ids.push(x.id)}return ids}
function intradayFlow(ticks,now=Date.now(),windowMs=300000){
// A cumulative venue report is one observation. Never turn totals into invented ticks.
if(!Array.isArray(ticks)&&ticks?.kind==="venue-cumulative-v1"){
 const {buy,sell,total,time}=ticks;
 if(![buy,sell,total,time,now,windowMs].every(v=>Number.isSafeInteger(v)&&v>=0)
    ||buy>total||sell>total-buy||time>now||now-time>windowMs)throw Error("invalid cumulative flow");
 const classified=buy+sell;
 return {basis:ticks.kind,count:null,buy,sell,unknown:total-classified,
  classifiedFraction:total?classified/total:null,imbalance:classified?(buy-sell)/classified:null,
  vwap:null,lastTime:time};
}
const a=ticks.filter(x=>Number.isFinite(x.time)&&x.time<=now&&x.time>=now-windowMs).sort((x,y)=>x.time-y.time);if(a.some(x=>!Number.isFinite(x.price)||x.price<=0||!Number.isFinite(x.size)||x.size<=0))throw Error("invalid trade");let buy=0,sell=0,unknown=0;for(const x of a){if(x.side==="buy")buy+=x.size;else if(x.side==="sell")sell+=x.size;else unknown+=x.size}const total=buy+sell+unknown;return {count:a.length,buy,sell,unknown,classifiedFraction:total?(buy+sell)/total:null,imbalance:buy+sell?(buy-sell)/(buy+sell):null,vwap:total?a.reduce((s,x)=>s+x.price*x.size,0)/total:null,lastTime:a.at(-1)?.time??null}}
function liveDecision(candidate,quote,flow,now=Date.now()){const q=assessQuote(quote,now);if(candidate.id!==q.symbol)throw Error("symbol mismatch");if(!q.fresh)return {state:"blocked",reason:q.status};if(candidate.status!=="candidate")return {state:"watch",reason:"candidate gate"};if(!flow||flow.lastTime===null||now-flow.lastTime>120000||flow.lastTime>now||flow.classifiedFraction<.8||flow.imbalance===null)return {state:"watch",reason:"insufficient classified recent trades"};return {state:q.price>candidate.price.priorHigh&&flow.imbalance>0?"entry research":"watch",reason:"experimental price and flow gate",tradeReady:false}}

function paperReplay(prices,fee=.0015,opts={}){
 const stop=opts.stop??.1,hold=opts.maxHolding??60;
 if(!Number.isFinite(fee)||fee<0||fee>=.05||!Number.isFinite(stop)||stop<=0||stop>=1||!Number.isInteger(hold)||hold<1)throw Error("invalid replay policy");
 if(prices.length<122||prices.some((x,i)=>!Number.isFinite(x[1])||x[1]<=0||i&&x[0]<=prices[i-1][0]))throw Error("invalid ordered prices");
 let cash=1,qty=0,entry=0,entryIndex=0,peak=1,dd=0;const trades=[],curve=[];
 for(let i=121;i<prices.length;i++){const p=prices[i][1],prev=prices[i-1][1],history=prices.slice(0,i),ma=mean(history.slice(-60).map(x=>x[1])),high=Math.max(...history.slice(-61,-1).map(x=>x[1]));let reason=null;
 if(qty&&(prev<ma||prev/entry-1<=-stop||i-entryIndex>=hold||i===prices.length-1)){reason=i===prices.length-1?"end of sample":prev<ma?"trend break":prev/entry-1<=-stop?"stop signal":"holding limit";cash=qty*p*(1-fee);qty=0;trades.push({date:prices[i][0],side:"sell",price:p,reason,equity:cash})}
 else if(!qty&&i<prices.length-1&&prev>high&&prev>ma){qty=cash*(1-fee)/p;cash=0;entry=p;entryIndex=i;trades.push({date:prices[i][0],side:"buy",price:p,reason:"prior close breakout"})}
 const eq=cash+qty*p;peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak);curve.push(eq)}
 return {return:cash-1,maxDrawdown:dd,trades,curve,execution:"next daily close proxy; no real orders"};
}

function integratedDiscovery(universe,fee,asOf){
 const base=discover(universe,fee,asOf),byId=new Map(universe.map(x=>[x.id,x]));
 return base.map(x=>{if(!x.price)return x;const item=byId.get(x.id),prices=item.prices.filter(p=>p[0]<=asOf).sort((a,b)=>a[0].localeCompare(b[0])),tech=technical(prices),industry=industryStructure(item.industry||[],asOf),f=x.financial;
 const reasons=[...x.reasons],missing=[...(x.missing||[])];if(item.industryDemandVerified!==true)missing.push("source-confirmed industry demand not verified");
 if(industry.demandGrowth==null||industry.capacityGrowth==null)missing.push("industry demand/capacity");
 if(f.freeCashFlow==null||f.debtEquity==null||f.currentRatio==null)missing.push("financial risk");
 if(f.freeCashFlow<0)reasons.push("negative free cash flow");
 if(f.currentRatio!==null&&f.currentRatio!==undefined&&f.currentRatio<1)reasons.push("current liabilities exceed current assets");
 const growth=industry.demandGrowth>0&&industry.demandGrowth>industry.capacityGrowth;
 const trend=tech.sma[20]>tech.sma[60]&&tech.macd>0;
 const status=x.status==="excluded"?"excluded":missing.length||x.status==="unverified"?"unverified":x.status==="candidate"&&growth&&trend&&!reasons.length?"candidate":"watch";
 return {...x,status,reasons,missing,industry,growthDynamics:growthDynamics(item.industry||[],asOf),regimeShift:changePoint(prices),timeframes:multiTimeframe(prices,item.benchmark||null),extended:extendedIndicators(prices),ohlcv:ohlcvIndicators(prices),technical:tech,holdingDays:status==="candidate"?x.holdingDays:null,range:status==="candidate"?x.range:null};
 }).sort((a,b)=>({candidate:0,watch:1,unverified:2,insufficient:3,excluded:4}[a.status]-({candidate:0,watch:1,unverified:2,insufficient:3,excluded:4}[b.status]))||(b.score??-Infinity)-(a.score??-Infinity));
}

function portfolioWalkForward(series,asOf,opts={}){
 const fee=opts.fee??.0015,cap=opts.maxWeight??.35,step=opts.step??20;
 if(!Number.isInteger(step)||step<1||!Number.isFinite(fee)||fee<0||fee>=.05)throw Error("invalid walk policy");
 const maps=series.map(x=>new Map(x.prices.filter(p=>p[0]<=asOf).map(p=>[p[0],p[1]])));if(!maps.length)throw Error("empty universe");
 const dates=[...maps[0].keys()].filter(d=>maps.every(m=>m.has(d))).sort();if(dates.length<82)throw Error("insufficient common history");
 let eq=1,baseline=1,peak=1,dd=0,weights=null,bw=null;const folds=[];
 for(let i=61;i<dates.length-1;i+=step){const end=Math.min(i+step,dates.length-1),p=portfolio(series,dates[i-1],{maxWeight:cap}),target=p.weights,bt=target.map(()=>1/target.length);
 const turnover=(a,b)=>a?a.reduce((z,x,j)=>z+Math.abs(x-b[j]),0):1;
 eq*=1-fee*turnover(weights,target);baseline*=1-fee*turnover(bw,bt);dd=Math.max(dd,1-eq/peak);weights=target.slice();bw=bt.slice();
 for(let k=i+1;k<=end;k++){const factors=maps.map(m=>m.get(dates[k])/m.get(dates[k-1]));if(factors.some(x=>!Number.isFinite(x)||x<=0))throw Error("invalid return");const f=weights.reduce((z,x,j)=>z+x*factors[j],0),b=bw.reduce((z,x,j)=>z+x*factors[j],0);eq*=f;baseline*=b;weights=weights.map((x,j)=>x*factors[j]/f);bw=bw.map((x,j)=>x*factors[j]/b);peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak)}
 folds.push({trainedThrough:dates[i-1],entry:dates[i],end:dates[end],weights:target,equity:eq});
 }
 eq*=1-fee;baseline*=1-fee;dd=Math.max(dd,1-eq/peak);return {return:eq-1,equalWeightReturn:baseline-1,maxDrawdown:dd,folds,method:"rolling up to 252 returns, next-close rebalance, terminal liquidation cost"};
}

function valuation(f,market){const ratio=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0?a/b:null;const cap=Number.isFinite(market.price)&&market.price>0&&Number.isFinite(market.shares)&&market.shares>0?market.price*market.shares:null;const ev=cap!==null&&Number.isFinite(f.interestBearingDebt)&&Number.isFinite(f.cash)?cap+f.interestBearingDebt-f.cash:null;return {marketCap:cap,enterpriseValue:ev,pe:ratio(cap,f.netIncome),pb:ratio(cap,f.equity),ps:ratio(cap,f.revenue),evEbitda:ratio(ev,f.ebitda),fcfYield:ratio(f.freeCashFlow,cap),interestCoverage:ratio(f.operatingIncome,f.interestExpense),netDebtEbitda:Number.isFinite(f.interestBearingDebt)&&Number.isFinite(f.cash)?ratio(f.interestBearingDebt-f.cash,f.ebitda):null}}
async function scanMarket(provider,asOf,opts={}){const limit=opts.limit??100,concurrency=opts.concurrency??3;if(!Number.isInteger(limit)||limit<1||!Number.isInteger(concurrency)||concurrency<1||concurrency>10)throw Error("invalid scan policy");const listing=await provider.list(asOf);if(!Array.isArray(listing))throw Error("invalid universe");const active=listing.filter(x=>x.tradable===true&&x.listed<=asOf&&(!x.delisted||x.delisted>asOf));if(new Set(active.map(x=>x.id)).size!==active.length)throw Error("duplicate listing");const selected=active.slice(0,limit),items=[],errors=[];let cursor=0;await Promise.all(Array.from({length:Math.min(concurrency,selected.length)},async()=>{while(cursor<selected.length){const x=selected[cursor++];try{const data=await provider.history(x,asOf);items.push({...data,id:x.id,tradable:true})}catch(e){errors.push({id:x.id,error:String(e.message||e)})}}}));return {asOf,total:listing.length,active:active.length,attempted:selected.length,unscanned:active.length-selected.length,errors,results:integratedDiscovery(items,opts.fee??.0015,asOf)}}

function researchEvidence(rows,asOf){const seen=new Set(),accepted=[],rejected=[];for(const x of rows){if(!x||typeof x.url!=="string"||!/^https:\/\/[^/\s]+\/\S+/.test(x.url)||!Number.isFinite(Date.parse(x.published))||Date.parse(x.published)>Date.parse(asOf)||typeof x.claim!=="string"||!x.claim.trim()){rejected.push(x);continue}const key=x.url+"|"+x.claim;if(seen.has(key))continue;seen.add(key);accepted.push({url:x.url,published:x.published,claim:x.claim,category:x.category||"unknown",verification:"unverified",numericEligible:false})}return {accepted,rejected:rejected.length}}

function growthDynamics(rows,asOf,key="demand",lag=1){if(!Number.isInteger(lag)||lag<1)throw Error("invalid lag");
 const a=[...new Map(rows.filter(x=>x.published<=asOf&&x.period<=asOf).sort((a,b)=>a.published.localeCompare(b.published)).map(x=>[x.period,x])).values()].sort((a,b)=>a.period.localeCompare(b.period));
 const rates=[];for(let i=lag;i<a.length;i++){const t=(Date.parse(a[i].period)-Date.parse(a[i-lag].period))/(365.2425*86400000),v=a[i][key],p=a[i-lag][key];if(t>0&&Number.isFinite(v)&&Number.isFinite(p)&&v>0&&p>0)rates.push({period:a[i].period,annualLogGrowth:Math.log(v/p)/t});else rates.push({period:a[i].period,annualLogGrowth:null})}
 const last=rates.at(-1)?.annualLogGrowth??null,prev=rates.at(-2)?.annualLogGrowth??null,change=last===null||prev===null?null:last-prev;
 return {rates,growth:last===null?null:Math.expm1(last),change,stage:change===null?"insufficient":last<0?"contraction":last===0?"flat":change>0?"accelerating":change<0?"decelerating":"steady"};
}
function discountedCashFlow({cashFlows,discountRate,terminalGrowth,netDebt,shares}){if(!Array.isArray(cashFlows)||!cashFlows.length||cashFlows.some(x=>!Number.isFinite(x))||![discountRate,terminalGrowth,netDebt,shares].every(Number.isFinite)||discountRate<=0||terminalGrowth<=-1||discountRate<=terminalGrowth||shares<=0||cashFlows.at(-1)<=0)throw Error("invalid DCF assumptions");const pv=cashFlows.reduce((s,x,i)=>s+x/(1+discountRate)**(i+1),0),terminal=cashFlows.at(-1)*(1+terminalGrowth)/(discountRate-terminalGrowth)/(1+discountRate)**cashFlows.length;return {enterpriseValue:pv+terminal,equityValue:pv+terminal-netDebt,perShare:(pv+terminal-netDebt)/shares,terminalShare:terminal/(pv+terminal),assumptions:{cashFlows,discountRate,terminalGrowth,netDebt,shares}}}
function changePoint(prices,window=20){if(!Number.isInteger(window)||window<5||prices.length<2*window+1||prices.some(x=>!Number.isFinite(x[1])||x[1]<=0))throw Error("invalid change point inputs");const r=prices.slice(1).map((x,i)=>Math.log(x[1]/prices[i][1])),a=r.slice(-2*window,-window),b=r.slice(-window),ma=mean(a),mb=mean(b),variance=(v,m)=>v.reduce((s,x)=>s+(x-m)**2,0)/(v.length-1),se=Math.sqrt((variance(a,ma)+variance(b,mb))/window);return {previousMean:ma,recentMean:mb,change:mb-ma,standardized:se>1e-12?(mb-ma)/se:null,window,method:"two-window descriptive shift; not calibrated significance"}}

function reverseDCF({baseCashFlow,years,discountRate,terminalGrowth,netDebt,shares,price,minGrowth=-.9,maxGrowth=2}){if(!Number.isFinite(baseCashFlow)||baseCashFlow<=0||!Number.isInteger(years)||years<1||years>30||!Number.isFinite(price)||price<=0||minGrowth<=-1||maxGrowth<=minGrowth)throw Error("invalid reverse DCF");const value=g=>discountedCashFlow({cashFlows:Array.from({length:years},(_,i)=>baseCashFlow*(1+g)**(i+1)),discountRate,terminalGrowth,netDebt,shares}).perShare;let lo=minGrowth,hi=maxGrowth;if(price<value(lo)||price>value(hi))return {growth:null,status:"outside search bounds"};for(let i=0;i<80;i++){const mid=(lo+hi)/2;if(value(mid)<price)lo=mid;else hi=mid}const growth=(lo+hi)/2;return {growth,impliedPrice:value(growth),status:"conditional estimate"}}
function downsideRisk(returns,alpha=.05){if(!Array.isArray(returns)||returns.length<20||returns.some(x=>!Number.isFinite(x))||!(alpha>0&&alpha<1))throw Error("invalid risk sample");const a=returns.slice().sort((x,y)=>x-y),n=alpha*a.length,k=Math.floor(n),fraction=n-k,tail=(a.slice(0,k).reduce((s,x)=>s+x,0)+(fraction?a[k]*fraction:0))/n;return {varLoss:-a[Math.max(0,Math.ceil(n-4*Number.EPSILON*Math.max(1,n))-1)],cvarLoss:-tail,alpha,observations:a.length,tailObservations:n}}
function bootstrapScenario(prices,{horizon=20,paths=2000,block=5,seed=42,fee=.0015}={}){if(!Number.isInteger(horizon)||horizon<1||horizon>756||!Number.isInteger(paths)||paths<100||paths>10000||!Number.isInteger(block)||block<1||prices.length<Math.max(61,block+1)||prices.some(x=>!Number.isFinite(x[1])||x[1]<=0)||!Number.isFinite(fee)||fee<0||fee>=.05)throw Error("invalid scenario");const r=prices.slice(1).map((x,i)=>Math.log(x[1]/prices[i][1]));let state=seed>>>0;const rnd=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296};const out=[],mr=mean(r),se=Math.sqrt(r.reduce((z,x)=>z+(x-mr)**2,0)/(r.length-1)/r.length);for(let p=0;p<paths;p++){let sum=horizon*se*Math.sqrt(-2*Math.log(1-rnd()))*Math.cos(2*Math.PI*rnd());for(let i=0;i<horizon;){const j=Math.floor(rnd()*(r.length-block+1));for(let k=0;k<block&&i<horizon;k++,i++)sum+=r[j+k]}out.push(Math.exp(sum)*(1-fee)**2-1)}out.sort((a,b)=>a-b);return {horizon,paths,low:out[Math.floor(.1*(paths-1))],median:out[Math.floor(.5*(paths-1))],high:out[Math.floor(.9*(paths-1))],positiveFraction:out.filter(x=>x>0).length/paths,...downsideRisk(out),method:"historical block bootstrap with drift uncertainty; not calibrated forecast"}}

function regimePersistence(prices,{window=20,threshold=.02,maxHorizon=120}={}){
 if(!Number.isInteger(window)||window<2||!Number.isInteger(maxHorizon)||maxHorizon<1||maxHorizon>756||!Number.isFinite(threshold)||threshold<=0||prices.length<window+40||prices.some((p,i)=>!Number.isFinite(p[1])||p[1]<=0||i&&p[0]<=prices[i-1][0]))throw Error("invalid regime history");
 const states=prices.slice(window).map((p,i)=>{const r=p[1]/prices[i][1]-1;return r>threshold?2:r< -threshold?0:1});
 const counts=Array.from({length:3},()=>[0,0,0]);for(let i=1;i<states.length;i++)counts[states[i-1]][states[i]]++;
 const transition=counts.map(row=>row.map(x=>(x+1)/(row.reduce((a,b)=>a+b,0)+3)));
 const runs=[];let start=0;for(let i=1;i<=states.length;i++){if(i===states.length||states[i]!==states[start]){runs.push({state:states[start],duration:i-start,censored:i===states.length||start===0,leftCensored:start===0});start=i}}
 const current=runs.at(-1),sample=runs.filter(x=>x.state===current.state&&!x.leftCensored&&x!==current),curve=[];let survival=1;
 for(let t=1;t<=maxHorizon;t++){const atRisk=sample.filter(x=>x.duration>=t).length,events=sample.filter(x=>x.duration===t&&!x.censored).length;if(!atRisk)break;survival*=1-events/atRisk;curve.push({day:t,atRisk,events,survival})}
 const atAge=curve.find(x=>x.day===current.duration),conditional=curve.filter(x=>x.day>current.duration).map(x=>({additionalDays:x.day-current.duration,probability:atAge&&atAge.survival>0?x.survival/atAge.survival:null}));
 return {state:current.state,age:current.duration,counts,transition,completedRuns:sample.length,curve,conditional:sample.length>=10?conditional:[],status:sample.length>=10&&conditional.length?"historical estimate":"insufficient persistence evidence",method:"observed regime transitions with Dirichlet smoothing; completed-run empirical survival"};
}
function bayesianUpdate(prior,likelihoodPositive,likelihoodNegative){if(![prior,likelihoodPositive,likelihoodNegative].every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw Error("invalid probability");const a=prior*likelihoodPositive,b=(1-prior)*likelihoodNegative;return a+b>0?a/(a+b):null}

function multiTimeframe(prices,benchmark=null){if(prices.length<60||prices.some((p,i)=>!Number.isFinite(p[1])||p[1]<=0||i&&p[0]<=prices[i-1][0]))throw Error("invalid timeframe prices");const c=prices.at(-1)[1],bm=benchmark?new Map(benchmark.map(p=>[p[0],p[1]])):null;return [5,20,60,120,252].map(h=>{if(prices.length<=h)return {h,status:"insufficient"};const start=prices.at(-1-h),end=prices.at(-1),r=c/start[1]-1,window=prices.slice(-h-1),logs=window.slice(1).map((p,i)=>Math.log(p[1]/window[i][1])),mu=mean(logs),vol=Math.sqrt(logs.reduce((z,x)=>z+(x-mu)**2,0)/(h-1)*252),b0=bm?.get(start[0]),b1=bm?.get(end[0]),relative=Number.isFinite(b0)&&b0>0&&Number.isFinite(b1)&&b1>0?(1+r)/(b1/b0)-1:null;return {h,status:"observed",return:r,annualVolatility:vol,relativeStrength:relative,aboveMean:c>mean(window.slice(1).map(p=>p[1]))}})}

function extendedIndicators(prices,lib=globalThis.window){if(!lib||typeof lib.bollingerbands!=="function"||typeof lib.obv!=="function"||typeof lib.roc!=="function")return {status:"library unavailable"};if(prices.length<60||prices.some(p=>!Number.isFinite(p[1])||p[1]<=0||!Number.isFinite(p[2])||p[2]<0))throw Error("invalid indicator data");const values=prices.map(p=>p[1]),volume=prices.map(p=>p[2]),bb=lib.bollingerbands({period:20,stdDev:2,values}).at(-1);return {status:"observed",source:"technicalindicators upstream ES6",bollinger20:bb?{middle:bb.middle,upper:bb.upper,lower:bb.lower,percentB:Number.isFinite(bb.pb)?bb.pb:null}:null,obv:lib.obv({close:values,volume}).at(-1)??null,roc20:lib.roc({period:20,values}).at(-1)??null,rsi14:lib.rsi({period:14,values}).at(-1)??null}}

function ohlcvIndicators(prices,lib=globalThis.window){if(!lib||typeof lib.atr!=="function"||typeof lib.adx!=="function"||typeof lib.mfi!=="function"||typeof lib.vwap!=="function")return {status:"library unavailable"};if(prices.length<60)return {status:"insufficient"};if(prices.some(p=>p.length<6||![p[1],p[2],p[3],p[4],p[5]].every(Number.isFinite)))return {status:"OHLCV missing"};if(prices.some(p=>p[4]<Math.max(p[1],p[3])||p[5]>Math.min(p[1],p[3])||p[5]<=0||p[2]<0))throw Error("invalid OHLCV");const close=prices.map(p=>p[1]),volume=prices.map(p=>p[2]),high=prices.map(p=>p[4]),low=prices.map(p=>p[5]),input={high,low,close,volume,period:14},last=a=>a.at(-1)??null;return {status:"observed",atr14:last(lib.atr(input)),adx14:last(lib.adx(input)),mfi14:last(lib.mfi(input)),vwap20:last(lib.vwap({high:high.slice(-20),low:low.slice(-20),close:close.slice(-20),volume:volume.slice(-20)})),vwapBasis:"daily typical price approximation, not intraday execution VWAP"}}
const api=Object.freeze({run,crossSectionValidation,outlook,fundamentals,validateOutlook,discover,portfolio,assessQuote,quoteFromAlpha,technical,validateHorizons,industryStructure,watchlist,intradayFlow,liveDecision,paperReplay,integratedDiscovery,portfolioWalkForward,valuation,scanMarket,researchEvidence,growthDynamics,discountedCashFlow,changePoint,reverseDCF,downsideRisk,bootstrapScenario,regimePersistence,bayesianUpdate,multiTimeframe,extendedIndicators,ohlcvIndicators});
if(typeof module!=="undefined"&&module.exports)module.exports=api;
if(typeof globalThis!=="undefined")globalThis.GYOStockResearch=api;

})();
