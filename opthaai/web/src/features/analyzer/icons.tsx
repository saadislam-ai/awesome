/**
 * Extra icons used only by the analyzer (same style as components/ui/icons.tsx).
 * By Dr. Saad Islam
 */
import type { SVGProps } from 'react'

interface Props extends SVGProps<SVGSVGElement> {
  size?: number
}

function base(size: number | undefined, rest: SVGProps<SVGSVGElement>) {
  return {
    xmlns: 'http://www.w3.org/2000/svg',
    width: size ?? 20,
    height: size ?? 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: 'false' as const,
    ...rest,
  }
}

export const IconDownload = ({ size, ...rest }: Props) => (
  <svg {...base(size, rest)}>
    <path d="M12 3.5v11.5" />
    <path d="m7 10.5 5 5 5-5" />
    <path d="M4.5 19.5h15" />
  </svg>
)

export const IconClipboard = ({ size, ...rest }: Props) => (
  <svg {...base(size, rest)}>
    <rect x="6" y="4.5" width="12" height="16" rx="2" />
    <path d="M9.5 4.5V3.8c0-.7.5-1.3 1.2-1.3h2.6c.7 0 1.2.6 1.2 1.3v.7" />
    <path d="M9 11h6M9 15h4" />
  </svg>
)

export const IconLayers = ({ size, ...rest }: Props) => (
  <svg {...base(size, rest)}>
    <path d="m12 3 9 5-9 5-9-5 9-5Z" />
    <path d="m3 13 9 5 9-5" />
  </svg>
)
