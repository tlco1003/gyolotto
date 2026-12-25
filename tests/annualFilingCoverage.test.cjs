"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),{collectAnnualFilings}=require('../stock/annual-filing-coverage.cjs');
const corpCode='00126380',from='2023-01-01',cutoffBefore='2026-12-25',observedAt='2026-12-25T03:50:00Z';
const r=(receipt,date,title,rm='')=>({corp_code:corpCode,rcept_no:receipt,rcept_dt:date,report_nm:title,rm});
test('annual coverage uses explicit A001, all versions, prior-date cutoff, groups exact fiscal period',async()=>{
 const rows=[r('20240312000736','20240312','\uC0AC\uC5C5\uBCF4\uACE0\uC11C (2023.12)','\uC815'),r('20240401000123','20240401','[\uAE30\uC7AC\uC815\uC815] \uC0AC\uC5C5\uBCF4\uACE0\uC11C (2023.12)'),r('20250311001085','20250311','\uC0AC\uC5C5\uBCF4\uACE0\uC11C (2024.12)')];
 const calls=[];const out=await collectAnnualFilings(async p=>{calls.push(p);return {status:'000',total_count:3,total_page:1,page_no:1,list:rows}},{corpCode,from,cutoffBefore,observedAt});
 assert.deepEqual(calls[0],{corp_code:corpCode,bgn_de:'20230101',end_de:'20261224',last_reprt_at:'N',pblntf_ty:'A',pblntf_detail_ty:'A001',sort:'date',sort_mth:'asc',page_count:100,page_no:1});assert.equal(out.complete,true);assert.equal(out.periods[0].versionCount,2);assert.equal(out.periods[0].latestReceiptAtDateCutoff,'20240401000123');assert.equal(out.periods[0].numericCoverageVerified,false);assert.equal(out.pointInTimeVerified,false);
});
test('same-day amendments are not selected and future or duplicate rows make coverage incomplete',async()=>{
 const a=r('20240312000736','20240312','\uC0AC\uC5C5\uBCF4\uACE0\uC11C (2023.12)'),b=r('20240312000737','20240312','[\uAE30\uC7AC\uC815\uC815] \uC0AC\uC5C5\uBCF4\uACE0\uC11C (2023.12)');
 const get=rows=>collectAnnualFilings(async()=>({status:'000',total_count:rows.length,total_page:1,page_no:1,list:rows}),{corpCode,from,cutoffBefore,observedAt});
 const good=await get([a,b]);assert.equal(good.complete,true);assert.equal(good.periods[0].latestReceiptAtDateCutoff,null);assert.equal(good.periods[0].ambiguousSameDay,true);
 const bad=await get([a,a,r('20261225000000','20261225','\uC0AC\uC5C5\uBCF4\uACE0\uC11C (2025.12)')]);assert.equal(bad.complete,false);assert.equal(bad.periods[0].latestReceiptAtDateCutoff,null);
});

test('actual A001 response can include quarterly and half-year reports; preserves count and distinguishes annual only',async()=>{
 const a=r('20240312000736','20240312','\uC0AC\uC5C5\uBCF4\uACE0\uC11C (2023.12)'),q=r('20240516001421','20240516','\uBD84\uAE30\uBCF4\uACE0\uC11C (2024.03)'),h=r('20240814003284','20240814','\uBC18\uAE30\uBCF4\uACE0\uC11C (2024.06)');
 const out=await collectAnnualFilings(async()=>({status:'000',total_count:3,total_page:1,page_no:1,list:[a,q,h]}),{corpCode,from,cutoffBefore,observedAt});assert.equal(out.complete,true);assert.equal(out.total,3);assert.equal(out.annualCount,1);assert.equal(out.interimCount,2);assert.equal(out.periods[0].versions[0].receiptNumber,a.rcept_no);
 const bad=await collectAnnualFilings(async()=>({status:'000',total_count:2,total_page:1,page_no:1,list:[a,{...h,report_nm:'Unknown report'}]}),{corpCode,from,cutoffBefore,observedAt});assert.equal(bad.complete,false);assert.equal(bad.unclassified.length,1);
});
