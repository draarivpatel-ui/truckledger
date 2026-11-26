import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal, plainDecimal, roundTo, roundCents, fmtMoney, fmtNum, fmtPct, csvNumber, toCents, fmtMoneyShort } from '../js/numbers.mjs';
import { serializeHash, parseHash, presetState, defaultState, isPresetData, cleanText, importScenario, exportScenario, ImportError, ROW_KEYS, ruleAt, cloneState, IMPORT_MAX_BYTES } from '../js/state.mjs';
import { PRESET_IDS, maxRangeBody, LIMITS } from '../js/presets.mjs';
import { neutralizeText, toCSV, parseCSV, buildReport, cellScreen, cellCsv, csvField, STRICT_NUMBER } from '../js/export.mjs';
import { makeT } from '../js/i18n.mjs';
import { runSelfTest } from '../js/selftest.mjs';

const maxState = (lang = 'en') => ({ lang, tab: 'menu', preset: 'taco', name: `${'W'.repeat(47)}\u{1F69A}`, ...maxRangeBody() });

// ---------- strict decimals ----------
test('strict decimal parser accepts plain decimals only', () => {
  for (const ok of ['0', '12', '12.5', '-3.25', '1000000', '0.0001']) assert.equal(parseDecimal(ok).ok, true, ok);
  for (const bad of ['1e7', '1E7', '1e-7', '0x10', '0b1', 'Infinity', '-Infinity', 'NaN', '12abc', '12.5.1', ' 12', '12 ', '+5', '1,5', '.5', '5.', '', '--1', '١٢', '12345678', '1.23456']) {
    assert.equal(parseDecimal(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseDecimal(12).ok, false);
});

test('strict decimal parser enforces range, decimals and whole numbers', () => {
  assert.equal(parseDecimal('101', { min: 0, max: 100 }).code, 'err.range');
  assert.equal(parseDecimal('-1', { min: 0, max: 100 }).code, 'err.range');
  assert.equal(parseDecimal('1.234', { decimals: 2 }).code, 'err.decimals');
  assert.equal(parseDecimal('2.5', { int: true }).code, 'err.integer');
  assert.equal(parseDecimal('-0').value, 0);
  assert.ok(!Object.is(parseDecimal('-0').value, -0));
});

test('rounding is half away from zero without binary drift', () => {
  assert.equal(roundTo(1.005, 2), 1.01);
  assert.equal(roundTo(-1.005, 2), -1.01);
  assert.equal(roundTo(2.675, 2), 2.68);
  assert.equal(roundCents(73.035), 73.04);
  assert.equal(roundCents(1e-7), 0);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(roundTo(-0.001, 2), 0);
  assert.equal(roundTo(Infinity, 2), null);
});

test('plain decimals never use exponent notation', () => {
  assert.equal(plainDecimal(1e-7, 4), '0');
  assert.equal(plainDecimal(123456789.5, 2), '123456789.5');
  assert.equal(plainDecimal(0.0001, 4), '0.0001');
  assert.equal(plainDecimal(-0.00001, 4), '0');
  assert.equal(plainDecimal(2.6, 2), '2.6');
  assert.throws(() => plainDecimal(NaN));
  assert.throws(() => plainDecimal(Infinity));
});

test('money, number and percent formatting is locale-free and keeps n/a as null', () => {
  assert.equal(fmtMoney(1234.5), '$1,234.50');
  assert.equal(fmtMoney(-0.004), '$0.00');
  assert.equal(fmtMoney(-12.5), '-$12.50');
  assert.equal(fmtNum(1234567.891, 1), '1,234,567.9');
  assert.equal(fmtPct(31.25), '31.3%');
  assert.equal(fmtMoney(null), null);
  assert.equal(fmtMoney(Infinity), null);
  assert.equal(csvNumber(-0.001, 2), '0.00');
  assert.equal(csvNumber(1234.5, 2), '1234.50');
  assert.equal(fmtMoneyShort(-6e9), '-$6.0B');
  assert.equal(fmtMoneyShort(12500), '$12.5K');
});

// ---------- URL hash ----------
test('hash starts with v=1 and round-trips every preset in both languages exactly', () => {
  for (const id of PRESET_IDS) for (const lang of ['en', 'es']) {
    const s = presetState(id, lang);
    const h = serializeHash(s);
    assert.ok(h.startsWith('#v=1&'));
    const back = parseHash(h);
    assert.equal(back.fromHash, true);
    assert.deepEqual(back.state, s);
    assert.equal(serializeHash(back.state), h);
  }
});

test('hash round-trips the max-range case with full lists and 48-character emoji labels', () => {
  const s = maxState('es');
  const h = serializeHash(s);
  assert.deepEqual(parseHash(h).state, s);
  assert.equal(parseHash(h).state.menu.items.length, LIMITS.items);
  assert.ok(!/=-?\d+(\.\d+)?e[-+]?\d/i.test(h), 'no exponent notation in the hash');
});

test('labels with separators and emoji cannot break the hash structure', () => {
  const s = defaultState();
  s.menu.items[0].label = 'A;B,C|D:E&F=G#H%\u{1F32E}';
  s.menu.items[0].key = '';
  const back = parseHash(serializeHash(s)).state;
  assert.equal(back.menu.items[0].label, 'A;B,C|D:E&F=G#H%\u{1F32E}');
  assert.equal(back.menu.items.length, s.menu.items.length);
});

test('a hash without v=1 is ignored; bad values keep the preset value', () => {
  assert.equal(parseHash('#p=bbq').fromHash, false);
  assert.equal(parseHash('#p=bbq').state.preset, 'taco');
  const h = serializeHash(presetState('bbq')).replace('&cp=2.9&', '&cp=1e7&').replace('&dy=20&', '&dy=0x10&').replace('&sc=1500&', '&sc=Infinity&');
  const s = parseHash(h).state;
  assert.equal(s.menu.cardPct, 2.9);
  assert.equal(s.shift.days, 20);
  assert.equal(s.shift.startCash, 1500);
});

test('a hash list with a bad record or too many rows keeps the preset list', () => {
  const good = serializeHash(presetState('coffee'));
  const shBad = good.replace(/&sh=[^&]*/, '&sh=normal,100;bogus,50');
  assert.deepEqual(parseHash(shBad).state.shift.shifts, presetState('coffee').shift.shifts);
  const many = good.replace(/&sh=[^&]*/, `&sh=${Array(LIMITS.shifts + 1).fill('normal,100').join(';')}`);
  assert.deepEqual(parseHash(many).state.shift.shifts, presetState('coffee').shift.shifts);
  const empty = good.replace(/&sh=[^&]*/, '&sh=');
  assert.deepEqual(parseHash(empty).state.shift.shifts, []);
});

test('a hash cannot point a row at an arbitrary UI string key', () => {
  const h = serializeHash(defaultState()).replace('it.bkTaco', 'disclaimer');
  assert.equal(parseHash(h).state.menu.items[0].key, 'it.bkTaco');
  assert.ok(ROW_KEYS.has('it.bkTaco') && !ROW_KEYS.has('disclaimer'));
});

test('malformed percent-encoding in a label is ignored instead of throwing', () => {
  const h = serializeHash(defaultState()).replace('&nm=&', '&nm=%E0%A4%A&');
  assert.doesNotThrow(() => parseHash(h));
  assert.equal(parseHash(h).state.name, '');
});

test('text is cut by code point so an emoji is never split, and lone surrogates are replaced', () => {
  const s = cleanText(`${'y'.repeat(47)}\u{1F69A}\u{1F69A}`);
  assert.equal(Array.from(s).length, 48);
  assert.ok(s.endsWith('\u{1F69A}'));
  assert.equal(cleanText('a\ud800b'), 'a�b');
  assert.equal(cleanText('a\u0007b\u0085c'), 'abc');
  assert.doesNotThrow(() => encodeURIComponent(cleanText('\udc00')));
});

test('ruleAt finds nested rules and refuses unknown paths', () => {
  assert.equal(ruleAt('menu.items.3.ingredients.2.qty').max, 50);
  assert.equal(ruleAt('shift.days').t, 'int');
  assert.equal(ruleAt('menu.__proto__'), null);
  assert.equal(ruleAt('menu.items.x'), null);
});

test('provenance: a preset is synthetic until any value changes; language and tab do not count', () => {
  const s = presetState('grilled', 'es');
  s.tab = 'safety';
  assert.equal(isPresetData(s), true);
  const edited = cloneState(s);
  edited.menu.items[1].price = 12.01;
  assert.equal(isPresetData(edited), false);
  const renamed = cloneState(s);
  renamed.name = 'Mi camión';
  assert.equal(isPresetData(renamed), false);
  const forged = parseHash(serializeHash(edited)).state;
  assert.equal(isPresetData(forged), false, 'a hash cannot claim synthetic data it does not match');
});

test('blank safety measurements round-trip as empty hash fields, and old cook rows gain null reheat fields', () => {
  const s = defaultState();
  s.safety.holding[0].temp = null;
  s.safety.cooling[0].m70 = null;
  s.safety.cook[0].temp = null;
  const back = parseHash(serializeHash(s)).state;
  assert.equal(back.safety.holding[0].temp, null);
  assert.equal(back.safety.cooling[0].m70, null);
  assert.equal(back.safety.cook[0].temp, null);
  const h = serializeHash(s);
  const cookField = h.match(/&ck=([^&]*)/)[1];
  const oldRows = cookField.split(';').map((row) => row.split(',').slice(0, 4).join(',')).join(';');
  const oldHash = h.replace(/&ck=[^&]*/, `&ck=${oldRows}`);
  const migrated = parseHash(oldHash).state.safety.cook;
  assert.ok(migrated.every((r) => r.holdSec === null && r.reheatMin === null));
});

// ---------- JSON scenario ----------
const expectImport = (text, code) => assert.throws(() => importScenario(text), (e) => e instanceof ImportError && e.code === code, code);
const wrap = (state) => JSON.stringify({ format: 'truckledger-scenario', version: 1, state });

test('JSON export then import returns the same state for every preset and the max-range case', () => {
  for (const id of PRESET_IDS) assert.deepEqual(importScenario(exportScenario(presetState(id, 'es'))), presetState(id, 'es'));
  assert.deepEqual(importScenario(exportScenario(maxState())), maxState());
});

test('JSON import refuses __proto__, constructor and prototype at any depth without polluting', () => {
  expectImport('{"__proto__":{"polluted":1}}', 'imp.forbiddenKey');
  expectImport('{"format":"truckledger-scenario","version":1,"state":{"menu":{"constructor":{"prototype":{"x":1}}}}}', 'imp.forbiddenKey');
  const s = presetState('taco');
  const text = wrap(s).replace('"cardFixed":0.1', '"cardFixed":0.1,"__proto__":{"polluted":true}');
  expectImport(text, 'imp.forbiddenKey');
  assert.equal(({}).polluted, undefined);
});

test('JSON import refuses non-finite numbers, wrong types, extra decimals, range and unknown keys', () => {
  const s = presetState('taco');
  expectImport(wrap(s).replace('"cardPct":2.6', '"cardPct":1e400'), 'imp.type');
  expectImport(wrap(s).replace('"cardPct":2.6', '"cardPct":"2.6"'), 'imp.type');
  expectImport(wrap(s).replace('"cardPct":2.6', '"cardPct":2.666'), 'imp.decimals');
  expectImport(wrap(s).replace('"cardPct":2.6', '"cardPct":101'), 'imp.range');
  expectImport(wrap(s).replace('"days":22', '"days":22.5'), 'imp.decimals');
  expectImport(wrap(s).replace('"cardPct":2.6', '"cardPct":2.6,"extra":1'), 'imp.unknownKey');
  expectImport(wrap(s).replace('"stressPrep":"single"', '"stressPrep":"magic"'), 'imp.value');
  expectImport(wrap(s).replace('"classK":true', '"classK":"yes"'), 'imp.type');
  expectImport(wrap(s).replace('"key":"it.bkTaco"', '"key":"disclaimer"'), 'imp.value');
  const noTab = { ...s }; delete noTab.tab;
  expectImport(wrap(noTab), 'imp.missingKey');
  const long = cloneState(s); long.name = 'x'.repeat(49);
  expectImport(wrap(long), 'imp.tooLong');
  const many = cloneState(s); many.shift.shifts = Array(LIMITS.shifts + 1).fill({ kind: 'normal', pct: 100 });
  expectImport(wrap(many), 'imp.tooMany');
});

test('JSON import refuses bad envelopes, bad JSON and oversized files', () => {
  expectImport('not json', 'imp.json');
  expectImport('[]', 'imp.format');
  expectImport('{"format":"other","version":1,"state":{}}', 'imp.format');
  expectImport('{"format":"truckledger-scenario","version":2,"state":{}}', 'imp.version');
  expectImport(`"${'x'.repeat(IMPORT_MAX_BYTES)}"`, 'imp.size');
  expectImport('{"format":"truckledger-scenario","version":1,"state":[]}', 'imp.type');
});

test('JSON import keeps a 48-character emoji name intact', () => {
  const s = presetState('coffee');
  s.name = `${'x'.repeat(47)}\u{1F69A}`;
  assert.equal(importScenario(wrap(s)).name, s.name);
});

// ---------- CSV ----------
test('CSV neutralizer prefixes risky leading characters, including behind invisible characters', () => {
  const risky = ['=1+1', '+1', '-1+1', '@SUM(A1)', '\t=1', '\r=1', '\n=1', ' =1', '  -2+1', '\u00a0=1', '\u200b=1', '\u200d+1', '\ufeff=1', '\u2060@x', '\u202e=1', '＝1+1', '＋SUM(A1)', '＋1', '－1+1', '＠1', '  -12.50'];
  for (const s of risky) assert.ok(neutralizeText(s).startsWith("'"), JSON.stringify(s));
  for (const s of ['Tacos', '12 tacos', 'n/a', 'Café =', '\u{1F32E} taco', '-12.50']) assert.equal(neutralizeText(s), s);
});

test('CSV fields: numbers bare only when strictly numeric, text always quoted and escaped', () => {
  assert.equal(csvField({ number: '-12.50' }), '-12.50');
  assert.throws(() => csvField({ number: '-1+1' }));
  assert.equal(csvField({ text: 'say "hi", ok' }), '"say ""hi"", ok"');
  assert.equal(csvField({ text: '=HYPERLINK("x")' }), `"'=HYPERLINK(""x"")"`);
  assert.ok(STRICT_NUMBER.test('0.00') && !STRICT_NUMBER.test('1e7'));
});

test('CSV holds the same rounded numbers the screen shows, and n/a where the screen shows n/a', () => {
  for (const lang of ['en', 'es']) {
    const t = makeT(lang);
    for (const s of [...PRESET_IDS.map((id) => presetState(id, lang)), maxState(lang)]) {
      const report = buildReport(s, t);
      for (const sec of report.sections) for (const row of sec.rows) for (const cell of row) {
        const screen = cellScreen(cell, t);
        const csv = cellCsv(cell, t);
        if (csv.text !== undefined) assert.equal(csv.text, screen);
        else assert.equal(csv.number, screen.replace(/[$,%]/g, '').replace(/^-\$/, '-'), `${screen} vs ${csv.number}`);
      }
    }
  }
});

test('CSV of the max-range case has n/a cells and no Infinity, NaN or exponent', () => {
  const t = makeT('en');
  const csv = toCSV(maxState(), t);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(!/Infinity|NaN/.test(csv));
  assert.ok(!/\d[eE][-+]?\d/.test(csv.replace(/"[^"]*"/g, '')));
  const rows = parseCSV(csv);
  assert.ok(rows.some((r) => r.some((c) => c.v === 'n/a')));
  for (const r of rows) for (const c of r) if (!c.q && c.v !== '') assert.ok(STRICT_NUMBER.test(c.v), c.v);
});

test('a hostile item name is neutralized in the CSV', () => {
  const s = defaultState();
  s.menu.items[0].key = '';
  s.menu.items[0].label = '​=HYPERLINK("http://evil.example")';
  const rows = parseCSV(toCSV(s, makeT('en')));
  const cell = rows.flat().find((c) => c.v.includes('HYPERLINK'));
  assert.ok(cell.v.startsWith("'"));
  assert.equal(cell.q, true);
});

test('Spanish CSV uses Spanish labels and n/d', () => {
  const csv = toCSV(maxState('es'), makeT('es'));
  assert.ok(csv.includes('"Economía del menú"'));
  assert.ok(csv.includes('"n/d"'));
  assert.ok(!csv.includes('"Menu economics"'));
});

test('CSV source line says synthetic only for untouched preset data', () => {
  const t = makeT('en');
  assert.ok(toCSV(presetState('bbq'), t).includes(t('foot.synthetic')));
  const s = presetState('bbq'); s.shift.wage = 18;
  const csv = toCSV(s, t);
  assert.ok(csv.includes(t('foot.user')) && !csv.includes(t('foot.synthetic')));
});

test('the in-page self-test passes every check', () => {
  const r = runSelfTest();
  assert.ok(r.length >= 15);
  assert.deepEqual(r.filter((x) => !x.ok), []);
});
