import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DICT, makeT } from '../js/i18n.mjs';
import { ROW_KEYS, SCHEMA } from '../js/state.mjs';
import { PRESET_IDS, UNITS, SHIFT_KINDS, STRESS_PREP, TABS } from '../js/presets.mjs';
import { WASTE_CATS } from '../js/waste-engine.mjs';
import { COOK_CATS, HANDWASH_IDS, HOLD_MODES, CHECK_IDS } from '../js/safety-engine.mjs';
import { CLASSES } from '../js/economics-engine.mjs';
import { CHECKS } from '../js/selftest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('English and Spanish have exactly the same keys, all non-empty, with the same placeholders', () => {
  assert.deepEqual(Object.keys(DICT.es).sort(), Object.keys(DICT.en).sort());
  for (const k of Object.keys(DICT.en)) {
    assert.ok(DICT.en[k].length > 0 && DICT.es[k].length > 0, k);
    assert.equal(placeholders(DICT.es[k]), placeholders(DICT.en[k]), k);
  }
});

test('every literal t() key in the source exists', () => {
  const missing = [];
  for (const f of fs.readdirSync(path.join(root, 'js')).filter((x) => x.endsWith('.mjs'))) {
    const src = fs.readFileSync(path.join(root, 'js', f), 'utf8');
    for (const m of src.matchAll(/\bt\('([A-Za-z0-9.]+)'/g)) if (!(m[1] in DICT.en)) missing.push(`${f}:${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

test('every dynamic key family is translated', () => {
  const families = [
    ...PRESET_IDS.map((x) => `preset.${x}`), ...TABS.map((x) => `tab.${x}`), ...CLASSES.map((x) => `class.${x}`),
    ...UNITS.map((x) => `unit.${x}`), ...SHIFT_KINDS.map((x) => `kind.${x}`), ...STRESS_PREP.map((x) => `prep.${x}`),
    ...WASTE_CATS.map((x) => `cat.${x}`), ...HOLD_MODES.map((x) => `mode.${x}`), ...COOK_CATS.map((x) => `cook.${x}`),
    ...HANDWASH_IDS.map((x) => `hw.${x}`), ...CHECK_IDS.map((x) => `chk.${x}`), ...['stage1', 'stage2', 'both', 'invalid'].map((x) => `cool.v.${x}`),
    ...CHECKS.map(([id]) => `st.c.${id}`), ...CHECK_IDS.map((x) => `basis.${x}`), 'lang.en', 'lang.es',
    ...['json', 'size', 'format', 'version', 'forbiddenKey', 'unknownKey', 'missingKey', 'type', 'value', 'range', 'decimals', 'tooMany', 'tooLong'].map((x) => `imp.${x}`),
    ...['number', 'range', 'decimals', 'integer'].map((x) => `err.${x}`)
  ];
  assert.deepEqual(families.filter((k) => !(k in DICT.en)), []);
});

test('import error codes thrown by the state module all have a translation', () => {
  const src = fs.readFileSync(path.join(root, 'js', 'state.mjs'), 'utf8');
  const codes = [...new Set([...src.matchAll(/new ImportError\('([a-zA-Z.]+)'/g)].map((m) => m[1]))];
  assert.ok(codes.length >= 10);
  assert.deepEqual(codes.filter((c) => !(c in DICT.en)), []);
});

test('every preset row key is translated and its Spanish text differs from the English', () => {
  for (const k of ROW_KEYS) {
    assert.ok(k in DICT.en, k);
    assert.notEqual(DICT.es[k], DICT.en[k], `${k} would look untranslated`);
  }
});

test('placeholders are filled and unknown ones are left visible, never "undefined"', () => {
  const t = makeT('es');
  assert.equal(t('shift.n', { n: 3 }), 'Turno 3');
  assert.equal(t('shift.n'), 'Turno {n}');
  assert.equal(makeT('xx')('shift.n', { n: 1 }), 'Shift 1');
});

test('the withheld-matrix chart label fits the 640 px chart in both languages', () => {
  for (const lang of ['en', 'es']) {
    const n = Array.from(DICT[lang]['ch.matrix.withheld']).length;
    assert.ok(n <= 48, `${lang}:${n}`);
  }
});

test('no string uses an em dash or en dash', () => {
  const bad = [];
  for (const lang of ['en', 'es']) for (const [k, v] of Object.entries(DICT[lang])) if (/[\u2013\u2014]/.test(v)) bad.push(`${lang}:${k}`);
  assert.deepEqual(bad, []);
});

test('the disclaimer and the CO2e basis carry their citations in both languages', () => {
  for (const lang of ['en', 'es']) {
    assert.match(DICT[lang].disclaimer, /FDA 2022|FDA Food Code 2022/);
    assert.match(DICT[lang]['waste.basis'], /WARM/);
    assert.match(DICT[lang]['waste.basis'], /3\.66/);
    assert.match(DICT[lang]['waste.basis'], /15\.10/);
  }
});

test('the schema has a hash key for every scalar and list (none shared)', () => {
  const seen = [];
  const walk = (node) => { for (const f of Object.values(node.fields)) { if (f.t === 'obj') walk(f); else seen.push(f.h); } };
  walk(SCHEMA);
  assert.equal(new Set(seen).size, seen.length);
  assert.ok(!seen.includes('v'));
});
