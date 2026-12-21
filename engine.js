const DEFAULT_WINDOW = 20;
const MIN_TRAIN = 600;
const MIN_CALIBRATION = 200;
const MIN_HOLDOUT = 300;
const MIN_CONFIDENT_HOLDOUT = 150;
const MAX_ECE = 0.05;
const MIN_BRIER_SKILL = 0.05;
const MIN_CONFIDENCE = 0.8;

function digitFromQuote(quote, pipSize) {
  const decimals = Math.max(0, Math.min(10, Number(pipSize) || 0));
  const digits = Number(quote).toFixed(decimals).replace(/\D/g, "");
  return Number(digits.at(-1));
}
function target(digit, contractType, barrier) {
  return contractType === "EVEN_ODD" ? (digit % 2 === 0 ? 1 : 0) : (digit > barrier ? 1 : 0);
}
function sigmoid(z) {
  if (z >= 0) { const e = Math.exp(-z); return 1 / (1 + e); }
  const e = Math.exp(z); return e / (1 + e);
}
function logit(p) {
  const q = Math.max(1e-6, Math.min(1 - 1e-6, p));
  return Math.log(q / (1 - q));
}
function fitTransitionModel(digits, samplesEnd, contractType, barrier) {
  const counts = Array.from({ length: 10 }, () => [1, 1]);
  for (let i = 1; i < samplesEnd; i++) counts[digits[i - 1]][target(digits[i], contractType, barrier)]++;
  return { probability(previousDigit) { const row = counts[previousDigit]; return row[1] / (row[0] + row[1]); } };
}
function fitPlatt(logits, labels, iterations = 80) {
  let a = 1, b = 0;
  for (let step = 0; step < iterations; step++) {
    let ga = 0, gb = 0, haa = 1e-6, hab = 0, hbb = 1e-6;
    for (let i = 0; i < logits.length; i++) {
      const x = logits[i], p = sigmoid(a * x + b), error = p - labels[i], weight = Math.max(1e-6, p * (1 - p));
      ga += error * x; gb += error; haa += weight * x * x; hab += weight * x; hbb += weight;
    }
    const det = haa * hbb - hab * hab;
    if (Math.abs(det) < 1e-12) break;
    const da = (ga * hbb - gb * hab) / det, db = (gb * haa - ga * hab) / det;
    a -= da; b -= db;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { a: 1, b: 0 };
    if (Math.abs(da) + Math.abs(db) < 1e-7) break;
  }
  return { a, b };
}
function scoreRows(rows) {
  let correct = 0, brier = 0, logLoss = 0, confident = 0, confidentCorrect = 0, ece = 0;
  const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 }));
  for (const row of rows) {
    const p = Math.max(1e-8, Math.min(1 - 1e-8, row.p)), prediction = p >= 0.5 ? 1 : 0;
    if (prediction === row.y) correct++;
    brier += (p - row.y) ** 2;
    logLoss += -(row.y * Math.log(p) + (1 - row.y) * Math.log(1 - p));
    if (Math.max(p, 1 - p) >= MIN_CONFIDENCE) { confident++; if (prediction === row.y) confidentCorrect++; }
    const bin = bins[Math.min(9, Math.floor(p * 10))]; bin.n++; bin.p += p; bin.y += row.y;
  }
  for (const bin of bins) if (bin.n) ece += (bin.n / rows.length) * Math.abs(bin.p / bin.n - bin.y / bin.n);
  const baseRate = rows.reduce((sum, row) => sum + row.y, 0) / rows.length;
  const baselineBrier = baseRate * (1 - baseRate);
  const brierSkill = baselineBrier > 0 ? 1 - (brier / rows.length) / baselineBrier : 0;
  return { n: rows.length, accuracy: correct / rows.length, brier: brier / rows.length, baseline_brier: baselineBrier, brier_skill: brierSkill, log_loss: logLoss / rows.length, ece, confident_n: confident, confident_accuracy: confident ? confidentCorrect / confident : 0 };
}
export function evaluateMarket(ticks, contractType, barrier = null) {
  if (!Array.isArray(ticks) || ticks.length < 1520) return { approved: false, reason: "insufficient_history", required: 1520, available: ticks?.length || 0, prediction: null, confidence: null };
  if (!["EVEN_ODD", "OVER_UNDER"].includes(contractType)) return { approved: false, reason: "unsupported_contract", prediction: null, confidence: null };
  if (contractType === "OVER_UNDER" && (!Number.isInteger(barrier) || barrier < 0 || barrier > 8)) return { approved: false, reason: "invalid_barrier", prediction: null, confidence: null };
  const digits = ticks.map(t => digitFromQuote(t.quote, t.pip_size));
  if (digits.some(d => !Number.isInteger(d) || d < 0 || d > 9)) return { approved: false, reason: "invalid_tick_precision", prediction: null, confidence: null };
  const samplesCount = digits.length - DEFAULT_WINDOW;
  const trainEnd = Math.floor(samplesCount * 0.6), calibrationEnd = Math.floor(samplesCount * 0.8);
  const trainEndTick = DEFAULT_WINDOW + trainEnd;
  const model = fitTransitionModel(digits, trainEndTick, contractType, barrier);
  const calibrationRows = [];
  for (let i = trainEndTick; i < DEFAULT_WINDOW + calibrationEnd; i++) calibrationRows.push({ x: logit(model.probability(digits[i - 1])), y: target(digits[i], contractType, barrier) });
  const calibration = fitPlatt(calibrationRows.map(r => r.x), calibrationRows.map(r => r.y));
  const holdoutRows = [];
  for (let i = DEFAULT_WINDOW + calibrationEnd; i < digits.length; i++) {
    const p = sigmoid(calibration.a * logit(model.probability(digits[i - 1])) + calibration.b);
    holdoutRows.push({ p, y: target(digits[i], contractType, barrier) });
  }
  if (calibrationRows.length < MIN_CALIBRATION || holdoutRows.length < MIN_HOLDOUT || trainEnd < MIN_TRAIN) return { approved: false, reason: "insufficient_splits", prediction: null, confidence: null };
  const holdout = scoreRows(holdoutRows);
  const p = sigmoid(calibration.a * logit(model.probability(digits.at(-1))) + calibration.b);
  const confidence = Math.max(p, 1 - p);
  const approved = holdout.confident_n >= MIN_CONFIDENT_HOLDOUT && holdout.confident_accuracy >= 0.8 && holdout.ece <= MAX_ECE && holdout.brier_skill >= MIN_BRIER_SKILL && confidence >= MIN_CONFIDENCE;
  return { approved, reason: approved ? "validated" : "holdout_gate_failed", contract_type: contractType, barrier, model_version: "markov-digit-transition-wf-3", prediction: approved ? (contractType === "EVEN_ODD" ? (p >= 0.5 ? "EVEN" : "ODD") : (p >= 0.5 ? "OVER" : "UNDER")) : null, confidence: approved ? confidence : null, holdout, calibration, counts: { train: trainEnd, calibration: calibrationRows.length, holdout: holdoutRows.length }, thresholds: { min_confident_holdout: MIN_CONFIDENT_HOLDOUT, min_confident_accuracy: 0.8, max_ece: MAX_ECE, min_brier_skill: MIN_BRIER_SKILL, min_current_confidence: MIN_CONFIDENCE } };
}
export function evaluateAll(ticks) {
  return [evaluateMarket(ticks, "EVEN_ODD"), ...Array.from({ length: 9 }, (_, barrier) => evaluateMarket(ticks, "OVER_UNDER", barrier))];
}

export function evaluateBest(ticks) {
  if (!Array.isArray(ticks) || ticks.length < 5000) return { approved: false, reason: "insufficient_history", required: 5000, available: ticks?.length || 0, prediction: null, confidence: null };
  const selectionTicks = ticks.slice(0, Math.floor(ticks.length * 0.8));
  const selectionResults = evaluateAll(selectionTicks);
  const eligible = selectionResults.filter(x => x.approved);
  if (!eligible.length) {
    const topRejections = selectionResults.filter(x => x.holdout).sort((a,b) => b.holdout.brier_skill - a.holdout.brier_skill).slice(0,3).map(x => ({ contract_type:x.contract_type, barrier:x.barrier, confidence:x.confidence, holdout:{n:x.holdout.n,accuracy:x.holdout.accuracy,confident_n:x.holdout.confident_n,confident_accuracy:x.holdout.confident_accuracy,brier_skill:x.holdout.brier_skill,ece:x.holdout.ece}, thresholds:x.thresholds }));
    return { approved: false, reason: "no_selection_candidate", prediction: null, confidence: null, selection_candidates: 0, top_rejections: topRejections };
  }
  eligible.sort((a,b) => b.holdout.brier_skill - a.holdout.brier_skill || b.confidence - a.confidence);
  const selected = eligible[0];
  const confirmation = evaluateMarket(ticks, selected.contract_type, selected.barrier);
  if (!confirmation.approved) return { ...confirmation, approved: false, reason: "final_confirmation_failed", prediction: null, confidence: null, selection_metrics: selected.holdout, selection_candidates: eligible.length };
  return { ...confirmation, reason: "validated_final_holdout", selection_metrics: selected.holdout, selection_candidates: eligible.length };
}
