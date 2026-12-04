// Judge demo: a fixed six-step script that edits a copy of the live scenario and reports what the
// real engines computed just before and just after each edit. It has no DOM, so Node can replay a
// run and get the same sentences the browser shows. Step 6 carries no edit: the page puts the
// original scenario back when it runs.
import { analyzeAll, rowName } from './model.mjs';
import { fmtMoney, fmtNum, roundTo } from './numbers.mjs';

export const DEMO_STEP_MS = 5000;
export const DEMO_STEPS = 6;

// Each step: apply(state, ctx) mutates the draft and returns the field paths it changed;
// proof(state, before, after, t, ctx) returns the sentences as [{ key, vars }].
const lowest = (rows, field) => rows.reduce((best, r, i) => (r[field] !== null && (best < 0 || r[field] < rows[best][field]) ? i : best), -1);

const STEPS = [
  {
    id: 'stars',
    tab: 'menu',
    apply: () => [],
    proof: (s, b, a, t) => {
      const rows = a.menu.rows;
      if (!rows.length) return [{ key: 'demo.stars.empty' }];
      const top = rows.reduce((best, r, i) => (r.cm !== null && (best < 0 || r.cm > rows[best].cm) ? i : best), -1);
      const money = (x) => fmtMoney(x) ?? t('na');
      if (top < 0) return [{ key: 'demo.stars.empty' }];
      const name = rowName(s.menu.items[top], t, 'row.item', top);
      if (a.menu.matrixWithheld) return [{ key: 'demo.stars.withheld', vars: { avg: money(a.menu.avgCM), name, cm: money(rows[top].cm) } }];
      return [{ key: 'demo.stars.fact', vars: { stars: rows.filter((r) => r.cls === 'star').length, dogs: rows.filter((r) => r.cls === 'dog').length, n: rows.length, name, cm: money(rows[top].cm) } }];
    }
  },
  {
    id: 'price',
    tab: 'menu',
    apply: (s, ctx) => {
      const k = lowest(analyzeAll(s).menu.rows, 'cm');
      if (k < 0) return [];
      const p = s.menu.items[k].price;
      ctx.price = { k, from: p, up: p + 0.5 <= 1000 };
      s.menu.items[k].price = roundTo(ctx.price.up ? p + 0.5 : p - 0.5, 2);
      return [`menu.items.${k}.price`];
    },
    proof: (s, b, a, t, ctx) => {
      if (!ctx.price) return [{ key: 'demo.price.empty' }];
      const { k, from, up } = ctx.price;
      const money = (x) => fmtMoney(x) ?? t('na');
      const orders = (x) => fmtNum(x, 0) ?? t('na');
      return [{
        key: up ? 'demo.price.raise' : 'demo.price.lower',
        vars: { name: rowName(s.menu.items[k], t, 'row.item', k), p0: money(from), p1: money(s.menu.items[k].price), cm0: money(b.menu.rows[k].cm), cm1: money(a.menu.rows[k].cm), b0: orders(b.shift.breakEven), b1: orders(a.shift.breakEven) }
      }];
    }
  },
  {
    id: 'cash',
    tab: 'shift',
    apply: (s, ctx) => {
      const st = analyzeAll(s).stress;
      ctx.cash = { from: s.shift.startCash };
      if (!st.feasible || st.firstShortfall === null) return [];
      // The lowest point moves one for one with starting cash, so this is the exact cover,
      // rounded up to the next ten dollars for a little headroom.
      const target = Math.ceil((s.shift.startCash - st.minCash) / 10) * 10;
      s.shift.startCash = Math.max(-100000, Math.min(1000000, target));
      return ['shift.startCash'];
    },
    proof: (s, b, a, t, ctx) => {
      const money = (x) => fmtMoney(x) ?? t('na');
      if (!a.stress.feasible) return [{ key: b.stress.overflow ? 'stress.overflow' : 'stress.infeasible' }];
      if (b.stress.firstShortfall === null) return [{ key: 'demo.cash.holds', vars: { k: s.shift.shifts.length, v: money(a.stress.minCash), be: fmtNum(b.shift.breakEven, 0) ?? t('na'), f: fmtNum(b.menu.ordersPerShift, 1) ?? t('na') } }];
      return [{ key: 'demo.cash.fix', vars: { n: b.stress.firstShortfall + 1, v: money(b.stress.minCash), s0: money(ctx.cash.from), s1: money(s.shift.startCash), v1: money(a.stress.minCash) } }];
    }
  },
  {
    id: 'waste',
    tab: 'waste',
    apply: () => [],
    proof: (s, b, a, t) => {
      const w = a.waste;
      if (!s.waste.lines.length) return [{ key: 'demo.waste.none' }];
      const money = (x) => fmtMoney(x) ?? t('na');
      let head;
      if (w.noSavings) head = { key: 'waste.noSavings' };
      else if (w.savedLb !== null && w.savedCost !== null) head = { key: 'demo.waste.fact', vars: { lb: fmtNum(w.savedLb, 1), kg: fmtNum(w.savedKg, 1), usd: money(w.savedCost) } };
      else if (w.savedCost !== null) head = { key: 'demo.waste.costOnly', vars: { usd: money(w.savedCost) } };
      else if (w.savedLb !== null) head = { key: 'demo.waste.lbOnly', vars: { lb: fmtNum(w.savedLb, 1), kg: fmtNum(w.savedKg, 1) } };
      else head = { key: 'waste.noSavings' };
      const tail = w.co2eKg === null ? { key: 'waste.co2none' } : { key: 'waste.co2', vars: { co2: fmtNum(w.co2eKg, 1) } };
      return [head, tail];
    }
  },
  {
    id: 'safety',
    tab: 'safety',
    apply: (s, ctx) => {
      const sf = analyzeAll(s).safety;
      const measuredFail = (list, rows) => list.findIndex((r, i) => r.status === 'fail' && r.limit !== null && rows[i].temp !== null);
      const h = measuredFail(sf.holding, s.safety.holding);
      const c = h < 0 ? measuredFail(sf.cook, s.safety.cook) : -1;
      if (h < 0 && c < 0) return [];
      const list = h >= 0 ? 'holding' : 'cook';
      const i = h >= 0 ? h : c;
      ctx.fix = { list, i, from: s.safety[list][i].temp, to: (h >= 0 ? sf.holding : sf.cook)[i].limit };
      s.safety[list][i].temp = ctx.fix.to;
      return [`safety.${list}.${i}.temp`];
    },
    proof: (s, b, a, t, ctx) => {
      if (!ctx.fix) return a.safety.ready ? [{ key: 'sf.ready' }] : [{ key: 'demo.safety.none', vars: { f1: a.safety.fails } }];
      const { list, i, from, to } = ctx.fix;
      const vars = { name: rowName(s.safety[list][i], t, list === 'holding' ? 'row.hold' : 'row.cook', i), t1: fmtNum(to, 1), f1: a.safety.fails };
      if (a.safety.fails >= b.safety.fails) return [{ key: 'demo.safety.reading', vars }];
      return [{ key: 'demo.safety.fix', vars: { ...vars, t0: fmtNum(from, 1), limit: fmtNum(to, 1), f0: b.safety.fails } }];
    }
  },
  {
    id: 'restore',
    restore: true,
    tab: null,
    apply: () => [],
    proof: () => [{ key: 'demo.restore.text' }]
  }
];

export function createDemo(start) {
  const draft = structuredClone(start);
  const ctx = {};
  let i = 0;
  return {
    get state() { return draft; },
    get done() { return i >= STEPS.length; },
    step(t) {
      const def = STEPS[i];
      i += 1;
      const before = analyzeAll(draft);
      const changed = def.apply(draft, ctx);
      const after = analyzeAll(draft);
      return { n: i, id: def.id, tab: def.tab, restore: Boolean(def.restore), changed, name: t(`demo.${def.id}.name`), text: def.proof(draft, before, after, t, ctx) };
    }
  };
}
