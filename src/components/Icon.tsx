const PATHS = {
  library: 'M5 4v16M9.5 4v16M14 5l4.5 14.5M3.5 20h17',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  pen: 'M4 20l1-4.2L15.8 5l3.2 3.2L8.2 19 4 20zM13.6 7.2l3.2 3.2',
  highlighter: 'M9.5 13.5l6.6-8.3 3.9 3.1-6.6 8.3zM9.5 13.5L8 17.6l3.5-.9M4 21h9',
  eraser: 'M8.5 20h11.5M5.4 14.6l8.2-9.2 6 5.3-8.2 9.3H8.2zM9.6 10l6 5.3',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  stamp: 'M9.5 4h5v5.2l2.2 4.3H7.3l2.2-4.3zM5 17h14v3H5z',
  link: 'M5 18a7.5 7.5 0 0 1 7.5-7.5H19M15 6.5l4 4-4 4',
  undo: 'M8 6.5L4 10.5l4 4M4 10.5h9.5a5 5 0 0 1 0 10H11',
  redo: 'M16 6.5l4 4-4 4M20 10.5h-9.5a5 5 0 0 0 0 10H13',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  metronome: 'M9.2 3h5.6L19 21H5zM12 15.5l5.2-9.5M7.6 15.5h8.8',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  up: 'M6 14.5l6-6 6 6',
  down: 'M6 9.5l6 6 6-6',
  trash: 'M5 7h14M9.5 7V4h5v3M7 7l1 13h8l1-13',
  check: 'M5 12.5l4.5 4.5L19 7',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  finger: 'M9 12V5.5a1.5 1.5 0 0 1 3 0V11M12 10.5V9a1.5 1.5 0 0 1 3 0v2.5M15 11.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.8a5 5 0 0 1-4-2l-2.9-3.9A1.5 1.5 0 0 1 6.7 13.2L9 15.5',
  play: 'M8 5l11 7-11 7z',
  stop: 'M7 7h10v10H7z',
  mic: 'M12 4a3 3 0 0 1 3 3v4a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v3.5',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  duplicate: 'M8 8h11v11H8zM5 16V5h11M13.5 11v5M11 13.5h5',
  paste: 'M9 4h6v3H9zM15 5.5h3V21H6V5.5h3M9 12h6M9 16h4',
  shape: 'M4 20L11 6M14 5h6v6h-6zM17.5 14a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  lasso: 'M12 4c5 0 8.5 2.4 8.5 5.5S17 15 12 15 3.5 12.6 3.5 9.5 7 4 12 4zM7.5 14.2c-1.5 1.4-1.6 3.3-.3 4.3s3.5.6 3.8-1.2c.2-1.5-1.5-1.8-2.3-.9',
  snip: 'M6.5 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6.5 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8.6 8.4L20 17M8.6 15.6L20 7',
  grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  crop: 'M6 2.5V18h15.5M2.5 6H18v15.5',
  lock: 'M6 11h12v9.5H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11M12 14.5v2.5',
  camera: 'M3.5 8h4l1.8-2.5h5.4L16.5 8h4v11.5h-17zM12 10.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  face: 'M12 3.5a7 8.5 0 1 1 0 17 7 8.5 0 0 1 0-17zM9.3 10.3h.01M14.7 10.3h.01M9.5 15c1.5 1.3 3.5 1.3 5 0M2.5 12h1.5M20 12h1.5',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.3 15.3L20 20',
  upload: 'M12 16V4.5M7 9.5l5-5 5 5M5 20h14',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  eyeOff: 'M4 4l16 16M9.9 5.8A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.3 7.3C3.9 9.1 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.4 9.4 0 0 0 4.4-1.1M10 10a3 3 0 0 0 4.2 4.1',
  layers: 'M12 3.5l9 4.5-9 4.5-9-4.5zM3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5',
  sliders: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  rotate: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.5H15',
  pages: 'M7 3.5h8l4 4V17H7zM15 3.5V7.5h4M4 7v13.5h11',
  split: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4',
  contents: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  pause: 'M8.5 5v14M15.5 5v14',
  rename: 'M4 20h16M6 16l1-4 8.5-8.5 3 3L10 15l-4 1z',
  folder: 'M3.5 6h6.2l2 2.2h8.8V19h-17z',
  note: 'M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7l-6 6h-7a2 2 0 0 1-2-2zM19.5 13.5h-4a2 2 0 0 0-2 2v4M8 8.5h8M8 12h4',
  flag: 'M6 21V4M6 4.5h11.5l-3 4 3 4H6',
  turn: 'M6 4h8l4 4v12H6zM14 4v4h4M9 15h6.5M13 12.5l2.5 2.5-2.5 2.5',
  goto: 'M4 5v14M8 12h12M15 7l5 5-5 5',
  back: 'M19 18a7.5 7.5 0 0 0-7.5-7.5H5M9 6.5l-4 4 4 4',
  cut: 'M4.5 4.5h15v15h-15zM4.5 4.5l15 15M19.5 4.5l-15 15',
  loupe: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.3 15.3L20 20M10.5 7.8v5.4M7.8 10.5h5.4',
  print: 'M7 9V4h10v5M7 17H4.5V9h15v8H17M7 14h10v6H7z',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  whiteout: 'M4.5 4.5h12v5h-12zM16.5 7H20v5h-8v3M10.5 15h3v6h-3z',
  contrast: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 3.5v17M12 8h7.4M12 12h8.5M12 16h7.4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : name === 'grip' ? 2.6 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
