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
const waterSelector = '#context-card [data-prism-context-bottle] canvas[data-prism-upstream-water]'
const evidence = { browser: { version: browser.version(), extraLaunchArgs: [] }, vialWebgl: { stages: [], events: [] }, vialRecovery: { requestedLoss: false }, browserConsole: [] }
let original
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (evidence.browserConsole.length < 80 && /webgl|gpu|vial-core|swiftshader|angle/i.test(message.text())) {
    evidence.browserConsole.push({ type: message.type(), text: message.text().slice(0, 2000) })
  }
})
function installVialDiagnostics() {
  const ids = new WeakMap(), contexts = new WeakMap(), events = []
  let nextId = 0
  const record = event => { event.time = performance.now(); if (events.length < 200) events.push(event) }
  const identify = canvas => {
    if (!ids.has(canvas)) {
      ids.set(canvas, ++nextId)
      for (const type of ['webglcontextcreationerror', 'webglcontextlost', 'webglcontextrestored']) {
        canvas.addEventListener(type, event => {
          const entry = { type, canvasId: ids.get(canvas), connected: canvas.isConnected, statusMessage: event.statusMessage ?? null, defaultPrevented: event.defaultPrevented }
          record(entry)
          // The runtime listener runs after this observer and owns preventDefault().
          queueMicrotask(() => { entry.defaultPrevented = event.defaultPrevented })
        })
      }
    }
    return ids.get(canvas)
  }
  const describe = gl => {
    if (!gl) return { hasWebgl2: false, isContextLost: null, lossSupported: false }
    const isContextLost = gl.isContextLost()
    const debug = isContextLost ? null : gl.getExtension('WEBGL_debug_renderer_info')
    return {
      hasWebgl2: true, isContextLost, lossSupported: Boolean(gl.getExtension('WEBGL_lose_context')),
      contextAttributes: gl.getContextAttributes(), supportedExtensions: gl.getSupportedExtensions(),
      glVendor: isContextLost ? null : gl.getParameter(gl.VENDOR), glRenderer: isContextLost ? null : gl.getParameter(gl.RENDERER),
      unmaskedRenderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
      glVersion: isContextLost ? null : gl.getParameter(gl.VERSION),
    }
  }
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function(type, ...args) {
    const observed = type === 'webgl2' && this.matches('[data-prism-upstream-water]')
    if (observed) identify(this)
    try {
      const context = getContext.call(this, type, ...args)
      if (observed) {
        if (context) contexts.set(this, context)
        record({ type: 'getContext', canvasId: ids.get(this), returned: Boolean(context), isContextLost: context?.isContextLost() ?? null })
      }
      return context
    } catch (error) {
      if (observed) record({ type: 'getContext-error', canvasId: ids.get(this), message: error.message })
      throw error
    }
  }
  window.__nativeVialDiagnostics = {
    events,
    snapshot(canvas, stage) {
      // Read the context already acquired by the runtime; do not create one for a 2D fallback.
      return { stage, time: performance.now(), canvasId: identify(canvas), connected: canvas.isConnected,
        renderer: canvas.dataset.renderer ?? null, width: canvas.width, height: canvas.height,
        level: canvas.parentElement?.getAttribute('data-level') ?? null,
        motion: canvas.dataset.prismVialMotion ?? null, available: canvas.dataset.prismVialAvailable ?? null,
        fill: canvas.dataset.prismVialFill ?? null, streaming: canvas.dataset.prismVialStreaming ?? null,
        ...describe(contexts.get(canvas)) }
    },
    probe() {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      let gl
      try {
        gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false })
        return describe(gl)
      } catch (error) { return { ...describe(null), error: error.message } }
      finally { gl?.getExtension('WEBGL_lose_context')?.loseContext() }
    },
  }
  if (typeof WebGL2RenderingContext === 'undefined') return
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
}
async function vialSnapshot(stage) {
  const state = await page.locator(waterSelector).evaluate((canvas, stage) => window.__nativeVialDiagnostics.snapshot(canvas, stage), stage)
  evidence.vialWebgl.stages.push(state)
  return state
}
async function collectVialDiagnostics() {
  const result = await page.evaluate(selector => {
    const diagnostics = window.__nativeVialDiagnostics, canvas = document.querySelector(selector)
    return { events: diagnostics?.events ?? [], failureState: canvas && diagnostics ? diagnostics.snapshot(canvas, 'failure') : null }
  }, waterSelector)
  if (result.events.length || !evidence.vialWebgl.events.length) evidence.vialWebgl.events = result.events
  if (result.failureState) evidence.vialWebgl.stages.push(result.failureState)
}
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
async function checkLastVisibleMetric(root) {
  const last = root.locator('[data-prism-metric-choice="context"]')
  const warning = root.locator('[data-prism-metric-warning]')
  assert.equal(await root.locator('[data-prism-metric-choice]:checked').count(), 1)
  assert.ok(await last.isChecked())
  assert.equal(await warning.count(), 0)
  await last.press('Space')
  await warning.waitFor()
  assert.equal(await warning.textContent(), '至少保留 1 项显示指标')
  assert.ok(await last.isChecked())
  assert.ok(await last.evaluate(el => document.activeElement === el))
}
async function restore(payload) {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await saved(() => dialog.locator('[data-prism-import]').click())
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
try {
  await page.addInitScript(installVialDiagnostics)
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  evidence.vialWebgl.browserProbe = await page.evaluate(() => window.__nativeVialDiagnostics.probe())
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await settings('config')
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue())
  delete original.thought
  await restore({ settings: { ...original.settings, enabled: true, telemetryModule: 'on', telemetryMetrics: 'speed,cache,context', telemetrySpeedCard: true, telemetryCardOrder: '', motionLevel: 'standard', ignoreReducedMotion: false } })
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
  const waterCanvas = () => initialContext.locator('[data-prism-context-bottle] canvas[data-prism-upstream-water]')
  await waterCanvas().waitFor()
  await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('data-prism-vial-available') === '1', waterSelector)
  const initialGl = await vialSnapshot('initial')
  const originalLevel = await initialContext.locator('[data-prism-context-bottle]').getAttribute('data-level')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('data-prism-vial-motion') === 'off', waterSelector)
  await vialSnapshot('reduced-motion')
  assert.equal(await waterCanvas().getAttribute('data-prism-vial-streaming'), '0')
  const reducedLevel = Number(await waterCanvas().getAttribute('data-prism-vial-fill'))
  assert.ok(Math.abs(reducedLevel - Number(originalLevel)) < 0.000002)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('data-prism-vial-motion') === 'full', waterSelector)
  const resumedGl = await vialSnapshot('motion-resumed')
  assert.equal(await initialContext.locator('[data-prism-context-bottle]').getAttribute('data-level'), originalLevel)
  evidence.vialMotion = { originalLevel, reducedLevel, restoredMode: await waterCanvas().getAttribute('data-prism-vial-motion') }
  evidence.vialWebgl.events = await page.evaluate(() => window.__nativeVialDiagnostics.events)
  const glDiagnostic = JSON.stringify({
    browserProbe: evidence.vialWebgl.browserProbe,
    stages: evidence.vialWebgl.stages.map(({ stage, canvasId, renderer, hasWebgl2, isContextLost, lossSupported }) =>
      ({ stage, canvasId, renderer, hasWebgl2, isContextLost, lossSupported })),
  })
  assert.ok(initialGl.renderer === 'webgl2' && initialGl.hasWebgl2 && initialGl.isContextLost === false && initialGl.lossSupported,
    `Native vial must initially have healthy WebGL2 with WEBGL_lose_context; browserProbe distinguishes Chromium capability from vial setup failure: ${glDiagnostic}`)
  assert.ok(resumedGl.renderer === 'webgl2' && resumedGl.hasWebgl2 && resumedGl.isContextLost === false && resumedGl.lossSupported,
    `Reduced-motion round trip must preserve healthy native WebGL2 before forced loss; motion=full alone is insufficient: ${glDiagnostic}`)
  checks.push('real reduced-motion media changes stop and resume the installed WebGL vial while retaining native occupancy and a healthy context')

  const glState = await waterCanvas().evaluate(canvas => {
    const gl = canvas.getContext('webgl2'), extension = gl?.getExtension('WEBGL_lose_context')
    const state = { renderer: canvas.dataset.renderer, hasWebgl2: Boolean(gl), isContextLost: gl?.isContextLost() ?? null, lossSupported: Boolean(extension) }
    if (!extension || state.isContextLost) return state
    window.__nativeVialRecovery = { canvas, extension }
    return state
  })
  evidence.vialRecovery = { ...glState, requestedLoss: false }
  assert.ok(glState.renderer === 'webgl2' && glState.lossSupported && glState.isContextLost === false,
    `Installed Chromium must exercise the actual WebGL loss/recovery path: ${JSON.stringify(glState)}`)
  await page.evaluate(() => window.__nativeVialRecovery.extension.loseContext())
  evidence.vialRecovery.requestedLoss = true
  await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('data-renderer') === '2d', waterSelector)
  await vialSnapshot('forced-loss-fallback')
  assert.equal(await waterCanvas().count(), 1)
  assert.equal(await waterCanvas().getAttribute('data-prism-vial-available'), '1')
  const fallback = await waterCanvas().evaluate(canvas => ({ width: canvas.width, height: canvas.height,
    replaced: canvas !== window.__nativeVialRecovery.canvas,
    painted: canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0) }))
  assert.equal(fallback.replaced, true)
  assert.equal(fallback.painted, true)
  await page.evaluate(() => window.__nativeVialRecovery.extension.restoreContext())
  await page.waitForFunction(selector => {
    const canvas = document.querySelector(selector)
    return canvas === window.__nativeVialRecovery.canvas && canvas?.getAttribute('data-renderer') === 'webgl2'
  }, waterSelector)
  const recoveredGl = await vialSnapshot('forced-loss-restored')
  assert.ok(recoveredGl.hasWebgl2 && recoveredGl.isContextLost === false && recoveredGl.lossSupported, `Restored canvas must own healthy WebGL2: ${JSON.stringify(recoveredGl)}`)
  assert.equal(await waterCanvas().count(), 1)
  assert.equal(await initialContext.locator('[data-prism-context-bottle]').getAttribute('data-level'), originalLevel)
  evidence.vialRecovery = { ...evidence.vialRecovery, fallback, originalCanvasRestored: true }
  evidence.vialWebgl.events = await page.evaluate(() => window.__nativeVialDiagnostics.events)
  await page.evaluate(() => { delete window.__nativeVialRecovery })
  checks.push('actual WebGL context loss paints one 2D fallback canvas; restoration returns the original React canvas with native data intact')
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

  const gear = initialContext.locator('[data-prism-telemetry-gear]')
  const quick = initialContext.locator('[data-prism-telemetry-settings]')
  const order = () => initialContext.locator('[data-prism-telemetry-block]').evaluateAll(rows => rows.map(row => row.dataset.prismTelemetryBlock))
  const beginDrag = async () => {
    const ctx = initialContext.locator('[data-prism-telemetry-block="ctx"]')
    const start = await ctx.locator('[data-context-known]').boundingBox()
    const end = await initialContext.locator('[data-prism-telemetry-block="perf"]').boundingBox()
    const row = await ctx.boundingBox()
    const x = start.x + start.width / 2, y = start.y + start.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await initialContext.locator('[data-pvl-drag="1"]').waitFor({ timeout: 3000 })
    await page.mouse.move(x, y + end.y + end.height / 2 - row.y - row.height / 2 + 12, { steps: 5 })
    assert.ok(await ctx.evaluate(el => el.style.order !== '' && Number(el.style.order) > 0))
  }
  const originalOrder = await order()
  const originalWater = await waterCanvas().elementHandle()
  await beginDrag()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await order(), originalOrder)
  assert.equal(await initialContext.locator('[data-pvl-dragging]').count(), 0)
  assert.equal(await initialContext.locator('[data-prism-telemetry-block][style*="order"]').count(), 0)
  checks.push('Escape during a trusted long-press reorder restores all block positions with the context card still open')
  await beginDrag()
  await saved(() => page.mouse.up(), 'telemetryCardOrder')
  await page.waitForFunction(() => document.querySelector('[data-prism-telemetry-block]')?.dataset.prismTelemetryBlock === 'perf')
  const dragged = await order()
  assert.ok(await waterCanvas().evaluate((node, old) => node === old, originalWater))
  await originalWater.dispose()
  await gear.click()
  assert.equal(await quick.locator('select').inputValue(), 'perf,ctx,quota')
  await page.keyboard.press('Escape')
  assert.equal(await quick.count(), 0)
  assert.ok(await gear.evaluate(el => document.activeElement === el))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await contextTrigger.click()
  await initialContext.waitFor()
  assert.deepEqual(await order(), dragged)
  checks.push('trusted drag commits through native settings, retains the live bottle and survives reload; Escape returns quick settings to the gear')
  await saved(() => gear.click({ modifiers: ['Shift'] }), 'telemetryCardOrder')
  await page.waitForFunction(() => document.querySelector('[data-prism-telemetry-block]')?.dataset.prismTelemetryBlock === 'ctx')
  assert.deepEqual(await order(), originalOrder)
  await gear.click()
  assert.equal(await quick.locator('select').inputValue(), 'ctx,perf,quota')
  await saved(() => quick.locator('[data-prism-metric-choice="ttft"]').click(), 'telemetryMetrics')
  await page.locator('[data-prism-metric-chip="ttft"]').waitFor()
  await saved(() => quick.locator('[data-prism-metric-choice="ttft"]').click(), 'telemetryMetrics')
  await page.locator('[data-prism-metric-chip="ttft"]').waitFor({ state: 'detached' })
  await gear.click()
  evidence.layout = { originalOrder, dragged, reloadOrder: dragged, restored: await order(), sameCanvas: true }
  checks.push('Shift-click restores the default order and the gear edits native chip preferences immediately')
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
  const speedRows = page.locator('#speed-card dl')
  assert.equal(await speedRows.locator('dd').count(), 6)
  assert.ok((await speedRows.locator('dt').allTextContents()).includes('5 步滑窗速率'))
  assert.ok((await speedRows.locator('dt').allTextContents()).includes('全程速率'))
  checks.push('the installed independent speed panel shows six native metric rows including window and session rate')
  assert.equal(await page.locator('#context-card').count(), 0)
  await page.locator('#speed-card').getByRole('button', { name: '关闭数据面板', exact: true }).click()
  checks.push('reset restores upstream default chips and enabling the independent card immediately restores its actual speed panel')
  await restore({ settings: { ...original.settings, enabled: true, telemetryModule: 'on', telemetryMetrics: 'five,week,context' } })
  await dialog.locator('[data-prism-tab="modules"]').click()
  let blockedWrites = 0
  const countMetricWrites = request => {
    if (request.url().endsWith('/api/settings/mutate') && request.postData()?.includes('"telemetryMetrics"')) blockedWrites++
  }
  page.on('request', countMetricWrites)
  try {
    await checkLastVisibleMetric(dialog)
    await close()
    await contextTrigger.click()
    await gear.click()
    await checkLastVisibleMetric(quick)
    await gear.click()
    await initialContext.getByRole('button', { name: '关闭数据面板', exact: true }).click()
    await settings('config')
    await dialog.locator('[data-prism-export]').click()
    const exported = JSON.parse(await dialog.locator('textarea').inputValue())
    assert.equal(exported.settings.telemetryMetrics, 'five,week,context')
    assert.equal(blockedWrites, 0)
  } finally {
    page.off('request', countMetricWrites)
  }
  checks.push('Modules and the telemetry gear reject removing the last visible metric, preserve hidden quota keys and send no settings write')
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
  await gear.click()
  await quick.waitFor()
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= 390))
  await gear.click()
  await page.screenshot({ path: join(output, 'telemetry-390.png') })
  await panel.getByRole('button', { name: '关闭数据面板', exact: true }).click()
  checks.push('the compact bottle and reordered panel remain within the 390px viewport')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await restore(original)
  await close()
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'telemetry-preferences.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  errors.push(error.message)
  await collectVialDiagnostics().catch(diagnosticError => { evidence.vialWebgl.diagnosticError = diagnosticError.message })
  await page.screenshot({ path: join(output, 'failure-telemetry.png') }).catch(() => {})
  await writeFile(join(output, 'telemetry-preferences.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  throw error
} finally {
  if (original && !page.isClosed()) await restore(original).catch(() => {})
  await browser.close()
}
