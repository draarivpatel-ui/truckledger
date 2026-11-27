// Perishable prep batching and food-waste smoother. Compares one batch prepped at open with two
// right-sized waves, for a forecast that the real traffic may miss.
//
// Model (deterministic, per perishable line)
// - F = forecast servings for the shift, A = F * demand% (the traffic that actually shows up),
//   b = safety buffer, s1 = share of demand in the first half of the shift, s2 = 1 - s1.
// - Hold window: prepped food is usable for holdHours (for example 4 hours under time as a public
//   health control, FDA Food Code 2022 3-501.19). Demand that arrives after a batch expires cannot be
//   served from it, so coverage = min(1, holdHours / hours the batch must last).
// - Single batch: prep F * (1 + b) at open; it must last the whole shift.
// - Two waves: wave 1 = F * s1 * (1 + b) at open. At midshift the crew sees how wave 1 sold and
//   preps wave 2 = F * s2 * (observed rate) * (1 + b), minus any wave-1 food still inside its hold
//   window at close (carry-over is allowed only when holdHours >= shiftHours).
// - Leftover servings are thrown away at close. Weight is servings * portion; cost is weight * $/lb.
//
// CO2e is an educational estimate, not measured field data: only avoided production is source
// reduction, valued with US EPA WARM Version 16 (December 2023), Exhibit 1-1, "Net Source Reduction
// Emissions for Current Mix of Inputs" in metric tons CO2e per short ton of food: food waste 3.66,
// non-meat 0.76, meat only 15.10. A short ton is 2,000 lb, so kg CO2e per lb = factor / 2. Food
// already prepped that is sold instead of discarded is a reduced unsold discard, honestly reported
// separately and never given a source-reduction credit.
export const WARM_FACTORS = Object.freeze({ mixed: 3.66, nonmeat: 0.76, meat: 15.1 });
export const WASTE_CATS = Object.freeze(Object.keys(WARM_FACTORS));
export const KG_PER_LB = 0.45359237;
export const TPHC_HOURS = 4;

export function kgCO2ePerLb(cat) {
  const f = WARM_FACTORS[cat];
  return f === undefined ? null : f / 2;
}

function policyResult(prepServings, soldServings, leftServings, lostServings, line) {
  const lbPerServing = line.portionOz / 16;
  return {
    prep: prepServings,
    prepLb: prepServings * lbPerServing,
    sold: soldServings,
    leftover: leftServings,
    lost: lostServings,
    leftoverLb: leftServings * lbPerServing,
    leftoverKg: leftServings * lbPerServing * KG_PER_LB,
    spoilage: leftServings * lbPerServing * line.costPerLb
  };
}

export function singleBatch(line, p) {
  const F = line.servings;
  const A = (F * p.demand) / 100;
  const b = p.buffer / 100;
  const prep = F * (1 + b);
  const cover = Math.min(1, line.holdHours / p.shiftHours);
  const sold = Math.min(A * cover, prep);
  return policyResult(prep, sold, prep - sold, Math.max(0, A - sold), line);
}

export function twoWave(line, p) {
  const F = line.servings;
  const A = (F * p.demand) / 100;
  const b = p.buffer / 100;
  const s1 = p.wave1 / 100;
  const s2 = 1 - s1;
  const half = p.shiftHours / 2;
  const cover = Math.min(1, line.holdHours / half);
  const w1 = F * s1 * (1 + b);
  const sold1 = Math.min(A * s1 * cover, w1);
  const left1 = w1 - sold1;
  // What the crew can observe at midshift: sales against the wave-1 forecast.
  const rate = F * s1 > 0 ? sold1 / (F * s1) : p.demand / 100;
  const target2 = F * s2 * rate * (1 + b);
  const carry = line.holdHours >= p.shiftHours ? Math.min(left1, target2) : 0;
  const w2 = Math.max(0, target2 - carry);
  const supply2 = carry + w2;
  const sold2 = Math.min(A * s2 * cover, supply2);
  const leftover = (left1 - carry) + (supply2 - sold2);
  return policyResult(w1 + w2, sold1 + sold2, leftover, Math.max(0, A - sold1 - sold2), line);
}

export function analyzeLine(line, p) {
  const single = singleBatch(line, p);
  const two = twoWave(line, p);
  const savedLb = single.leftoverLb - two.leftoverLb;
  const productionDeltaLb = single.prepLb - two.prepLb;
  const perLb = kgCO2ePerLb(line.cat);
  const avoidedProductionLb = Math.max(0, productionDeltaLb);
  const reducedDiscardLb = Math.max(0, savedLb);
  const sourceReductionCo2eKg = perLb === null ? null : avoidedProductionLb * perLb;
  return {
    single,
    two,
    savedLb,
    savedKg: savedLb * KG_PER_LB,
    savedCost: single.spoilage - two.spoilage,
    productionDeltaLb,
    avoidedProductionLb,
    reducedDiscardLb,
    sourceReductionCo2eKg,
    co2eKg: sourceReductionCo2eKg,
    singleOverHold: p.shiftHours > line.holdHours,
    twoOverHold: p.shiftHours / 2 > line.holdHours,
    wavesNeeded: Math.ceil(p.shiftHours / line.holdHours - 1e-9)
  };
}

// Totals. Reduced unsold discard and avoided production are different physical quantities. The
// first is food already prepped that would have been binned but is instead sold; it gets no EPA
// source-reduction credit. The second is food never produced at all, and only it gets the WARM
// source-reduction CO2e factor. Negative deltas never become negative "avoided" amounts.
export function analyzeWaste(waste, demandOverride) {
  const p = { shiftHours: waste.shiftHours, buffer: waste.buffer, wave1: waste.wave1, demand: demandOverride ?? waste.demand };
  const lines = waste.lines.map((l) => analyzeLine(l, p));
  const sum = (f) => lines.reduce((s, l) => s + f(l), 0);
  const singleSpoil = sum((l) => l.single.spoilage);
  const twoSpoil = sum((l) => l.two.spoilage);
  const savedLb = sum((l) => l.savedLb);
  const savedCost = singleSpoil - twoSpoil;
  const avoidedProductionLb = sum((l) => l.avoidedProductionLb);
  const reducedDiscardLb = sum((l) => l.reducedDiscardLb);
  const sourceReductionCo2eKg = lines.some((l) => l.sourceReductionCo2eKg === null) ? null : sum((l) => l.sourceReductionCo2eKg);
  // Pounds, dollars and CO2e are judged separately: two waves can leave fewer pounds of a cheap
  // food but more of an expensive one, so each "saved" figure is shown only when it is positive.
  const lbSaved = Math.round(savedLb * 1000) > 0;
  const costSaved = Math.round(savedCost * 100) > 0;
  const productionSaved = Math.round(avoidedProductionLb * 1000) > 0;
  const co2Saved = sourceReductionCo2eKg !== null && Math.round(sourceReductionCo2eKg * 1000) > 0;
  const noSavings = !lbSaved && !costSaved && !productionSaved;
  return {
    lines,
    demand: p.demand,
    singleSpoil,
    twoSpoil,
    singleLeftLb: sum((l) => l.single.leftoverLb),
    twoLeftLb: sum((l) => l.two.leftoverLb),
    singleLost: sum((l) => l.single.lost),
    twoLost: sum((l) => l.two.lost),
    noSavings,
    netLb: savedLb,
    netCost: savedCost,
    reducedDiscardLb,
    avoidedProductionLb,
    sourceReductionCo2eKg,
    savedLb: lbSaved ? savedLb : null,
    savedKg: lbSaved ? savedLb * KG_PER_LB : null,
    savedCost: costSaved ? savedCost : null,
    co2eKg: co2Saved ? sourceReductionCo2eKg : null,
    anySingleOverHold: lines.some((l) => l.singleOverHold),
    anyTwoOverHold: lines.some((l) => l.twoOverHold)
  };
}

// Spoilage dollars thrown away at a given traffic level under a prep policy, for the stress test.
export function spoilageAt(waste, policy, pct) {
  if (policy === 'none' || waste.lines.length === 0) return 0;
  const r = analyzeWaste(waste, pct);
  return policy === 'twoWave' ? r.twoSpoil : r.singleSpoil;
}
