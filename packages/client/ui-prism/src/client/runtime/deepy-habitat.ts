/** Local-time scenery adapted from Prism's pinned 11-prop companion habitat. */
import type { PrismHabitatMode } from '../../shared/schema.ts'
import type { DEEPY_HABITAT_ART } from '../assets/habitat-props.ts'

type HabitatProp = keyof typeof DEEPY_HABITAT_ART
const POOLS = {
  night: ['lamp', 'lantern', 'candle', 'campfire', 'crystal', 'starjar'],
  morning: ['coffee', 'cactus', 'books'],
  afternoon: ['cactus', 'coffee', 'books', 'vinyl', 'crystal'],
  evening: ['lantern', 'lamp', 'starjar', 'candle', 'vinyl'],
} as const satisfies Record<string, readonly HabitatProp[]>

/**
 * Resolve scenery on a companion repaint without a separate timer or session subscription.
 * @param mode - Persisted manual, automatic, or disabled scenery selection.
 * @param nowMs - Local device wall time in milliseconds.
 * @param waiting - Actual native pending approval or question; automatic scenery shows an hourglass.
 * @returns A bundled scenery ID, or null when scenery is disabled.
 */
export function resolveDeepyHabitat(mode: PrismHabitatMode, nowMs: number, waiting: boolean): HabitatProp | null {
  if (mode === 'off') return null
  if (mode !== 'auto') return mode
  if (waiting) return 'hourglass'
  const hour = new Date(nowMs).getHours()
  const pool = hour >= 21 || hour < 6 ? POOLS.night : hour < 11 ? POOLS.morning : hour < 17 ? POOLS.afternoon : POOLS.evening
  return pool[Math.abs(Math.floor(nowMs / 86_400_000) * 7 + hour) % pool.length] ?? pool[0]
}
