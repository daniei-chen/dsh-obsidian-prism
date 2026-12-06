import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-custom-css')
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = [], checks = []
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
let original, originalCss
async function settings(tab) {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function readCss() {
  return page.evaluate(async () => (await fetch('/prism-api/custom-css', { headers: { 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content } })).json())
}
async function importConfig(payload) {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
async function edit(text) {
  await settings('workspace')
  const source = dialog.locator('[data-prism-custom-css-source]')
  await source.waitFor({ state: 'visible' })
  await page.waitForFunction(() => !document.querySelector('[data-prism-custom-css-source]').disabled)
  await source.fill(text)
  const receipt = page.waitForResponse(response => response.url().endsWith('/prism-api/custom-css') && response.request().method() === 'POST')
  await dialog.locator('[data-prism-custom-css-save]').click()
  assert.equal((await receipt).status(), 200)
  await dialog.locator('[data-prism-custom-css-status]').waitFor()
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  originalCss = await readCss()
  await settings('config'); await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()); delete original.thought
  await importConfig({ settings: { ...original.settings, customCss: 'off' } })
  await edit('@import "https://example.test/blocked.css"; html [data-composer-card] { border-radius: 19px !important; }')
  await dialog.locator('[data-prism-custom-css-enabled]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-custom-css-enabled]')?.checked === true)
  await close()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '19px')
  assert.ok(!(await readCss()).css.includes('@import "https:'))
  checks.push('native custom.css editor saves through the authenticated Host gateway, strips remote imports with the original upstream sanitizer and changes the real composer')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '19px')
  checks.push('local CSS and opt-in preference both survive reload')
  const cssPath = process.env.PRISM_CUSTOM_CSS_TEST_PATH
  if (cssPath) {
    const absolute = resolve(cssPath), boundary = resolve('.artifacts')
    assert.ok(relative(boundary, absolute) && !relative(boundary, absolute).startsWith('..'))
    assert.equal(absolute.endsWith(join('ui-prism', 'custom.css')), true)
    await writeFile(absolute, 'html [data-composer-card] { border-radius: 23px !important; }')
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '23px')
    checks.push('external edits to the isolated local CSS file hot-reload without reopening settings')
  }
  await settings('workspace')
  await page.waitForFunction(() => !document.querySelector('[data-prism-custom-css-source]').disabled)
  const staleText = 'html [data-composer-card] { border-radius: 29px !important; }'
  await dialog.locator('[data-prism-custom-css-source]').fill(staleText)
  const state = await readCss()
  await page.evaluate(async state => {
    await fetch('/prism-api/custom-css', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content }, body: JSON.stringify({ revision: state.revision, css: 'html [data-composer-card] { border-radius: 17px !important; }' }) })
  }, state)
  const conflict = page.waitForResponse(response => response.url().endsWith('/prism-api/custom-css') && response.request().method() === 'POST')
  await dialog.locator('[data-prism-custom-css-save]').click()
  assert.equal((await conflict).status(), 409)
  await dialog.locator('[data-prism-custom-css-status][role="alert"]').waitFor()
  assert.equal(await dialog.locator('[data-prism-custom-css-source]').inputValue(), staleText)
  checks.push('a stale editor cannot overwrite a concurrent CSS change and retains its unsaved text for review')
  await dialog.locator('[data-prism-custom-css-enabled]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-custom-css-enabled]')?.checked === false)
  await close()
  await page.waitForFunction(() => !document.querySelector('style[data-prism-custom-css]'))
  assert.notEqual(await page.locator('[data-composer-card]').evaluate(element => getComputedStyle(element).borderRadius), '17px')
  checks.push('disabling custom styles removes the entire injected stylesheet and restores native theme geometry')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(output, 'native-css-restored.png') })
  await writeFile(join(output, 'native-custom-css.json'), JSON.stringify({ checks, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  if (originalCss) await page.evaluate(async css => {
    const headers = { 'Content-Type': 'application/json', 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content }
    const current = await (await fetch('/prism-api/custom-css', { headers })).json()
    await fetch('/prism-api/custom-css', { method: 'POST', headers, body: JSON.stringify({ css, revision: current.revision }) })
  }, originalCss.css).catch(() => {})
  if (original) await importConfig(original).catch(() => {})
  await browser.close()
}
