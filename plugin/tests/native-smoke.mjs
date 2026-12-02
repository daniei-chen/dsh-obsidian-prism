/** Exercise a tarball installed into an isolated, Chinese-language Harness 0.2.2 web profile. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('playwright')
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const url = process.env.PRISM_PROBE_URL
assert.ok(url, 'PRISM_PROBE_URL must point at an isolated Harness profile with the plugin installed')
assert.equal(new URL(url).hostname, '127.0.0.1')
const output = process.env.PRISM_PROBE_OUTPUT ?? fileURLToPath(new URL('../../.artifacts/prism-desktop-plugin/rc3', import.meta.url))
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15000)
const errors = []
const checks = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (message.type() === 'error' || (message.type() === 'warning' && /did not activate/.test(message.text()))) errors.push(message.text())
})

async function dismissWelcome() {
  const proceed = page.getByRole('button', { name: '继续', exact: true })
  await proceed.waitFor({ timeout: 5000 }).catch(() => {})
  if (await proceed.isVisible()) await proceed.click()
  const title = page.getByText('开始使用', { exact: true })
  await title.waitFor({ timeout: 5000 }).catch(() => {})
  if (await title.isVisible()) await page.getByRole('button', { name: '关闭', exact: true }).click()
}

async function ensurePluginEnabled() {
  const close = page.getByRole('button', { name: '关闭', exact: true })
  if (await close.isVisible().catch(() => false)) await close.click({ force: true })
  await page.keyboard.press('Escape').catch(() => {})
  await page.getByRole('button', { name: '插件', exact: true }).first().click({ force: true })
  await page.getByRole('button', { name: '查看 Prism 棱镜主题', exact: true }).click()
  const switches = page.getByRole('switch')
  const enabled = switches.first()
  await enabled.waitFor()
  let activated = false
  if (await enabled.getAttribute('aria-checked') !== 'true') {
    await enabled.click()
    await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')
    activated = true
  }
  if (activated) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await dismissWelcome()
  }
  await page.waitForFunction(() => window.__DSH_BOOT__?.entries?.some(entry => entry.id === 'dsh-obsidian-prism'))
  checks.push('native plugin manager enables an installed package')
}

async function openSettings() {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await page.locator('[data-prism-release]').waitFor()
  assert.equal(await page.locator('[data-prism-release]').innerText(), `v${version}`)
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await dismissWelcome()
  await ensurePluginEnabled()
  await openSettings()
  checks.push('native settings section and package version')

  const before = await page.locator('html').getAttribute('data-ag-cs-palette')
  const expected = before === 'warm' ? 'obsidian' : 'warm'
  const accepted = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('palette'))
  await page.getByRole('button', { name: expected === 'warm' ? '暖炭 / 暖雪花石' : '黑曜暗 / 日光晶', exact: true }).click()
  const response = await accepted
  assert.equal(response.status(), 200)
  await response.finished()
  await page.waitForFunction(value => document.documentElement.getAttribute('data-ag-cs-palette') === value, expected)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await dismissWelcome()
  await openSettings()
  assert.equal(await page.locator('html').getAttribute('data-ag-cs-palette'), expected)
  checks.push('native settings mutation and persistence after reload')
  await page.screenshot({ path: join(output, 'native-settings.png'), fullPage: true })

  await page.setViewportSize({ width: 390, height: 844 })
  const card = await page.locator('[data-prism-plugin-card]').boundingBox()
  assert.ok(card && card.x >= 0 && card.x + card.width <= 391, 'plugin card must fit the narrow settings panel')
  await page.screenshot({ path: join(output, 'native-settings-390.png'), fullPage: true })
  checks.push('390px settings card fit')
  await page.setViewportSize({ width: 1440, height: 1000 })

  await page.getByRole('button', { name: '插件详情与升级', exact: true }).click()
  await page.getByText(version, { exact: true }).waitFor()
  await page.getByRole('button', { name: '卸载 Prism 棱镜主题', exact: true }).waitFor()
  checks.push('settings action opens native plugin details')
  await page.screenshot({ path: join(output, 'native-plugin-details.png'), fullPage: true })

  const switches = await page.getByRole('switch').count()
  assert.equal(switches, 2, 'native details must expose the bundle and component switches')
  await page.getByRole('switch').first().click()
  await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false')
  await page.waitForFunction(() => document.querySelectorAll('style[data-prism-package-style]').length === 0)
  await page.getByRole('switch').first().click()
  await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')
  await page.waitForFunction(() => document.querySelectorAll('style[data-prism-package-style]').length >= 5)
  checks.push('native disable removes styles and re-enable restores the plugin')

  const row = await page.evaluate(() => window.__DSH_BOOT__.entries.find(entry => entry.id === 'dsh-obsidian-prism'))
  for (const name of ['context-menu', 'inline-diff', 'omni', 'thought', 'suggester', 'wallpaper', 'omni-pane']) {
    const chunk = await page.request.get(new URL(`/plugins/dsh-obsidian-prism/client.${name}.js?rev=${row.rev}`, url).href)
    assert.equal(chunk.status(), 200, `${name} must use the native chunk route`)
    assert.ok((await chunk.text()).includes(`chunk:"client.${name}.js"`), `${name} must register as a package-local chunk`)
  }
  checks.push('all seven native optional chunk routes')
  assert.deepEqual(errors, [])
  const result = { harness: '0.2.2-rc.5', plugin: version, checks, errors }
  await writeFile(join(output, 'native-smoke.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(JSON.stringify({ errors, completed: checks, body: (await page.locator('body').innerText()).slice(-5000) }, null, 2))
  await page.screenshot({ path: join(output, 'native-smoke-failure.png'), fullPage: true })
  throw error
} finally {
  await browser.close()
}
