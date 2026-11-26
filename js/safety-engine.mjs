// Mobile food unit safety checks against FDA Food Code 2022 baselines. Every threshold is a named
// constant with its section, and every comparison is done in integers (tenths of a degree,
// whole minutes, hundredths of a gallon) so a reading on the line is judged exactly.
//
// Educational planning tool. Local county and city health ordinances supersede these baselines,
// and passing here is not legal advice or an inspection result.

export const COLD_MAX_F = 41; // 3-501.16(A)(2): cold holding at 41 F or less
export const HOT_MIN_F = 135; // 3-501.16(A)(1): hot holding at 135 F or above
export const COOL_STAGE1_MIN = 120; // 3-501.14(A)(1): 135 F to 70 F within 2 hours
export const COOL_TOTAL_MIN = 360; // 3-501.14(A)(2): 135 F to 41 F within a total of 6 hours
export const TANK_RATIO_PCT = 115; // 5-401.11(A): waste tank sized 15 percent larger than the water supply tank

// 3-401.11(A) cooking and 3-403.11(A) reheating for hot holding.
export const COOK_RULES = Object.freeze({
  poultry: { minF: 165, section: '3-401.11(A)(3)', hold: '<1 s' },
  ground: { minF: 155, section: '3-401.11(A)(2)', hold: '17 s' },
  intact: { minF: 145, section: '3-401.11(A)(1)', hold: '15 s' },
  reheat: { minF: 165, section: '3-403.11(A)', hold: '15 s' }
});
export const COOK_CATS = Object.freeze(Object.keys(COOK_RULES));

// 5-202.12(A): the 2022 edition requires a handwashing sink to supply water of at least 85 F
// (29.4 C). Earlier editions and many state codes still require 100 F, so the stricter local rule
// can be chosen instead.
export const HANDWASH_RULES = Object.freeze({ fda2022: 85, local100: 100 });
export const HANDWASH_IDS = Object.freeze(Object.keys(HANDWASH_RULES));

export const HOLD_MODES = Object.freeze(['cold', 'hot']);

const tenths = (f) => Math.round(f * 10);

export function inDangerZone(tempF) {
  const t = tenths(tempF);
  return t > COLD_MAX_F * 10 && t < HOT_MIN_F * 10;
}

export function checkHolding(r) {
  const t = tenths(r.temp);
  const pass = r.mode === 'cold' ? t <= COLD_MAX_F * 10 : t >= HOT_MIN_F * 10;
  return { pass, danger: inDangerZone(r.temp), limit: r.mode === 'cold' ? COLD_MAX_F : HOT_MIN_F, section: '3-501.16' };
}

// Two-stage cooling from 135 F. m70 and m41 are minutes after the food passed 135 F.
// Stage 1 fails when 70 F took longer than 120 minutes. Stage 2 fails when 41 F took longer than
// 360 minutes in total: the second stage gets whatever is left of the 6 hours (at least 4 hours),
// which is how 3-501.14(A)(2) is written. A log where 41 F comes before 70 F is invalid.
export function checkCooling(r) {
  if (r.m41 < r.m70) return { valid: false, stage1: null, stage2: null, violation: 'invalid', stage2Allowance: null, section: '3-501.14' };
  const stage1 = r.m70 <= COOL_STAGE1_MIN;
  const stage2 = r.m41 <= COOL_TOTAL_MIN;
  const violation = !stage1 && !stage2 ? 'both' : !stage1 ? 'stage1' : !stage2 ? 'stage2' : null;
  return {
    valid: true,
    stage1,
    stage2,
    violation,
    stage2Minutes: r.m41 - r.m70,
    stage2Allowance: Math.max(0, COOL_TOTAL_MIN - r.m70),
    section: '3-501.14'
  };
}

export function checkCook(r) {
  const rule = COOK_RULES[r.cat];
  if (!rule) return { pass: false, limit: null, section: null };
  return { pass: tenths(r.temp) >= rule.minF * 10, limit: rule.minF, section: rule.section, hold: rule.hold };
}

// Hundredths of a gallon: grey * 100 >= fresh * 115, so a 40 gal supply needs exactly 46.00 gal.
export function checkTanks(fresh, grey) {
  const f = Math.round(fresh * 100);
  const g = Math.round(grey * 100);
  if (f <= 0) return { valid: false, pass: false, required: null, section: '5-401.11' };
  const requiredHundredths = Math.ceil((f * TANK_RATIO_PCT) / 100);
  return {
    valid: true,
    pass: g * 100 >= f * TANK_RATIO_PCT,
    required: requiredHundredths / 100,
    ratioPct: (g / f) * 100,
    section: '5-401.11'
  };
}

export function checkHandwash(tempF, rule) {
  const min = HANDWASH_RULES[rule] ?? HANDWASH_RULES.fda2022;
  return { pass: tenths(tempF) >= min * 10, limit: min, section: '5-202.12' };
}

// Pre-shift readiness. Each item names its real basis (shown through the i18n key basis.<id>): a
// Food Code 2022 section where one exists, the fire code where the Food Code is silent (NFPA 10
// and 96 and IFC 906.4 for extinguishers, NFPA 58 for LP-gas), and local ordinance otherwise.
export const CHECKLIST = Object.freeze([
  { id: 'permit', basis: '8-304.11(A)' },
  { id: 'commissary', basis: 'local' },
  { id: 'cfpm', basis: '2-102.12' },
  { id: 'thermo', basis: '4-302.12' },
  { id: 'soap', basis: '6-301.11, 6-301.12' },
  { id: 'classK', basis: 'NFPA 10, NFPA 96, IFC 906.4' },
  { id: 'abc', basis: 'NFPA 10' },
  { id: 'propane', basis: 'NFPA 58' }
]);
export const CHECK_IDS = Object.freeze(CHECKLIST.map((c) => c.id));

export function analyzeSafety(s) {
  const holding = s.holding.map(checkHolding);
  const cooling = s.cooling.map(checkCooling);
  const cook = s.cook.map(checkCook);
  const tanks = checkTanks(s.fresh, s.grey);
  const handwash = checkHandwash(s.handwash, s.handwashRule);
  const missing = CHECK_IDS.filter((id) => !s.checks[id]);
  const fails = holding.filter((h) => !h.pass).length
    + cooling.filter((c) => c.violation !== null).length
    + cook.filter((c) => !c.pass).length
    + (tanks.pass ? 0 : 1)
    + (handwash.pass ? 0 : 1)
    + missing.length;
  return { holding, cooling, cook, tanks, handwash, missing, fails, ready: fails === 0 };
}
