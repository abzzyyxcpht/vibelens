import type { ReactNode } from 'react';

/** 20×20 线性图标：统一 1.5 线宽、圆头圆角；只用 currentColor。 */
const PATHS = {
  overview: (
    <>
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="11" y="3" width="6" height="6" rx="1" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </>
  ),
  architecture: (
    <>
      <circle cx="5" cy="5" r="2" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="7" cy="15" r="2" />
      <path d="M6.8 6.2l6.4-.4M6 7l.7 6M14 7.8l-5 5.4" />
    </>
  ),
  risks: (
    <>
      <path d="M10 3l7 14H3z" />
      <path d="M10 8v4M10 14h.01" />
    </>
  ),
  repair: (
    <>
      <path d="M4 16l6-6" />
      <path d="M12 4l4 4-3 3-4-4z" />
    </>
  ),
  timeline: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l3 2" />
    </>
  ),
  launch: (
    <>
      <path d="M10 3c3 2 5 5 5 9l-5 4-5-4c0-4 2-7 5-9z" />
      <circle cx="10" cy="9" r="1.5" />
    </>
  ),
  search: (
    <>
      <circle cx="9" cy="9" r="4.5" />
      <path d="m12.4 12.4 3.6 3.6" />
    </>
  ),
  command: (
    <>
      <path d="M4 6l4 4-4 4" />
      <path d="M10 14h6" />
    </>
  ),
  download: (
    <>
      <path d="M10 3.5V12" />
      <path d="M6.5 8.5 10 12l3.5-3.5" />
      <path d="M4 13.5V15a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 16 15v-1.5" />
    </>
  ),
  settings: (
    <>
      <path d="M3.5 6h6.4M14.6 6h1.9M3.5 14h1.9M9.6 14h6.9" />
      <circle cx="12.2" cy="6" r="2.1" />
      <circle cx="7.4" cy="14" r="2.1" />
    </>
  ),
  help: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M8.2 8a1.9 1.9 0 1 1 2.6 1.8c-.6.3-.8.7-.8 1.3" />
      <path d="M10 13.4h.01" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2.5" y="6" width="15" height="8.5" rx="1.5" />
      <path d="M5.5 9h.01M8.3 9h.01M11.1 9h.01M13.9 9h.01M5.5 11.5h.01M8.3 11.5h4.6M14.5 11.5h.01" />
    </>
  ),
  sun: (
    <>
      <circle cx="10" cy="10" r="3.2" />
      <path d="M10 3v1.6M10 15.4V17M3 10h1.6M15.4 10H17M5.05 5.05l1.13 1.13M13.82 13.82l1.13 1.13M5.05 14.95l1.13-1.13M13.82 6.18l1.13-1.13" />
    </>
  ),
  moon: <path d="M15.6 12.2A6 6 0 0 1 7.8 4.4a6 6 0 1 0 7.8 7.8Z" />,
  monitor: (
    <>
      <rect x="3" y="4" width="14" height="9.5" rx="1.4" />
      <path d="M7.5 16.5h5M10 13.5v3" />
    </>
  ),
  play: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M8.4 7.4v5.2l4.3-2.6Z" />
    </>
  ),
  refresh: <path d="M15.8 8.2A6 6 0 1 0 16 11.6M15.8 4.8v3.4h-3.4" />,
  file: (
    <>
      <path d="M6 3.2h5.3l3.2 3.2v10.4H6Z" />
      <path d="M11.3 3.2v3.3h3.2" />
    </>
  ),
  alert: (
    <>
      <path d="M10 3.2 17 16H3z" />
      <path d="M10 8v3.6M10 13.8h.01" />
    </>
  ),
  box: (
    <>
      <path d="M10 3 16.5 6.6v6.8L10 17l-6.5-3.6V6.6Z" />
      <path d="M3.6 6.7 10 10.2l6.4-3.5M10 10.2V16.8" />
    </>
  ),
  book: (
    <>
      <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H16v13.5H5.5A1.5 1.5 0 0 0 4 18Z" />
      <path d="M4 16.5A1.5 1.5 0 0 1 5.5 15H16" />
    </>
  ),
  zap: <path d="M11 3 4.5 11.2h5L9 17l6.5-8.2h-5Z" />,
  checkSquare: (
    <>
      <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="2" />
      <path d="m6.8 10.2 2.2 2.2 4.4-4.6" />
    </>
  ),
  link: (
    <path d="M8.2 11.8 11.8 8.2M6.6 9.4 5 11a3 3 0 0 0 4.2 4.2l1.6-1.6M13.4 10.6 15 9a3 3 0 0 0-4.2-4.2l-1.6 1.6" />
  ),
  eye: (
    <>
      <path d="M2.8 10s2.6-4.6 7.2-4.6S17.2 10 17.2 10s-2.6 4.6-7.2 4.6S2.8 10 2.8 10Z" />
      <circle cx="10" cy="10" r="2.2" />
    </>
  ),
  layers: (
    <path d="m10 3 7 3.8-7 3.8-7-3.8ZM3.6 10.4 10 13.9l6.4-3.5M3.6 13.6 10 17.1l6.4-3.5" />
  ),
  close: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />,
  check: <path d="m4.5 10.5 3.6 3.6 7.4-7.8" />,
  arrowRight: <path d="M4 10h11M11 5.8 15.2 10 11 14.2" />,
  info: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 9v4.2M10 6.6h.01" />
    </>
  ),
  locate: (
    <>
      <circle cx="10" cy="10" r="5.5" />
      <circle cx="10" cy="10" r="1.4" />
      <path d="M10 2.8v2.4M10 14.8v2.4M2.8 10h2.4M14.8 10h2.4" />
    </>
  ),
  flask: (
    <path d="M8 3h4M9 3v4.2L4.8 14.6A1.6 1.6 0 0 0 6.2 17h7.6a1.6 1.6 0 0 0 1.4-2.4L11 7.2V3M6.6 12.5h6.8" />
  ),
  shield: <path d="M10 3 16 5.4v4.8c0 3.3-2.5 5.7-6 6.8-3.5-1.1-6-3.5-6-6.8V5.4Z" />,
  award: (
    <>
      <circle cx="10" cy="8.6" r="4.6" />
      <path d="m7.2 12.4-1 4.4 3.8-1.8 3.8 1.8-1-4.4" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

interface IconProps {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function Icon({ name, size = 16, strokeWidth = 1.5, className }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
