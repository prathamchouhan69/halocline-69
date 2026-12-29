import type { SVGProps } from 'react';

const geometry = {
  brand: 'M12 2.8 21 8v8l-9 5.2L3 16V8L12 2.8Zm0 0v18.4M3 8l9 5 9-5M7.5 5.4v8l9 5.2',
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
