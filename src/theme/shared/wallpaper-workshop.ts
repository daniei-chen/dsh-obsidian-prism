export const STEAM_WORKSHOP_ID = /^\d{1,16}$/

export type WallpaperWorkshopFilter = 'all' | 'video' | 'scene'
export type WallpaperWorkshopDeclaredType = 'video' | 'scene'
export type WallpaperWorkshopKind = 'video' | 'scene' | 'cover'

export const WALLPAPER_WORKSHOP_REJECTION_REASONS = [
  'not-a-directory',
  'symlink',
  'outside-root',
  'unreadable',
  'project-unreadable',
  'project-invalid',
  'unsupported-type',
  'declared-type-mismatch',
  'missing-media',
  'invalid-preview',
  'invalid-video',
] as const

export type WallpaperWorkshopRejectionReason = (typeof WALLPAPER_WORKSHOP_REJECTION_REASONS)[number]

export type WallpaperWorkshopRootSource =
  | 'steam-root'
  | 'steamapps-library-folders'
  | 'config-library-folders'

export interface WallpaperWorkshopScanStats {
  total: number
  video: number
  scene: number
  web: number
  filtered: number
  scannedDirs: number
  candidateCount: number
  playable: number
  coverOnly: number
  truncated: boolean
  rejected: Record<WallpaperWorkshopRejectionReason, number>
}

export interface WallpaperWorkshopDetectedCandidate {
  id: string
  source: WallpaperWorkshopRootSource
  totalDirs: number
  videoCount: number
}

export function readWallpaperWorkshopFilter(value: unknown): WallpaperWorkshopFilter | undefined {
  const filter = typeof value === 'string' ? value.trim() : ''
  if (filter === 'all' || filter === 'video' || filter === 'scene') return filter
}

export interface WallpaperWorkshopItem {
  id: string
  title: string
  kind: WallpaperWorkshopKind
  hasPreview: boolean
  tags: string[]
  declaredType?: WallpaperWorkshopDeclaredType
  playable?: boolean
  coverOnly?: boolean
  previewExt?: string
  sizeBytes?: number
}

export function createEmptyWallpaperWorkshopStats(): WallpaperWorkshopScanStats {
  return {
    total: 0,
    video: 0,
    scene: 0,
    web: 0,
    filtered: 0,
    scannedDirs: 0,
    candidateCount: 0,
    playable: 0,
    coverOnly: 0,
    truncated: false,
    rejected: Object.fromEntries(WALLPAPER_WORKSHOP_REJECTION_REASONS.map(reason => [reason, 0])) as Record<WallpaperWorkshopRejectionReason, number>,
  }
}

export function cloneWallpaperWorkshopStats(stats: WallpaperWorkshopScanStats): WallpaperWorkshopScanStats {
  return { ...stats, rejected: { ...stats.rejected } }
}

export function workshopDeclaredType(item: Pick<WallpaperWorkshopItem, 'kind' | 'declaredType'>): WallpaperWorkshopDeclaredType {
  return item.declaredType ?? (item.kind === 'scene' ? 'scene' : 'video')
}

export function workshopIsPlayable(item: Pick<WallpaperWorkshopItem, 'kind' | 'playable'>): boolean {
  return item.playable ?? item.kind === 'video'
}

export function workshopIsCoverOnly(item: Pick<WallpaperWorkshopItem, 'kind' | 'coverOnly'>): boolean {
  return item.kind !== 'scene' && (item.coverOnly ?? item.kind === 'cover')
}

export function workshopItemRank(item: Pick<WallpaperWorkshopItem, 'kind' | 'declaredType' | 'playable'>): number {
  const declaredType = workshopDeclaredType(item)
  const playable = workshopIsPlayable(item)
  if (declaredType === 'video' && playable) return 0
  if (declaredType === 'scene' && playable) return 1
  if (declaredType === 'video') return 2
  if (declaredType === 'scene') return 3
  return 4
}

export function compareWorkshopItems(
  a: Pick<WallpaperWorkshopItem, 'id' | 'title' | 'kind' | 'declaredType' | 'playable'>,
  b: Pick<WallpaperWorkshopItem, 'id' | 'title' | 'kind' | 'declaredType' | 'playable'>,
): number {
  const rank = workshopItemRank(a) - workshopItemRank(b)
  if (rank !== 0) return rank
  const title = a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true })
  if (title !== 0) return title
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function sortWorkshopItems<T extends Pick<WallpaperWorkshopItem, 'id' | 'title' | 'kind' | 'declaredType' | 'playable'>>(
  items: readonly T[],
): T[] {
  return [...items].sort(compareWorkshopItems)
}
