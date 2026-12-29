"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),e=require("../stock/engine.js");
const fee=.0015,dates=i=>new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10);
const prices=Array.from({length:400},(_,i)=>[dates(i),100+i,1000,100+i,101+i,99+i]);
const curved=Array.from({length:400},(_,i)=>[dates(i),100+i*.15+Math.sin(i/7)*3,1000+i%23]);
const asOf=dates(399),near=(x,y,t=1e-8)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=t, x+" != "+y);
const fin=[{period:dates(50),published:dates(60),revenue:100,operatingIncome:-10,equity:40},{period:dates(200),published:dates(210),revenue:120,operatingIncome:12,equity:50,liabilities:25,currentAssets:40,currentLiabilities:20,operatingCashFlow:18,capex:5}];
const inds=[{period:"2023-01-01",published:"2023-02-01",demand:100,capacity:150},{period:"2024-01-01",published:"2024-02-01",demand:110,capacity:155},{period:"2025-01-01",published:"2025-02-01",demand:140,capacity:165,reportedUtilization:.8}];
const series=[1,2,3].map(n=>({id:"F"+n,prices:curved.map((r,i)=>[r[0],r[1]+Math.sin(i/(n+3))*n,r[2]])}));
const now=Date.parse("2026-12-24T15:00:00Z");
const quote={symbol:"X",price:101,volume:10,entitlement:"realtime",marketState:"open",exchangeTimestamp:new Date(now-1000).toISOString()};
const ctx={};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,"../stock/vendor/technicalindicators.js"),"utf8"),ctx);const lib=ctx.window;
const dcf={cashFlows:[110,121],discountRate:.1,terminalGrowth:.02,netDebt:30,shares:10};
const cases={
run:()=>{const r=e.run(prices.slice(0,220),fee);assert.equal(r.weights.length,5);near(r.hold,prices[219][1]/prices[165][1]-1);assert.ok(r.folds.length>=3&&Number.isFinite(r.walk.ret))},
crossSectionValidation:()=>{const d=e.crossSectionValidation([], {trainUntil:dates(230),testFrom:dates(231),testTo:dates(330),fee});assert.equal(d.status,"insufficient independent evidence");assert.equal(d.tradeReady,false);assert.equal(d.weights,null)},
outlook:()=>{const r=e.outlook(prices,fee);assert.equal(r.state,1);assert.equal(r.breakout,true);assert.equal(r.priorHigh,498);assert.ok(r.best&&r.best.eligible)},
fundamentals:()=>{const r=e.fundamentals(fin,asOf);near(r.operatingMargin,.1);near(r.freeCashFlow,13);near(r.debtEquity,.5);assert.equal(r.turnaround,true)},
validateOutlook:()=>{const r=e.validateOutlook(prices,fee,5);assert.ok(r.count>0);assert.equal(r.h,5)},
discover:()=>{const r=e.discover([{id:"X",prices,financials:fin,tradable:false}],fee,asOf)[0];assert.equal(r.status,"excluded");assert.equal(r.tradeReady,false);assert.throws(()=>e.discover([{id:"X",prices,tradable:false},{id:"X",prices,tradable:false}],fee,asOf),/unique symbol required/)},
portfolio:()=>{const r=e.portfolio(series,asOf,{maxWeight:.5,iterations:200});near(r.weights.reduce((a,b)=>a+b,0),1);assert.ok(r.weights.every(x=>x>=0&&x<=.5));assert.ok(r.annualVolatility<=r.equalWeightVolatility+1e-10);assert.equal(r.observations,252)},
assessQuote:()=>{const q=e.assessQuote(quote,now);assert.equal(q.fresh,true);assert.equal(q.ageMs,1000);assert.equal(e.assessQuote({...quote,marketState:"closed"},now).fresh,false)},
quoteFromAlpha:()=>{const q=e.quoteFromAlpha({"Global Quote":{"01. symbol":"X","05. price":"101","06. volume":"10","07. latest trading day":"2026-12-24"}},"X");assert.equal(q.price,101);assert.equal(q.fresh,false);assert.equal(q.tradeReady,false)},
technical:()=>{const r=e.technical(prices);near(r.rsi14,100);near(r.sma[5],497);near(r.macd,7,1e-5)},
validateHorizons:()=>{const r=e.validateHorizons(prices,fee);assert.deepEqual(r.map(x=>x.h),[5,20,60,120,252,504,756]);assert.equal(r.at(-1).count,0)},
industryStructure:()=>{const r=e.industryStructure(inds,"2025-03-01");near(r.demandGrowth,140/110-1);near(r.utilization,.8);assert.equal(e.industryStructure(inds,"2023-03-01").status,"insufficient")},
watchlist:()=>{assert.deepEqual(e.watchlist([{id:"B",status:"candidate"},{id:"C",status:"watch"}],["A"],2),["A","B"]);assert.throws(()=>e.watchlist([],["A","B"],1))},
intradayFlow:()=>{const r=e.intradayFlow([{time:now-10,price:100,size:3,side:"buy"},{time:now-5,price:104,size:1,side:"sell"}],now);near(r.vwap,101);near(r.imbalance,.5)},
liveDecision:()=>{const r=e.liveDecision({id:"X",status:"candidate",price:{priorHigh:100}},quote,{classifiedFraction:1,imbalance:.5,lastTime:now-10},now);assert.equal(r.state,"entry research");assert.equal(r.tradeReady,false);assert.equal(e.liveDecision({id:"X"}, {...quote,entitlement:"unverified"},null,now).state,"blocked")},
paperReplay:()=>{const r=e.paperReplay(prices.slice(0,200),fee,{maxHolding:20});assert.ok(r.trades.length>=2&&Number.isFinite(r.return));assert.equal(r.trades[0].side,"buy");assert.equal(r.trades.at(-1).side,"sell");assert.throws(()=>e.paperReplay(prices.slice(0,121),fee))},
integratedDiscovery:()=>{const r=e.integratedDiscovery([{id:"X",prices,financials:fin,industry:[]}],fee,asOf)[0];assert.notEqual(r.status,"candidate");assert.equal(r.range,null);assert.equal(r.tradeReady,false)},
portfolioWalkForward:()=>{const r=e.portfolioWalkForward(series.map(x=>({...x,prices:x.prices.slice(0,110)})),dates(109),{maxWeight:.5,step:20,fee});assert.ok(r.folds.length>=2&&Number.isFinite(r.return));assert.ok(r.folds.every(x=>x.trainedThrough<x.entry&&x.entry<=x.end))},
valuation:()=>{const r=e.valuation({netIncome:20,equity:100,revenue:200,interestBearingDebt:30,cash:10,ebitda:40,freeCashFlow:15,operatingIncome:25,interestExpense:5},{price:20,shares:10});near(r.marketCap,200);near(r.enterpriseValue,220);near(r.pe,10);near(r.evEbitda,5.5);near(r.interestCoverage,5)},
scanMarket:async()=>{const r=await e.scanMarket({list:async()=>[{id:"X",tradable:true,listed:dates(0)},{id:"Y",tradable:true,listed:dates(0)},{id:"Z",tradable:false,listed:dates(0)}],history:async x=>{if(x.id==="Y")throw Error("fixture provider failure");return {prices:prices.slice(0,30),financials:[]}}},asOf,{limit:2,concurrency:1});assert.equal(r.total,3);assert.equal(r.attempted,2);assert.equal(r.errors[0].id,"Y");assert.equal(r.results[0].status,"insufficient")},
researchEvidence:()=>{const x={url:"https://example.org/evidence",published:"2024-01-01",claim:"fixture only"};const r=e.researchEvidence([x,x,{...x,published:"2026-01-01"},{...x,url:"http://example.org/evidence"}],"2025-01-01");assert.equal(r.accepted.length,1);assert.equal(r.rejected,2);assert.equal(r.accepted[0].numericEligible,false)},
growthDynamics:()=>{const r=e.growthDynamics(inds,"2025-03-01");assert.equal(r.stage,"accelerating");assert.ok(r.change>0)},
discountedCashFlow:()=>{const r=e.discountedCashFlow(dcf),expected=110/1.1+121/(1.1**2)+121*1.02/(.1-.02)/(1.1**2);near(r.enterpriseValue,expected);near(r.perShare,(expected-30)/10);assert.throws(()=>e.discountedCashFlow({...dcf,terminalGrowth:.11}))},
changePoint:()=>{const a=Array.from({length:61},(_,i)=>[dates(i),100*Math.exp(.001*i+.019*Math.max(0,i-40))]);const r=e.changePoint(a,20);near(r.previousMean,.001);near(r.recentMean,.02);near(r.change,.019)},
reverseDCF:()=>{const p=e.discountedCashFlow(dcf).perShare;const r=e.reverseDCF({baseCashFlow:100,years:2,discountRate:.1,terminalGrowth:.02,netDebt:30,shares:10,price:p});near(r.growth,.1);near(r.impliedPrice,p)},
downsideRisk:()=>{const r=e.downsideRisk([-.2,-.1,...Array(18).fill(.01)],.1);near(r.varLoss,.1);near(r.cvarLoss,.15)},
bootstrapScenario:()=>{const a=Array.from({length:80},(_,i)=>[dates(i),100*1.01**i]);const r=e.bootstrapScenario(a,{horizon:5,paths:100,block:2,seed:17,fee});near(r.median,1.01**5*(1-fee)**2-1);near(r.low,r.high)},
regimePersistence:()=>{const r=e.regimePersistence(prices.slice(0,100));assert.equal(r.state,2);assert.equal(r.status,"insufficient persistence evidence");for(const row of r.transition)near(row.reduce((a,b)=>a+b,0),1)},
bayesianUpdate:()=>{near(e.bayesianUpdate(.2,.8,.1),2/3);assert.equal(e.bayesianUpdate(.5,0,0),null);assert.throws(()=>e.bayesianUpdate(2,.5,.5))},
multiTimeframe:()=>{const r=e.multiTimeframe(prices,prices);near(r[0].return,499/494-1);near(r[0].relativeStrength,0);assert.equal(r.at(-1).h,252)},
extendedIndicators:()=>{const r=e.extendedIndicators(prices,lib);assert.equal(r.status,"observed");near(r.bollinger20.middle,489.5);near(r.rsi14,100);assert.equal(e.extendedIndicators(prices,{}).status,"library unavailable")},
ohlcvIndicators:()=>{const r=e.ohlcvIndicators(prices,lib);assert.equal(r.status,"observed");near(r.atr14,2);near(r.adx14.adx,100,1e-6);near(r.vwap20,489.5);assert.equal(e.ohlcvIndicators(prices.map(x=>x.slice(0,3)),lib).status,"OHLCV missing")}
};
test("public API surface remains exact and every export has behavioral coverage",()=>{assert.equal(Object.keys(e).length,32);assert.deepEqual(Object.keys(e).sort(),Object.keys(cases).sort())});
for(const [name,fn] of Object.entries(cases))test("synthetic contract: "+name,fn);

test("venue totals preserve unknown volume and never fabricate ticks or VWAP",()=>{
 const sample={kind:"venue-cumulative-v1",time:100,buy:80,sell:20,total:125};
 const f=e.intradayFlow(sample,120,20);
 assert.equal(f.unknown,25);assert.equal(f.classifiedFraction,.8);assert.equal(f.imbalance,.6);
 assert.equal(f.count,null);assert.equal(f.vwap,null);
 assert.equal(e.intradayFlow({...sample,buy:0,sell:0},120,20).imbalance,null);
 for(const patch of [{time:99},{time:121},{total:99},{buy:-1},{sell:1.2},{buy:"80"}])
  assert.throws(()=>e.intradayFlow({...sample,...patch},120,20));
});
