export interface WinterLayer { readonly rows: readonly string[]; readonly ox: number; readonly oy: number }
export function buildWinterLayers(context?: {
  kind?: string
  poseKey?: string
  bodyKey?: string
  body?: WinterLayer | null
  clawLKey?: string
  clawRKey?: string
  tickIdx?: number
  reduced?: boolean
  crystal?: boolean
  hasTopProp?: boolean
}): WinterLayer[] | null
export const HAT_HIDE_POSES: ReadonlySet<string>
export const STATIC_POSES: ReadonlySet<string>
