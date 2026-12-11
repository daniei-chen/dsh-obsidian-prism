export interface WallpaperLayout {
  scene: 'home' | 'conv'
  narrow: boolean
  seatLeft: number
  seatTop: number
  seatWidth: number
  seatHeight: number
  colLeft: number
  colRight: number
  colWidth: number
  plaqueLeft: number
  convInputTop: number
  convInputHeight: number
  [key: string]: number | string | boolean
}
export function measureLayoutMetrics(doc: Document, win: Window): WallpaperLayout
