# ṚTA by KARM — Design System

Complete typography, iconography, theme, motion, and accessibility specification for **ṚTA by KARM** (Business Operating System and double-entry financial ledger). Written in UK English.

## 1. Typography System

- **Display / Headings (`--font-display`)**: `Bricolage Grotesque` (variable `opsz 12..96`, `wght 400..800`) + `Noto Sans` (`Ṛ` `U+1E5A` glyph coverage) + `Noto Sans Devanagari` fallback. Organic-tech, antique-modern, distinctive without novelty.
- **Interface / Body (`--font-body`)**: `Instrument Sans` (variable `wght 400..700`) + `Noto Sans` + `Noto Sans Devanagari` fallback. Crisp legibility at `12–15 px` across dense operational views, forms, and long working sessions.
- **Numeric / Data / Technical (`--font-mono`)**: `JetBrains Mono` (`wght 400..700`) + `Noto Sans` + `Noto Sans Devanagari` fallback. Enforces `font-variant-numeric: tabular-nums` and `"tnum" 1, "lnum" 1` (plus `"zero" 1` for IDs/codes/logs) so ₹, lakh/crore figures, timestamps, and IDs align vertically with zero jitter.
- **Devanagari Harmony (`html[lang="hi"]`)**: Expanded line-heights (`1.24–1.68`) and relaxed tracking prevent matra clipping across Hindi and mixed Hindi/English entries.

### Responsive Type Scale

| Role | Mobile (`< 640px`) | Tablet (`640–1023px`) | Desktop (`>= 1024px`) | Weight / Font |
|---|---|---|---|---|
| Display | `32px / 1.06` | `44px / 1.04` | `57px / 1.02` | 700 Display |
| H1 | `26px / 1.14` | `32px / 1.14` | `40px / 1.14` | 700 Display |
| H2 | `20px / 1.22` | `22px / 1.22` | `24px / 1.22` | 600 Display |
| H3 | `17px / 1.30` | `18px / 1.30` | `18px / 1.30` | 600 Display |
| H4 | `15px / 1.35` | `15px / 1.35` | `15px / 1.35` | 600 Display |
| Body | `15px / 1.55` | `15px / 1.55` | `15px / 1.55` | 400 Body |
| Small Body | `13px / 1.48` | `13px / 1.48` | `13px / 1.48` | 400 Body |
| Caption | `12px / 1.42` | `12px / 1.42` | `12px / 1.42` | 400 Body |
| Label | `12px / 1.30` | `12px / 1.30` | `12px / 1.30` | 600 Body (`+0.04em`) |
| Button | `14px / 1.20` | `14px / 1.20` | `14px / 1.20` | 600–700 Body |
| Input | `16px / 1.40` | `15px / 1.40` | `15px / 1.40` | 400 Body |
| Table Header / Cell | `12px / 13px` | `12px / 13px` | `12px / 14px` | 600 / 400 Body + Mono |
| Chart Label | `12px` | `12px` | `12px` | 500 Mono |
| Financial Hero | `31px / 1.0` | `46px / 1.0` | `58px / 1.0` | 500–600 Mono tabular |
| Financial Card | `19px / 1.2` | `21.5px / 1.2` | `25px / 1.2` | 600 Mono tabular |
| Timestamp / Code | `12px / 12.5px` | `12px / 12.5px` | `12px / 12.5px` | 400 Mono slashed zero |

### Flux Typography (`FluxDrawer`)

- `.flux-response`: `15px / 1.62` Body (`--color-signal-ink`) for verified ledger answers.
- `.flux-guidance`: `14px / 1.52` Body (`--color-signal-muted`) for next-step suggestions.
- `.flux-question`: `15px / 1.32` Display 600 for structured headings and prompts.
- `.flux-meta`: `12px` Mono tabular for journal counts, dates, and source attribution.
- `.flux-log`: `12.5px / 1.5` Mono with slashed zero (`"zero" 1, "tnum" 1`) for technical IDs.

## 2. Proprietary KARM Iconography (`src/components/Mark.tsx`)

All icons are 100% original inline SVGs designed around the **ṚTA (order & flow)** and **KARM (architectural craft)** geometry — zero Lucide, Material, Feather, Font Awesome, or emoji glyphs:

- **Grid**: `24 × 24` optical viewBox with `2px` outer breathing room, balanced at `16`, `18`, `20`, and `24 px`.
- **Strokes**: Primary contour `1.6px` round cap/join; secondary engraved detail path `1.15px` at `62%` opacity; focal anchor nodes (`<circle fill="currentColor">`) echoing the KARM hexagonal emblem.
- **Categories (75+ glyphs)**: Brand & Flux (`brand`, `flux`, `fluxThinking`, `fluxResponding`, `lifeScan`, `assist`), Workspace (`overview`, `tasks`, `projects`, `approvals`, `documents`, `files`, `messages`, `notifications`, `bell`), Analytics (`reports`, `analytics`, `charts`), Finance (`finance`, `invoices`, `payments`, `zohoBooks`, `entry`, `cash`, `incoming`, `outgoing`, `transfer`, `note`), Operations (`parties`, `customers`, `suppliers`, `hr`, `attendance`, `transport`, `sites`, `inventory`), Controls & Status (`rules`, `security`, `settings`, `profile`, `filter`, `sliders`, `script`, `sync`, `offline`, `search`, `plus`, `check`, `success`, `warning`, `error`, `loading`, `grip`, `theme`, `sun`, `moon`, `classic`).

### Icon States & Micro-Interactions

Controlled via `<KarmIcon name="..." state="..." />` (`Mark` alias):

- `default`, `hover` (`scale 1.06`), `active` / `selected` (accent tint), `pressed` (`scale 0.92`), `disabled` (`opacity 0.4`), `loading` (calm GPU spin), `error` (`signal-rose` + octagon glyph), `warning` (`signal-amber` + triangle glyph), `success` (`signal-accent` + shield-check glyph), `flux-thinking` (transient rotation/scale while querying), `flux-responding` (calm breathing pulse).
- All animations honour `@media (prefers-reduced-motion: reduce)` and remain completely still when idle.

## 3. Themes, Multi-Colour Semantic Palette, Green Rule & Accent Presets

Managed by `ThemeProvider` (`src/theme/ThemeProvider.tsx`), `src/index.css`, and `src/theme/tokens.css`:

- **Modes**: `Night` (default dark `#060b14`), `Day` (crisp slate paper `#f3f6fa`), `Classic` (antique parchment `#f4efe4` with deep iron-indigo ink `#1e1a15` and muted brass `#6b4f08`), and `System`.
- **Multi-Colour Semantic Spectrum (0% Green across all modes)**:
  - **Sapphire (`signal-accent`)**: Primary CTA, Net Position, Balanced/Verified (`#5eb8ff` Night / `#0b4f8c` Day / `#1f3d6b` Classic).
  - **Glacial Cerulean (`signal-cyan`)**: Cash & Liquid Inflow (`#5fd0f5` / `#075c82` / `#1b4d70`).
  - **Royal Cobalt (`signal-blue`)**: Receivables, UCO Bank, Incoming (`#7d9cff` / `#2845a8` / `#2c4485`).
  - **Soft Amethyst (`signal-violet`)**: Flux guidance, Interest Income, Net P&L (`#b89aff` / `#5b37a8` / `#53357a`).
  - **Marigold Amber (`signal-amber`)**: Payables, Axis Bank, Operating Expenses, Upcoming Due (`#f4b457` / `#8a4a00` / `#824906`).
  - **Terracotta Copper (`signal-copper`)**: Off-ledger / TBD, Unreconciled Items, Outflow, Interest Paid (`#ef8f64` / `#9c3c13` / `#883816`).
  - **Coral Crimson (`signal-rose`)**: Overdue, Negative Balance, Errors (`#ff7f96` / `#a81d37` / `#8f2035`).
  - **Burnished Brass (`signal-brass`)**: Historical Archive, Recent Activity, Projected Interest (`#e3c572` / `#705305` / `#6b4f08`).
- **Accent Presets**: `Indigo Sky` (default), `Cobalt`, `Iris`, `Brass`, `Vermilion`.
- **Green Rule**: Strictly **< 1–2%** green (`0%` across Night, Day, Classic, and Print UI palettes, charts, navigation, buttons, and success states). Positive/verified states pair non-green accent/azure colour + proprietary icon + explicit text label (`Balanced`, `Resolved`, `Confirmed`, `Yes`).

## 4. Motion & Dashboard Interactivity

- Shared springs in `src/lib/motion.ts` wrapped in `<MotionConfig reducedMotion="user">`.
- All financial KPI and chart cards in both `CommandCentre` (Overview) and `DashboardView` (Reports) use `TiltCard` for staggered Framer Motion entrances and calm GPU-only 3D hover tilt (`rotateX`/`rotateY` + cursor sheen), disabled automatically under `prefers-reduced-motion` and touch pointers.
- Reference-video upgrades applied where existing data fits: interaction control states (01), dotted donuts with time/account cross-filtering (02), bar/line/area charts in ṚTA palette (04), pointer-reactive logo particle silhouette (05), rearrangeable keyboard-accessible KPI cards (07), 3D depth party carousel (08/14), compact status dots with labels (09), clickable aging severity donut (10), and transient `FluxLoadingParticle` (13).

## 5. Accessibility Checklist

- WCAG 2.2 AA contrast verified across Night, Day, and Classic modes and all 5 accent presets.
- Minimum `44px` tap targets on primary navigation, header actions, and form controls.
- Colour is never used alone — every status pairs icon + text + colour.
- Proper `aria-hidden="true"` when icons accompany text; `role="img"` + `aria-label` when standalone.
- Keyboard navigation: skip link, `⌘K`/`Ctrl+K` Find, `Escape` dismissal, carousel arrows, KPI reorder buttons, and visible focus outlines.
- `@media print` renders clean light-paper statements and reports with zero blurred figures.
- All secondary views (`Parties`, `Close & rules`, `Script Vault`, `Sheets Sync`, `Statement Modal`, `Date Range Filter`) have been swept to zero green tokens (`0%` emerald / `#0f5132`).
- Internal (non-user-facing) reference coverage handoff record: [`REFERENCE_COVERAGE.md`](./REFERENCE_COVERAGE.md).
