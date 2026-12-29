# ṚTA by KARM — web UI and QA

## Audit and test priorities

1. **Ledger integrity:** the React client loads and stores its existing ledger in browser storage. Confirm that the overview reads the same computed balances and vouchers as existing screens. Exercise the existing engine and parser tests before touching any integration.
2. **Workflow navigation:** overview → entry, parties, reports or close; search, mobile navigation, Apps Script and the Google Sheets dialogue. Check keyboard focus, labels and narrow layouts first.
3. **Data provenance:** opening balances are the repository’s starter data, not Zoho Books. The existing reports contain an illustrative historical baseline; the overview does not use it.
4. **Integration boundaries:** this repository contains an Express Gemini parser and Firebase Google sign-in for Google Sheets. It does not contain Flux, Zoho Books, Expo, a PWA manifest or service worker, or deployed Firebase rules to test. Live sign-in and write-path tests require an authorised test project and sandbox data; do not run them against production.

## Interface system

| Role | Typeface and sizing |
| --- | --- |
| Wordmark and display | Fraunces; 22px wordmark, 43px mobile / 55px wider display; tight Latin display tracking |
| Panel headings | Fraunces, 20px, semibold |
| Navigation, labels, buttons and body | Manrope, 14px; minimum 44px interactive targets in the new workspace |
| Amounts and technical labels | DM Mono, tabular figures; fluid 18–26px headline amounts, 14px account values, 12px compact tags |
| Devanagari | Noto Sans Devanagari fallback; this is font support, not a Hindi localisation |

Signal uses layered midnight surfaces, lavender actions, cyan for a balanced ledger, and amber for attention. The new shell uses no green. Established ledger work areas retain their light panel treatments. The geometric SVG marks share a 24-unit grid, rounded joins and a 1.55-unit stroke. Marks inside controls are hidden from assistive technology; the control carries the accessible name. Selection uses a border, a background and an accessible state. No state depends on animated motion.

The hero uses sunflower-inspired golden-angle spacing and nested orbital lines to mark the overview, not to represent a financial series. The liquidity panel groups existing balances as three reservoirs; every bar has a readable label and exact value, and selection exposes the account detail in text. Interlocking geometry marks the real Google Sheets linkage; it does not claim a live connection. The wider reference catalogue is a source of patterns, not a requirement to add unrelated workflows or decorative indicators.

## Regression coverage

- `src/components/CommandCentre.test.tsx`: source amount fidelity, starter-data attribution, voucher history and the empty-state message.
- `src/ledger/engine.test.ts`: existing ledger and shorthand-parser regression suite.
- On a managed preview, exercise the dashboard, search with keyboard, workspace navigation and account selection at narrow and desktop sizes. Confirm with a real iPhone and screen reader before making any device or WCAG-conformance claim.
