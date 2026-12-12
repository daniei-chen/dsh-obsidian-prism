import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-telemetry-preferences'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const checks = [], errors = []
const evidence = {}
let original
page.on('pageerror', error => errors.push(error.message))
async function settings(tab = 'modules') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function saved(action, key) {
  const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && (!key || response.request().postData()?.includes(`"${key}"`)))
  await action()
  assert.equal((await receipt).status(), 200)
}
async function restore(payload) {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await saved(() => dialog.locator('[data-prism-import]').click())
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
try {
  await page.addInitScript(() => {
    const locations = new WeakMap()
    const proto = WebGL2RenderingContext.prototype
    const locate = proto.getUniformLocation, vector = proto.uniform3f, scalar = proto.uniform1f
    proto.getUniformLocation = function(program, name) {
      const location = locate.call(this, program, name)
      if (location) locations.set(location, name)
      return location
    }
    proto.uniform3f = function(location, x, y, z) {
      if (locations.get(location) === 'u_ratios') this.canvas.dataset.testRatios = JSON.stringify([x, y, z])
      return vector.call(this, location, x, y, z)
    }
    proto.uniform1f = function(location, value) {
      if (locations.get(location) === 'u_hoverSlice') this.canvas.dataset.testHover = String(value)
      return scalar.call(this, location, value)
    }
  })
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await settings('config')
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue())
  delete original.thought
  await restore({ settings: { ...original.settings, enabled: true, telemetryModule: 'on', telemetryMetrics: 'speed,cache,context', telemetrySpeedCard: true, telemetryCardOrder: '' } })
  await close()
  await page.waitForFunction(() => ['assistant-nodes', 'session-stats'].includes(document.querySelector('#ag-prism-pulse-bar')?.getAttribute('data-prism-rate-source') ?? ''))
  evidence.nativeRate = await page.locator('#ag-prism-pulse-bar').evaluate(element => ({
    samples: Number(element.getAttribute('data-prism-rate-samples')),
    source: element.getAttribute('data-prism-rate-source'),
    quality: element.getAttribute('data-prism-rate-quality'),
    reasons: element.getAttribute('data-prism-rate-reasons'),
    speed: element.querySelector('[data-prism-metric-chip="speed"]')?.textContent,
  }))
  assert.match(evidence.nativeRate.speed, /\d|—/)
  checks.push('the actual native chat publishes either settled assistant-node rate samples or the native session-stats aggregate without model submission')
  const contextTrigger = page.locator('[data-prism-metric-chip="context"]')
  await contextTrigger.waitFor()
  assert.equal(await contextTrigger.getAttribute('data-context-unavailable'), null, 'The installed host publishes capacity at contextPressure.contextWindow')
  assert.match(await contextTrigger.innerText(), /\d+(?:\.\d+)?%/)
  const usedAngle = await contextTrigger.locator('[aria-hidden="true"]').evaluate(element => element.style.getPropertyValue('--used-angle'))
  assert.ok(parseFloat(usedAngle) > 0 && parseFloat(usedAngle) <= 360)
  await contextTrigger.click()
  const initialContext = page.locator('#context-card')
  await initialContext.waitFor()
  assert.ok(!(await initialContext.innerText()).includes('未提供上下文容量'))
  assert.ok(Number(await initialContext.locator('[data-prism-context-bottle]').getAttribute('data-level')) > 0)
  assert.match(await initialContext.getByText('用量采样模型', { exact: true }).locator('..').innerText(), /deepseek/i)
  const composition = initialContext.locator('[data-prism-context-composition] [data-layer-slice]')
  assert.equal(await composition.count(), 3, 'The native contextBreakdown must expose system, message and tool rows')
  const water = initialContext.locator('[data-prism-upstream-water]')
  await page.waitForFunction(() => document.querySelector('[data-prism-upstream-water]')?.dataset.testRatios)
  const ratios = JSON.parse(await water.getAttribute('data-test-ratios'))
  const fill = Number(await initialContext.locator('[data-prism-context-bottle]').getAttribute('data-level'))
  assert.ok(Math.abs(ratios.reduce((sum, value) => sum + value, 0) - fill) < 0.00001)
  assert.ok(ratios.filter(value => value > 0).length > 1)
  await composition.nth(2).hover()
  await page.waitForFunction(() => document.querySelector('[data-prism-upstream-water]')?.dataset.testHover === '2')
  await composition.nth(0).focus()
  await page.waitForFunction(() => document.querySelector('[data-prism-upstream-water]')?.dataset.testHover === '0')
  evidence.contextComposition = { ratios, fill, nativeRows: 3, pointerHover: 2, keyboardHover: 0 }
  checks.push('real native contextBreakdown fractions reach WebGL u_ratios and trusted pointer/keyboard selection reaches u_hoverSlice')
  await initialContext.screenshot({ path: join(output, 'native-context-capacity.png') })
  await initialContext.getByRole('button', { name: '关闭数据面板', exact: true }).click()
  checks.push('real Harness contextPressure capacity paints a nonempty ring and whale bottle; modelSelection supplies the recorded model')
  await settings()
  assert.equal(await dialog.locator('[data-prism-metric-choice="five"], [data-prism-metric-choice="week"]').count(), 0)
  await saved(() => dialog.locator('[data-prism-metric-choice="speed"]').click(), 'telemetryMetrics')
  await page.waitForFunction(() => !document.querySelector('[data-prism-metric-choice="speed"]')?.checked)
  await close()
  assert.equal(await page.locator('[data-prism-metric-chip="speed"]').count(), 0)
  assert.equal(await page.locator('[data-prism-metric-chip="cache"]').count(), 1)
  checks.push('metric selection removes the actual speed chip without hiding cache or context; unavailable quota controls stay absent')
  await settings()
  await saved(() => dialog.locator('[data-prism-metric-choice="ttft"]').click(), 'telemetryMetrics')
  await page.waitForFunction(() => document.querySelector('[data-prism-metric-choice="ttft"]')?.checked)
  await saved(() => dialog.locator('[data-prism-metric-choice="tokens"]').click(), 'telemetryMetrics')
  await page.waitForFunction(() => document.querySelector('[data-prism-metric-choice="tokens"]')?.checked)
  await saved(() => dialog.locator('[data-prism-speed-card]').click(), 'telemetrySpeedCard')
  await page.waitForFunction(() => !document.querySelector('[data-prism-speed-card]')?.checked)
  await saved(() => dialog.locator('[data-prism-card-order]').selectOption('perf,ctx,quota'), 'telemetryCardOrder')
  await close()
  await page.locator('[data-prism-metric-chip="ttft"]').click()
  const panel = page.locator('#context-card')
  await panel.waitFor()
  assert.equal(await page.locator('#speed-card').count(), 0)
  const sections = await panel.locator('[data-prism-telemetry-block]').evaluateAll(elements => elements.map(element => ({ id: element.getAttribute('data-prism-telemetry-block'), top: element.getBoundingClientRect().top })))
  assert.deepEqual(sections.map(section => section.id), ['perf', 'ctx'])
  assert.ok(sections[0].top < sections[1].top)
  assert.ok(await panel.getByText('首字延迟', { exact: true }).isVisible())
  await page.screenshot({ path: join(output, 'telemetry-ordered-context.png') })
  await panel.getByRole('button', { name: '关闭数据面板', exact: true }).click()
  assert.equal(await page.locator('[data-prism-metric-chip="ttft"]').evaluate(element => element === document.activeElement), true)
  checks.push('TTFT opens the combined context panel, ordered performance before context, and restores the correct opener focus')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settings()
  assert.equal(await dialog.locator('[data-prism-metric-choice="speed"]').isChecked(), false)
  assert.equal(await dialog.locator('[data-prism-metric-choice="tokens"]').isChecked(), true)
  assert.equal(await dialog.locator('[data-prism-speed-card]').isChecked(), false)
  assert.equal(await dialog.locator('[data-prism-card-order]').inputValue(), 'perf,ctx,quota')
  checks.push('all three preferences survive a real native-form save and page reload')
  await saved(() => dialog.locator('[data-prism-metrics-reset]').click(), 'telemetryMetrics')
  await saved(() => dialog.locator('[data-prism-speed-card]').click(), 'telemetrySpeedCard')
  await page.waitForFunction(() => document.querySelector('[data-prism-speed-card]')?.checked)
  await close()
  await page.locator('[data-prism-metric-chip="speed"]').click()
  await page.locator('#speed-card').waitFor()
  assert.equal(await page.locator('#context-card').count(), 0)
  await page.locator('#speed-card').getByRole('button', { name: '关闭数据面板', exact: true }).click()
  checks.push('reset restores upstream default chips and enabling the independent card immediately restores its actual speed panel')
  await restore({ settings: { ...original.settings, enabled: true, telemetryModule: 'off' } })
  await close()
  assert.equal(await page.locator('#ag-prism-pulse-bar').count(), 0)
  await restore({ settings: { ...original.settings, enabled: true, telemetryModule: 'on', telemetryMetrics: '', telemetrySpeedCard: true } })
  await close()
  await page.waitForFunction(() => ['assistant-nodes', 'session-stats'].includes(document.querySelector('#ag-prism-pulse-bar')?.getAttribute('data-prism-rate-source') ?? ''))
  checks.push('turning telemetry off removes its native reading and re-enabling reconnects the real chat samples')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.locator('[data-prism-metric-chip="context"]').click()
  await panel.waitFor()
  const rect = await panel.boundingBox()
  assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 390)
  await page.screenshot({ path: join(output, 'telemetry-390.png') })
  await panel.getByRole('button', { name: '关闭数据面板', exact: true }).click()
  checks.push('the compact bottle and reordered panel remain within the 390px viewport')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await restore(original)
  await close()
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'telemetry-preferences.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} finally {
  if (original && !page.isClosed()) await restore(original).catch(() => {})
  await browser.close()
}
