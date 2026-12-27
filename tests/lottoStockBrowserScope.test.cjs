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

test('visible service navigation toggles existing lottery and stock panels without remounting',()=>{
 const nav=html.match(/<nav class="gyo-nav"[\s\S]*?<\/nav>/);
 assert.ok(nav&&nav.index<html.indexOf('highperformanceformat.com'));
 assert.match(nav[0],/id="gyoNavLotto"[^>]*aria-controls="root"[^>]*aria-pressed="true"/);
 assert.match(nav[0],/id="gyoNavStock"[^>]*aria-controls="stock"[^>]*aria-pressed="false"/);
 const body=html.match(/<script>\s*\(function\(\)\{\s*const root=document\.getElementById\("root"\)[\s\S]*?\}\)\(\);\s*<\/script>/);
 assert.ok(body,'navigation script');
 const el=hidden=>({hidden,attrs:{},events:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this.events[k]=fn}});
 const root=el(false),stock=el(true),lotto=el(false),share=el(false);
 const box=vm.createContext({document:{getElementById:id=>({root,stock,gyoNavLotto:lotto,gyoNavStock:share}[id])},window:{scrollTo(){}}});
 vm.runInContext(body[0].replace(/^<script>|<\/script>$/g,''),box);
 share.events.click();assert.equal(root.hidden,true);assert.equal(stock.hidden,false);assert.equal(share.attrs['aria-pressed'],'true');assert.equal(lotto.attrs['aria-pressed'],'false');
 lotto.events.click();assert.equal(root.hidden,false);assert.equal(stock.hidden,true);assert.equal(lotto.attrs['aria-pressed'],'true');
});
