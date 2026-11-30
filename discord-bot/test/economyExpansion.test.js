import test from 'node:test';
import assert from 'node:assert/strict';
import {CONTRACTS,contractQuote,BOATS,canReach,boatIndex,fishingRank,TECHNIQUES,orderQuote,dailyOrders,dayKey} from '../src/utils/economyExpansionCore.js';
import {BUSINESS_DEFS,businessIncomePerHour} from '../src/utils/businessData.js';
test('contracts have bounded returns and level gates',()=>{for(const d of BUSINESS_DEFS)for(const c of CONTRACTS){const q=contractQuote(c,1,businessIncomePerHour(d,1));assert.ok(q.profit>0);assert.equal(q.available,c.level===1);assert.ok(q.reward<=4*d.incomePerHour);}assert.equal(contractQuote(CONTRACTS[2],4,100).profit,220);});
test('boats never lock legacy locations, and require progression',()=>{assert.equal(canReach('margem',{}),true);assert.equal(canReach('margem',{boatLevel:1}),false);assert.equal(canReach('navio',{boatLevel:3}),true);assert.equal(boatIndex('unknown'),0);assert.ok(BOATS.every((b,i)=>i===0||b.price>BOATS[i-1].price));});
test('rank and techniques trade extra wait for improvements',()=>{assert.equal(fishingRank(0).level,1);assert.equal(fishingRank(40).level,3);assert.ok(TECHNIQUES.slice(1).every(x=>x.cooldown>1));});
test('orders consume proportional quality and offer 25 percent bonus',()=>{assert.deepEqual(orderQuote({quantity:5,qualityTotal:19},2,()=>100),{quantity:2,qualityTotal:7,base:100,reward:125});assert.equal(orderQuote({quantity:1,qualityTotal:5},2,()=>100),null);const pool=Array.from({length:7},(_,i)=>({key:String(i),chance:5,rarity:1}));const a=dailyOrders(pool,'2026-11-30','g','u');assert.equal(a.length,3);assert.deepEqual(a,dailyOrders(pool,'2026-11-30','g','u'));assert.equal(dayKey(Date.parse('2026-11-30T02:59:00Z')),'2026-11-29');});

import {legendaryClue,lineCooldown} from '../src/utils/economyExpansionCore.js';
test('legendary clue is true without giving the answer and technique cannot bypass previous wait',()=>{for(const choice of ['left','center','right'])for(const round of [1,2])assert.notEqual(legendaryClue(choice,round),choice);assert.equal(lineCooldown(5000,1,'precisa','equilibrada'),9000);assert.equal(lineCooldown(5000,1,'equilibrada','equilibrada'),5000);});
