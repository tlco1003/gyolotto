"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {makeXbrlStore,compareAnnualEvidence}=require('../stock/xbrl-evidence.cjs'),ACCOUNTS=require('../stock/financial-accounts.json');
test('original archive cache refuses changed bytes and preserves originals',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gyo-xbrl-')),r='20260310002820';try{const s=makeXbrlStore(dir),b=Buffer.alloc(24);b.writeUInt32LE(0x04034b50);const m=s.write(r,b);assert.equal(s.read(r).sha256,m.sha256);assert.throws(()=>s.write(r,b),/already exists/);fs.appendFileSync(m.file,'x');assert.throws(()=>s.read(r),/provenance mismatch/);assert.equal(fs.statSync(m.file).size,25);assert.throws(()=>s.read('../other'),/receipt/)}finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('annual numeric match needs exact receipt and every shared account; no historical certification',()=>{
 const fin={corpCode:'00126380',year:2025,rceptNos:['20260310002820'],currency:['KRW'],financials:Object.fromEntries(Object.keys(ACCOUNTS).map((k,i)=>[k,i+1]))};
 const proof={corpCode:fin.corpCode,periodStart:'2025-01-01',periodEnd:'2025-12-31',archiveSHA256:'x',archiveBytes:100,facts:Object.fromEntries(Object.entries(ACCOUNTS).map(([k,v],i)=>[k,{concept:v.ids[0],context:'exact',value:i+1}]))};
 const filing={receiptNumber:fin.rceptNos[0],published:'2026-03-10',publicationPrecision:'date-only'};const good=compareAnnualEvidence(fin,proof,filing);assert.equal(good.matched,11);assert.equal(good.numericMatch,true);assert.equal(good.pointInTimeVerified,false);assert.equal(good.tradeReady,false);
 proof.facts.revenue.value=123;proof.facts.equity=null;const bad=compareAnnualEvidence(fin,proof,filing);assert.equal(bad.matched,9);assert.equal(bad.numericMatch,false);assert.equal(bad.fields.find(x=>x.key==='revenue').status,'mismatch');assert.equal(bad.fields.find(x=>x.key==='equity').status,'missing');assert.throws(()=>compareAnnualEvidence(fin,proof,{...filing,receiptNumber:'20260310002821'}),/identity mismatch/);
});
