import type { SVGProps } from 'react';

const geometry = {
  brand: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-8.5 9.6c2.6-2.4 5.9-2.4 8.5 0s5.9 2.4 8.5 0M12 3v6.2',
  flux: 'M12 3v5m0 8v5M3 12h5m8 0h5M6.2 6.2l3.1 3.1m5.4 5.4 3.1 3.1m0-11.6-3.1 3.1m-5.4 5.4-3.1 3.1',
  overview: 'M3 5.5 8 3l4 2v6H3V5.5Zm12-.5 3-2 3 2v6h-6V5Zm-12 9h9v5l-4 2-5-2v-5Zm12 0h6v5l-3 2-3-2v-5Z',
  entry: 'M14 4H6L3 7v13h15v-7M8 15l1-4 9-8 3 3-9 8-4 1Zm7-9 3 3',
  parties: 'M12 12H6l-3 3v4h12v-4l-3-3Zm-3-9 3 2v4l-3 2-3-2V5l3-2Zm7 1 3 2v3l-2 2m1 2 3 2v4h-3',
  rules: 'M12 3 4 6v6c0 4 3 7 8 9 5-2 8-5 8-9V6l-8-3Zm-4 9 3 3 5-6',
  reports: 'M3 20h18M5 16v-4l3-2v6m3 0V8l3-2v10m3 0V5l3-2v13',
  script: 'M8 6 3 12l5 6m8-12 5 6-5 6m-3-15-2 18',
  sync: 'M12 7c1.5-2.1 3.4-3 5.3-2.4 2.6.8 4.2 3.9 3.7 7.4-.5 3.4-2.5 6.4-5.1 6.5-1.5.1-2.8-.7-3.9-2.1m0-9.4C10.5 4.9 8.6 4 6.7 4.6 4.1 5.4 2.5 8.5 3 12c.5 3.4 2.5 6.4 5.1 6.5 1.5.1 2.8-.7 3.9-2.1m0-9.4 3.2 5-3.2 4.4L8.8 12 12 7Z',
  search: 'M14.9 5.1a6.9 6.9 0 1 0 0 9.8 6.9 6.9 0 0 0 0-9.8ZM15 15l5 5',
  plus: 'M12 5v14M5 12h14',
  right: 'M4 12h15m-6-6 6 6-6 6',
  diagonal: 'M6 18 18 6M8 6h10v10',
  chevron: 'm9 5 6 7-6 7',
  calendar: 'M4 7 7 4h13v16H4V7Zm0 2h16M8 3v3m8-3v3m-8 7h2m4 0h2m-8 4h2',
  layers: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5',
  cash: 'M3 7 6 4h15v15H3V7Zm0 1h18m0 4h-5l-2 2 2 2h5',
  incoming: 'M19 5v14H5m13-1L5 5m0 7V5h7',
  outgoing: 'M5 19V5h14m-13 1 13 13m0-7v7h-7',
  transfer: 'M4 8h15l-4-4m5 12H5l4 4',
  note: 'M4 6 7 3h13v13l-5 5H4V6Zm11 15v-5h5M8 8h8m-8 4h8',
  close: 'm6 6 12 12M18 6 6 18',
  menu: 'M4 6h16M4 12h12M4 18h16',
  reset: 'M4 11a8 8 0 1 1 2.5 7M4 5v6h6',
  assist: 'M12 3c.6 5 3.1 7.4 8 9-4.9 1.6-7.4 4-8 9-.6-5-3.1-7.4-8-9 4.9-1.6 7.4-4 8-9Zm7 0v4m-2-2h4',
  check: 'm4 12 5 5L20 6',
  warning: 'M12 3 3 18l1 2h16l1-2-9-15Zm0 6v4m0 3h.01',
  return: 'M19 5v8H5m4-4-4 4 4 4',
  remove: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  upload: 'M12 15V3M8 7l4-4 4 4M4 16v4h16v-4',
  copy: 'M8 10l2-2h10v12H8V10Zm-4 5V6l2-2h9',
  newFile: 'M4 6 7 3h9l4 4v14H4V6Zm7 6v5m-2.5-2.5h5',
  signOut: 'M13 5H4v14h9m-3-7h11m-4-4 4 4-4 4',
  print: 'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6v-7Z',
  bookmark: 'M6 4h12v17l-6-4-6 4V4Z',
  share: 'M4 12v8h16v-8m-4-5-4-4-4 4m4-4v13',
  wifiOff: 'M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.7M19 13a10 10 0 0 0-2.1-1.7M12 20h.01',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-7 9a7 7 0 0 0 14 0m-7 7v3m-3 0h6',
  micOff: 'M2 2l20 20M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M19 12a7 7 0 0 1-1.1 3.7M5 12a7 7 0 0 0 10.6 6M12 19v3m-3 0h6',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  eyeOff: 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a16.8 16.8 0 0 1-2.5 3.4M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7c1.6 0 3.1-.4 4.4-1',
  edit: 'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z',
  sliders: 'M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Zm-8.2 13a2 2 0 0 0 4.4 0',
} as const;

export type MarkName = keyof typeof geometry;

export function Mark({ name, ...props }: SVGProps<SVGSVGElement> & { name: MarkName }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      <path d={geometry[name]} />
    </svg>
  );
}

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
