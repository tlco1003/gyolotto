'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const engine=fs.readFileSync(path.join(__dirname,'../stock/engine.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const lottoClamp=[...html.matchAll(/function clamp\(x,lo,hi\)\{return Math\.max\(lo,Math\.min\(hi,x\)\)\}/g)].at(-1)?.[0];
assert.ok(lottoClamp,'existing lottery clamp must remain');
for(const order of ['stock-then-lottery','lottery-then-stock']){
 test('independent browser globals: '+order,()=>{
  const box=vm.createContext({});
  if(order==='lottery-then-stock') vm.runInContext(lottoClamp,box);
  vm.runInContext(engine,box);
  if(order==='stock-then-lottery'){assert.equal(vm.runInContext('typeof clamp',box),'undefined');vm.runInContext(lottoClamp,box);}
  assert.equal(vm.runInContext('clamp(10,2,8)',box),8);
  assert.equal(Object.keys(box.GYOStockResearch).length,32);
  assert.equal(typeof box.GYOStockResearch.run,'function');
  assert.equal(typeof box.GYOStockResearch.downsideRisk,'function');
  const returns=Array.from({length:100},(_,i)=>-(100-i)/100);
  assert.equal(box.GYOStockResearch.downsideRisk(returns,.07).varLoss,.94);
  vm.runInContext(engine,box);
  assert.equal(vm.runInContext('clamp(10,2,8)',box),8);
 });
}
