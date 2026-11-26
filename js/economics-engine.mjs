// Menu unit economics, Kasavana-Smith menu engineering, shift break-even and the shift-by-shift
// cash-flow stress test. Pure functions: plain numbers in, plain numbers (or null) out.
//
// Conventions
// - Money is in US dollars. Anything that cannot be computed honestly (a zero price, a zero or
//   negative contribution, an empty menu) is null, never Infinity, NaN or a fake $0.00.
// - The card fee is charged per order: cardShare% of orders are paid by card and each card order
//   pays cardPct% of its value plus cardFixed. Per item that is
//   cardShare * (price * cardPct + cardFixed / itemsPerOrder), so per-item contribution times
//   units always equals contribution per order times orders.
// - Contribution margin (CM) = price - recipe cost - packaging - card fee. Classic Kasavana-Smith
//   uses price minus food cost; a food truck pays packaging and card fees on every sale, so this
//   engine classifies on the fuller CM and says so in the UI.
// - Comparisons and break-even division use exact rational arithmetic built from the plain decimal
//   inputs. Number outputs are for display; the exact value is never pre-rounded to cents.
import { toCents } from './numbers.mjs';
import { decimalRational, rational, rAdd, rSub, rMul, rDiv, rCmp, rNumber, rCeilUnits } from './rational.mjs';

export const KS_POPULARITY_FACTOR = 0.7; // Kasavana and Smith (1982): 70% of an equal share

export const CLASSES = Object.freeze(['star', 'plowhorse', 'puzzle', 'dog']);

const hidden = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: false });
const exact = (x) => decimalRational(x);
const exactDiv = (a, b) => (a === null || b === null || b.n === 0n ? null : rDiv(a, b));
const exactSum = (values) => values.reduce((s, v) => rAdd(s, v), rational(0n));

function ingredientCostExact(ing) {
  const qty = exact(ing.qty);
  const cost = exact(ing.cost);
  const y = exact(ing.yieldPct);
  if (!qty || !cost || !y || y.n <= 0n) return null;
  return exactDiv(rMul(qty, cost), exactDiv(y, rational(100n)));
}

export function ingredientCost(ing) {
  const r = ingredientCostExact(ing);
  return r === null ? null : rNumber(r);
}

function recipeCostExact(item) {
  const parts = [];
  for (const ing of item.ingredients) {
    const c = ingredientCostExact(ing);
    if (c === null) return null;
    parts.push(c);
  }
  return exactSum(parts);
}

export function recipeCost(item) {
  const r = recipeCostExact(item);
  return r === null ? null : rNumber(r);
}

function cardFeePerItemExact(price, menu) {
  const p = exact(price);
  const sharePct = exact(menu.cardShare);
  const cardPct = exact(menu.cardPct);
  const fixed = exact(menu.cardFixed);
  const perOrder = exact(menu.itemsPerOrder);
  if (!p || !sharePct || !cardPct || !fixed || !perOrder || perOrder.n <= 0n) return null;
  const share = exactDiv(sharePct, rational(100n));
  const pctPart = rMul(p, exactDiv(cardPct, rational(100n)));
  const fixedPart = exactDiv(fixed, perOrder);
  return rMul(share, rAdd(pctPart, fixedPart));
}

export function cardFeePerItem(price, menu) {
  const r = cardFeePerItemExact(price, menu);
  return r === null ? null : rNumber(r);
}

export function analyzeMenu(menu) {
  const n = menu.items.length;
  const totalUnits = menu.items.reduce((s, it) => s + it.units, 0);
  const rows = menu.items.map((it) => {
    const recipeR = recipeCostExact(it);
    const feeR = cardFeePerItemExact(it.price, menu);
    const priceR = exact(it.price);
    const packR = exact(it.pack);
    const cmR = recipeR === null || feeR === null || !priceR || !packR ? null : rSub(rSub(rSub(priceR, recipeR), packR), feeR);
    const recipe = recipeR === null ? null : rNumber(recipeR);
    const fee = feeR === null ? null : rNumber(feeR);
    const cm = cmR === null ? null : rNumber(cmR);
    return {
      key: it.key,
      price: it.price,
      units: it.units,
      recipe,
      pack: it.pack,
      fee,
      cm,
      foodCostPct: recipe !== null && it.price > 0 ? (recipe / it.price) * 100 : null,
      cmPct: cm !== null && it.price > 0 ? (cm / it.price) * 100 : null,
      overTarget: recipeR !== null && priceR !== null && priceR.n > 0n && exact(menu.target) ? rCmp(rMul(recipeR, rational(100n)), rMul(exact(menu.target), priceR)) > 0 : null,
      mixPct: totalUnits > 0 ? (it.units / totalUnits) * 100 : null,
      cls: null,
      highPop: null,
      highMargin: null,
      exact: { cm: cmR, price: priceR }
    };
  });
  const allCosted = rows.every((r) => r.exact.cm !== null);
  let avgCMR = null;
  let avgPriceR = null;
  if (totalUnits > 0 && allCosted) {
    const unitsR = rational(BigInt(totalUnits));
    avgCMR = exactDiv(exactSum(rows.map((r) => rMul(r.exact.cm, rational(BigInt(r.units))))), unitsR);
    avgPriceR = exactDiv(exactSum(rows.map((r) => rMul(r.exact.price, rational(BigInt(r.units))))), unitsR);
  }
  // Popularity threshold as a share of units: (1 / n) * 70%.
  const popThresholdPct = n > 0 ? (100 / n) * KS_POPULARITY_FACTOR : null;
  // The four quadrants only mean something when the menu earns a positive average contribution.
  // With a zero or negative average every item is "at or above average", which would label a
  // losing item a Star, so the classes are withheld and the page says why.
  const matrixWithheld = avgCMR !== null && avgCMR.n <= 0n;
  if (avgCMR !== null && !matrixWithheld) {
    for (const r of rows) {
      // units / total >= 0.7 / n  <=>  units * n * 10 >= 7 * total (exact for whole units)
      r.highPop = r.units * n * 10 >= 7 * totalUnits;
      r.highMargin = rCmp(r.exact.cm, avgCMR) >= 0;
      r.cls = r.highMargin ? (r.highPop ? 'star' : 'puzzle') : (r.highPop ? 'plowhorse' : 'dog');
    }
  }
  const itemsPerOrderR = exact(menu.itemsPerOrder);
  const itemsPerOrder = menu.itemsPerOrder;
  const ordersPerShift = totalUnits / itemsPerOrder;
  const orderCMR = avgCMR === null || !itemsPerOrderR ? null : rMul(avgCMR, itemsPerOrderR);
  const revenuePerOrderR = avgPriceR === null || !itemsPerOrderR ? null : rMul(avgPriceR, itemsPerOrderR);
  const revenueR = exactSum(rows.map((r) => rMul(r.exact.price, rational(BigInt(r.units)))));
  const recipeTotalR = allCosted ? exactSum(rows.map((r) => rMul(decimalRational(r.recipe), rational(BigInt(r.units))))) : null;
  const contributionR = allCosted ? exactSum(rows.map((r) => rMul(r.exact.cm, rational(BigInt(r.units))))) : null;
  const avgCM = avgCMR === null ? null : rNumber(avgCMR);
  const avgPrice = avgPriceR === null ? null : rNumber(avgPriceR);
  const revenue = rNumber(revenueR);
  const recipeTotal = recipeTotalR === null ? null : rNumber(recipeTotalR);
  const out = {
    rows: rows.map(({ exact: _exact, ...r }) => r),
    n,
    totalUnits,
    avgCM,
    avgPrice,
    popThresholdPct,
    ordersPerShift,
    orderCM: orderCMR === null ? null : rNumber(orderCMR),
    revenuePerOrder: revenuePerOrderR === null ? null : rNumber(revenuePerOrderR),
    revenue,
    contribution: contributionR === null ? null : rNumber(contributionR),
    foodCostPct: recipeTotal !== null && revenue > 0 ? (recipeTotal / revenue) * 100 : null,
    matrixWithheld
  };
  hidden(out, 'orderCMExact', orderCMR);
  return out;
}

export function dailyOverhead(shift) {
  const commissary = exact(shift.commissary);
  const days = exact(shift.days);
  const commissaryDailyR = exactDiv(commissary, days);
  const laborR = rMul(exact(shift.crewHours), exact(shift.wage));
  const parts = [commissaryDailyR, exact(shift.propane), exact(shift.generator), exact(shift.permit), laborR, exact(shift.other)];
  const totalR = exactSum(parts);
  const out = {
    commissaryDaily: rNumber(commissaryDailyR),
    labor: rNumber(laborR),
    total: rNumber(totalR)
  };
  hidden(out, 'totalExact', totalR);
  return out;
}

// Smallest whole number of orders whose exact unrounded contribution covers the overhead. The
// contribution is never pre-rounded to cents: a positive $0.000451 per order is still positive.
export function breakEvenOrders(overhead, orderCM, overheadExact = null, orderCMExact = null) {
  if (orderCM === null || !Number.isFinite(orderCM) || !Number.isFinite(overhead)) return null;
  const cm = orderCMExact || exact(orderCM);
  const oh = overheadExact || exact(overhead);
  if (!cm || !oh || cm.n <= 0n) return null;
  if (oh.n <= 0n) return 0;
  return rCeilUnits(oh, cm);
}

export function analyzeShift(menu, shift) {
  const m = analyzeMenu(menu);
  const oh = dailyOverhead(shift);
  const be = breakEvenOrders(oh.total, m.orderCM, oh.totalExact, m.orderCMExact);
  const forecast = m.ordersPerShift;
  return {
    menu: m,
    overhead: oh,
    breakEven: be,
    breakEvenRevenue: be === null || m.revenuePerOrder === null ? null : be * m.revenuePerOrder,
    forecastOrders: forecast,
    forecastProfit: m.contribution === null ? null : m.contribution - oh.total,
    marginOfSafetyPct: be === null || !(forecast > 0) ? null : ((forecast - be) / forecast) * 100
  };
}

// Shift-by-shift cash ledger, all in whole cents. Costs for a shift (its overhead and any prep that
// spoils) are paid before that shift's sales come in, so the low point of each shift is
// opening - overhead - spoilage and the close adds the contribution of the orders sold. The lowest
// point over every shift is reported: a shortfall in shift 1 is never hidden by a busy later shift,
// because each shift is checked on its own running balance, not on the period total.
// spoilageFor(pct) returns the dollar cost of prep thrown away at that traffic level (or 0).
export function stressTest(menu, shift, spoilageFor = () => 0) {
  const base = analyzeShift(menu, shift);
  const orderCM = base.menu.orderCM;
  const ohCents = toCents(base.overhead.total);
  if (orderCM === null) {
    return { feasible: false, base, shifts: [], minCash: null, minShift: null, firstShortfall: null, endCash: null, totalNet: null };
  }
  let bal = toCents(shift.startCash);
  let minCash = bal;
  let minShift = null;
  let firstShortfall = null;
  let totalNet = 0;
  const shifts = shift.shifts.map((s, i) => {
    const orders = Math.round((base.forecastOrders * s.pct) / 100);
    const contribution = toCents(orders * orderCM);
    const spoil = toCents(spoilageFor(s.pct) || 0);
    const open = bal;
    const low = open - ohCents - spoil;
    const close = low + contribution;
    const lowest = Math.min(low, close);
    if (lowest < minCash) { minCash = lowest; minShift = i; }
    if (firstShortfall === null && lowest < 0) firstShortfall = i;
    bal = close;
    const net = contribution - ohCents - spoil;
    totalNet += net;
    return {
      kind: s.kind,
      pct: s.pct,
      orders,
      contribution: contribution / 100,
      overhead: ohCents / 100,
      spoilage: spoil / 100,
      net: net / 100,
      open: open / 100,
      low: lowest / 100,
      close: close / 100,
      belowBreakEven: base.breakEven === null ? true : orders < base.breakEven
    };
  });
  // Every cent figure must be an exact integer. Inputs at their extremes can multiply past 2^53
  // cents; then the ledger is reported as infeasible instead of showing rounded garbage.
  const exactEnough = [minCash, bal, totalNet, ...shifts.flatMap((s) => [s.contribution * 100, s.low * 100, s.close * 100])].every((c) => Number.isSafeInteger(Math.round(c)) && Math.abs(c) < Number.MAX_SAFE_INTEGER);
  if (!exactEnough) {
    return { feasible: false, overflow: true, base, shifts: [], minCash: null, minShift: null, firstShortfall: null, endCash: null, totalNet: null };
  }
  return {
    feasible: true,
    base,
    shifts,
    minCash: minCash / 100,
    minShift,
    firstShortfall,
    endCash: bal / 100,
    totalNet: totalNet / 100
  };
}
