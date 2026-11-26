// Four synthetic, illustrative presets. Every number is a made-up but plausible planning value for
// teaching the workbench; none is measured data from a real business. Names are i18n keys (the
// "key" field), so switching language translates them, and deleting a row never leaves a mix of
// English and Spanish behind. A row the user renames gets a "label" and an empty key.

export const PRESET_IDS = Object.freeze(['taco', 'grilled', 'coffee', 'bbq']);
export const UNITS = Object.freeze(['lb', 'oz', 'kg', 'g', 'each', 'gal', 'qt', 'floz']);
export const SHIFT_KINDS = Object.freeze(['rain', 'slow', 'normal', 'busy', 'event']);
export const STRESS_PREP = Object.freeze(['single', 'twoWave', 'none']);
export const TABS = Object.freeze(['menu', 'shift', 'waste', 'safety']);

export const LIMITS = Object.freeze({ items: 8, ingredients: 6, shifts: 10, lines: 6, holding: 8, cooling: 4, cook: 6 });

const ing = (key, cost, unit, qty, yieldPct = 100) => ({ key, label: '', cost, unit, qty, yieldPct });
const item = (key, price, pack, units, ingredients) => ({ key, label: '', price, pack, units, ingredients });
const shiftRow = (kind, pct) => ({ kind, pct });
const line = (key, servings, portionOz, costPerLb, holdHours, cat) => ({ key, label: '', servings, portionOz, costPerLb, holdHours, cat });
const hold = (key, mode, temp) => ({ key, label: '', mode, temp });
const cool = (key, m70, m41) => ({ key, label: '', m70, m41 });
const cook = (key, cat, temp, holdSec = null, reheatMin = null) => ({ key, label: '', cat, temp, holdSec, reheatMin });
const checks = (over = {}) => ({ permit: true, commissary: true, cfpm: true, thermo: true, soap: true, classK: true, abc: true, propane: true, ...over });

const BUILDERS = {
  // 1. Breakfast and street tacos on a Houston weekday commuter route.
  taco: () => ({
    menu: {
      cardPct: 2.6, cardFixed: 0.1, cardShare: 85, itemsPerOrder: 2.2, target: 32,
      items: [
        item('it.bkTaco', 3.25, 0.12, 120, [ing('ig.flourTortilla', 0.16, 'each', 1), ing('ig.eggs', 0.3, 'each', 1.5), ing('ig.potato', 0.9, 'lb', 0.12, 85), ing('ig.cheddar', 4.2, 'lb', 0.06)]),
        item('it.baconTaco', 3.75, 0.12, 70, [ing('ig.flourTortilla', 0.16, 'each', 1), ing('ig.eggs', 0.3, 'each', 1.5), ing('ig.bacon', 6.5, 'lb', 0.07, 60)]),
        item('it.pastor', 9.5, 0.35, 85, [ing('ig.cornTortilla', 0.06, 'each', 6), ing('ig.porkShoulder', 2.79, 'lb', 0.33, 70), ing('ig.pineapple', 1.1, 'lb', 0.05, 55), ing('ig.onionCilantro', 1.5, 'lb', 0.06, 90), ing('ig.salsaVerde', 2, 'lb', 0.08)]),
        item('it.barbacoa', 11, 0.35, 30, [ing('ig.cornTortilla', 0.06, 'each', 6), ing('ig.beefCheek', 5.99, 'lb', 0.35, 55), ing('ig.onionCilantro', 1.5, 'lb', 0.06, 90), ing('ig.salsaRoja', 2, 'lb', 0.08)]),
        item('it.horchata', 3.5, 0.22, 60, [ing('ig.horchataBase', 3.2, 'gal', 0.125)]),
        item('it.elote', 4.5, 0.18, 25, [ing('ig.corn', 1.2, 'lb', 0.35, 95), ing('ig.cotijaCrema', 5, 'lb', 0.06)])
      ]
    },
    shift: {
      commissary: 900, days: 22, propane: 18, generator: 14, permit: 0, crewHours: 12, wage: 15, other: 25,
      startCash: 150, stressPrep: 'single',
      shifts: [shiftRow('normal', 100), shiftRow('rain', 35), shiftRow('slow', 70), shiftRow('normal', 100), shiftRow('busy', 130), shiftRow('busy', 140), shiftRow('slow', 60)]
    },
    waste: {
      shiftHours: 5, buffer: 15, wave1: 60, demand: 60,
      lines: [line('wl.pico', 140, 1.5, 1.8, 8, 'nonmeat'), line('wl.pastorMeat', 85, 4, 3.99, 6, 'meat'), line('wl.guac', 60, 1, 4.5, 4, 'nonmeat'), line('wl.bkPotato', 190, 2, 1.06, 4, 'nonmeat')]
    },
    safety: {
      holding: [hold('hl.salsaBar', 'cold', 39), hold('hl.pastorPan', 'hot', 148), hold('hl.eggMix', 'cold', 43), hold('hl.beans', 'hot', 141)],
      cooling: [cool('cl.pastorLeftover', 110, 330)],
      cook: [cook('ck.pastor', 'intact', 152, 15), cook('ck.eggs', 'intact', 147, 15), cook('ck.reheatBeans', 'reheat', 168, 15, 45)],
      fresh: 40, grey: 50, handwash: 102, handwashRule: 'fda2022',
      checks: checks()
    }
  }),
  // 2. Gourmet grilled cheese and soup at a weekend festival.
  grilled: () => ({
    menu: {
      cardPct: 2.6, cardFixed: 0.1, cardShare: 92, itemsPerOrder: 1.6, target: 32,
      items: [
        item('it.classicMelt', 9, 0.3, 140, [ing('ig.sourdough', 0.35, 'each', 2), ing('ig.cheddar', 4.2, 'lb', 0.19), ing('ig.butter', 4, 'lb', 0.04)]),
        item('it.baconJamMelt', 12, 0.3, 70, [ing('ig.sourdough', 0.35, 'each', 2), ing('ig.gruyere', 11.5, 'lb', 0.16), ing('ig.baconJam', 9, 'lb', 0.08), ing('ig.butter', 4, 'lb', 0.04)]),
        item('it.tomatoSoup', 5, 0.28, 90, [ing('ig.tomatoSoupBase', 6.5, 'gal', 0.075)]),
        item('it.macCheese', 8, 0.32, 40, [ing('ig.macaroni', 1.4, 'lb', 0.15), ing('ig.cheeseSauce', 5.2, 'lb', 0.3)]),
        item('it.lemonade', 5, 0.25, 85, [ing('ig.lemonadeBase', 4.5, 'gal', 0.125)])
      ]
    },
    shift: {
      commissary: 750, days: 12, propane: 25, generator: 30, permit: 250, crewHours: 27, wage: 16, other: 40,
      startCash: 1200, stressPrep: 'single',
      shifts: [shiftRow('event', 160), shiftRow('rain', 40), shiftRow('normal', 100)]
    },
    waste: {
      shiftHours: 9, buffer: 20, wave1: 55, demand: 60,
      lines: [line('wl.soup', 90, 8, 1.7, 4, 'nonmeat'), line('wl.butteredBread', 420, 1.5, 2.4, 6, 'nonmeat'), line('wl.macBatch', 40, 8, 2.1, 4, 'nonmeat')]
    },
    safety: {
      holding: [hold('hl.soupWell', 'hot', 158), hold('hl.cheeseDrawer', 'cold', 38), hold('hl.macWell', 'hot', 131)],
      cooling: [cool('cl.soupBatch', 150, 300)],
      cook: [cook('ck.reheatSoup', 'reheat', 171, 15, 60), cook('ck.baconJam', 'reheat', 166, 15, 90)],
      fresh: 30, grey: 30, handwash: 96, handwashRule: 'fda2022',
      checks: checks({ classK: false })
    }
  }),
  // 3. Iced coffee and pastry cart on a morning campus or park route.
  coffee: () => ({
    menu: {
      cardPct: 2.6, cardFixed: 0.1, cardShare: 95, itemsPerOrder: 1.3, target: 32,
      items: [
        item('it.icedLatte', 5.25, 0.32, 110, [ing('ig.espresso', 0.32, 'oz', 2), ing('ig.milk', 4.2, 'gal', 0.07), ing('ig.ice', 0.04, 'lb', 0.5)]),
        item('it.coldBrew', 4.75, 0.3, 75, [ing('ig.coldBrewConc', 0.22, 'floz', 6)]),
        item('it.dripCoffee', 2.75, 0.2, 40, [ing('ig.groundCoffee', 0.6, 'oz', 0.5)]),
        item('it.croissant', 3.75, 0.08, 55, [ing('ig.croissantWholesale', 1.35, 'each', 1)]),
        item('it.muffin', 3.25, 0.08, 35, [ing('ig.muffinWholesale', 0.95, 'each', 1)]),
        item('it.bkBurrito', 6.5, 0.15, 30, [ing('ig.flourTortilla', 0.28, 'each', 1), ing('ig.eggs', 0.3, 'each', 2), ing('ig.chorizo', 4.5, 'lb', 0.12, 75), ing('ig.cheddar', 4.2, 'lb', 0.05)])
      ]
    },
    shift: {
      commissary: 400, days: 22, propane: 0, generator: 6, permit: 15, crewHours: 5, wage: 15, other: 12,
      startCash: 200, stressPrep: 'twoWave',
      shifts: [shiftRow('normal', 100), shiftRow('normal', 105), shiftRow('slow', 55), shiftRow('busy', 125), shiftRow('rain', 45)]
    },
    waste: {
      shiftHours: 4.5, buffer: 10, wave1: 70, demand: 55,
      lines: [line('wl.croissants', 55, 2.5, 8.64, 10, 'nonmeat'), line('wl.burritoFilling', 30, 4, 3.1, 4, 'mixed'), line('wl.milkPitchers', 110, 4, 0.49, 4, 'nonmeat')]
    },
    safety: {
      holding: [hold('hl.milkFridge', 'cold', 40), hold('hl.creamCaddy', 'cold', 42), hold('hl.burritoWarmer', 'hot', 140)],
      cooling: [],
      cook: [cook('ck.burritoEggs', 'intact', 150, 15), cook('ck.chorizo', 'ground', 157, 17)],
      fresh: 20, grey: 24, handwash: 98, handwashRule: 'fda2022',
      checks: checks()
    }
  }),
  // 4. BBQ brisket and sides trailer for high-prep catering.
  bbq: () => ({
    menu: {
      cardPct: 2.9, cardFixed: 0.3, cardShare: 70, itemsPerOrder: 2.4, target: 32,
      items: [
        item('it.brisketPlate', 17, 0.45, 110, [ing('ig.brisket', 5.2, 'lb', 0.5, 50), ing('ig.bbqRub', 6, 'lb', 0.01), ing('ig.whiteBread', 0.08, 'each', 2), ing('ig.picklesOnion', 2.5, 'lb', 0.05)]),
        item('it.pulledPork', 11, 0.35, 80, [ing('ig.porkButt', 2.49, 'lb', 0.35, 60), ing('ig.bun', 0.42, 'each', 1), ing('ig.slaw', 1.6, 'lb', 0.12)]),
        item('it.sausageLink', 8, 0.3, 55, [ing('ig.sausage', 4.8, 'lb', 0.33, 95), ing('ig.whiteBread', 0.08, 'each', 1)]),
        item('it.macSide', 4, 0.2, 95, [ing('ig.macaroni', 1.4, 'lb', 0.08), ing('ig.cheeseSauce', 5.2, 'lb', 0.15)]),
        item('it.beansSide', 3.5, 0.2, 70, [ing('ig.pintoBeans', 1.1, 'lb', 0.15, 95), ing('ig.brisketTrim', 2, 'lb', 0.03)]),
        item('it.bananaPudding', 5, 0.25, 40, [ing('ig.puddingBase', 3.8, 'lb', 0.25), ing('ig.wafers', 4.5, 'lb', 0.04), ing('ig.banana', 0.69, 'lb', 0.12, 65)])
      ]
    },
    shift: {
      commissary: 1200, days: 20, propane: 45, generator: 20, permit: 75, crewHours: 40, wage: 17, other: 60,
      startCash: 1500, stressPrep: 'single',
      shifts: [shiftRow('event', 120), shiftRow('normal', 100), shiftRow('slow', 50), shiftRow('normal', 100), shiftRow('event', 150), shiftRow('rain', 30)]
    },
    waste: {
      shiftHours: 7, buffer: 15, wave1: 55, demand: 70,
      lines: [line('wl.slicedBrisket', 110, 6, 10.4, 4, 'meat'), line('wl.pulledPorkPan', 80, 5, 4.15, 6, 'meat'), line('wl.macPan', 95, 4, 2.4, 4, 'nonmeat'), line('wl.slawTub', 80, 2, 1.6, 8, 'nonmeat'), line('wl.bananaPuddingTray', 40, 6, 2.1, 8, 'nonmeat')]
    },
    safety: {
      holding: [hold('hl.brisketCabinet', 'hot', 142), hold('hl.sausageWell', 'hot', 139), hold('hl.slawCooler', 'cold', 40), hold('hl.puddingCooler', 'cold', 37), hold('hl.beansWell', 'hot', 133)],
      cooling: [cool('cl.brisketLeftover', 105, 390), cool('cl.beansBatch', 95, 280)],
      cook: [cook('ck.brisket', 'intact', 203, 15), cook('ck.sausage', 'ground', 160, 17), cook('ck.smokedChicken', 'poultry', 162, 0), cook('ck.reheatBeans', 'reheat', 167, 15, 75)],
      fresh: 50, grey: 60, handwash: 104, handwashRule: 'fda2022',
      checks: checks({ propane: false })
    }
  })
};

export function presetBody(id) {
  const b = BUILDERS[id];
  if (!b) throw new Error(`unknown preset ${id}`);
  return b();
}

// Worst-case fixture for print and stress tests: every list full, every label 48 characters wide
// (with an emoji at the end), and the largest digits each field allows.
export function maxRangeBody() {
  const wide = (c) => `${c.repeat(47)}\u{1F69A}`;
  const body = presetBody('taco');
  body.menu = {
    cardPct: 100, cardFixed: 5, cardShare: 100, itemsPerOrder: 10, target: 100,
    items: Array.from({ length: LIMITS.items }, (_, i) => ({
      key: '', label: wide(String.fromCharCode(65 + i)), price: 1000, pack: 100, units: 10000 - i,
      ingredients: Array.from({ length: LIMITS.ingredients }, (_, j) => ({ key: '', label: wide('w'), cost: 1000, unit: UNITS[j % UNITS.length], qty: 50, yieldPct: 5 }))
    }))
  };
  body.menu.items[0].price = 0;
  body.shift = {
    commissary: 100000, days: 1, propane: 100000, generator: 100000, permit: 100000, crewHours: 240, wage: 500, other: 100000,
    startCash: -100000, stressPrep: 'single',
    shifts: Array.from({ length: LIMITS.shifts }, (_, i) => shiftRow(SHIFT_KINDS[i % SHIFT_KINDS.length], 500 - i))
  };
  body.waste = {
    shiftHours: 24, buffer: 100, wave1: 90, demand: 500,
    lines: Array.from({ length: LIMITS.lines }, (_, i) => ({ key: '', label: wide('M'), servings: 10000, portionOz: 64, costPerLb: 1000, holdHours: 0.25 + i, cat: ['mixed', 'nonmeat', 'meat'][i % 3] }))
  };
  body.safety = {
    holding: Array.from({ length: LIMITS.holding }, (_, i) => ({ key: '', label: wide('H'), mode: i % 2 ? 'hot' : 'cold', temp: i % 2 ? -40 : 250 })),
    cooling: Array.from({ length: LIMITS.cooling }, () => ({ key: '', label: wide('C'), m70: 1440, m41: 1440 })),
    cook: Array.from({ length: LIMITS.cook }, (_, i) => ({ key: '', label: wide('K'), cat: ['poultry', 'ground', 'intact', 'reheat'][i % 4], temp: -40, holdSec: 0, reheatMin: i % 4 === 3 ? 1440 : 0 })),
    fresh: 1000, grey: 1000, handwash: 32, handwashRule: 'local100',
    checks: checks({ permit: false, commissary: false, cfpm: false, thermo: false, soap: false, classK: false, abc: false, propane: false })
  };
  return body;
}
