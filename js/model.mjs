// One analysis of the whole state, shared by the screen, the CSV export, the print sheet and the
// self-test, so all four always show the same numbers.
import { analyzeShift, stressTest } from './economics-engine.mjs';
import { analyzeWaste, spoilageAt } from './waste-engine.mjs';
import { analyzeSafety } from './safety-engine.mjs';
import { isPresetData } from './state.mjs';

export function analyzeAll(state) {
  const shift = analyzeShift(state.menu, state.shift);
  const stress = stressTest(state.menu, state.shift, (pct) => spoilageAt(state.waste, state.shift.stressPrep, pct));
  const waste = analyzeWaste(state.waste);
  const safety = analyzeSafety(state.safety);
  return { shift, menu: shift.menu, stress, waste, safety, synthetic: isPresetData(state) };
}

// Display name for a row: the user's own label, else the translated preset key, else "Item 3".
export function rowName(row, t, fallbackKey, index) {
  if (row.label) return row.label;
  if (row.key) return t(row.key);
  return t(fallbackKey, { n: index + 1 });
}
