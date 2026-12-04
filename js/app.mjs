// TruckLedger UI. Inputs are rendered from state when a panel's structure changes (language,
// preset, add or remove a row); every other edit only re-renders output regions, so focus and
// caret never jump while typing.
import { parseHash, serializeHash, presetState, cleanText, ruleAt, numberRule, importScenario, exportScenario, ImportError, IMPORT_MAX_BYTES } from './state.mjs';
import { parseDecimal, plainDecimal, fmtMoney, fmtNum, fmtPct } from './numbers.mjs';
import { PRESET_IDS, UNITS, SHIFT_KINDS, STRESS_PREP, TABS, LIMITS } from './presets.mjs';
import { WASTE_CATS } from './waste-engine.mjs';
import { COOK_CATS, COOK_RULES, HANDWASH_IDS, HANDWASH_RULES, HOLD_MODES, CHECKLIST } from './safety-engine.mjs';
import { analyzeAll, rowName } from './model.mjs';
import { toCSV, buildReport, cellScreen, money, pct, int, dec } from './export.mjs';
import { matrixChart, cashChart, wasteChart, esc } from './charts.mjs';
import { makeT } from './i18n.mjs';
import { runSelfTest } from './selftest.mjs';
import { createDemo, DEMO_STEP_MS, DEMO_STEPS } from './demo.mjs';

let state = parseHash(location.hash).state;
let t = makeT(state.lang);
const openIngredients = new Set();
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const getIn = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), state);
function setIn(path, v) {
  const parts = path.split('.');
  const last = parts.pop();
  const parent = parts.reduce((o, k) => o[k], state);
  parent[last] = v;
}
const idFor = (path) => `f-${path.replace(/\./g, '-')}`;

// ---------- hash writes (debounced; WebKit limits replaceState bursts) ----------
let hashTimer = null;
function scheduleHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    hashTimer = null;
    const h = serializeHash(state);
    if (location.hash !== h) history.replaceState(null, '', h);
  }, 250);
}

// ---------- field templates ----------
function inputValue(node, v) {
  if (v === null && node.nullable) return '';
  if (node.t === 'num') return plainDecimal(v, node.d);
  return String(v);
}

function numField(path, labelKey, extra = '') {
  const node = ruleAt(path);
  const id = idFor(path);
  const mode = node.min < 0 ? 'text' : node.t === 'int' ? 'numeric' : 'decimal';
  return `<div class="field ${extra}"><label for="${id}">${esc(t(labelKey))}</label><input id="${id}" type="text" inputmode="${mode}" autocomplete="off" spellcheck="false" data-path="${path}" data-kind="num" value="${esc(inputValue(node, getIn(path)))}" aria-describedby="${id}-err"><p class="err" id="${id}-err" hidden></p></div>`;
}

function labelField(listPath, i, labelKey, fallbackKey) {
  const row = getIn(`${listPath}.${i}`);
  const path = `${listPath}.${i}.label`;
  const id = idFor(path);
  const value = row.label || (row.key ? t(row.key) : '');
  return `<div class="field field-name"><label for="${id}">${esc(t(labelKey))}</label><input id="${id}" type="text" autocomplete="off" spellcheck="false" data-path="${path}" data-kind="label" value="${esc(value)}" placeholder="${esc(t(fallbackKey, { n: i + 1 }))}"></div>`;
}

function selectField(path, labelKey, options) {
  const id = idFor(path);
  const v = getIn(path);
  const opts = options.map(([value, lk]) => `<option value="${esc(value)}"${value === v ? ' selected' : ''}>${esc(t(lk))}</option>`).join('');
  return `<div class="field"><label for="${id}">${esc(t(labelKey))}</label><select id="${id}" data-path="${path}" data-kind="select">${opts}</select></div>`;
}

function rmButton(listPath, i, name) {
  return `<button type="button" class="btn btn-rm" data-action="rm" data-list="${listPath}" data-i="${i}" aria-label="${esc(t('btn.rmName', { name }))}">${esc(t('btn.rm'))}</button>`;
}

function addButton(listPath, labelKey) {
  const full = getIn(listPath).length >= limitFor(listPath);
  return `<button type="button" class="btn btn-add" data-action="add" data-list="${listPath}"${full ? ' disabled' : ''}>${esc(t(labelKey))}</button>`;
}

function limitFor(listPath) {
  if (listPath.endsWith('ingredients')) return LIMITS.ingredients;
  return { 'menu.items': LIMITS.items, 'shift.shifts': LIMITS.shifts, 'waste.lines': LIMITS.lines, 'safety.holding': LIMITS.holding, 'safety.cooling': LIMITS.cooling, 'safety.cook': LIMITS.cook }[listPath];
}

const opts = (values, prefix) => values.map((v) => [v, `${prefix}.${v}`]);

// ---------- panels ----------
function menuPanel() {
  const m = state.menu;
  const items = m.items.map((it, i) => {
    const name = rowName(it, t, 'row.item', i);
    const ings = it.ingredients.map((g, j) => {
      const base = `menu.items.${i}.ingredients`;
      return `<li class="ing">
        ${labelField(base, j, 'f.ingName', 'row.ing')}
        ${numField(`${base}.${j}.cost`, 'f.cost')}
        ${selectField(`${base}.${j}.unit`, 'f.unit', opts(UNITS, 'unit'))}
        ${numField(`${base}.${j}.qty`, 'f.qty')}
        ${numField(`${base}.${j}.yieldPct`, 'f.yieldPct')}
        <p class="calc-line" data-calc="ing-${i}-${j}"></p>
        ${rmButton(base, j, rowName(g, t, 'row.ing', j))}
      </li>`;
    }).join('');
    return `<li class="ticket" data-row="item-${i}">
      <div class="ticket-head"><span class="num" aria-hidden="true">${i + 1}</span>${labelField('menu.items', i, 'f.name', 'row.item')}${rmButton('menu.items', i, name)}</div>
      <div class="grid3">${numField(`menu.items.${i}.price`, 'f.price')}${numField(`menu.items.${i}.pack`, 'f.pack')}${numField(`menu.items.${i}.units`, 'f.units')}</div>
      <div class="calc" data-calc="item-${i}"></div>
      <details class="ings" data-ing="${i}"${openIngredients.has(i) ? ' open' : ''}><summary>${esc(t('h.ingredients', { n: it.ingredients.length }))}</summary>
        <ul class="ing-list">${ings}</ul>
        ${addButton(`menu.items.${i}.ingredients`, 'btn.addIng')}
      </details>
    </li>`;
  }).join('');
  return `<h2 class="sr-only">${esc(t('tab.menu'))}</h2>
    <section class="card"><h3>${esc(t('h.fees'))}</h3><div class="grid5">${numField('menu.cardPct', 'f.cardPct')}${numField('menu.cardFixed', 'f.cardFixed')}${numField('menu.cardShare', 'f.cardShare')}${numField('menu.itemsPerOrder', 'f.itemsPerOrder')}${numField('menu.target', 'f.target')}</div></section>
    <section class="card"><h3>${esc(t('h.items'))}</h3><ol class="tickets">${items}</ol>${addButton('menu.items', 'btn.addItem')}</section>
    <section class="card"><h3>${esc(t('h.matrix'))}</h3><div id="matrix-out"></div><p class="note">${esc(t('matrix.basis'))}</p></section>`;
}

function shiftPanel() {
  const rows = state.shift.shifts.map((s, i) => `<li class="row-line">
      <span class="num" aria-hidden="true">${i + 1}</span>
      ${selectField(`shift.shifts.${i}.kind`, 'f.kind', opts(SHIFT_KINDS, 'kind'))}
      ${numField(`shift.shifts.${i}.pct`, 'f.pct')}
      ${rmButton('shift.shifts', i, t('shift.n', { n: i + 1 }))}
    </li>`).join('');
  return `<h2 class="sr-only">${esc(t('tab.shift'))}</h2>
    <section class="card"><h3>${esc(t('h.overhead'))}</h3><div class="grid4">
      ${numField('shift.commissary', 'f.commissary')}${numField('shift.days', 'f.days')}${numField('shift.propane', 'f.propane')}${numField('shift.generator', 'f.generator')}
      ${numField('shift.permit', 'f.permit')}${numField('shift.crewHours', 'f.crewHours')}${numField('shift.wage', 'f.wage')}${numField('shift.other', 'f.other')}
    </div></section>
    <section class="card"><h3>${esc(t('h.breakeven'))}</h3><div id="be-out"></div></section>
    <section class="card"><h3>${esc(t('h.stress'))}</h3>
      <div class="grid3">${numField('shift.startCash', 'f.startCash')}${selectField('shift.stressPrep', 'f.stressPrep', opts(STRESS_PREP, 'prep'))}</div>
      <h4>${esc(t('h.shifts'))}</h4><ol class="rows">${rows}</ol>${addButton('shift.shifts', 'btn.addShift')}
      <p class="note">${esc(t('stress.basis'))}</p>
      <div id="stress-out"></div>
    </section>`;
}

function wastePanel() {
  const lines = state.waste.lines.map((l, i) => `<li class="ticket">
      <div class="ticket-head"><span class="num" aria-hidden="true">${i + 1}</span>${labelField('waste.lines', i, 'f.lineName', 'row.line')}${rmButton('waste.lines', i, rowName(l, t, 'row.line', i))}</div>
      <div class="grid5">${numField(`waste.lines.${i}.servings`, 'f.servings')}${numField(`waste.lines.${i}.portionOz`, 'f.portionOz')}${numField(`waste.lines.${i}.costPerLb`, 'f.costPerLb')}${numField(`waste.lines.${i}.holdHours`, 'f.holdHours')}${selectField(`waste.lines.${i}.cat`, 'f.cat', opts(WASTE_CATS, 'cat'))}</div>
    </li>`).join('');
  return `<h2 class="sr-only">${esc(t('tab.waste'))}</h2>
    <section class="card"><h3>${esc(t('h.wasteSettings'))}</h3><div class="grid4">${numField('waste.shiftHours', 'f.shiftHours')}${numField('waste.buffer', 'f.buffer')}${numField('waste.wave1', 'f.wave1')}${numField('waste.demand', 'f.demand')}</div></section>
    <section class="card"><h3>${esc(t('h.lines'))}</h3><ol class="tickets">${lines}</ol>${addButton('waste.lines', 'btn.addLine')}</section>
    <section class="card"><h3>${esc(t('h.wasteResults'))}</h3><div id="waste-out"></div><p class="note">${esc(t('waste.basis'))}</p></section>`;
}

function safetyPanel() {
  const s = state.safety;
  const hold = s.holding.map((h, i) => `<li class="row-line">
      ${labelField('safety.holding', i, 'f.holdName', 'row.hold')}
      ${selectField(`safety.holding.${i}.mode`, 'f.mode', opts(HOLD_MODES, 'mode'))}
      ${numField(`safety.holding.${i}.temp`, 'f.temp')}
      <p class="status-pill" data-calc="hold-${i}"></p>
      ${rmButton('safety.holding', i, rowName(h, t, 'row.hold', i))}
    </li>`).join('');
  const cool = s.cooling.map((c, i) => `<li class="row-line">
      ${labelField('safety.cooling', i, 'f.holdName', 'row.cool')}
      ${numField(`safety.cooling.${i}.m70`, 'f.m70')}
      ${numField(`safety.cooling.${i}.m41`, 'f.m41')}
      <p class="status-pill" data-calc="cool-${i}"></p>
      ${rmButton('safety.cooling', i, rowName(c, t, 'row.cool', i))}
    </li>`).join('');
  const cook = s.cook.map((c, i) => `<li class="row-line">
      ${labelField('safety.cook', i, 'f.holdName', 'row.cook')}
      ${selectField(`safety.cook.${i}.cat`, 'f.cookCat', opts(COOK_CATS, 'cook'))}
      ${numField(`safety.cook.${i}.temp`, 'f.temp')}
      ${numField(`safety.cook.${i}.holdSec`, 'f.holdSec')}
      ${numField(`safety.cook.${i}.reheatMin`, 'f.reheatMin')}
      <p class="status-pill" data-calc="cook-${i}"></p>
      ${rmButton('safety.cook', i, rowName(c, t, 'row.cook', i))}
    </li>`).join('');
  const checks = CHECKLIST.map((c) => {
    const id = idFor(`safety.checks.${c.id}`);
    return `<li><label class="check" for="${id}"><input type="checkbox" id="${id}" data-path="safety.checks.${c.id}" data-kind="bool"${s.checks[c.id] ? ' checked' : ''}><span>${esc(t(`chk.${c.id}`))}</span><span class="basis">${esc(t(`basis.${c.id}`))}</span></label></li>`;
  }).join('');
  return `<h2 class="sr-only">${esc(t('tab.safety'))}</h2>
    <p class="notice" role="note">${esc(t('disclaimer'))}</p>
    <div id="safety-summary"></div>
    <section class="card"><h3>${esc(t('h.holding'))}</h3><p class="note">${esc(t('rule.holding'))}</p><ol class="rows">${hold}</ol>${addButton('safety.holding', 'btn.addHold')}</section>
    <section class="card"><h3>${esc(t('h.cooling'))}</h3><p class="note">${esc(t('rule.cooling'))}</p><ol class="rows">${cool}</ol>${addButton('safety.cooling', 'btn.addCool')}</section>
    <section class="card"><h3>${esc(t('h.cook'))}</h3><p class="note">${esc(t('rule.cook'))}</p><ol class="rows">${cook}</ol>${addButton('safety.cook', 'btn.addCook')}</section>
    <section class="card"><h3>${esc(t('h.tanks'))}</h3><p class="note">${esc(t('rule.tanks'))}</p>
      <div class="grid4">${numField('safety.fresh', 'f.fresh')}${numField('safety.grey', 'f.grey')}${numField('safety.handwash', 'f.handwash')}${selectField('safety.handwashRule', 'f.handwashRule', opts(HANDWASH_IDS, 'hw'))}</div>
      <p class="status-pill" data-calc="tank"></p><p class="status-pill" data-calc="handwash"></p>
    </section>
    <section class="card"><h3>${esc(t('h.checklist'))}</h3><ul class="checks">${checks}</ul></section>`;
}

const PANELS = { menu: menuPanel, shift: shiftPanel, waste: wastePanel, safety: safetyPanel };

// ---------- outputs ----------
const C = (cell) => esc(cellScreen(cell, t));
const pillState = (state, text) => `<span class="pill ${state === 'pass' ? 'pill-ok' : state === 'pending' ? 'pill-pending' : 'pill-bad'}">${esc(t(state === 'pass' ? 'st.pass' : state === 'pending' ? 'st.pending' : 'st.fail'))}</span> ${esc(text)}`;
const pill = (ok, text) => pillState(ok ? 'pass' : 'fail', text);

function kpis(a) {
  const tile = (labelKey, value, tone = '') => `<div class="kpi ${tone}"><p class="kpi-label">${esc(t(labelKey))}</p><p class="kpi-value">${value}</p></div>`;
  const short = a.stress.firstShortfall !== null;
  return [
    tile('kpi.overhead', C(money(a.shift.overhead.total))),
    tile('kpi.breakEven', C(int(a.shift.breakEven)), a.shift.breakEven === null ? 'tone-bad' : ''),
    tile('kpi.forecastOrders', C(dec(a.menu.ordersPerShift, 1))),
    tile('kpi.minCash', C(money(a.stress.minCash)), short || a.stress.minCash === null ? 'tone-bad' : 'tone-ok'),
    tile('kpi.wasteSaved', C(money(a.waste.savedCost))),
    tile('kpi.safetyFails', C(int(a.safety.fails)), a.safety.fails ? 'tone-bad' : 'tone-ok')
  ].join('');
}

function classBadge(cls) {
  return cls ? `<span class="cls cls-${cls}">${esc(t(`class.${cls}`))}</span>` : esc(t('na'));
}

function renderMenuOutputs(a) {
  a.menu.rows.forEach((r, i) => {
    const el = $(`[data-calc="item-${i}"]`);
    if (el) {
      el.innerHTML = `<dl class="calc-grid">
        <div><dt>${esc(t('calc.recipe'))}</dt><dd>${C(money(r.recipe))}</dd></div>
        <div><dt>${esc(t('calc.fee'))}</dt><dd>${C(money(r.fee))}</dd></div>
        <div><dt>${esc(t('calc.cm'))}</dt><dd class="${r.cm !== null && r.cm <= 0 ? 'neg' : ''}">${C(money(r.cm))}</dd></div>
        <div><dt>${esc(t('calc.fc'))}</dt><dd>${C(pct(r.foodCostPct))}${r.overTarget ? ` <span class="flag">${esc(t('calc.overTarget'))}</span>` : ''}</dd></div>
        <div><dt>${esc(t('calc.mix'))}</dt><dd>${C(pct(r.mixPct))}</dd></div>
        <div><dt>${esc(t('calc.class'))}</dt><dd>${classBadge(r.cls)}</dd></div>
      </dl>`;
    }
    state.menu.items[i].ingredients.forEach((g, j) => {
      const e2 = $(`[data-calc="ing-${i}-${j}"]`);
      if (e2) e2.textContent = `${t('calc.serving')}: ${cellScreen(money(g.yieldPct > 0 ? (g.qty * g.cost) / (g.yieldPct / 100) : null), t)}`;
    });
  });
  const mo = $('#matrix-out');
  if (mo) {
    mo.innerHTML = matrixChart(matrixArgs(a, 'matrix-svg')) + (a.menu.matrixWithheld ? `<p class="note">${esc(t('matrix.withheldNote'))}</p>` : a.menu.avgCM !== null ? `<p class="note">${esc(t('matrix.thr', { p: fmtPct(a.menu.popThresholdPct, 1), m: fmtMoney(a.menu.avgCM) }))}</p>` : '')
      + `<ol class="legend">${a.menu.rows.map((r, i) => `<li><span class="num">${i + 1}</span> ${esc(rowName(state.menu.items[i], t, 'row.item', i))} ${classBadge(r.cls)}</li>`).join('')}</ol>`;
  }
}

function matrixArgs(a, id) {
  return {
    id,
    points: a.menu.rows.map((r, i) => ({ x: r.mixPct, y: r.cm, n: i + 1, cls: r.cls })),
    popThreshold: a.menu.popThresholdPct,
    avgCM: a.menu.avgCM,
    labels: { title: t('ch.matrix.title'), desc: t('ch.matrix.desc'), x: t('ch.matrix.x'), y: t('ch.matrix.y'), empty: t(a.menu.matrixWithheld ? 'ch.matrix.withheld' : 'ch.matrix.empty'), star: t('class.star'), plowhorse: t('class.plowhorse'), puzzle: t('class.puzzle'), dog: t('class.dog') }
  };
}

function beLine(a) {
  if (a.shift.breakEven === null) return `<p class="alert alert-bad">${esc(t('be.infeasible'))}</p>`;
  return `<p class="be">${esc(t('be.line', { n: fmtNum(a.shift.breakEven, 0), usd: cellScreen(money(a.shift.breakEvenRevenue), t), oh: fmtMoney(a.shift.overhead.total), f: fmtNum(a.menu.ordersPerShift, 1) }))}</p>`;
}

function stressLine(a) {
  const s = a.stress;
  if (!s.feasible) return `<p class="alert alert-bad">${esc(t(s.overflow ? 'stress.overflow' : 'stress.infeasible'))}</p>`;
  if (s.firstShortfall !== null) return `<p class="alert alert-bad" id="stress-alert">${esc(t('stress.short', { n: s.firstShortfall + 1, v: fmtMoney(s.minCash), m: (s.minShift ?? 0) + 1 }))}</p>`;
  return `<p class="alert alert-ok" id="stress-alert">${esc(t('stress.ok', { v: fmtMoney(s.minCash) }))}</p>`;
}

function table(head, rows, cls = '') {
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(head[0])}"><table class="${cls}"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${typeof c === 'string' ? esc(c) : C(c)}</th>` : (typeof c === 'string' ? `<td class="txt">${esc(c)}</td>` : `<td>${C(c)}</td>`))).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function renderShiftOutputs(a, report) {
  const be = $('#be-out');
  if (be) {
    const oh = report.sections.find((s) => s.id === 'overhead');
    be.innerHTML = `${table([t('csv.field'), t('csv.value')], [...oh.rows, [t('kpi.orderCM'), money(a.menu.orderCM)], [t('kpi.breakEven'), int(a.shift.breakEven)], [t('kpi.breakEvenRevenue'), money(a.shift.breakEvenRevenue)], [t('kpi.safety'), pct(a.shift.marginOfSafetyPct)]], 'kv')}${beLine(a)}`;
  }
  const so = $('#stress-out');
  if (so) {
    const st = report.sections.find((s) => s.id === 'stress');
    so.innerHTML = `${stressLine(a)}${cashChart({ shifts: a.stress.shifts, start: state.shift.startCash, labels: { title: t('ch.cash.title'), desc: t('ch.cash.desc'), x: t('ch.cash.x'), y: t('ch.cash.y'), empty: t('ch.cash.empty') } })}${table(st.head, st.rows, 'num-table')}`;
  }
}

function wasteMessage(a) {
  const w = a.waste;
  const parts = [];
  if (w.noSavings) parts.push(`<p class="alert alert-warn">${esc(t('waste.noSavings'))}</p>`);
  else {
    let msg;
    if (w.savedLb !== null && w.savedCost !== null) msg = t('waste.saved', { lb: fmtNum(w.savedLb, 1), kg: fmtNum(w.savedKg, 1), usd: fmtMoney(w.savedCost) });
    else if (w.savedLb !== null) msg = t('waste.savedLbOnly', { lb: fmtNum(w.savedLb, 1), kg: fmtNum(w.savedKg, 1), usd: fmtMoney(-w.netCost) });
    else msg = t('waste.savedCostOnly', { usd: fmtMoney(w.savedCost), lb: fmtNum(-w.netLb, 1), kg: fmtNum(-w.netLb * 0.45359237, 1) });
    const co2 = w.co2eKg === null ? t('waste.co2none') : t('waste.co2', { co2: fmtNum(w.co2eKg, 1) });
    parts.push(`<p class="alert ${w.savedCost !== null && w.savedLb !== null ? 'alert-ok' : 'alert-warn'}" id="waste-alert">${esc(msg)} ${esc(co2)}</p>`);
  }
  parts.push(`<p class="note waste-account">${esc(t('waste.accounting', { discard: fmtNum(w.reducedDiscardLb, 1), prod: fmtNum(w.avoidedProductionLb, 1) }))}</p>`);
  const over = w.lines.map((l, i) => (l.singleOverHold ? rowName(state.waste.lines[i], t, 'row.line', i) : null)).filter(Boolean);
  if (over.length) parts.push(`<p class="alert alert-warn">${esc(t('waste.overHold', { list: over.join(', ') }))}</p>`);
  const over2 = w.lines.map((l, i) => (l.twoOverHold ? rowName(state.waste.lines[i], t, 'row.line', i) : null)).filter(Boolean);
  if (over2.length) parts.push(`<p class="alert alert-bad">${esc(t('waste.overHold2', { list: over2.join(', ') }))}</p>`);
  return parts.join('');
}

function renderWasteOutputs(a, report) {
  const wo = $('#waste-out');
  if (!wo) return;
  const sec = report.sections.find((s) => s.id === 'waste');
  const w = a.waste;
  const totals = [t('waste.totals'), dec(w.singleLeftLb, 2), dec(w.twoLeftLb, 2), money(w.singleSpoil), money(w.twoSpoil), dec(w.singleLost, 1), dec(w.twoLost, 1)];
  wo.innerHTML = `${wasteMessage(a)}${wasteChart({ lines: w.lines.map((l) => ({ single: l.single.leftoverLb, two: l.two.leftoverLb })), labels: { title: t('ch.waste.title'), desc: t('ch.waste.desc'), x: t('ch.waste.x'), empty: t('ch.waste.empty') } })}<ol class="legend">${state.waste.lines.map((l, i) => `<li><span class="num">${i + 1}</span> ${esc(rowName(l, t, 'row.line', i))}</li>`).join('')}</ol>${table(sec.head, [...sec.rows, totals], 'num-table')}`;
}

function renderSafetyOutputs(a) {
  const sf = a.safety;
  sf.holding.forEach((h, i) => {
    const el = $(`[data-calc="hold-${i}"]`);
    const detail = h.status === 'pending' ? t('st.incomplete') : `${t('col.limit')} ${state.safety.holding[i].mode === 'cold' ? '≤' : '≥'} ${h.limit} °F${h.danger ? `, ${t('dz')}` : ''}`;
    if (el) el.innerHTML = pillState(h.status, detail);
  });
  sf.cooling.forEach((c, i) => {
    const el = $(`[data-calc="cool-${i}"]`);
    if (!el) return;
    if (c.status === 'pending') el.innerHTML = pillState('pending', t('cool.v.pending'));
    else if (!c.valid) el.innerHTML = pillState('fail', t('cool.v.invalid'));
    else if (c.violation) el.innerHTML = pillState('fail', t(`cool.v.${c.violation}`));
    else el.innerHTML = pillState('pass', t('cool.allow', { u: c.stage2Minutes, a: c.stage2Allowance }));
  });
  sf.cook.forEach((c, i) => {
    const el = $(`[data-calc="cook-${i}"]`);
    const detail = c.status === 'pending' ? `${t('st.incomplete')}: ${t('col.limit')} ≥ ${c.limit} °F (${c.section})` : `${t('col.limit')} ≥ ${c.limit} °F (${c.section})`;
    if (el) el.innerHTML = pillState(c.status, detail);
  });
  const tank = $('[data-calc="tank"]');
  if (tank) tank.innerHTML = sf.tanks.status === 'pending' ? pillState('pending', `${t('tank.title')}: ${t('st.incomplete')}`) : sf.tanks.valid ? pillState(sf.tanks.status, `${t('tank.title')}: ${t('tank.need', { g: fmtNum(sf.tanks.required, 2) })}`) : pillState('fail', t('tank.invalid'));
  const hw = $('[data-calc="handwash"]');
  if (hw) hw.innerHTML = pillState(sf.handwash.status, sf.handwash.status === 'pending' ? `${t('hw.title')}: ${t('st.incomplete')}` : `${t('hw.title')}: ≥ ${sf.handwash.limit} °F (5-202.12)`);
  const sum = $('#safety-summary');
  if (sum) sum.innerHTML = sf.ready ? `<p class="alert alert-ok">${esc(t('sf.ready'))}</p>` : `<p class="alert alert-bad">${esc(t('sf.fails', { n: sf.fails }))}</p>`;
}

function renderPrint(a, report) {
  const sheet = $('#print-sheet');
  const sec = (id) => report.sections.find((s) => s.id === id);
  const k = (labelKey, cell) => `<div><dt>${esc(t(labelKey))}</dt><dd>${C(cell)}</dd></div>`;
  const menuRows = a.menu.rows.map((r, i) => [rowName(state.menu.items[i], t, 'row.item', i), money(r.price), money(r.cm), pct(r.foodCostPct), int(r.units), r.cls ? t(`class.${r.cls}`) : t('na')]);
  const stress = sec('stress');
  const stressRows = a.stress.shifts.map((s, i) => [String(i + 1), t(`kind.${s.kind}`), pct(s.pct), money(s.net), money(s.low), money(s.close)]);
  const wasteRows = a.waste.lines.map((l, i) => [rowName(state.waste.lines[i], t, 'row.line', i), dec(l.single.leftoverLb, 1), dec(l.two.leftoverLb, 1), money(l.single.spoilage - l.two.spoilage)]);
  // Row names keep their full text in the tagged PDF but are clamped to two printed lines, so a
  // 48-character name can never push the sheet onto a second page.
  const ptable = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row"><span class="clamp">${typeof c === 'string' ? esc(c) : C(c)}</span></th>` : (typeof c === 'string' ? `<td class="txt">${esc(c)}</td>` : `<td>${C(c)}</td>`))).join('')}</tr>`).join('')}</tbody></table>`;
  const safety = sec('safety').rows;
  const tokenFor = (status) => t(status === 'pass' ? 'ps.passToken' : status === 'pending' ? 'ps.pendingToken' : 'ps.failToken');
  const numOrNa = (v, d = 1) => v === null || v === undefined ? t('na') : fmtNum(v, d);
  const shortName = (name) => {
    const chars = Array.from(name);
    return chars.length > 18 ? `${chars.slice(0, 15).join('')}...` : name;
  };
  const printSafety = [];
  const addSafety = (kind, name, reading, status) => printSafety.push({ kind, name, reading, status, token: tokenFor(status) });
  state.safety.holding.forEach((h, i) => addSafety(t('ps.kind.holding', { n: i + 1 }), rowName(h, t, 'row.hold', i), `${numOrNa(h.temp, 1)} °F`, a.safety.holding[i].status));
  state.safety.cooling.forEach((c, i) => addSafety(t('ps.kind.cooling', { n: i + 1 }), rowName(c, t, 'row.cool', i), `${numOrNa(c.m70, 0)}/${numOrNa(c.m41, 0)} min`, a.safety.cooling[i].status));
  state.safety.cook.forEach((c, i) => {
    const base = `${numOrNa(c.temp, 1)} °F, ${numOrNa(c.holdSec, 0)} s`;
    addSafety(t('ps.kind.cook', { n: i + 1 }), rowName(c, t, 'row.cook', i), c.cat === 'reheat' ? `${base}, ${numOrNa(c.reheatMin, 0)} min` : base, a.safety.cook[i].status);
  });
  addSafety(t('ps.kind.tank'), t('tank.title'), `${numOrNa(state.safety.fresh, 2)}/${numOrNa(state.safety.grey, 2)} gal`, a.safety.tanks.status);
  addSafety(t('ps.kind.handwash'), t('hw.title'), `${numOrNa(state.safety.handwash, 1)} °F`, a.safety.handwash.status);
  CHECKLIST.forEach((c, i) => addSafety(t('ps.kind.check', { n: i + 1 }), t(`chk.${c.id}`), state.safety.checks[c.id] ? t('chk.done') : t('chk.missing'), state.safety.checks[c.id] ? 'pass' : 'fail'));
  const fails = printSafety.filter((r) => r.status !== 'pass');
  const passes = printSafety.filter((r) => r.status === 'pass');
  // Dense mode (clamped names and alerts) only for sheets that would not fit otherwise: full lists
  // or very long names. Preset sheets print every word.
  const names = [['menu.items', 'row.item'], ['waste.lines', 'row.line'], ['safety.holding', 'row.hold'], ['safety.cooling', 'row.cool'], ['safety.cook', 'row.cook']].flatMap(([p, k]) => getIn(p).map((r, i) => rowName(r, t, k, i)));
  const sheetDense = state.menu.items.length > 6 || state.shift.shifts.length > 7 || state.waste.lines.length > 5 || safety.length > 24 || names.some((n) => Array.from(n).length > 40);
  sheet.className = `print-sheet${sheetDense ? ' dense' : ''}`;
  const item = (r) => `<li class="ps-check ps-${r.status}"><span class="ps-code">${esc(r.kind)}</span><span class="ps-name">${esc(shortName(r.name))}</span><span class="ps-reading">${esc(r.reading)}</span><span class="ps-token">${esc(r.token)}</span></li>`;
  sheet.innerHTML = `<header class="ps-head"><h1 id="ps-title">${esc(t('ps.title'))}</h1>
      <p class="ps-meta"><span>${esc(t('csv.truck'))}: ${esc(report.truck)}</span><span>${esc(t('csv.preset'))}: ${esc(t(`preset.${state.preset}`))}</span></p></header>
    <dl class="ps-kpis">${k('kpi.overhead', money(a.shift.overhead.total))}${k('kpi.orderCM', money(a.menu.orderCM))}${k('kpi.breakEven', int(a.shift.breakEven))}${k('kpi.forecastOrders', dec(a.menu.ordersPerShift, 1))}${k('kpi.foodCost', pct(a.menu.foodCostPct))}${k('kpi.minCash', money(a.stress.minCash))}${k('kpi.wasteSaved', money(a.waste.savedCost))}${k('kpi.co2', dec(a.waste.co2eKg, 1))}</dl>
    <div class="ps-grid">
      <div class="ps-col">
        <h2>${esc(t('ps.menuShort'))}</h2>${ptable([t('col.item'), t('col.price'), t('col.cm'), t('col.foodCost'), t('col.units'), t('col.class')], menuRows, 'ps-menu')}
        <h2>${esc(t('h.breakeven'))}</h2>${beLine(a)}
        <h2>${esc(stress.title)}</h2>${ptable(['#', t('col.kind'), t('col.traffic'), t('col.net'), t('col.low'), t('col.close')], stressRows, 'ps-stress')}${stressLine(a).replace(' id="stress-alert"', '')}
      </div>
      <div class="ps-col">
        <figure class="ps-fig">${matrixChart(matrixArgs(a, 'print-matrix'))}</figure>
        <h2>${esc(t('csv.waste'))}</h2>${ptable([t('col.perishable'), t('col.singleLeft'), t('col.twoLeft'), t('col.netSpoil')], wasteRows)}${wasteMessage(a).replace(' id="waste-alert"', '')}
      </div>
      <div class="ps-safety-wrap">
        <h2>${esc(t('csv.safety'))}</h2>
        <p class="ps-sub">${esc(t('ps.safetyFails'))} (${fails.length})</p><ul class="ps-safety">${fails.map(item).join('')}</ul>
        <p class="ps-sub">${esc(t('ps.safetyPass'))} (${passes.length})</p><ul class="ps-safety ps-pass">${passes.map(item).join('')}</ul>
      </div>
    </div>
    <footer class="ps-foot"><p>${esc(t('disclaimer'))}</p><p>${esc(t('waste.basis'))}</p><p class="ps-source">${esc(a.synthetic ? t('foot.synthetic') : t('foot.user'))}</p><p>${esc(t('ps.signature'))}: ____________________</p></footer>`;
}

function updateOutputs() {
  const a = analyzeAll(state);
  const report = buildReport(state, t, a);
  $('#kpis').innerHTML = kpis(a);
  const badge = $('#source-badge');
  badge.textContent = a.synthetic ? t('badge.synthetic') : t('badge.user');
  badge.className = `badge ${a.synthetic ? 'badge-synth' : 'badge-user'}`;
  renderMenuOutputs(a);
  renderShiftOutputs(a, report);
  renderWasteOutputs(a, report);
  renderSafetyOutputs(a);
  renderPrint(a, report);
  window.TruckLedger = { state, analysis: a };
}

// ---------- judge demo ----------
// Each step edits the live scenario through the same engines the panels use, then one line is
// appended to the aria-live card. While a run is in progress the card is only appended to, so a
// screen reader hears the new line alone. A run is a pure function of the scenario it started
// from, so the card keeps that scenario and rebuilds its lines in the current language. The last
// step puts the original scenario back.
let demoRun = null;
let demoOrigin = null;
let demoCount = 0;
let demoStopped = false;

function demoLine(entry) {
  const li = document.createElement('li');
  const k = document.createElement('span');
  k.className = 'num';
  k.setAttribute('aria-hidden', 'true');
  k.textContent = String(entry.n);
  const body = document.createElement('div');
  const name = document.createElement('p');
  name.className = 'demo-name';
  name.textContent = entry.name;
  const text = document.createElement('p');
  text.className = 'demo-text';
  text.textContent = entry.text.map((part) => t(part.key, part.vars)).join(' ');
  body.append(name, text);
  li.append(k, body);
  return li;
}

function renderDemoCard() {
  const list = $('#demo-log');
  if (!list || !demoOrigin) return;
  const replay = createDemo(demoOrigin);
  const lines = [];
  for (let i = 0; i < demoCount; i += 1) lines.push(replay.step(t));
  if (demoStopped) lines.push({ n: demoCount, name: t('demo.stopped.name'), text: [{ key: 'demo.stopped.text' }] });
  list.replaceChildren(...lines.map(demoLine));
  list.lastElementChild.classList.add('is-now');
  $('#demo-count').textContent = t('demo.count', { n: lines.length, m: DEMO_STEPS });
}

function pushDemoLine(entry) {
  const list = $('#demo-log');
  for (const li of list.children) li.classList.remove('is-now');
  const li = demoLine(entry);
  li.classList.add('is-now');
  list.append(li);
  $('#demo-count').textContent = t('demo.count', { n: entry.n, m: DEMO_STEPS });
}

function syncDemoButton() {
  const running = Boolean(demoRun);
  $('#btn-demo').textContent = t(running ? 'btn.demoStop' : 'btn.demo');
  document.documentElement.dataset.demo = running ? 'running' : demoOrigin ? 'done' : 'idle';
}

// A different scenario replaces the page: the old proof no longer describes it.
function resetDemoCard() {
  demoOrigin = null;
  demoCount = 0;
  demoStopped = false;
  const card = $('#demo-card');
  card.hidden = true;
  $('#demo-log').replaceChildren();
  $('#demo-count').textContent = '';
}

function flash(el) {
  if (!el) return;
  el.classList.remove('demo-flash');
  void el.offsetWidth;
  el.classList.add('demo-flash');
  setTimeout(() => el.classList.remove('demo-flash'), 2400);
}

function stepDemo() {
  const run = demoRun;
  if (!run) return;
  const step = run.demo.step(t);
  run.n = step.n;
  demoCount = step.n;
  if (step.restore) {
    // The full render draws every line so far, including this one.
    state = run.snapshot;
    renderAll();
  } else {
    state = run.demo.state;
    for (const p of step.changed) {
      const input = document.getElementById(idFor(p));
      if (input) input.value = inputValue(ruleAt(p), getIn(p));
      flash(input);
    }
    setTab(step.tab);
    updateOutputs();
    for (const tile of $$('.kpi')) flash(tile);
    pushDemoLine(step);
  }
  scheduleHash();
  if (run.demo.done) demoRun = null;
  else run.timer = setTimeout(stepDemo, DEMO_STEP_MS);
  syncDemoButton();
}

function startDemo() {
  clearTimeout(demoRun?.timer);
  demoRun = { demo: createDemo(state), snapshot: state, n: 0, timer: null };
  demoOrigin = structuredClone(state);
  demoCount = 0;
  demoStopped = false;
  $('#demo-log').replaceChildren();
  $('#demo-card').hidden = false;
  syncDemoButton();
  stepDemo();
}

// Ends a run early and puts the original scenario back.
function stopDemo() {
  const run = demoRun;
  if (!run) return;
  clearTimeout(run.timer);
  demoRun = null;
  demoStopped = true;
  state = run.snapshot;
  renderAll();
  scheduleHash();
  syncDemoButton();
}

// ---------- full render ----------
function renderStatic() {
  document.documentElement.lang = state.lang;
  document.title = t('doc.title');
  $('meta[name="description"]').setAttribute('content', t('doc.desc'));
  for (const el of $$('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of $$('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  const sel = $('#preset-select');
  sel.innerHTML = PRESET_IDS.map((id) => `<option value="${id}"${id === state.preset ? ' selected' : ''}>${esc(t(`preset.${id}`))}</option>`).join('');
  for (const b of $$('.seg-btn')) {
    b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang));
    b.setAttribute('aria-label', t(`lang.${b.dataset.lang}`));
  }
  const name = $('#f-name');
  name.value = state.name;
  name.placeholder = t(`preset.${state.preset}`);
  syncTabs();
  renderStatus();
  renderDemoCard();
  syncDemoButton();
}

function syncTabs() {
  for (const tab of TABS) {
    const btn = $(`#tab-${tab}`);
    const on = tab === state.tab;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
    $(`#panel-${tab}`).hidden = !on;
  }
}

function renderPanel(tab) { $(`#panel-${tab}`).innerHTML = PANELS[tab](); }

function renderAll() {
  t = makeT(state.lang);
  renderStatic();
  for (const tab of TABS) renderPanel(tab);
  updateOutputs();
}

// ---------- editing ----------
function showError(input, code, node) {
  const err = document.getElementById(`${input.id}-err`);
  input.setAttribute('aria-invalid', 'true');
  if (err) {
    err.textContent = t(code, { min: plainDecimal(node.min, node.d ?? 0), max: plainDecimal(node.max, node.d ?? 0), d: node.d ?? 0 });
    err.hidden = false;
  }
}
function clearError(input) {
  const err = document.getElementById(`${input.id}-err`);
  input.removeAttribute('aria-invalid');
  if (err) { err.textContent = ''; err.hidden = true; }
}

function onInput(e) {
  const el = e.target;
  const path = el.dataset?.path;
  if (!path) return;
  const kind = el.dataset.kind;
  if (kind === 'num') {
    const node = ruleAt(path);
    if (el.value === '' && node.nullable) {
      clearError(el);
      setIn(path, null);
    } else {
      const r = parseDecimal(el.value, numberRule(node));
      if (!r.ok) {
        showError(el, r.code, node);
        if (path.startsWith('safety.') && node.nullable) {
          setIn(path, null);
          updateOutputs();
          scheduleHash();
        }
        return;
      }
      clearError(el);
      setIn(path, r.value);
    }
  } else if (kind === 'label' || kind === 'name') {
    const clean = cleanText(el.value);
    if (clean !== el.value) el.value = clean;
    if (kind === 'name') state.name = clean;
    else {
      const rowPath = path.slice(0, -'.label'.length);
      const row = getIn(rowPath);
      row.label = clean;
      row.key = '';
    }
  } else if (kind === 'select') {
    const node = ruleAt(path);
    if (!node.values.includes(el.value)) return;
    setIn(path, el.value);
  } else if (kind === 'bool') {
    setIn(path, el.checked);
  } else return;
  updateOutputs();
  scheduleHash();
}

function newRow(listPath) {
  if (listPath.endsWith('ingredients')) return { key: '', label: '', cost: 1, unit: 'lb', qty: 0.25, yieldPct: 100 };
  return {
    'menu.items': { key: '', label: '', price: 5, pack: 0.2, units: 20, ingredients: [{ key: '', label: '', cost: 1, unit: 'lb', qty: 0.25, yieldPct: 100 }] },
    'shift.shifts': { kind: 'normal', pct: 100 },
    'waste.lines': { key: '', label: '', servings: 50, portionOz: 2, costPerLb: 2, holdHours: 4, cat: 'nonmeat' },
    'safety.holding': { key: '', label: '', mode: 'cold', temp: null },
    'safety.cooling': { key: '', label: '', m70: null, m41: null },
    'safety.cook': { key: '', label: '', cat: 'intact', temp: null, holdSec: null, reheatMin: null }
  }[listPath];
}

const TAB_OF = (listPath) => listPath.split('.')[0] === 'menu' ? 'menu' : listPath.split('.')[0];

function onAction(btn) {
  const listPath = btn.dataset.list;
  const list = getIn(listPath);
  const tab = TAB_OF(listPath);
  if (btn.dataset.action === 'add') {
    if (list.length >= limitFor(listPath)) return;
    list.push(newRow(listPath));
    const m = listPath.match(/^menu\.items\.(\d+)\.ingredients$/);
    if (m) openIngredients.add(Number(m[1]));
    renderPanel(tab);
    updateOutputs();
    scheduleHash();
    const first = $(`#panel-${tab} [data-path^="${listPath}.${list.length - 1}."]`);
    if (first) first.focus();
  } else if (btn.dataset.action === 'rm') {
    const i = Number(btn.dataset.i);
    list.splice(i, 1);
    if (listPath === 'menu.items') {
      const shifted = new Set();
      for (const k of openIngredients) if (k < i) shifted.add(k); else if (k > i) shifted.add(k - 1);
      openIngredients.clear();
      for (const k of shifted) openIngredients.add(k);
    }
    renderPanel(tab);
    updateOutputs();
    scheduleHash();
    const next = $(`#panel-${tab} [data-action="rm"][data-list="${listPath}"][data-i="${Math.min(i, list.length - 1)}"]`) || $(`#panel-${tab} [data-action="add"][data-list="${listPath}"]`);
    if (next) next.focus();
  }
}

function setTab(tab, focus = false) {
  state.tab = tab;
  syncTabs();
  scheduleHash();
  if (focus) $(`#tab-${tab}`).focus();
}

function download(name, type, text) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let statusMessage = null;
function status(key, vars = {}) {
  statusMessage = { key, vars };
  renderStatus();
}
function renderStatus() {
  const el = $('#status');
  if (!el) return;
  if (!statusMessage) { el.textContent = ''; return; }
  const vars = Object.fromEntries(Object.entries(statusMessage.vars).map(([k, v]) => [k, v && typeof v === 'object' && v.key ? `${t(v.key)}${v.detail ? ` (${v.detail})` : ''}` : v]));
  el.textContent = t(statusMessage.key, vars);
}

async function importFile(file) {
  try {
    if (file.size > IMPORT_MAX_BYTES) throw new ImportError('imp.size');
    const next = importScenario(await file.text());
    stopDemo();
    resetDemoCard();
    state = next;
    renderAll();
    scheduleHash();
    status('imp.done');
  } catch (e) {
    const code = e instanceof ImportError ? e.code : 'imp.json';
    status('imp.refused', { reason: { key: code, detail: e.detail } });
  }
}

function openSelfTest() {
  const results = runSelfTest();
  const passed = results.filter((r) => r.ok).length;
  $('#st-summary').textContent = t('st.summary', { p: passed, n: results.length });
  $('#st-list').innerHTML = results.map((r) => `<li class="${r.ok ? 'ok' : 'bad'}"><span class="pill ${r.ok ? 'pill-ok' : 'pill-bad'}">${esc(r.ok ? t('st.pass') : t('st.fail'))}</span> ${esc(t(`st.c.${r.id}`))}</li>`).join('');
  document.documentElement.dataset.selftest = passed === results.length ? 'pass' : 'fail';
  const dlg = $('#selftest-dialog');
  if (!dlg.open) dlg.showModal();
}

function bind() {
  const main = $('#main');
  main.addEventListener('input', onInput);
  main.addEventListener('change', (e) => { if (e.target.dataset?.kind === 'select' || e.target.dataset?.kind === 'bool') onInput(e); });
  main.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (btn && !btn.disabled) onAction(btn);
    const tab = e.target.closest('[role="tab"]');
    if (tab) setTab(tab.dataset.tab);
  });
  main.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d.matches?.('details[data-ing]')) { const i = Number(d.dataset.ing); if (d.open) openIngredients.add(i); else openIngredients.delete(i); }
  }, true);
  $('.tabs').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(state.tab);
    const next = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i - 1 + TABS.length) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setTab(TABS[next], true);
  });
  $('#f-name').addEventListener('input', onInput);
  $('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
  $('#preset-select').addEventListener('change', (e) => {
    if (!PRESET_IDS.includes(e.target.value)) return;
    stopDemo();
    resetDemoCard();
    const tab = state.tab;
    state = presetState(e.target.value, state.lang);
    state.tab = tab;
    openIngredients.clear();
    renderAll();
    scheduleHash();
  });
  for (const b of $$('.seg-btn')) b.addEventListener('click', () => { stopDemo(); state.lang = b.dataset.lang; renderAll(); scheduleHash(); });
  $('#btn-demo').addEventListener('click', () => { if (demoRun) stopDemo(); else startDemo(); });
  $('#btn-csv').addEventListener('click', () => { download(`truckledger-${state.preset}-${state.lang}.csv`, 'text/csv;charset=utf-8', toCSV(state, t)); status('status.csv'); });
  $('#btn-json').addEventListener('click', () => { download('truckledger-scenario.json', 'application/json', exportScenario(state)); status('status.json'); });
  $('#btn-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) await importFile(f); e.target.value = ''; });
  $('#btn-print').addEventListener('click', () => window.print());
  $('#btn-selftest').addEventListener('click', openSelfTest);
  $('#st-close').addEventListener('click', () => $('#selftest-dialog').close());
  window.addEventListener('hashchange', () => {
    const parsed = parseHash(location.hash);
    if (!parsed.fromHash) return;
    stopDemo();
    resetDemoCard();
    state = parsed.state;
    renderAll();
  });
}

renderAll();
bind();
if (location.hash && parseHash(location.hash).fromHash) history.replaceState(null, '', serializeHash(state));
document.documentElement.classList.add('is-ready');
if (new URLSearchParams(location.search).get('selftest') === '1') openSelfTest();
