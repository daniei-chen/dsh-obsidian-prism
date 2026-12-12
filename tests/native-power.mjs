import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-power'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
await page.route('**/api/session/prompt', route => route.abort('blockedbyclient'))
await page.addInitScript(() => {
  const battery = Object.assign(new EventTarget(), { charging: true })
  Object.defineProperty(navigator, 'getBattery', { configurable: true, value: async () => battery })
  window.__prismCharging = charging => { battery.charging = charging; battery.dispatchEvent(new Event('chargingchange')) }
})
const errors = [], checks = []
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
let original
async function settings(tab = 'config') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function importConfig(payload) {
  await settings()
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
async function exportConfig() {
  await settings()
  await dialog.locator('[data-prism-export]').click()
  return JSON.parse(await dialog.locator('textarea').inputValue())
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  original = await exportConfig(); delete original.thought
  await importConfig({ settings: { ...original.settings, batterySaver: 'on', motionLevel: 'ultra', performanceMode: 'quality', ignoreReducedMotion: true, mascot: 'quad-minis' } })
  await close()
  await page.evaluate(() => window.__prismCharging(false))
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'off'
    && document.documentElement.getAttribute('data-ag-cs-perf-mode') === 'performance')
  const preferences = await exportConfig()
  assert.equal(preferences.settings.motionLevel, 'ultra')
  assert.equal(preferences.settings.performanceMode, 'quality')
  assert.equal(preferences.settings.batterySaver, 'on')
  await close()
  checks.push('actual installed optical runtime pauses on a simulated unplugged battery without rewriting saved motion or performance preferences')
  await page.screenshot({ path: join(output, 'battery-saving.png') })
  await page.evaluate(() => window.__prismCharging(true))
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'ultra'
    && document.documentElement.getAttribute('data-ag-cs-perf-mode') === 'quality')
  checks.push('charging resumes the original runtime motion and quality budget')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.evaluate(() => window.__prismCharging(false))
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'off')
  await importConfig({ settings: { ...preferences.settings, batterySaver: 'off' } })
  await close()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'ultra')
  checks.push('opt-in battery preference survives reload and switching it off immediately restores motion while unplugged')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-power.json'), JSON.stringify({ checks, errors, hardware: 'Battery charging signal supplied by a deterministic navigator fixture; real installed controllers and saved native settings.' }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) await importConfig(original).catch(() => {})
  await browser.close()
}
