/** Installed upstream effort settings, launched in the isolated native browser profile. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' })
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.origin })
await context.route('**/api/session/prompt', route => route.abort())
let coveredRatio = 0
await context.addInitScript(() => { window.dshDesktop = { protocolVersion: 1 } })
await context.route('**/prism-api/window-visibility', route => route.fulfill({ json: { available: true, coveredRatio, minimized: false } }))
const page = await context.newPage()
await page.addInitScript(() => {
  window.__effortKeyTrace = []
  window.__effortSelections = []
  window.__effortClick = { events: [], snapshots: 0 }
  window.__effortCrystalSplit = (control, gl) => {
    // Restoration creates a new program. Read the uniform from the active one.
    const program = gl.getParameter(gl.CURRENT_PROGRAM)
    const location = program && gl.getUniformLocation(program, 'u_reduce')
    if (!location) throw new Error('Missing u_reduce on the installed crystal program')
    const uReduce = gl.getUniform(program, location)
    const ratio = uReduce - (uReduce > 3.5 ? 4 : 2)
    const surface = gl.canvas.getBoundingClientRect()
    const knob = control.querySelector('.ces-knob').getBoundingClientRect()
    const splitX = surface.left + ratio * surface.width
    const knobX = knob.left + knob.width / 2
    return { uReduce, ratio, splitX, knobX, deltaPx: Math.abs(splitX - knobX) }
  }
  document.addEventListener('dsh:prism:model-state', () => { window.__effortClick.snapshots++ })
  for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, ev => {
    if (ev.target?.closest?.('[data-ces-setting="quick"]')) {
      const record = { type, at: performance.now() }
      window.__effortClick.events.push(record)
      requestAnimationFrame(() => { record.toFrameMs = performance.now() - record.at })
    }
  }, true)
  document.addEventListener('dsh:prism:select-model', event => {
    window.__effortSelections.push({ ...event.detail })
  }, true)
  for (const [target, phase] of [[window, 'window'], [document, 'document']]) {
    target.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return
      const state = { phase, prevented: event.defaultPrevented,
        target: event.target?.getAttribute?.('data-ces-setting'),
        popup: Boolean(document.querySelector('[data-ces-settings]')),
        menu: Boolean(document.querySelector('[data-model-selector-panel]')) }
      window.__effortKeyTrace.push(state)
    }, true)
  }
})
page.setDefaultTimeout(15000)
const checks = [], errors = [], evidence = {}
let original
page.on('pageerror', error => errors.push(error.message))

async function nativePrismReady() {
  await page.locator('[data-slot="sidebar"] > *, [data-sidebar-root]').first().waitFor({ state: 'attached', timeout: 30000 })
  // The actual client plugin installs this registration marker even if the theme is disabled.
  await page.locator('style[data-plugin-css="@deepseek-ai/dsh-client-ui-prism/prism-core.css"]')
    .waitFor({ state: 'attached', timeout: 30000 })
}

async function settings() {
  await nativePrismReady()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: '账号菜单', exact: true })
    const opener = page.locator('[data-sidebar-opener]:visible')
    await account.or(opener).first().waitFor({ state: 'visible' })
    if (!await account.isVisible()) await opener.click()
    await account.click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.waitFor({ state: 'visible' })
  const prism = dialog.getByRole('button', { name: 'Prism 主题', exact: true })
  await prism.waitFor({ state: 'visible', timeout: 30000 })
  await prism.click()
  await dialog.locator('[data-prism-tab="config"]').click()
  return dialog
}

async function importSettings(value) {
  const dialog = await settings()
  await dialog.locator('textarea').fill(JSON.stringify({ settings: value }))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => /配置已安全校验并导入|safely validated and imported|güvenli.*içe aktarıldı/i
    .test(document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}

async function openSlider() {
  await nativePrismReady()
  await page.getByRole('button', { name: /选择模型/ }).first().click()
  const track = page.locator('.ces-track')
  await track.waitFor({ state: 'visible' })
  return track
}

function assertCrystalSplit(phase, split) {
  assert.ok(split.ratio >= 0 && split.ratio <= 1, `${phase}: invalid slider u_reduce ${split.uReduce}`)
  assert.ok(split.deltaPx <= 1, `${phase}: WebGL split ${split.splitX} differs from knob center ${split.knobX} by ${split.deltaPx}px`)
}

async function verifyKnobHighlight(track, report) {
  const bounds = await track.boundingBox()
  const knob = await track.locator('.ces-knob').boundingBox()
  const cx = knob.x + knob.width / 2, cy = knob.y + knob.height / 2
  const inward = cx < bounds.x + bounds.width / 2 ? 1 : -1
  const sample = async (dx, dy, near) => {
    const x = Math.round(cx + inward * dx), y = Math.round(cy + dy)
    await page.mouse.move(x, y)
    return track.evaluate(async (control, { x, y, near }) => {
      const knob = control.querySelector('.ces-knob')
      const rect = knob.getBoundingClientRect()
      const dx = x - rect.left - rect.width / 2, dy = y - rect.top - rect.height / 2
      const deadline = performance.now() + 1500
      // Pointer events can be coalesced until the next admitted animation frame.
      let px, py
      do {
        await new Promise(requestAnimationFrame)
        const style = getComputedStyle(knob)
        px = parseFloat(style.getPropertyValue('--knob-px'))
        py = parseFloat(style.getPropertyValue('--knob-py'))
        if (near ? Math.hypot(px - dx, py - dy) <= 1 : px === -9999 && py === -9999) break
      } while (performance.now() < deadline)
      const rim = getComputedStyle(knob, '::after')
      return { dx, dy, px, py, background: rim.backgroundImage, content: rim.content, hovered: control.matches(':hover') }
    }, { x, y, near })
  }
  const highlight = report.highlight = {}
  const near = highlight.near = await sample(6, -4, true)
  assert.ok(near.hovered && Math.hypot(near.px - near.dx, near.py - near.dy) <= 1, 'Crystal highlight must follow the pointer relative to the knob center')
  assert.notEqual(near.content, 'none')
  assert.match(near.background, /radial-gradient\(/)
  const far = highlight.far = await sample(68, 0, false)
  assert.ok(far.hovered && far.px === -9999 && far.py === -9999, 'Moving beyond 56px inside the track must clear the knob highlight')
  assert.notEqual(near.background, far.background, 'The visible knob gradient must respond to the pointer offsets')
  assert.equal(await track.getAttribute('aria-valuenow'), report.before.index)
  assert.equal(await page.evaluate(() => window.__effortSelections.length), report.before.events)
  checks.push('A trusted pointer lights the crystal knob rim at the measured offset and clears it beyond 56px without selecting an effort')
}

async function verifyCrystal(track) {
  const report = evidence.crystal = await track.evaluate(async control => {
    const primary = control.querySelector('canvas[data-orch-crystal-canvas]')
    const fallback = () => control.querySelector('canvas[data-orch-crystal-fallback]')
    const canvas = fallback() ?? primary
    const selection = () => ({ index: control.getAttribute('aria-valuenow'), events: window.__effortSelections.length })
    const before = selection()
    const gl = canvas.getContext('webgl2')
    const draw = gl?.drawArrays
    let frame
    // The installed WebGL2 context discards its buffer after compositing. Read it
    // synchronously after the real draw, only on this slider's context.
    if (gl) gl.drawArrays = function (...args) {
      const result = draw.apply(this, args)
      const width = this.drawingBufferWidth, height = this.drawingBufferHeight
      const pixels = new Uint8Array(width * height * 4)
      this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, pixels)
      frame = { width, height, pixels }
      return result
    }
    const sample = async surface => {
      // Allow layout and a real ResizeObserver delivery without a window resize.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const { width, height } = surface
      const webgl = gl && surface === canvas
      const pixels = webgl ? frame?.pixels : surface.getContext('2d').getImageData(0, 0, width, height).data
      if (webgl && (frame?.width !== width || frame.height !== height)) throw new Error('Missing crystal draw at the current size')
      frame = undefined
      const colors = new Set()
      let painted = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue
        painted++
        colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2])
      }
      return { renderer: webgl ? 'webgl2' : '2d', width, height, cssWidth: surface.clientWidth, cssHeight: surface.clientHeight,
        visible: control.contains(surface) && surface.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
        painted, colors: colors.size }
    }
    const initialWidth = canvas.clientWidth
    const width = canvas.style.width, priority = canvas.style.getPropertyPriority('width')
    const samples = {}
    try {
      try {
        canvas.style.setProperty('width', `${initialWidth - 40}px`, 'important')
        samples.narrow = await sample(canvas)
      } finally {
        canvas.style.setProperty('width', width, priority)
      }
      samples.originalSize = await sample(canvas)
      if (gl) {
        // Only the canvas shrinks in the narrow probe. The knob stays on the full track.
        samples.originalSize.split = window.__effortCrystalSplit(control, gl)
        try {
          primary.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
          const sibling = fallback()
          if (!sibling || primary.clientWidth) throw new Error('Crystal did not switch to the fallback canvas')
          samples.contextLost = await sample(sibling)
        } finally {
          primary.dispatchEvent(new Event('webglcontextrestored'))
        }
        samples.contextRestored = await sample(primary)
        samples.contextRestored.split = window.__effortCrystalSplit(control, gl)
        if (fallback()) throw new Error('Crystal fallback remained after restoration')
      }
    } finally {
      if (gl) delete gl.drawArrays
    }
    return { initialWidth, before, after: selection(), samples, contextEvents: gl ? 'controlled DOM loss and restore' : 'not sent (2D)' }
  })
  // The probe context uses Chromium's default device scale factor of 1.
  for (const [phase, frame] of Object.entries(report.samples)) {
    assert.ok(frame.visible && frame.cssHeight > 0, `${phase}: crystal surface must be visible`)
    assert.equal(frame.cssWidth, report.initialWidth - (phase === 'narrow' ? 40 : 0), `${phase}: unexpected layout width`)
    assert.ok(Math.abs(frame.width - frame.cssWidth) <= 1 && Math.abs(frame.height - frame.cssHeight) <= 1,
      `${phase}: crystal backing size must track its own CSS box`)
    assert.ok(frame.painted > frame.width * frame.height / 2 && frame.colors >= 8, `${phase}: blank or flat crystal pixels`)
  }
  assert.deepEqual(report.after, report.before, 'Crystal redraws must not submit or change a native effort')
  checks.push('The installed crystal paints varied pixels on the same canvas after a controlled CSS shrink and restoration without selecting an effort')
  if (report.samples.originalSize.renderer === 'webgl2') {
    assert.equal(report.samples.contextLost.renderer, '2d')
    assert.equal(report.samples.contextRestored.renderer, 'webgl2')
    for (const phase of ['originalSize', 'contextRestored']) assertCrystalSplit(phase, report.samples[phase].split)
    checks.push('The installed WebGL2 u_reduce split matches the knob center within 1 CSS pixel at normal size before and after context restoration')
    checks.push('Controlled WebGL context events switch the crystal to a painted 2D sibling and back to the original WebGL2 canvas')
  }
  await verifyKnobHighlight(track, report)
}

try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const dialog = await settings()
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()).settings
  await importSettings({ ...original, enabled: true, language: 'zh-CN', effortSliderModule: 'on',
    effortSliderMaterial: 'crystal', motionLevel: 'ultra', ambientIntensity: '100', strictInputFocus: 'off', autoUpdate: 'off' })
  await page.locator('[data-sidebar-new-session]').first().click()
  const track = await openSlider()
  await track.focus()
  await page.keyboard.press('Shift+F10')
  const popup = page.locator('[data-ces-settings]')
  await popup.waitFor({ state: 'visible' })
  assert.equal(await popup.getByText('动画效果', { exact: true }).count(), 1)
  const quick = popup.locator('[data-ces-setting="quick"]')
  assert.equal(await quick.getAttribute('title'), '无过渡 · 直接跳档')
  const startClick = performance.now()
  await quick.click()
  evidence.quickClickMs = Math.round(performance.now() - startClick)
  assert.equal(await quick.getAttribute('aria-pressed'), 'true')
  assert.equal(await quick.evaluate(button => document.activeElement === button), true)
  await popup.locator('[data-ces-setting="copy"]').click()
  await popup.getByText('已复制', { exact: true }).waitFor()
  evidence.clickTrace = await page.evaluate(() => window.__effortClick)
  const diagnostic = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
  assert.equal(diagnostic.settings.motion, 'quick')
  assert.equal(diagnostic.state.mountedPrism, true)
  evidence.beforeEscape = await page.evaluate(() => ({ popup: Boolean(document.querySelector('[data-ces-settings]')),
    menu: Boolean(document.querySelector('[data-model-selector-panel]')),
    focus: document.activeElement?.outerHTML.slice(0, 350) }))
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.ces-track').evaluate(track => document.activeElement === track), true)
  assert.equal(await page.locator('[data-model-selector-panel]').isVisible(), true)
  evidence.keyboard = { hint: '无过渡 · 直接跳档', focusedChoice: true, copiedMotion: diagnostic.settings.motion,
    escapeReturnsToSlider: true, modelMenuRetained: true }
  checks.push('trusted keyboard input opens the localized settings, preserves edited focus, copies actual diagnostics and closes back to the native model slider')

  await verifyCrystal(track)
  const startingIndex = Number(await track.getAttribute('aria-valuenow'))
  const highest = Number(await track.getAttribute('aria-valuemax'))
  assert.ok(highest > 0)
  const destination = startingIndex === highest ? 0 : highest
  // A second simultaneous native menu is not exposed by this host build.
  // Insert an earlier peer around the real menu's query/close and drag paths.
  evidence.owner = await track.evaluate(control => {
    const root = control.closest('[data-prism-native-model]')
    const peer = document.createElement('div')
    peer.setAttribute('data-model-selector-root', '')
    peer.setAttribute('data-prism-native-model', '')
    peer.setAttribute('data-probe-peer', '')
    peer.innerHTML = '<div data-model-selector-panel><div data-model-native-effort></div></div>'
    peer.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;pointer-events:none'
    document.body.prepend(peer)
    window.__peerEfforts = 0
    peer.addEventListener('dsh:prism:select-model', () => { window.__peerEfforts++ })
    let replies = 0
    root.addEventListener('dsh:prism:model-state', () => { replies++ }, { once: true })
    root.dispatchEvent(new CustomEvent('dsh:prism:query-model-state'))
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { owner: peer, open: false } }))
    return { controlledPeer: true, replies, sameTrack: root.querySelector('.ces-track') === control,
      retainedFocus: document.activeElement === control, peerUntouched: !peer.querySelector('[data-model-native-effort]').hidden }
  })
  assert.deepEqual(evidence.owner, { controlledPeer: true, replies: 1, sameTrack: true, retainedFocus: true, peerUntouched: true })
  const dragBounds = await track.boundingBox()
  const dragX = index => dragBounds.x + 14 + (dragBounds.width - 28) * index / highest
  await page.evaluate(() => { window.__effortSelections = [] })
  await page.mouse.move(dragX(startingIndex), dragBounds.y + dragBounds.height / 2)
  await page.mouse.down()
  const between = startingIndex + Math.sign(destination - startingIndex) * 0.27
  await page.mouse.move(dragX(between), dragBounds.y + dragBounds.height / 2)
  const preview = await track.evaluate(el => {
    const knob = el.querySelector('.ces-knob').getBoundingClientRect()
    return { center: knob.left + knob.width / 2, index: Number(el.getAttribute('aria-valuenow')) }
  })
  assert.ok(Math.abs(preview.center - dragX(between)) < 2, 'The knob must follow the pointer inside a detent')
  assert.equal(preview.index, startingIndex)
  assert.equal(await page.evaluate(() => window.__effortSelections.length), 0)
  evidence.withinDetent = { requested: dragX(between), observed: preview.center, index: preview.index }
  checks.push('The actual knob follows a fractional drag inside the starting detent without changing the selected effort')
  await page.mouse.move(dragX(destination), dragBounds.y + dragBounds.height / 2, { steps: 5 })
  if (evidence.crystal.samples.originalSize.renderer === 'webgl2') {
    // The starting detent can be the midpoint, where a missing knob inset is invisible.
    const split = evidence.crystal.dragEndpoint = await track.evaluate(async control => {
      const gl = control.querySelector('canvas[data-orch-crystal-canvas]').getContext('webgl2')
      const deadline = performance.now() + 1500
      let split
      do {
        await new Promise(requestAnimationFrame)
        split = window.__effortCrystalSplit(control, gl)
      } while (split.deltaPx > 1 && performance.now() < deadline)
      return split
    })
    assert.ok(Math.abs(split.knobX - dragX(destination)) < 2, 'The preview must reach the endpoint before release')
    assertCrystalSplit('dragEndpoint', split)
    checks.push('The real WebGL2 split follows the knob to a track endpoint during preview')
  }
  assert.equal(await page.evaluate(() => window.__effortSelections.length), 0, 'Dragging is preview only')
  await page.mouse.up()
  await page.waitForFunction(() => window.__effortSelections.length === 1)
  await page.waitForFunction(index => Number(document.querySelector('.ces-track')?.getAttribute('aria-valuenow')) === index, destination)
  const committed = await page.evaluate(() => window.__effortSelections.slice())
  evidence.owner.peerSubmissions = await page.evaluate(() => {
    document.querySelector('[data-probe-peer]').remove()
    return window.__peerEfforts
  })
  assert.equal(evidence.owner.peerSubmissions, 0)
  checks.push('a controlled earlier peer and its stale close leave the real native slider focused; the trusted release targets only the live menu')
  await page.mouse.move(dragX(destination), dragBounds.y + dragBounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(dragX(startingIndex), dragBounds.y + dragBounds.height / 2, { steps: 5 })
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  assert.equal(await page.evaluate(() => window.__effortSelections.length), 1, 'Controlled blur cancels rather than committing the preview')
  assert.equal(Number(await track.getAttribute('aria-valuenow')), destination)
  evidence.dragCommit = { startingIndex, destination, committed, previewSubmissions: 0, cancelledSubmissions: 0,
    blurSignal: 'controlled DOM event, not OS focus certification' }
  checks.push('trusted dragging previews without selecting, release commits once through the native model owner, and controlled blur cancels the next gesture')

  const currentTrack = page.locator('.ces-track')
  const box = await currentTrack.boundingBox()
  const index = Number(await currentTrack.getAttribute('aria-valuenow'))
  const max = Math.max(1, Number(await currentTrack.getAttribute('aria-valuemax')))
  await page.mouse.move(box.x + 14 + (box.width - 28) * index / max, box.y + box.height / 2)
  await page.mouse.down()
  try { await popup.waitFor({ state: 'visible' }) } finally { await page.mouse.up() }
  await popup.locator('[data-ces-setting="reset"]').click()
  assert.equal(await popup.locator('[data-ces-setting="fast"]').getAttribute('aria-pressed'), 'true')
  await popup.locator('[data-ces-setting="close"]').click()
  await page.keyboard.press('Escape')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.setViewportSize({ width: 390, height: 844 })
  const narrowTrack = await openSlider()
  await narrowTrack.click({ button: 'right' })
  await popup.waitFor({ state: 'visible' })
  const bounds = await popup.boundingBox()
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391)
  assert.equal(await popup.locator('[data-ces-setting="fast"]').getAttribute('aria-pressed'), 'true')
  await page.screenshot({ path: join(output, 'effort-settings-390.png') })
  evidence.longPress = { opened: true, resetSurvivesReload: true, narrowWidth: 390, bounds }
  checks.push('a stationary native pointer press opens settings; reset survives reload and all controls fit the 390px model menu')
  await popup.locator('[data-ces-setting="close"]').click()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await importSettings({ ...original, enabled: true, language: 'zh-CN', effortSliderModule: 'on',
    effortSliderMaterial: 'starfield', effortMemory: 'on', strictInputFocus: 'off', autoUpdate: 'off' })
  const slider = await openSlider()
  // Fast may settle inside a single 50ms frame under software rendering.
  // Use the real Full preference so the browser exposes intermediate states.
  await slider.click({ button: 'right' })
  const full = popup.locator('[data-ces-setting="full"]')
  await full.click()
  assert.equal(await full.getAttribute('aria-pressed'), 'true')
  await popup.locator('[data-ces-setting="close"]').click()
  const highestColor = Number(await slider.getAttribute('aria-valuemax'))
  const start = Number(await slider.getAttribute('aria-valuenow'))
  const colors = evidence.colors = []
  await page.evaluate(() => {
    const label = document.querySelector('.ces-ag-effort-value')
    const animate = label.animate
    window.__effortFeedback = []
    const track = document.querySelector('.ces-track')
    const frames = window.__effortFrames = []
    const sample = () => {
      const knob = track.querySelector('.ces-knob')
      const ticks = [...track.querySelectorAll('.ces-tick')]
      const left = node => parseFloat(getComputedStyle(node).left)
      const x = left(knob), start = left(ticks[1]), end = left(ticks.at(-1))
      const progress = (x - start) / (end - start)
      if (progress > .03 && progress < .97 && Math.abs(progress - .5) > .02) {
        const fill = track.querySelector('.ces-fill')
        frames.push({ progress, energy: Number(track.style.getPropertyValue('--ces-energy')),
          opacity: Number(getComputedStyle(fill, '::after').opacity), visible: getComputedStyle(fill).visibility === 'visible',
          stars: track.querySelectorAll('.ces-star:not([hidden])').length,
          lit: track.querySelectorAll('.ces-tick.is-on').length })
      }
    }
    window.__effortObserver = new MutationObserver(sample)
    window.__effortObserver.observe(track, { attributes: true, attributeFilter: ['style'] })
    window.__prismStarRates = []
    const changeRate = Animation.prototype.updatePlaybackRate
    Animation.prototype.updatePlaybackRate = function (rate) {
      const measured = this.animationName === 'ces-star-sweep' && this.effect.target.matches('.ces-star:first-child')
      const phase = measured ? this.effect.getComputedTiming().progress : null
      const result = changeRate.call(this, rate)
      if (measured && phase != null) window.__prismStarRates.push({ phase, next: this.effect.getComputedTiming().progress, rate })
      return result
    }
    label.animate = function (frames, options) {
      const animation = animate.call(this, frames, options)
      window.__effortFeedback.push({ duration: animation.effect.getTiming().duration, tier: this.closest('.ces-ag-effort-row').dataset.prismEffortColor })
      return animation
    }
  })
  for (const step of [...Array.from({ length: highestColor + 1 }, (_, i) => i), ...Array.from({ length: highestColor }, (_, i) => highestColor - i - 1), ...Array.from({ length: start }, (_, i) => i + 1)]) {
    const current = Number(await slider.getAttribute('aria-valuenow'))
    if (step !== current) {
      await slider.focus()
      await page.keyboard.press(step === 0 ? 'Home' : step === highestColor ? 'End' : step < current ? 'ArrowLeft' : 'ArrowRight')
    }
    await page.waitForFunction(index => {
      const row = document.querySelector('.ces-ag-effort-row')
      const control = row?.querySelector('.ces-track')
      const text = control?.getAttribute('aria-valuetext')
      return control?.getAttribute('aria-valuenow') === String(index) && control?.getAttribute('aria-disabled') !== 'true'
        && document.querySelector('.prism-model-effort')?.textContent === text
        && document.querySelector('[data-slot="conversation.input.model"] [data-prism-effort-tier]')?.textContent === text
    }, step, { polling: 75 })
    const read = () => page.evaluate(() => {
      const row = document.querySelector('.ces-ag-effort-row')
      const caption = document.querySelector('[data-slot="conversation.input.model"] [data-prism-effort-tier]')
      const option = document.querySelector('.prism-model-effort')
      const value = row.querySelector('.ces-ag-effort-value'), fill = row.querySelector('.ces-fill')
      const color = el => el && getComputedStyle(el).color
      return { tier: row.dataset.prismEffortColor, label: value.textContent, ink: color(value), caption: caption?.textContent,
        captionColor: color(caption), optionColor: color(option), optionLabel: option?.textContent,
        fill: fill && getComputedStyle(fill).backgroundImage, border: getComputedStyle(row.closest('.ces-ag-section')).borderColor }
    })
    // Measurement of peak and settled flight periods needs the physical detent,
    // while keyboard text and the native selection may have already changed.
    await page.waitForFunction(index => {
      const track = document.querySelector('.ces-track')
      const knob = track.querySelector('.ces-knob')
      const tick = track.querySelectorAll('.ces-tick')[index]
      return knob && tick && getComputedStyle(knob).left === getComputedStyle(tick).left
        && track.querySelectorAll('.ces-tick.is-on').length === index + 1
    }, step, { polling: 'raf', timeout: 5000 })
    const state = await read()
    colors.push(state)
    if (['high', 'max'].includes(state.tier)) {
      const stars = await slider.evaluate(async track => {
        const flights = [...track.querySelectorAll('.ces-star:not([hidden])')].map(el => el.getAnimations()[0])
        await Promise.all(flights.map(animation => animation.ready))
        const periods = flights.map(a => a.effect.getTiming().duration / a.playbackRate)
        const current = flights[0]
        if (!window.__prismStar) window.__prismStar = current
        return { count: periods.length, distinct: new Set(periods).size, firstMs: periods[0], same: current === window.__prismStar }
      })
      ;(evidence.starTiming ??= []).push({ tier: state.tier, ...stars })
    }
    if (step === highestColor && !evidence.coverage) {
      coveredRatio = .79
      const star = await slider.locator('.ces-star:not([hidden])').first().elementHandle()
      const frame = () => star.evaluate(el => ({ time: el.getAnimations()[0]?.currentTime, state: getComputedStyle(el).animationPlayState, connected: el.isConnected }))
      const oldBlur = await page.evaluate(() => {
        const old = document.documentElement.getAttribute('data-ag-cs-win-blur')
        document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
        window.dispatchEvent(new Event('blur'))
        return old
      })
      try {
        const before = await frame()
        await page.waitForTimeout(1250)
        const at79 = await frame()
        assert.ok(at79.connected && at79.state === 'running' && at79.time > before.time)
        coveredRatio = .8
        await page.waitForFunction(() => document.querySelector('.ces-ag-section')?.dataset.effortSuspended === 'true')
        await page.waitForTimeout(100)
        const at80 = await frame()
        await page.waitForTimeout(250)
        assert.equal(at80.state, 'paused')
        assert.deepEqual(await frame(), at80)
        coveredRatio = .2
        await page.waitForFunction(star => star.getAnimations()[0]?.playState === 'running', star)
        await page.waitForTimeout(130)
        const at20 = await frame()
        assert.ok(at20.connected && at20.time > at80.time)
        evidence.coverage = { source: 'controlled visibility RPC and DOM blur', before, at79, at80, at20 }
        checks.push('The same installed star advances after blur at 79% coverage, freezes at 80% and resumes at 20% without a focus event')
      } finally {
        coveredRatio = 0
        await page.evaluate(old => {
          if (old === null) document.documentElement.removeAttribute('data-ag-cs-win-blur')
          else document.documentElement.setAttribute('data-ag-cs-win-blur', old)
        }, oldBlur)
      }
    }
    if (state.tier !== 'auto') {
      assert.equal(state.captionColor, state.ink)
      assert.equal(state.optionColor, state.ink)
      if (!colors.slice(0, -1).some(row => row.tier === state.tier)) {
        await page.locator('.ces-ag-section').screenshot({ path: join(output, `effort-${state.tier}.png`) })
      }
    }
  }
  assert.ok(new Set(colors.map(x => x.ink)).size >= 2)
  const flight = await page.evaluate(() => {
    window.__effortObserver.disconnect()
    return window.__effortFrames
  })
  evidence.flight = flight
  assert.ok(flight.some(frame => frame.progress < .48) && flight.some(frame => frame.progress > .52))
  assert.ok(flight.every(frame => Math.abs(frame.progress - frame.energy) < .002
    && frame.visible && Math.abs(frame.progress - frame.opacity) < .002
    && Math.abs(frame.progress * 22 - frame.stars) < .55 && frame.lit === (frame.progress < .5 ? 2 : 3)))
  checks.push('Rendered knob positions, fill opacity, stars and lit ticks agree during travel on both sides of High')
  const high = evidence.starTiming.find(x => x.tier === 'high')
  const peakTiming = evidence.starTiming.find(x => x.tier === 'max')
  const rates = await page.evaluate(() => window.__prismStarRates)
  assert.ok(high.count === 11 && peakTiming.count === 22 && peakTiming.distinct > 15)
  assert.ok(Math.abs(high.firstMs / peakTiming.firstMs - 2) < 0.01)
  assert.ok(evidence.starTiming.slice(0, 3).every(sample => sample.same))
  assert.ok(rates.length > 0 && rates.every(row => Math.abs(row.phase - row.next) < .001))
  evidence.phaseSamples = rates.length
  checks.push('The first High–Max–High flight keeps its CSS animation and phase through speed changes; the 22 peak stars have distinct sweep periods')
  evidence.feedback = await page.evaluate(() => window.__effortFeedback)
  assert.ok(evidence.feedback.some(f => f.duration === 240))
  const glows = evidence.feedback.filter(f => f.duration === 400)
  assert.ok(glows.length && glows.every(f => f.tier === 'max'), 'Every peak animation must start after the Max color is applied')
  checks.push('The installed effort label starts a real rise on tier change and a brief glow on confirmed maximum')
  assert.ok(new Set(colors.map(x => x.fill)).size >= 2)
  assert.ok(new Set(colors.map(x => x.border)).size >= 2)
  checks.push('native effort steps and reversal keep the selected option, composer caption, track and slider ink in sync')
  // A synthetic seat checks localized display aliases without editing the native model or its caption.
  evidence.localizedCaptions = await page.evaluate(async () => {
    const seat = document.createElement('div')
    seat.setAttribute('data-slot', 'conversation.input.model')
    seat.hidden = true
    const button = document.createElement('button')
    const label = document.createElement('span')
    label.setAttribute('data-model-effort', '')
    button.append(label)
    seat.append(button)
    document.body.append(seat)
    const colors = []
    try {
      for (const text of ['不推理', '（低推理）', '中等思考', '高強度', '超高思考', '極限', '(Low Thinking)']) {
        label.textContent = text
        const start = performance.now()
        while (!label.dataset.prismEffortColor && performance.now() - start < 1200) await new Promise(requestAnimationFrame)
        colors.push(label.dataset.prismEffortColor)
        delete label.dataset.prismEffortColor
      }
    } finally { seat.remove() }
    return colors
  })
  assert.deepEqual(evidence.localizedCaptions, ['off', 'low', 'medium', 'high', 'xhigh', 'max', 'low'])
  checks.push('The installed caption observer recognizes seven controlled localized labels without changing a native selection')
  const darkColors = await page.evaluate(() => {
    const root = document.documentElement, previous = root.getAttribute('data-ag-cs-theme')
    const sample = document.createElement('div')
    document.body.append(sample)
    try {
      root.setAttribute('data-ag-cs-theme', 'dark')
      return ['off', 'low', 'medium', 'high', 'xhigh', 'max'].map(tier => {
        sample.dataset.prismEffortTier = tier
        sample.dataset.prismEffortColor = tier
        return getComputedStyle(sample).color
      })
    } finally {
      sample.remove()
      if (previous === null) root.removeAttribute('data-ag-cs-theme')
      else root.setAttribute('data-ag-cs-theme', previous)
    }
  })
  assert.equal(new Set(darkColors).size, 6)
  evidence.darkCssSamples = darkColors
  checks.push('the installed dark stylesheet distinguishes six controlled effort labels')
  const sourceRow = page.locator('[data-model-option][data-selected="true"]')
  const originalId = await sourceRow.getAttribute('data-model-id')
  const secondRow = page.locator('[data-model-option][data-selected="false"]').filter({ hasText: /DeepSeek/i }).first()
  const secondId = await secondRow.getAttribute('data-model-id')
  assert.ok(originalId && secondId && secondId !== originalId)
  const waitForCaption = async (id, label) => {
    await page.waitForFunction(({ id, label }) => {
      const seat = document.querySelector('[data-slot="conversation.input.model"]')
      return seat?.querySelector('[data-model-id]')?.getAttribute('data-model-id') === id
        && (!label || seat.querySelector('[data-prism-effort-tier]')?.textContent === label)
    }, { id, label })
  }
  await slider.focus()
  await page.keyboard.press('Home')
  await page.waitForFunction(() => document.querySelector('.ces-track[aria-valuenow="0"][aria-disabled="false"]'))
  await page.keyboard.press('ArrowRight')
  await waitForCaption(originalId, 'Low')
  await page.waitForFunction(() => document.querySelector('.ces-track[aria-valuenow="1"][aria-disabled="false"]'))
  const switches = []
  const record = request => {
    if (new URL(request.url()).pathname === '/api/session/selectModel') switches.push(request.postDataJSON().payload.args.request)
  }
  page.on('request', record)
  await secondRow.click()
  await waitForCaption(secondId)
  await openSlider()
  const back = page.locator('[data-model-option][data-selected="false"]').filter({ has: page.locator('.prism-model-remembered-effort[data-prism-effort-color="low"]') })
  const target = back.filter({ hasText: /DeepSeek/i }).first()
  assert.equal(await target.getAttribute('data-model-id'), originalId)
  assert.equal(await target.locator('.prism-model-remembered-effort').textContent(), 'Low')
  await target.click()
  await waitForCaption(originalId, 'Low')
  const restored = await openSlider()
  assert.equal(await restored.getAttribute('aria-valuetext'), 'Low')
  assert.equal(await sourceRow.locator('.prism-model-effort').getAttribute('data-prism-effort-color'), 'low')
  page.off('request', record)
  assert.equal(switches.length, 2)
  assert.equal(switches[1].model, originalId)
  assert.equal(switches[1].reasoningEffort, 'low')
  evidence.memory = { nativeSwitches: switches.length, restored: 'Low', rememberedCaption: true, reopened: true }
  checks.push('Two native model switches close and reopen the menu; the original model shows Low in its inactive row and restores Low in one native request')
  await restored.focus()
  if (start !== 1) {
    await page.keyboard.press(start === 0 ? 'Home' : start === highestColor ? 'End' : 'ArrowRight')
    await page.waitForFunction(index => document.querySelector('.ces-track[aria-disabled="false"]')?.getAttribute('aria-valuenow') === String(index), start)
  }
  await page.keyboard.press('Escape')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  evidence.failureClickTrace = await page.evaluate(() => window.__effortClick).catch(() => null)
  evidence.failureKeyTrace = await page.evaluate(() => window.__effortKeyTrace).catch(() => [])
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.keyboard.press('Escape').catch(() => {})
    await importSettings(original).catch(error => errors.push(`Restore failed: ${error.message}`))
  }
  await browser.close()
  await writeFile(join(output, 'effort-settings.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
}
assert.deepEqual(errors, [])
console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
