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
  if (contractType === "EVEN_ODD") return digit % 2 === 0 ? 1 : 0;
  if (contractType === "MATCHES_DIFFERS") return digit === barrier ? 1 : 0;
  return digit > barrier ? 1 : 0;
}
function sigmoid(z) {
  if (z >= 0) { const e = Math.exp(-z); return 1 / (1 + e); }
  const e = Math.exp(z); return e / (1 + e);
}
function logit(p) {
  const q = Math.max(1e-6, Math.min(1 - 1e-6, p));
  return Math.log(q / (1 - q));
}
function fitTransitionModel(digits, labels, samplesEnd) {
  const counts = Array.from({ length: 10 }, () => [1, 1]);
  for (let i = 1; i < samplesEnd; i++) if (labels[i] !== null) counts[digits[i - 1]][labels[i]]++;
  return { probability(history, index) { const row = counts[history[index]]; return row[1] / (row[0] + row[1]); } };
}
function fitContext2Model(digits, labels, samplesEnd) {
  const counts = Array.from({ length: 100 }, () => [0, 0]);
  const global = [1, 1];
  for (let i = 2; i < samplesEnd; i++) {
    if (labels[i] === null) continue;
    const y = labels[i], context = digits[i - 2] * 10 + digits[i - 1];
    counts[context][y]++; global[y]++;
  }
  const prior = global[1] / (global[0] + global[1]), alpha = 24;
  return { probability(history, index) {
    if (index < 1) return prior;
    const row = counts[history[index - 1] * 10 + history[index]], total = row[0] + row[1];
    return (row[1] + alpha * prior) / (total + alpha);
  } };
}
function fitRecencyModel(digits, labels, samplesEnd) {
  const counts = Array.from({ length: 10 }, () => [0, 0]);
  const global = [0, 0], halfLife = 250, decay = Math.exp(Math.log(0.5) / halfLife);
  for (let i = 1; i < samplesEnd; i++) {
    if (labels[i] === null) continue;
    const weight = Math.pow(decay, samplesEnd - 1 - i), y = labels[i];
    counts[digits[i - 1]][y] += weight; global[y] += weight;
  }
  const prior = global[1] / Math.max(1e-9, global[0] + global[1]), alpha = 3;
  return { probability(history, index) {
    const row = counts[history[index]], total = row[0] + row[1];
    return (row[1] + alpha * prior) / (total + alpha);
  } };
}
function fitModel(digits, labels, samplesEnd, modelFamily) {
  if (modelFamily === "context2") return fitContext2Model(digits, labels, samplesEnd);
  if (modelFamily === "recency1") return fitRecencyModel(digits, labels, samplesEnd);
  if (modelFamily === "ensemble") {
    const markov = fitTransitionModel(digits, labels, samplesEnd);
    const context = fitContext2Model(digits, labels, samplesEnd);
    const recency = fitRecencyModel(digits, labels, samplesEnd);
    return { probability(history, index) {
      return 0.4 * markov.probability(history, index) + 0.3 * context.probability(history, index) + 0.3 * recency.probability(history, index);
    } };
  }
  return fitTransitionModel(digits, labels, samplesEnd);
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
export function evaluateMarket(ticks, contractType, barrier = null, modelFamily = "markov1") {
  if (!Array.isArray(ticks) || ticks.length < 1520) return { approved: false, reason: "insufficient_history", required: 1520, available: ticks?.length || 0, prediction: null, confidence: null };
  if (!["EVEN_ODD", "OVER_UNDER", "MATCHES_DIFFERS", "RISE_FALL"].includes(contractType)) return { approved: false, reason: "unsupported_contract", prediction: null, confidence: null };
  if (contractType === "OVER_UNDER" && (!Number.isInteger(barrier) || barrier < 0 || barrier > 8)) return { approved: false, reason: "invalid_barrier", prediction: null, confidence: null };
  if (contractType === "MATCHES_DIFFERS" && (!Number.isInteger(barrier) || barrier < 0 || barrier > 9)) return { approved: false, reason: "invalid_barrier", prediction: null, confidence: null };
  const digits = ticks.map(t => digitFromQuote(t.quote, t.pip_size));
  if (digits.some(d => !Number.isInteger(d) || d < 0 || d > 9)) return { approved: false, reason: "invalid_tick_precision", prediction: null, confidence: null };
  const labels = Array(digits.length).fill(null);
  for (let i = 1; i < digits.length; i++) {
    if (contractType === "RISE_FALL") {
      const previous = Number(ticks[i - 1].quote), current = Number(ticks[i].quote);
      labels[i] = current > previous ? 1 : current < previous ? 0 : null;
    } else labels[i] = target(digits[i], contractType, barrier);
  }
  const samplesCount = digits.length - DEFAULT_WINDOW;
  const trainEnd = Math.floor(samplesCount * 0.6), calibrationEnd = Math.floor(samplesCount * 0.8);
  const trainEndTick = DEFAULT_WINDOW + trainEnd;
  const model = fitModel(digits, labels, trainEndTick, modelFamily);
  const calibrationRows = [];
  for (let i = trainEndTick; i < DEFAULT_WINDOW + calibrationEnd; i++) {
    if (labels[i] === null) continue;
    calibrationRows.push({ x: logit(model.probability(digits, i - 1)), y: labels[i] });
  }
  const calibration = fitPlatt(calibrationRows.map(r => r.x), calibrationRows.map(r => r.y));
  const holdoutRows = [];
  for (let i = DEFAULT_WINDOW + calibrationEnd; i < digits.length; i++) {
    if (labels[i] === null) continue;
    const p = sigmoid(calibration.a * logit(model.probability(digits, i - 1)) + calibration.b);
    holdoutRows.push({ p, y: labels[i] });
  }
  const trainSamples = labels.slice(1, trainEndTick).filter(y => y !== null).length;
  if (calibrationRows.length < MIN_CALIBRATION || holdoutRows.length < MIN_HOLDOUT || trainSamples < MIN_TRAIN) return { approved: false, reason: "insufficient_splits", prediction: null, confidence: null };
  const holdout = scoreRows(holdoutRows);
  const p = sigmoid(calibration.a * logit(model.probability(digits, digits.length - 1)) + calibration.b);
  const confidence = Math.max(p, 1 - p);
  const approved = holdout.confident_n >= MIN_CONFIDENT_HOLDOUT && holdout.confident_accuracy >= 0.8 && holdout.ece <= MAX_ECE && holdout.brier_skill >= MIN_BRIER_SKILL && confidence >= MIN_CONFIDENCE;
  const prediction = contractType === "EVEN_ODD" ? (p >= 0.5 ? "EVEN" : "ODD")
    : contractType === "OVER_UNDER" ? (p >= 0.5 ? "OVER" : "UNDER")
    : contractType === "MATCHES_DIFFERS" ? (p >= 0.5 ? "MATCHES" : "DIFFERS")
    : (p >= 0.5 ? "RISE" : "FALL");
  return { approved, reason: approved ? "validated" : "holdout_gate_failed", contract_type: contractType, barrier, model_family: modelFamily, model_version: "hybrid-digit-ensemble-wf-5", candidate_confidence: confidence, prediction: approved ? prediction : null, confidence: approved ? confidence : null, holdout, calibration, counts: { train: trainSamples, calibration: calibrationRows.length, holdout: holdoutRows.length }, thresholds: { min_confident_holdout: MIN_CONFIDENT_HOLDOUT, min_confident_accuracy: 0.8, max_ece: MAX_ECE, min_brier_skill: MIN_BRIER_SKILL, min_current_confidence: MIN_CONFIDENCE } };
}
export function evaluateAll(ticks) {
  const families = ["markov1", "context2", "recency1", "ensemble"];
  return families.flatMap(family => [
    evaluateMarket(ticks, "EVEN_ODD", null, family),
    ...Array.from({ length: 9 }, (_, barrier) => evaluateMarket(ticks, "OVER_UNDER", barrier, family)),
    ...Array.from({ length: 10 }, (_, barrier) => evaluateMarket(ticks, "MATCHES_DIFFERS", barrier, family)),
    evaluateMarket(ticks, "RISE_FALL", null, family),
  ]);
}

export function evaluateBest(ticks) {
  if (!Array.isArray(ticks) || ticks.length < 5000) return { approved: false, reason: "insufficient_history", required: 5000, available: ticks?.length || 0, prediction: null, confidence: null };
  const selectionTicks = ticks.slice(0, Math.floor(ticks.length * 0.8));
  const selectionResults = evaluateAll(selectionTicks);
  const eligible = selectionResults.filter(x => x.approved);
  if (!eligible.length) {
    const topRejections = selectionResults.filter(x => x.holdout).sort((a,b) => b.holdout.brier_skill - a.holdout.brier_skill).slice(0,3).map(x => ({ model_family:x.model_family, contract_type:x.contract_type, barrier:x.barrier, confidence:x.candidate_confidence, holdout:{n:x.holdout.n,accuracy:x.holdout.accuracy,confident_n:x.holdout.confident_n,confident_accuracy:x.holdout.confident_accuracy,brier_skill:x.holdout.brier_skill,ece:x.holdout.ece}, thresholds:x.thresholds }));
    return { approved: false, reason: "no_selection_candidate", prediction: null, confidence: null, selection_candidates: 0, top_rejections: topRejections };
  }
  eligible.sort((a,b) => b.holdout.brier_skill - a.holdout.brier_skill || b.candidate_confidence - a.candidate_confidence);
  const selected = eligible[0];
  const confirmation = evaluateMarket(ticks, selected.contract_type, selected.barrier, selected.model_family);
  if (!confirmation.approved) return { ...confirmation, approved: false, reason: "final_confirmation_failed", prediction: null, confidence: null, selection_metrics: selected.holdout, selection_candidates: eligible.length };
  return { ...confirmation, reason: "validated_final_holdout", selection_metrics: selected.holdout, selection_candidates: eligible.length };
}
