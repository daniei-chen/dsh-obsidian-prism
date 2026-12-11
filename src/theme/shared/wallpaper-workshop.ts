export const STEAM_WORKSHOP_ID = /^\d{1,16}$/

export interface WallpaperWorkshopItem {
  id: string
  title: string
  kind: 'video' | 'scene' | 'cover'
  hasPreview: boolean
  tags: string[]
}
