# TruckLedger Devpost Submission

## Elevator pitch

TruckLedger is an offline bilingual workbench that helps a food truck owner see whether the menu, cash plan, prep batching, and safety checks can survive a real shift. It combines unit economics, exact-cent break-even math, waste reduction estimates, and FDA Food Code 2022 checks in one static page.

## Links

- Live demo: [https://aariv.xyz/truckledger/](https://aariv.xyz/truckledger/)
- Repository: [https://github.com/draarivpatel-ui/truckledger](https://github.com/draarivpatel-ui/truckledger)

## 60-second judge demo script

0. **One click, 0 to 30 seconds:** Open the live demo and press **Run 30s Judge Demo** above the fold. The page edits its own scenario in six steps (a price, the starting cash, a holding temperature) and prints each engine result into the **Live proof** card, then restores the original numbers. The steps below explain the same panels by hand.

1. **0 to 8 seconds:** Open the live demo. In **Preset**, choose **BBQ Brisket & Sides Trailer (High-Prep Catering)**. Point to the **Shift summary** tiles for **Break-even orders**, **Lowest cash point**, **Spoilage saved by two waves**, and **Safety items to fix**.
2. **8 to 20 seconds:** On **Menu economics**, show each item's recipe cost, packaging, card fee, contribution margin, food cost percentage, and the **Menu engineering matrix** with Star, Plowhorse, Puzzle, and Dog classes.
3. **20 to 32 seconds:** Open **Shift and stress test**. Show daily overhead, the rain, slow, normal, busy, and event shift rows, and the cash chart. Explain that the ledger uses whole cents and flags the first cash shortfall even when later shifts recover.
4. **32 to 43 seconds:** Open **Prep and waste**. Compare one batch with two waves using the leftover pounds, kilograms, spoilage dollars, missed servings, and the CO2e estimate shown in the results.
5. **43 to 53 seconds:** Open **FDA safety**. In the BBQ preset, point to the **Leftover brisket** cooling stage-2 failure, the **Smoked chicken** reading under 165 F, **Waste water tank (5-401.11)**, **Handwash sink water**, and the readiness list.
6. **53 to 60 seconds:** Click **ES** and then **EN** to show the full language switch. Finish with **Self-test** and the 15 deterministic browser checks, or press **Print shift sheet** to show the one-page operator sheet.

## Inspiration

Food trucks run on thin margins, but owners often piece together menu prices, cash planning, prep quantities, and safety readiness in separate spreadsheets or on paper. The project was inspired by the need for a private, practical pre-shift tool that respects both business reality and food-safety rules.

## What it does

TruckLedger calculates recipe cost, packaging, card fees, contribution margin, food cost percentage, and a Kasavana-Smith menu engineering matrix. It computes daily overhead and exact break-even orders, stress-tests up to ten shifts against starting cash, compares single-batch prep with two-wave prep, estimates spoilage and CO2e effects, and checks hot holding, cold holding, cooling, cooking, reheating, water tanks, handwash water, and readiness items against cited FDA Food Code 2022 baselines. It works in English and Spanish, saves state in the URL hash, imports and exports JSON, exports spreadsheet-safe CSV, and prints a shift sheet.

## How we built it

The app is plain HTML, CSS, and JavaScript modules with zero dependencies. It uses strict decimal parsing, integer-cent cash accounting, rational arithmetic for menu classification, stable row keys for translation, schema-checked JSON import, spreadsheet-injection-safe CSV output, a restrictive Content Security Policy, and synthetic illustrative presets. The test suite combines Node unit tests with a headless-Chrome audit.

## Challenges

The hardest problem was making planning math exact rather than merely plausible. Break-even rounding, popularity and margin thresholds, cash-flow timing, cooling-stage rules, waste accounting, and CSV neutralization all fail in subtle ways if implemented casually. It was also challenging to keep English and Spanish row labels stable while allowing user edits and to make a dense workbench printable and keyboard accessible.

## Accomplishments

- Exact-cent break-even and cash-stress accounting that refuses impossible numbers instead of displaying NaN or Infinity.
- A contribution-based Kasavana-Smith matrix with documented thresholds and four synthetic presets.
- Prep-waste comparison with hold-window logic, missed servings, spoilage dollars, and EPA WARM-based CO2e estimates.
- FDA Food Code 2022 boundary checks with exact pass/fail behavior at the line.
- Bilingual operation, offline privacy, print output, browser self-tests, unit tests, and a deep browser audit.

## What we learned

Trustworthy operational tools need domain citations, conservative failure behavior, and transparent assumptions. Small details such as whole-cent arithmetic, strict input parsing, exact temperature boundaries, and clear synthetic-data provenance matter as much as the visible charts.

## What's next

Next steps are ingredient price libraries, additional local-code rule profiles, multi-truck scenario comparison, more preset cuisines, richer print customization, and optional CSV import for operators who already keep prep sheets in spreadsheets.

## AI-assistance disclosure

This project was created by Aariv Patel with AI-assisted pair programming used for drafting, debugging, and test review. The author inspected the implementation, edited the behavior, and remains responsible for the submitted work.

## Local verification

Exact local test command from `package.json`:

```sh
npm test
```

The script runs `node --test --test-concurrency=1`. Node 22 or newer is required. The optional browser audit is `npm run audit` and requires Google Chrome.
