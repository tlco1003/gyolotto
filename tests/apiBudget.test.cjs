"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {makeBudget,ptNext}=require("../stock/api-budget.cjs");
const {createDirectProvider}=require("../stock/provider.cjs"),{createServer}=require("../stock/local-server.cjs");
const at=Date.parse("2026-12-25T13:48:10Z");
test("official Twelve credits queue to next minute and persist; daily cap 800",async()=>{
 let now=at,waits=[],calls=[];const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gyo-quota-")),file=path.join(dir,"budget.json");
 try{const opts={env:{},sleep:async ms=>{waits.push(ms);const target=now+ms;await new Promise(setImmediate);now=Math.max(now,target)}},reserve=makeBudget(file,()=>now,opts);
 const provider=createDirectProvider({env:{TWELVE_DATA_API_KEY:"test-only"},clock:()=>now,reserve,fetchImpl:async url=>{const symbol=url.searchParams.get("symbol");calls.push({symbol,minute:Math.floor(now/60000)});return new Response(JSON.stringify({status:"ok",meta:{symbol,interval:"1day",currency:"USD",exchange_timezone:"America/New_York"},values:[{datetime:"2026-12-25",open:"10",high:"11",low:"9",close:"10",volume:"10"}]}))}});
 await Promise.all(Array.from({length:10},(_,i)=>provider.adjustedHistory("A"+i,"2026-12-25")));
 assert.equal(calls.length,10);const perMinute={};for(const c of calls)perMinute[c.minute]=(perMinute[c.minute]||0)+1;assert.deepEqual(Object.values(perMinute).sort(),[2,8]);assert.ok(waits.some(x=>x===50000));
 await provider.adjustedHistory("A0","2026-12-25");assert.equal(calls.length,10);
 let resumed=makeBudget(file,()=>now,opts);assert.equal(resumed.snapshot().used.twelve,10);assert.equal(resumed.snapshot().remaining.twelve,790);
 await resumed("twelve",3);assert.equal(resumed.snapshot().used.twelve,13);
 for(let i=13;i<800;i++)await resumed("twelve");
 assert.equal(resumed.snapshot().remaining.twelve,0);assert.throws(()=>resumed("twelve"),/daily/);
 now=Date.parse("2026-12-26T00:00:00Z");await resumed("twelve");assert.equal(resumed.snapshot().used.twelve,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test("legacy counters preserved, Alpha 25, DART 20000 typical and Gemini provisional",()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"gyo-legacy-")),f=path.join(d,"budget.json");
 try{fs.writeFileSync(f,JSON.stringify({date:"2026-12-25",counts:{alpha:15,dart:58,gemini:2,twelve:6,twelveDemo:1}}));const b=makeBudget(f,()=>at,{env:{}});
 assert.equal(b.snapshot().used.alpha,15);assert.equal(b.snapshot().used.twelve,6);assert.equal(b.snapshot().minuteUsed.twelve,6);assert.equal(b.snapshot().used.gemini,2);
 for(let i=15;i<25;i++)b("alpha");assert.throws(()=>b("alpha"),/daily/);
 for(let i=58;i<65;i++)b("dart");assert.equal(b.snapshot().used.dart,65);assert.equal(b.snapshot().limits.dart,20000);
 assert.equal(b.snapshot().limits.gemini,5);assert.equal(b.snapshot().resetAt.alpha,null);assert.equal(b.snapshot().resetAt.twelve,"2026-12-26T00:00:00.000Z");
 assert.equal(b.snapshot().resetAt.gemini,"2026-12-26T08:00:00.000Z");
 assert.equal(new Date(ptNext(Date.parse("2026-07-01T12:00:00Z"))).toISOString(),"2026-07-02T07:00:00.000Z");
 }finally{fs.rmSync(d,{recursive:true,force:true})}
});
test("provider quota signals stop later requests and report persisted retry time",async()=>{
 let now=at,calls=0;const d=fs.mkdtempSync(path.join(os.tmpdir(),"gyo-restrict-")),f=path.join(d,"budget.json"),env={OPENDART_API_KEY:"test-only",TWELVE_DATA_API_KEY:"test-only",ALPHA_VANTAGE_API_KEY:"test-only"};
 try{let reserve=makeBudget(f,()=>now,{env});let p=createDirectProvider({env,clock:()=>now,reserve,fetchImpl:async url=>{calls++;if(url.hostname==="opendart.fss.or.kr")return new Response(JSON.stringify({status:"020"}));if(url.hostname==="api.twelvedata.com")return new Response("rate", {status:429,headers:{"Retry-After":"30"}});return new Response(JSON.stringify({Information:"rate limit reached"}))}});
 await assert.rejects(p.company("00126380"),/020/);await assert.rejects(p.company("00126381"),/restricted until/);assert.equal(calls,1);
 await assert.rejects(p.adjustedHistory("IBM","2026-12-25"),/429/);await assert.rejects(p.adjustedHistory("MSFT","2026-12-25"),/restricted until/);assert.equal(calls,2);
 await assert.rejects(p.history("IBM","2026-12-25"),/restricted/);await assert.rejects(p.history("MSFT","2026-12-25"),/restricted until/);assert.equal(calls,3);
 reserve=makeBudget(f,()=>now,{env});assert.equal(reserve.snapshot().blockedUntil.twelve,new Date(at+30000).toISOString());assert.throws(()=>reserve("dart"),/restricted until/);assert.throws(()=>reserve("alpha"),/restricted until/);
 now+=30000;await reserve("twelve");assert.equal(reserve.snapshot().used.twelve,2);assert.equal(reserve.snapshot().blockedUntil.twelve,null);
 }finally{fs.rmSync(d,{recursive:true,force:true})}
});
test("status is read-only and does not expose credentials",async()=>{
 const env={TWELVE_DATA_API_KEY:"never-expose"},p=createDirectProvider({env,clock:()=>at,fetchImpl:()=>{throw Error("unexpected outbound")}});const s=createServer({provider:p,port:18797});await new Promise(r=>s.listen(18797,"127.0.0.1",r));
 try{const response=await fetch("http://127.0.0.1:18797/gyo-api/status",{headers:{"X-GYO-Request":"1"}});assert.equal(response.status,200);const j=await response.json();assert.equal(j.limits.twelve,800);assert.equal(j.minuteLimits.twelve,8);assert.equal(j.used.twelve,0);assert.equal(j.tradeReady,false);assert.doesNotMatch(JSON.stringify(j),/never-expose/)}finally{await new Promise(r=>s.close(r))}
});
test("local HTTP forwards typed 429 with retryAt and no repeat provider call",async()=>{
 const env={OPENDART_API_KEY:"test-only"},p=createDirectProvider({env,clock:()=>at,fetchImpl:async()=>{calls++;return new Response(JSON.stringify({status:"020"}))}});let calls=0;
 const s=createServer({provider:p,port:18798});await new Promise(r=>s.listen(18798,"127.0.0.1",r));
 try{const h={"X-GYO-Request":"1"};for(const corp of ["00126380","00126381"]){const r=await fetch("http://127.0.0.1:18798/gyo-api/dart/company?corpCode="+corp,{headers:h});assert.equal(r.status,429);const j=await r.json();assert.equal(j.provider,"dart");assert.equal(j.retryAt,new Date(at+86400000).toISOString())}assert.equal(calls,1)}finally{await new Promise(r=>s.close(r))}
});
test("DART binary API 020 and Alpha CSV JSON quota errors are recognized",async()=>{
 const env={OPENDART_API_KEY:"test-only",ALPHA_VANTAGE_API_KEY:"test-only"};let calls=0;
 const p=createDirectProvider({env,clock:()=>at,fetchImpl:async u=>{calls++;return u.hostname==="opendart.fss.or.kr"?new Response("<result><status>020</status></result>"):new Response(JSON.stringify({Information:"Our standard API rate limit is 25 requests per day. Premium plans available."}))}});
 await assert.rejects(p.corpDirectory("Samsung"),/020/);await assert.rejects(p.company("00126380"),/restricted until/);
 await assert.rejects(p.list("IBM","2026-12-24"),/usage restricted/);await assert.rejects(p.history("IBM","2026-12-25"),/restricted until/);assert.equal(calls,2)
});
