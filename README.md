# TruckLedger

**Live demo:** [https://aariv.xyz/truckledger/](https://aariv.xyz/truckledger/)

**Devpost submission guide:** [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md)

An offline workbench that helps a food truck owner answer four questions before a shift: does each menu item earn its place, how many orders pay the day's bills, how much prepped food will end up in the bin, and is the truck ready to pass a health check.

**The problem it solves:** most food trucks price the menu, plan the cash and check temperatures in separate spreadsheets, so a losing item, a shift that runs out of cash or a danger-zone reading shows up only after it has cost money. That sentence sits above the fold on the page, next to a **Run 30s Judge Demo** button.

![TruckLedger above the fold: the problem statement, the Run 30s Judge Demo button and the shift summary](docs/og-preview.png)

## Run 30s Judge Demo

Press **Run 30s Judge Demo** once. For 30 seconds the page edits its own live scenario in six steps and prints each result into a **Live proof** card (`aria-live="polite"`, so a screen reader hears each new line). Nothing is prerecorded: every sentence is computed by the same engines the panels, the CSV and the print sheet use, just before and just after each edit, and the edited field and the summary tiles flash so you can see the cause and the effect.

| Step | Tab | What it does |
| --- | --- | --- |
| 1 | Menu economics | Counts Stars and Dogs and names the item with the highest contribution. |
| 2 | Menu economics | Raises the price of the weakest item by `$0.50` and shows its new contribution and the new break-even order count. |
| 3 | Shift and stress test | Finds the first shift where cash runs out and raises starting cash to the next ten dollars that covers it. |
| 4 | Prep and waste | Compares one batch with two waves: pounds, spoilage dollars and the estimated CO2e avoided. |
| 5 | FDA safety | Moves the first failing holding or cooking reading to its Food Code limit and shows the fix list shrink. |
| 6 | (your tab) | Puts your scenario back exactly as it was. |

The steps adapt to the scenario on screen: a truck with no cash shortfall keeps its starting cash and says so, and a truck with nothing failing reports the count that remains. Press the button again to stop early. Switching language while the card is open retranslates every line, because a run is a pure function of the scenario it started from.

![The demo on its safety step, with five proof lines and the edited summary tiles](docs/screenshot-demo.png)

It is one static page with plain HTML, CSS and JavaScript modules. It has no dependencies, makes no network requests and uses no external fonts or scripts. Everything you type stays in your browser and in the URL. It runs in English and Spanish.

> Educational planning tool citing FDA Food Code 2022 baselines. Local county and city health ordinances supersede it; it is not legal advice or an inspection certification. The four presets are synthetic, illustrative numbers, not data from a real business.

## Quick start

```sh
node tools/serve.mjs        # then open http://127.0.0.1:8737/
```

Any static file server works. Opening `index.html` straight from disk does not, because browsers block ES modules on `file://`.

## What it does

### 1. Menu unit economics (`js/economics-engine.mjs`)

- **Recipe cost per serving** is built from ingredients: amount per serving x cost per unit / usable yield. A pound of brisket at 50% yield costs twice its sticker price per edible pound.
- **Card fees** are charged per order: a share of orders pay by card, and each card order pays a percentage plus a fixed fee (default 2.6% + `$0.10`). Per item that is `cardShare x (price x pct + fixed / itemsPerOrder)`, so per-item contribution x units always equals contribution per order x orders (a unit test checks this on every preset).
- **Contribution margin** = price - recipe - packaging - card fee. **Food cost %** = recipe / price, flagged above the target (default 32%).
- **Kasavana-Smith menu engineering matrix.** An item is high popularity when its share of units is at least 70% of an equal share (`units x n x 10 >= 7 x total`, compared in integers). It is high margin when its contribution is at least the unit-weighted average, compared exactly with rational arithmetic built from the input decimals, so float noise cannot flip a class. The four classes are Star, Plowhorse, Puzzle and Dog. Classic Kasavana-Smith uses price minus food cost. A truck pays packaging and card fees on every sale, so this tool classifies on the fuller contribution and says so on screen. When the menu's unit-weighted average contribution is zero or negative, the classes are withheld with an on-screen reason, because every item would otherwise count as high margin and a losing item could appear as a Star.
- **Infeasible is never a number.** A zero price, a 100% card fee or an empty forecast never produces `Infinity`, `NaN` or a fake `$0.00`. Break-even is `n/a` whenever contribution per order is zero or negative, the matrix classes are withheld when the average contribution is zero or negative, and the menu table still shows the true contribution, even when it is a loss.

### 2. Break-even and the cash-flow stress test

- **Daily overhead** = commissary rent / operating days + propane + generator fuel + event permit + crew hours x wage + other.
- **Break-even orders** is the smallest whole number of orders whose contribution covers overhead. Both sides become integers first, so `$300.00` at `$7.50` per order is exactly 40 and `$300.01` is 41.
- **Stress test.** You list up to 10 shifts (rain, slow, normal, busy, event) with traffic as a percentage of the forecast. Each shift pays its overhead and any spoiled prep before its sales come in. The ledger is kept in whole cents and tracks the lowest point of every shift. A cash-out in shift 1 is flagged even when a busy weekend makes the week profitable, because each shift is checked on its own running balance, not on the period total. If extreme inputs would push any figure past 2^53 cents, the test reports that it cannot track the numbers exactly instead of showing rounded figures.

### 3. Prep batching and food waste (`js/waste-engine.mjs`)

For each perishable it compares one batch prepped at open with two right-sized waves:

- **Single batch:** prep the forecast x (1 + buffer) at open.
- **Two waves:** prep the first-half share at open. At midshift, size wave 2 from what wave 1 actually sold. Wave-1 food may carry over only when it is still inside its hold window at close.
- **Hold window:** food is usable for its hold window, for example 4 hours under time as a public health control (FDA Food Code 2022 3-501.19). Demand after a batch expires cannot be served from it. The tool warns when one batch, or even half a shift, outlasts the window.
- **Outputs:** leftover pounds and kilograms, spoilage dollars, missed servings for both plans, and the net difference.
- **CO2e is an educational estimate, not measured field data.** Avoided over-prep is source reduction. It is valued with the US EPA Waste Reduction Model, **WARM Version 16 (December 2023), Exhibit 1-1**, "Net Source Reduction Emissions for Current Mix of Inputs": food waste 3.66, non-meat 0.76 and meat only 15.10 metric tons CO2e per short ton. A short ton is 2,000 lb, so kg CO2e per lb = factor / 2.
- **No negative savings.** Pounds, dollars and CO2e are judged separately, and each "saved" figure appears only when it is positive. A busy day can make two waves prep more, and they can leave fewer pounds of a cheap food but more of an expensive one. The tool then says which way each figure went and never reports a negative "avoided" amount.

### 4. FDA Food Code 2022 mobile unit checks (`js/safety-engine.mjs`)

Every threshold is a named constant. Comparisons use tenths of a degree, whole minutes and hundredths of a gallon, so readings at the line are judged exactly.

| Check | Rule | Section |
| --- | --- | --- |
| Cold holding | 41 F or less | 3-501.16(A)(2) |
| Hot holding | 135 F or more (danger zone is strictly between) | 3-501.16(A)(1) |
| Cooling stage 1 | 135 F to 70 F within 2 hours | 3-501.14(A)(1) |
| Cooling stage 2 | 135 F to 41 F within a total of 6 hours | 3-501.14(A)(2) |
| Poultry | 165 F, instantaneous | 3-401.11(A)(3) |
| Ground or non-intact meat | 155 F for 17 s | 3-401.11(A)(2) |
| Whole-muscle meat, fish, eggs to order | 145 F for 15 s | 3-401.11(A)(1) |
| Reheating for hot holding | 165 F for 15 s | 3-403.11(A) |
| Waste water tank | at least 15% larger than the fresh water tank (`grey x 100 >= fresh x 115`) | 5-401.11(A) |
| Handwash sink water | at least 85 F (FDA 2022), or a stricter 100 F local rule | 5-202.12(A) |
| Time as a public health control | 4 hours (used for hold windows) | 3-501.19 |

The pre-shift readiness list names its real basis for each item: permit posted (8-304.11(A)), certified food protection manager (2-102.12), thermometer (4-302.12), handwash soap and towels (6-301.11, 6-301.12), and the fire code where the Food Code is silent (NFPA 10, NFPA 96 and IFC 906.4 for the Class K extinguisher, NFPA 10 for the ABC extinguisher, NFPA 58 for propane). Every basis label is translated. The commissary log is set by local ordinance.

Two rules read differently from common summaries, and the tool follows the Food Code text:

- **Cooling stage 2** is "within a total of 6 hours" from 135 F, not a fixed 4 extra hours. If stage 1 finishes in 1 hour, stage 2 has 5 hours. The tool reports which stage failed and how much of the 6 hours stage 2 used.
- **Handwash water** is 85 F in the 2022 edition (it was 100 F in earlier editions). Many state and local codes still require 100 F, so you can pick that stricter rule.

## Presets

All four presets are synthetic and illustrative.

1. **Breakfast & Street Taco Truck (City Commuter Route).** A rainy second shift and low starting cash show the shift-1 cash shortfall that a profitable week would otherwise hide.
2. **Gourmet Grilled Cheese & Soup Truck (Weekend Festival).** It has a `$250` festival permit, a fresh and waste tank pair that fails the 115% rule, a stage-1 soup cooling violation and a missing Class K extinguisher.
3. **Iced Coffee & Pastry Cart (Morning Campus/Park).** It uses the two-wave prep policy in its stress test and has a cream caddy holding at 42 F.
4. **BBQ Brisket & Sides Trailer (High-Prep Catering).** It has a brisket cooling log that passes stage 1 but fails stage 2, chicken under 165 F, and the heaviest prep waste of the four.

Rows from a preset are stored by stable ID, so switching language translates them, and deleting a row never leaves a mix of English and Spanish. A row you rename keeps your text.

![The full desktop workbench on the Menu economics tab](docs/screenshot-overview.png)

![The phone layout at 390 px wide](docs/screenshot-mobile.png)

## Security and data handling

- **Strict numbers.** Fields accept only plain decimals: digits, an optional minus sign and one period. Exponents (`1e7`), hex (`0x10`), `Infinity`, `NaN`, a leading plus, commas, spaces and trailing junk are all refused. The field shows the reason and keeps its last good value.
- **URL hash.** Every setting is saved as `#v=1&...` with plain decimals. Text is cut by code point (`Array.from(str).slice(0, 48)`), so an emoji is never split. Lone surrogates and control characters are replaced or dropped. Labels are percent-encoded, so `; , | :` can never break the structure. A bad value falls back to the preset value. A row cannot point at an arbitrary UI string. The skip link is handled in JavaScript, so keyboard users never wipe the hash.
- **Provenance is derived.** The footer says "Synthetic illustrative preset" only when the data matches the named preset exactly. Any edit, import or crafted link prints "User-entered or imported shift data" instead.
- **JSON scenarios** are refused if they contain `__proto__`, `constructor` or `prototype` at any depth, unknown or missing keys, wrong types, non-finite numbers (`1e400` parses to `Infinity`), extra decimals, out-of-range values, lists that are too long, or more than 256 KB.
- **CSV export** is UTF-8 with a BOM. Only numbers this app produced and that match `^-?\d+(\.\d+)?$` are written bare. Every text cell is quoted. A text cell is prefixed with an apostrophe when it starts with `=`, `+`, `-`, `@`, tab, carriage return or their fullwidth forms, except that numeric-looking text such as `-12.50` is not a formula and is left unchanged. Neutralization also applies when one of those characters hides behind spaces, no-break spaces, zero-width characters, the BOM or any other format (Cf) character. CSV numbers are the same rounded values shown on screen, and infeasible values are the same `n/a` label.
- **Content Security Policy** allows only same-origin scripts and styles, with no inline script or style attributes and no network access.

## Print

**Print shift sheet** prints the "Daily Shift Economics & FDA Safety Sheet" on one US Letter page in the current language. It holds the KPIs, menu table, break-even, stress test, matrix chart, waste comparison, every safety check and the disclaimer. The sheet is never `aria-hidden`, so Chrome writes a tagged PDF. Preset sheets print every word. Only a sheet with full lists or very long names switches to dense mode, which clamps names to two printed lines (and safety items to one) while keeping the full text in the document.

## Self-test

Add `?selftest=1` to the URL, or press **Self-test**, to run 15 deterministic engine checks in the browser. They cover break-even rounding, infeasibility, the four classes, the shift-1 shortfall, holding, cooling and cooking boundaries, the 115% tank rule, waste savings, strict parsing, CSV neutralization, JSON refusal, hash round trips, emoji-safe cutting and language parity.

## Verification

```sh
npm test          # node --test --test-concurrency=1
npm run audit     # node tests/browser-audit.mjs (needs Google Chrome; set CHROME_PATH elsewhere)
npm run shots     # node tools/shots.mjs re-captures the screenshots in docs/ (needs Google Chrome)
```

The browser audit:
- **Clean browser:** it starts headless Chrome with a new empty profile in a `mkdtempSync` folder under the real OS temp dir. It closes Chrome with `Browser.close` and deletes the folder on exit, SIGINT or SIGTERM.
- **Pages:** it covers 1440x900, 820x1180, 390x844 and 320x568, in English and Spanish, on every tab, rotating through all four presets, plus the max-range case.
- **Layout and accessibility:** it checks horizontal overflow, 44 px touch targets, 4.5:1 text contrast, SVG chart labels (inside the viewBox and non-overlapping, by `getBBox`) and untranslated text. At 320x568 it counts the visible Spanish Tab stops, walks every one, and requires each one to be on screen, uncovered and showing a focus ring.
- **Input and state:** it uses real pointer and keyboard input for tabs, language, presets, typing, invalid numbers, adding and removing rows, the reload round trip, the skip link and the emoji name. It also opens an ingredient list at 320x568 in Spanish, edits a cost, and walks its Tab stops.
- **FDA boundaries typed into the real fields:** it types 41.1 then 41 F (cold), 134.9 then 135 F (hot), 45.99 then 46 gal (waste tank), 121 then 120 min (cooling stage 1), 144.9 then 145 F (cooking) and 84.9 then 85 F (handwash), and each status must flip.
- **Exports and import:** it checks that a CSV of hostile names is neutralized and matches the on-screen numbers. It checks the JSON download, and it refuses `__proto__` and `Infinity` imports with a Spanish reason.
- **Print:** it requires 10 of 10 tagged one-page US Letter PDFs (4 presets x EN and ES, plus the max-range case in EN and ES). Each must have the correct synthetic or user-data footer.
- **Errors:** it allows zero console errors, zero page errors and zero network errors.
- **Judge demo:** it checks that the problem statement, the demo button and the summary tiles are above the fold at 1440x900 and 390x844, then clicks the real button. Each of the six lines in the proof card must equal a replay of `js/demo.mjs` in Node, the run must take about 30 seconds, the edited price field and break-even tile must show the engine's values mid-run, and the URL hash and open tab must be back byte for byte afterwards. It also checks the open card for overflow, 44 px targets and contrast at 1440x900 and 320x568, retranslates the finished card into Spanish, and stops a Spanish run early.

| Count | Value |
| --- | --- |
| Unit tests | 121 |
| Unit test files | 9 |
| Browser audit checks | 246 |

`tests/readme-count.test.mjs` checks the first two rows against a real TAP run, and the browser audit checks the third.

## Sources

- US Food and Drug Administration, *Food Code 2022* (sections cited above).
- US EPA, *Documentation for Greenhouse Gas Emission and Energy Factors Used in the Waste Reduction Model (WARM), Version 16, Management Practices Chapters*, December 2023, Exhibit 1-1.
- Kasavana, M. L. and Smith, D. I. (1982). *Menu Engineering: A Practical Guide to Menu Analysis.*

## License

MIT. See `LICENSE`.
