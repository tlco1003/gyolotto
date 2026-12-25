"use strict";
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const ACCOUNTS=require('./financial-accounts.json'),SOURCE='https://opendart.fss.or.kr/api/fnlttXbrl.xml',MAX=16*1024*1024;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const validReceipt=r=>typeof r==='string'&&/^\d{14}$/.test(r);
function makeXbrlStore(dir,clock=Date.now){
 const safe=r=>{if(!validReceipt(r))throw Error('DART invalid XBRL receipt');return path.join(dir,'xbrl-'+r+'.zip')};
 return {
  read(r){const file=safe(r),meta=file+'.json';if(!fs.existsSync(file)&&!fs.existsSync(meta))return null;if(!fs.existsSync(file)||!fs.existsSync(meta))throw Error('DART XBRL archive provenance missing; preserved');
   const st=fs.lstatSync(file),ms=fs.lstatSync(meta);if(!st.isFile()||!ms.isFile()||st.size>MAX||ms.size>4096)throw Error('DART XBRL archive bounds');
   const b=fs.readFileSync(file),m=JSON.parse(fs.readFileSync(meta,'utf8'));if(m.receipt!==r||m.source!==SOURCE||m.sha256!==sha(b)||m.bytes!==b.length||!Number.isFinite(Date.parse(m.downloadedAt))||Date.parse(m.downloadedAt)>clock())throw Error('DART XBRL cache provenance mismatch');
   return {...m,file,cached:true};
  },
  write(r,b){const file=safe(r);if(!Buffer.isBuffer(b)||b.length<22||b.length>MAX||b.readUInt32LE(0)!==0x04034b50)throw Error('DART XBRL archive invalid');fs.mkdirSync(dir,{recursive:true});
   if(fs.existsSync(file)||fs.existsSync(file+'.json'))throw Error('DART XBRL archive already exists; preserved');
   if(fs.readdirSync(dir).filter(x=>/^xbrl-\d{14}\.zip$/.test(x)).length>=6)throw Error('DART XBRL local cache limit reached; preserve originals');
   const m={receipt:r,source:SOURCE,downloadedAt:new Date(clock()).toISOString(),bytes:b.length,sha256:sha(b)};
   fs.writeFileSync(file,b,{flag:'wx',mode:0o600});fs.writeFileSync(file+'.json',JSON.stringify(m),{flag:'wx',mode:0o600});return {...m,file,cached:false};
  }
 };
}
async function readInstance(archive,corpCode,start,end){
 if(process.platform!=='win32')throw Error('DART XBRL verifier requires the existing Windows local environment');
 if(!/^\d{8}$/.test(corpCode)||!/^20\d\d-\d\d-\d\d$/.test(start)||!/^20\d\d-\d\d-\d\d$/.test(end))throw Error('DART XBRL invalid issuer or period');
 let stdout;try{({stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'verify-dart-xbrl.ps1'),'-ArchivePath',archive.file,'-CorpCode',corpCode,'-PeriodStart',start,'-PeriodEnd',end],{timeout:20000,maxBuffer:128*1024,windowsHide:true}))}catch{throw Error('DART XBRL local instance verification failed')}
 let proof;try{proof=JSON.parse(stdout)}catch{throw Error('DART XBRL invalid proof output')};
 if(proof.archiveSHA256!==archive.sha256||proof.archiveBytes!==archive.bytes||proof.corpCode!==corpCode||proof.periodStart!==start||proof.periodEnd!==end)throw Error('DART XBRL instance identity or digest mismatch');return proof;
}
function compareAnnualEvidence(fin,proof,filing){
 if(fin.corpCode!==proof.corpCode||fin.rceptNos?.length!==1||fin.rceptNos[0]!==filing.receiptNumber||fin.currency?.length!==1||fin.currency[0]!=='KRW'||!filing.published||filing.publicationPrecision!=='date-only')throw Error('DART XBRL evidence identity mismatch');
 const fields=Object.entries(ACCOUNTS).map(([key,spec])=>{const reported=fin.financials[key],fact=proof.facts?.[key],valid=fact&&spec.ids.includes(fact.concept)&&Number.isSafeInteger(fact.value);return {key,reported:reported??null,original:valid?fact.value:null,concept:valid?fact.concept:null,context:valid?fact.context:null,decimals:valid?fact.decimals:null,status:!valid||!Number.isSafeInteger(reported)?'missing':reported===fact.value?'matched':'mismatch'}});
 const matched=fields.filter(f=>f.status==='matched').length;
 return {corpCode:fin.corpCode,year:fin.year,filing,periodStart:proof.periodStart,periodEnd:proof.periodEnd,archiveSHA256:proof.archiveSHA256,archiveBytes:proof.archiveBytes,fields,matched,total:fields.length,numericMatch:matched===fields.length,pointInTimeVerified:false,tradeReady:false,limitations:'Exact receipt and numerical comparison only. Historical correction coverage and verified trading session remain independent requirements.'};
}
module.exports={SOURCE,makeXbrlStore,readInstance,compareAnnualEvidence};
