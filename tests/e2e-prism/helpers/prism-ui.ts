import type { Locator, Page } from './browser.ts'
import { expect } from 'vitest'

export async function openSettingsModal(page: Page): Promise<Locator> {
  const panel = page.locator('[data-settings-panel][role="dialog"]')
  if ((await panel.count()) > 0 && (await panel.isVisible())) {
    return panel
  }
  await page.locator('[data-settings-trigger]').click()
  await panel.waitFor({ state: 'visible', timeout: 10_000 })
  return panel
}

export async function closeSettingsModal(page: Page): Promise<void> {
  const panel = page.locator('[data-settings-panel][role="dialog"]')
  if ((await panel.count()) === 0) return
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 }).catch(async () => {
    const closeBtn = panel.getByRole('button', { name: /^(Close|关闭)$/i })
    if ((await closeBtn.count()) > 0) {
      await closeBtn.click()
    }
  })
}

export async function openPrismControlCenter(page: Page): Promise<Locator> {
  const panel = await openSettingsModal(page)
  const navBtn = panel.locator('[data-settings-nav-item="prism"]')
  if ((await navBtn.count()) > 0) {
    await navBtn.click()
  } else {
    await panel.getByRole('button', { name: /Prism|棱镜/i }).first().click()
  }
  const options = panel.locator('[data-settings-options]')
  await options.waitFor({ state: 'visible', timeout: 10_000 })
  return options
}

export async function selectPrismTab(
  panel: Locator,
  tabId: 'appearance' | 'workspace' | 'interaction' | 'thought' | 'modules' | 'beta' | 'about' | 'config' | 'all',
  labelPattern: RegExp,
): Promise<void> {
  const resolvedId = tabId === 'about' ? 'config' : tabId
  const byAttr = panel.locator(`[data-prism-tab="${resolvedId}"]`)
  if ((await byAttr.count()) > 0) {
    await byAttr.first().click()
    return
  }
  await panel.getByRole('tab', { name: labelPattern }).first().click()
}

const OPTION_ATTR_MAP: Readonly<Record<string, string>> = {
  palette: 'data-prism-palette-opt',
  accentTone: 'data-prism-accent-opt',
  targetFps: 'data-prism-target-fps-opt',
  logoInk: 'data-prism-logo-ink-opt',
  homeLayout: 'data-prism-home-layout-opt',
  homeRipple: 'data-prism-home-ripple-opt',
  convRipple: 'data-prism-conv-ripple-opt',
  mascot: 'data-prism-mascot-opt',
  contextMenu: 'data-prism-context-menu-opt',
  telemetryModule: 'data-prism-telemetry-opt',
  telemetryQuotaMode: 'data-prism-telemetry-quota-opt',
  effortSliderModule: 'data-prism-effort-slider-opt',
  effortMemory: 'data-prism-effort-memory-opt',
  periodicModelPicker: 'data-prism-periodic-picker-opt',
  omniModule: 'data-prism-omni-module-opt',
  linkTarget: 'data-prism-link-target-opt',
  thoughtTranslate: 'data-prism-thought-mode-opt',
  thoughtTrigger: 'data-prism-thought-trigger-opt',
  thoughtView: 'data-prism-thought-view-opt',
  thoughtToolSummaries: 'data-prism-thought-tool-summaries-opt',
  thoughtTitles: 'data-prism-thought-titles-opt',
  suggesterEnabled: 'data-prism-suggester-opt',
  wallpaperEnabled: 'data-prism-wallpaper-opt',
  wallpaperPauseOnBlur: 'data-prism-wallpaper-pause-opt',
}

const SELECT_OPTION_MARKER: Readonly<Record<string, string>> = {
  language: 'zh-CN',
  chatFont: 'noto-sans',
  codeFont: 'jetbrains',
}

const ROW_TITLE_MAP: Readonly<Record<string, RegExp>> = {
  palette: /Color Palette|色彩主题|色彩主題/,
  lightPreset: /Light Surface Preset|浅色质感预设|淺色質感預設/,
  accentTone: /Accent Tone|强调色调|強調色調/,
  cornerStyle: /Corner Scale|圆角尺度|圓角尺度/,
  ambientIntensity: /Ambient Intensity|环境光强度|環境光強度/,
  darkAuraStyle: /Dark Aura Style|暗色光晕风格|暗色光暈風格/,
  darkAura: /Aura Saturation|光晕饱和度|光暈飽和度/,
  performanceMode: /Performance Mode|性能模式/,
  motionLevel: /Motion Tier|动效层级|動效層級/,
  ignoreReducedMotion: /Override OS Reduced Motion|忽略系统减弱动画|忽略系統減弱動畫/,
  hostLocalization: /Host UI Localization|宿主界面汉化|宿主介面漢化/,
  codeLigatures: /Code Font Ligatures|编程连字|程式設計連字/,
  sidebarRestyle: /Sidebar Prism Restyle|侧边栏棱镜美化|側邊欄稜鏡美化/,
  sidebarCompact: /Compact Sidebar Rows|紧凑侧边栏行高|緊湊側邊欄行高/,
  sidebarNavFold: /Fold Extra Sidebar Items|折叠多余导航项|摺疊多餘導覽項/,
  composerRestyle: /Faceted Composer Card|输入框棱镜卡片化|輸入框稜鏡卡片化/,
  placeholderStyle: /Composer Placeholder Style|输入框占位文案风格|輸入框佔位文案風格/,
  smoothCaret: /Smooth Typing Caret|顺滑打字光标|順滑打字游標/,
  scrollBottomMotion: /Scroll-to-Bottom Motion|回到底部动效|回到底部動效/,
  mascot: /Deepy Whale Mascot|Deepy 像素鲸鱼伙伴|Deepy 像素鯨魚夥伴/,
  homeRipple: /Home Matrix Ripple|首页矩阵波纹光效|首頁矩陣波紋光效/,
  contextMenu: /Conversation Right-Click \/btw Menu|对话右键 \/btw 菜单|對話右鍵 \/btw 選單/,
  effortMemory: /Per-Model Effort Memory|按模型记忆推理等级|按模型記憶推理等級/,
  periodicModelPicker: /3D Periodic Table Model Picker|长按 3D 元素周期表选模器|長按 3D 元素週期表選模器/,
  suggesterEnabled: /Enable Ghost Prompt Predictions|启用幽灵提示预测|啟用幽靈提示預測/,
  wallpaperEnabled: /Enable Custom Wallpaper|启用自定义壁纸|啟用自訂桌布/,
}

const ROW_OPTION_INDEX: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  lightPreset: { crystal: 0, alabaster: 1 },
  cornerStyle: { sharp: 0, balanced: 1, soft: 2 },
  ambientIntensity: { '0': 0, '35': 1, '70': 2, '100': 3 },
  darkAuraStyle: { prism: 0, neon: 1 },
  darkAura: { subtle: 0, balanced: 1, vivid: 2 },
  performanceMode: { performance: 0, balanced: 1, quality: 2 },
  motionLevel: { off: 0, subtle: 1, standard: 2, ultra: 3 },
  ignoreReducedMotion: { 'true': 0, 'false': 1 },
  hostLocalization: { auto: 0, on: 1, off: 2 },
  codeLigatures: { 'true': 0, 'false': 1 },
  sidebarRestyle: { 'true': 0, 'false': 1 },
  sidebarCompact: { 'true': 0, 'false': 1 },
  sidebarNavFold: { on: 0, off: 1 },
  composerRestyle: { 'true': 0, 'false': 1 },
  placeholderStyle: { studio: 0, host: 1 },
  smoothCaret: { 'true': 0, 'false': 1 },
  scrollBottomMotion: { smooth: 0, instant: 1 },
}

export function findPrismSettingRow(panel: Locator, key: string, rowLabelPattern?: RegExp): Locator {
  const titleRe = ROW_TITLE_MAP[key] ?? rowLabelPattern
  if (titleRe === undefined) {
    return panel.locator(`[data-prism-key="${key}"]`)
  }
  const titleSpan = panel.locator('span').filter({ hasText: titleRe }).first()
  return titleSpan.locator('xpath=ancestor::div[.//button][1]')
}

export async function setPrismOption(
  panel: Locator,
  key: string,
  value: string,
  valueLabelPattern: RegExp,
): Promise<void> {
  const optAttr = OPTION_ATTR_MAP[key]
  if (optAttr !== undefined) {
    const byOptAttr = panel.locator(`[${optAttr}="${value}"]`)
    if ((await byOptAttr.count()) > 0) {
      await byOptAttr.first().click()
      return
    }
  }

  const selectMarker = SELECT_OPTION_MARKER[key]
  if (selectMarker !== undefined) {
    const selectEl = panel.locator('select').filter({
      has: panel.page().locator(`option[value="${selectMarker}"]`),
    })
    if ((await selectEl.count()) > 0) {
      await selectEl.first().selectOption(value)
      return
    }
  }

  const rowTitleRe = ROW_TITLE_MAP[key]
  if (rowTitleRe !== undefined) {
    const row = findPrismSettingRow(panel, key)
    if ((await row.count()) > 0) {
      const byBtnName = row.getByRole('button', { name: valueLabelPattern })
      if ((await byBtnName.count()) > 0) {
        await byBtnName.first().click()
        return
      }
      const idx = ROW_OPTION_INDEX[key]?.[value]
      if (idx !== undefined) {
        await row.locator('button').nth(idx).click()
        return
      }
    }
  }

  const byLegacyAttr = panel.locator(`[data-prism-key="${key}"] [data-prism-value="${value}"]`)
  if ((await byLegacyAttr.count()) > 0) {
    await byLegacyAttr.first().click()
    return
  }

  await panel.getByRole('button', { name: valueLabelPattern }).first().click()
}

export async function setPrismToggle(
  panel: Locator,
  key: string,
  enabled: boolean,
  rowLabelPattern?: RegExp,
): Promise<void> {
  const optAttr = OPTION_ATTR_MAP[key]
  if (optAttr !== undefined) {
    const valStr = key === 'effortMemory' || key === 'periodicModelPicker'
      ? (enabled ? 'on' : 'off')
      : String(enabled)
    const btn = panel.locator(`[${optAttr}="${valStr}"]`)
    if ((await btn.count()) > 0) {
      await btn.first().click()
      return
    }
  }

  if (ROW_TITLE_MAP[key] !== undefined || rowLabelPattern !== undefined) {
    const row = findPrismSettingRow(panel, key, rowLabelPattern)
    if ((await row.count()) > 0) {
      const targetBtnRe = enabled
        ? /^(On|开启|開啟|オン|켜기|Activado|Activé|Ein|Açık)$/i
        : /^(Off|关闭|關閉|オフ|끄기|Desactivado|Désactivé|Aus|Kapalı)$/i
      const byLabel = row.getByRole('button', { name: targetBtnRe })
      if ((await byLabel.count()) > 0) {
        await byLabel.first().click()
        return
      }
      await row.locator('button').nth(enabled ? 0 : 1).click()
      return
    }
  }

  if (rowLabelPattern !== undefined) {
    const sw = panel.getByRole('switch', { name: rowLabelPattern }).first()
    if ((await sw.count()) > 0) {
      const checked = (await sw.getAttribute('aria-checked')) === 'true'
      if (checked !== enabled) {
        await sw.click()
      }
      return
    }
  }
  throw new Error(`Prism toggle not found: ${key}`)
}

/**
 * Enable the optional dashboard through native Settings and wait for its slot content.
 * @param page - Ready Harness page.
 * @returns Visible dashboard; callers restore defaults when sharing a host.
 */
export async function enablePrismDashboard(page: Page): Promise<Locator> {
  const panel = await openPrismControlCenter(page)
  await selectPrismTab(panel, 'appearance', /Appearance|外观/i)
  await setPrismOption(panel, 'homeLayout', 'studio', /Studio|工作室/i)
  await closeSettingsModal(page)
  const dashboard = page.locator('[data-ag-cs-home-panel]')
  await dashboard.waitFor({ state: 'visible', timeout: 10_000 })
  expect(await dashboard.count()).toBe(1)
  return dashboard
}

/**
 * Import a supported settings patch and require the successful UI result.
 * @param page - Ready Harness page.
 * @param config - Raw settings or a configuration export envelope.
 * @returns Open Prism Settings panel on the Config tab.
 */
export async function importPrismConfigViaUi(page: Page, config: Record<string, unknown>): Promise<Locator> {
  const panel = await openPrismControlCenter(page)
  await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
  await panel.locator('textarea').fill(JSON.stringify(config))
  await panel.locator('[data-prism-import]').click()
  await expect.poll(async () => await panel.locator('[data-prism-config-status]').innerText(), {
    timeout: 10_000,
  }).toMatch(/validated and imported|安全.*(?:导入|匯入)/i)
  return panel
}

/**
 * Require the native sidebar and composer tree with no retired Studio replacements.
 * @param page - Ready Harness page with Settings closed.
 * @returns Resolves after the native controls and absence checks pass.
 */
export async function assertNativePrismLayout(page: Page): Promise<void> {
  expect(await page.locator('[data-sidebar-root]').count()).toBe(1)
  expect(await page.locator('[data-conversation-scroll]').count()).toBe(1)
  expect(await page.locator('[data-composer-stack] [data-composer-root]').count()).toBe(1)
  expect(await page.locator('[data-composer-root] textarea').count()).toBe(1)
  expect(await page.locator('[data-composer-toolbar]').count()).toBe(1)
  expect(await page.locator('[data-composer-root]').isVisible()).toBe(true)
  expect(await page.locator('[data-sidebar-root]').isVisible()).toBe(true)
  expect(await page.locator(
    '.ag-prism-mode-dock, .ag-prism-studio-panel, .ag-prism-chat-landing, .ag-prism-row-actions, [data-studio-action], [data-studio-policy]',
  ).count()).toBe(0)
  expect(await page.locator('html').getAttribute('data-ag-prism-mode')).toBeNull()
  expect(await page.locator('html').getAttribute('data-ag-prism-chat-policy')).toBeNull()
}

async function assertNativeContextHitTarget(trigger: Locator): Promise<void> {
  await trigger.waitFor({ state: 'visible', timeout: 10_000 })
  expect(await trigger.count()).toBe(1)
  const box = await trigger.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.width).toBeCloseTo(28, 0)
  expect(box!.height).toBeCloseTo(28, 0)
  expect(await trigger.getAttribute('aria-haspopup')).toBe('dialog')
  expect(await trigger.getAttribute('aria-label')).toMatch(/%/)
}

/**
 * Require a single themed context trigger in the native toolbar's 28px seat.
 * @param page - Conversation with provider pressure and capacity available.
 * @returns Visible trigger; speed and cache controls remain inside its popover.
 */
export async function assertPrismTelemetryTrigger(page: Page): Promise<Locator> {
  const trigger = page.locator('[data-composer-toolbar] #ag-prism-pulse-bar > button[data-card="context"]')
  await assertNativeContextHitTarget(trigger)
  expect(await page.locator('#ag-prism-pulse-bar').count()).toBe(1)
  expect(await page.locator('#ag-prism-pulse-bar > button').count()).toBe(1)
  expect(await page.locator('[data-composer-toolbar] [data-card="speed"], [data-composer-toolbar] [data-card="cache"]').evaluateAll(
    chips => chips.every(chip => chip.closest('#context-card') !== null),
  )).toBe(true)
  return trigger
}

/**
 * Open the original context/vial popover from the native-sized Prism trigger.
 * @param page - Conversation with provider pressure and capacity available.
 * @returns Visible context dialog containing speed and cache chips.
 */
export async function openPrismTelemetryContext(page: Page): Promise<Locator> {
  const trigger = await assertPrismTelemetryTrigger(page)
  const popover = page.locator('#context-card[data-ag-pulse-vial-mode][role="dialog"]')
  if ((await popover.count()) === 0) {
    if ((await trigger.getAttribute('aria-expanded')) === 'true') await trigger.click()
    await trigger.click()
  }
  await popover.waitFor({ state: 'visible', timeout: 10_000 })
  expect(await trigger.getAttribute('aria-expanded')).toBe('true')
  expect(await popover.locator('[data-card="speed"]').count()).toBe(1)
  expect(await popover.locator('[data-card="cache"]').count()).toBe(1)
  expect(await popover.innerText()).not.toMatch(/NaN|Infinity|undefined/)
  return popover
}

/**
 * Require the native context meter after Prism releases its single slot.
 * @param page - Conversation with pressure/capacity and theme or telemetry disabled.
 * @returns Visible native context button, with the themed contribution removed.
 */
export async function assertNativeContextFallback(page: Page): Promise<Locator> {
  await page.locator('#ag-prism-pulse-bar').waitFor({ state: 'detached', timeout: 10_000 })
  const trigger = page.locator('[data-composer-toolbar] button[aria-haspopup="dialog"]:not([data-card]):has(svg[viewBox="0 0 14 14"] circle)')
  await assertNativeContextHitTarget(trigger)
  expect(await page.locator('#context-card, #speed-card').count()).toBe(0)
  return trigger
}

export async function resetPrismDefaultsViaUi(page: Page): Promise<void> {
  const panel = await openPrismControlCenter(page)
  await selectPrismTab(panel, 'config', /Config|About|配置|关于|關於/i)
  const resetBtn = panel.locator('[data-prism-reset]')
  if ((await resetBtn.count()) > 0) {
    await resetBtn.first().click()
  } else {
    await panel.getByRole('button', { name: /Reset Defaults|Reset to Defaults|恢复默认|恢復預設/i }).first().click()
  }
  await closeSettingsModal(page)
}

export async function setHostAppearanceTheme(page: Page, mode: 'dark' | 'light' | 'system'): Promise<void> {
  const panel = await openSettingsModal(page)
  const generalNav = panel.locator('[data-settings-nav-item="general"]')
  if ((await generalNav.count()) > 0) {
    await generalNav.click()
  }
  const labelRe =
    mode === 'dark'
      ? /^(Dark|深色)$/i
      : mode === 'light'
        ? /^(Light|浅色)$/i
        : /^(System|跟随系统)$/i
  await panel.getByRole('button', { name: labelRe }).click()
  if (mode !== 'system') {
    await expect
      .poll(async () => await page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme')), {
        timeout: 10_000,
      })
      .toBe(mode === 'dark')
  }
  await closeSettingsModal(page)
}
