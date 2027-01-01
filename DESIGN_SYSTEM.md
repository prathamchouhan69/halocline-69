# ṚTA Design System

A concise reference for the visual tokens, reusable UI primitives, theming, motion physics, and accessibility rules powering **ṚTA by KARM**.

## Themes & Accent Presets

Managed by `ThemeProvider` (`src/theme/ThemeProvider.tsx`) and defined in `src/theme/tokens.css`:

- **Modes**: `Dark` (default), `Light`, and `System` (follows `prefers-color-scheme`). Persisted in `localStorage` (`rta_theme_mode_v2`, auto-migrating legacy `rta_theme`).
- **Accent presets** (`rta_accent_v1`, WCAG AA calibrated for both dark and light modes):
  - `cyan` — Electric Cyan (default)
  - `lime` — Signal Lime
  - `berry` — Bright Berry
  - `amber` — Warm Amber
  - `lavender` — Crisp Iris
- Updating `data-accent` on `<html>` updates `--color-signal-accent`, `--color-signal-accent-hover`, and `--color-signal-action` across **both** the main Overview shell and all `ledger-skin` screens (Entry, Parties, Reports, Close & Rules, Apps Script).

## Typography & Layout

- **Display**: `--font-display` for hero figures, headings, and avatars.
- **Body**: `--font-body` for microcopy, tables, and form inputs.
- **Monospace**: `--font-mono` with `tabular-nums` for INR figures and keyboard shortcuts.
- **Mobile-first navigation**: Fixed bottom tab bar (`Home`, `Parties`, primary `+` `Entry`, `Reports`, `More`) with safe-area padding and `>= 44px` touch targets.
- **Desktop navigation**: Persistent left sidebar (`236px`) with collapsible `Tools & Sync`, theme cycler, and profile trigger.

## Reusable Primitives (`src/components/ui/index.tsx`)

- **`Button`**: Variants `primary`, `secondary`, `ghost`, `danger`; sizes `sm`, `md`, `lg`; optional `haptic` vibration feedback.
- **`Card`**: Rounded `2xl` container bound to `--color-signal-panel` and `--color-signal-line`.
- **`Avatar`**: Custom emoji or initial monogram rendered inside an accent-bordered surface.
- **`BottomSheet`**: Drag-to-dismiss mobile drawer (handle-scoped via `useDragControls` so body scroll is never hijacked) and centered desktop dialog with Escape handling and scroll lock.
- **`ToastProvider` / `useToast`**: Accessible `aria-live="polite"` notifications with haptic pulses for `success`, `info`, and `error`.
- **`ViewSkeleton`**: GPU-composited shimmer loader for lazy-loaded views.
- **`EmptyState`**: Consistent empty-state layout with icon, heading, description, and optional action.
- **`ConfettiBurst`**: Lightweight GPU-only (`transform` + `opacity`) celebration burst on posted entries.

## Motion & Haptics (`src/lib/motion.ts`)

- Shared springs: `SPRINGS.snappy`, `SPRINGS.bouncy`, `SPRINGS.sheet`, `SPRINGS.tab`.
- View transitions: `PAGE_TRANSITION` (`AnimatePresence mode="wait"`).
- Haptics: `triggerHaptic()` safely calls `navigator.vibrate` only when supported.
- **Reduced motion**: Wrapped globally in `<MotionConfig reducedMotion="user">`; confetti and shimmer gracefully disable or settle to simple fades when `prefers-reduced-motion: reduce` is enabled.

## Privacy & Local Analytics

- **Privacy blur**: Header & profile toggle blurs rupee figures locally (`rta_privacy_mode_v1`).
- **Share Snapshot**: `ShareSnapshotSheet` builds an anonymized summary card without party names or phone numbers.
- **Analytics** (`src/lib/analytics.ts`): Privacy-first, device-only event counters (`rta_local_analytics_v1`) with zero external tracking scripts.

## Accessibility Checklist

- WCAG 2.2 AA contrast across dark and light modes and all 5 accent presets.
- Minimum `44px` tap targets on primary navigation, header icons, and form controls.
- Skip link (`Skip to content`), keyboard shortcuts (`⌘K` / `Ctrl+K` Find), `Escape` to dismiss dialogs/sheets, and `aria-current="page"` navigation states.
- Print CSS (`@media print` in `src/index.css`) renders crisp light-paper statements and reports without blank pages.
