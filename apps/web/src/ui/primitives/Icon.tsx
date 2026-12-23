import type { SVGProps } from 'react';

/**
 * The icon set, drawn inline.
 *
 * Inline rather than an icon font or a sprite: SEC-3.2 forbids CDN assets, and
 * a font would ship several hundred glyphs to deliver twelve. `currentColor`
 * throughout, so an icon takes its colour from the text beside it and no icon
 * needs a colour of its own.
 *
 * All on a 16-unit grid at 1.5 stroke, which is what makes them look like one
 * family rather than twelve separate drawings.
 */

type IconProps = SVGProps<SVGSVGElement> & { readonly size?: number };

function Svg({ size = 16, children, ...rest }: IconProps) {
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
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const Icons = {
  dashboard: (p: IconProps) => (
    <Svg {...p}>
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="3" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="7" width="5" height="7" rx="1" />
    </Svg>
  ),
  invoice: (p: IconProps) => (
    <Svg {...p}>
      <path d="M3.5 1.5h9v13l-2-1.2-2 1.2-2-1.2-2 1.2z" />
      <path d="M6 5h4M6 8h4" />
    </Svg>
  ),
  purchase: (p: IconProps) => (
    <Svg {...p}>
      <path d="M2 3h2l1.6 7.5h6.6L14 5H5" />
      <circle cx="6.5" cy="13" r="1" />
      <circle cx="12" cy="13" r="1" />
    </Svg>
  ),
  parties: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="6" cy="5.5" r="2.5" />
      <path d="M1.5 14c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2" />
      <path d="M11 4.2a2.4 2.4 0 0 1 0 4.6M12.2 13.6c0-1.6-.5-2.8-1.4-3.6" />
    </Svg>
  ),
  bank: (p: IconProps) => (
    <Svg {...p}>
      <path d="M1.5 6.5 8 2.5l6.5 4" />
      <path d="M3 7v5.5M6.3 7v5.5M9.7 7v5.5M13 7v5.5" />
      <path d="M1.5 14h13" />
    </Svg>
  ),
  inventory: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8 1.8 14 5v6L8 14.2 2 11V5z" />
      <path d="M2 5l6 3.2L14 5M8 8.2V14" />
    </Svg>
  ),
  asset: (p: IconProps) => (
    <Svg {...p}>
      <rect x="2.5" y="3" width="11" height="7" rx="1" />
      <path d="M1 13h14M6.5 10v3M9.5 10v3" />
    </Svg>
  ),
  returns: (p: IconProps) => (
    <Svg {...p}>
      <path d="M3 1.5h7l3 3v10H3z" />
      <path d="M5.5 9.2l1.8 1.8 3.4-3.8" />
    </Svg>
  ),
  reports: (p: IconProps) => (
    <Svg {...p}>
      <path d="M2 14V8M6 14V3.5M10 14v-4M14 14V6" />
    </Svg>
  ),
  compliance: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8 1.5 13.5 4v4.2c0 3.1-2.2 5.4-5.5 6.3-3.3-.9-5.5-3.2-5.5-6.3V4z" />
      <path d="m5.8 8 1.6 1.6L10.4 6.5" />
    </Svg>
  ),
  settings: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v1.8M8 12.7v1.8M14.5 8h-1.8M3.3 8H1.5M12.6 3.4l-1.3 1.3M4.7 11.3l-1.3 1.3M12.6 12.6l-1.3-1.3M4.7 4.7 3.4 3.4" />
    </Svg>
  ),
  search: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.4 10.4 3.1 3.1" />
    </Svg>
  ),
  menu: (p: IconProps) => (
    <Svg {...p}>
      <path d="M2 4h12M2 8h12M2 12h12" />
    </Svg>
  ),
  plus: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8 3v10M3 8h10" />
    </Svg>
  ),
  chevronDown: (p: IconProps) => (
    <Svg {...p}>
      <path d="m4 6 4 4 4-4" />
    </Svg>
  ),
  chevronRight: (p: IconProps) => (
    <Svg {...p}>
      <path d="m6 4 4 4-4 4" />
    </Svg>
  ),
  check: (p: IconProps) => (
    <Svg {...p}>
      <path d="m3 8.5 3.5 3.5L13 4.5" />
    </Svg>
  ),
  close: (p: IconProps) => (
    <Svg {...p}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Svg>
  ),
  sun: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1v1.5M8 13.5V15M15 8h-1.5M2.5 8H1M12.9 3.1l-1 1M4.1 11.9l-1 1M12.9 12.9l-1-1M4.1 4.1l-1-1" />
    </Svg>
  ),
  moon: (p: IconProps) => (
    <Svg {...p}>
      <path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z" />
    </Svg>
  ),
  warning: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8 2.2 14.8 13.5H1.2z" />
      <path d="M8 6.5v3M8 11.5h.01" />
    </Svg>
  ),
  trash: (p: IconProps) => (
    <Svg {...p}>
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" />
    </Svg>
  ),
  download: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8 2v8M4.5 7 8 10.5 11.5 7M2.5 13.5h11" />
    </Svg>
  ),
  logout: (p: IconProps) => (
    <Svg {...p}>
      <path d="M6 2.5H3.5v11H6M10 5l3 3-3 3M13 8H6.5" />
    </Svg>
  ),
} as const;

export type IconName = keyof typeof Icons;
