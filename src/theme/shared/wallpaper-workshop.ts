export const STEAM_WORKSHOP_ID = /^\d{1,16}$/

export type WallpaperWorkshopFilter = 'all' | 'video' | 'scene'

export function readWallpaperWorkshopFilter(value: unknown): WallpaperWorkshopFilter | undefined {
  const filter = typeof value === 'string' ? value.trim() : ''
  if (filter === 'all' || filter === 'video' || filter === 'scene') return filter
}

export interface WallpaperWorkshopItem {
  id: string
  title: string
  kind: 'video' | 'scene' | 'cover'
  hasPreview: boolean
  tags: string[]
}
