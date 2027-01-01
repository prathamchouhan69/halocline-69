# ṚTA by KARM — web UI and QA

## Audit and test priorities

1. **Ledger integrity:** the React client loads and stores its existing ledger in browser storage. Confirm that the overview reads the same computed balances and vouchers as existing screens. Exercise the existing engine and parser tests before touching any integration.
2. **Workflow navigation:** overview → entry, parties, reports or close; search, mobile navigation, Apps Script and the Google Sheets dialogue. Check keyboard focus, labels and narrow layouts first.
3. **Data provenance:** opening balances are the repository’s starter data, not Zoho Books. The existing reports contain an illustrative historical baseline; the overview does not use it.
4. **Integration boundaries:** this repository contains an Express Gemini parser (requiring a verified Firebase ID token), Firebase Google sign-in for Firestore cloud sync and Google Sheets, deployed `firestore.rules`, and a VitePWA manifest/service worker with generated app icons. It does not contain Flux, Zoho Books, or Expo. Live sign-in, Gemini parsing (`GEMINI_API_KEY` secret), and write-path tests require an authorised Google account and sandbox spreadsheet; do not run them against production.

## Interface system

| Role | Typeface and sizing |
| --- | --- |
| Wordmark and display | Fraunces; 22px wordmark, fluid 32–57px overview heading; tight Latin display tracking |
| Panel headings | Fraunces, 20px, semibold |
| Navigation, labels, buttons and body | Manrope, 14px; minimum 44px interactive targets in the new workspace |
| Amounts and technical labels | DM Mono, tabular figures; fluid 30–59px net position, 18–26px supporting amounts, 14px account values |
| Devanagari | Noto Sans Devanagari fallback; this is font support, not a Hindi localisation |

Signal uses layered midnight surfaces, lavender actions, cyan for a balanced ledger, and amber for attention. The overview, working pages, reports and dialogues share this palette, including form fields and chart labels. The geometric SVG marks share a 24-unit grid, rounded joins and a 1.55-unit stroke. Marks inside controls are hidden from assistive technology; the control carries the accessible name. Selection uses a border, a background and an accessible state. No state depends on animated motion.

The hero uses sunflower-inspired golden-angle spacing and orbital symmetry to represent ledger integrity: opposing markers align when debits and credits balance and break symmetry when they do not. The adjacent text action gives the same state without the graphic and opens Reports. The liquidity panel groups existing balances as three reservoirs; every bar has a readable label and exact value, and selection exposes the account detail in text. Interlocking geometry marks the real Google Sheets linkage; it does not claim a live connection.

## Regression coverage

- `src/components/CommandCentre.test.tsx`: source amount fidelity, starter-data attribution, voucher history and the empty-state message.
- `src/ledger/engine.test.ts`: existing ledger and shorthand-parser regression suite.
- On a managed preview, exercise the dashboard, search with keyboard, workspace navigation and account selection at narrow and desktop sizes. Confirm with a real iPhone and screen reader before making any device or WCAG-conformance claim.

## Follow-up cycle

| Finding | Root cause and change | Coverage |
| --- | --- | --- |
| Future memos shortcut led to the wrong work area | All review rows used the same navigation handler. The memo row now opens the existing Memos view under Parties & ledger. | Rendering the Memos view with the existing starter memo records. |
| Reset confirmation did not manage keyboard focus | A styled element declared itself modal but did not contain or restore focus. The native dialogue focuses Cancel first and supports Escape. The reset action itself is unchanged. | Type check; browser keyboard validation pending. |
| Initial chunk included all work areas and Sheets tooling | Static imports made the start page download features it did not render. Work areas now load on demand with loading feedback. | Production build output. |
| Vite warned about its future configuration loader | The Vite config relied on CommonJS path globals. The paths now use the ESM config directory without changing their targets. | Production build output. |
| The split overview still triggered a bundle warning | The sandbox supplied `NODE_ENV=development`, so React's development runtime was included even for `vite build`. The production build command now explicitly sets production mode; the development command is unchanged. | Production build output. |

The managed preview was restored. The visual cohesion pass was checked in the preview at a narrow viewport: Overview rendered, New entry opened the dark entry view, and the page finder opened Reports. A separate defensive review should confirm the access policy and rate limits for the Gemini parser before public deployment; this UI pass does not change the server. No live data was written.
