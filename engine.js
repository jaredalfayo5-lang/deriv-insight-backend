const DEFAULT_WINDOW = 20;
const MIN_TRAIN = 600;
const MIN_CALIBRATION = 200;
const MIN_HOLDOUT = 300;
const MIN_CONFIDENT_HOLDOUT = 150;
const MAX_ECE = 0.05;

function digitFromQuote(quote, pipSize) {
  const decimals = Math.max(0, Math.min(10, Number(pipSize) || 0));
  const digits = Number(quote).toFixed(decimals).replace(/\D/g, "");
  return Number(digits.at(-1));
}
function featuresAt(ticks, index) {
  const slice=ticks.slice(index-DEFAULT_WINDOW,index);
  const digits=slice.map(t=>digitFromQuote(t.quote,t.pip_size));
  const parity=digits.map(d=>d%2);
  const quotes=slice.map(t=>Number(t.quote));
  const returns=[];
  for(let i=1;i<quotes.length;i++){const prev=quotes[i-1];returns.push(prev?(quotes[i]-prev)/prev:0);}
  const mean=returns.reduce((a,b)=>a+b,0)/Math.max(1,returns.length);
  const variance=returns.reduce((a,b)=>a+(b-mean)**2,0)/Math.max(1,returns.length);
  const rate=n=>parity.slice(-n).reduce((a,b)=>a+b,0)/Math.min(n,parity.length);
  return [1,...parity.slice(-5).map(v=>v?1:-1),rate(5)-.5,rate(10)-.5,rate(20)-.5,(digits.at(-1)-4.5)/4.5,(digits.at(-1)-digits.at(-2))/9,mean*1e5,Math.sqrt(variance)*1e5,Math.max(...returns.map(Math.abs),0)*1e5];
}
function sigmoid(z){if(z>=0){const e=Math.exp(-z);return 1/(1+e);}const e=Math.exp(z);return e/(1+e);}
function dot(a,b){let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s;}
function fitLogistic(samples,iterations=700,rate=.035,l2=.02){
  const weights=Array(samples[0].x.length).fill(0);
  for(let step=0;step<iterations;step++){
    const grad=Array(weights.length).fill(0);
    for(const sample of samples){const error=sigmoid(dot(weights,sample.x))-sample.y;for(let j=0;j<weights.length;j++)grad[j]+=error*sample.x[j];}
    for(let j=0;j<weights.length;j++)weights[j]-=rate*(grad[j]/samples.length+(j===0?0:l2*weights[j]));
  }
  return weights;
}
function fitPlatt(logits,labels,iterations=500,rate=.03){
  let a=1,b=0;
  for(let step=0;step<iterations;step++){let ga=0,gb=0;for(let i=0;i<logits.length;i++){const e=sigmoid(a*logits[i]+b)-labels[i];ga+=e*logits[i];gb+=e;}a-=rate*ga/logits.length;b-=rate*gb/logits.length;}
  return {a,b};
}
function target(digit,type,barrier){return type==="EVEN_ODD"?(digit%2===0?1:0):(digit>barrier?1:0);}
function scoreRows(rows){
  let correct=0,brier=0,logLoss=0,confident=0,confidentCorrect=0,ece=0;
  const bins=Array.from({length:10},()=>({n:0,p:0,y:0}));
  for(const row of rows){const p=Math.min(1-1e-8,Math.max(1e-8,row.p)),pred=p>=.5?1:0;if(pred===row.y)correct++;brier+=(p-row.y)**2;logLoss+=-(row.y*Math.log(p)+(1-row.y)*Math.log(1-p));if(Math.max(p,1-p)>=.8){confident++;if(pred===row.y)confidentCorrect++;}const bin=bins[Math.min(9,Math.floor(p*10))];bin.n++;bin.p+=p;bin.y+=row.y;}
  for(const bin of bins)if(bin.n)ece+=(bin.n/rows.length)*Math.abs(bin.p/bin.n-bin.y/bin.n);
  const baseRate=rows.reduce((sum,row)=>sum+row.y,0)/rows.length;
  const baselineBrier=baseRate*(1-baseRate);
  const brierSkill=baselineBrier>0?1-(brier/rows.length)/baselineBrier:0;
  return {n:rows.length,accuracy:correct/rows.length,brier:brier/rows.length,baseline_brier:baselineBrier,brier_skill:brierSkill,log_loss:logLoss/rows.length,ece,confident_n:confident,confident_accuracy:confident?confidentCorrect/confident:0};
}
export function evaluateMarket(ticks,contractType,barrier=null){
  if(!Array.isArray(ticks)||ticks.length<1120)return {approved:false,reason:"insufficient_history",required:1120,available:ticks?.length||0};
  if(!["EVEN_ODD","OVER_UNDER"].includes(contractType))return {approved:false,reason:"unsupported_contract"};
  if(contractType==="OVER_UNDER"&&(!Number.isInteger(barrier)||barrier<0||barrier>8))return {approved:false,reason:"invalid_barrier"};
  const samples=[];
  for(let i=DEFAULT_WINDOW;i<ticks.length;i++){const digit=digitFromQuote(ticks[i].quote,ticks[i].pip_size);if(Number.isFinite(digit))samples.push({x:featuresAt(ticks,i),y:target(digit,contractType,barrier)});}
  const n=samples.length,trainEnd=Math.floor(n*.6),calEnd=Math.floor(n*.8),train=samples.slice(0,trainEnd),cal=samples.slice(trainEnd,calEnd),hold=samples.slice(calEnd);
  if(train.length<MIN_TRAIN||cal.length<MIN_CALIBRATION||hold.length<MIN_HOLDOUT)return {approved:false,reason:"insufficient_splits"};
  const model=fitLogistic(train),calibration=fitPlatt(cal.map(s=>dot(model,s.x)),cal.map(s=>s.y));
  const held=hold.map(s=>({y:s.y,p:sigmoid(calibration.a*dot(model,s.x)+calibration.b)})),holdout=scoreRows(held);
  const p=sigmoid(calibration.a*dot(model,featuresAt(ticks,ticks.length))+calibration.b);
  const confidence=Math.max(p,1-p);
  const approved=holdout.confident_n>=MIN_CONFIDENT_HOLDOUT&&holdout.confident_accuracy>=.8&&holdout.ece<=MAX_ECE&&holdout.brier_skill>=.05&&confidence>=.8;
  return {approved,reason:approved?"validated":"holdout_gate_failed",contract_type:contractType,barrier,model_version:"digit-logit-wf-1",prediction:approved?(contractType==="EVEN_ODD"?(p>=.5?"EVEN":"ODD"):(p>=.5?"OVER":"UNDER")):null,confidence:approved?confidence:null,holdout:holdout,calibration,counts:{train:train.length,calibration:cal.length,holdout:hold.length},thresholds:{min_confident_holdout:MIN_CONFIDENT_HOLDOUT,min_confident_accuracy:.8,max_ece:MAX_ECE,min_brier_skill:.05,min_current_confidence:.8}};
}
export function evaluateAll(ticks){return [evaluateMarket(ticks,"EVEN_ODD"),...Array.from({length:9},(_,barrier)=>evaluateMarket(ticks,"OVER_UNDER",barrier))];}
