# Changelog

## Redesign, Merge & Bug Fixes (31 Dec 2026)

### Before / After Summary
- **Before**: Opened directly on the long Entry screen; single dark/day toggle with no accent personalization; flat mobile nav without primary action emphasis; native alerts/silent feedback on actions; no shareable snapshot or interactive onboarding; `BottomSheet` drag could conflict with scrolling; `layoutId` tab pills sat behind backdrop-blur bars; confetti unmounted early when entry drafts cleared.
- **After**: Lands on the live **Overview** dashboard (`₹1,55,950` net position, overdue queue, Share & Setup tour actions) with a floating glass **mobile bottom tab bar** pinning **`+` Entry** front and center. Full **Dark / Light / System** theming plus **5 WCAG AA accent presets** (`Cyan`, `Lime`, `Berry`, `Amber`, `Iris`).

### What Changed
- **Design System & Theme Engine** (`src/theme/tokens.css`, `src/theme/ThemeProvider.tsx`): Added semantic spacing/radius tokens, 5 calibrated accents propagating through both Overview and `ledger-skin` screens, system theme switching, and profile customization (`displayName` + emoji avatar).
- **UI Primitives & Motion** (`src/components/ui/index.tsx`, `src/lib/motion.ts`): Added `Button`, `Card`, `Avatar`, `BottomSheet` (handle-scoped drag-to-dismiss), `ToastProvider`, `ViewSkeleton`, `EmptyState`, and GPU-only `ConfettiBurst` wrapped in `<MotionConfig reducedMotion="user">`.
- **Onboarding, Profile & Share** (`OnboardingFlow.tsx`, `ProfileSheet.tsx`, `ShareSnapshotSheet.tsx`): 3-screen Setup tour with live balances & guest mode skip, personal profile/theme/privacy sheet, and anonymized balance snapshot sharing.
- **Core Screen Upgrades**:
  - `EntryView.tsx`: Quick amount tap chips (`+₹100` to `+₹5,000`), active-first party sorting, smooth scroll to draft preview, confetti + toast feedback on post, and clean copy.
  - `PartiesView.tsx`: Toast & local event feedback for monthly due memo generation, calculator memos, and WhatsApp reminder copies.
  - `CommandCentre.tsx`: Added `Share` and `Setup tour` header actions while preserving all live balance and overdue queue signals.
- **Bug Fixes**:
  - Fixed `layoutId` animated highlight stacking context (`z-0` / `z-10`) in both desktop sidebar and mobile bottom tab bar.
  - Fixed mobile bottom nav safe-area box height (`min-h-16` with `h-16` items).
  - Fixed `BottomSheet` drag gesture so body scrolling and desktop text selection work smoothly; switched generated ID to `useId()`.
  - Fixed `ConfettiBurst` unmounting immediately on voucher post by mounting at `EntryView` root.
  - Fixed `SheetsSyncModal` `Escape` key dismissal.
  - Fixed Print/PDF blank page issue in `src/index.css` `@media print`, added `Show all (15)` debtor toggle on Reports, and cleared stale `29 Dec` references.

### Preserved Contracts
- Exact 31 Dec 2026 double-entry balances untouched (`DR = CR = ₹3,77,900`, Debtors `₹3,48,700` + `₹21,500` interest, Creditors `₹2,21,950`, Liquid `₹7,700`, Net `₹1,55,950`).
- All 39 unit tests pass (`engine`, `extras`, `upgrades`, `webAndDocs`, `CommandCentre`, `cloudSync`).
- Cloud Sync, Google Sheets link, offline SMS parser, WhatsApp reminders, Print/PDF, and Apps Script Vault remain intact.

### Follow-Up Ideas
- Add swipe-to-remind / quick-receive gestures directly on mobile party rows.
- Add optional monthly interest collection streak badge in the Profile sheet.
- Export shareable snapshot card directly as a crisp PNG using Canvas for Instagram/WhatsApp status sharing.
- Extract a lightweight color-contrast unit test to automatically guard future accent presets.
