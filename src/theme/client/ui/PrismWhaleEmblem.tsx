/**
 * DeepSeek Whale + Prism Refraction Brand Emblem (`viewBox="0 0 24 24"`).
 * Respects `logoInk` (`'accent' | 'foreground'`) and `accentTone === 'mono'`
 * grayscale styling across sidebar, hero, settings header, and home greeting.
 */

import { useId } from 'react'
import type { PrismAccentTone, PrismLogoInk } from '../../shared/schema.ts'

/** Props for {@link PrismWhaleEmblem}. */
export interface PrismWhaleEmblemProps {
  /** Rendered width/height edge in pixels (default `24`). */
  size?: number | undefined
  /** Optional host class name (e.g. `HeroShell` swim animation class). */
  className?: string | undefined
  /** Ink mode (`'accent'` uses DeepSeek cobalt + prism refraction; `'foreground'` uses `currentColor`). */
  logoInk?: PrismLogoInk | undefined
  /** Active Prism accent tone (`'mono'` enforces grayscale monochrome styling). */
  accentTone?: PrismAccentTone | undefined
}

/** 24x24 DeepSeek Whale silhouette SVG path (`PRISM_SPEC.md` §7.1). */
export const WHALE_BODY_PATH =
  'M22 5c0 0-1 1-1 1-1 0-2 1-2 1 0-1-1-1-1-1-1 0-1-1-2-2 0 0-1 1-1 2 0 1 1 2 2 3 0 0-1 0-2 0-1-1-1-2-2-2 0 0-1-2-1-2 1 0-2 0-3 0 0 0-2 0-3 0-1 0-3 1-4 2 0 2-1 4 0 6 0 2 1 3 3 5 1 1 3 2 5 2 2-1 3-1 5-2 0 0 1 0 1 0 1 0 1 0 2 0 0 0-1-1-2-1 1-2 3-3 3-7 0 0 1-1 2-1 1-1 2-2 2-3 0 0 0 0 0-1zM12 17c-2-1-3-2-3-2-1 0 0 2 0 2 0 0-2 0-2 0-1 0-2-1-3-3-1-1-1-2-1-4 0 0 1 0 2 0 1 0 3 1 4 2 1 1 2 2 2 3 1 1 2 2 2 2 1 1-1 1-1 1zM12.5 11.6a.3.3 0 1 1 .6 0 .3.3 0 1 1-.6 0z'

/**
 * Render the DeepSeek Whale + Prism Refraction vector mark.
 * @param props - Presentation & theme ink properties.
 * @returns Accessible SVG emblem element (`aria-hidden="true"`).
 */
export function PrismWhaleEmblem({
  size = 24,
  className,
  logoInk = 'accent',
  accentTone = 'follow',
}: PrismWhaleEmblemProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const bodyGradId = `ag-whale-body-${uid}`
  const prismGradId = `ag-whale-prism-${uid}`
  const isMono = accentTone === 'mono'
  const isInk = logoInk === 'foreground'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      data-ag-prism-whale-emblem=""
      data-logo-ink={logoInk}
      data-accent-tone={accentTone}
      style={isMono ? { filter: 'grayscale(1)' } : undefined}
    >
      {!isInk && (
        <defs>
          <linearGradient id={bodyGradId} x1="2" y1="4" x2="22" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--dsw-alias-brand-primary, #4D6BFE)" />
            <stop offset="58%" stopColor="var(--ag-prism-cobalt, #4285F4)" />
            <stop offset="100%" stopColor="var(--ag-prism-iris, #6E8BFF)" />
          </linearGradient>
          <linearGradient id={prismGradId} x1="14" y1="1.5" x2="22.5" y2="8" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--ag-prism-cobalt, #38BDF8)" />
            <stop offset="48%" stopColor="var(--ag-prism-iris, #9B72CB)" />
            <stop offset="100%" stopColor="var(--ag-prism-amber, #FBBC04)" />
          </linearGradient>
        </defs>
      )}
      <path
        d={WHALE_BODY_PATH}
        fill={isInk ? 'currentColor' : `url(#${bodyGradId})`}
      />
      <polygon
        points="16.4,2.2 19.2,4.4 16.4,6.4 14.3,4.4"
        fill={isInk ? 'currentColor' : `url(#${prismGradId})`}
        fillOpacity={isInk ? 0.42 : 0.9}
      />
      <path
        d="M5.2 10.6c1.9-1.4 4.8-1.4 7.1.3"
        stroke={isInk ? 'currentColor' : 'var(--ag-prism-cobalt, #86A2FF)'}
        strokeWidth="1.05"
        strokeLinecap="round"
        strokeOpacity={isInk ? 0.35 : 0.68}
      />
    </svg>
  )
}
