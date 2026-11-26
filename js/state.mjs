// App state: one schema drives the URL hash (lenient: a bad value keeps the preset's value), the
// JSON scenario import (strict: anything unexpected is refused with a reason) and the provenance
// check that decides whether the print footer may say "synthetic illustrative preset".
import { parseDecimal, plainDecimal, roundTo } from './numbers.mjs';
import { PRESET_IDS, UNITS, SHIFT_KINDS, STRESS_PREP, TABS, LIMITS, presetBody } from './presets.mjs';
import { WASTE_CATS } from './waste-engine.mjs';
import { COOK_CATS, HANDWASH_IDS, HOLD_MODES, CHECK_IDS } from './safety-engine.mjs';

export const LANGS = Object.freeze(['en', 'es']);
export const TEXT_MAX = 48;
export const HASH_VERSION = '1';
export const FORBIDDEN_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);

// Every i18n key a preset row may carry. A key outside this set is refused, so a crafted link or
// file can never point a row at an arbitrary UI string.
export const ROW_KEYS = (() => {
  const set = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'key' && x) set.add(x); else walk(x); }
  };
  PRESET_IDS.forEach((id) => walk(presetBody(id)));
  return Object.freeze(set);
})();

// ---------- schema ----------
const num = (h, min, max, d, opts = {}) => ({ t: 'num', h, min, max, d, ...opts });
const int = (h, min, max, opts = {}) => ({ t: 'int', h, min, max, ...opts });
const en = (h, values) => ({ t: 'enum', h, values });
const bool = (h) => ({ t: 'bool', h });
const text = (h) => ({ t: 'text', h });
const key = (h) => ({ t: 'key', h });
const obj = (fields) => ({ t: 'obj', fields });
const list = (h, max, of) => ({ t: 'list', h, max, of });

const INGREDIENT = obj({ key: key(), label: text(), cost: num(0, 0, 1000, 4), unit: en(0, UNITS), qty: num(0, 0, 50, 3), yieldPct: num(0, 5, 100, 1) });

export const SCHEMA = obj({
  lang: en('lang', LANGS),
  tab: en('tab', TABS),
  preset: en('p', PRESET_IDS),
  name: text('nm'),
  menu: obj({
    cardPct: num('cp', 0, 100, 2),
    cardFixed: num('cf', 0, 5, 2),
    cardShare: num('cs', 0, 100, 1),
    itemsPerOrder: num('ipo', 1, 10, 2),
    target: num('fct', 1, 100, 1),
    items: list('mi', LIMITS.items, obj({ key: key(), label: text(), price: num(0, 0, 1000, 2), pack: num(0, 0, 100, 2), units: int(0, 0, 10000), ingredients: list(0, LIMITS.ingredients, INGREDIENT) }))
  }),
  shift: obj({
    commissary: num('cm', 0, 100000, 2),
    days: int('dy', 1, 31),
    propane: num('pr', 0, 100000, 2),
    generator: num('gn', 0, 100000, 2),
    permit: num('pf', 0, 100000, 2),
    crewHours: num('ch', 0, 240, 2),
    wage: num('wg', 0, 500, 2),
    other: num('ot', 0, 100000, 2),
    startCash: num('sc', -100000, 1000000, 2),
    stressPrep: en('sp', STRESS_PREP),
    shifts: list('sh', LIMITS.shifts, obj({ kind: en(0, SHIFT_KINDS), pct: int(0, 0, 500) }))
  }),
  waste: obj({
    shiftHours: num('wh', 0.5, 24, 2),
    buffer: num('wb', 0, 100, 1),
    wave1: int('w1', 10, 90),
    demand: int('wd', 0, 500),
    lines: list('wl', LIMITS.lines, obj({ key: key(), label: text(), servings: int(0, 0, 10000), portionOz: num(0, 0, 64, 2), costPerLb: num(0, 0, 1000, 2), holdHours: num(0, 0.25, 168, 2), cat: en(0, WASTE_CATS) }))
  }),
  safety: obj({
    holding: list('hd', LIMITS.holding, obj({ key: key(), label: text(), mode: en(0, HOLD_MODES), temp: num(0, -40, 250, 1, { nullable: true }) })),
    cooling: list('cl', LIMITS.cooling, obj({ key: key(), label: text(), m70: int(0, 0, 1440, { nullable: true }), m41: int(0, 0, 1440, { nullable: true }) })),
    cook: list('ck', LIMITS.cook, obj({ key: key(), label: text(), cat: en(0, COOK_CATS), temp: num(0, -40, 500, 1, { nullable: true }), holdSec: int(0, 0, 3600, { nullable: true, fillIfMissing: true }), reheatMin: int(0, 0, 1440, { nullable: true, fillIfMissing: true }) })),
    fresh: num('fw', 0, 1000, 2, { nullable: true }),
    grey: num('gw', 0, 1000, 2, { nullable: true }),
    handwash: num('hw', 32, 212, 1, { nullable: true }),
    handwashRule: en('hr', HANDWASH_IDS),
    checks: obj(Object.fromEntries(CHECK_IDS.map((id) => [id, bool(`k${id}`)])))
  })
});

// Rule for one field by dotted path ("menu.items.0.price" -> the price rule), for the UI.
export function ruleAt(path) {
  let node = SCHEMA;
  for (const part of path.split('.')) {
    if (node.t === 'list' && /^\d+$/.test(part)) node = node.of;
    else if (node.t === 'obj' && Object.prototype.hasOwnProperty.call(node.fields, part)) node = node.fields[part];
    else return null;
  }
  return node;
}

export function numberRule(node) {
  if (node.t === 'int') return { min: node.min, max: node.max, int: true };
  return { min: node.min, max: node.max, decimals: node.d };
}

// ---------- defaults ----------
export function presetState(id = 'taco', lang = 'en') {
  return { lang, tab: 'menu', preset: id, name: '', ...presetBody(id) };
}
export function defaultState() { return presetState('taco', 'en'); }

// Replace lone surrogates so encodeURIComponent can never throw, drop control characters, then cut
// by code points so an emoji is never split in half.
export function cleanText(s, max = TEXT_MAX) {
  const str = String(s ?? '');
  const wf = typeof str.toWellFormed === 'function' ? str.toWellFormed() : str.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�');
  return Array.from(wf.replace(/[\u0000-\u001f\u007f-\u009f]/g, '')).slice(0, max).join('');
}

// ---------- URL hash ----------
// Separators: ";" between rows, "," between fields, "|" between ingredients and ":" inside an
// ingredient. encodeURIComponent escapes all four, so a label can never break the structure.
const SEP = [[';', ','], ['|', ':']];

function encScalar(node, v) {
  switch (node.t) {
    case 'num': return v === null && node.nullable ? '' : plainDecimal(v, node.d);
    case 'int': return v === null && node.nullable ? '' : String(v);
    case 'bool': return v ? '1' : '0';
    case 'text': return encodeURIComponent(cleanText(v));
    case 'key': return encodeURIComponent(v);
    default: return String(v);
  }
}

function decScalar(node, raw) {
  switch (node.t) {
    case 'num':
    case 'int': {
      if (raw === '' && node.nullable) return null;
      const r = parseDecimal(raw, numberRule(node));
      return r.ok ? r.value : undefined;
    }
    case 'enum': return node.values.includes(raw) ? raw : undefined;
    case 'bool': return raw === '1' ? true : raw === '0' ? false : undefined;
    case 'text': try { return cleanText(decodeURIComponent(raw)); } catch { return undefined; }
    case 'key': { let k; try { k = decodeURIComponent(raw); } catch { return undefined; } return k === '' || ROW_KEYS.has(k) ? k : undefined; }
    default: return undefined;
  }
}

function encList(node, rows, depth) {
  const [rowSep, fieldSep] = SEP[depth];
  return rows.map((row) => Object.entries(node.of.fields).map(([k, f]) => (f.t === 'list' ? encList(f, row[k], depth + 1) : encScalar(f, row[k]))).join(fieldSep)).join(rowSep);
}

function decList(node, raw, depth) {
  const [rowSep, fieldSep] = SEP[depth];
  if (raw === '') return [];
  const parts = raw.split(rowSep);
  if (parts.length > node.max) return undefined;
  const fields = Object.entries(node.of.fields);
  const out = [];
  for (const part of parts) {
    const cells = part.split(fieldSep);
    // A nested list owns the rest of the row only when it is the last field.
    if (cells.length !== fields.length) {
      const missing = fields.slice(cells.length);
      if (cells.length > fields.length || missing.some(([, f]) => !f.fillIfMissing)) return undefined;
      cells.push(...missing.map(() => ''));
    }
    const row = {};
    for (let i = 0; i < fields.length; i += 1) {
      const [k, f] = fields[i];
      const v = f.t === 'list' ? decList(f, cells[i], depth + 1) : decScalar(f, cells[i]);
      if (v === undefined) return undefined;
      row[k] = v;
    }
    out.push(row);
  }
  return out;
}

function eachHashField(node, visit, path = []) {
  for (const [k, f] of Object.entries(node.fields)) {
    if (f.t === 'obj') eachHashField(f, visit, [...path, k]);
    else visit(f, [...path, k]);
  }
}

const getIn = (o, path) => path.reduce((a, k) => a[k], o);
const setIn = (o, path, v) => { const last = path[path.length - 1]; path.slice(0, -1).reduce((a, k) => a[k], o)[last] = v; };

export function serializeHash(state) {
  const parts = [`v=${HASH_VERSION}`];
  eachHashField(SCHEMA, (f, path) => {
    const v = getIn(state, path);
    parts.push(`${f.h}=${f.t === 'list' ? encList(f, v, 0) : encScalar(f, v)}`);
  });
  return `#${parts.join('&')}`;
}

// Lenient: a hash without v=1 is ignored; unknown keys are ignored; a bad value keeps the value
// of the preset the hash names (or the default preset).
export function parseHash(hash) {
  const textIn = String(hash || '').replace(/^#/, '');
  const map = new Map();
  for (const pair of textIn.split('&')) {
    const i = pair.indexOf('=');
    if (i <= 0) continue;
    const k = pair.slice(0, i);
    if (!map.has(k)) map.set(k, pair.slice(i + 1));
  }
  if (map.get('v') !== HASH_VERSION) return { state: defaultState(), fromHash: false };
  const preset = PRESET_IDS.includes(map.get('p')) ? map.get('p') : 'taco';
  const state = presetState(preset);
  eachHashField(SCHEMA, (f, path) => {
    if (!map.has(f.h)) return;
    const raw = map.get(f.h);
    const v = f.t === 'list' ? decList(f, raw, 0) : decScalar(f, raw);
    if (v !== undefined) setIn(state, path, v);
  });
  return { state, fromHash: true };
}

// The body is everything that is shift data (not the language or the open tab).
export function bodyHash(state) {
  const s = { ...state, lang: 'en', tab: 'menu' };
  return serializeHash(s);
}

// True only when the data is exactly the named preset (deep equality on the canonical encoding).
export function isPresetData(state) {
  return bodyHash(state) === bodyHash(presetState(state.preset));
}

export function cloneState(state) { return JSON.parse(JSON.stringify(state)); }

// ---------- JSON scenario ----------
export const SCENARIO_FORMAT = 'truckledger-scenario';
export const SCENARIO_VERSION = 1;
export const IMPORT_MAX_BYTES = 262144;

export class ImportError extends Error {
  constructor(code, detail = '') { super(`${code}${detail ? `: ${detail}` : ''}`); this.code = code; this.detail = detail; }
}

const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype;

function validateNode(node, v, path) {
  const where = path.join('.') || 'state';
  switch (node.t) {
    case 'obj': {
      if (!isPlain(v)) throw new ImportError('imp.type', where);
      for (const k of Object.keys(v)) if (!Object.prototype.hasOwnProperty.call(node.fields, k)) throw new ImportError('imp.unknownKey', [...path, k].join('.'));
      const out = {};
      for (const [k, f] of Object.entries(node.fields)) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) {
          if (f.fillIfMissing) { out[k] = null; continue; }
          throw new ImportError('imp.missingKey', [...path, k].join('.'));
        }
        out[k] = validateNode(f, v[k], [...path, k]);
      }
      return out;
    }
    case 'list':
      if (!Array.isArray(v)) throw new ImportError('imp.type', where);
      if (v.length > node.max) throw new ImportError('imp.tooMany', where);
      return v.map((x, i) => validateNode(node.of, x, [...path, String(i)]));
    case 'num':
    case 'int':
      if (v === null && node.nullable) return null;
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new ImportError('imp.type', where);
      if (node.t === 'int' ? !Number.isInteger(v) : roundTo(v, node.d) !== v) throw new ImportError('imp.decimals', where);
      if (v < node.min || v > node.max) throw new ImportError('imp.range', where);
      return Object.is(v, -0) ? 0 : v;
    case 'enum':
      if (typeof v !== 'string' || !node.values.includes(v)) throw new ImportError('imp.value', where);
      return v;
    case 'bool':
      if (typeof v !== 'boolean') throw new ImportError('imp.type', where);
      return v;
    case 'text':
      if (typeof v !== 'string') throw new ImportError('imp.type', where);
      if (Array.from(v).length > TEXT_MAX) throw new ImportError('imp.tooLong', where);
      return cleanText(v);
    case 'key':
      if (typeof v !== 'string' || (v !== '' && !ROW_KEYS.has(v))) throw new ImportError('imp.value', where);
      return v;
    default:
      throw new ImportError('imp.type', where);
  }
}

export function exportScenario(state) {
  const clean = validateNode(SCHEMA, cloneState(state), []);
  return `${JSON.stringify({ format: SCENARIO_FORMAT, version: SCENARIO_VERSION, state: clean }, null, 2)}\n`;
}

// Strict: refuses forbidden keys at any depth, unknown or missing keys, wrong types, non-finite
// numbers (JSON.parse turns 1e400 into Infinity), too many decimals, out-of-range values and
// lists longer than the app allows.
export function importScenario(textIn) {
  if (typeof textIn !== 'string') throw new ImportError('imp.json');
  if (new TextEncoder().encode(textIn).length > IMPORT_MAX_BYTES) throw new ImportError('imp.size');
  let data;
  try {
    data = JSON.parse(textIn, (k, v) => {
      if (FORBIDDEN_KEYS.includes(k)) throw new ImportError('imp.forbiddenKey', k);
      return v;
    });
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError('imp.json');
  }
  if (!isPlain(data)) throw new ImportError('imp.format');
  for (const k of Object.keys(data)) if (!['format', 'version', 'state'].includes(k)) throw new ImportError('imp.unknownKey', k);
  if (data.format !== SCENARIO_FORMAT) throw new ImportError('imp.format');
  if (data.version !== SCENARIO_VERSION) throw new ImportError('imp.version');
  return validateNode(SCHEMA, data.state, []);
}
