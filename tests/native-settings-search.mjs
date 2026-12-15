/** Real native settings/search lifetime. Synthetic profile; never submits a prompt. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PRISM_PROBE_URL, output = process.env.PRISM_PROBE_OUTPUT
assert.ok(url && output && new URL(url).hostname === '127.0.0.1' && new URL(url).port === '5193')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const checks = [], errors = [], evidence = {}
let original
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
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
async function restore() {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(original))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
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
  await page.locator('[data-sidebar-root]').waitFor()
  await settings('config')
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()); delete original.thought
  await settings('all')
  const search = dialog.getByRole('searchbox', { name: '搜索设置项', exact: true })
  const tab = dialog.locator('[data-prism-tab="all"]')
  await tab.focus()
  await page.keyboard.press('/')
  assert.ok(await search.evaluate(node => node === document.activeElement))
  await search.fill('font')
  const hits = dialog.locator('[data-prism-settings-section] [role="region"] button:has(code)')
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
  const result = dialog.getByRole('region', { name: '搜索设置项', exact: true }).getByRole('button').filter({ has: page.locator('code', { hasText: /^seasonalTouches$/ }) })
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
    const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('seasonalTouches'))
    await control.click(); assert.equal((await receipt).status(), 200)
  }
  await dialog.locator('[data-prism-settings-modified-only]').click()
  await result.waitFor()
  assert.equal(await count(), before)
  const reset = dialog.locator('[data-prism-field-reset="seasonalTouches"]')
  const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('seasonalTouches'))
  await reset.click(); assert.equal((await receipt).status(), 200)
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
  await page.setViewportSize({ width: 1440, height: 1000 })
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
      const saved = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(`"${parent}"`))
      await off.click()
      assert.equal((await saved).status(), 200)
    }
    await off.and(dialog.locator('[aria-pressed="true"]')).waitFor()
  }
  let writes = 0
  const countWrite = request => { if (new URL(request.url()).pathname === '/api/settings/mutate') writes++ }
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
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'settings-search-failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) {
    try {
      await restore()
      evidence.settingsRestored = true
    } catch (error) {
      errors.push(`Restore: ${error.message}`)
      process.exitCode = 1
    }
  }
  await writeFile(join(output, 'settings-search.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close()
}
