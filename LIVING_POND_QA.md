# Living Pond — frontend verification

The live React workspace and the three exported Apps Script HTML files have different data contracts. The React app uses its existing browser ledger and the Apps Script export uses `google.script.run`. Neither is a replacement for the other. No accounting formulas or server endpoints were changed.

| Reference | Ledger use | Verification |
| --- | --- | --- |
| Three pools and beaver-dam pooling | Cash, Axis and UCO levels use posted account balances. The figures remain visible without the drawing; negative accounts are hatched and labelled. | Live React dashboard and a negative-balance render test. |
| River flows and chevrons | Receivable and payable stream widths reflect their respective principal amounts. The text rows open Parties. | Live dashboard shows both values. |
| Countercurrent and interlocking shapes | Debit and credit remain distinct, with a separate warning step before acknowledgement. | Live shorthand preview and existing accounting tests. |
| Circadian contrast | Night and Day palettes share the same layout and labels. Each frontend remembers its own preference locally. | Type check and production build. |
| Metamorphosis and quiet entry motion | One question or one draft at a time; a short arrival cue never changes amounts. Reduced-motion users receive the same content. | Static rendering and browser smoke test; device motion audit pending. |

Mocked Apps Script client tests cover duplicate clicks, success refresh and unknown outcomes. A real Apps Script deployment, mobile Safari, screen readers and the installed PWA still require separate acceptance testing. The pond intentionally needs no 3D library. The Apps Script export promises no offline posting; its in-flight guard is not a guarantee of server-side deduplication across devices or reloads.
