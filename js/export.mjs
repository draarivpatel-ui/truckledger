// The shift report as one table model, with two renderers: screen text and CSV. The print sheet
// and the screen read the same cells, so the CSV always holds the same rounded numbers the user
// sees, and an infeasible value is the same translated "n/a" label everywhere.
import { fmtMoney, fmtNum, fmtPct, csvNumber } from './numbers.mjs';
import { analyzeAll, rowName } from './model.mjs';
import { COOK_RULES, HANDWASH_RULES, CHECKLIST } from './safety-engine.mjs';
import { exportScenario, cleanText } from './state.mjs';

export { exportScenario };

// A numeric cell: { n, f } with f one of money, pct, int, dec1, dec2, dec3. null n means n/a.
export const money = (n) => ({ n, f: 'money' });
export const pct = (n) => ({ n, f: 'pct' });
export const int = (n) => ({ n, f: 'int' });
export const dec = (n, d = 1) => ({ n, f: `dec${d}` });

const DIGITS = { money: 2, pct: 1, int: 0, dec1: 1, dec2: 2, dec3: 3 };

export function cellScreen(cell, t) {
  if (typeof cell === 'string') return cell;
  if (cell.n === null || cell.n === undefined || !Number.isFinite(cell.n)) return t('na');
  if (cell.f === 'money') return fmtMoney(cell.n);
  if (cell.f === 'pct') return fmtPct(cell.n, 1);
  return fmtNum(cell.n, DIGITS[cell.f]);
}

export function cellCsv(cell, t) {
  if (typeof cell === 'string') return { text: cell };
  if (cell.n === null || cell.n === undefined || !Number.isFinite(cell.n)) return { text: t('na') };
  return { number: csvNumber(cell.n, DIGITS[cell.f]) };
}

// ---------- spreadsheet formula-injection neutralizer ----------
// A text cell is neutralized with a leading apostrophe when its NFKC form starts with = + - @,
// a tab or a line break, including when that character hides behind leading spaces, no-break
// spaces, zero-width characters, the BOM or any other format (Cf) character. A plain decimal
// negative such as -12.50 is a number, not a formula, and stays unchanged. Only strictly numeric
// cells that this app produced are written bare.
const LEADING_INVISIBLE = /^[\s\p{Zs}\p{Cf}]*/u;
const RISKY_START = /^[=+\-@\t\r\n]/u;
export const STRICT_NUMBER = /^-?\d+(\.\d+)?$/;

export function neutralizeText(s) {
  const str = String(s);
  const normalized = str.normalize('NFKC');
  if (STRICT_NUMBER.test(normalized)) return str;
  const rest = normalized.replace(LEADING_INVISIBLE, '');
  if (RISKY_START.test(rest)) return `'${str}`;
  return str;
}

export function csvField(c) {
  if (c.number !== undefined) {
    if (!STRICT_NUMBER.test(c.number)) throw new Error('csv number is not a plain decimal');
    return c.number;
  }
  return `"${neutralizeText(c.text).replace(/"/g, '""')}"`;
}

// ---------- report model ----------
export function buildReport(state, t, a = analyzeAll(state)) {
  const truck = state.name || t(`preset.${state.preset}`);
  const sections = [];
  const m = a.menu;
  sections.push({
    id: 'summary',
    title: t('csv.summary'),
    head: [t('csv.field'), t('csv.value')],
    rows: [
      [t('csv.truck'), truck],
      [t('csv.preset'), t(`preset.${state.preset}`)],
      [t('csv.source'), a.synthetic ? t('foot.synthetic') : t('foot.user')],
      [t('kpi.overhead'), money(a.shift.overhead.total)],
      [t('kpi.orderCM'), money(m.orderCM)],
      [t('kpi.forecastOrders'), dec(m.ordersPerShift, 1)],
      [t('kpi.breakEven'), int(a.shift.breakEven)],
      [t('kpi.breakEvenRevenue'), money(a.shift.breakEvenRevenue)],
      [t('kpi.safety'), pct(a.shift.marginOfSafetyPct)],
      [t('kpi.foodCost'), pct(m.foodCostPct)],
      [t('kpi.minCash'), money(a.stress.minCash)],
      [t('kpi.firstShortfall'), a.stress.firstShortfall === null ? t('none') : t('shift.n', { n: a.stress.firstShortfall + 1 })],
      [t('kpi.wasteSaved'), money(a.waste.savedCost)],
      [t('kpi.co2'), dec(a.waste.co2eKg, 1)],
      [t('kpi.safetyFails'), int(a.safety.fails)]
    ]
  });
  sections.push({
    id: 'menu',
    title: t('csv.menu'),
    head: [t('col.item'), t('col.price'), t('col.recipe'), t('col.pack'), t('col.fee'), t('col.cm'), t('col.foodCost'), t('col.units'), t('col.mix'), t('col.class')],
    rows: m.rows.map((r, i) => [
      rowName(state.menu.items[i], t, 'row.item', i), money(r.price), money(r.recipe), money(r.pack), money(r.fee), money(r.cm), pct(r.foodCostPct), int(r.units), pct(r.mixPct), r.cls ? t(`class.${r.cls}`) : t('na')
    ])
  });
  const oh = a.shift.overhead;
  sections.push({
    id: 'overhead',
    title: t('csv.overhead'),
    head: [t('csv.field'), t('csv.value')],
    rows: [
      [t('f.commissaryDaily'), money(oh.commissaryDaily)],
      [t('f.propane'), money(state.shift.propane)],
      [t('f.generator'), money(state.shift.generator)],
      [t('f.permit'), money(state.shift.permit)],
      [t('f.labor'), money(oh.labor)],
      [t('f.other'), money(state.shift.other)],
      [t('kpi.overhead'), money(oh.total)]
    ]
  });
  sections.push({
    id: 'stress',
    title: t('csv.stress'),
    head: [t('col.shift'), t('col.kind'), t('col.traffic'), t('col.orders'), t('col.contribution'), t('col.overhead'), t('col.spoilage'), t('col.net'), t('col.low'), t('col.close')],
    rows: a.stress.shifts.map((s, i) => [t('shift.n', { n: i + 1 }), t(`kind.${s.kind}`), pct(s.pct), int(s.orders), money(s.contribution), money(s.overhead), money(s.spoilage), money(s.net), money(s.low), money(s.close)])
  });
  sections.push({
    id: 'waste',
    title: t('csv.waste'),
    head: [t('col.perishable'), t('col.singleLeft'), t('col.twoLeft'), t('col.singleSpoil'), t('col.twoSpoil'), t('col.singleLost'), t('col.twoLost')],
    rows: a.waste.lines.map((l, i) => [rowName(state.waste.lines[i], t, 'row.line', i), dec(l.single.leftoverLb, 2), dec(l.two.leftoverLb, 2), money(l.single.spoilage), money(l.two.spoilage), dec(l.single.lost, 1), dec(l.two.lost, 1)])
  });
  const sf = a.safety;
  const status = (ok) => (ok ? t('st.pass') : t('st.fail'));
  const safetyRows = [];
  const numText = (v, d = 1) => v === null || v === undefined ? t('st.unmeasured') : fmtNum(v, d);
  const statusOf = (r) => r.status === 'pass' ? t('st.pass') : r.status === 'pending' ? t('st.pending') : t('st.fail');
  state.safety.holding.forEach((h, i) => safetyRows.push([rowName(h, t, 'row.hold', i), `${t(`mode.${h.mode}`)} ${numText(h.temp, 1)}${h.temp === null ? '' : ' °F'}`, `${sf.holding[i].limit} °F`, '3-501.16', statusOf(sf.holding[i])]));
  state.safety.cooling.forEach((c, i) => {
    const r = sf.cooling[i];
    const reading = r.status === 'pending' ? t('st.unmeasured') : t('cool.reading', { a: c.m70, b: c.m41 });
    safetyRows.push([rowName(c, t, 'row.cool', i), reading, t('cool.limit'), '3-501.14', r.status === 'pending' ? t('st.pending') : r.valid ? (r.violation ? t(`cool.v.${r.violation}`) : t('st.pass')) : t('cool.v.invalid')]);
  });
  state.safety.cook.forEach((c, i) => {
    const readingBits = [`${t(`cook.${c.cat}`)} ${numText(c.temp, 1)}${c.temp === null ? '' : ' °F'}`, `${numText(c.holdSec, 0)} s`];
    if (c.cat === 'reheat') readingBits.push(`${numText(c.reheatMin, 0)} min`);
    const limit = c.cat === 'reheat' ? `${COOK_RULES[c.cat].minF} °F, ${COOK_RULES[c.cat].hold}, <= 120 min` : `${COOK_RULES[c.cat].minF} °F, ${COOK_RULES[c.cat].hold}`;
    safetyRows.push([rowName(c, t, 'row.cook', i), readingBits.join(', '), limit, COOK_RULES[c.cat].section, statusOf(sf.cook[i])]);
  });
  safetyRows.push([t('tank.title'), t('tank.reading', { f: numText(state.safety.fresh, 2), g: numText(state.safety.grey, 2) }), sf.tanks.required === null ? t('na') : t('tank.need', { g: fmtNum(sf.tanks.required, 2) }), '5-401.11(A)', sf.tanks.valid ? statusOf(sf.tanks) : sf.tanks.status === 'pending' ? t('st.pending') : t('na')]);
  safetyRows.push([t('hw.title'), `${numText(state.safety.handwash, 1)}${state.safety.handwash === null ? '' : ' °F'}`, `${HANDWASH_RULES[state.safety.handwashRule]} °F`, '5-202.12(A)', statusOf(sf.handwash)]);
  for (const c of CHECKLIST) safetyRows.push([t(`chk.${c.id}`), state.safety.checks[c.id] ? t('chk.done') : t('chk.missing'), '', t(`basis.${c.id}`), status(state.safety.checks[c.id])]);
  sections.push({ id: 'safety', title: t('csv.safety'), head: [t('col.check'), t('col.reading'), t('col.limit'), t('col.section'), t('col.status')], rows: safetyRows });
  sections.push({ id: 'notes', title: t('csv.notes'), head: [t('csv.field'), t('csv.value')], rows: [[t('csv.disclaimer'), t('disclaimer')], [t('csv.co2basis'), t('waste.basis')]] });
  return { truck, sections, analysis: a };
}

export function toCSV(state, t) {
  const report = buildReport(state, t);
  const lines = [];
  const row = (cells) => lines.push(cells.map(csvField).join(','));
  row([{ text: t('app.title') }, { text: cleanText(report.truck) }]);
  for (const s of report.sections) {
    lines.push('');
    row([{ text: s.title }]);
    row(s.head.map((h) => ({ text: h })));
    for (const r of s.rows) row(r.map((c) => cellCsv(c, t)));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

// Minimal CSV reader for tests and the self-test: handles quoted fields and doubled quotes.
export function parseCSV(text) {
  const src = text.replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') { quoted = true; wasQuoted = true; } else if (ch === ',') { row.push({ v: cell, q: wasQuoted }); cell = ''; wasQuoted = false; } else if (ch === '\r' && src[i + 1] === '\n') {
      row.push({ v: cell, q: wasQuoted }); rows.push(row); row = []; cell = ''; wasQuoted = false; i += 1;
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push({ v: cell, q: wasQuoted }); rows.push(row); }
  return rows;
}
