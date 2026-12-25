"use strict";
const fs=require("node:fs"),path=require("node:path");
const LIMITS=Object.freeze({alpha:25,dart:20000,gemini:5,twelve:800,twelveDemo:2});
const SOURCE=Object.freeze({alpha:"https://www.alphavantage.co/support/",dart:"https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS001&apiId=2019001",gemini:"https://aistudio.google.com/rate-limit",twelve:"https://support.twelvedata.com/en/articles/5615854-credits",twelveDemo:"https://twelvedata.com/docs/introduction/libraries"});
const CHECKED_AT="2026-12-25T13:48:00Z", UTC_DAY=86400000;
const day=t=>new Date(t).toISOString().slice(0,10), utcNext=t=>Date.parse(day(t))+UTC_DAY, minuteNext=t=>(Math.floor(t/60000)+1)*60000;
const ptFmt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
function ptDay(t){const p=Object.fromEntries(ptFmt.formatToParts(t).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day}
function ptNext(t){const today=ptDay(t);let lo=t,hi=t+26*3600000;while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(ptDay(mid)===today)lo=mid;else hi=mid}return hi}
const int=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
function config(env){const rpd=Number(env.GYO_GEMINI_FREE_RPD),rpm=Number(env.GYO_GEMINI_FREE_RPM),confirmed=env.GYO_GEMINI_FREE_TIER_CONFIRMED==="1"&&int(rpd,1)&&int(rpm,1);return {limits:{...LIMITS,gemini:confirmed?rpd:LIMITS.gemini},minute:{twelve:8,...(confirmed?{gemini:rpm}:{})},geminiConfirmed:confirmed}}
function makeBudget(file,clock=Date.now,{env=process.env,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const cfg=config(env);let memory=null;
 function read(){let s=memory;if(file&&fs.existsSync(file))s=JSON.parse(fs.readFileSync(file,"utf8"));if(s!==null&&(!s||typeof s!=="object"||Array.isArray(s)||typeof s.date!=="string"||!s.counts||typeof s.counts!=="object"||Array.isArray(s.counts)))throw Error("provider invalid saved budget");return s}
 function save(s){if(file){fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+".tmp";fs.writeFileSync(tmp,JSON.stringify(s),{mode:0o600});fs.renameSync(tmp,file)}else memory=s}
 function state(t){
  const old=read(),date=day(t),pd=ptDay(t),m=Math.floor(t/60000);
  const same=old?.date===date;
  const counts=same?{...old.counts}:{};
  const blocked={...(old?.blocked||{})};
  for(const [k,v] of Object.entries(counts))if(!Object.hasOwn(LIMITS,k)||!int(v))throw Error("provider invalid saved count");
  for(const [k,v] of Object.entries(blocked)){if(!Object.hasOwn(LIMITS,k)||!v||!Number.isFinite(v.until))throw Error("provider invalid saved restriction");if(v.until<=t)delete blocked[k]}
  // Migration deliberately preserves today's totals and conservatively counts legacy Twelve credits in the current minute.
  const minuteCounts=old?.minute===m?{...old.minuteCounts}:same&&old?.minute===undefined?{twelve:Math.min(8,counts.twelve||0)}:{};
  for(const v of Object.values(minuteCounts))if(!int(v))throw Error("provider invalid saved minute count");
  const g=old?.geminiDay===pd?old.geminiCount:old?.geminiDay===undefined&&old&&old.date>=pd?(old.counts.gemini||0):0;
  if(!int(g))throw Error("provider invalid saved Gemini count");
  counts.gemini=g;
  return {date,counts,minute:m,minuteCounts,geminiDay:pd,geminiCount:g,blocked};
 }
 function check(name,credits){
  if(!Object.hasOwn(cfg.limits,name)||!int(credits,1)||name!=="twelve"&&credits!==1||name==="twelve"&&credits>cfg.minute.twelve)throw Error("provider invalid quota reservation");
  const t=clock(),s=state(t),n=s.counts[name]||0;
  if(s.blocked[name])throw Error(name+" usage restricted until "+new Date(s.blocked[name].until).toISOString());
  if(n+credits>cfg.limits[name])throw Error(name+" daily local request limit reached");
  const ml=cfg.minute[name],mn=s.minuteCounts[name]||0;
  if(ml&&mn+credits>ml)return Math.max(1,minuteNext(t)-t);
  s.counts[name]=n+credits;if(ml)s.minuteCounts[name]=mn+credits;if(name==="gemini")s.geminiCount=n+credits;save(s);
  return 0;
 }
 function reserve(name,credits=1){const wait=check(name,credits);if(wait)return (async()=>{await sleep(wait);return reserve(name,credits)})()}
 reserve.restrict=(name,{retryAfter=null,minute=false}={})=>{
  if(!Object.hasOwn(cfg.limits,name))throw Error("unknown provider");
  const t=clock(),s=state(t);let until;
  if(typeof retryAfter==="string"&&retryAfter.trim()){const seconds=Number(retryAfter);until=Number.isFinite(seconds)&&seconds>=0?t+Math.max(1000,seconds*1000):Date.parse(retryAfter)}
  if(!Number.isFinite(until)||until<=t)until=minute?minuteNext(t):name==="twelve"?utcNext(t):name==="gemini"?ptNext(t):t+UTC_DAY;
  s.blocked[name]={until,reason:minute?"provider minute restriction":"provider quota restriction"};save(s);
 };
 reserve.snapshot=()=>{
  const t=clock(),s=state(t),used={},resetAt={},remaining={},blockedUntil={};
  for(const name of Object.keys(cfg.limits)){used[name]=s.counts[name]||0;remaining[name]=Math.max(0,cfg.limits[name]-used[name]);resetAt[name]=name==="twelve"||name==="twelveDemo"?new Date(utcNext(t)).toISOString():name==="gemini"?new Date(ptNext(t)).toISOString():null;blockedUntil[name]=s.blocked[name]?new Date(s.blocked[name].until).toISOString():null}
  return {limits:cfg.limits,used,remaining,resetAt,localResetAt:{alpha:new Date(utcNext(t)).toISOString(),dart:new Date(utcNext(t)).toISOString()},source:SOURCE,checkedAt:CHECKED_AT,minuteLimits:cfg.minute,minuteUsed:{...s.minuteCounts},minuteResetAt:new Date(minuteNext(t)).toISOString(),blockedUntil,usageScope:"local persisted reservations, not account-wide provider usage",quotaNotes:{alpha:"25/day official; provider reset timezone unconfirmed, UTC local count and 429 backoff",dart:"20000 typical provider threshold, account may differ; local UTC advisory ceiling, status 020 stops",gemini:cfg.geminiConfirmed?"configured verified free project RPM/RPD; PT midnight":"5 provisional local cap until actual free project quota confirmed; PT midnight",twelve:"Basic credits, minute boundary and midnight UTC",twelveDemo:"2 local demo guard, provider demo quota unverified; not private-account quota"}};
 };
 return reserve;
}
module.exports={LIMITS,makeBudget,ptDay,ptNext};
