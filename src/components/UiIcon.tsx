import type { ReactNode } from 'react'

type IconName = 'play' | 'pause' | 'more' | 'warning' | 'copy' | 'check' | 'pen' | 'star' | 'close' | 'up' | 'down' | 'left' | 'right' | 'phone' | 'download' | 'calendar' | 'clock' | 'people' | 'settings' | 'gear' | 'dashboard' | 'folder' | 'register' | 'sort' | 'sun' | 'moon' | 'contrast' | 'home' | 'briefcase' | 'cart' | 'building' | 'truck' | 'chart' | 'receipt' | 'search' | 'rotate' | 'ruler' | 'scale' | 'sheets' | 'plus' | 'minus' | 'fit'

const part = (name: string, d: string) => <path data-part={name} d={d} />
/** Icons with pieces that move on their own (lib/iconMotion.ts). At rest they look the same as one drawing. */
const pieces: Partial<Record<IconName, ReactNode>> = {
  register: <><path d="M4 3h16v18H4V3Z" />{part('line1', 'M8 8h8')}{part('line2', 'M8 12h8')}{part('line3', 'M8 16h5')}</>,
  briefcase: <>{part('base', 'M4 13h16v7H4v-7Z')}{part('lid', 'M4 13V8h16v5M9 8V4h6v4')}</>,
  clock: <><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z" />{part('minute', 'M12 7v5')}{part('hour', 'm12 12 4 2')}</>,
  receipt: <><path d="M5 21V3h14v18M9 8h6m-6 4h6" />{part('edge', 'M5 21l3-2 2 2 2-2 2 2 2-2 3 2')}</>,
  building: <><g data-part="above">{part('body', 'M5 20V5h9v15m0-10h5v10M8 9h3m-3 4h3')}</g><path d="M3 20h18" /></>,
  chart: <><path d="M3 20h18" />{part('bar1', 'M5 20v-6h3v6')}{part('bar2', 'M10.5 20v-10h3v10')}{part('bar3', 'M16 20v-15h3v15')}</>,
}

export default function UiIcon({ name }: { name: IconName }) {
  const paths: Partial<Record<IconName, string>> = {
    more: 'M4 6h16M4 12h16M4 18h16',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 5 5',
    rotate: 'M20 12a8 8 0 1 1-2.5-5.8L20 8.5M20 3v5.5h-5.5',
    ruler: 'M2 8h20v8H2V8Zm4 0v4m4-4v3m4-3v4m4-4v3',
    scale: 'M4 7v10M20 7v10M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3',
    sheets: 'M4 7h12v14H4V7Zm4-4h12v14',
    play: 'M8 5v14l11-7L8 5Z',
    pause: 'M9 5v14m6-14v14',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    home: 'm4 11 8-7 8 7v9h-5v-6H9v6H4v-9Z',
    cart: 'M3 5h3l2 10h10l2-7H7m2 11v.1m8-.1v.1',
    truck: 'M2 5h12v12H2V5Zm12 4h4l4 4v4h-8V9ZM7 15.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
    gear: 'M9.5 2h5l.5 2.5 2 1.2 2.5-.8L22 9.2 20 11v2l2 1.8-2.5 4.3-2.5-.8-2 1.2-.5 2.5h-5L9 19.5l-2-1.2-2.5.8L2 14.8 4 13v-2L2 9.2l2.5-4.3 2.5.8 2-1.2L9.5 2Zm2.5 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
    contrast: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
    sort: 'M8 4v16m-4-4 4 4 4-4m4 4V4m-4 4 4-4 4 4',
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0-5v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    moon: 'M20 14A9 9 0 0 1 10 4a9 9 0 1 0 10 10Z',
    calendar: 'M4 5h16v16H4V5Zm0 5h16M8 3v4m8-4v4',
    people: 'M9 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM3 21v-4a6 6 0 0 1 12 0v4m2-17a3 3 0 0 1 0 6m2 11v-4a6 6 0 0 0-2-4',
    settings: 'M4 7h16M4 17h16M8 4v6m8 4v6',
    dashboard: 'M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7Z',
    folder: 'M3 5h7l2 3h9v13H3V5Z',
    warning: 'M12 3 2 21h20L12 3Zm0 6v5m0 3v.2',
    copy: 'M8 8h12v13H8V8ZM16 8V3H3v13h5',
    check: 'm5 12 4 4L19 6',
    pen: 'm15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14l-1 7 1-1Z',
    star: 'm12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4L2.8 9.7l6.4-.9L12 3Z',
    close: 'm6 6 12 12M18 6 6 18',
    up: 'm6 15 6-6 6 6',
    down: 'm6 9 6 6 6-6',
    download: 'M12 3v12m-6-6 6 6 6-6M4 16v5h16v-5',
    left: 'm15 6-6 6 6 6',
    right: 'm9 6 6 6-6 6',
    phone: 'M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2C10 21 3 14 3 5a2 2 0 0 1 2-2Z',
  }
  return <svg className="ui-icon" data-icon={name} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><g data-part="all">{pieces[name] ?? <path d={paths[name]} />}</g>{name === 'contrast' && <path d="M12 3a9 9 0 0 0 0 18V3Z" fill="currentColor" stroke="none" />}</svg>
}
