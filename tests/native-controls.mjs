/** Installed non-segmented settings: rendered rosters/scenery, presets, fonts and backups. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-controls'
await mkdir(output, { recursive: true })
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
// Controlled metadata exercises installed browser wiring without OS font access.
await page.addInitScript(() => {
  const probe = { calls: 0, denied: false }
  Object.defineProperty(window, '__prismFontQueryProbe', { value: probe, configurable: true })
  Object.defineProperty(window, 'queryLocalFonts', { configurable: true, value: async () => {
    probe.calls++
    if (probe.denied) throw new DOMException('Controlled font denial', 'NotAllowedError')
    return [
      { family: ' Inter ' }, { family: 'inter' }, { family: 'INTER' },
      { family: 'Courier New' }, { family: 'courier new' }, { family: '霞鹜文楷' },
      { family: 'A,B' }, { family: 'Bad"Quote' }, { family: 'A:B' },
      { family: 'Bad\tName' }, { family: 'Bad\u007fName' }, { family: 'bad; color:red' },
      { family: 42 }, null, {},
    ]
  } })
})
await page.clock.setFixedTime(new Date('2026-12-05T10:00:00+08:00'))
page.setDefaultTimeout(15000)
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const checks = [], errors = []
page.on('pageerror', error => errors.push(error.message))
async function settings(tab = 'all') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function saved(action) {
  const receipt = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate'))
  await action(); assert.equal((await receipt).status(), 200)
}
async function select(selector, value) {
  const control = dialog.locator(selector)
  if (await control.inputValue() !== value) await saved(() => control.selectOption(value))
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function backup() {
  await settings('config'); await dialog.locator('[data-prism-export]').click()
  return JSON.parse(await dialog.locator('textarea').inputValue())
}
async function restore(payload) {
  await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(payload))
  await saved(() => dialog.locator('[data-prism-import]').click())
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
try {
  await page.route('**/api/session/prompt', route => route.abort('blockedbyclient'))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor(); await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /Prism local content acceptance/ }).first().click()
  const original = await backup()
  assert.equal(original.version, version)
  // Theme backups do not need to mutate the independent translation profile for this round trip.
  delete original.thought
  const baseline = { ...original, settings: { ...original.settings, palette: 'obsidian', lightPreset: 'crystal', accentTone: 'follow', language: 'auto', homeLayout: 'classic', motionLevel: 'standard', mascot: 'quad-minis', seasonalTouches: true, chatFont: 'default', codeFont: 'default', chatFontCustom: '', codeFontCustom: '' } }
  await restore(baseline)
  for (const [value, main, minis] of [['whale', 1, 0], ['clawd', 1, 0], ['cat', 1, 0], ['dragon', 1, 0], ['crew', 3, 3], ['crab', 2, 0], ['minis', 2, 3], ['quad', 4, 0], ['quad-minis', 4, 3], ['off', 0, 0]]) {
    await settings(); await select('[data-prism-mascot-select]', value); await close()
    await page.waitForFunction(({ main, minis }) => {
      const stage = document.querySelector('[data-composer-card] [data-mascot-stage]')
      return (stage?.querySelectorAll('[data-mascot-id]').length ?? 0) === main && (stage?.querySelectorAll('canvas[data-mini-crab]').length ?? 0) === minis
    }, { main, minis })
  }
  checks.push('all ten companion choices change the actual native main/miniature roster, including complete removal')
  await settings(); await select('[data-prism-mascot-select]', 'quad-minis')
  const modes = await dialog.locator('[data-prism-habitat-select] option').evaluateAll(options => options.map(option => option.value))
  for (const mode of modes) {
    await select('[data-prism-habitat-select]', mode); await close()
    await page.waitForFunction(mode => {
      const prop = document.querySelector('[data-composer-card] .ag-v2-habitat-prop')
      if (!prop) return false
      const style = getComputedStyle(prop)
      return mode === 'off' ? style.display === 'none'
        : style.display !== 'none' && style.backgroundImage.startsWith('url(') && (mode === 'auto' || prop.getAttribute('data-habitat-mode') === mode)
    }, mode)
    await settings()
  }
  await select('[data-prism-habitat-select]', 'auto'); await close()
  checks.push('all eleven scenery sprites plus Auto and Off render or remove the actual native habitat')

  for (const [preset, motion, fps, actors] of [['focus', 'subtle', '120', 0], ['eco', 'off', '60', 0], ['ultra', 'ultra', '180', 1]]) {
    await settings(); await saved(() => dialog.locator(`[data-prism-scene-preset="${preset}"]`).click()); await close()
    await page.waitForFunction(({ motion, fps, actors }) => document.documentElement.getAttribute('data-ag-cs-motion') === motion
      && document.documentElement.getAttribute('data-ag-cs-target-fps') === fps
      && document.querySelectorAll('[data-composer-card] [data-mascot-id]').length === actors, { motion, fps, actors })
  }
  checks.push('Focus, Eco and Ultra presets atomically change the real motion budget, target FPS and companion lifetime')
  await restore(baseline)
  await settings()
  const seasonal = dialog.getByRole('switch', { name: '季节特效', exact: true })
  await saved(() => seasonal.click()); await close()
  await page.waitForFunction(() => !document.querySelector('[data-prism-seasonal-snow]'))
  await settings(); await saved(() => seasonal.click()); await close()
  await page.locator('[data-prism-seasonal-snow] canvas').waitFor({ state: 'visible' })
  checks.push('seasonal switch really removes and recreates the original renderer during the official date window')

  for (const [field, option, input, family] of [
    ['chatFont', 'system-sans', '对话正文字体 自定义栈', 'Arial'],
    ['codeFont', 'jetbrains', '代码等宽字体 自定义栈', 'Courier New'],
  ]) {
    if (field === 'codeFont') assert.ok(await page.locator('[data-chat-flow] code').count(), 'font acceptance requires a real native code sample')
    await settings(); await select(`select:not([data-prism-native-font]):has(option[value="${option}"])`, 'custom')
    const custom = dialog.getByRole('textbox', { name: input, exact: true })
    await custom.fill(family); await saved(() => custom.press('Enter')); await close()
    await page.waitForFunction(({ field, family }) => {
      const target = document.querySelector(field === 'chatFont' ? '[data-composer-input]' : '[data-chat-flow] pre code, [data-chat-flow] code')
      return target && getComputedStyle(target).fontFamily.includes(family)
    }, { field, family })
  }
  checks.push('custom prose and code stacks reach actual native editor/code computed fonts')

  await settings('workspace')
  assert.equal(await page.evaluate(() => window.__prismFontQueryProbe.calls), 0, 'mounts, settings changes and opening font controls must not query local fonts')
  const localCodeFonts = dialog.locator('select[data-prism-setting="codeFontCustom"]')
  assert.equal(await localCodeFonts.count(), 0)
  await dialog.locator('[data-prism-code-load-fonts]').click()
  await localCodeFonts.waitFor({ state: 'visible' })
  assert.equal(await page.evaluate(() => window.__prismFontQueryProbe.calls), 1, 'one explicit click must make exactly one query')
  const expectedFamilies = await page.evaluate(() => ['Inter', 'Courier New', '霞鹜文楷'].sort((a, b) => a.localeCompare(b)))
  for (const field of ['chatFontCustom', 'codeFontCustom']) {
    assert.deepEqual(await dialog.locator(`select[data-prism-setting="${field}"] option`).evaluateAll(options => options.map(option => option.value).filter(Boolean)), expectedFamilies,
      `${field} picker must filter malformed single names and deduplicate case-insensitively while retaining first spelling`)
  }
  await saved(() => localCodeFonts.selectOption('Inter'))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-chat-flow] pre code, [data-chat-flow] code')).fontFamily.includes('Inter'))
  assert.ok((await page.locator('[data-composer-input]').evaluate(node => getComputedStyle(node).fontFamily)).includes('Arial'), 'code picker must preserve the independent chat choice')
  await saved(() => localCodeFonts.selectOption('Courier New'))
  await page.evaluate(() => { window.__prismFontQueryProbe.denied = true })
  await dialog.locator('[data-prism-code-load-fonts]').click()
  await localCodeFonts.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.__prismFontQueryProbe.calls), 2, 'denied retry is also explicit and is not automatically repeated')
  checks.push('controlled local-font metadata is queried only on click, filtered and case-deduplicated in both pickers; denied retry safely clears choices without changing chat/code preferences')

  // Set independent native roles through their existing native controls, then
  // ensure a theme disable/re-enable changes only the theme-owned font style.
  await select('[data-prism-native-font="text"]', 'inter')
  await select('[data-prism-native-font="terminal"]', 'cascadia')
  await select('[data-prism-native-font-size="text"]', '16')
  const beforeDisable = await backup()
  assert.ok(beforeDisable.nativeAppearance.fontFamilies.text.includes('Inter'))
  assert.ok(beforeDisable.nativeAppearance.fontFamilies.terminal.includes('Cascadia Code'))
  assert.equal(beforeDisable.nativeAppearance.fontSizes.text, 16)
  assert.equal(await page.locator('#ag-prism-custom-fonts-style').count(), 1)
  await saved(() => dialog.locator('button[data-prism-setting="enabled"][data-prism-setting-value="true"]').click())
  await page.waitForFunction(() => !document.getElementById('ag-prism-custom-fonts-style'))
  const disabled = await backup()
  assert.equal(disabled.settings.enabled, false)
  assert.deepEqual(disabled.nativeAppearance, beforeDisable.nativeAppearance, 'theme disable must retain native UI/terminal font preferences and content size')
  assert.equal(disabled.settings.chatFontCustom, 'Arial')
  assert.equal(disabled.settings.codeFontCustom, 'Courier New')
  await saved(() => dialog.locator('button[data-prism-setting="enabled"][data-prism-setting-value="false"]').click())
  await page.waitForFunction(() => document.getElementById('ag-prism-custom-fonts-style')?.textContent.includes('Courier New'))
  const reenabled = await backup()
  assert.equal(reenabled.settings.enabled, true)
  assert.deepEqual(reenabled.nativeAppearance, beforeDisable.nativeAppearance, 'theme re-enable must retain the same native font preferences')
  assert.equal(await page.evaluate(() => window.__prismFontQueryProbe.calls), 2)
  checks.push('theme disable removes its custom-font stylesheet and re-enable restores it while retaining non-default native UI/terminal font preferences and content size')

  const exported = await backup()
  assert.equal(exported.version, version)
  assert.equal(exported.settings.chatFontCustom, 'Arial'); assert.equal(exported.settings.codeFontCustom, 'Courier New')
  assert.equal(/"(?:apiKey|token|secret)"\s*:/i.test(JSON.stringify(exported)), false)
  const download = page.waitForEvent('download')
  await dialog.locator('[data-prism-download-json]').click()
  const file = await download
  assert.equal(file.suggestedFilename(), `obsidian-prism-settings-v${version}.json`)
  await file.saveAs(join(output, 'synthetic-settings.json'))
  assert.deepEqual(JSON.parse(await readFile(join(output, 'synthetic-settings.json'), 'utf8')), exported)
  await restore(baseline); await close()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-palette') === 'obsidian')
  const roundTrip = await backup()
  assert.deepEqual(roundTrip.settings, baseline.settings)
  await close()
  checks.push('JSON export/download uses the actual plugin version, omits credentials, and native import survives reload with exact setting values')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-controls.json'), JSON.stringify({ checks, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, errors, message: error.message }, null, 2)); throw error
} finally { await browser.close() }
