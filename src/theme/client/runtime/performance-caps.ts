/** Prism beta.10 dom-bus.js performance caps and adaptive DPR, GPL-3.0-only.
 * Source pinned at 6a8919dd41ee5db907692d79cbf7094f18787456.
 */
import type { PrismPerformanceMode, PrismTargetFps } from '../../shared/schema.ts'

const caps = (mode: PrismPerformanceMode, maxFps: number, minFrameGapMs: number,
  maxDpr: number, disableHeavyBlur: boolean, lowPriorityThrottleMs: number, chunkBudgetMs: number) =>
  Object.freeze({ mode, maxFps, minFrameGapMs, maxDpr, disableHeavyBlur, lowPriorityThrottleMs, chunkBudgetMs })

export const PRISM_PERFORMANCE_CAPS = Object.freeze({
  performance: caps('performance', 60, 14.5, 1, true, 200, 2.5),
  balanced: caps('balanced', 180, 0, 1.5, false, 180, 3.5),
  quality: caps('quality', 0, 0, 2, false, 160, 4.5),
})

/** The native settings and battery guard own the effective document mode. */
export function readPrismPerformanceCaps(doc?: Document) {
  const mode = doc?.documentElement.getAttribute('data-ag-cs-perf-mode')?.trim().toLowerCase()
  return PRISM_PERFORMANCE_CAPS[mode === 'eco' || mode === 'performance' ? 'performance' : mode === 'quality' ? 'quality' : 'balanced']
}

type HardwareHints = Pick<Navigator, 'hardwareConcurrency'> & { deviceMemory?: number }

export function adaptivePrismDprCap(doc: Document | undefined, baseCap: number): number {
  const profile = readPrismPerformanceCaps(doc)
  const cap = Number.isFinite(baseCap) && baseCap > 0 ? baseCap : profile.maxDpr
  if (profile.mode === 'performance') return Math.min(cap, 1)
  const hardware = doc?.defaultView?.navigator as HardwareHints | undefined
  const memory = hardware?.deviceMemory ?? 0
  const cores = hardware?.hardwareConcurrency ?? 0
  if (memory > 0 && memory <= 2) return Math.min(cap, 1)
  if (memory > 0 && memory <= 4 || cores > 0 && cores <= 4 && memory < 8) return Math.min(cap, 1.25)
  return cap
}

// beta.10 ui-runtime.js leaves headroom for animation-frame scheduling.
const TARGET_FRAME_GAPS = { native: 0, '60': 15.2, '120': 7.5, '180': 4.8 } satisfies Record<PrismTargetFps, number>

export function prismRimFrameGap(doc: Document | undefined, targetFps: PrismTargetFps): number {
  return Math.max(readPrismPerformanceCaps(doc).minFrameGapMs, TARGET_FRAME_GAPS[targetFps])
}
