// Strict number parsing and deterministic formatting shared by every engine, the URL hash, the
// screen, the CSV export and the print sheet. Nothing here depends on the browser locale, so the
// screen and the CSV always show the same rounded value.

// A plain decimal: optional minus, 1 to 7 integer digits, optional point and 1 to 4 fraction
// digits. No exponent, hex, Infinity, NaN, leading plus, comma, space or trailing junk.
const DECIMAL_RE = /^(-?)(\d{1,7})(?:\.(\d{1,4}))?$/;

// Parse a raw string under a rule { min, max, decimals, int }. Returns { ok, value } or
// { ok: false, code } where code is an i18n key.
export function parseDecimal(raw, rule = {}) {
  if (typeof raw !== 'string') return { ok: false, code: 'err.number' };
  const m = raw.match(DECIMAL_RE);
  if (!m) return { ok: false, code: 'err.number' };
  const decimals = rule.int ? 0 : (rule.decimals ?? 4);
  if (m[3] !== undefined && m[3].length > decimals) return { ok: false, code: rule.int ? 'err.integer' : 'err.decimals' };
  let value = Number(raw);
  if (!Number.isFinite(value)) return { ok: false, code: 'err.number' };
  if (Object.is(value, -0)) value = 0;
  if (rule.min !== undefined && value < rule.min) return { ok: false, code: 'err.range' };
  if (rule.max !== undefined && value > rule.max) return { ok: false, code: 'err.range' };
  return { ok: true, value };
}

// Round half away from zero to d decimals without binary drift. The decimal string JavaScript
// prints is rounded as a decimal, so 73.035 becomes 73.04 even though 73.035 * 100 is slightly
// below 7303.5 in binary floating point. Exponent input such as 1e-7 is exact too and becomes 0.
export function roundTo(x, d = 2) {
  if (!Number.isFinite(x) || !Number.isSafeInteger(d) || d < 0 || d > 12) return null;
  if (x === 0) return 0;
  const sign = x < 0 ? -1 : 1;
  const [mantissa, expText = '0'] = String(Math.abs(x)).split(/[eE]/);
  const [whole, frac = ''] = mantissa.split('.');
  const digits = `${whole}${frac}`.replace(/^0+(?=\d)/, '') || '0';
  const scale = BigInt(frac.length) - BigInt(expText) - BigInt(d);
  let units;
  if (scale <= 0n) {
    units = BigInt(digits) * (10n ** (-scale));
  } else {
    if (scale > 400n) return 0;
    const div = 10n ** scale;
    const q = BigInt(digits) / div;
    const r = BigInt(digits) % div;
    units = q + (r * 2n >= div ? 1n : 0n);
  }
  if (units === 0n) return 0;
  const text = units.toString().padStart(d + 1, '0');
  const body = d === 0 ? text : `${text.slice(0, -d)}.${text.slice(-d)}`;
  const out = sign * Number(body);
  return Object.is(out, -0) || out === 0 ? 0 : out;
}

// Whole-dollar values are never assumed: this is the exact cent rounding used by money output.
export function roundCents(x) {
  return roundTo(x, 2);
}

// Whole cents as an integer (half away from zero).
export function toCents(x) {
  const r = roundTo(x, 2);
  return r === null ? null : Math.round(r * 100);
}

// Plain decimal string with at most d decimals and trailing zeros removed. Never uses exponent
// notation (all values are bounded far below 1e21, where toFixed would switch).
export function plainDecimal(x, d = 4) {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new TypeError('plainDecimal needs a finite number');
  if (Math.abs(x) >= 1e15) throw new RangeError('plainDecimal value out of range');
  const r = roundTo(x, d);
  let s = r.toFixed(d);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s;
}

function group(intDigits) {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Fixed decimals with thousands grouping: 1234.5 -> "1,234.50". null stays null so the caller
// shows the translated n/a label instead of a fake zero.
export function fmtNum(x, d = 2) {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  const r = roundTo(x, d);
  const neg = r < 0;
  const [i, f] = Math.abs(r).toFixed(d).split('.');
  return `${neg ? '-' : ''}${group(i)}${f ? `.${f}` : ''}`;
}

export function fmtMoney(x) {
  const s = fmtNum(x, 2);
  if (s === null) return null;
  return s.startsWith('-') ? `-$${s.slice(1)}` : `$${s}`;
}

export function fmtPct(x, d = 1) {
  const s = fmtNum(x, d);
  return s === null ? null : `${s}%`;
}

// The plain machine value behind a formatted cell, used by the CSV so the CSV holds the same
// rounded number the screen shows: fmtMoney(1234.5) is "$1,234.50" and csvNumber is "1234.50".
export function csvNumber(x, d = 2) {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  const r = roundTo(x, d);
  return r.toFixed(d) === `-${(0).toFixed(d)}` ? (0).toFixed(d) : r.toFixed(d);
}

// Short money for chart ticks: $950, $12.5K, -$3.4M, $6.0B. Never exponent notation.
export function fmtMoneyShort(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  const a = Math.abs(x);
  const sign = x < 0 ? '-' : '';
  if (a >= 1e12) return `${sign}$${fmtNum(a / 1e12, 1)}T`;
  if (a >= 1e9) return `${sign}$${fmtNum(a / 1e9, 1)}B`;
  if (a >= 1e6) return `${sign}$${fmtNum(a / 1e6, 1)}M`;
  if (a >= 1e4) return `${sign}$${fmtNum(a / 1e3, 1)}K`;
  if (a >= 100 || Number.isInteger(a)) return `${sign}$${fmtNum(a, 0)}`;
  return fmtMoney(x);
}
