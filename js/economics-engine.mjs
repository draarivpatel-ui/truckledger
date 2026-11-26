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
import { toCents } from './numbers.mjs';

export const KS_POPULARITY_FACTOR = 0.7; // Kasavana and Smith (1982): 70% of an equal share

export const CLASSES = Object.freeze(['star', 'plowhorse', 'puzzle', 'dog']);

export function ingredientCost(ing) {
  const y = ing.yieldPct / 100;
  if (!(y > 0)) return null;
  return (ing.qty * ing.cost) / y;
}

export function recipeCost(item) {
  let sum = 0;
  for (const ing of item.ingredients) {
    const c = ingredientCost(ing);
    if (c === null) return null;
    sum += c;
  }
  return sum;
}

export function cardFeePerItem(price, menu) {
  const share = menu.cardShare / 100;
  return share * (price * (menu.cardPct / 100) + menu.cardFixed / menu.itemsPerOrder);
}

// Compare two dollar values at a hundredth of a cent so float noise never flips a class.
const ticks = (x) => Math.round(x * 10000);

export function analyzeMenu(menu) {
  const n = menu.items.length;
  const totalUnits = menu.items.reduce((s, it) => s + it.units, 0);
  const rows = menu.items.map((it) => {
    const recipe = recipeCost(it);
    const fee = cardFeePerItem(it.price, menu);
    const cm = recipe === null ? null : it.price - recipe - it.pack - fee;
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
      overTarget: recipe !== null && it.price > 0 ? ticks(recipe * 100) > ticks(menu.target * it.price) : null,
      mixPct: totalUnits > 0 ? (it.units / totalUnits) * 100 : null,
      cls: null,
      highPop: null,
      highMargin: null
    };
  });
  const allCosted = rows.every((r) => r.cm !== null);
  let avgCM = null;
  let avgPrice = null;
  if (totalUnits > 0 && allCosted) {
    avgCM = rows.reduce((s, r) => s + r.cm * r.units, 0) / totalUnits;
    avgPrice = rows.reduce((s, r) => s + r.price * r.units, 0) / totalUnits;
  }
  // Popularity threshold as a share of units: (1 / n) * 70%.
  const popThresholdPct = n > 0 ? (100 / n) * KS_POPULARITY_FACTOR : null;
  if (avgCM !== null) {
    for (const r of rows) {
      // units / total >= 0.7 / n  <=>  units * n * 10 >= 7 * total (exact for whole units)
      r.highPop = r.units * n * 10 >= 7 * totalUnits;
      r.highMargin = ticks(r.cm) >= ticks(avgCM);
      r.cls = r.highMargin ? (r.highPop ? 'star' : 'puzzle') : (r.highPop ? 'plowhorse' : 'dog');
    }
  }
  const itemsPerOrder = menu.itemsPerOrder;
  const ordersPerShift = totalUnits / itemsPerOrder;
  const orderCM = avgCM === null ? null : avgCM * itemsPerOrder;
  const revenuePerOrder = avgPrice === null ? null : avgPrice * itemsPerOrder;
  const revenue = rows.reduce((s, r) => s + r.price * r.units, 0);
  const recipeTotal = allCosted ? rows.reduce((s, r) => s + r.recipe * r.units, 0) : null;
  return {
    rows,
    n,
    totalUnits,
    avgCM,
    avgPrice,
    popThresholdPct,
    ordersPerShift,
    orderCM,
    revenuePerOrder,
    revenue,
    contribution: allCosted ? rows.reduce((s, r) => s + r.cm * r.units, 0) : null,
    foodCostPct: recipeTotal !== null && revenue > 0 ? (recipeTotal / revenue) * 100 : null
  };
}

export function dailyOverhead(shift) {
  const commissaryDaily = shift.commissary / shift.days;
  const labor = shift.crewHours * shift.wage;
  const total = commissaryDaily + shift.propane + shift.generator + shift.permit + labor + shift.other;
  return { commissaryDaily, labor, total };
}

// Smallest whole number of orders whose contribution covers the overhead. Both sides are turned
// into integers (hundredths of a cent) first, so an exact cover is never pushed up by float noise.
export function breakEvenOrders(overhead, orderCM) {
  if (orderCM === null || !Number.isFinite(orderCM) || !Number.isFinite(overhead)) return null;
  const cm = ticks(orderCM);
  if (cm <= 0) return null;
  const oh = ticks(overhead);
  if (oh <= 0) return 0;
  return Math.ceil(oh / cm);
}

export function analyzeShift(menu, shift) {
  const m = analyzeMenu(menu);
  const oh = dailyOverhead(shift);
  const be = breakEvenOrders(oh.total, m.orderCM);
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
  const exact = [minCash, bal, totalNet, ...shifts.flatMap((s) => [s.contribution * 100, s.low * 100, s.close * 100])].every((c) => Number.isSafeInteger(Math.round(c)) && Math.abs(c) < Number.MAX_SAFE_INTEGER);
  if (!exact) {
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
