/** Installed rc.3 semantic-token acceptance. Synthetic Host; no model requests. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = process.env.PRISM_PROBE_URL
const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(url && output)
assert.equal(new URL(url).hostname, '127.0.0.1')
assert.equal(new URL(url).port, '5193')

const tokens = [
  '--dsw-specific-bubble',
  '--dsw-specific-bubble-highlight',
  '--dsw-specific-selector',
  '--dsw-specific-sidebar-nav-item-active-accent',
  '--dsw-alias-border-selected',
  '--dsw-alias-appearance-selected-fill',
  '--dsw-alias-appearance-selected-border',
  '--dsw-alias-button-elevated-fill',
  '--dsw-alias-button-floating-fill',
  '--dsw-alias-button-floating-hover',
  '--dsw-alias-button-ghost-active-fill',
  '--dsw-alias-button-ghost-active-border',
  '--dsw-alias-button-ghost-active-hover',
  '--dsw-alias-interactive-bg-hover-solid',
  '--dsw-alias-interactive-bg-hover-accent',
  '--dsw-alias-card-fill-hover',
  '--dsw-alias-card-tile-fill',
  '--dsw-alias-link',
  '--dsw-alias-toast-action',
  '--dsw-alias-state-business-tertiary',
  '--dsw-alias-label-primary-bluish',
]
const accentTokens = [
  '--dsw-specific-bubble-highlight',
  '--dsw-specific-sidebar-nav-item-active-accent',
  '--dsw-alias-border-selected',
  '--dsw-alias-appearance-selected-fill',
  '--dsw-alias-appearance-selected-border',
  '--dsw-alias-state-business-tertiary',
  '--dsw-alias-toast-action',
  '--dsw-alias-interactive-bg-hover-accent',
]

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 } })
const checks = []
const errors = []
const evidence = {}
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const isWrite = request => new URL(request.url()).pathname === '/api/settings/mutate'
let original
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
page.setDefaultTimeout(15_000)

async function openSettings(tab = 'appearance') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function save(button, key) {
  const [response] = await Promise.all([
    page.waitForResponse(response => isWrite(response.request())
      && response.request().postData()?.includes(`"${key}"`)),
    button.click(),
  ])
  assert.equal(response.status(), 200, key)
  await response.finished()
}
async function choose(selector, key) {
  const button = dialog.locator(selector)
  if (await button.getAttribute('aria-pressed') !== 'true') await save(button, key)
  await button.and(dialog.locator('[aria-pressed="true"]')).waitFor()
}
async function readTokens() {
  return page.evaluate(names => {
    const probe = document.createElement('span')
    probe.style.cssText = 'position:fixed;left:-10000px;top:-10000px;width:1px;height:1px'
    document.body.append(probe)
    const values = {}
    for (const name of names) {
      probe.style.backgroundColor = `var(${name})`
      values[name] = getComputedStyle(probe).backgroundColor
    }
    const shape = getComputedStyle(probe).cornerShape
    probe.remove()
    return { values, shape, supportsShape: CSS.supports('corner-shape: superellipse(1.5)') }
  }, tokens)
}
async function waitForAccent(primary) {
  await page.waitForFunction(({ primary }) => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--dsw-alias-brand-primary)'
    document.body.append(probe)
    const actual = getComputedStyle(probe).color
    probe.remove()
    return actual === primary
  }, { primary })
}

try {
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  await openSettings('config')
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue())
  delete original.thought
  delete original.nativeAppearance

  await openSettings()
  await choose('[data-prism-palette-opt="host"]', 'palette')
  await choose('[data-prism-accent-opt="follow"]', 'accentTone')
  await choose('[data-prism-host-theme-opt="light"]', 'preference')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-prism-theme-transition') === null)
  const lightHostFollow = await readTokens()
  evidence.lightHostFollow = lightHostFollow
  await choose('[data-prism-accent-opt="iris"]', 'accentTone')
  await waitForAccent('rgb(124, 58, 237)')
  const light = await readTokens()
  assert.deepEqual(Object.keys(light.values), tokens)
  for (const [name, value] of Object.entries(light.values)) {
    assert.ok(value && value !== 'rgba(0, 0, 0, 0)', `missing rc.3 token ${name}`)
  }
  assert.equal(light.values['--dsw-alias-link'], 'rgb(109, 40, 217)')
  assert.equal(light.values['--dsw-alias-toast-action'], 'rgb(109, 40, 217)')
  for (const name of accentTokens) {
    assert.notEqual(light.values[name], lightHostFollow.values[name], `${name} must respond to the Iris accent`)
  }
  if (light.supportsShape) assert.match(light.shape, /superellipse/)
  evidence.light = light

  await choose('[data-prism-host-theme-opt="dark"]', 'preference')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-prism-theme-transition') === null)
  await waitForAccent('rgb(165, 138, 248)')
  await choose('[data-prism-accent-opt="follow"]', 'accentTone')
  const darkHostFollow = await readTokens()
  evidence.darkHostFollow = darkHostFollow
  await choose('[data-prism-accent-opt="iris"]', 'accentTone')
  await waitForAccent('rgb(165, 138, 248)')
  const dark = await readTokens()
  for (const [name, value] of Object.entries(dark.values)) {
    assert.ok(value && value !== 'rgba(0, 0, 0, 0)', `missing dark rc.3 token ${name}`)
  }
  assert.equal(dark.values['--dsw-alias-link'], 'rgb(187, 166, 255)')
  assert.equal(dark.values['--dsw-alias-toast-action'], 'rgb(187, 166, 255)')
  for (const name of accentTokens) {
    assert.notEqual(dark.values[name], darkHostFollow.values[name], `${name} must respond to the dark Iris accent`)
  }
  if (dark.supportsShape) assert.match(dark.shape, /superellipse/)
  evidence.dark = dark
  checks.push('all 21 high-consumption rc.3 semantic tokens resolve in installed light and dark themes')
  checks.push('host palette with Iris accent drives bubble highlight, selected surfaces, Toast action and business tertiary colors without host-blue leakage')
  if (light.supportsShape) checks.push('rc.3 corner-shape reaches plugin-owned probe elements; full-round host controls remain owned by the host')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'theme-tokens-failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) {
    try {
      await openSettings('config')
      await dialog.locator('textarea').fill(JSON.stringify(original))
      await dialog.locator('[data-prism-import]').click()
      await dialog.locator('[data-prism-config-status]').filter({ hasText: /^配置已安全校验并导入$/ }).waitFor()
      evidence.settingsRestored = true
    } catch (error) {
      errors.push(`Restore: ${error.message}`)
      process.exitCode = 1
    }
  }
  await writeFile(join(output, 'theme-tokens.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close()
}
