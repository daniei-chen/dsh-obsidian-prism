/** Real Harness WebGL workers, via the isolated native browser launcher. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'
import { clickNativePrismSettings, waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference' })
await context.route('**/api/session/prompt', route => route.abort())
// Controlled desktop marker: enables the installed client's Desktop-only visibility poller.
// As in native-wallpaper.mjs, this supplies no real Desktop bridge or OS measurement.
await context.addInitScript(() => { window.dshDesktop = { protocolVersion: 1 } })
// Exercise the installed poller/threshold without claiming real OS window coverage.
let coveredRatio = 0.79
const coverageSamples = []
await context.route('**/prism-api/window-visibility', route => {
  const sample = { available: true, coveredRatio, minimized: false }
  coverageSamples.push({ ...sample, at: Date.now() })
  return route.fulfill({ contentType: 'application/json', body: JSON.stringify(sample) })
})
const page = await context.newPage()
await page.addInitScript(() => {
  const nativeWorker = window.Worker
  const records = window.__prismWorkerRecords = []
  const objects = window.__prismWorkerFiles = new Set()
  const instances = window.__prismWorkerInstances = new Map()
  const canvases = window.__prismWorkerCanvases = new Map()
  const paints = window.__prismCanvasPaintRecords = []
  const canvasIds = new WeakMap(), offscreenIds = new WeakMap(), wrappedContexts = new WeakSet()
  const targetCanvas = canvas => canvas?.matches?.('.ag-cs-brand-glow,.ag-cs-ripple-canvas,.ag-cs-conv-glow')
  const canvasId = canvas => {
    if (!canvasIds.has(canvas)) {
      const id = paints.length
      canvasIds.set(canvas, id); canvases.set(id, canvas)
      paints.push({ id, className: canvas.className, context: '', draws: 0, readbacks: 0, nonTransparent: false, readbackError: null })
    }
    return canvasIds.get(canvas)
  }
  const transfer = HTMLCanvasElement.prototype.transferControlToOffscreen
  if (transfer) HTMLCanvasElement.prototype.transferControlToOffscreen = function (...args) {
    const offscreen = transfer.apply(this, args)
    if (targetCanvas(this)) offscreenIds.set(offscreen, canvasId(this))
    return offscreen
  }
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    const ctx = getContext.call(this, type, ...args)
    if (!ctx || !targetCanvas(this) || wrappedContexts.has(ctx)) return ctx
    wrappedContexts.add(ctx)
    const record = paints[canvasId(this)]
    record.context = type
    for (const name of type === '2d' ? ['fillText', 'fillRect', 'drawImage', 'putImageData'] : ['drawArrays', 'drawElements']) {
      if (typeof ctx[name] !== 'function') continue
      const draw = ctx[name]
      ctx[name] = function (...drawArgs) {
        const result = draw.apply(this, drawArgs)
        record.draws++
        // Only the controlled fallback stage opts into synchronous pixel readback.
        const canvas = this.canvas
        if (window.__prismSampleFallbackPixels && !record.nonTransparent && record.readbacks < 24 && canvas.width > 0 && canvas.height > 0) {
          record.readbacks++
          try {
            let pixels
            if (type === '2d') pixels = this.getImageData(0, 0, canvas.width, canvas.height).data
            else {
              pixels = new Uint8Array(canvas.width * canvas.height * 4)
              this.readPixels(0, 0, canvas.width, canvas.height, this.RGBA, this.UNSIGNED_BYTE, pixels)
            }
            for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) { record.nonTransparent = true; break }
          } catch (error) { record.readbackError = String(error.message || error) }
        }
        return result
      }
    }
    return ctx
  }
  window.__prismMotionObservations = []
  const motionState = name => window.__prismMotionObservations.push({
    name, ms: Math.round(performance.now()), hidden: document.hidden, focused: document.hasFocus(),
    winBlur: document.documentElement.getAttribute('data-ag-cs-win-blur'),
    occluded: document.documentElement.getAttribute('data-prism-motion-occluded'),
  })
  window.addEventListener('blur', () => motionState('blur'))
  window.addEventListener('focus', () => motionState('focus'))
  window.addEventListener('dsh:prism:motion-visibility', () => motionState('motion-visibility'))
  document.addEventListener('mouseleave', () => motionState('mouseleave'))
  window.__prismPointerExits = 0
  document.addEventListener('mouseout', event => {
    if (event.relatedTarget === null && event.isTrusted) { window.__prismPointerExits++; motionState('pointer-exit') }
  })
  const nativeCreate = URL.createObjectURL.bind(URL), nativeRevoke = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = blob => {
    const url = nativeCreate(blob)
    if (blob.type === 'application/javascript') objects.add(url)
    return url
  }
  URL.revokeObjectURL = url => {
    objects.delete(url)
    for (const record of records) if (record.url === url) record.urlRevoked = true
    return nativeRevoke(url)
  }
  window.Worker = class extends nativeWorker {
    constructor(url, options) {
      super(url, options)
      if (!objects.has(String(url))) return
      const record = { id: records.length, url: String(url), urlRevoked: false, canvasId: null,
        mode: '', ready: false, firstFrame: false, probeOk: false, draws: 0,
        sleeps: 0, clears: 0, releases: 0, resizes: 0, messageerrors: 0, terminated: false, events: [] }
      const started = performance.now()
      const note = name => record.events.push({ name, ms: Math.round(performance.now() - started) })
      records.push(record)
      instances.set(record.id, this)
      this.addEventListener('message', ({ data }) => {
        if (data.type === 'ready') { record.ready = true; note('ready') }
        if (data.type === 'first-frame') record.firstFrame = true
        if (data.type === 'probe') record.probeOk = data.ok === true
        if (data.type === 'error' || data.type === 'contextlost') note(data.reason || data.type)
      })
      this.addEventListener('error', event => note(event.message || 'worker-error'))
      this.addEventListener('messageerror', event => {
        record.messageerrors++
        record.events.push({ name: 'messageerror', trusted: event.isTrusted, ms: Math.round(performance.now() - started) })
      })
      const send = this.postMessage.bind(this), terminate = this.terminate.bind(this)
      this.postMessage = (data, transfer) => {
        const result = send(data, transfer)
        if (data.type === 'init') { record.mode = data.mode; record.canvasId = offscreenIds.get(data.canvas) ?? null; note('init') }
        if (data.type === 'dispose') note('dispose')
        if (data.type === 'draw') {
          record.draws++
          if (data.hu) record.palette = { baseA: data.hu.baseA, prismB: data.hu.prismB, modes: data.hu.modes, conv: data.hu.pre1[0] >= 8, spec: data.spec }
        }
        for (const [type, counter] of [['sleep', 'sleeps'], ['clear', 'clears'], ['release', 'releases'], ['resize', 'resizes']]) {
          if (data.type === type) { record[counter]++; note(type) }
        }
        return result
      }
      this.terminate = () => { record.terminated = true; instances.delete(record.id); note('terminate'); terminate() }
    }
  }
})
const errors = [], checks = [], evidence = {
  controlledFixtures: {
    desktopMarker: 'Injects window.dshDesktop = { protocolVersion: 1 } before client startup to enable the installed Desktop-only motionVisibility poller in headless Chromium. This is a controlled marker, not a real Desktop bridge or hardware/OS coverage claim.',
    coverage: 'Intercepts only /prism-api/window-visibility with 0.79 → 0.80 → 0.20. The installed poller, native pause flags and real Worker protocol remain under observation; OS coverage is not measured.',
    blur: 'Temporarily makes document.hasFocus() return false and dispatches synthetic blur while the document stays visible, observing for 1600ms across the existing 1200ms blur debounce. Restores the original getter and dispatches focus afterward. Pointer exit uses Chromium mouse input. No native pause attribute is written; neither focus nor coverage fixtures establish OS foreground-window behavior.',
    messageerror: 'Dispatches an untrusted MessageEvent(messageerror) on a real ready render Worker. No invalid shader, context loss or GPU damage is induced. Success requires actual replacement-canvas draw calls and nontransparent pixel readback.',
    timing: 'Sleep/release counters are successful main-to-Worker posts, not Worker acknowledgements. First-frame-before-ready sleep/release races remain unit-only; this installed fixture does not force their timing.',
  },
  coverageSamples,
}
let original
page.on('pageerror', error => errors.push(error.message))
page.setDefaultTimeout(15000)
async function config() {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  const configTab = dialog.locator('[data-prism-tab="config"]')
  if (!await configTab.isVisible()) await clickNativePrismSettings(page, dialog)
  if (await configTab.getAttribute('aria-selected') !== 'true') await configTab.press('Enter')
  await dialog.locator('[data-prism-tab="config"][aria-selected="true"]').waitFor()
  return dialog
}
async function importSettings(settings) {
  const dialog = await config()
  await dialog.locator('textarea').fill(JSON.stringify({ settings }))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
// Use a new JS realm so the conversation starts without the home page's cached
// WebGL probe. Only delivery is gated: neither Worker messages nor draws are faked.
async function verifyColdUpgrade() {
  const cold = await context.newPage()
  cold.on('pageerror', err => errors.push(err.message))
  try {
    await cold.addInitScript(() => {
      const result = window.__coldHandoff = { probes: 0, draws: 0, freed: 0, candidateCount: 0 }
      let direct, pending, resumeProbe
      const visible = canvas => canvas?.isConnected && canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      const snapshot = () => ({ direct: !!visible(direct), candidate: !!visible(pending),
        directConnected: !!direct?.isConnected, count: document.querySelectorAll('canvas.ag-cs-conv-glow').length,
        draws: result.draws, freed: result.freed })
      const release = () => {
        if (!resumeProbe || !visible(direct) || !result.draws) return
        const run = resumeProbe
        resumeProbe = null
        result.before = snapshot()
        run()
      }
      const proto = WebGL2RenderingContext.prototype
      const draw = proto.drawArrays, free = proto.deleteProgram
      proto.drawArrays = function (...args) {
        const value = draw.apply(this, args)
        if (this.canvas.matches?.('.ag-cs-conv-glow')) {
          direct = this.canvas
          result.draws++
          if (resumeProbe) queueMicrotask(release)
        }
        return value
      }
      proto.deleteProgram = function (...args) {
        if (this.canvas === direct) result.freed++
        return free.apply(this, args)
      }
      const transfer = HTMLCanvasElement.prototype.transferControlToOffscreen
      const ids = new WeakMap()
      HTMLCanvasElement.prototype.transferControlToOffscreen = function (...args) {
        const offscreen = transfer.apply(this, args)
        if (this.matches('.ag-cs-conv-glow')) ids.set(offscreen, this)
        return offscreen
      }
      window.Worker = class extends window.Worker {
        constructor(...args) {
          super(...args)
          this.addEventListener('message', event => {
            const data = event.data
            if (data?.type === 'probe' && data.ok && !result.probes++) {
              event.stopImmediatePropagation()
              resumeProbe = () => this.onmessage?.(event)
              release()
            } else if (this.candidate && data?.type === 'ready') {
              result.ready = snapshot()
            } else if (this.candidate && data?.type === 'first-frame') {
              event.stopImmediatePropagation()
              result.received = snapshot()
              requestAnimationFrame(() => {
                result.held = snapshot()
                this.onmessage?.(event)
                result.swapped = snapshot()
              })
            }
          })
        }
        postMessage(data, ...args) {
          if (data?.type === 'init' && ids.has(data.canvas)) {
            this.candidate = pending = ids.get(data.canvas)
            result.candidateCount++
          }
          super.postMessage(data, ...args)
        }
      }
    })
    await cold.goto(url.href, { waitUntil: 'domcontentloaded' })
    await revealDemonstrationChats(cold)
    await cold.locator('[data-sidebar-root] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
    await cold.waitForFunction(() => !!window.__coldHandoff.swapped, null, { timeout: 12000 })
    const handoff = await cold.evaluate(() => window.__coldHandoff)
    assert.ok(handoff.before.draws > 0 && handoff.before.direct)
    assert.equal(handoff.candidateCount, 1)
    for (const state of [handoff.ready, handoff.received, handoff.held]) {
      assert.equal(state.count, 2)
      assert.ok(state.direct && !state.candidate && !state.freed)
    }
    assert.ok(!handoff.swapped.directConnected && handoff.swapped.candidate && handoff.swapped.freed > 0)
    assert.equal(handoff.swapped.count, 1)
    evidence.coldHandoff = handoff
  } catch (error) {
    evidence.coldHandoff = await cold.evaluate(() => window.__coldHandoff).catch(() => undefined)
    throw error
  } finally { await cold.close(); await page.bringToFront() }
}
async function workerObservation(id, durationMs = 0) {
  return page.evaluate(async ({ id, durationMs }) => {
    if (durationMs) await new Promise(resolve => setTimeout(resolve, durationMs))
    const record = window.__prismWorkerRecords[id]
    return { id, draws: record.draws, sleeps: record.sleeps, clears: record.clears, releases: record.releases,
      terminated: record.terminated, hidden: document.hidden, focused: document.hasFocus(),
      winBlur: document.documentElement.getAttribute('data-ag-cs-win-blur'),
      occluded: document.documentElement.getAttribute('data-prism-motion-occluded') }
  }, { id, durationMs })
}
function assertContinues(before, after, label) {
  assert.equal(after.hidden, false, label + ': visible document')
  assert.notEqual(after.occluded, '1', label + ': below coverage threshold')
  assert.equal(after.terminated, false, label + ': same live worker')
  assert.ok(after.draws > before.draws, label + ': host keeps posting draws')
  for (const key of ['sleeps', 'clears', 'releases']) assert.equal(after[key], before[key], label + ': no ' + key)
}
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  const dialog = await config()
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()).settings
  assert.ok(original)
  const motionSettings = { ...original, enabled: true, homeLayout: 'classic', homeMode: 'classic', homeRipple: true, homeGlow: true, ambientIntensity: '100',
    convRipple: 'full', motionLevel: 'ultra', performanceMode: 'quality', batterySaver: 'off' }
  await importSettings(motionSettings)
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.locator('[data-phase="hero"]').waitFor({ state: 'visible' })
  await page.mouse.move(900, 450)
  await page.waitForFunction(() => {
    const workers = window.__prismWorkerRecords
    return workers.some(w => w.probeOk) && workers.some(w => w.mode === 'glow' && w.firstFrame && !w.terminated)
      && workers.some(w => w.mode === 'field' && w.firstFrame && !w.terminated)
  })
  evidence.home = await page.evaluate(() => window.__prismWorkerRecords.length)
  checks.push('the real native home renders its light and glyph field in OffscreenCanvas WebGL2 workers')

  await importSettings({ ...motionSettings, homeLayout: 'off', homeMode: 'off' })
  await page.waitForFunction(() => !document.querySelector('[data-phase="hero"] .ag-cs-ripple-host'))
  const disabledHome = await page.evaluate(() => window.__prismWorkerRecords.filter(w => w.mode && w.firstFrame).map(w => w.draws))
  await page.waitForTimeout(300)
  assert.deepEqual(await page.evaluate(() => window.__prismWorkerRecords.filter(w => w.mode && w.firstFrame).map(w => w.draws)), disabledHome)
  checks.push('turning the home layout off removes the home layer and stops its Worker draws')
  await verifyColdUpgrade()
  checks.push('cold chat keeps its painted WebGL2 canvas through Worker ready, then frees the old program and swaps once on a real first frame with controlled delivery')
  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-root] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await page.locator('.ag-cs-conv-glow').first().waitFor({ state: 'visible' })
  await page.waitForFunction(count => window.__prismWorkerRecords.slice(count)
    .some(w => w.mode === 'glow' && w.firstFrame && !w.terminated), evidence.home)
  evidence.workers = await page.evaluate(() => window.__prismWorkerRecords)
  checks.push('native chat navigation renders the installed conversation glow in its own worker')

  // Quality-mode chat idle motion is continuous; home has a legitimate 1200ms idle sleep.
  await page.waitForFunction(() => {
    const cv = document.querySelector('[data-prism-conversation-surface][data-ag-cs-conv-ripple-host] > [data-ripple-mode="conv"] .ag-cs-ripple-canvas')
    return document.documentElement.getAttribute('data-ag-cs-conv-ripple') === '1' && cv && document.querySelector('.ag-cs-conv-glow')
      && window.__prismWorkerRecords.some(w => w.mode === 'field' && w.firstFrame && !w.terminated && window.__prismWorkerCanvases.get(w.canvasId) === cv)
  })
  checks.push('conversation glyphs and bottom glow remain available while the home layout is off')
  let conversationWorkerId = await page.evaluate(count => window.__prismWorkerRecords.slice(count)
    .find(w => w.mode === 'glow' && w.firstFrame && !w.terminated)?.id, evidence.home)
  assert.ok(Number.isInteger(conversationWorkerId))
  await page.waitForFunction(() => !document.hidden && document.documentElement.getAttribute('data-prism-motion-occluded') !== '1')
  assert.ok(coverageSamples.some(sample => sample.coveredRatio === 0.79), 'installed visibility poll reaches the controlled 79% sample')
  const belowBefore = await workerObservation(conversationWorkerId)
  const belowAfter = await workerObservation(conversationWorkerId, 350)
  assertContinues(belowBefore, belowAfter, '79% coverage fixture')

  const blurBefore = await workerObservation(conversationWorkerId)
  let blurAfter
  try {
    await page.evaluate(() => {
      window.__prismOriginalHasFocus = Object.getOwnPropertyDescriptor(document, 'hasFocus')
      Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false })
      window.dispatchEvent(new Event('blur'))
    })
    blurAfter = await workerObservation(conversationWorkerId, 1600)
    assert.equal(blurAfter.focused, false, 'controlled blur actually reaches unfocused getter paths')
  } finally {
    await page.evaluate(() => {
      if (window.__prismOriginalHasFocus) Object.defineProperty(document, 'hasFocus', window.__prismOriginalHasFocus)
      else delete document.hasFocus
      delete window.__prismOriginalHasFocus
      window.dispatchEvent(new Event('focus'))
    })
  }
  assertContinues(blurBefore, blurAfter, 'synthetic blur below 80% coverage')

  await page.mouse.move(900, 450)
  const exitsBefore = await page.evaluate(() => window.__prismPointerExits)
  const leaveBefore = await workerObservation(conversationWorkerId)
  await page.mouse.move(-20, -20)
  await page.waitForFunction(count => window.__prismPointerExits > count, exitsBefore)
  const leaveAfter = await workerObservation(conversationWorkerId, 350)
  assertContinues(leaveBefore, leaveAfter, 'trusted pointer exit below 80% coverage')
  checks.push('visible conversation workers continue drawing after controlled blur and trusted pointer exit below the native 80% coverage threshold')

  const coveredBefore = await workerObservation(conversationWorkerId)
  coveredRatio = 0.8
  // No focus/pointer event or manual root-attribute write: the installed poller publishes.
  await page.waitForFunction(({ id, sleeps }) => document.documentElement.getAttribute('data-prism-motion-occluded') === '1'
    && window.__prismWorkerRecords[id].sleeps > sleeps, { id: conversationWorkerId, sleeps: coveredBefore.sleeps })
  const coveredStart = await workerObservation(conversationWorkerId)
  const coveredAfter = await workerObservation(conversationWorkerId, 500)
  assert.equal(coveredAfter.hidden, false)
  assert.equal(coveredAfter.occluded, '1')
  assert.ok(coveredAfter.sleeps > coveredBefore.sleeps, '80% native publication posts sleep')
  assert.equal(coveredAfter.draws, coveredStart.draws, 'draw posts stop while coverage remains at 80%')
  assert.equal(coveredAfter.terminated, false, 'coverage pause keeps the render Worker alive')
  coveredRatio = 0.2
  await page.waitForFunction(({ id, draws }) => document.documentElement.getAttribute('data-prism-motion-occluded') !== '1'
    && window.__prismWorkerRecords[id].draws > draws, { id: conversationWorkerId, draws: coveredAfter.draws })
  const resumed = await workerObservation(conversationWorkerId)
  const resumedAfter = await workerObservation(conversationWorkerId, 350)
  assertContinues(resumed, resumedAfter, '20% coverage recovery without focus or pointer input')
  evidence.motion = { conversationWorkerId, belowBefore, belowAfter, blurBefore, blurAfter, leaveBefore, leaveAfter,
    coveredBefore, coveredStart, coveredAfter, resumed, resumedAfter,
    observations: await page.evaluate(() => window.__prismMotionObservations) }
  checks.push('the installed visibility poller pauses real Worker draw posts at controlled 80% coverage and resumes at 20% without focus or pointer input')

  // These inputs isolate the palette protocol. The wallpaper suite separately
  // drives native saves and checks the resulting attributes on actual media.
  evidence.controlledFixtures.wallpaper = 'Controlled root palette, live/mono and bottom-aura attributes. Draw payloads captured from real Worker posts.'
  const paletteFixture = async color => page.evaluate(color => {
    const root = document.documentElement
    root.setAttribute('data-prism-wallpaper-bottom-aura', 'true')
    root.setAttribute('data-ag-cs-wallpaper', 'true')
    root.setAttribute('data-ag-wp-live', 'light')
    root.setAttribute('data-ag-wp-persona', color === 'mono' ? 'mono' : 'color')
    for (let i = 0; i < 4; i++) root.style.setProperty('--ag-wp-glow-' + i, color === 'mono' ? '#000' : color)
    window.dispatchEvent(new Event('ag-prism-wp-vars-updated'))
  }, color)
  const palette = async (id, index) => {
    await page.waitForFunction(({ id, index }) => {
      const p = window.__prismWorkerRecords[id].palette
      return p?.conv && (index === -1 ? p.spec === 5 : p.baseA[index] === 0.86 && p.prismB[index] === 1)
    }, { id, index })
    return page.evaluate(id => window.__prismWorkerRecords[id].palette, id)
  }
  await paletteFixture('#ff0000')
  const red = await palette(conversationWorkerId, 0)
  await paletteFixture('#0000ff')
  const blue = await palette(conversationWorkerId, 2)
  await paletteFixture('mono')
  const mono = await palette(conversationWorkerId, -1)
  evidence.wallpaperPalette = { red, blue, mono }
  checks.push('red, blue and mono wallpaper inputs change the real conversation Worker uniforms without replacing its canvas')
  await page.evaluate(() => document.documentElement.setAttribute('data-prism-wallpaper-bottom-aura', 'false'))
  await page.waitForFunction(id => {
    const r = window.__prismWorkerRecords[id]
    return r.terminated && r.urlRevoked && !window.__prismWorkerCanvases.get(r.canvasId).isConnected && !document.querySelector('.ag-cs-conv-glow')
  }, conversationWorkerId)
  const retired = await workerObservation(conversationWorkerId)
  assert.equal((await workerObservation(conversationWorkerId, 350)).draws, retired.draws)
  await paletteFixture('#ff0000')
  const newWorker = await page.waitForFunction(id => {
    const canvas = document.querySelectorAll('.ag-cs-conv-glow')
    if (canvas.length !== 1) return false
    return window.__prismWorkerRecords.find(r => r.id !== id && !r.terminated && r.firstFrame && r.mode === 'glow'
      && window.__prismWorkerCanvases.get(r.canvasId) === canvas[0])?.id
  }, conversationWorkerId)
  conversationWorkerId = await newWorker.jsonValue()
  evidence.wallpaperPalette.restored = await palette(conversationWorkerId, 0)
  evidence.wallpaperPalette.retired = retired
  checks.push('disabling bottom glow detaches the canvas, terminates the Worker and revokes its URL; restoring it paints one new canvas')
  await page.evaluate(() => {
    const root = document.documentElement
    for (const key of ['data-ag-cs-wallpaper', 'data-prism-wallpaper-bottom-aura', 'data-ag-wp-live', 'data-ag-wp-persona']) root.removeAttribute(key)
    for (let i = 0; i < 4; i++) root.style.removeProperty('--ag-wp-glow-' + i)
    window.dispatchEvent(new Event('ag-prism-wp-vars-updated'))
  })
  await importSettings(motionSettings)
  const fallback = await context.newPage()
  fallback.on('pageerror', error => errors.push(error.message))
  try {
    await fallback.addInitScript(() => {
      window.__prismBlockedBlobWorkers = 0
      window.Worker = class extends window.Worker {
        constructor(url, options) {
          if (String(url).startsWith('blob:')) {
            window.__prismBlockedBlobWorkers++
            throw new DOMException('Blob workers blocked in test', 'SecurityError')
          }
          super(url, options)
        }
      }
    })
    await fallback.goto(url.href, { waitUntil: 'domcontentloaded' })
    await fallback.locator('[data-sidebar-new-session]').first().click()
    await fallback.mouse.move(900, 450)
    await fallback.waitForFunction(() => window.__prismBlockedBlobWorkers > 0 &&
      ['.ag-cs-brand-glow', '.ag-cs-ripple-canvas'].every(selector => {
        const canvas = document.querySelector(`[data-phase="hero"] canvas${selector}`)
        return canvas?.width > 0 && canvas?.height > 0 && getComputedStyle(canvas).visibility === 'visible'
      }))
    evidence.fallback = await fallback.evaluate(() => window.__prismBlockedBlobWorkers)
  } finally { await fallback.close(); await page.bringToFront() }
  checks.push('worker construction rejection keeps the native home rendered on ordinary canvases')

  const foregroundDraws = (await workerObservation(conversationWorkerId)).draws
  await page.waitForFunction(({ id, draws }) => !document.hidden && window.__prismWorkerRecords[id].draws > draws
    && !window.__prismWorkerRecords[id].terminated, { id: conversationWorkerId, draws: foregroundDraws })
  // Switching between seeded chats must not destroy the existing painted seat.
  // Fail the Worker while held, so the replacement has to paint without a send.
  const sessions = page.locator('[data-sidebar-root] [data-row-key^="session:"]').filter({ hasText: /RC8/ })
  await revealDemonstrationChats(page, 2)
  const previousView = await page.evaluateHandle(() => document.querySelector('[data-conversation-content][data-content-phase="active"]'))
  const beforeRoute = await workerObservation(conversationWorkerId)
  await sessions.nth(1).click()
  await page.waitForFunction(({ old, id }) => {
    const view = document.querySelector('[data-conversation-content][data-content-phase="active"]')
    const record = window.__prismWorkerRecords[id]
    const canvas = window.__prismWorkerCanvases.get(record.canvasId)
    return view && view !== old && !record.terminated && canvas?.isConnected
      && canvas.closest('[data-aura-sleep="1"]') && document.querySelectorAll('.ag-cs-conv-glow').length === 1
  }, { old: previousView, id: conversationWorkerId })
  await previousView.dispose()
  const heldRoute = await workerObservation(conversationWorkerId)
  const heldAfter = await workerObservation(conversationWorkerId, 300)
  assert.equal(heldAfter.draws, heldRoute.draws)
  assert.ok(heldAfter.sleeps > beforeRoute.sleeps)
  evidence.heldRoute = { beforeRoute, heldRoute, heldAfter }
  checks.push('switching seeded chats preserves the same painted Worker canvas and holds the previous frame')
  // The browser still owns a healthy real Worker. Inject only its receiver error event.
  const fixture = await page.evaluate(id => {
    const record = window.__prismWorkerRecords[id], worker = window.__prismWorkerInstances.get(id)
    const canvas = window.__prismWorkerCanvases.get(record.canvasId)
    if (!worker || record.terminated || !record.ready || !canvas?.isConnected) throw new Error('messageerror fixture needs a ready installed render Worker and its canvas')
    window.__prismSampleFallbackPixels = true
    const event = new MessageEvent('messageerror')
    const detail = { workerId: id, oldCanvasId: record.canvasId, oldCanvasConnected: canvas.isConnected,
      injectedType: event.type, trusted: event.isTrusted, before: { draws: record.draws, messageerrors: record.messageerrors } }
    worker.dispatchEvent(event)
    return detail
  }, conversationWorkerId)
  evidence.messageerror = { ...fixture, result: 'pending' }
  await page.waitForFunction(({ workerId, oldCanvasId }) => {
    const record = window.__prismWorkerRecords[workerId]
    const oldCanvas = window.__prismWorkerCanvases.get(oldCanvasId)
    const next = document.querySelector('canvas.ag-cs-conv-glow')
    const paint = window.__prismCanvasPaintRecords.find(p => window.__prismWorkerCanvases.get(p.id) === next)
    return record.messageerrors > 0 && record.terminated && record.urlRevoked && !oldCanvas?.isConnected
      && next?.isConnected && next.width > 0 && next.height > 0 && getComputedStyle(next).display !== 'none'
      && getComputedStyle(next).visibility !== 'hidden' && paint?.draws > 0 && paint.nonTransparent
  }, fixture)
  const fallbackPaint = await page.evaluate(() => {
    window.__prismSampleFallbackPixels = false
    const canvas = document.querySelector('canvas.ag-cs-conv-glow')
    const paint = window.__prismCanvasPaintRecords.find(p => window.__prismWorkerCanvases.get(p.id) === canvas)
    return { ...paint, width: canvas.width, height: canvas.height, connected: canvas.isConnected }
  })
  assert.notEqual(fallbackPaint.id, fixture.oldCanvasId, 'fallback paints a new native canvas')
  evidence.messageerror = { ...fixture, result: 'replacement-painted', fallbackPaint,
    failedWorker: await page.evaluate(id => window.__prismWorkerRecords[id], conversationWorkerId) }
  assert.equal((await page.evaluate(id => window.__prismCanvasPaintRecords[id].draws, fallbackPaint.id)), 1)
  checks.push('a controlled messageerror on a held real Worker replaces its canvas, paints nontransparent fallback pixels, terminates the failed worker and revokes its URL')

  await importSettings({ ...original, enabled: false })
  await page.waitForFunction(() => window.__prismWorkerRecords.every(w => w.terminated)
    && !window.__prismWorkerFiles.size && !window.__prismWorkerInstances.size)
  const cleanupBefore = await page.evaluate(id => {
    const canvas = window.__prismWorkerCanvases.get(id)
    return { ...window.__prismCanvasPaintRecords[id], connected: canvas.isConnected, width: canvas.width, height: canvas.height }
  }, fallbackPaint.id)
  assert.equal(cleanupBefore.connected, false, 'disable removes the fallback canvas')
  const cleanupAfter = await page.evaluate(async id => {
    await new Promise(resolve => setTimeout(resolve, 350))
    const canvas = window.__prismWorkerCanvases.get(id)
    return { ...window.__prismCanvasPaintRecords[id], connected: canvas.isConnected }
  }, fallbackPaint.id)
  assert.equal(cleanupAfter.draws, cleanupBefore.draws, 'no fallback draw after disable')
  evidence.messageerror.cleanup = { before: cleanupBefore, after: cleanupAfter }
  evidence.workers = await page.evaluate(() => window.__prismWorkerRecords)
  evidence.cleaned = true
  checks.push('disabling Prism terminates the render workers and revokes every observed worker URL')
  checks.push('disabling Prism removes the controlled-messageerror fallback canvas and leaves its draw counter unchanged')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(String(error.message))
  evidence.workers = await page.evaluate(() => window.__prismWorkerRecords).catch(() => undefined)
  evidence.diagnostics = await page.evaluate(() => ({
    root: Object.fromEntries([...document.documentElement.attributes].filter(a => /motion|ripple|ambient|wallpaper|browser-hole|ag-cs-style/.test(a.name)).map(a => [a.name,a.value])),
    hero: document.querySelectorAll('[data-phase="hero"]').length,
    views: [...document.querySelectorAll('[data-conversation-content][data-content-phase="active"]')].map(v => {
      const p = v.parentElement
      return { hidden: v.hidden, display: v.style.display, visibility: v.style.visibility, parent: p?.tagName, parentAttrs: p?.getAttributeNames(),
        aside: !!p?.closest('aside,[data-side-panel-body]'), nestedAside: !!p?.querySelector('aside,[data-side-panel-body]'),
        inSubagent: !!v.closest('[data-testid="subagent-tab-conversation"]'), rect: v.getBoundingClientRect().width }
    }),
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    holes: document.querySelectorAll('[data-has-browser-hole="true"],[data-has-drawer-browser-hole="true"]').length,
    paints: window.__prismCanvasPaintRecords,
    motion: window.__prismMotionObservations, workerFiles: [...window.__prismWorkerFiles],
    hidden: document.hidden, focused: document.hasFocus(),
    winBlur: document.documentElement.getAttribute('data-ag-cs-win-blur'),
    occluded: document.documentElement.getAttribute('data-prism-motion-occluded') })).catch(() => undefined)
  await page.screenshot({ path: join(output, 'failure.png'), timeout: 3000 }).catch(() => {})
  throw error
} finally {
  coveredRatio = 0.2
  if (original) {
    try {
      await importSettings(original)
      const dialog = await config()
      await dialog.locator('[data-prism-export]').click()
      assert.deepEqual(JSON.parse(await dialog.locator('textarea').inputValue()).settings, original)
      await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
      evidence.settingsRestored = true
    } catch (error) { errors.push('settings restore: ' + String(error.message)) }
  }
  await browser.close()
  await writeFile(join(output, 'ripple-workers.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
}
assert.deepEqual(errors, [])
