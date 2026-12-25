"use strict";
// Explicit read-only test. Requires local encrypted credentials loaded by START_GYO_LOCAL.
const {createDirectProvider}=require("../stock/provider.cjs"),{makeBudget,makeHistoryStore}=require("../stock/local-server.cjs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict");
if(process.env.GYO_LIVE_READ_TEST!=="1")throw Error("Explicit local live read test required");
const base=process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,"GYO"):path.join(os.homedir(),".gyo");
const p=createDirectProvider({reserve:makeBudget(path.join(base,"api-budget.json")),historyStore:makeHistoryStore(path.join(base,"daily-raw-observed-history.json"))}),asOf=new Date().toISOString().slice(0,10),year=Number(asOf.slice(0,4))-1;
(async()=>{const results=[];
 for(const [name,fn] of [
 ["history",async()=>{const d=await p.history("IBM",asOf);assert.ok(d.rows.length>0);return {rows:d.rows.length,priceDate:d.priceDate,basis:d.basis,strategyReady:d.eligibleForExistingAnalysis}}],
 ["quote",async()=>{const d=await p.quote("IBM");assert.equal(d.tradeReady,false);return {symbol:d.symbol,date:d.tradingDay,realtime:d.fresh}}],
 ["company",async()=>{const d=await p.company("00126380");assert.equal(d.stockCode,"005930");return {stockCode:d.stockCode}}],
 ["disclosures",async()=>{const d=await p.disclosures("00126380",asOf);return {items:d.items.length}}],
 ["financials",async()=>{const d=await p.financials("00126380",year);return {year,accounts:Object.values(d.financials).filter(Number.isFinite).length,pointInTimeVerified:d.pointInTimeVerified}}],
 ["listing",async()=>{const d=await p.list("IBM",asOf);return {activeCount:d.activeCount,matching:d.items.length}}],
 ["news",async()=>{const d=await p.news("IBM",asOf);return {articles:d.articles.length}}],
 ["gemini",async()=>{const d=await p.summarize("IBM",asOf);return {articles:d.articles.length,generated:!!d.summary,status:d.status}}],
 ]){try{results.push({name,ok:true,...await fn()})}catch(e){results.push({name,ok:false,error:String(e.message).slice(0,140)})}}
 console.log(JSON.stringify({asOf,results,tradeReady:false},null,2));if(results.some(x=>!x.ok))process.exitCode=2;
})().catch(()=>{console.error("read-only smoke failed");process.exitCode=1});
