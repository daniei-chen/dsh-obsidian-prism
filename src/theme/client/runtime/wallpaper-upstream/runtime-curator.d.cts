import type { ArtworkDna } from './optics-dna.cjs'
export interface CuratorHelpers {
  getThemeProfile(): { isLight: boolean; isWarm: boolean; scrimRgb: number[]; sidebarRgb: number[]; fgRgb: number[]; accentRgb: number[] }
  getCurrentMediaKey(): string
  sampleSourceDna(source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | undefined, options?: Record<string, unknown>): ArtworkDna
  buildCuratorSnapshot(): Record<string, unknown>
  broadcastCuratorSync(force?: boolean): number
  disposeDnaCanvas(): void
}
export function createCuratorHelpers(context: Record<string, unknown>): CuratorHelpers
export function parseHotkeySpec(spec: string): { alt: boolean; shift: boolean; ctrl: boolean; meta: boolean; key: string }
export function decodeBase64ToBytes(base64: string, window: Window): Uint8Array<ArrayBuffer>
