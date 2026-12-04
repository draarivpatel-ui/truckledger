// The judge demo is a pure script: these tests replay it in Node on real scenarios and check that
// every sentence it shows is backed by the engines and that nothing is left behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, DEMO_STEP_MS, DEMO_STEPS } from '../js/demo.mjs';
import { analyzeAll } from '../js/model.mjs';
import { presetState, ruleAt, defaultState } from '../js/state.mjs';
import { PRESET_IDS, maxRangeBody } from '../js/presets.mjs';
import { DICT, makeT } from '../js/i18n.mjs';

const replay = (state, lang = 'en') => {
  const d = createDemo(state);
  const steps = [];
  while (!d.done) steps.push(d.step(makeT(lang)));
  return { steps, final: d.state };
};
const sentence = (step, lang = 'en') => step.text.map((p) => makeT(lang)(p.key, p.vars)).join(' ');

test('the demo lasts 30 seconds in six steps', () => {
  assert.equal(DEMO_STEPS, 6);
  assert.equal(DEMO_STEP_MS * DEMO_STEPS, 30000);
});

test('every step has a translated name and every sentence is fully filled in, in both languages', () => {
  for (const lang of ['en', 'es']) {
    for (const id of PRESET_IDS) {
      for (const step of replay(presetState(id), lang).steps) {
        assert.ok(DICT[lang][`demo.${step.id}.name`], `${lang} ${step.id}`);
        for (const part of step.text) {
          assert.ok(part.key in DICT[lang], `${lang} ${part.key}`);
          const s = makeT(lang)(part.key, part.vars);
          assert.ok(!/[{}]|\bundefined\b|\bnull\b|NaN/.test(s), s);
        }
      }
    }
  }
});

test('the last step restores the scenario: it edits nothing and says so', () => {
  const { steps } = replay(presetState('taco'));
  assert.deepEqual(steps.map((s) => s.id), ['stars', 'price', 'cash', 'waste', 'safety', 'restore']);
  assert.equal(steps[5].restore, true);
  assert.deepEqual(steps[5].changed, []);
  assert.equal(steps[5].text[0].key, 'demo.restore.text');
});

test('every path a step says it changed is a real schema field the page can show', () => {
  for (const id of PRESET_IDS) {
    for (const step of replay(presetState(id)).steps) for (const p of step.changed) assert.ok(ruleAt(p), `${id} ${p}`);
  }
});

test('the price step raises the weakest item by 50 cents and break-even never rises', () => {
  const base = presetState('taco');
  const a0 = analyzeAll(base);
  const weakest = a0.menu.rows.reduce((b, r, i) => (r.cm < a0.menu.rows[b].cm ? i : b), 0);
  const { steps, final } = replay(base);
  const step = steps[1];
  assert.deepEqual(step.changed, [`menu.items.${weakest}.price`]);
  assert.equal(final.menu.items[weakest].price, base.menu.items[weakest].price + 0.5);
  const raised = structuredClone(base);
  raised.menu.items[weakest].price += 0.5;
  const e1 = analyzeAll(raised);
  assert.ok(e1.shift.breakEven <= a0.shift.breakEven);
  const s = sentence(step);
  assert.ok(s.includes(`${a0.menu.rows[weakest].cm.toFixed(2)}`) && s.includes(`${e1.menu.rows[weakest].cm.toFixed(2)}`), s);
  assert.ok(s.includes(String(a0.shift.breakEven)) && s.includes(String(e1.shift.breakEven)), s);
});

test('the cash step finds the exact starting cash that covers the shift-1 shortfall', () => {
  const base = presetState('taco');
  assert.equal(analyzeAll(base).stress.firstShortfall, 0);
  const { steps, final } = replay(base);
  assert.deepEqual(steps[2].changed, ['shift.startCash']);
  assert.ok(final.shift.startCash > base.shift.startCash && final.shift.startCash % 10 === 0);
  const fixed = structuredClone(base);
  fixed.shift.startCash = final.shift.startCash;
  const st = analyzeAll(fixed).stress;
  assert.equal(st.firstShortfall, null);
  assert.ok(st.minCash >= 0 && st.minCash < 10, String(st.minCash));
  assert.equal(steps[2].text[0].key, 'demo.cash.fix');
});

test('a scenario with no shortfall keeps its starting cash and says cash holds', () => {
  const base = presetState('bbq');
  assert.equal(analyzeAll(base).stress.firstShortfall, null);
  const { steps, final } = replay(base);
  assert.deepEqual(steps[2].changed, []);
  assert.equal(final.shift.startCash, base.shift.startCash);
  assert.equal(steps[2].text[0].key, 'demo.cash.holds');
});

test('the safety step moves a failing reading to its limit and the fix list shrinks', () => {
  const taco = replay(presetState('taco'));
  assert.deepEqual(taco.steps[4].changed, ['safety.holding.2.temp']);
  assert.equal(taco.final.safety.holding[2].temp, 41);
  assert.equal(taco.steps[4].text[0].key, 'demo.safety.fix');
  assert.match(sentence(taco.steps[4]), /43\.0 .*41\.0/);
  const grilled = replay(presetState('grilled'));
  assert.ok(grilled.steps[4].changed.some((p) => p.startsWith('safety.')), grilled.steps[4].changed.join());
  assert.ok(analyzeAll(grilled.final).safety.fails < analyzeAll(presetState('grilled')).safety.fails);
});

test('with nothing failing to fix, the safety step reports the remaining count honestly', () => {
  const s = presetState('taco');
  s.safety.holding[2].temp = 38;
  const step = replay(s).steps[4];
  assert.deepEqual(step.changed, []);
  assert.equal(step.text[0].key, 'sf.ready');
  const s2 = presetState('taco');
  s2.safety.holding[2].temp = 38;
  s2.safety.checks.classK = false;
  const step2 = replay(s2).steps[4];
  assert.deepEqual(step2.changed, []);
  assert.equal(step2.text[0].key, 'demo.safety.none');
  assert.equal(step2.text[0].vars.f1, 1);
});

test('the demo never edits the scenario it was given', () => {
  const base = presetState('coffee');
  const before = JSON.stringify(base);
  replay(base);
  assert.equal(JSON.stringify(base), before);
});

test('empty, infeasible and max-range scenarios still produce six clean steps', () => {
  const empty = defaultState();
  empty.menu.items = [];
  empty.waste.lines = [];
  const losing = presetState('taco');
  losing.menu.items.forEach((it) => { it.price = 0; });
  losing.shift.startCash = -100000;
  const max = { lang: 'en', tab: 'menu', preset: 'taco', name: 'Max', ...maxRangeBody() };
  for (const [label, state] of [['empty', empty], ['losing', losing], ['max', max]]) {
    const { steps } = replay(state);
    assert.equal(steps.length, 6, label);
    for (const step of steps) assert.ok(!/undefined|NaN|Infinity/.test(sentence(step)), `${label} ${step.id}: ${sentence(step)}`);
  }
  const capped = presetState('taco');
  capped.menu.items.forEach((it) => { it.price = 1000; });
  const price = replay(capped).steps[1];
  assert.equal(price.text[0].key, 'demo.price.lower');
  assert.equal(replay(capped).final.menu.items.reduce((m, it) => Math.min(m, it.price), 1000), 999.5);
});
