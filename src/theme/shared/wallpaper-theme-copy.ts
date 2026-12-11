import type { PrismLocaleCode } from './i18n.ts'

// Label, notification and recovery action for the native light-theme transition.
export const WALLPAPER_THEME_COPY: Record<PrismLocaleCode, readonly [string, string, string]> = {
  en: ['Pause wallpaper when switching to Light', 'Wallpaper paused in Light mode', 'Restore wallpaper'],
  'zh-CN': ['切换到浅色时暂停壁纸', '已切换到浅色，壁纸已暂停', '恢复壁纸'],
  'zh-TW': ['切換到淺色時暫停桌布', '已切換到淺色，桌布已暫停', '恢復桌布'],
  ja: ['ライトに切り替えると壁紙を一時停止', 'ライトモードで壁紙を一時停止しました', '壁紙を復元'],
  ko: ['밝은 모드로 바꿀 때 배경화면 일시 정지', '밝은 모드에서 배경화면을 일시 정지했습니다', '배경화면 복원'],
  es: ['Pausar el fondo al cambiar a Claro', 'Fondo en pausa en modo Claro', 'Restaurar fondo'],
  fr: ['Mettre le fond en pause en passant au mode clair', 'Fond en pause en mode clair', 'Restaurer le fond'],
  de: ['Hintergrund beim Wechsel zu Hell pausieren', 'Hintergrund im hellen Modus pausiert', 'Hintergrund wiederherstellen'],
  tr: ['Açık moda geçerken duvar kâğıdını duraklat', 'Açık modda duvar kâğıdı duraklatıldı', 'Duvar kâğıdını geri getir'],
}
