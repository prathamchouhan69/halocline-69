import type { SVGProps } from 'react';

/**
 * ṚTA by KARM — Proprietary Custom SVG Icon Language
 *
 * Construction grammar (derived from the KARM/ṚTA orbital-craft identity):
 * - Optical grid: 24 × 24 with 2.0 px outer breathing room (crisp at 16–24 px).
 * - Primary stroke: 1.6 px, round caps & joins for calm organic-tech precision.
 * - Engraved detail layer (`d2`): 1.15 px secondary contour at 0.58 opacity.
 * - Anchor nodes (`dots`): 1.15 px filled circle marking focal order/energy points.
 * - Zero borrowed packs (no Lucide, Material, Feather, Font Awesome, or emojis).
 */

export type KarmIconState =
  | 'default'
  | 'hover'
  | 'active'
  | 'pressed'
  | 'selected'
  | 'disabled'
  | 'loading'
  | 'error'
  | 'warning'
  | 'success'
  | 'flux-thinking'
  | 'flux-responding';

interface GlyphDef {
  /** Primary structural contour (1.6 px stroke). */
  p: string;
  /** Optional secondary engraved detail (1.15 px, 58% opacity). */
  d?: string;
  /** Optional anchor nodes `[cx, cy, r]` for proprietary KARM balance signature. */
  n?: ReadonlyArray<readonly [number, number, number]>;
}

const glyphs = {
  /* ── Brand & Intelligence ── */
  brand: {
    p: 'M12 2.8 19.6 7.2v9.6L12 21.2 4.4 16.8V7.2L12 2.8Z',
    d: 'M4.8 12.6c2.4-2.1 4.9-2.1 7.2 0s4.8 2.1 7.2 0M12 2.8v6.2',
    n: [[12, 12, 1.45]],
  },
  flux: {
    p: 'M12 3.2v4.6m0 8.4v4.6M3.2 12h4.6m8.4 0h4.6',
    d: 'M6.4 6.4 9 9m6 6 2.6 2.6m0-11.2L15 9M9 15l-2.6 2.6',
    n: [[12, 12, 1.6]],
  },
  fluxThinking: {
    p: 'M12 3.5a8.5 8.5 0 0 1 8.5 8.5M12 20.5A8.5 8.5 0 0 1 3.5 12',
    d: 'M12 6.8l4.5 5.2-4.5 5.2-4.5-5.2L12 6.8Z',
    n: [[12, 12, 1.35], [12, 3.5, 1.05], [12, 20.5, 1.05]],
  },
  fluxResponding: {
    p: 'M5 12c2.2-3.6 4.7-3.6 7 0s4.8 3.6 7 0',
    d: 'M3.5 8.8c3-3.2 5.9-3.2 8.5 0m8.5 6.4c-3 3.2-5.9 3.2-8.5 0',
    n: [[12, 12, 1.5]],
  },
  lifeScan: {
    p: 'M4 8.5V5.5L6.5 4h2m7 0h2L20 5.5v3m0 7v3L17.5 20h-2m-7 0h-2L4 18.5v-3',
    d: 'M7.5 12c1.4-2.8 3-4.2 4.5-4.2s3.1 1.4 4.5 4.2c-1.4 2.8-3 4.2-4.5 4.2S8.9 14.8 7.5 12Z',
    n: [[12, 12, 1.3]],
  },
  assist: {
    p: 'M12 3.5c.8 4.6 3.9 7.7 8.5 8.5-4.6.8-7.7 3.9-8.5 8.5-.8-4.6-3.9-7.7-8.5-8.5 4.6-.8 7.7-3.9 8.5-8.5Z',
    d: 'M18.2 4v3m-1.5-1.5h3',
    n: [[12, 12, 1.1]],
  },

  /* ── Navigation & Workspace ── */
  overview: {
    p: 'M3.5 6.2 7.8 3.5l4.2 2.3v5.4H3.5V6.2Zm10.5-.4L17.2 3.5l3.3 2.3v5.4H14V5.8Zm-10.5 7.4h8.2v5l-4.1 2.3-4.1-2.3v-5Zm10.2 0h6.8v5l-3.4 2.3-3.4-2.3v-5Z',
    n: [[7.8, 7.6, 0.9]],
  },
  tasks: {
    p: 'M4.5 6.5 7 4h11l1.5 2v12L17 20H6l-1.5-2V6.5Z',
    d: 'M8 10.5l2 2 4.2-4.2M8 15.6h7.2',
  },
  projects: {
    p: 'M3.5 7.2 6.2 4.5h4.2l1.8 2h6.8l1.5 1.8v9.8l-2 2H5.5l-2-2V7.2Z',
    d: 'M3.5 10.2h17M8.5 14.2h7',
    n: [[7.2, 7.6, 0.9]],
  },
  approvals: {
    p: 'M12 3 4.2 6.2v5.4c0 4.6 3.2 7.6 7.8 9.4 4.6-1.8 7.8-4.8 7.8-9.4V6.2L12 3Z',
    d: 'M8.4 11.8l2.5 2.5 4.8-5.1',
  },
  documents: {
    p: 'M5.5 5 8 3h8l3.5 3.5V19L17 21H7.5l-2-2V5Z',
    d: 'M14 3v4h4M8.5 11.2h7m-7 3.4h7m-7 3.4h4.5',
  },
  files: {
    p: 'M7 4.2 9.2 2.5h8.2L20 5v11.5l-2 2H9l-2-2V4.2Z',
    d: 'M4.2 7.5v11.8L6.5 21.5h9',
    n: [[13.5, 8.8, 0.95]],
  },
  messages: {
    p: 'M4 6.5 6.5 4.5h11L20 6.5v8.2l-2.5 2H9.8L5.5 20v-3.3H4V6.5Z',
    d: 'M8.2 9.6h7.6m-7.6 3.2h4.6',
  },
  notifications: {
    p: 'M18 9a6 6 0 0 0-12 0c0 6-2.5 6.5-2.5 8.5h17c0-2-2.5-2.5-2.5-8.5Z',
    d: 'M9.8 20a2.4 2.4 0 0 0 4.4 0M12 2.5v1.6',
    n: [[12, 9, 1]],
  },
  bell: {
    p: 'M18 9a6 6 0 0 0-12 0c0 6-2.5 6.5-2.5 8.5h17c0-2-2.5-2.5-2.5-8.5Z',
    d: 'M9.8 20a2.4 2.4 0 0 0 4.4 0M12 2.5v1.6',
  },

  /* ── Analytics, Charts & Reports ── */
  reports: {
    p: 'M3.5 19.5h17M6 16.5v-4.2l2.6-1.8v6m3 0V8.2l2.8-1.8v10.1m2.9 0V5.2l2.7-1.6v12.9',
    n: [[7.3, 8.2, 0.9], [13, 4.4, 0.9]],
  },
  analytics: {
    p: 'M4 18.8h16M5.2 15.2l4.4-4.2 3.8 2.6 5.4-6.4',
    d: 'M15.8 7.2h3v3',
    n: [[9.6, 11, 1.1], [13.4, 13.6, 1.1], [18.8, 7.2, 1.1]],
  },
  charts: {
    p: 'M12 3.6a8.4 8.4 0 1 0 8.4 8.4H12V3.6Z',
    d: 'M14.5 3.8a8.4 8.4 0 0 1 5.7 5.7h-5.7V3.8Z',
    n: [[12, 12, 1.2]],
  },

  /* ── Finance, Ledger & Zoho Books ── */
  finance: {
    p: 'M7 5.2h10M7 9.2h10M11.6 5.2c2.2 0 3.6 1.2 3.6 3s-1.4 3-3.6 3H7.4L14.8 19',
    d: 'M4 12a8 8 0 0 1 1.4-4.5M20 12a8 8 0 0 1-1.4 4.5',
  },
  invoices: {
    p: 'M5.5 3.8h13v16.4l-2.2-1.4-2.1 1.4-2.2-1.4-2.2 1.4-2.1-1.4-2.2 1.4V3.8Z',
    d: 'M9 8h6M9 11.4h6M9 14.8h3.5',
  },
  payments: {
    p: 'M3.5 7.5 6 5h12l2.5 2.5v9L18 19H6l-2.5-2.5v-9Z',
    d: 'M3.5 10h17M14.5 14.5h3',
    n: [[8.2, 14.5, 1.15]],
  },
  zohoBooks: {
    p: 'M4.5 5.8 7.5 4h4v15.5h-4l-3 1.2V5.8Zm15 0-3-1.8h-4v15.5h4l3 1.2V5.8Z',
    d: 'M12 4v15.5M6.8 8.8h2.6m5.2 0h2.6m-10.4 3.5h2.6m5.2 0h2.6',
  },
  entry: {
    p: 'M14 4H6L3.5 6.5v13H17v-6.5M8.5 14.5l1-3.8 8.4-7.6 2.8 2.8-8.2 7.8-4 .8Z',
    d: 'M15 6.2l2.8 2.8M6.5 8.5h4.2',
  },
  cash: {
    p: 'M3.5 7.5 6.2 4.8h14.3v14.4H3.5V7.5Z',
    d: 'M3.5 8.2h17m0 3.6h-4.6l-1.8 2 1.8 2h4.6',
    n: [[16.4, 13.8, 0.85]],
  },
  incoming: {
    p: 'M18.5 5.5v13h-13M17.8 17.8 6.2 6.2M6.2 12.6V6.2h6.4',
    n: [[17.8, 17.8, 1.1]],
  },
  outgoing: {
    p: 'M5.5 18.5v-13h13M6.2 6.2l11.6 11.6M17.8 11.4v6.4h-6.4',
    n: [[6.2, 6.2, 1.1]],
  },
  transfer: {
    p: 'M4.2 8.2h14.2l-3.6-3.6M19.8 15.8H5.6l3.6 3.6',
    d: 'M12 10.6v2.8',
  },
  note: {
    p: 'M4.5 6.2 7.2 3.5h12.3v12l-4.8 5H4.5V6.2Z',
    d: 'M14.7 20.5v-5h4.8M8 8.5h7.6m-7.6 3.6h7.6',
  },

  /* ── People, Operations, Sites & Supply ── */
  parties: {
    p: 'M12 12.4H6.2l-2.7 2.8v4h11.4v-4l-2.9-2.8Zm-2.8-8.9 2.8 1.9v3.8l-2.8 1.9-2.8-1.9V5.4l2.8-1.9Z',
    d: 'M16.2 4.6l2.6 1.8v2.8l-2 1.6m1 2 2.7 2v4.4H17',
  },
  customers: {
    p: 'M12 4.2a3.3 3.3 0 1 1 0 6.6 3.3 3.3 0 0 1 0-6.6Zm-6.8 15v-2.6l3.2-2.6h7.2l3.2 2.6v2.6',
    n: [[12, 16.5, 0.9]],
  },
  suppliers: {
    p: 'M12 3.2 19.6 7.5v9L12 20.8l-7.6-4.3v-9L12 3.2Z',
    d: 'M4.4 7.5 12 11.8l7.6-4.3M12 11.8v9',
  },
  hr: {
    p: 'M8.5 5a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6ZM3.8 18.8v-2.4l2.4-2.1h4.6l2.4 2.1v2.4',
    d: 'M15.8 6.5a2.2 2.2 0 1 1 0 4.4M16.5 14l2.4 1.9v2.9',
  },
  attendance: {
    p: 'M4.5 6.8 7 4.5h12.5v15h-15V6.8Z',
    d: 'M8 2.8v3m8-3v3M4.5 9.2h15M8.5 14.2l2.1 2.1 4.4-4.2',
  },
  transport: {
    p: 'M3.5 7.5h10.8v9.2H3.5V7.5Zm10.8 2.8h4l2.2 2.6v3.8h-6.2',
    d: 'M7.5 18.6a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Zm9.6 0a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Z',
  },
  sites: {
    p: 'M3.5 19.5h17M5.5 19.5V8.5L12 4.2l6.5 4.3v11',
    d: 'M9.5 19.5v-5.2h5v5.2M9.5 10.5h5',
    n: [[12, 7.6, 0.9]],
  },
  inventory: {
    p: 'M4.2 6.8h15.6v12.4H4.2V6.8Zm-1 0 2.5-3h12.6l2.5 3',
    d: 'M9.5 11.2h5m-5 3.6h5',
  },

  /* ── Rules, Controls, Security & Connectivity ── */
  rules: {
    p: 'M12 3.2 4.5 6.2v5.6c0 4.2 3 7.2 7.5 9 4.5-1.8 7.5-4.8 7.5-9V6.2L12 3.2Z',
    d: 'M8.5 12l2.5 2.5 4.6-5.2',
  },
  security: {
    p: 'M6 10.8h12v8.8l-2 1.4H8l-2-1.4v-8.8Zm2.8 0V7.5a3.2 3.2 0 1 1 6.4 0v3.3',
    n: [[12, 15.2, 1.3]],
  },
  settings: {
    p: 'M12 8.2 15.2 10v4L12 15.8 8.8 14v-4L12 8.2Z',
    d: 'M12 3.2v2.4m0 12.8v2.4M4.4 7.6l2.1 1.2m11 6.4 2.1 1.2M4.4 16.4l2.1-1.2m11-6.4 2.1-1.2',
    n: [[12, 12, 1.1]],
  },
  profile: {
    p: 'M12 3.5 19.2 7.8v8.4L12 20.5l-7.2-4.3V7.8L12 3.5Z',
    d: 'M12 8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Zm-4 8.2c.9-1.9 2.3-2.8 4-2.8s3.1.9 4 2.8',
  },
  filter: {
    p: 'M4 5.5h16l-6.2 6.8v6.2l-3.6-2v-4.2L4 5.5Z',
    d: 'M7 8.5h10',
  },
  sliders: {
    p: 'M5 20v-6.5m0-4V4m7 16v-8.5m0-4V4m7 16v-4.5m0-4V4',
    d: 'M2.5 13.5h5m2-6h5m2 8h5',
    n: [[5, 11.5, 1.2], [12, 9.5, 1.2], [19, 13.5, 1.2]],
  },
  script: {
    p: 'M8 6.5 3.2 12 8 17.5m8-11 4.8 5.5L16 17.5',
    d: 'M13.6 4.5l-3.2 15',
  },
  sync: {
    p: 'M17.5 8.5a6.5 6.5 0 0 0-11-2L4 9m2.5 6.5a6.5 6.5 0 0 0 11 2L20 15',
    d: 'M4 4.8V9h4.2M20 19.2V15h-4.2',
    n: [[12, 12, 1.3]],
  },
  offline: {
    p: 'M3.5 3.5 20.5 20.5M8.5 16.5a5 5 0 0 1 7 0M5 12.8a9.8 9.8 0 0 1 5.1-2.5M19 12.8a9.8 9.8 0 0 0-2.2-1.7',
    n: [[12, 19.5, 1.1]],
  },
  wifiOff: {
    p: 'M3.5 3.5 20.5 20.5M8.5 16.5a5 5 0 0 1 7 0M5 12.8a9.8 9.8 0 0 1 5.1-2.5M19 12.8a9.8 9.8 0 0 0-2.2-1.7',
    n: [[12, 19.5, 1.1]],
  },
  search: {
    p: 'M11 4.2a6.8 6.8 0 1 1 0 13.6 6.8 6.8 0 0 1 0-13.6Zm5 11.8 4.4 4.4',
    d: 'M8.5 8.2a3.5 3.5 0 0 1 4.5-.6',
  },
  plus: {
    p: 'M12 4.8v14.4M4.8 12h14.4',
    n: [[12, 12, 1.05]],
  },
  right: {
    p: 'M4.5 12h14m-5.5-5.5L18.5 12 13 17.5',
  },
  diagonal: {
    p: 'M6.5 17.5 17.5 6.5M9 6.5h8.5V15',
  },
  chevron: {
    p: 'm9.2 5.5 6.2 6.5-6.2 6.5',
  },
  calendar: {
    p: 'M4.2 7 7 4.2h12.8v15.6H4.2V7Z',
    d: 'M4.2 9.2h15.6M8.2 3v3m7.6-3v3M8.2 13.2h2m3.6 0h2m-7.6 3.4h2',
  },
  layers: {
    p: 'm12 3.4 8.5 4.6-8.5 4.6L3.5 8 12 3.4Z',
    d: 'M3.5 12.2 12 16.8l8.5-4.6M3.5 16l8.5 4.6 8.5-4.6',
  },
  cube3d: {
    p: 'M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6L12 3.2Z',
    d: 'M4.4 7.6 12 12l7.6-4.4M12 12v8.8',
    n: [[12, 12, 1.35]],
  },
  close: {
    p: 'M6 6l12 12M18 6 6 18',
  },
  menu: {
    p: 'M4 6.5h16M4 12h11.5M4 17.5h16',
    n: [[19, 12, 1]],
  },
  reset: {
    p: 'M4.5 11.2A7.8 7.8 0 1 1 7 17.8M4.5 5.2v6h6',
  },
  check: {
    p: 'm4.5 12.4 4.8 4.8L19.5 6.8',
  },
  success: {
    p: 'M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6L12 3.2Z',
    d: 'm8.4 12.2 2.6 2.6 4.8-5.1',
  },
  warning: {
    p: 'M12 3.6 3.4 18.2l1.2 2h14.8l1.2-2L12 3.6Z',
    d: 'M12 9.2v4.6',
    n: [[12, 16.9, 1]],
  },
  error: {
    p: 'M7.6 3.6h8.8l4 4v8.8l-4 4H7.6l-4-4V7.6l4-4Z',
    d: 'm9.2 9.2 5.6 5.6m0-5.6-5.6 5.6',
  },
  loading: {
    p: 'M12 3.5a8.5 8.5 0 0 1 8.5 8.5',
    d: 'M12 3.5a8.5 8.5 0 1 0 8.5 8.5',
    n: [[20.5, 12, 1.15]],
  },
  return: {
    p: 'M19 5.5v7.5H5.2m4-4L5.2 13l4 4',
  },
  remove: {
    p: 'M4.5 6.5h15M9 6.5V3.8h6v2.7m2.8 0-.9 14H7.1l-.9-14',
    d: 'M10 10.6v6.2m4-6.2v6.2',
  },
  download: {
    p: 'M12 3.5v11.5m-4-4 4 4 4-4M4.5 16v3.5h15V16',
  },
  upload: {
    p: 'M12 15V3.5M8 7.5l4-4 4 4M4.5 16v3.5h15V16',
  },
  copy: {
    p: 'M8.5 9.8 10.5 7.8h9v12h-11v-10Z',
    d: 'M4.5 14.8V6.2l2-2h8.2',
  },
  newFile: {
    p: 'M5 6.2 7.5 3.5h8.5l3.5 3.5v13.5H5V6.2Z',
    d: 'M12 11v5m-2.5-2.5h5',
  },
  signOut: {
    p: 'M12.5 4.8H4.8v14.4h7.7M9.2 12h10.4m-3.6-3.6 3.6 3.6-3.6 3.6',
  },
  print: {
    p: 'M6.5 9V3.8h11V9M6.5 17.5H4.8a1.8 1.8 0 0 1-1.8-1.8v-5a1.8 1.8 0 0 1 1.8-1.8h14.4a1.8 1.8 0 0 1 1.8 1.8v5a1.8 1.8 0 0 1-1.8 1.8h-1.7M6.5 14.2h11v6h-11v-6Z',
    n: [[17.2, 11.6, 0.85]],
  },
  bookmark: {
    p: 'M6.2 4h11.6v16.5L12 16.2l-5.8 4.3V4Z',
    d: 'M12 7.6v3.8',
  },
  share: {
    p: 'M4.5 12.8v6.8h15v-6.8M12 14.2V4.2m-3.8 3.8L12 4.2l3.8 3.8',
  },
  mic: {
    p: 'M12 3.2a2.9 2.9 0 0 1 2.9 2.9v5.8a2.9 2.9 0 0 1-5.8 0V6.1A2.9 2.9 0 0 1 12 3.2Z',
    d: 'M5.5 11.8a6.5 6.5 0 0 0 13 0M12 18.3v2.7m-3 0h6',
  },
  micOff: {
    p: 'M3.5 3.5 20.5 20.5M9.1 9.1v2.8a2.9 2.9 0 0 0 4.8 2.1M14.9 9.2V6.1a2.9 2.9 0 0 0-5.4-1.4',
    d: 'M18.5 11.8a6.5 6.5 0 0 1-1.1 3.6M5.5 11.8a6.5 6.5 0 0 0 9.9 5.5M12 18.3v2.7m-3 0h6',
  },
  eye: {
    p: 'M2.6 12s3.5-6.2 9.4-6.2S21.4 12 21.4 12s-3.5 6.2-9.4 6.2S2.6 12 2.6 12Z',
    d: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    n: [[12, 12, 1]],
  },
  eyeOff: {
    p: 'M3.5 3.5 20.5 20.5M10.5 10.5a2.1 2.1 0 0 0 3 3M9.8 5.2A9.4 9.4 0 0 1 12 5c5.9 0 9.4 7 9.4 7a16 16 0 0 1-2.5 3.2',
    d: 'M6.6 6.8C4 8.6 2.6 12 2.6 12s3.5 6.6 9.4 6.6c1.5 0 3-.4 4.2-1',
  },
  edit: {
    p: 'M11 4.2H5.5l-1.7 1.8v12.8l1.7 1.4h12.8l1.5-1.5v-5.5M18 3l3 3-8.6 8.6-3.8.8.8-3.8L18 3Z',
  },
  grip: {
    p: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    n: [
      [9, 6, 1.15],
      [15, 6, 1.15],
      [9, 12, 1.15],
      [15, 12, 1.15],
      [9, 18, 1.15],
      [15, 18, 1.15],
    ],
  },
  theme: {
    p: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
    d: 'M12 3.5v17',
    n: [[15.8, 9.6, 1], [15.8, 14.4, 1]],
  },
  sun: {
    p: 'M12 8.2a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6Z',
    d: 'M12 2.8v2.2m0 14v2.2M2.8 12H5m14 0h2.2M5.5 5.5l1.6 1.6m9.8 9.8 1.6 1.6m0-13-1.6 1.6m-9.8 9.8-1.6 1.6',
  },
  moon: {
    p: 'M19.2 14.4A7.6 7.6 0 0 1 9.6 4.8a8.2 8.2 0 1 0 9.6 9.6Z',
    n: [[16.5, 6.2, 1]],
  },
  classic: {
    p: 'M5 4.2h14v15.6H5V4.2Z',
    d: 'M8.5 4.2v15.6M11.5 8.5h4.5m-4.5 3.5h4.5m-4.5 3.5h3',
  },
} satisfies Record<string, GlyphDef>;

export type MarkName = keyof typeof glyphs;

const STATE_CLASSES: Record<KarmIconState, string> = {
  default: '',
  hover: 'scale-[1.06]',
  active: 'text-signal-accent',
  pressed: 'scale-[0.92]',
  selected: 'text-signal-accent',
  disabled: 'opacity-40',
  loading: 'rta-icon-loading',
  error: 'text-signal-rose',
  warning: 'text-signal-amber',
  success: 'text-signal-accent',
  'flux-thinking': 'rta-icon-flux-thinking text-signal-accent',
  'flux-responding': 'rta-icon-flux-responding text-signal-accent',
};

export interface KarmIconProps extends SVGProps<SVGSVGElement> {
  name: MarkName;
  state?: KarmIconState;
  /** Accessible name when the icon is standalone (omits aria-hidden). */
  label?: string;
}

export function Mark({ name, state = 'default', label, className = '', ...props }: KarmIconProps) {
  const glyph: GlyphDef = glyphs[name];
  const stateCls = STATE_CLASSES[state] || '';
  const mergedClass = `transition-transform duration-150 ease-out motion-reduce:transition-none ${stateCls} ${className}`.trim();

  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      className={mergedClass}
      {...props}
    >
      <path d={glyph.p} />
      {glyph.d && <path d={glyph.d} strokeWidth="1.15" opacity="0.62" />}
      {glyph.n?.map(([cx, cy, r], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
      ))}
    </svg>
  );
}

/** Alias exporting the brand-first name alongside Mark for new screens. */
export const KarmIcon = Mark;

const bind = (name: MarkName) => (props: SVGProps<SVGSVGElement>) => <Mark {...props} name={name} />;

export const ArrowRight = bind('right');
export const ArrowUpRight = bind('diagonal');
export const Plus = bind('plus');
export const Search = bind('search');
export const Calendar = bind('calendar');
export const X = bind('close');
export const RotateCcw = bind('reset');
export const Sparkles = bind('assist');
export const Check = bind('check');
export const AlertTriangle = bind('warning');
export const CornerDownLeft = bind('return');
export const Trash2 = bind('remove');
export const Download = bind('download');
export const Sheet = bind('note');
export const Copy = bind('copy');
export const ArrowDownToLine = bind('download');
export const ArrowUpFromLine = bind('upload');
export const ExternalLink = bind('diagonal');
export const FilePlus2 = bind('newFile');
export const Link2 = bind('sync');
export const LogOut = bind('signOut');
export const Printer = bind('print');
export const Bookmark = bind('bookmark');
export const Share2 = bind('share');
export const WifiOff = bind('wifiOff');
export const Mic = bind('mic');
export const MicOff = bind('micOff');
export const Eye = bind('eye');
export const EyeOff = bind('eyeOff');
export const Pencil = bind('edit');
export const SlidersHorizontal = bind('sliders');
export const Bell = bind('bell');
export const KARM_ICON_NAMES = Object.keys(glyphs) as MarkName[];
