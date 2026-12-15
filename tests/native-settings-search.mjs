/** Real native settings/search lifetime. Synthetic profile; never submits a prompt. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = process.env.PRISM_PROBE_URL, output = process.env.PRISM_PROBE_OUTPUT
assert.ok(url && output && new URL(url).hostname === '127.0.0.1' && new URL(url).port === '5193')
const browser = await chromium.launch({ headless: true })
const desktop = { width: 1440, height: 1000 }
const page = await browser.newPage({ viewport: desktop })
const checks = [], errors = [], evidence = {}
let original, originalMode
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const config = dialog.locator('[data-prism-config-tab]')
const selectedTheme = dialog.locator('[data-prism-host-theme-opt][aria-pressed="true"]')
const isWrite = request => new URL(request.url()).pathname === '/api/settings/mutate'
page.on('pageerror', error => errors.push(error.message))
page.setDefaultTimeout(15000)
async function settings(tab) {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function save(button, key) {
  const [response] = await Promise.all([
    page.waitForResponse(r => isWrite(r.request()) && r.request().postData()?.includes(`"${key}"`)),
    button.click(),
  ])
  assert.equal(response.status(), 200, key)
  await response.finished()
}
async function waitForTheme(mode) {
  // Modified-only can hide the selected control as soon as System is restored.
  await dialog.locator(`[data-prism-host-theme-opt="${mode}"][aria-pressed="true"]`).waitFor({ state: 'attached' })
  await page.locator('html[data-prism-theme-transition]').waitFor({ state: 'detached' })
}
async function chooseTheme(mode) {
  if (await selectedTheme.getAttribute('data-prism-host-theme-opt') !== mode) {
    await save(dialog.locator(`[data-prism-host-theme-opt="${mode}"]`), 'preference')
  }
  await waitForTheme(mode)
}
async function restoreTheme() {
  await page.setViewportSize(desktop)
  if (originalMode) {
    // Appearance bypasses the search filter, even if the reset failed in modified-only mode.
    await settings('appearance')
    await chooseTheme(originalMode)
  }
}
async function restoreConfig() {
  await settings('config')
  await config.locator('textarea').fill(JSON.stringify(original))
  await config.locator('[data-prism-import]').click()
  await config.locator('[data-prism-config-status]').filter({ hasText: /^配置已安全校验并导入$/ }).waitFor()
}
try {
  await page.addInitScript(() => {
    const scans = window.__prismSettingsScans = new WeakMap()
    const query = Element.prototype.querySelectorAll
    Element.prototype.querySelectorAll = function(selector) {
      if (selector === '[data-prism-setting]' && this.hasAttribute('data-prism-settings-section')) scans.set(this, (scans.get(this) ?? 0) + 1)
      return query.call(this, selector)
    }
  })
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  await settings('config')
  await config.locator('[data-prism-export]').click()
  original = JSON.parse(await config.locator('textarea').inputValue())
  delete original.thought
  delete original.nativeAppearance // Restore the theme separately; never reapply native fonts.
  await settings('all')
  const search = dialog.getByRole('searchbox', { name: '搜索设置项', exact: true })
  const tab = dialog.locator('[data-prism-tab="all"]')
  await tab.focus()
  await page.keyboard.press('/')
  assert.ok(await search.evaluate(node => node === document.activeElement))
  await search.fill('font')
  const results = dialog.getByRole('region', { name: '搜索设置项', exact: true })
  const hits = results.locator('button:has(code)')
  await hits.nth(1).waitFor()
  const activeId = () => search.getAttribute('aria-activedescendant')
  await page.keyboard.press('ArrowUp')
  assert.equal(await activeId(), await hits.last().getAttribute('id'))
  await page.keyboard.press('ArrowDown')
  assert.equal(await activeId(), await hits.first().getAttribute('id'))
  assert.ok(await search.evaluate(node => node === document.activeElement))
  await dialog.locator('[data-prism-search-clear]').click()
  assert.equal(await search.inputValue(), '')
  assert.equal(await activeId(), null)
  assert.ok(await search.evaluate(node => node === document.activeElement))
  checks.push('Scoped slash, wraparound arrow navigation and Clear keep native search focus without selecting a setting')
  await search.fill('seasonalTouches')
  const result = hits.filter({ has: page.locator('code', { hasText: /^seasonalTouches$/ }) })
  await result.waitFor()
  const section = await dialog.locator('[data-prism-settings-section]').elementHandle()
  await page.waitForTimeout(300)
  const count = () => section.evaluate(element => window.__prismSettingsScans.get(element) ?? 0)
  const before = await count()
  assert.ok(before > 0)
  await search.fill('seasonal')
  await search.fill('seasonalTouches')
  assert.equal(await count(), before)
  checks.push('installed native settings reuse their mounted-control search index across actual query edits')
  const control = dialog.locator('[data-prism-setting="seasonalTouches"]')
  if (await control.getAttribute('aria-checked') !== 'false') {
    await save(control, 'seasonalTouches')
  }
  await dialog.locator('[data-prism-settings-modified-only]').click()
  await result.waitFor()
  const comparison = dialog.locator('[data-prism-modified-values="seasonalTouches"]')
  await comparison.waitFor()
  evidence.modifiedPair = await comparison.locator('bdi').allTextContents()
  assert.deepEqual(evidence.modifiedPair, ['开启', '关闭'])
  assert.equal(await count(), before)
  const reset = dialog.locator('[data-prism-field-reset="seasonalTouches"]')
  await save(reset, 'seasonalTouches')
  await page.waitForFunction(() => document.querySelector('[data-prism-setting="seasonalTouches"]')?.getAttribute('aria-checked') === 'true')
  await reset.waitFor({ state: 'detached' })
  assert.equal(await count(), before)
  checks.push('modified-only search and per-field reset use the real native saved value without rebuilding metadata')
  await dialog.locator('[data-prism-settings-modified-only]').click()
  await search.focus()
  await page.keyboard.press('Enter')
  const row = await page.locator('[data-prism-search-focus="1"]').elementHandle()
  assert.ok(row)
  assert.equal(await row.evaluate(element => element.contains(document.activeElement)), true)
  await page.keyboard.press('1')
  await dialog.locator('[data-prism-tab="appearance"][aria-selected="true"]').waitFor()
  assert.equal(await dialog.locator('[data-prism-search-active]').count(), 0)
  checks.push('Enter finds the first matching native control and the section-local number shortcut moves focus to Appearance')
  assert.equal(await row.evaluate(element => element.hasAttribute('data-prism-search-focus')), false)
  evidence.search = { initialScans: before, afterValueAndQueryEdits: await count(), realSavedReset: true, focusedControl: true, markerClearedOnTabChange: true }
  checks.push('selecting a native search result focuses its control and leaving the tab clears its temporary highlight')
  await page.setViewportSize({ width: 390, height: 844 })
  await search.fill('')
  await search.fill('seasonalTouches')
  await result.waitFor()
  await search.press('ArrowDown')
  assert.equal(await activeId(), await result.getAttribute('id'))
  const bounds = await search.boundingBox()
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390)
  await page.screenshot({ path: join(output, 'settings-search-390.png') })
  evidence.narrow = { width: 390, search: bounds }
  checks.push('search results and controls remain usable in the installed 390px native settings dialog')
  await page.setViewportSize(desktop)
  const dependencies = [
    ['sidebarCompact', 'sidebarRestyle', '侧边栏棱镜美化'],
    ['sidebarNavFold', 'sidebarRestyle', '侧边栏棱镜美化'],
    ['placeholderStyle', 'composerRestyle', '输入框棱镜卡片化'],
  ]
  const offButton = parent => dialog.locator(`[data-prism-setting="${parent}"][data-prism-setting-value="false"]`)
  for (const parent of new Set(dependencies.map(([, parent]) => parent))) {
    await search.fill(parent)
    const off = offButton(parent)
    if (await off.getAttribute('aria-pressed') !== 'true') {
      await save(off, parent)
    }
    await off.and(dialog.locator('[aria-pressed="true"]')).waitFor()
  }
  let writes = 0
  const countWrite = request => { if (isWrite(request)) writes++ }
  page.on('request', countWrite)
  evidence.disabledParents = []
  try {
    for (const [child, parent, title] of dependencies) {
      await search.fill(child)
      await hits.getByText(child, { exact: true }).waitFor()
      const selected = dialog.locator(`[data-prism-setting="${child}"][aria-pressed="true"]`)
      await selected.waitFor()
      assert.ok(await selected.isDisabled(), child)
      const value = await selected.getAttribute('data-prism-setting-value')
      const off = offButton(parent)
      assert.ok(await off.isVisible(), `${child} reveals ${parent}`)
      await dialog.getByText(`请先开启“${title}”。`, { exact: true }).waitFor()
      await search.press('Enter')
      assert.ok(await off.evaluate(node => node === document.activeElement && !!node.closest('[data-prism-search-focus="1"]')), child)
      assert.equal(await off.getAttribute('aria-pressed'), 'true', parent)
      assert.equal(await selected.getAttribute('data-prism-setting-value'), value, child)
      assert.equal(writes, 0, `${child} must not save settings`)
      evidence.disabledParents.push({ child, parent, value, focused: true })
    }
    await dialog.locator('[data-prism-search-focus="1"]').waitFor({ state: 'detached' })
    evidence.disabledParentWrites = writes
    assert.equal(writes, 0, 'no delayed settings writes after Enter')
  } finally {
    page.off('request', countWrite)
  }
  checks.push('Disabled sidebar and composer results explain the prerequisite and Enter focuses the selected parent without saving')
  await search.fill('')
  const mode = await selectedTheme.getAttribute('data-prism-host-theme-opt')
  assert.ok(['system', 'light', 'dark'].includes(mode))
  originalMode = mode
  const modified = dialog.locator('[data-prism-settings-modified-only]')
  const palette = dialog.locator('[data-prism-setting="palette"][aria-pressed="true"]')
  await palette.waitFor()
  const savedPalette = await palette.getAttribute('data-prism-setting-value')
  assert.ok(savedPalette)
  await chooseTheme('dark')
  writes = 0
  page.on('request', countWrite)
  try {
    await search.fill('themeOverride')
    await results.locator('[data-prism-search-target="themeOverride"]').waitFor()
    await modified.click()
    await page.setViewportSize({ width: 390, height: 844 })
    const themeRow = results.locator('li:has([data-prism-search-target="themeOverride"])')
    const theme = themeRow.locator('[data-prism-modified-values="themeOverride"]')
    const themeReset = themeRow.locator('[data-prism-field-reset="themeOverride"]')
    await theme.waitFor()
    await themeRow.scrollIntoViewIfNeeded()
    evidence.modifiedTheme = await theme.locator('bdi').allTextContents()
    assert.deepEqual(evidence.modifiedTheme, ['跟随系统', '深色'])
    assert.equal(await themeReset.getAttribute('title'), '恢复默认值: 跟随系统')
    const comparisonBounds = await theme.boundingBox(), resetBounds = await themeReset.boundingBox()
    for (const bounds of [comparisonBounds, resetBounds]) {
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y >= 0 && bounds.y + bounds.height <= 844)
    }
    evidence.narrow.theme = { comparison: comparisonBounds, reset: resetBounds }
    await page.screenshot({ path: join(output, 'settings-search-theme-390.png'), animations: 'disabled' })
    evidence.themeSearchWrites = writes
    assert.equal(writes, 0, 'comparing theme values must not save settings')
    await save(themeReset, 'preference')
    await waitForTheme('system')
    await themeRow.waitFor({ state: 'detached' })
    await modified.click()
    await dialog.locator('[data-prism-host-theme-opt="system"][aria-pressed="true"]').waitFor()
    await search.fill('')
    await palette.waitFor()
    assert.equal(await palette.getAttribute('data-prism-setting-value'), savedPalette)
    evidence.themeResetWrites = writes
    assert.equal(writes, 1, 'reset must only save the native theme preference')
    checks.push('Modified values compare defaults and live values at 390px; resetting the host theme to System preserves the Prism palette')
  } finally {
    page.off('request', countWrite)
  }
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'settings-search-failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) {
    try {
      await restoreTheme()
      if (originalMode) evidence.themeRestored = originalMode
    } catch (error) {
      errors.push(`Restore theme: ${error.message}`)
      process.exitCode = 1
    }
    try {
      await restoreConfig()
      evidence.settingsRestored = !originalMode || evidence.themeRestored === originalMode
    } catch (error) {
      errors.push(`Restore: ${error.message}`)
      process.exitCode = 1
    }
  }
  await writeFile(join(output, 'settings-search.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close()
}
