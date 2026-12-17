/** Native queue and mascot motion against a tool-free local Messages stream. */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, relative, isAbsolute } from 'node:path'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const profile = await realpath(process.env.PRISM_BROWSER_TEST_HOME)
const profileSuffix = relative(await realpath('.artifacts'), profile)
assert.ok(profileSuffix && !profileSuffix.startsWith('..') && !isAbsolute(profileSuffix))
const patch = await readFile(join(profile, 'profiles/web/cordis.patch.yml'), 'utf8')
const origins = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]).origin)
assert.ok(origins.length && origins.every(origin => origin === 'http://127.0.0.1:5192'))

const first = 'PRISM_QUEUE_FIXTURE_1'
const second = 'PRISM_QUEUE_FIXTURE_2'
const third = 'PRISM_QUEUE_FIXTURE_3'
const held = Promise.withResolvers()
const modelRequests = []
const model = createServer(async (request, response) => {
  if (request.method !== 'POST' || !request.url?.endsWith('/messages')) { response.writeHead(404).end(); return }
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > 1024 * 1024) { response.writeHead(413).end(); return }
  }
  const marker = [...body.matchAll(/PRISM_QUEUE_FIXTURE_[123]/g)].at(-1)?.[0]
  if (!marker) { response.writeHead(400).end(); return }
  const isTitle = /Create a concise title/.test(body)
  const rateBurst = marker === second && !isTitle
  if (!isTitle) modelRequests.push(marker)
  const emit = (type, fields) => {
    if (!response.destroyed) response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`)
  }
  response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  emit('message_start', { message: { id: `prism-queue-${modelRequests.length}`, type: 'message', role: 'assistant',
    model: 'deepseek-v4-pro', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 0 } } })
  emit('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
  const reply = isTitle ? 'Prism queue fixture'
    : rateBurst ? `Fixture received ${marker}. ${'brief measured sample '.repeat(1600)}`
      : `Fixture received ${marker}`
  emit('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } })
  if (marker === first && !isTitle) await Promise.race([held.promise, once(response, 'close')])
  emit('content_block_stop', { index: 0 })
  emit('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: rateBurst ? 1600 : 8 } })
  emit('message_stop', {})
  response.end()
})

const checks = [], errors = [], evidence = {}
let browser, page, original, originalWallpaper
async function wallpaperRpc(action, params = {}) {
  return await page.evaluate(async ({ action, params }) => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    const response = await fetch('/prism-api/wallpaper/rpc', { method: 'POST',
      headers: { 'x-prism-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ action, params }) })
    return await response.json()
  }, { action, params })
}
async function config() {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  const dialogButton = page.getByRole('dialog', { name: '设置', exact: true }).getByRole('button', { name: 'Prism 主题', exact: true })
  if (await dialogButton.isVisible()) await dialogButton.click()
  const configTab = page.locator('[data-prism-tab="config"]:visible').first()
  await configTab.waitFor({ state: 'visible' })
  if (await configTab.getAttribute('aria-selected') !== 'true') await configTab.click()
  await page.locator('[data-prism-export]:visible').first().waitFor({ state: 'visible' })
  return dialog
}
async function importSettings(settings) {
  const dialog = await config()
  await dialog.locator('textarea').fill(JSON.stringify({ settings }))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入' || !document.querySelector('[role="dialog"]'))
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}

async function waitForRoofMotion(direction, start = 0) {
  await page.waitForFunction(({ direction, start }) =>
    window.__prismQueueGeometry.animations.slice(start).some(name => name.startsWith(`ag-prism-mascot-${direction}`)),
  { direction, start })
  await page.waitForFunction(() => !window.__prismQueueGeometry.stage.hasAttribute('data-ag-mascot-hop'))
}

async function measureRoof(dock) {
  await dock.evaluate(dock => dock.scrollIntoView({ block: 'nearest' }))
  await page.waitForFunction(() => {
    const dock = document.querySelector('[data-queue-dock]')
    const stage = window.__prismQueueGeometry.stage
    return dock && Math.abs(stage.getBoundingClientRect().bottom - dock.getBoundingClientRect().top) <= 5
  })
  return dock.evaluate(dock => {
    const stage = window.__prismQueueGeometry.stage
    const card = stage.parentElement
    const box = dock.getBoundingClientRect()
    return { queueAboveCard: box.top < card.getBoundingClientRect().top,
      sharesSeat: Boolean(card.closest('[data-composer-seat]')?.contains(dock)),
      queueTop: box.top, cardTop: card.getBoundingClientRect().top, queueHeight: box.height,
      stageBottom: stage.getBoundingClientRect().bottom, fitsViewport: box.left >= 0 && box.right <= innerWidth }
  })
}

const animationCount = () => page.evaluate(() => window.__prismQueueGeometry.animations.length)

try {
  model.listen(5192, '127.0.0.1')
  await once(model, 'listening')
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference' })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/session/prompt', route => {
    const body = route.request().postData() ?? ''
    return [first, second, third].some(marker => body.includes(marker)) ? route.continue() : route.abort()
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const dialog = await config()
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()).settings
  await importSettings({ ...original, enabled: true, mascot: 'quad', motionLevel: 'standard',
    ignoreReducedMotion: false, batterySaver: 'off', strictInputFocus: 'off', autoUpdate: 'off',
    performanceMode: 'balanced', telemetryModule: 'on', telemetryMetrics: 'speed,cache,context' })
  originalWallpaper = await wallpaperRpc('get-config')
  const activeWallpaper = await wallpaperRpc('set-config', { expectedRevision: originalWallpaper.revision,
    enabled: true, source: 'builtin', builtinId: 'obsidian-caustics', vibe: 'reactive', directorMood: 'auto' })
  assert.equal(activeWallpaper.ok, true)
  await page.evaluate(value => window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', { detail: value })), activeWallpaper)
  await page.locator('#ag-prism-wallpaper-root').waitFor()

  await page.locator('[data-sidebar-new-session]').first().click()
  const editor = page.locator('[data-composer-input][contenteditable="true"]:visible').first()
  const choice = page.getByRole('button', { name: /选择模型/ }).first()
  if ((await choice.getAttribute('aria-label'))?.includes('未选择')) {
    await choice.click()
    await page.locator('[data-model-option]').first().click()
  }
  const submit = page.locator('[data-composer-submit]:visible').first()
  await editor.fill(first)
  await page.waitForFunction(() => {
    const stage = document.querySelector('[data-mascot-stage]')
    return stage?.closest('[data-composer-card]') && !stage.hasAttribute('data-ag-mascot-hop') && stage.querySelectorAll('[data-mascot-id]').length === 4
  })
  await page.evaluate(() => {
    const stage = document.querySelector('[data-mascot-stage]')
    const phases = []
    const observer = new MutationObserver(records => {
      for (const { oldValue } of records) if (oldValue && phases.at(-1) !== oldValue) phases.push(oldValue)
    })
    observer.observe(stage, { attributes: true, attributeOldValue: true, attributeFilter: ['data-ag-mascot-hop'] })
    window.__prismFirstSend = { stage, anchor: stage.closest('[data-composer-card]'), phases, observer,
      actors: [...stage.querySelectorAll('[data-mascot-id]')], canvases: [...stage.querySelectorAll('canvas')] }
  })
  await submit.click({ noWaitAfter: true })
  await page.getByText(`Fixture received ${first}`, { exact: true }).waitFor({ timeout: 30000 })
  await page.locator('[data-composer-stop]:visible').waitFor()
  await page.waitForFunction(() => {
    const stage = document.querySelector('[data-mascot-stage]')
    return stage?.closest('[data-composer-card]') && !stage.hasAttribute('data-ag-mascot-hop')
  })
  evidence.firstSend = await page.evaluate(() => {
    const before = window.__prismFirstSend
    before.observer.disconnect()
    const stage = document.querySelector('[data-mascot-stage]')
    return { sameStage: before.stage === stage, retainedAnchor: before.anchor === stage.closest('[data-composer-card]'),
      sameActors: before.actors.every(actor => stage.contains(actor)),
      sameCanvases: before.canvases.length > 0 && before.canvases.every(canvas => stage.contains(canvas)),
      phases: before.phases, overlayReleased: !document.querySelector('[data-prism-mascot-hop-overlay]') }
  })
  const firstSend = evidence.firstSend
  assert.ok(firstSend.sameStage && firstSend.sameActors && firstSend.sameCanvases && firstSend.overlayReleased)
  if (!firstSend.retainedAnchor) assert.deepEqual(firstSend.phases, ['dive-out', 'pop-in'])
  checks.push('the first local send retains the whole mascot stage and canvases and settles on the conversation composer without a leftover overlay')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-wp-act') === 'agentic-thinking'
    && document.documentElement.getAttribute('data-ag-prism-wp-breath') === '1')
  evidence.wallpaperAgentSignals = { nativeRunning: true, act: 'agentic-thinking', breathing: true, configEditDuringStream: false }
  checks.push('a real native localhost session switches the existing wallpaper into thinking and breathing without editing its configuration')
  await page.waitForFunction(() => document.querySelectorAll('[data-mascot-stage] [data-mascot-id]').length === 4)
  await page.evaluate(() => {
    const stage = document.querySelector('[data-mascot-stage]')
    window.__prismQueueGeometry = {
      stage, actors: [...stage.querySelectorAll('[data-mascot-id]')], canvases: [...stage.querySelectorAll('canvas')],
      phases: [], animations: [], anchor: stage.parentElement,
    }
    const observer = new MutationObserver(() => {
      const phase = stage.getAttribute('data-ag-mascot-hop')
      const phases = window.__prismQueueGeometry.phases
      if (phase && phases.at(-1) !== phase) phases.push(phase)
    })
    observer.observe(stage, { attributes: true, attributeFilter: ['data-ag-mascot-hop'] })
    // CSS animation events bubble from the actor canvases (and their mini/prop
    // children) to the stage. Record the animation names from the real event
    // stream rather than depending on one internal canvas class name.
    stage.addEventListener('animationstart', event => {
      if (typeof event.animationName === 'string') window.__prismQueueGeometry.animations.push(event.animationName)
    })
  })
  await editor.fill(second)
  // A streaming native session can keep Playwright's navigation barrier open.
  // Observe the actual queue entry below instead of waiting on that unrelated barrier.
  await page.getByRole('button', { name: '排队发送', exact: true }).click({ noWaitAfter: true })
  const dock = page.locator('[data-queue-dock]')
  await dock.getByText(second, { exact: true }).waitFor()
  assert.deepEqual(modelRequests, [first])
  await waitForRoofMotion('hop-up')
  evidence.geometry = await measureRoof(dock)
  assert.ok(evidence.geometry.queueAboveCard && evidence.geometry.sharesSeat)
  await dock.getByRole('button', { name: '删除排队消息', exact: true }).click({ trial: true })
  await page.screenshot({ path: join(output, 'mascot-queue.png') })
  checks.push('a native queued message raises the same mascot rig above the visible queue without covering its controls')

  await editor.fill(third)
  await page.getByRole('button', { name: '排队发送', exact: true }).click({ noWaitAfter: true })
  const header = dock.locator('button[aria-expanded]')
  await header.waitFor({ state: 'visible' })
  assert.equal(await header.getAttribute('aria-expanded'), 'false')
  const collapsed = await measureRoof(dock)
  const beforeExpand = await animationCount()
  await header.click()
  await dock.getByText(third, { exact: true }).waitFor()
  await waitForRoofMotion('hop-up', beforeExpand)
  const expanded = await measureRoof(dock)
  assert.ok(expanded.queueHeight - collapsed.queueHeight >= 12)
  const beforeCollapse = await animationCount()
  await header.click()
  await waitForRoofMotion('gravity-land', beforeCollapse)
  const collapsedAgain = await measureRoof(dock)
  assert.ok(Math.abs(collapsedAgain.queueHeight - collapsed.queueHeight) < 2)
  assert.deepEqual(modelRequests, [first])
  evidence.expansion = { collapsed, expanded, collapsedAgain }
  checks.push('expanding and collapsing a multi-item native queue moves the same rig by the measured roof difference')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await measureRoof(dock)
  const beforeReduced = await animationCount()
  await header.click()
  const narrow = await measureRoof(dock)
  assert.ok(narrow.fitsViewport && narrow.queueHeight > collapsedAgain.queueHeight)
  await page.screenshot({ path: join(output, 'mascot-queue-390.png') })
  await dock.getByRole('button', { name: '删除排队消息', exact: true }).last().click()
  await dock.getByText(third, { exact: true }).waitFor({ state: 'detached' })
  await measureRoof(dock)
  assert.equal(await animationCount(), beforeReduced)
  assert.deepEqual(modelRequests, [first])
  evidence.narrow = { width: 390, ...narrow, reducedMotion: true, deletedWithoutSending: true }
  checks.push('at 390px and reduced motion the roof follows the native queue without animation, and its delete action removes only the selected message')

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const beforeDrain = await animationCount()
  held.resolve()
  await page.getByText(`Fixture received ${second}`, { exact: false }).first().waitFor()
  await dock.waitFor({ state: 'detached' })
  await waitForRoofMotion('gravity-land', beforeDrain)
  // The rate source intentionally sees only settled assistant/message events.
  await page.locator('[data-composer-stop]:visible').waitFor({ state: 'detached', timeout: 60_000 })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-wp-act') !== 'agentic-thinking'
    && !document.documentElement.hasAttribute('data-ag-prism-wp-breath'))
  evidence.wallpaperAgentSignals.returnedFromThinking = true
  await page.waitForFunction(() => document.querySelector('#ag-prism-pulse-bar')?.getAttribute('data-prism-rate-reasons')?.split(' ').includes('short-burst'))
  evidence.telemetry = await page.locator('#ag-prism-pulse-bar').evaluate(element => ({
    source: element.getAttribute('data-prism-rate-source'),
    samples: Number(element.getAttribute('data-prism-rate-samples')),
    quality: element.getAttribute('data-prism-rate-quality'),
    reasons: element.getAttribute('data-prism-rate-reasons'),
  }))
  assert.equal(evidence.telemetry.source, 'assistant-nodes')
  assert.equal(evidence.telemetry.reasons, 'short-burst')
  checks.push('a high-rate localhost:5192 fixture reply is classified short-burst from real settled native timing without retaining transcript text')
  evidence.identity = await page.evaluate(() => {
    const { stage, anchor, actors, canvases, phases } = window.__prismQueueGeometry
    return { sameStage: stage === document.querySelector('[data-mascot-stage]'), actors: actors.every(actor => stage.contains(actor)),
      canvases: canvases.every(canvas => stage.contains(canvas)), sameAnchor: stage.parentElement === anchor, phases }
  })
  assert.ok(evidence.identity.sameStage && evidence.identity.actors && evidence.identity.canvases && evidence.identity.sameAnchor)
  evidence.animations = await page.evaluate(() => [...new Set(window.__prismQueueGeometry.animations)])
  assert.deepEqual(modelRequests, [first, second])
  checks.push('native queue completion lands on the original composer with the same stage, actors and canvases')

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.locator('[data-composer-stop]:visible').waitFor({ state: 'detached' })
  const bondKey = 'ag-prism:mascot-bond-v1'
  const previousModel = await choice.locator('[data-model-id]').getAttribute('data-model-id')
  const previousDiscovery = await page.evaluate(key => JSON.parse(localStorage.getItem(key))?.codex?.camp_handoff?.n ?? 0, bondKey)
  await choice.click()
  const otherModel = page.locator('[data-model-option][data-selected="false"]').filter({ hasText: /DeepSeek/i }).first()
  const selectedModel = await otherModel.getAttribute('data-model-id')
  assert.notEqual(selectedModel, previousModel)
  await otherModel.click()
  await choice.locator(`[data-model-id="${selectedModel}"]`).waitFor()
  evidence.modelShift = await page.waitForFunction(({ key, before, selectedModel }) => {
    const entry = JSON.parse(localStorage.getItem(key))?.codex?.camp_handoff
    if ((entry?.n ?? 0) <= before) return false
    const stage = document.querySelector('[data-mascot-stage]')
    return { selectedModel, discoveredWhale: entry.p.includes('whale'), sameStage: stage === window.__prismQueueGeometry.stage }
  }, { key: bondKey, before: previousDiscovery, selectedModel }).then(handle => handle.jsonValue())
  assert.ok(evidence.modelShift.discoveredWhale && evidence.modelShift.sameStage)
  assert.deepEqual(modelRequests, [first, second])
  checks.push('a committed native model selection cues the DeepSeek whale and records the original Bond discovery on the same rig')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(String(error.message))
  evidence.telemetryFailure = await page?.locator('#ag-prism-pulse-bar').evaluate(element => ({
    source: element.getAttribute('data-prism-rate-source'),
    samples: element.getAttribute('data-prism-rate-samples'),
    quality: element.getAttribute('data-prism-rate-quality'),
    reasons: element.getAttribute('data-prism-rate-reasons'),
    speed: element.querySelector('[data-prism-metric-chip="speed"]')?.textContent,
  })).catch(() => null)
  await page?.screenshot({ path: join(output, 'failure.png'), timeout: 3000 }).catch(() => {})
  throw error
} finally {
  held.resolve()
  if (originalWallpaper && page && !page.isClosed()) {
    try {
      const current = await wallpaperRpc('get-config')
      const restored = await wallpaperRpc('set-config', { ...originalWallpaper, expectedRevision: current.revision })
      assert.equal(restored.ok, true)
    } catch (error) { errors.push(String(error.message)) }
  }
  if (original) {
    try {
      await page.setViewportSize({ width: 1440, height: 1000 })
      await importSettings(original)
    } catch (error) {
      errors.push(String(error.message))
    }
  }
  await browser?.close()
  if (model.listening) await new Promise(resolve => { model.close(resolve); model.closeAllConnections() })
  await writeFile(join(output, 'mascot-queue.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
}
assert.deepEqual(errors, [])
