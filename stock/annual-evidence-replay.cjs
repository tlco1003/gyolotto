"use strict";
const {fundamentals}=require('./engine.js'),{previousDate}=require('./point-in-time.cjs'),ACCOUNTS=require('./financial-accounts.json');
function replayAnnualEvidence(proofs,coverage,{corpCode,firstYear,asOf}){
 previousDate(asOf);
 if(!/^\d{8}$/.test(corpCode)||!Number.isInteger(firstYear)||firstYear<2015||!Array.isArray(proofs)||!coverage||coverage.corpCode!==corpCode||coverage.complete!==true||coverage.from>firstYear+'-01-01'||coverage.cutoffBefore<asOf||!Array.isArray(coverage.periods))throw Error('invalid or incomplete annual date-cutoff evidence');
 const rows=[],missing=[],selected=[];
 for(const p of coverage.periods){
  if(!/^\d{4}-\d{2}$/.test(p.period)||Number(p.period.slice(0,4))<firstYear)continue;
  const eligible=p.versions.filter(v=>v.published<asOf).sort((a,b)=>a.published.localeCompare(b.published));
  if(!eligible.length)continue;
  const latest=eligible.at(-1),ties=eligible.filter(v=>v.published===latest.published);
  if(ties.length!==1||latest.currentAnnotation?.includes('\uCCA0')){missing.push({period:p.period,reason:'same-date ambiguity or unresolved withdrawal'});continue}
  const candidates=proofs.filter(x=>x.corpCode===corpCode&&x.year===Number(p.period.slice(0,4))&&x.periodEnd?.slice(0,7)===p.period&&x.filing?.receiptNumber===latest.receiptNumber&&x.filing.published===latest.published&&x.archiveSHA256?.match(/^[a-f0-9]{64}$/)&&x.numericMatch===true&&x.matched===Object.keys(ACCOUNTS).length&&x.total===Object.keys(ACCOUNTS).length);
  if(candidates.length!==1){missing.push({period:p.period,receipt:latest.receiptNumber,reason:'exact latest eligible receipt numeric proof missing'});continue}
  const x=candidates[0],values={};let bad=false;
  for(const key of Object.keys(ACCOUNTS)){
   const f=x.fields?.filter(f=>f.key===key)||[];if(f.length!==1||f[0].status!=='matched'||!Number.isSafeInteger(f[0].original)||f[0].reported!==f[0].original||!ACCOUNTS[key].ids.includes(f[0].concept)){bad=true;break}
   values[key]=f[0].original;
  }
  if(bad){missing.push({period:p.period,receipt:latest.receiptNumber,reason:'incomplete or mismatched account proof'});continue}
  rows.push({period:x.periodEnd,published:latest.published,publicationPrecision:'date-only',recordKind:'annual-filing',source:latest.url,receiptNumber:latest.receiptNumber,...values,capex:Math.abs(values.propertyPlantEquipmentPurchases)+Math.abs(values.intangibleAssetPurchases)});
  selected.push({period:p.period,published:latest.published,receipt:latest.receiptNumber,archiveSHA256:x.archiveSHA256});
 }
 rows.sort((a,b)=>a.period.localeCompare(b.period));const gap=rows.some((r,i)=>i>0&&Number(r.period.slice(0,4))!==Number(rows[i-1].period.slice(0,4))+1);
 if(gap)missing.push({reason:'nonconsecutive annual periods'});
 return {corpCode,firstYear,asOf,selected,missing,rows,financialMetrics:missing.length||!rows.length?null:fundamentals(rows,asOf),numericCoverageVerified:rows.length>0&&!missing.length,pointInTimeVerified:false,tradeReady:false,limitations:'Date-only evidence cutoff, not verified exchange-session or price history. No trading signal.'};
}
if(require.main===module){const fs=require('node:fs');try{const [proofPath,coveragePath,corp,year,asOf]=process.argv.slice(2);const read=p=>{if(fs.statSync(p).size>1024*1024)throw Error('local evidence too large');return JSON.parse(fs.readFileSync(p,'utf8'))};const a=read(proofPath),b=read(coveragePath);console.log(JSON.stringify(replayAnnualEvidence(a.rows,b,{corpCode:corp,firstYear:Number(year),asOf}),null,2))}catch(e){console.error(e.message);process.exitCode=1}}
module.exports={replayAnnualEvidence};
