import assert from "node:assert/strict";
import { evaluateMarket, evaluateAll } from "./engine.js";
assert.equal(evaluateMarket([], "EVEN_ODD").reason, "insufficient_history");
assert.equal(evaluateAll([]).length, 10);
const randomTicks=[];let seed=123456789;
for(let i=0;i<2500;i++){seed=(1664525*seed+1013904223)>>>0;const d=Math.floor(seed/65536)%10;randomTicks.push({quote:Number((100+d/100).toFixed(2)),pip_size:2});}
const randomResult=evaluateMarket(randomTicks,"EVEN_ODD");
assert.equal(randomResult.approved,false);assert.equal(randomResult.prediction,null);assert.equal(randomResult.confidence,null);assert.ok(randomResult.holdout.n>=300);
assert.equal(evaluateMarket(randomTicks,"OVER_UNDER",9).reason,"invalid_barrier");
const persistent=[];let state=987654321,parity=0;
for(let i=0;i<2500;i++){state=(1664525*state+1013904223)>>>0;const r=Math.floor(state/65536)%100;if(i===0)parity=r%2;else if(r>=90)parity=1-parity;persistent.push({quote:100+parity/10,pip_size:1});}
const persistentResult=evaluateMarket(persistent,"EVEN_ODD");
assert.ok(persistentResult.holdout.n>=300);assert.equal(persistentResult.approved,true);assert.ok(persistentResult.confidence>=.8);assert.ok(persistentResult.holdout.confident_accuracy>=.8);
console.log("engine unit tests passed; random data rejected and predictable fixture passed");
