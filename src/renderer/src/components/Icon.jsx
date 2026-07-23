/**
 * A tiny, consistent icon set drawn at 16px with a 1.5px stroke.
 * Inline SVG keeps the app dependency-free and offline.
 */
const PATHS = {
  files: 'M4 2.5h5.5L13 6v7.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z M9.5 2.5V6H13',
  git: 'M8 3.2v4.1 M8 8.7v4.1 M8 5.5a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z M8 13.3a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z M8 7.3c0-1.6 4-1 4-3.2',
  terminal: 'M3 12.5h10 M3.5 4l3.5 3.5L3.5 11',
  chevron: 'M6 4l4 4-4 4',
  folder:
    'M2.5 4.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7.5Z',
  file: 'M4.5 2.5h5L12 5v8a.8.8 0 0 1-.8.8H4.5a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8Z M9.5 2.5V5H12',
  close: 'M4.5 4.5l7 7 M11.5 4.5l-7 7',
  plus: 'M8 3.5v9 M3.5 8h9',
  minus: 'M3.5 8h9',
  branch:
    'M5 3.5v6 M5 9.5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-1 M5 5a1.3 1.3 0 1 0 0-2.6A1.3 1.3 0 0 0 5 5Z M5 13.6a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Z M11 8.5a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Z',
  check: 'M3.5 8.5l3 3 6-7',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2.5v2.8h-2.8',
  discard: 'M8 13.5A5.5 5.5 0 1 0 2.5 8 M2.5 8V5 M2.5 8h3',
  sparkle:
    'M8 2l1.3 3.4L12.7 6.7 9.3 8 8 11.4 6.7 8 3.3 6.7 6.7 5.4 8 2Z M12.3 10.3l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5Z',
  send: 'M2.5 8.2L13.5 2.5 10.8 13.5 7.6 9.6 2.5 8.2Z M7.6 9.6L13.5 2.5',
  stop: 'M4.8 4.8h6.4v6.4H4.8Z',
  gear: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z M8 1.8v1.9 M8 12.3v1.9 M1.8 8h1.9 M12.3 8h1.9 M3.6 3.6l1.3 1.3 M11.1 11.1l1.3 1.3 M12.4 3.6l-1.3 1.3 M4.9 11.1l-1.3 1.3',
}

export function Icon({ name, size = 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
