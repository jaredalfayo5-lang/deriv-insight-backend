const MARKETS = new Set(["1HZ10V","1HZ15V","1HZ25V","1HZ30V","1HZ50V","1HZ75V","1HZ90V","1HZ100V","R_10","R_25","R_50","R_75","R_100"]);
const cors={"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,content-type"};
const json=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"content-type":"application/json","cache-control":"no-store"}});
const authorized=(r,k)=>Boolean(k)&&r.headers.get("authorization")==="Bearer "+k;
export default {async fetch(req,env){
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 const u=new URL(req.url),p=u.pathname;
 if(p==="/v1/health"){let db="ok";try{await env.SIGNALS.prepare("SELECT 1").first()}catch{db="error"}return json({service:"mrtradeassassin-signal-server",status:db==="ok"?"online":"degraded",database:db,market_feed:"not_connected",prediction_engine:"not_started",markets:[...MARKETS],contracts:["EVEN_ODD","OVER_UNDER"],time:new Date().toISOString()})}
 if(p==="/v1/signals/latest"||p==="/v1/signals/history"||p.startsWith("/v1/signals/")){
  if(!authorized(req,env.SIGNAL_READER_KEY))return json({error:"unauthorized"},401);
  if(p==="/v1/signals/latest"){const r=await env.SIGNALS.prepare("SELECT * FROM signals WHERE status='APPROVED' AND expires_at>? ORDER BY created_at DESC LIMIT 100").bind(new Date().toISOString()).all();return json({signals:r.results||[]})}
  if(p==="/v1/signals/history"){const n=Math.min(200,Math.max(1,Number(u.searchParams.get("limit")||50)));const r=await env.SIGNALS.prepare("SELECT * FROM signals ORDER BY created_at DESC LIMIT ?").bind(n).all();return json({signals:r.results||[]})}
  if(p.startsWith("/v1/signals/")){const id=decodeURIComponent(p.slice("/v1/signals/".length));const row=await env.SIGNALS.prepare("SELECT * FROM signals WHERE signal_id=?").bind(id).first();return row?json({signal:row}):json({error:"not_found"},404)}
 }
 if(p==="/v1/signals/publish"&&req.method==="POST"){
  if(!authorized(req,env.SIGNAL_INGEST_KEY))return json({error:"unauthorized"},401);
  let x;try{x=await req.json()}catch{return json({error:"invalid_json"},400)}
  const now=Date.now(),c=Date.parse(x.created_at),e=Date.parse(x.expires_at);
  if(!x.signal_id||!MARKETS.has(x.market)||!["EVEN_ODD","OVER_UNDER"].includes(x.contract_type)||!Number.isFinite(x.confidence)||x.confidence<.8||x.confidence>1||!Number.isFinite(c)||!Number.isFinite(e)||c>now+2000||e<=now||e<=c||e-c>15000||!x.model_version)return json({error:"signal_validation_failed"},422);
  if((x.contract_type==="EVEN_ODD"&&!["EVEN","ODD"].includes(x.prediction))||(x.contract_type==="OVER_UNDER"&&!["OVER","UNDER"].includes(x.prediction)))return json({error:"contract_prediction_mismatch"},422);
  if(x.contract_type==="OVER_UNDER"&&!Number.isFinite(x.barrier))return json({error:"barrier_required"},422);
  await env.SIGNALS.prepare("INSERT INTO signals(signal_id,market,contract_type,prediction,barrier,confidence,created_at,expires_at,model_version,status) VALUES(?,?,?,?,?,?,?,?,?,'APPROVED')").bind(x.signal_id,x.market,x.contract_type,x.prediction,x.barrier??null,x.confidence,x.created_at,x.expires_at,x.model_version).run();return json({accepted:true,signal_id:x.signal_id},201)
 }
 if(p==="/v1/outcomes"&&req.method==="POST"){if(!authorized(req,env.SIGNAL_INGEST_KEY))return json({error:"unauthorized"},401);let x;try{x=await req.json()}catch{return json({error:"invalid_json"},400)}if(!x.signal_id||!["WIN","LOSS","VOID"].includes(x.outcome))return json({error:"invalid_outcome"},400);const r=await env.SIGNALS.prepare("UPDATE signals SET outcome=?,outcome_recorded_at=? WHERE signal_id=?").bind(x.outcome,new Date().toISOString(),x.signal_id).run();return json({updated:(r.meta?.changes||0)>0})}
 return json({error:"not_found"},404)
}};