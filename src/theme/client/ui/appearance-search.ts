/** Search aliases adapted from Obsidian Prism beta.10, @RMvdesi (GPL-3.0-only).
 * vendor/prism-dock/dock-tab-appearance.js:110–117, 6a8919dd41ee5db907692d79cbf7094f18787456.
 * Installed theme packs and desktop-wide zoom have no Prism setting in Harness.
 */
export const APPEARANCE_KEYWORDS = {
  themeOverride: 'dark light auto',
  palette: 'obsidian warm host',
  darkAuraStyle: 'glow prism neon',
  darkAura: 'glow',
  lightPreset: 'crystal alabaster',
  accentTone: 'cobalt iris amber mono',
  ambientIntensity: 'glow',
  cornerStyle: 'radius',
  logoInk: 'accent',
  visualAccents: 'visual accents bubble permission',
  userBubbleStyle: 'bubble prism aura',
  permissionIconTone: 'permission icon duotone',
  uiFontSize: 'font size 12px 14px 16px',
  chatFont: 'font',
  chatFontCustom: 'font custom',
  codeFont: 'font mono',
  codeFontCustom: 'font custom',
  customAssets: 'custom assets fonts css stylesheet',
  uiFont: 'ui font global sans',
  uiFontCustom: 'ui font custom',
  terminalFont: 'terminal xterm font mono',
  terminalFontCustom: 'terminal xterm font custom',
  customCss: 'custom css stylesheet override',
  scenePreset: 'scene preset ultra focus eco performance power',
  homeLayout: 'studio classic',
  homeGlow: 'glow',
  homeRipple: 'ripple',
  convRipple: 'ripple',
  motionLevel: 'animation',
  performanceMode: 'balanced quality',
  targetFps: 'fps 60 120 180',
  batterySaver: 'battery power unplugged ac eco performance saver',
  codeLigatures: 'font',
  ignoreReducedMotion: 'motion',
} as const

export function appearanceKeywords(key: string): string {
  return Object.hasOwn(APPEARANCE_KEYWORDS, key) ? APPEARANCE_KEYWORDS[key as keyof typeof APPEARANCE_KEYWORDS] : ''
}

export function searchableInScheme(key: string, light: boolean): boolean {
  if (key === 'lightPreset') return light
  if (key === 'palette' || key === 'darkAuraStyle' || key === 'darkAura') return !light
  return true
}
