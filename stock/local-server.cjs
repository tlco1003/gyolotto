"use strict";
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {createDirectProvider,LIMITS}=require("./provider.cjs");
const {makeXbrlStore}=require("./xbrl-evidence.cjs");
const {replayAnnualEvidence}=require("./annual-evidence-replay.cjs");
const REPLAY_MAX_BYTES=256*1024;
function readEvidenceBody(req){return new Promise((resolve,reject)=>{let size=0,parts=[];req.on("data",chunk=>{size+=chunk.length;if(size>REPLAY_MAX_BYTES){parts=[];reject(Error("invalid local evidence body size"));return}parts.push(chunk)});req.on("end",()=>{if(size>REPLAY_MAX_BYTES)return;try{resolve(JSON.parse(Buffer.concat(parts).toString("utf8")))}catch{reject(Error("invalid local evidence JSON"))}});req.on("error",reject);req.on("aborted",()=>reject(Error("invalid incomplete local evidence request")))})}
function makeBudget(file,clock=Date.now){
 return name=>{
  if(!Object.hasOwn(LIMITS,name))throw Error("unknown provider");
  const today=new Date(clock()).toISOString().slice(0,10);
  let state={date:today,counts:{}};
  if(fs.existsSync(file)){const old=JSON.parse(fs.readFileSync(file,"utf8"));if(old.date===today)state=old}
  const n=state.counts[name]||0;if(!Number.isSafeInteger(n)||n<0||n>=LIMITS[name])throw Error(name+" daily local request limit reached");
  state.counts[name]=n+1;fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+".tmp";fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600});fs.renameSync(temp,file);
 };
}
function makeHistoryStore(file,maxSymbols=30,maxRows=400,clock=Date.now){
 if(!Number.isInteger(maxSymbols)||maxSymbols<1||maxSymbols>50||!Number.isInteger(maxRows)||maxRows<100||maxRows>1000)throw Error("invalid history bounds");
 const store=(symbol,rows)=>{
  let all={};if(fs.existsSync(file)){const d=JSON.parse(fs.readFileSync(file,"utf8"));if(!d||typeof d!=="object"||Array.isArray(d))throw Error("invalid local history");all=d}
  const old=all[symbol]?.rows||[];const merged=[...new Map([...old,...rows].map(r=>[r[0],r])).values()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-maxRows);
  delete all[symbol];all[symbol]={at:clock(),rows:merged};
  const keys=Object.keys(all).sort((a,b)=>all[b].at-all[a].at||a.localeCompare(b));const keep=new Set(keys.slice(0,maxSymbols));keep.add(symbol);if(keep.size>maxSymbols)keep.delete(keys.filter(k=>k!==symbol&&keep.has(k)).at(-1));for(const k of Object.keys(all))if(!keep.has(k))delete all[k];
  fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+".tmp";fs.writeFileSync(tmp,JSON.stringify(all),{mode:0o600});fs.renameSync(tmp,file);return merged;
 };
 store.read=symbol=>{if(!fs.existsSync(file)||fs.statSync(file).size>4*1024*1024)return null;let entry;try{entry=JSON.parse(fs.readFileSync(file,"utf8"))[symbol]}catch{return null}if(!entry||!Number.isFinite(entry.at)||entry.at>clock()||!Array.isArray(entry.rows)||!entry.rows.length||entry.rows.length>maxRows||entry.rows.some((r,i)=>!Array.isArray(r)||r.length!==6||!/^\d{4}-\d{2}-\d{2}$/.test(r[0])||!r.slice(1).every(Number.isFinite)||r[1]<=0||r[2]<0||r[3]<=0||r[4]<Math.max(r[1],r[3])||r[5]<=0||r[5]>Math.min(r[1],r[3])||i&&r[0]<=entry.rows[i-1][0]))return null;return entry};return store;
}
function makeDirectoryStore(file,clock=Date.now){return {read(){if(!fs.existsSync(file))return null;const st=fs.statSync(file);if(st.size>8*1024*1024)return null;let d;try{d=JSON.parse(fs.readFileSync(file,"utf8"))}catch{return null}const at=Date.parse(d.observedAt);if(!Number.isFinite(at)||at>clock()||clock()-at>=86400000||!Array.isArray(d.items)||!d.items.length||d.items.length>20000||d.items.some(x=>!/^\d{8}$/.test(x.corpCode)||!/^\d{6}$/.test(x.stockCode)||!/^\d{8}$/.test(x.modified)||typeof x.name!=="string"||typeof x.englishName!=="string"))return null;return d},write(d){const raw=JSON.stringify(d);if(Buffer.byteLength(raw)>8*1024*1024)throw Error("DART directory cache too large");fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+".tmp";fs.writeFileSync(temp,raw,{mode:0o600});fs.renameSync(temp,file)}}}
const assets=Object.freeze({"/":"index.html","/index.html":"index.html","/stock/engine.js":"stock/engine.js","/stock/conditional-risk.cjs":"stock/conditional-risk.cjs","/stock/vendor/technicalindicators.js":"stock/vendor/technicalindicators.js"});
function createServer({provider,port=8796,root=path.resolve(__dirname,"..")}={}){
 const host="127.0.0.1:"+port,origin="http://"+host;
 const server=http.createServer(async(req,res)=>{
  const send=(status,body,type="application/json; charset=utf-8")=>{res.writeHead(status,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});res.end(type.startsWith("application/json")?JSON.stringify(body):body)};
  try{
   if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin){send(403,{error:"local origin required"});return}
   const u=new URL(req.url,origin);
   if(req.method==="GET"&&Object.hasOwn(assets,u.pathname)){
    const f=assets[u.pathname],mime=f.endsWith(".html")?"text/html; charset=utf-8":"application/javascript; charset=utf-8";
    send(200,fs.readFileSync(path.join(root,f)),mime);return;
   }
   if(!u.pathname.startsWith("/gyo-api/")){send(404,{error:"not found"});return}
   if(req.headers["x-gyo-request"]!=="1"){send(403,{error:"explicit same-origin request required"});return}
   const q=u.searchParams,x=q.get("symbol"),d=q.get("asOf"),corp=q.get("corpCode");
   if(u.pathname==="/gyo-api/dart/annual-replay"){
    if(req.method!=="POST"){send(405,{error:"method not allowed"});return}
    if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||"")){send(415,{error:"local JSON required"});return}
    if(Number(req.headers["content-length"])>REPLAY_MAX_BYTES){send(413,{error:"local evidence too large"});return}
    const body=await readEvidenceBody(req);
    if(!body||!Array.isArray(body.proofs)||body.proofs.length>32||!Array.isArray(body.coverage?.periods)||body.coverage.periods.length>32||body.coverage.periods.some(p=>!Array.isArray(p?.versions)||p.versions.length>32))throw Error("invalid local evidence bounds");
    const result=replayAnnualEvidence(body.proofs,body.coverage,{corpCode:corp,firstYear:Number(q.get("firstYear")),asOf:d});
    send(200,{...result,evidenceTrust:"supplied local reports; original archives not reauthenticated by this request",externalRequests:0});return;
   }
   const routes={
    "/gyo-api/status":()=>provider.status(),
    "/gyo-api/industry":()=>provider.industry(q.get("scope"),d),
    "/gyo-api/macro":()=>provider.macro(d),
    "/gyo-api/history":()=>provider.history(x,d),
    "/gyo-api/history-adjusted":()=>provider.adjustedHistory(x,d,false),
    "/gyo-api/history-demo":()=>provider.adjustedHistory("AAPL",d,true),
    "/gyo-api/shortlist":()=>provider.compareObserved(q.getAll("symbol"),d),
    "/gyo-api/strategy-validation":()=>provider.strategyValidation({training:q.getAll("train"),holdout:q.getAll("holdout"),trainUntil:q.get("trainUntil"),testFrom:q.get("testFrom"),testTo:q.get("testTo"),fee:q.get("fee")}),
    "/gyo-api/quote":()=>provider.quote(x),
    "/gyo-api/list":()=>provider.list(q.get("query"),d),
    "/gyo-api/dart/directory":()=>provider.corpDirectory(q.get("query")),
    "/gyo-api/dart/company":()=>provider.company(corp),
    "/gyo-api/dart/disclosures":()=>provider.disclosures(corp,d),
    "/gyo-api/dart/filing-versions":()=>provider.filingVersions(corp,q.get("from"),d),
    "/gyo-api/dart/annual-coverage":()=>provider.annualFilingCoverage(corp,q.get("from"),d),
    "/gyo-api/dart/financials":()=>provider.financials(corp,q.get("year")),
    "/gyo-api/dart/trend":()=>provider.financialTrend(corp,q.get("year")),
    "/gyo-api/dart/xbrl-evidence":()=>provider.annualXbrlEvidence(corp,q.get("year")),
    "/gyo-api/dart/research-packet":()=>provider.koreaResearch(corp,q.get("year"),d,q.get("scope")),
    "/gyo-api/dart/research":()=>provider.summarizeDisclosures(corp,d),
    "/gyo-api/news":()=>provider.news(x,d),
    "/gyo-api/research":()=>provider.summarize(x,d)
   };
   if(!Object.hasOwn(routes,u.pathname)){send(404,{error:"not found"});return}
   if(req.method!==(["/gyo-api/research","/gyo-api/dart/xbrl-evidence","/gyo-api/dart/research-packet","/gyo-api/dart/research","/gyo-api/shortlist","/gyo-api/history-adjusted","/gyo-api/history-demo","/gyo-api/strategy-validation"].includes(u.pathname)?"POST":"GET")){send(405,{error:"method not allowed"});return}
   send(200,await routes[u.pathname]());
  }catch(error){const known=String(error?.message||"").match(/^(?:invalid|future|completed fiscal|industry|macro|Twelve|twelve|TWELVE_DATA_API_KEY|DART|Alpha|Nasdaq|Gemini|alpha|dart|gemini|GEMINI_API_KEY|ALPHA_VANTAGE_API_KEY|OPENDART_API_KEY|no observed|provider|malformed)[^\r\n]{0,160}$/);send(400,{error:known?known[0]:"local provider request failed"})}
 });
 return server;
}
if(require.main===module){
 const port=8796,dir=process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,"GYO"):path.join(os.homedir(),".gyo");
 const provider=createDirectProvider({reserve:makeBudget(path.join(dir,"api-budget.json")),historyStore:makeHistoryStore(path.join(dir,"daily-raw-observed-history.json")),directoryStore:makeDirectoryStore(path.join(dir,"dart-listed-corporations.json")),xbrlStore:makeXbrlStore(dir)});
 const server=createServer({provider,port});server.on("error",e=>{console.error("GYO local server:",e.code||"error");process.exitCode=1});
 server.listen(port,"127.0.0.1",()=>console.log("GYO local research server http://127.0.0.1:"+port+" (no trading endpoints)"));
}
module.exports={createServer,makeBudget,makeHistoryStore,makeDirectoryStore};
