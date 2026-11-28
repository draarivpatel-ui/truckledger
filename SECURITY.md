# Security policy

## Reporting a vulnerability

Use the private GitHub Security Advisory form at [Report a vulnerability](https://github.com/draarivpatel-ui/truckledger/security/advisories/new). Do not open a public issue, pull request or discussion with exploit details.

Never include a live secret, token, cookie, private key, victim hostname or proprietary payload in a report. Use synthetic values and redacted transcripts.

## Supported versions

| Version | Status |
| --- | --- |
| latest `main` | Supported |

Security fixes are applied to the latest state of the default branch.

## Scope

This policy covers the static TruckLedger browser application, including menu economics, break-even and cash-flow calculations, waste and safety checks, English and Spanish text, URL state, print output, exports and browser rendering.

In scope:

- A cross-site scripting or HTML injection path through menu inputs, shift data, imported state, generated output or browser rendering.
- A URL-state decoder or serialization flaw that bypasses validation, corrupts another ledger, or executes attacker-controlled code.
- A print, CSV, JSON or export flaw that makes generated output execute a formula or script when opened.
- A calculation integrity flaw that presents impossible numeric output as exact when ordinary input boundaries are respected.

Out of scope:

- Browser vulnerabilities, operating system compromise or physical access to the machine.
- Damage caused by modified copies of the static application that do not come from this repository.
- The educational and non-legal-advice limits documented for the food-safety and waste model, unless a report shows a specific validation or output integrity failure.

## Coordinated disclosure

- Acknowledgment: within 3 business days.
- Initial triage: within 14 calendar days.
- Fix or mitigation target: within 90 calendar days for confirmed reports.
- Coordinated public disclosure: up to 90 days by default, adjusted by mutual agreement when exploitation or user risk requires a different date.
