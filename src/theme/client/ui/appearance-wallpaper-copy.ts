import type { PrismLocaleCode } from '../../shared/i18n.ts'

export const APPEARANCE_WALLPAPER_COPY: Record<PrismLocaleCode, {
  surfaces: string; auraStyle: string; auraStrength: string
}> = {
  'zh-CN': {
    surfaces: '壁纸启用时，光学效果可能影响界面表面的颜色。已保存的调色板仍可编辑。',
    auraStyle: '壁纸的「底部光晕」设置控制此效果是否显示；光晕样式仍可编辑。',
    auraStrength: '壁纸的「底部光晕」设置控制此效果是否显示；光晕强度仍可编辑。',
  },
  'zh-TW': {
    surfaces: '啟用桌布時，光學效果可能影響介面表面的色彩。已儲存的調色盤仍可編輯。',
    auraStyle: '桌布的「底部光暈」設定會控制此效果是否顯示；光暈樣式仍可編輯。',
    auraStrength: '桌布的「底部光暈」設定會控制此效果是否顯示；光暈強度仍可編輯。',
  },
  en: {
    surfaces: 'Wallpaper optics may affect interface surface colors while active. Your saved palette remains editable.',
    auraStyle: 'The wallpaper Bottom Aura option controls whether this effect appears. Your aura style remains editable.',
    auraStrength: 'The wallpaper Bottom Aura option controls whether this effect appears. Your aura strength remains editable.',
  },
  ja: {
    surfaces: '壁紙が有効な間は、光学効果が画面表面の色に影響することがあります。保存したパレットは引き続き編集できます。',
    auraStyle: '壁紙の「下部オーラ」設定でこの効果の表示を制御します。オーラのスタイルは編集できます。',
    auraStrength: '壁紙の「下部オーラ」設定でこの効果の表示を制御します。オーラの強さは編集できます。',
  },
  ko: {
    surfaces: '배경 화면이 켜져 있으면 광학 효과가 인터페이스 표면 색상에 영향을 줄 수 있습니다. 저장된 팔레트는 계속 편집할 수 있습니다.',
    auraStyle: '배경 화면의 하단 오라 옵션이 이 효과의 표시 여부를 제어합니다. 오라 스타일은 계속 편집할 수 있습니다.',
    auraStrength: '배경 화면의 하단 오라 옵션이 이 효과의 표시 여부를 제어합니다. 오라 강도는 계속 편집할 수 있습니다.',
  },
  es: {
    surfaces: 'La óptica del fondo puede afectar los colores de la interfaz mientras está activo. La paleta guardada sigue editable.',
    auraStyle: 'La opción Aura inferior del fondo controla si aparece este efecto. El estilo del aura sigue siendo editable.',
    auraStrength: 'La opción Aura inferior del fondo controla si aparece este efecto. La intensidad del aura sigue siendo editable.',
  },
  fr: {
    surfaces: 'Les effets du fond peuvent influencer les couleurs de l’interface lorsqu’il est actif. La palette reste modifiable.',
    auraStyle: 'L’option Aura inférieure du fond contrôle l’affichage de cet effet. Le style de l’aura reste modifiable.',
    auraStrength: 'L’option Aura inférieure du fond contrôle l’affichage de cet effet. L’intensité de l’aura reste modifiable.',
  },
  de: {
    surfaces: 'Die Wallpaper-Optik kann bei aktivem Hintergrund die Oberflächenfarben beeinflussen. Die gespeicherte Palette bleibt änderbar.',
    auraStyle: 'Die Option „Untere Aura“ des Wallpapers steuert die Anzeige. Der Aura-Stil bleibt bearbeitbar.',
    auraStrength: 'Die Option „Untere Aura“ des Wallpapers steuert die Anzeige. Die Aura-Stärke bleibt bearbeitbar.',
  },
  tr: {
    surfaces: 'Duvar kâğıdı etkinken optik efektler arayüz yüzey renklerini etkileyebilir. Kayıtlı palet düzenlenebilir.',
    auraStyle: 'Duvar kâğıdındaki Alt Aura seçeneği bu efektin görünmesini denetler. Aura stili düzenlenebilir.',
    auraStrength: 'Duvar kâğıdındaki Alt Aura seçeneği bu efektin görünmesini denetler. Aura gücü düzenlenebilir.',
  },
}
