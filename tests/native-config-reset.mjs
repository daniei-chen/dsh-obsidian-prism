/** Reset recovery through the installed Harness settings page. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const checks = [], errors = []
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const status = dialog.locator('[data-prism-config-status]')
const text = dialog.getByRole('textbox', { name: '导入配置 JSON' })
const reset = dialog.locator('[data-prism-reset]')
const urlMatches = response => response.url().endsWith('/prism-api/config-snapshots/rpc')
  && response.request().postDataJSON()?.action === 'create'
const importConfig = async config => {
  await text.fill(JSON.stringify(config))
  await dialog.locator('[data-prism-import]').click()
  await status.getByText('配置已安全校验并导入', { exact: true }).waitFor()
}
let original
try {
  await page.route('**/api/session/prompt', route => route.abort())
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url.href)
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="config"]').click()
  await dialog.locator('[data-prism-export]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-settings-section] textarea')?.value.startsWith('{'))
  original = JSON.parse(await text.inputValue())
  delete original.thought
  await importConfig({ settings: { palette: 'obsidian' } })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-palette') === 'obsidian')
  await page.route('**/prism-api/config-snapshots/rpc', route => {
    if (route.request().postDataJSON()?.action === 'create') return route.fulfill({ json: { ok: false } })
    return route.continue()
  }, { times: 1 })
  const rejected = page.waitForResponse(urlMatches)
  await reset.click()
  assert.equal((await (await rejected).json()).ok, false)
  await status.getByText('操作失败，请重试。', { exact: false }).waitFor({ timeout: 1000 }).catch(() => {})
  assert.equal(await page.locator('html').getAttribute('data-ag-cs-palette'), 'obsidian')
  checks.push('The native reset preserves preferences when the snapshot write fails')
  const stored = page.waitForResponse(urlMatches)
  await reset.click()
  const snapshot = await (await stored).json()
  assert.equal(snapshot.ok, true)
  assert.equal(snapshot.reason, 'before-reset')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-palette') === 'host')
  const select = dialog.locator('[data-prism-snapshot-select]')
  await select.selectOption(snapshot.id)
  const preview = page.waitForResponse(response => response.url().endsWith('/prism-api/config-snapshots/rpc')
    && response.request().postDataJSON()?.action === 'preview')
  await dialog.locator('[data-prism-snapshot-preview]').click()
  assert.equal((await (await preview).json()).settings.palette, 'obsidian')
  checks.push('The installed reset saves the previous preferences and exposes the durable pre-reset snapshot')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(process.env.PRISM_PROBE_OUTPUT, 'failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) await importConfig(original).catch(() => {})
  await browser.close()
  await writeFile(join(process.env.PRISM_PROBE_OUTPUT, 'config-reset.json'), JSON.stringify({ checks, errors }, null, 2) + '\n')
}
console.log({ checks, errors })
