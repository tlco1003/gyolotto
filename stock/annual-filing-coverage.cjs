"use strict";
const {previousDate}=require('./point-in-time.cjs');
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const ANNUAL=/^(?:(\[[^\]\r\n]{1,30}\])\s*)?\uC0AC\uC5C5\uBCF4\uACE0\uC11C\s*\((\d{4})\.(0[1-9]|1[0-2])\)$/;
const INTERIM=/^(?:(\[[^\]\r\n]{1,30}\])\s*)?(?:\uBD84\uAE30\uBCF4\uACE0\uC11C|\uBC18\uAE30\uBCF4\uACE0\uC11C)\s*\((\d{4})\.(0[1-9]|1[0-2])\)$/;
async function collectAnnualFilings(query,{corpCode,from,cutoffBefore,observedAt}){
 const end=previousDate(cutoffBefore);if(!/^\d{8}$/.test(corpCode)||!day(from)||from>end||Date.parse(end)-Date.parse(from)>1462*86400000)throw Error('invalid annual filing coverage range');
 const params={corp_code:corpCode,bgn_de:from.replace(/-/g,''),end_de:end.replace(/-/g,''),last_reprt_at:'N',pblntf_ty:'A',pblntf_detail_ty:'A001',sort:'date',sort_mth:'asc',page_count:100};
 let total=null,pages=null;const items=[],seen=new Set(),issues=[];
 for(let page=1;page<=3;page++){
  const d=await query({...params,page_no:page});if(d.status==='013'&&page===1){total=0;pages=0;break}if(d.status!=='000'||!Array.isArray(d.list))throw Error('DART annual filing coverage unavailable');
  const n=Number(d.total_count),p=Number(d.total_page);if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(p)||p!==Math.ceil(n/100)||Number(d.page_no)!==page||d.list.length>100)throw Error('DART annual filing pagination invalid');
  if(total===null){total=n;pages=p}else if(total!==n||pages!==p){issues.push('pagination changed during observation');break}
  for(const x of d.list){
   const receipt=String(x.rcept_no||''),raw=String(x.rcept_dt||''),published=raw.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),title=String(x.report_nm||'').trim(),m=title.match(ANNUAL);
   if(x.corp_code!==corpCode||!/^\d{14}$/.test(receipt)||seen.has(receipt)||!day(published)||published<from||published>end){issues.push('invalid or duplicated annual filing row');continue}
   seen.add(receipt);const interim=!m&&INTERIM.test(title);if(!m&&!interim)issues.push('unrecognized periodic report title');
   items.push({receiptNumber:receipt,published,publicationPrecision:'date-only',title,period:m?m[2]+'-'+m[3]:null,reportType:m?'annual':interim?'interim':'unclassified',versionPrefix:m?.[1]||null,currentAnnotation:String(x.rm||'').slice(0,40),url:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+receipt});
  }
  if(page>=pages)break;
 }
 if(pages>3)issues.push('bounded pagination incomplete');if(items.length!==total)issues.push('observed count differs from total');
 const complete=issues.length===0,groups={};
 for(const item of items){if(!item.period)continue;(groups[item.period]??=[]).push(item)}
 const periods=Object.entries(groups).sort(([a],[b])=>a.localeCompare(b)).map(([period,versions])=>{
  versions.sort((a,b)=>a.published.localeCompare(b.published)||a.receiptNumber.localeCompare(b.receiptNumber));const last=versions.at(-1),sameDay=versions.filter(v=>v.published===last.published).length>1;
  return {period,versions,versionCount:versions.length,latestPublished:last.published,latestReceiptAtDateCutoff:complete&&!sameDay?last.receiptNumber:null,ambiguousSameDay:sameDay,numericCoverageVerified:false};
 });
 return {corpCode,from,cutoffBefore,lastIncludedDate:end,observedAt,total,annualCount:items.filter(x=>x.reportType==='annual').length,interimCount:items.filter(x=>x.reportType==='interim').length,unclassified:items.filter(x=>x.reportType==='unclassified'),complete,issues,periods,source:'OpenDART periodic search requested A001, all submitted versions (last_reprt_at=N); actual response may include interim reports, identified separately by title',annotationWarning:'currentAnnotation is retrieved now and may contain future-relative correction/withdrawal hints; not a historical input',pointInTimeVerified:false,tradeReady:false};
}
module.exports={collectAnnualFilings};
