/** Issue-driven installed-package checks. Only isolated Harness QA ports; no model requests. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port), 'Only isolated native QA ports are accepted')
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-resilience')
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15000)
await page.clock.setFixedTime(new Date('2026-12-04T12:00:00+08:00'))
const errors = [], checks = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function settings() {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-settings-section]').waitFor()
}
async function pressSetting(button, field, pressed = 'true') {
  if (await button.getAttribute('aria-pressed') === pressed) return
  const saved = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(field))
  await button.click()
  const response = await saved
  assert.equal(response.status(), 200)
  await response.finished()
}
async function selectChat() {
  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await page.locator('[data-composer-card]:visible').waitFor()
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await selectChat()
  await settings()
  const originalTheme = await dialog.locator('[data-prism-host-theme-opt][aria-pressed="true"]').getAttribute('data-prism-host-theme-opt')
  const cold = []
  for (const scheme of ['dark', 'light']) {
    await pressSetting(dialog.locator(`[data-prism-host-theme-opt="${scheme}"]`), 'preference')
    await page.waitForFunction(expected => document.documentElement.getAttribute('data-ag-cs-theme') === expected, scheme)
    // Deliberately block all module scripts: this verifies the actual Host's
    // first-paint HTML/CSS, before the full plugin can correct the palette.
    const boot = await browser.newPage({ viewport: { width: 800, height: 560 }, colorScheme: scheme === 'dark' ? 'light' : 'dark' })
    await boot.route('**/*.js*', route => route.abort())
    await boot.goto(url, { waitUntil: 'domcontentloaded' })
    const sample = await boot.evaluate(() => ({ scheme: document.documentElement.getAttribute('data-ag-cs-theme'),
      background: getComputedStyle(document.body).backgroundColor, nativeScheme: document.documentElement.style.colorScheme }))
    assert.equal(sample.scheme, scheme, 'saved app preference must win over the opposing OS preference before plugin modules load')
    assert.equal(sample.nativeScheme, scheme)
    if (scheme === 'light') assert.equal(sample.background, 'rgb(255, 255, 255)')
    else assert.notEqual(sample.background, 'rgb(255, 255, 255)')
    await boot.screenshot({ path: join(output, `first-paint-${scheme}.png`) })
    cold.push(sample)
    await boot.close()
  }
  await pressSetting(dialog.locator(`[data-prism-host-theme-opt="${originalTheme}"]`), 'preference')
  evidence.firstPaint = cold
  checks.push('saved light/dark first paint respects native preference even with the opposing OS theme and blocked client modules')

  await dialog.locator('[data-prism-tab="workspace"]').click()
  const composer = dialog.getByText('输入框棱镜卡片化', { exact: true }).locator('..')
  await pressSetting(composer.locator('button').last(), 'composerRestyle')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-composer') === 'off')
  await page.keyboard.press('Escape')
  const snow = page.locator('[data-prism-seasonal-snow] canvas')
  await snow.waitFor({ state: 'visible' })
  assert.equal(await snow.evaluate(canvas => getComputedStyle(canvas.parentElement).pointerEvents), 'none')
  const stage = page.locator('[data-composer-card]:visible [data-mascot-stage]')
  await stage.waitFor({ state: 'visible' })
  await page.getByRole('button', { name: /^生成吞吐/ }).click()
  const metric = page.locator('[data-prism-metrics-only][role="dialog"]')
  await metric.waitFor({ state: 'visible' })
  const stacking = await metric.evaluate(card => {
    const rect = card.getBoundingClientRect()
    return { width: rect.width, height: rect.height, points: [[rect.left + 14, rect.top + 14], [rect.right - 14, rect.bottom - 14]].map(([x, y]) => card.contains(document.elementFromPoint(x, y))),
      gap: document.querySelector('[data-composer-card]').getBoundingClientRect().top - rect.bottom }
  })
  assert.ok(stacking.points.every(Boolean), 'seasonal snow and companions must not intercept the metric card')
  assert.ok(Math.abs(stacking.gap - 8) <= 1, 'the metric card sits 8px above the composer, without pet avoidance')
  await page.screenshot({ path: join(output, 'native-composer-off-snow-and-card.png') })
  await page.keyboard.press('Escape')
  await settings()
  await dialog.locator('[data-prism-tab="workspace"]').click()
  await pressSetting(dialog.getByText('输入框棱镜卡片化', { exact: true }).locator('..').locator('button').first(), 'composerRestyle')
  await page.keyboard.press('Escape')
  evidence.composerOff = stacking
  checks.push('original seasonal snow, pets and a readable telemetry card coexist when composer restyling is off')

  const catalog = async route => {
    const response = await route.fetch(), body = await response.json()
    assert.equal(body.result.ok, true)
    for (const group of body.result.value.groups) {
      group.name += ' · A long provider name for constrained native menus'
      for (const model of group.models) {
        model.name += ' · An intentionally long model display name'
        for (const effort of model.reasoning?.efforts ?? []) effort.name = effort.id === 'max' ? 'Extra High' : effort.name
      }
    }
    await route.fulfill({ response, json: body })
  }
  await page.route('**/api/session/modelCatalog', catalog)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /选择模型，当前/ }).click()
  const menu = page.locator('[data-prism-model-menu]'), slider = page.getByRole('slider', { name: '推理等级', exact: true })
  await slider.waitFor({ state: 'visible' })
  const sizes = []
  for (const key of ['Home', 'End', 'ArrowLeft']) {
    await slider.press(key)
    await page.waitForFunction(() => { const control = document.querySelector('[role="slider"]'); return control && control.getAttribute('aria-disabled') !== 'true' })
    const size = await menu.evaluate(element => ({ width: element.getBoundingClientRect().width, scroll: element.scrollWidth, client: element.clientWidth }))
    assert.ok(size.scroll <= size.client + 1, 'long model labels must not create horizontal overflow')
    assert.equal(await menu.locator('.ag-cs-panel-row-glyph').count(), 0, 'native model marks must not receive a second glyph')
    sizes.push(size)
  }
  assert.ok(sizes.every(size => Math.abs(size.width - sizes[0].width) <= 1), 'effort labels must not change the open menu width')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => {
    const menu = document.querySelector('[data-prism-model-menu]')
    const rect = menu?.getBoundingClientRect()
    return rect && rect.left >= 0 && rect.right <= innerWidth + 1
  }, undefined, { timeout: 3000 })
  const narrow = await menu.boundingBox()
  assert.ok(narrow && narrow.x >= 0 && narrow.x + narrow.width <= 391)
  await page.screenshot({ path: join(output, 'native-model-long-labels-390.png') })
  await page.keyboard.press('Escape')
  await page.unroute('**/api/session/modelCatalog', catalog)
  evidence.modelWidths = sizes
  checks.push('model menu width stays fixed through effort changes, long native labels and a 390px view without duplicate icons')

  await page.setViewportSize({ width: 1440, height: 1000 })
  await settings()
  for (let cycle = 0; cycle < 3; cycle++) {
    await pressSetting(dialog.getByRole('button', { name: '已开启', exact: true }), 'enabled', 'false')
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-style'))
    assert.equal(await page.locator('[data-mascot-stage], [data-prism-seasonal-snow], canvas.ag-cs-conv-aura-cv').count(), 0)
    await pressSetting(dialog.getByRole('button', { name: '已关闭', exact: true }), 'enabled')
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-ag-cs-style'))
  }
  await page.keyboard.press('Escape')
  await selectChat()
  await page.locator('[data-mascot-stage]').waitFor({ state: 'visible' })
  assert.equal(await page.locator('[data-mascot-stage]').count(), 1)
  assert.equal(await page.locator('[data-prism-seasonal-snow]').count(), 1)
  checks.push('three complete theme disable/enable cycles release and recreate exactly one snow layer and companion rig')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-resilience.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, evidence, errors, message: error.message.replace(/token=[^\s"']+/g, 'token=[redacted]') }, null, 2))
  throw error
} finally { await browser.close() }
