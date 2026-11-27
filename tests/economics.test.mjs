import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMenu, analyzeShift, breakEvenOrders, stressTest, recipeCost, cardFeePerItem, dailyOverhead, ingredientCost } from '../js/economics-engine.mjs';
import { presetBody, PRESET_IDS } from '../js/presets.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const ing = (cost, qty, yieldPct = 100) => ({ key: '', label: 'x', cost, unit: 'lb', qty, yieldPct });
const item = (price, pack, units, ingredients) => ({ key: '', label: 'i', price, pack, units, ingredients });
const menuOf = (items, over = {}) => ({ cardPct: 0, cardFixed: 0, cardShare: 0, itemsPerOrder: 1, target: 32, items, ...over });
const shiftOf = (over = {}) => ({ commissary: 0, days: 1, propane: 0, generator: 0, permit: 0, crewHours: 0, wage: 0, other: 0, startCash: 0, stressPrep: 'none', shifts: [], ...over });

test('recipe cost divides by usable yield: 0.5 lb at $4.00 with 80% yield costs $2.50', () => {
  near(ingredientCost(ing(4, 0.5, 80)), 2.5);
  near(recipeCost(item(10, 0, 1, [ing(4, 0.5, 80), ing(1, 1)])), 3.5);
});

test('card fee is per order: 2.6% + $0.10 on 85% card orders with 2 items per order', () => {
  const fee = cardFeePerItem(10, { cardPct: 2.6, cardFixed: 0.1, cardShare: 85, itemsPerOrder: 2 });
  near(fee, 0.85 * (0.26 + 0.05));
});

test('food cost % and contribution margin per item', () => {
  const m = analyzeMenu(menuOf([item(10, 0.5, 10, [ing(3, 1)])], { cardPct: 3, cardShare: 100 }));
  const r = m.rows[0];
  near(r.recipe, 3);
  near(r.foodCostPct, 30);
  near(r.fee, 0.3);
  near(r.cm, 10 - 3 - 0.5 - 0.3);
  assert.equal(r.overTarget, false);
});

test('food cost at exactly the 32% target is not flagged, a hair over is', () => {
  const at = analyzeMenu(menuOf([item(10, 0, 1, [ing(3.2, 1)])])).rows[0];
  assert.equal(at.overTarget, false);
  const over = analyzeMenu(menuOf([item(10, 0, 1, [ing(3.21, 1)])])).rows[0];
  assert.equal(over.overTarget, true);
});

test('zero price gives n/a food cost and n/a CM %, never Infinity or NaN', () => {
  const r = analyzeMenu(menuOf([item(0, 0.2, 5, [ing(1, 1)])])).rows[0];
  assert.equal(r.foodCostPct, null);
  assert.equal(r.cmPct, null);
  near(r.cm, -1.2);
});

test('Kasavana-Smith: four items land in Star, Plowhorse, Puzzle and Dog', () => {
  // CM: 8, 2, 9, 1. Units: 50, 60, 10, 5. Weighted avg CM = (400+120+90+5)/125 = 4.92.
  // Popularity threshold = 0.7 / 4 = 17.5% of 125 units = 21.875 units.
  const m = analyzeMenu(menuOf([item(10, 0, 50, [ing(2, 1)]), item(4, 0, 60, [ing(2, 1)]), item(12, 0, 10, [ing(3, 1)]), item(3, 0, 5, [ing(2, 1)])]));
  assert.deepEqual(m.rows.map((r) => r.cls), ['star', 'plowhorse', 'puzzle', 'dog']);
  near(m.avgCM, 615 / 125);
  near(m.popThresholdPct, 17.5);
});

test('Kasavana-Smith boundaries: exactly 70% of an equal share is high popularity; exactly the average CM is high margin', () => {
  // 2 items, 100 units: threshold 35 units. Item A 35 units, item B 65.
  const m = analyzeMenu(menuOf([item(5, 0, 35, [ing(1, 1)]), item(5, 0, 65, [ing(1, 1)])]));
  assert.equal(m.rows[0].highPop, true);
  assert.equal(m.rows[0].highMargin, true); // both CM 4 = the average
  const below = analyzeMenu(menuOf([item(5, 0, 34, [ing(1, 1)]), item(5, 0, 66, [ing(1, 1)])]));
  assert.equal(below.rows[0].highPop, false);
});

test('average CM with float noise (0.1 + 0.2 style) never flips an equal item to low margin', () => {
  const m = analyzeMenu(menuOf([item(0.3, 0, 3, [ing(0.1, 1)]), item(0.3, 0, 7, [ing(0.1, 1)])]));
  assert.ok(m.rows.every((r) => r.highMargin));
});

test('no units sold: classes, average CM and contribution per order are null', () => {
  const m = analyzeMenu(menuOf([item(5, 0, 0, [ing(1, 1)])]));
  assert.equal(m.rows[0].cls, null);
  assert.equal(m.avgCM, null);
  assert.equal(m.orderCM, null);
  assert.equal(m.rows[0].mixPct, null);
});

test('a menu whose average contribution is zero or negative withholds the four classes', () => {
  // One zero-price item: CM is a true -1.20, but a negative-average menu must never be a Star.
  const loss = analyzeMenu(menuOf([item(0, 0.2, 5, [ing(1, 1)])]));
  assert.equal(loss.avgCM, -1.2);
  assert.equal(loss.matrixWithheld, true);
  assert.equal(loss.rows[0].cls, null);
  assert.equal(loss.rows[0].highPop, null);
  assert.equal(loss.rows[0].highMargin, null);
  // A 100% card fee drives the only item to exactly zero contribution.
  const zero = analyzeMenu(menuOf([item(10, 0, 5, [ing(0, 1)])], { cardPct: 100, cardShare: 100 }));
  assert.equal(zero.avgCM, 0);
  assert.equal(zero.matrixWithheld, true);
  assert.equal(zero.rows[0].cls, null);
  // A profitable menu still classifies every item.
  const profit = analyzeMenu(menuOf([item(10, 0, 50, [ing(2, 1)])]));
  assert.equal(profit.matrixWithheld, false);
  assert.equal(profit.rows[0].cls, 'star');
});

test('empty menu is handled without throwing', () => {
  const m = analyzeMenu(menuOf([]));
  assert.equal(m.n, 0);
  assert.equal(m.popThresholdPct, null);
  assert.equal(m.orderCM, null);
});

test('invariant: per-item CM x units equals CM per order x orders for every preset', () => {
  for (const id of PRESET_IDS) {
    const b = presetBody(id);
    const m = analyzeMenu(b.menu);
    near(m.rows.reduce((s, r) => s + r.cm * r.units, 0), m.orderCM * m.ordersPerShift, 1e-6);
  }
});

test('daily overhead amortizes commissary rent over operating days and adds labor', () => {
  const oh = dailyOverhead(shiftOf({ commissary: 900, days: 22, propane: 18, generator: 14, permit: 5, crewHours: 12, wage: 15, other: 25 }));
  near(oh.commissaryDaily, 900 / 22);
  near(oh.labor, 180);
  near(oh.total, 900 / 22 + 18 + 14 + 5 + 180 + 25);
});

test('break-even orders: exact cover is not rounded up, a cent more needs one more order', () => {
  assert.equal(breakEvenOrders(300, 7.5), 40);
  assert.equal(breakEvenOrders(300.01, 7.5), 41);
  assert.equal(breakEvenOrders(0.3, 0.1), 3); // float 0.3 / 0.1 = 2.9999999999999996
  assert.equal(breakEvenOrders(0, 5), 0);
});

test('break-even is null (infeasible) for zero, negative or missing contribution, never for a positive fraction of a cent', () => {
  assert.equal(breakEvenOrders(100, 0), null);
  assert.equal(breakEvenOrders(100, -2), null);
  assert.equal(breakEvenOrders(100, null), null);
  assert.equal(breakEvenOrders(100, 0.00004), 2500000);
});

test('break-even uses the unrounded exact contribution: Sol regression fixture needs 2218 orders', () => {
  const menu = menuOf([item(0.01, 0, 1, [])], { cardPct: 95.49, cardFixed: 0, cardShare: 100, itemsPerOrder: 1 });
  const s = analyzeShift(menu, shiftOf({ permit: 1 }));
  assert.ok(Math.abs(s.menu.orderCM - 0.000451) < 1e-12, `raw contribution ${s.menu.orderCM}`);
  assert.equal(s.breakEven, 2218);
  assert.equal(breakEvenOrders(1, 0.000451), 2218);
  assert.ok(2218 * 0.000451 >= 1);
  assert.ok(2217 * 0.000451 < 1);
});

test('a 100% card fee makes break-even infeasible instead of a huge number', () => {
  const s = analyzeShift(menuOf([item(10, 0, 20, [ing(1, 1)])], { cardPct: 100, cardShare: 100 }), shiftOf({ other: 100 }));
  assert.ok(s.menu.orderCM < 0);
  assert.equal(s.breakEven, null);
  assert.equal(s.breakEvenRevenue, null);
  assert.equal(s.marginOfSafetyPct, null);
});

test('margin of safety compares forecast orders with break-even', () => {
  const s = analyzeShift(menuOf([item(10, 0, 100, [ing(2, 1)])]), shiftOf({ other: 400 }));
  assert.equal(s.breakEven, 50);
  near(s.marginOfSafetyPct, 50);
  near(s.breakEvenRevenue, 500);
});

test('stress test: a shift-1 shortfall is flagged even when a busy weekend ends the week far ahead', () => {
  const menu = menuOf([item(10, 0, 100, [ing(2, 1)])]); // $8 per order, 100 orders forecast
  const shift = shiftOf({ other: 500, startCash: 100, shifts: [{ kind: 'rain', pct: 20 }, { kind: 'busy', pct: 300 }, { kind: 'busy', pct: 300 }] });
  const r = stressTest(menu, shift);
  assert.equal(r.firstShortfall, 0);
  assert.equal(r.shifts[0].low, 100 - 500); // costs are paid before the first sale
  assert.equal(r.shifts[0].close, 100 - 500 + 160);
  // Shift 2 opens at -240 and pays 500 before its busy sales arrive: the deepest point of the week.
  assert.equal(r.minShift, 1);
  assert.equal(r.minCash, -240 - 500);
  assert.ok(r.endCash > 0, 'the week ends positive');
  assert.ok(r.totalNet > 0, 'and the week as a whole is profitable');
});

test('stress test: no shortfall when the running balance never dips below zero', () => {
  const r = stressTest(menuOf([item(10, 0, 100, [ing(2, 1)])]), shiftOf({ other: 500, startCash: 600, shifts: [{ kind: 'normal', pct: 100 }, { kind: 'slow', pct: 50 }] }));
  assert.equal(r.firstShortfall, null);
  assert.equal(r.minCash, 100); // 600 - 500 before sales
});

test('stress test ledger is whole cents and closes add up exactly', () => {
  const b = presetBody('taco');
  const r = stressTest(b.menu, b.shift, () => 12.345);
  let bal = Math.round(b.shift.startCash * 100);
  for (const s of r.shifts) {
    for (const v of [s.contribution, s.overhead, s.spoilage, s.net, s.low, s.close]) assert.ok(Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6);
    bal += Math.round(s.net * 100);
    assert.equal(Math.round(s.close * 100), bal);
  }
  assert.equal(r.shifts[0].spoilage, 12.35);
});

test('stress test spoilage lowers the low point of a slow shift', () => {
  const menu = menuOf([item(10, 0, 100, [ing(2, 1)])]);
  const shift = shiftOf({ other: 100, startCash: 150, shifts: [{ kind: 'slow', pct: 50 }] });
  const r = stressTest(menu, shift, (p) => (p < 100 ? 80 : 0));
  assert.equal(r.shifts[0].low, 150 - 100 - 80);
  assert.equal(r.firstShortfall, 0);
});

test('stress test with a negative contribution reports its close as the low point', () => {
  const menu = menuOf([item(1, 0, 100, [ing(2, 1)])]); // CM -1 per order
  const r = stressTest(menu, shiftOf({ other: 0, startCash: 50, shifts: [{ kind: 'normal', pct: 100 }] }));
  assert.equal(r.shifts[0].low, -50);
  assert.equal(r.firstShortfall, 0);
});

test('stress test is infeasible (all null) when contribution cannot be computed', () => {
  const r = stressTest(menuOf([item(5, 0, 0, [ing(1, 1)])]), shiftOf({ shifts: [{ kind: 'normal', pct: 100 }] }));
  assert.equal(r.feasible, false);
  assert.equal(r.minCash, null);
});

test('every preset classifies every item and has a finite break-even', () => {
  for (const id of PRESET_IDS) {
    const b = presetBody(id);
    const s = analyzeShift(b.menu, b.shift);
    assert.ok(s.menu.rows.every((r) => ['star', 'plowhorse', 'puzzle', 'dog'].includes(r.cls)), id);
    assert.ok(Number.isInteger(s.breakEven) && s.breakEven > 0, id);
    assert.ok(new Set(s.menu.rows.map((r) => r.cls)).size >= 3, `${id} shows at least three classes`);
  }
});

test('the taco preset demonstrates the shift-1 shortfall and the others do not', () => {
  const short = PRESET_IDS.map((id) => { const b = presetBody(id); return stressTest(b.menu, b.shift).firstShortfall; });
  assert.equal(short[0], 0);
  assert.deepEqual(short.slice(1), [null, null, null]);
});

test('the max-range case stays exact to the cent: every ledger value is a safe integer of cents', async () => {
  const { maxRangeBody } = await import('../js/presets.mjs');
  const b = maxRangeBody();
  const r = stressTest(b.menu, b.shift, () => 0);
  assert.equal(r.feasible, true);
  assert.equal(r.shifts.length, 10);
  for (const s of r.shifts) for (const v of [s.low, s.close, s.net]) assert.ok(Number.isSafeInteger(Math.round(v * 100)));
  assert.equal(r.firstShortfall, 0);
});

test('a ledger that would pass 2^53 cents is reported infeasible, never rounded', () => {
  const huge = menuOf([item(1, 0, 10000, [ing(1e9, 1000)])], { itemsPerOrder: 1 });
  const r = stressTest(huge, shiftOf({ shifts: Array(10).fill({ kind: 'busy', pct: 500 }) }));
  assert.equal(r.feasible, false);
  assert.equal(r.overflow, true);
  assert.equal(r.minCash, null);
});

test('hostile menu numbers fail closed instead of throwing or inventing totals', () => {
  const nanPrice = analyzeMenu(menuOf([item(NaN, 0, 5, [ing(1, 1)])]));
  assert.equal(nanPrice.rows[0].cm, null);
  assert.equal(nanPrice.rows[0].mixPct, 100);
  assert.equal(nanPrice.revenue, null);
  assert.equal(nanPrice.orderCM, null);
  assert.equal(nanPrice.contribution, null);

  for (const badUnits of [NaN, -1, 1.5, Infinity]) {
    const m = analyzeMenu(menuOf([item(5, 0, badUnits, [ing(1, 1)])]));
    assert.equal(m.rows[0].cm, 4);
    assert.equal(m.rows[0].mixPct, null);
    assert.equal(m.rows[0].cls, null);
    assert.equal(m.totalUnits, null);
    assert.equal(m.avgCM, null);
    assert.equal(m.orderCM, null);
    assert.equal(m.revenue, null);
  }

  const badIngredient = analyzeMenu(menuOf([item(5, 0, 5, [ing(1, NaN)])]));
  assert.equal(badIngredient.rows[0].recipe, null);
  assert.equal(badIngredient.rows[0].cm, null);
  assert.equal(badIngredient.contribution, null);
});

test('daily overhead refuses non-finite or impossible inputs without throwing', () => {
  const good = { commissary: 900, days: 22, propane: 18, generator: 14, permit: 5, crewHours: 12, wage: 15, other: 25 };
  for (const [key, value] of [['days', 0], ['days', 1.5], ['wage', NaN], ['propane', -1], ['crewHours', Infinity]]) {
    const oh = dailyOverhead(shiftOf({ ...good, [key]: value }));
    assert.equal(oh.total, null, `${key}=${value}`);
  }
  const partial = dailyOverhead(shiftOf({ ...good, wage: NaN }));
  near(partial.commissaryDaily, 900 / 22);
  assert.equal(partial.labor, null);
  const s = analyzeShift(menuOf([item(10, 0, 10, [ing(2, 1)])]), shiftOf({ ...good, wage: NaN }));
  assert.equal(s.breakEven, null);
});

test('stress test refuses non-finite or negative inputs instead of coercing them to zero', () => {
  const menu = menuOf([item(10, 0, 100, [ing(2, 1)])]);
  for (const [name, mutate] of [
    ['start cash', (s) => { s.startCash = NaN; }],
    ['traffic', (s) => { s.shifts[0].pct = NaN; }],
    ['negative traffic', (s) => { s.shifts[0].pct = -1; }],
    ['overhead', (s) => { s.other = NaN; }]
  ]) {
    const shift = shiftOf({ startCash: 100, shifts: [{ kind: 'normal', pct: 100 }] });
    mutate(shift);
    const r = stressTest(menu, shift);
    assert.equal(r.feasible, false, name);
    assert.equal(r.invalid, true, name);
    assert.equal(r.minCash, null, name);
    assert.equal(r.endCash, null, name);
  }
  const spoil = stressTest(menu, shiftOf({ shifts: [{ kind: 'normal', pct: 100 }] }), () => NaN);
  assert.equal(spoil.feasible, false);
  assert.equal(spoil.invalid, true);
});
