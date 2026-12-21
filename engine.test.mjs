import assert from "node:assert/strict";
import { evaluateMarket, evaluateAll, evaluateBest } from "./engine.js";
assert.equal(evaluateMarket([], "EVEN_ODD").reason, "insufficient_history");
assert.equal(evaluateAll([]).length, 84);
assert.equal(evaluateBest([]).reason, "insufficient_history");
const randomTicks=[];let seed=123456789,price=1000;
function nextRandomDigit(){seed=(seed+0x6D2B79F5)|0;let t=seed;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)%10;}
for(let i=0;i<5000;i++){const magnitude=nextRandomDigit()+1+(nextRandomDigit()%10)*10;const direction=nextRandomDigit()%2?1:-1;price=Number((price+direction*magnitude/100).toFixed(2));randomTicks.push({quote:price,pip_size:2});}
assert.equal(evaluateAll(randomTicks).length, 84);
const randomResult=evaluateBest(randomTicks);
assert.equal(randomResult.approved,false);assert.equal(randomResult.prediction,null);assert.equal(randomResult.confidence,null);
assert.equal(evaluateMarket(randomTicks,"OVER_UNDER",9).reason,"invalid_barrier");
assert.equal(evaluateMarket(randomTicks,"MATCHES_DIFFERS",10).reason,"invalid_barrier");
assert.ok(["holdout_gate_failed","insufficient_splits"].includes(evaluateMarket(randomTicks,"MATCHES_DIFFERS",4).reason));
assert.ok(["holdout_gate_failed","insufficient_splits"].includes(evaluateMarket(randomTicks,"RISE_FALL").reason));
const persistent=[];let state=987654321,parity=0;
for(let i=0;i<5000;i++){state=(1664525*state+1013904223)>>>0;const r=Math.floor(state/65536)%100;if(i===0)parity=r%2;else if(r>=90)parity=1-parity;persistent.push({quote:100+parity/10,pip_size:1});}
const persistentResult=evaluateBest(persistent);
assert.equal(persistentResult.approved,true);assert.ok(persistentResult.confidence>=.8);assert.ok(persistentResult.holdout.confident_accuracy>=.8);
const drift=[];state=987654321;parity=0;
for(let i=0;i<4000;i++){state=(1664525*state+1013904223)>>>0;const r=Math.floor(state/65536)%100;if(i===0)parity=r%2;else if(r>=90)parity=1-parity;drift.push({quote:100+parity/10,pip_size:1});}
for(let i=0;i<1000;i++){state=(1664525*state+1013904223)>>>0;const d=Math.floor(state/65536)%10;drift.push({quote:100+d/10,pip_size:1});}
const driftResult=evaluateBest(drift);
assert.equal(driftResult.approved,false);assert.equal(driftResult.prediction,null);
console.log("engine tests passed: random rejected, stable synthetic edge confirmed, regime shift rejected");
