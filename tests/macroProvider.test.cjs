"use strict";
const test=require('node:test'),assert=require('node:assert/strict');
const {SPEC,parseMacroCsv,fetchMacro}=require('../stock/macro-provider.cjs');
const asOf='2026-12-25',clock=()=>Date.parse(asOf+'T12:00:00Z');
test('macro parses negative curve, excludes missing and future, rejects bad and duplicate dates',()=>{
 assert.deepEqual(parseMacroCsv('observation_date,T10Y2Y\n2026-12-22,-0.25\n2026-12-23,.\n2026-12-26,0.1',SPEC.yieldSpread,asOf),[{period:'2026-12-22',value:-.25}]);
 assert.throws(()=>parseMacroCsv('observation_date,DFF\n2026-02-30,3.5',SPEC.policyRate,asOf),/invalid observation/);
 assert.throws(()=>parseMacroCsv('observation_date,DFF\n2026-12-23,3.5\n2026-12-23,3.5',SPEC.policyRate,asOf),/invalid observation/);
});
test('macro current source only, CPI same month year over year, separate observation dates',async()=>{
 const calls=[];const fetchImpl=async u=>{calls.push(u.href);const id=u.searchParams.get('id');const values={DFF:'2026-12-23,3.75\n2026-12-24,3.75',T10Y2Y:'2026-12-23,-0.25\n2026-12-24,0.19',CPIAUCSL:'2025-11-01,320\n2026-10-01,335\n2026-11-01,336',UNRATE:'2026-10-01,4.1\n2026-11-01,4.0'};return new Response('observation_date,'+id+'\n'+values[id])};
 const d=await fetchMacro(asOf,{clock,fetchImpl});assert.equal(calls.length,4);assert.equal(d.series.cpi.yearOverYearPercent,5.000000000000004);assert.equal(d.series.policyRate.latest.period,'2026-12-24');assert.equal(d.series.unemployment.latest.period,'2026-11-01');assert.equal(d.series.yieldSpread.latest.value,.19);assert.equal(d.series.cpi.availabilityDate,null);assert.equal(d.pointInTimeVerified,false);assert.equal(d.tradeReady,false);
 await assert.rejects(fetchMacro('2026-11-30',{clock,fetchImpl}),/current snapshot only/);assert.equal(calls.length,4);
});
