// SPDX-License-Identifier: GPL-3.0-only
// Run with native-browser-isolated.mjs --horizon. Check the compositor output,
// not a potentially empty OffscreenCanvas snapshot or the DOM size alone.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const browser = await chromium.launch({ headless: true })
const contextOptions = { viewport: { width: 2048, height: 1114 }, reducedMotion: 'no-preference', serviceWorkers: 'block' }
const errors = [], checks = [], evidence = { pixels: {}, blockedPrompts: 0, settingsRestored: false }
let coveredRatio = 0.79
async function horizonPage(context) {
  await context.route(target => /\/api\/session\/prompt(?:\/|$)/.test(target.pathname), route => {
    evidence.blockedPrompts++
    errors.push('Blocked unexpected session prompt')
    return route.abort()
  })
  await context.addInitScript(() => { window.dshDesktop = { protocolVersion: 1 } })
  await context.route('**/prism-api/window-visibility', route => route.fulfill({
    json: { available: true, coveredRatio, minimized: false },
  }))
  const page = await context.newPage()
  page.setDefaultTimeout(18000)
  page.on('pageerror', error => errors.push(error.message))
  const seat = page.locator('[data-composer-seat]:visible').first()
  const input = seat.locator('[data-composer-input][contenteditable=true]').first()
  const glow = page.locator('.ag-cs-conv-aura-host')
  const chats = page.locator('[data-sidebar-root] [data-row-key^="session:"]').filter({ hasText: /RC8/ })
  return { page, seat, input, glow, chats }
}
const main = await horizonPage(await browser.newContext(contextOptions))
const { page, seat, input, glow, chats } = main
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function config() {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="config"]').click()
}
async function read() {
  await config()
  await dialog.locator('[data-prism-export]').click()
  return JSON.parse(await dialog.locator('textarea').inputValue()).settings
}
async function apply(settings) {
  await config()
  await dialog.locator('textarea').fill(JSON.stringify({ settings }))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
async function pixels(label, { page, seat, input, glow } = main, hide = '.ag-cs-conv-aura-host') {
  await input.waitFor({ state: 'visible' })
  await glow.waitFor({ state: 'visible' })
  const { width, height } = page.viewportSize()
  const box = await glow.boundingBox()
  const clip = { x: Math.ceil(box.x), y: height - 300, width: Math.floor(box.width) - 1, height: 300 }
  assert.ok(Math.abs(box.y + box.height - height) < 2 && box.width > width / 2)
  const card = await seat.locator('[data-composer-card]:visible').first().boundingBox()
  const left = card.x - clip.x, right = left + card.width
  assert.ok(left > 64 && clip.width - right > 64 && height - card.y - card.height > 12)
  // The native card can be asymmetric after a resize. Stay outside its shadow.
  const samples = [[left / 2, 48], [(right + clip.width) / 2, 48], [(left + right) / 2, 8]]
  const on = await page.screenshot({ clip, path: join(output, label + '.png') })
  // This temporary style is confined to the negative control screenshot.
  const control = await page.addStyleTag({ content: `${hide} { visibility:hidden !important; }` })
  let off
  try { off = await page.screenshot({ clip }) } finally { await control.evaluate(el => el.remove()) }
  const delta = await page.evaluate(async ({ shots, samples }) => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const avg = []
    for (const source of shots) {
      const img = new Image()
      img.src = 'data:image/png;base64,' + source
      await img.decode()
      canvas.width = img.width; canvas.height = img.height
      ctx.drawImage(img, 0, 0)
      avg.push(samples.map(([x, bottom]) => {
        const bytes = ctx.getImageData(Math.round(x) - 16, img.height - bottom - 3, 32, 6).data
        return [0, 1, 2].map(c => {
          let n = 0
          for (let i = c; i < bytes.length; i += 4) n += bytes[i]
          return Math.round(n * 4 / bytes.length)
        })
      }))
    }
    return avg[0].map((rgb, i) => Math.max(...rgb.map((v, c) => Math.abs(v - avg[1][i][c]))))
  }, { shots: [on, off].map(bytes => bytes.toString('base64')), samples })
  evidence.pixels[label] = delta
  assert.ok(delta.every(d => d >= 5), `${label} must visibly change left, right and bottom pixels: ${delta}`)
}
async function checkRim() {
  const card = seat.locator('[data-composer-card]:visible').first()
  await input.waitFor({ state: 'visible' })
  evidence.rim = {}
  for (const [side, fraction] of [['left', 0.2], ['right', 0.8]]) {
    const box = await card.boundingBox()
    assert.ok(box && box.width > 0 && box.height > 0, 'Missing native composer card')
    const pointer = { x: box.x + box.width * fraction, y: box.y + Math.min(12, box.height / 2) }
    await page.mouse.move(pointer.x, pointer.y)

    // The rim is a local 2D stroke. Wait for this pointer's frame, excluding
    // nearby reflections, the CSS fallback and any stale opposite-side stroke.
    const opposite = side === 'left' ? 'right' : 'left'
    const followsPointer = ({ colored }) => colored[side] >= 16 && colored[side] >= 2 * colored[opposite]
    const deadline = Date.now() + 5000
    let sample
    do {
      sample = await card.evaluate(async card => {
        await new Promise(resolve => requestAnimationFrame(resolve))
        const canvas = card.querySelector(':scope > canvas.ag-cs-prism-rim-cv')
        if (!canvas?.width || !canvas.height || card.hasAttribute('data-ag-cs-prism-fallback') ||
          !canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Native prism rim has no readable 2D backing')
        const { width, height } = canvas
        const rect = canvas.getBoundingClientRect(), host = card.getBoundingClientRect()
        const pixels = ctx.getImageData(0, 0, width, Math.min(height, 6)).data
        const colored = { left: 0, right: 0 }
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
          if (pixels[i + 3] < 32 || Math.max(r, g, b) - Math.min(r, g, b) <= 8) continue
          colored[(i / 4) % width < width / 2 ? 'left' : 'right']++
        }
        return { colored, width, height, cssWidth: rect.width, cssHeight: rect.height, dx: rect.x - host.x, dy: rect.y - host.y,
          cardWidth: host.width, cardHeight: host.height, dpr: devicePixelRatio }
      })
    } while ((!sample || !followsPointer(sample)) && Date.now() < deadline)
    evidence.rim[side] = { pointer, ...sample }
    assert.ok(sample, `Missing visible native prism rim at ${side}`)
    assert.ok(followsPointer(sample), `Rim must follow the ${side} pointer: ${JSON.stringify(sample.colored)}`)
    // Allow the card border, stroke padding, rounding and adaptive DPR cap.
    const { width, height, cssWidth, cssHeight, dx, dy, cardWidth, cardHeight, dpr } = sample
    const fits = (size, css, offset, backing) => Math.abs(offset) <= 3 && Math.abs(css - size) <= 4 &&
      backing >= size * Math.min(dpr, 1) - 4 && backing <= size * Math.min(dpr, 1.5) + 4
    assert.ok(fits(cardWidth, cssWidth, dx, width) && fits(cardHeight, cssHeight, dy, height), `Rim must fit the composer: ${JSON.stringify(sample)}`)
  }
  checks.push('Visible composer rim fits the native card and painted top-edge pixels follow the mouse from left to right')
}

function observeDirectGlow() {
  // Disable the ripple Worker probe and transfer only in the recovery context.
  // Unrelated Host workers can still run.
  delete window.OffscreenCanvas
  delete HTMLCanvasElement.prototype.transferControlToOffscreen
  const proto = window.WebGL2RenderingContext?.prototype
  if (!proto) return
  // Calling getContext on a blank replacement could create a context ourselves.
  // Track only contexts used by the installed glow renderer for real draws.
  const frames = new WeakMap(), draw = proto.drawArrays
  let serial = 0
  proto.drawArrays = function (...args) {
    const result = draw.apply(this, args)
    const canvas = this.canvas
    if (canvas.matches?.('canvas.ag-cs-conv-glow') && !this.isContextLost()) {
      if (!frames.has(canvas)) frames.set(canvas, { id: ++serial, gl: this, host: canvas.parentElement, draws: 0 })
      frames.get(canvas).draws++
    }
    return result
  }
  window.__horizonFrame = () => {
    const nodes = document.querySelectorAll('canvas.ag-cs-conv-glow')
    if (nodes.length !== 1 || document.documentElement.dataset.agCsPerfMode !== 'performance') return null
    const canvas = nodes[0], frame = frames.get(canvas)
    if (!frame || frame.host !== canvas.parentElement || !frame.host?.matches('.ag-cs-conv-aura-host') ||
      !frame.gl.drawingBufferWidth || !frame.gl.drawingBufferHeight || frame.gl.isContextLost() ||
      !canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null
    return frame
  }
}

async function checkDirectLoss() {
  const context = await browser.newContext(contextOptions)
  const recovery = evidence.webglRecovery = { losses: [] }
  let probe
  try {
    await context.addInitScript(observeDirectGlow)
    probe = await horizonPage(context)
    const { page, chats } = probe
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-sidebar-root]').waitFor()
    await page.locator('html[data-ag-cs-perf-mode="performance"]').waitFor({ state: 'attached' })
    recovery.environment = await page.evaluate(() => ({
      mode: document.documentElement.dataset.agCsPerfMode,
      transfer: typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function',
      offscreen: typeof window.OffscreenCanvas === 'function',
      webgl2: typeof window.WebGL2RenderingContext === 'function',
    }))
    assert.deepEqual(recovery.environment, { mode: 'performance', transfer: false, offscreen: false, webgl2: true })
    await page.locator('[data-sidebar-new-session]').first().click()
    await page.locator('[data-phase="hero"]').waitFor({ state: 'visible' })
    await revealDemonstrationChats(page)
    await chats.first().click()

    async function paintedFrame(label, previous = null) {
      const frame = await page.waitForFunction(old => {
        const next = window.__horizonFrame()
        if (!next || next.host.dataset.auraSleep !== '1') return false
        if (old && (old.gl.canvas.isConnected || next.host !== old.host || next.gl === old.gl || next.id <= old.id)) return false
        return next
      }, previous)
      // Hide only the canvas so a background on the retained host cannot pass.
      await pixels(label, probe, '.ag-cs-conv-aura-host > canvas.ag-cs-conv-glow')
      assert.ok(await frame.evaluate(f => f === window.__horizonFrame()), `${label} changed while sampling pixels`)
      return frame
    }

    let current = await paintedFrame('webgl-baseline')
    for (const round of [1, 2]) {
      const label = `webgl-recovered-${round}`
      const loss = { round, label }
      recovery.losses.push(loss)
      loss.before = await current.evaluate(frame => {
        if (window.__horizonFrame() !== frame) throw new Error('Glow changed before forced context loss')
        const { gl, id, draws } = frame
        const extension = gl.getExtension('WEBGL_lose_context')
        const before = { id, draws, lossSupported: Boolean(extension), width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }
        if (!extension) return before
        gl.canvas.addEventListener('webglcontextlost', event => {
          frame.loss = { trusted: event.isTrusted, lost: gl.isContextLost() }
        }, { once: true })
        extension.loseContext()
        return before
      })
      assert.ok(loss.before.lossSupported, `Direct glow ${round} requires WEBGL_lose_context`)
      await page.waitForFunction(frame => !!frame.loss, current)
      loss.event = await current.evaluate(frame => frame.loss)
      assert.deepEqual(loss.event, { trusted: true, lost: true })
      const next = await paintedFrame(label, current)
      loss.after = await next.evaluate(({ id, draws, gl }) => ({ id, draws, width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }))
      await current.dispose()
      current = next
      checks.push(`Performance WebGL2 loss ${round} replaces the lost canvas and repaints both margins and the bottom edge`)
    }
    await current.dispose()
  } catch (error) {
    await probe?.page.screenshot({ path: join(output, 'webgl-failure.png'), timeout: 3000 }).catch(() => {})
    throw error
  } finally {
    await context.close()
  }
}

let original
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  evidence.harness = await page.evaluate(() => window.__DSH_BOOT__?.release?.version)
  original = await read()
  assert.ok(original)
  const options = { enabled: true, convRipple: 'off', ambientIntensity: '100', performanceMode: 'quality', batterySaver: 'off', mascot: 'quad-minis' }
  await apply({ ...options, motionLevel: 'standard' })
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.locator('[data-phase="hero"]').waitFor({ state: 'visible' })
  await revealDemonstrationChats(page, 2)
  await chats.first().click()
  await glow.locator('canvas').first().waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.querySelectorAll('[data-mascot-stage] [data-mascot-id]').length === 4)
  await page.waitForTimeout(1500)
  await pixels('default')
  checks.push('Home to chat at 2048×1114: both sides of the composer and the bottom edge show the horizon with glyphs off')

  // Simulate a host reconciliation removing just the live canvas. Rely on
  // the installed observer for recovery; don't cause navigation or resize.
  const detached = await glow.evaluateHandle(host => {
    const canvas = [...host.querySelectorAll('.ag-cs-conv-glow')].find(node => getComputedStyle(node).opacity !== '0')
    const parent = host.parentElement
    canvas.remove()
    return { canvas, host, parent }
  })
  try {
    await page.waitForFunction(({ canvas, host, parent }) => canvas.isConnected && canvas.parentElement === host &&
      host.parentElement === parent && host.querySelectorAll('.ag-cs-conv-glow').length === 1, detached)
    await pixels('reattached')
    checks.push('Controlled removal of the live canvas recovers the same painted node without navigation or resize')
  } finally { await detached.dispose() }

  const before = await seat.boundingBox()
  assert.equal((await input.innerText()).trim(), '')
  await input.click()
  await page.keyboard.insertText('A\nB\nC\nD\nE\nF')
  await page.waitForFunction(h => document.querySelector('[data-composer-seat]').offsetHeight > h + 40, before.height)
  const after = await seat.boundingBox()
  evidence.seatHeights = [before.height, after.height]
  await pixels('multiline')
  checks.push('Native multiline input grows by over 40px without a flat strip')
  // Only the additional height is synthetic. Keep native layout, scroll owner,
  // composer and pets; observe the shipped CSS timeline in the real session.
  const view = page.locator('[data-conversation-scroll] > [data-slot="conversation.session"] > div:has(> [data-slot="conversation.view"])').first()
  const prior = await view.evaluate(el => { const v = el.style.minHeight; el.style.minHeight = '3500px'; return v })
  try {
    evidence.scroll = []
    for (const progress of [0, 0.5, 1]) {
      const sample = await view.evaluate(async (el, progress) => {
        const s = el.closest('[data-conversation-scroll]')
        const max = s.scrollHeight - s.clientHeight
        s.scrollTop = max * progress
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))
        const style = getComputedStyle(el)
        const anim = el.getAnimations().find(a => a.animationName === 'prism-transcript-viewport')
        return { top: s.scrollTop, max, mask: style.maskPosition, progress: anim?.effect.getComputedTiming().progress,
          visible: style.maskImage !== 'none' && getComputedStyle(s.querySelector('[data-composer-seat]')).maskImage === 'none' }
      }, progress)
      evidence.scroll.push(sample)
      assert.ok(sample.max > 1000 && sample.visible && Math.abs(sample.progress - progress) < 0.01, JSON.stringify(sample))
      assert.ok(await input.isVisible() && await page.locator('[data-mascot-stage] canvas').first().isVisible())
      await pixels(`scroll-${progress * 100}`)
    }
    assert.equal(new Set(evidence.scroll.map(v => v.mask)).size, 3)
    checks.push('Native scroll timeline follows controlled long content at top, middle and end; pets and input stay outside the mask')
    checks.push('Left, right and bottom horizon patches visibly differ from a hidden-aura control at all three scroll positions')
  } finally {
    await view.evaluate((el, prev) => { el.style.minHeight = prev }, prior)
    await input.click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
    await page.waitForFunction(() => !document.querySelector('[data-composer-input]')?.innerText.trim())
  }
  const old = await page.evaluateHandle(() => ({ view: document.querySelector('[data-conversation-content][data-content-phase=active]'),
    glow: document.querySelector('.ag-cs-conv-glow') }))
  coveredRatio = 0.8
  await page.waitForFunction(() => document.documentElement.getAttribute('data-prism-motion-occluded') === '1')
  await chats.nth(1).click()
  await page.waitForFunction(old => {
    const current = document.querySelector('[data-conversation-content][data-content-phase=active]')
    return current && current !== old.view && old.glow.isConnected
  }, old)
  await page.setViewportSize({ width: 1680, height: 970 })
  await page.waitForTimeout(300)
  coveredRatio = 0.2
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-motion-occluded'))
  await page.waitForTimeout(850)
  assert.ok(await page.evaluate(old => old.glow === document.querySelector('.ag-cs-conv-glow'), old))
  await old.dispose()
  await pixels('resumed')
  checks.push('Controlled 79→80→20% coverage across chat navigation and resize retains the same canvas and recovers painted bottom pixels')
  await apply({ ...options, motionLevel: 'subtle' })
  await page.waitForTimeout(900)
  await pixels('subtle')
  checks.push('Subtle motion retains a visibly painted static horizon at 1680×970')
  await page.setViewportSize({ width: 2560, height: 1392 })
  await page.waitForTimeout(850)
  await pixels('wide')
  checks.push('A held frame after resize to 2560×1392 still reaches both margins and the bottom edge')

  // Subtle motion intentionally disables pointer rims. Keep the horizon probes independent.
  await apply({ ...options, motionLevel: 'standard', composerRestyle: true, accentTone: 'follow' })
  await page.locator('html[data-ag-cs-motion="standard"]').waitFor({ state: 'attached' })
  await checkRim()

  // Keep a single writer for the shared Host settings, including restoration.
  await apply({ ...options, motionLevel: 'standard', performanceMode: 'performance' })
  await checkDirectLoss()
} catch (error) {
  errors.push(String(error.message).slice(0, 500))
  await page.screenshot({ path: join(output, 'failure.png'), timeout: 3000 }).catch(() => {})
  throw error
} finally {
  try {
    if (original) {
      await apply(original)
      assert.deepEqual(await read(), original)
      evidence.settingsRestored = true
    }
  } catch (error) { errors.push('restore: ' + error.message) }
  await writeFile(join(output, 'horizon.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close()
}
assert.deepEqual(errors, [])
