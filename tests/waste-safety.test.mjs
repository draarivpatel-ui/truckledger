import test from 'node:test';
import assert from 'node:assert/strict';
import { singleBatch, twoWave, analyzeWaste, analyzeLine, kgCO2ePerLb, WARM_FACTORS, KG_PER_LB, spoilageAt } from '../js/waste-engine.mjs';
import { checkHolding, checkCooling, checkCook, checkTanks, checkHandwash, inDangerZone, analyzeSafety, COLD_MAX_F, HOT_MIN_F, COOL_STAGE1_MIN, COOL_TOTAL_MIN, REHEAT_MAX_MIN, TANK_RATIO_PCT, HANDWASH_RULES, COOK_RULES } from '../js/safety-engine.mjs';
import { presetBody, PRESET_IDS } from '../js/presets.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const line = (over = {}) => ({ key: '', label: 'pico', servings: 100, portionOz: 2, costPerLb: 4, holdHours: 12, cat: 'nonmeat', ...over });
const P = (over = {}) => ({ shiftHours: 6, buffer: 10, wave1: 50, demand: 60, ...over });

test('EPA WARM v16 source reduction factors are 3.66, 0.76 and 15.10 MTCO2e per short ton', () => {
  assert.deepEqual({ ...WARM_FACTORS }, { mixed: 3.66, nonmeat: 0.76, meat: 15.1 });
  near(kgCO2ePerLb('mixed'), 1.83); // 3.66 t / 2,000 lb = 1.83 kg per lb
  near(KG_PER_LB, 0.45359237);
  assert.equal(kgCO2ePerLb('plutonium'), null);
});

test('single batch on a 60% day: 110 servings prepped, 60 sold, 50 thrown away', () => {
  const r = singleBatch(line(), P());
  near(r.prep, 110);
  near(r.sold, 60);
  near(r.leftover, 50);
  near(r.leftoverLb, 50 * 2 / 16);
  near(r.spoilage, 50 * 2 / 16 * 4);
  near(r.lost, 0);
});

test('two waves on a 60% day: wave 2 is sized from what wave 1 sold, so only the buffer is left', () => {
  const r = twoWave(line({ holdHours: 2 }), P({ shiftHours: 4 }));
  // wave1 = 55, sold 30, left 25 (no carry: hold 2 h < shift 4 h); wave2 = 50 * 0.6 * 1.1 = 33, sold 30.
  near(r.prep, 88);
  near(r.sold, 60);
  near(r.leftover, 28);
});

test('two waves carry wave-1 food into wave 2 when it is still inside its hold window', () => {
  const r = twoWave(line({ holdHours: 12 }), P());
  // wave1 55, sold 30, left 25 carries; target2 33, so wave 2 only preps 8.
  near(r.prep, 63);
  near(r.leftover, 3);
});

test('a hold window shorter than the shift cuts single-batch sales and is flagged', () => {
  const a = analyzeLine(line({ holdHours: 3 }), P({ demand: 100 }));
  assert.equal(a.singleOverHold, true);
  assert.equal(a.twoOverHold, false);
  near(a.single.sold, 50); // only the first 3 of 6 hours can be served
  near(a.single.lost, 50);
  assert.equal(a.wavesNeeded, 2);
});

test('waste savings: pounds, kilograms and dollars follow leftovers, while CO2e follows avoided production', () => {
  const w = analyzeWaste({ ...P(), lines: [line({ cat: 'mixed' })] });
  const a = w.lines[0];
  near(w.savedLb, a.single.leftoverLb - a.two.leftoverLb);
  near(w.savedKg, w.savedLb * KG_PER_LB);
  near(w.savedCost, w.singleSpoil - w.twoSpoil);
  near(w.avoidedProductionLb, a.single.prepLb - a.two.prepLb);
  near(w.co2eKg, w.avoidedProductionLb * 1.83);
  assert.equal(w.noSavings, false);
});

test('Sol fixture: reduced discard is not source reduction when both plans prep the same 100 lb', () => {
  const w = analyzeWaste({ shiftHours: 8, buffer: 0, wave1: 50, demand: 125, lines: [line({ servings: 100, portionOz: 16, holdHours: 4, cat: 'mixed' })] });
  near(w.reducedDiscardLb, 37.5);
  near(w.avoidedProductionLb, 0);
  near(w.sourceReductionCo2eKg, 0);
  assert.equal(w.co2eKg, null);
  near(w.lines[0].single.prepLb, 100);
  near(w.lines[0].two.prepLb, 100);
  near(w.lines[0].single.leftoverLb, 37.5);
  near(w.lines[0].two.leftoverLb, 0);
});

test('a busy day where two waves save nothing reports no savings, never a negative avoided CO2e', () => {
  const w = analyzeWaste({ shiftHours: 4, buffer: 0, wave1: 50, demand: 200, lines: [line({ holdHours: 8 })] });
  assert.equal(w.noSavings, true);
  assert.equal(w.savedLb, null);
  assert.equal(w.co2eKg, null);
  assert.equal(w.savedCost, null);
});

test('zero servings and an empty line list do not divide by zero', () => {
  const w = analyzeWaste({ ...P(), lines: [line({ servings: 0 })] });
  assert.equal(w.noSavings, true);
  assert.ok(Number.isFinite(w.singleSpoil));
  const e = analyzeWaste({ ...P(), lines: [] });
  assert.equal(e.singleSpoil, 0);
  assert.equal(spoilageAt({ ...P(), lines: [] }, 'single', 50), 0);
});

test('stress spoilage: none policy is zero; two-wave is never above single on a slow day for every preset', () => {
  for (const id of PRESET_IDS) {
    const b = presetBody(id);
    assert.equal(spoilageAt(b.waste, 'none', 40), 0);
    assert.ok(spoilageAt(b.waste, 'twoWave', 40) <= spoilageAt(b.waste, 'single', 40) + 1e-9, id);
  }
});

test('every preset saves food with two waves at its own demand level', () => {
  for (const id of PRESET_IDS) {
    const w = analyzeWaste(presetBody(id).waste);
    assert.ok(w.savedLb > 0 && w.co2eKg > 0 && w.savedCost > 0, id);
  }
});

// ---------- FDA Food Code 2022 ----------
test('thresholds are the Food Code 2022 values', () => {
  assert.equal(COLD_MAX_F, 41);
  assert.equal(HOT_MIN_F, 135);
  assert.equal(COOL_STAGE1_MIN, 120);
  assert.equal(COOL_TOTAL_MIN, 360);
  assert.equal(TANK_RATIO_PCT, 115);
  assert.equal(HANDWASH_RULES.fda2022, 85);
  assert.deepEqual(Object.fromEntries(Object.entries(COOK_RULES).map(([k, v]) => [k, v.minF])), { poultry: 165, ground: 155, intact: 145, reheat: 165 });
  assert.equal(COOK_RULES.reheat.section, '3-403.11(A)');
});

test('cold holding: 41.0 F passes, 41.1 F fails (3-501.16)', () => {
  assert.equal(checkHolding({ mode: 'cold', temp: 41 }).pass, true);
  assert.equal(checkHolding({ mode: 'cold', temp: 41.1 }).pass, false);
  assert.equal(checkHolding({ mode: 'cold', temp: -10 }).pass, true);
});

test('hot holding: 135.0 F passes, 134.9 F fails (3-501.16)', () => {
  assert.equal(checkHolding({ mode: 'hot', temp: 135 }).pass, true);
  assert.equal(checkHolding({ mode: 'hot', temp: 134.9 }).pass, false);
});

test('danger zone is strictly between 41 F and 135 F', () => {
  assert.equal(inDangerZone(41), false);
  assert.equal(inDangerZone(41.1), true);
  assert.equal(inDangerZone(134.9), true);
  assert.equal(inDangerZone(135), false);
});

test('cooling stage 1: 70 F at 120 min passes, 121 min fails as a stage-1 violation', () => {
  assert.equal(checkCooling({ m70: 120, m41: 300 }).violation, null);
  const r = checkCooling({ m70: 121, m41: 300 });
  assert.equal(r.violation, 'stage1');
  assert.equal(r.stage1, false);
  assert.equal(r.stage2, true);
});

test('cooling stage 2: 41 F at 360 min total passes, 361 min fails as a stage-2 violation', () => {
  assert.equal(checkCooling({ m70: 120, m41: 360 }).violation, null);
  assert.equal(checkCooling({ m70: 120, m41: 361 }).violation, 'stage2');
  assert.equal(checkCooling({ m70: 150, m41: 400 }).violation, 'both');
});

test('cooling stage 2 gets the rest of the 6 hours: a 60 min stage 1 leaves 300 min, more than 4 hours', () => {
  const r = checkCooling({ m70: 60, m41: 350 });
  assert.equal(r.violation, null);
  assert.equal(r.stage2Minutes, 290);
  assert.equal(r.stage2Allowance, 300);
});

test('a cooling log where 41 F comes before 70 F is invalid, not a pass', () => {
  const r = checkCooling({ m70: 200, m41: 100 });
  assert.equal(r.valid, false);
  assert.equal(r.violation, 'invalid');
});

const cookInput = (cat, temp, over = {}) => ({ cat, temp, holdSec: cat === 'ground' ? 17 : cat === 'intact' || cat === 'reheat' ? 15 : 0, reheatMin: cat === 'reheat' ? 60 : null, ...over });

test('cooking temperatures at and just below each minimum (3-401.11, 3-403.11)', () => {
  for (const [cat, rule] of Object.entries(COOK_RULES)) {
    assert.equal(checkCook(cookInput(cat, rule.minF)).pass, true, cat);
    assert.equal(checkCook(cookInput(cat, rule.minF - 0.1)).pass, false, cat);
  }
  assert.equal(checkCook({ cat: 'mystery', temp: 500 }).pass, false);
});

test('reheating for hot holding requires 165 F, 15 seconds and no more than 120 minutes', () => {
  assert.equal(REHEAT_MAX_MIN, 120);
  assert.equal(checkCook(cookInput('reheat', 165, { reheatMin: 120 })).pass, true);
  for (const bad of [
    cookInput('reheat', 164.9),
    cookInput('reheat', 165, { holdSec: 14 }),
    cookInput('reheat', 165, { reheatMin: 121 })
  ]) assert.equal(checkCook(bad).status, 'fail', JSON.stringify(bad));
});

test('blank or incomplete safety readings are pending, never passing', () => {
  assert.equal(checkHolding({ mode: 'hot', temp: null }).status, 'pending');
  assert.equal(checkCooling({ m70: null, m41: 300 }).status, 'pending');
  for (const missing of [
    cookInput('reheat', null),
    cookInput('reheat', 165, { holdSec: null }),
    cookInput('reheat', 165, { reheatMin: null })
  ]) {
    const r = checkCook(missing);
    assert.equal(r.status, 'pending');
    assert.equal(r.pass, false);
  }
  const s = presetBody('taco').safety;
  s.holding[0].temp = null;
  const a = analyzeSafety(s);
  assert.equal(a.ready, false);
  assert.ok(a.pending >= 1);
  assert.ok(a.fails >= 1);
});

test('waste tank must be at least 15% larger than the fresh tank: 40 gal needs exactly 46.00 (5-401.11)', () => {
  assert.equal(checkTanks(40, 46).pass, true);
  assert.equal(checkTanks(40, 45.99).pass, false);
  assert.equal(checkTanks(40, 46).required, 46);
  // 100 * 1.15 is 114.99999999999999 in floats; the integer check still needs 115.00
  assert.equal(checkTanks(100, 115).pass, true);
  assert.equal(checkTanks(100, 114.99).pass, false);
});

test('tank requirement rounds up to the next hundredth of a gallon', () => {
  const r = checkTanks(33.33, 38.33);
  assert.equal(r.required, 38.33); // 33.33 * 1.15 = 38.3295, rounded up
  assert.equal(r.pass, true);
  assert.equal(checkTanks(33.33, 38.32).pass, false);
  assert.equal(checkTanks(0, 10).valid, false);
});

test('handwash sink: FDA 2022 needs 85 F, the stricter local rule 100 F (5-202.12)', () => {
  assert.equal(checkHandwash(85, 'fda2022').pass, true);
  assert.equal(checkHandwash(84.9, 'fda2022').pass, false);
  assert.equal(checkHandwash(99.9, 'local100').pass, false);
  assert.equal(checkHandwash(100, 'local100').pass, true);
});

test('safety summary counts every failed reading and every unchecked readiness item', () => {
  const s = presetBody('grilled').safety;
  const r = analyzeSafety(s);
  // mac well 131 F hot, soup stage 1, tanks 30/30, Class K missing
  assert.equal(r.fails, 4);
  assert.deepEqual(r.missing, ['classK']);
  assert.equal(r.ready, false);
  const ok = analyzeSafety({ ...s, holding: [], cooling: [], cook: [], grey: 40, checks: { ...s.checks, classK: true } });
  assert.equal(ok.ready, true);
});

test('the BBQ preset shows an exact stage-2 cooling violation on the brisket', () => {
  const r = analyzeSafety(presetBody('bbq').safety);
  assert.equal(r.cooling[0].violation, 'stage2');
  assert.equal(r.cooling[1].violation, null);
});

test('mixed result: fewer pounds but more dollars thrown away never shows negative saved dollars', () => {
  // Line A (cheap, 3 h hold on a 6 h shift) saves many pounds with two waves. Line B (expensive,
  // long hold) leaves slightly more with two waves at 105% demand inside a 10% buffer.
  const w = analyzeWaste({ shiftHours: 6, buffer: 10, wave1: 50, demand: 105, lines: [
    line({ servings: 100, portionOz: 16, costPerLb: 0.1, holdHours: 3, cat: 'nonmeat' }),
    line({ servings: 100, portionOz: 16, costPerLb: 1000, holdHours: 12, cat: 'meat' })
  ] });
  assert.ok(w.netLb > 0, 'two waves leave fewer pounds overall');
  assert.ok(w.netCost < 0, 'but more dollars of food');
  assert.ok(w.savedLb > 0);
  assert.equal(w.savedCost, null);
  assert.equal(w.noSavings, false);
  near(w.netLb, 49.75 - 0.25);
  near(w.netCost, 49.75 * 0.1 - 0.25 * 1000);
});

test('an unknown waste category propagates n/a CO2e instead of silently meaning zero', () => {
  const a = analyzeLine(line({ cat: 'plutonium' }), P());
  assert.equal(a.sourceReductionCo2eKg, null);
  assert.equal(a.co2eKg, null);
  const w = analyzeWaste({ ...P(), lines: [line({ cat: 'plutonium' })] });
  assert.equal(w.sourceReductionCo2eKg, null);
  assert.equal(w.co2eKg, null);
  assert.ok(w.savedLb > 0, 'the physical waste calculation still appears');
});

test('safety checks fail closed on impossible modes, rules and negative times', () => {
  const h = checkHolding({ mode: 'warm', temp: 200 });
  assert.equal(h.status, 'fail');
  assert.equal(h.valid, false);
  assert.equal(h.limit, null);
  const hw = checkHandwash(90, 'bad-rule');
  assert.equal(hw.status, 'fail');
  assert.equal(hw.valid, false);
  assert.equal(hw.limit, null);
  const cool = checkCooling({ m70: -1, m41: 20 });
  assert.equal(cool.valid, false);
  assert.equal(cool.violation, 'invalid');
  const reheat = checkCook({ cat: 'reheat', temp: 165, holdSec: 15, reheatMin: -1 });
  assert.equal(reheat.status, 'fail');
  assert.equal(reheat.reheatTimePass, false);
});
