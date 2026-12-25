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

const {readInstance}=require('../stock/xbrl-evidence.cjs'),{crc32}=require('node:zlib'),{createHash}=require('node:crypto');
function fixtureZip(entry,xml){const data=Buffer.from(xml),name=Buffer.from(entry),crc=crc32(data),local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+data.length,16);return Buffer.concat([local,name,data,central,name,end])}
test('Windows XBRL actual parser excludes wrong entity, extra dimensions, wrong unit, duplicates and DTD',{skip:process.platform!=='win32'},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gyo-xbrl-xml-')),corp='00126380',start='2025-01-01',end='2025-12-31',entry='entity'+corp+'_'+end+'.xbrl';
 const ctx=(id,issuer,extra='')=>'<x:context id="'+id+'"><x:entity><x:identifier scheme="http://dart.fss.or.kr/ifrs/CIK">'+issuer+'</x:identifier><x:segment><d:explicitMember dimension="i:ConsolidatedAndSeparateFinancialStatementsAxis">i:ConsolidatedMember</d:explicitMember>'+extra+'</x:segment></x:entity><x:period><x:startDate>'+start+'</x:startDate><x:endDate>'+end+'</x:endDate></x:period></x:context>';
 const fact=(id,v,unit='krw')=>'<i:Revenue contextRef="'+id+'" unitRef="'+unit+'" decimals="0">'+v+'</i:Revenue>';
 const prefix='<x:xbrl xmlns:x="http://www.xbrl.org/2003/instance" xmlns:d="http://xbrl.org/2006/xbrldi" xmlns:i="http://xbrl.ifrs.org/taxonomy/2021-03-24/ifrs-full" xmlns:c="http://www.xbrl.org/2003/iso4217">';
 const common=prefix+ctx('good',corp)+ctx('wrong','99999999')+ctx('extra',corp,'<d:explicitMember dimension="i:OtherAxis">i:OtherMember</d:explicitMember>')+'<x:unit id="krw"><x:measure>c:KRW</x:measure></x:unit><x:unit id="usd"><x:measure>c:USD</x:measure></x:unit>';
 const make=(name,xml)=>{const b=fixtureZip(entry,xml),file=path.join(dir,name);fs.writeFileSync(file,b);return {file,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')}};
 try{
  const a=await readInstance(make('unambiguous.zip',common+fact('good',123)+fact('wrong',999)+fact('extra',888)+fact('good',777,'usd')+'</x:xbrl>'),corp,start,end);assert.equal(a.facts.revenue.value,123);
  const b=await readInstance(make('duplicate.zip',common+fact('good',123)+fact('good',124)+'</x:xbrl>'),corp,start,end);assert.equal(b.facts.revenue,null);
  await assert.rejects(readInstance(make('dtd.zip','<!DOCTYPE x:xbrl [<!ENTITY danger "bad">]>'+prefix+'</x:xbrl>'),corp,start,end),/verification failed/);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
