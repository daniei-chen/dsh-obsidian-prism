// SPDX-License-Identifier: GPL-3.0-only
// Override precedence adapted from RMvdesi / Obsidian Prism beta.10,
// vendor/prism-dock/dock-tab-appearance.js (6a8919dd41ee5db907692d79cbf7094f18787456).
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismSettings } from '../../shared/schema.ts'

type Messages = readonly [layout: string, motion: string, battery: string, reduced: string,
  ambient: string, performance: string, fps: string, homeWallpaper: string, conversationWallpaper: string]

const copy: Record<PrismLocaleCode, Messages> = {
  'zh-CN': ['首页布局已关闭。切回经典或工作室后生效。', '动效已关闭。', '使用电池供电，省电设置已暂停动效。', '系统已开启“减少动态效果”。',
    '环境光强度为零。', '性能模式会降低渲染分辨率。', '性能模式下，涟漪的目标帧率上限为 60 FPS。',
    '壁纸启用时暂停首页涟漪和首页光效。', '壁纸启用时暂停对话涟漪；底部光晕由壁纸选项单独控制。'],
  'zh-TW': ['首頁版面已關閉。切回經典或工作室後生效。', '動作效果已關閉。', '使用電池供電，省電設定已暫停動作效果。', '系統已開啟「減少動態效果」。',
    '環境光強度為零。', '效能模式會降低渲染解析度。', '效能模式下，漣漪的目標影格率上限為 60 FPS。',
    '啟用桌布時會暫停首頁漣漪和首頁光效。', '啟用桌布時會暫停對話漣漪；底部光暈由桌布選項個別控制。'],
  en: ['Home layout is off. Choose Classic or Studio to use this effect.', 'Motion is off.', 'Battery saver has paused motion on battery power.', 'Reduce Motion is on in system settings.',
    'Ambient intensity is zero.', 'Performance mode reduces rendering resolution.', 'Performance mode limits the ripple target to 60 FPS.',
    'Wallpaper pauses the home ripples and home glow.', 'Wallpaper pauses conversation ripples; the bottom aura has a separate wallpaper control.'],
  ja: ['ホームがオフです。クラシックまたはスタジオで有効になります。', 'モーションがオフです。', 'バッテリー駆動中は省電力設定により一時停止します。', 'システムの視差効果の軽減が有効です。',
    '環境光の強度がゼロです。', 'パフォーマンスモードでは描画解像度を下げます。', 'パフォーマンスモードでは波紋の目標は最大 60 FPS です。',
    '壁紙使用中はホームの波紋と光の効果を停止します。', '壁紙使用中は会話の波紋を停止します。下部の光彩は壁紙側で個別に設定できます。'],
  ko: ['홈 레이아웃이 꺼져 있습니다. 클래식이나 스튜디오를 선택하세요.', '모션이 꺼져 있습니다.', '배터리 사용 중 절전 설정으로 모션이 일시 중지되었습니다.', '시스템에서 동작 줄이기를 사용 중입니다.',
    '주변광 강도가 0입니다.', '성능 모드는 렌더링 해상도를 낮춥니다.', '성능 모드에서 물결 효과의 목표는 최대 60 FPS입니다.',
    '배경화면이 켜져 있으면 홈 물결과 홈 광효과가 멈춥니다.', '배경화면이 켜져 있으면 대화 물결이 멈춥니다. 하단 광채는 배경화면 설정에서 별도로 제어합니다.'],
  es: ['Inicio desactivado. Elige Clásico o Estudio para usar este efecto.', 'Movimiento desactivado.', 'El ahorro de batería ha pausado el movimiento.', 'Reducir movimiento está activo en el sistema.',
    'La intensidad ambiental es nula.', 'El modo Rendimiento reduce la resolución de renderizado.', 'El modo Rendimiento limita las ondas a un objetivo de 60 FPS.',
    'El fondo pausa las ondas y el brillo de Inicio.', 'El fondo pausa las ondas de conversación; el aura inferior se controla por separado en los ajustes del fondo.'],
  fr: ['Accueil désactivé. Choisissez Classique ou Studio pour activer cet effet.', 'Animations désactivées.', 'L’économiseur de batterie suspend les animations.', 'La réduction des animations est activée dans le système.',
    'L’intensité ambiante est nulle.', 'Le mode Performance réduit la résolution de rendu.', 'Le mode Performance limite la cible des ondulations à 60 FPS.',
    'Le fond d’écran suspend les ondulations et la lueur de l’accueil.', 'Le fond d’écran suspend les ondulations des conversations ; l’aura inférieure a son propre réglage de fond.'],
  de: ['Startlayout aus. Für diesen Effekt Klassisch oder Studio wählen.', 'Bewegung ist ausgeschaltet.', 'Der Energiesparmodus pausiert Bewegungen im Akkubetrieb.', 'Das System reduziert Bewegungen.',
    'Die Umgebungshelligkeit ist null.', 'Der Leistungsmodus reduziert die Auflösung.', 'Im Leistungsmodus liegt das Ziel für Wellen bei höchstens 60 FPS.',
    'Das Hintergrundbild pausiert die Startseitenwellen und den Startseitenschein.', 'Das Hintergrundbild pausiert Gesprächswellen; der untere Schein wird separat in den Hintergrundbildoptionen geregelt.'],
  tr: ['Ana ekran düzeni kapalı. Klasik veya Stüdyo düzenini seçin.', 'Hareket kapalı.', 'Pil tasarrufu, pil gücünde hareketi duraklattı.', 'Sistemde hareketi azaltma açık.',
    'Ortam ışığı sıfır.', 'Performans modu çizim çözünürlüğünü düşürür.', 'Performans modu dalga hedefini 60 FPS ile sınırlar.',
    'Duvar kâğıdı ana sayfa dalgalarını ve ana sayfa parıltısını duraklatır.', 'Duvar kâğıdı konuşma dalgalarını duraklatır; alt aura duvar kâğıdı ayarından ayrı yönetilir.'],
}

export function motionOverrideHints(settings: PrismSettings, locale: PrismLocaleCode,
  effectiveMotion: PrismSettings['motionLevel'], batterySaving: boolean, wallpaper: boolean) {
  const [layout, motion, battery, reduced, ambient, performance, fps, homeWallpaper, conversationWallpaper] = copy[locale]
  // Performance lowers the rendering budget in Harness; it does not turn off the workers.
  const shared = settings.motionLevel === 'off' ? motion
    : batterySaving ? battery
    : effectiveMotion === 'off' ? reduced
    : settings.ambientIntensity === '0' ? ambient : undefined
  const budget = settings.performanceMode === 'performance' ? performance : undefined
  return {
    ignoreReducedMotion: settings.motionLevel === 'off' ? motion : undefined,
    home: settings.homeLayout === 'off' ? layout : shared ?? (wallpaper ? homeWallpaper : budget),
    conversation: shared ?? (wallpaper ? conversationWallpaper : budget),
    fps: settings.performanceMode === 'performance' && settings.targetFps !== '60' ? fps : undefined,
  }
}
