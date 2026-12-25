"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),{replayAnnualEvidence}=require('../stock/annual-evidence-replay.cjs'),ACCOUNTS=require('../stock/financial-accounts.json');
const corpCode='00126380',firstYear=2024,make=(year,published,receipt)=>({corpCode,year,periodEnd:year+'-12-31',filing:{receiptNumber:receipt,published},archiveSHA256:'a'.repeat(64),numericMatch:true,matched:11,total:11,fields:Object.entries(ACCOUNTS).map(([key,spec])=>({key,reported:100,original:100,concept:spec.ids[0],status:'matched'}))});
const p=make(2024,'2025-03-11','20250311001085'),q=make(2025,'2026-03-10','20260310002820');
const version=x=>({published:x.filing.published,receiptNumber:x.filing.receiptNumber,url:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+x.filing.receiptNumber});
const cov={corpCode,from:'2024-01-01',cutoffBefore:'2026-12-25',complete:true,periods:[{period:'2024-12',versions:[version(p)]},{period:'2025-12',versions:[version(q)]}]};
test('date cutoff never uses same-day report, prior receipt values through existing fundamentals',()=>{const a=replayAnnualEvidence([p,q],cov,{corpCode,firstYear,asOf:'2026-03-10'}),b=replayAnnualEvidence([p,q],cov,{corpCode,firstYear,asOf:'2026-03-11'});assert.equal(a.rows.length,1);assert.equal(a.financialMetrics.period,'2024-12-31');assert.equal(b.rows.length,2);assert.equal(b.financialMetrics.period,'2025-12-31');assert.equal(b.numericCoverageVerified,true);assert.equal(b.pointInTimeVerified,false);assert.equal(b.tradeReady,false)});
test('correction without exact latest receipt proof blocks metrics rather than reusing stale values',()=>{const c=structuredClone(cov);c.periods[1].versions.push({published:'2026-04-01',receiptNumber:'20260401000001'});const d=replayAnnualEvidence([p,q],c,{corpCode,firstYear,asOf:'2026-04-02'});assert.equal(d.financialMetrics,null);assert.equal(d.numericCoverageVerified,false);assert.equal(d.missing[0].receipt,'20260401000001');assert.throws(()=>replayAnnualEvidence([p,q],{...cov,complete:false},{corpCode,firstYear,asOf:'2026-03-11'}),/incomplete/)});

test('local replay endpoint has no provider access and rejects foreign origin and oversized body',async()=>{
 const {createServer}=require('../stock/local-server.cjs'),port=18797,server=createServer({port,provider:new Proxy({},{get(){throw Error('unexpected provider call')}})});
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok)});
 const url='http://127.0.0.1:'+port+'/gyo-api/dart/annual-replay?corpCode='+corpCode+'&firstYear=2024&asOf=2026-03-11',headers={'X-GYO-Request':'1','Content-Type':'application/json'},body=JSON.stringify({proofs:[p,q],coverage:cov});
 try{
  assert.equal((await fetch(url)).status,403);
  assert.equal((await fetch(url,{headers})).status,405);
  assert.equal((await fetch(url,{method:'POST',headers:{...headers,Origin:'https://other.example'},body})).status,403);
  assert.equal((await fetch(url,{method:'POST',headers:{'X-GYO-Request':'1'},body})).status,415);
  assert.equal((await fetch(url,{method:'POST',headers,body:' '.repeat(257*1024)})).status,413);
  assert.equal((await fetch(url,{method:'POST',headers,body:'bad json'})).status,400);
  const res=await fetch(url,{method:'POST',headers,body});assert.equal(res.status,200);
  const d=await res.json();assert.equal(d.financialMetrics.period,'2025-12-31');assert.equal(d.externalRequests,0);assert.equal(d.tradeReady,false);assert.equal(d.pointInTimeVerified,false);assert.match(d.evidenceTrust,/not reauthenticated/);
 }finally{await new Promise(ok=>server.close(ok))}
});
test('stock screen sends user-selected evidence only to local route',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),html=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
 const script=html.match(/<script>\s*(\(function\(\)\{const \{run,outlook,[\s\S]*?\}\)\(\);)<\/script>/)?.[1];assert.ok(script);
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',files:[]});return elements.get(id)};
 let call;const ctx={document:{getElementById:el},location:{protocol:'http:',hostname:'127.0.0.1',port:'8796'},GYOStockResearch:require('../stock/engine.js'),URLSearchParams,Date,JSON,console,fetch:async(url,opts)=>{call={url,opts};return new Response(JSON.stringify({tradeReady:false,externalRequests:0}))}};ctx.globalThis=ctx;vm.runInNewContext(script,ctx);
 el('stockcorp').value=corpCode;el('stockreplayyear').value='2024';el('stockreplaydate').value='2026-03-11';const f=d=>({size:100,text:async()=>JSON.stringify(d)});el('stockreplayproofs').files=[f({rows:[p,q]})];el('stockreplaycoverage').files=[f(cov)];
 await el('stockreplayrun').onclick();assert.ok(call.url.startsWith('/gyo-api/dart/annual-replay?'));assert.equal(call.opts.method,'POST');assert.equal(JSON.parse(call.opts.body).proofs.length,2);assert.equal(JSON.parse(el('stockreplayout').textContent).tradeReady,false);
 call=null;ctx.location.hostname='example.com';await el('stockreplayrun').onclick();assert.equal(call,null);
});
