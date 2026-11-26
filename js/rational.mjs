// Exact rational arithmetic for the decimal inputs the schema allows. Engines use this only
// where a comparison or ceiling must be exact; displayed values remain ordinary numbers.
// BigInt keeps the operations free of binary floating-point representation error.

function gcd(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y) [x, y] = [y, x % y];
  return x || 1n;
}

export function rational(n, d = 1n) {
  let num = BigInt(n);
  let den = BigInt(d);
  if (den === 0n) throw new RangeError('rational denominator is zero');
  if (den < 0n) { num = -num; den = -den; }
  const g = gcd(num, den);
  return Object.freeze({ n: num / g, d: den / g });
}

// Convert the decimal string JavaScript prints for a finite input number. Inputs come from the
// strict plain-decimal schema, so this is exact for user data such as 2.6 or 0.000451.
export function decimalRational(x) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  if (x === 0) return rational(0n);
  const sign = x < 0 ? -1n : 1n;
  const [mantissa, expText = '0'] = String(Math.abs(x)).split(/[eE]/);
  const [whole, frac = ''] = mantissa.split('.');
  const digits = `${whole}${frac}`.replace(/^0+(?=\d)/, '') || '0';
  const scale = BigInt(frac.length) - BigInt(expText);
  const n = sign * BigInt(digits);
  if (scale >= 0n) {
    if (scale <= 400n) return rational(n, 10n ** scale);
    return null;
  }
  const up = -scale;
  if (up <= 400n) return rational(n * (10n ** up), 1n);
  return null;
}

export const rZero = rational(0n);
export const rAdd = (a, b) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
export const rSub = (a, b) => rational(a.n * b.d - b.n * a.d, a.d * b.d);
export const rMul = (a, b) => rational(a.n * b.n, a.d * b.d);
export const rDiv = (a, b) => rational(a.n * b.d, a.d * b.n);
export const rCmp = (a, b) => {
  const v = a.n * b.d - b.n * a.d;
  return v < 0n ? -1 : v > 0n ? 1 : 0;
};
export const rNumber = (r) => Number(r.n) / Number(r.d);

// Smallest whole n with n * unit >= total. Both rationals must be positive when total is positive.
export function rCeilUnits(total, unit) {
  if (total.n <= 0n) return 0;
  if (unit.n <= 0n) return null;
  const num = total.n * unit.d;
  const den = total.d * unit.n;
  const q = (num + den - 1n) / den;
  if (q > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(q);
}
