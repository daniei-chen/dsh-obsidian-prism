/** Installed Bond/Codex/winter acceptance. Owns only the isolated native Host on 5195. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import bondCore from '../src/theme/client/runtime/upstream-mascot-bond-core.cjs'
import { clickNativePrismSettings } from './fixtures/native-settings-click.mjs'

const boundary = await realpath(resolve('.artifacts'))
function confined(value) {
  const target = resolve(value), suffix = relative(boundary, target)
  assert.ok(suffix && !isAbsolute(suffix) && !suffix.startsWith('..'), 'Use a stopped synthetic profile/output under .artifacts')
  return target
}
assert.ok(process.env.PRISM_MASCOT_TEST_HOME, 'Set an isolated synthetic home; never use the daily application')
const home = await realpath(confined(process.env.PRISM_MASCOT_TEST_HOME)); confined(home)
const output = confined(process.env.PRISM_MASCOT_OUTPUT ?? '.artifacts/native-mascot')
await mkdir(output, { recursive: true })
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const builtFiles = (await readdir('lib')).filter(file => file.endsWith('.js')).sort()
const fixturePatch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providers = [...fixturePatch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)]
assert.ok(providers.length && providers.every(([, url]) => new URL(url).origin === 'http://127.0.0.1:5192'))
for (const file of builtFiles) {
  const actual = await readFile(join(installed, 'lib', file))
  assert.ok(actual.equals(await readFile(join('lib', file))), 'Install current build: ' + file)
}
const checks = [], errors = [], stageChunkRequests = [], codexChunkRequests = [], evidence = { installedFiles: builtFiles.length }
const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
const bondKey = 'ag-prism:mascot-bond-v1'
let host, browser, page, dialog, original, originalBond, timer, logs = ''
let coveredRatio = 0.79
const coverageSamples = []

async function startHost() {
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return await new Promise((resolveHost, reject) => {
    let boot = ''
    timer = setTimeout(() => reject(new Error('Native mascot Host startup timed out')), 30_000)
    const receive = chunk => {
      logs += chunk.toString(); boot += chunk.toString()
      const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (match) { clearTimeout(timer); resolveHost(match[0]) }
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Native mascot Host exited before ready (${code})`)))
  })
}

async function settings(tab = 'workspace') {
  dialog ??= page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: '账号菜单', exact: true })
    if (!await account.isVisible()) {
      await page.locator('[data-sidebar-opener]').click()
      await account.waitFor({ state: 'visible', timeout: 10_000 })
    }
    await account.click()
    const settingsItem = page.getByRole('menuitem', { name: '设置', exact: true })
    await settingsItem.waitFor({ state: 'visible', timeout: 10_000 })
    await settingsItem.click()
  }
  const section = dialog.locator('[data-prism-settings-section]')
  if (!await section.isVisible()) await clickNativePrismSettings(page, dialog)
  await section.waitFor({ state: 'visible' })
  const tabButton = section.locator('[data-prism-tab="' + tab + '"]')
  if (await tabButton.getAttribute('aria-selected') !== 'true') await tabButton.press('Enter')
  return dialog
}
async function saved(operate) {
  const [receipt] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate', { timeout: 30_000 }),
    operate(),
  ])
  assert.equal(receipt.status(), 200)
}
async function close() {
  if (await dialog.isVisible()) {
    try {
      await dialog.getByRole('button', { name: '关闭', exact: true }).first().click({ timeout: 5_000 })
    } catch (error) {
      // Native rc.3 can replace the settings sheet while its Home Studio
      // sibling mounts. Escape is the stable owner path once the old button
      // has detached; only rethrow when the settings sheet really remains.
      if (await dialog.isVisible()) await page.keyboard.press('Escape')
      if (await dialog.isVisible()) throw error
    }
  }
  const homeClose = page.locator('[data-prism-home-close]')
  await page.waitForTimeout(120)
  if (await homeClose.isVisible()) await homeClose.click({ timeout: 5_000 })
}
async function exportSettings() {
  await settings('config')
  await dialog.locator('[data-prism-export]').waitFor({ state: 'visible' })
  await dialog.locator('[data-prism-export]').press('Enter')
  const value = JSON.parse(await dialog.locator('textarea').inputValue())
  delete value.thought
  return value
}
async function importSettings(value) {
  await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(value))
  await saved(() => dialog.locator('[data-prism-import]').press('Enter'))
  const statusHandle = await page.waitForFunction(() => {
    const value = document.querySelector('[data-prism-config-status]')?.textContent?.trim()
    return value || false
  })
  const status = await statusHandle.jsonValue()
  assert.match(status, /配置已安全校验并导入|safely validated and imported/i, `Configuration import reported: ${status}`)
}
async function openStage() {
  await settings('workspace')
  await dialog.locator('[data-prism-mascot-stage-open]').click()
  await dialog.locator('[data-ag-mascot-stage-view]').waitFor({ state: 'visible' })
  await dialog.locator('[data-ag-stage-codex-load]').scrollIntoViewIfNeeded()
}
async function redPixels() {
  return await page.locator('[data-mascot-stage] [data-mascot-id="clawd"] canvas').evaluate(canvas => {
    const context = canvas.getContext('2d'), data = context.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let index = 0; index < data.length; index += 4) if (data[index] === 255 && data[index + 1] === 59 && data[index + 2] === 79 && data[index + 3]) count++
    return count
  })
}

try {
  const url = await startHost()
  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.route('**/api/session/prompt', route => route.abort())
  await context.route('**/prism-api/window-visibility', route => {
    const sample = { available: true, coveredRatio, minimized: false }
    coverageSamples.push(sample)
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(sample) })
  })
  await context.addInitScript(() => {
    // Enables only the installed Desktop visibility poller. Coverage itself is
    // a controlled endpoint fixture, not a physical OS overlap measurement.
    window.dshDesktop = { protocolVersion: 1 }
    window.__prismMascotDraws = new WeakMap()
    window.__prismTavernRenderer = new WeakMap()
    const gl = window.WebGL2RenderingContext?.prototype
    if (gl) {
      const draw = gl.drawArrays
      gl.drawArrays = function (...args) {
        const result = draw.apply(this, args)
        if (this.canvas.matches?.('[data-testid="prism-star-tavern-canvas"]') && args[2] === 3 && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null) {
          window.__prismTavernRenderer.set(this.canvas, 'WebGL2')
          window.__prismMascotDraws.set(this.canvas, (window.__prismMascotDraws.get(this.canvas) ?? 0) + 1)
        }
        return result
      }
    }
    const clear = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      const canvas = this.canvas
      if (canvas.closest?.('[data-mascot-stage], [data-testid="prism-star-tavern-stage"]')) {
        window.__prismMascotDraws.set(canvas, (window.__prismMascotDraws.get(canvas) ?? 0) + 1)
      }
      return clear.apply(this, args)
    }
    window.__prismCodexInput = []
    for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, event => {
      const button = event.target.closest?.('[data-ag-stage-codex-load]')
      if (button) window.__prismCodexInput.push({ type, trusted: event.isTrusted, disabled: button.disabled,
        busy: button.getAttribute('aria-busy'), connected: button.isConnected, at: performance.now() })
    }, true)
  })
  page = await context.newPage(); page.setDefaultTimeout(15_000)
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname
    if (pathname.endsWith('/client.mascot-codex.js')) codexChunkRequests.push(pathname)
    if (pathname.endsWith('/client.mascot-stage.js')) stageChunkRequests.push(pathname)
  })
  await page.clock.setFixedTime(new Date('2026-12-09T12:00:00-05:00'))
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  // The shared synthetic profile may reopen Home Studio from a prior test. Close
  // that floating panel so its backdrop cannot intercept the native settings dialog.
  const homeClose = page.locator('[data-prism-home-close]')
  if (await homeClose.isVisible()) await homeClose.click()
  original = await exportSettings()
  originalBond = await page.evaluate(key => localStorage.getItem(key), bondKey)
  await close()
  await page.evaluate(key => localStorage.removeItem(key), bondKey)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await importSettings({ ...original, settings: { ...original.settings, enabled: true, language: 'zh-CN', mascot: 'quad-minis',
    seasonalTouches: true, motionLevel: 'standard', ignoreReducedMotion: false, strictInputFocus: 'off', autoUpdate: 'off' } })
  await close()
  const rows = page.locator('[data-sidebar-root]').getByText(/^RC8 原生会话验收/)
  await rows.first().click()
  await page.waitForFunction(() => document.querySelectorAll('[data-mascot-stage] [data-mascot-id]').length === 4)
  await page.evaluate(() => {
    window.__prismMascotIdentity = { stage: document.querySelector('[data-mascot-stage]'),
      actors: [...document.querySelectorAll('[data-mascot-stage] [data-mascot-id]')], canvases: [...document.querySelectorAll('[data-mascot-stage] canvas')] }
    window.__prismMascotIdentity.anchor = window.__prismMascotIdentity.stage.parentElement
    window.__prismMascotIdentity.conversation = document.querySelector('[data-conversation-session]')
    window.__prismMascotHopPhases = []
    window.__prismMascotHopObserver = new MutationObserver(records => {
      for (const record of records) if (record.type === 'attributes') {
        const phase = record.target.getAttribute('data-ag-mascot-hop')
        if (phase && window.__prismMascotHopPhases.at(-1) !== phase) window.__prismMascotHopPhases.push(phase)
      }
    })
    window.__prismMascotHopObserver.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-ag-mascot-hop'] })
  })
  await rows.nth(1).click()
  await page.waitForTimeout(800)
  await page.waitForFunction(() => {
    const stage = document.querySelector('[data-mascot-stage]')
    return stage && !stage.hasAttribute('data-ag-mascot-hop') && stage.closest('[data-composer-card]')
  }, undefined, { timeout: 10_000 })
  evidence.hopPhases = await page.evaluate(() => {
    window.__prismMascotHopObserver.disconnect()
    return window.__prismMascotHopPhases
  })
  evidence.navigationAnchor = await page.evaluate(() => {
    const saved = window.__prismMascotIdentity
    const stage = document.querySelector('[data-mascot-stage]')
    return { retainedComposer: saved.anchor === stage?.parentElement,
      previousComposerConnected: saved.anchor.isConnected,
      retainedConversationNode: saved.conversation === document.querySelector('[data-conversation-session]') }
  })
  assert.equal(await page.evaluate(() => {
    const saved = window.__prismMascotIdentity
    return document.querySelector('[data-mascot-stage]') === saved.stage && saved.actors.every(actor => actor.isConnected)
      && saved.canvases.every(canvas => canvas.isConnected)
  }), true)
  checks.push('actual native chat navigation retains the same companion stage, four actors and their canvases; hop timing remains covered by the focused transition suite')

  const companionDraws = () => page.evaluate(() => window.__prismMascotIdentity.canvases
    .reduce((sum, canvas) => sum + (window.__prismMascotDraws.get(canvas) ?? 0), 0))
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-motion-occluded'))
  const below79 = await companionDraws()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  // Includes time outside the viewport; neither input nor focus establishes
  // coverage. Actual drawing must continue on the existing actor canvases.
  await page.mouse.move(-10, -10)
  await page.waitForFunction(before => window.__prismMascotIdentity.canvases
    .reduce((sum, canvas) => sum + (window.__prismMascotDraws.get(canvas) ?? 0), 0) > before, below79)
  const afterBlur79 = await companionDraws()
  assert.ok(coverageSamples.some(sample => sample.coveredRatio === 0.79))
  coveredRatio = 0.8
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(() => document.documentElement.getAttribute('data-prism-motion-occluded') === '1')
  await page.waitForTimeout(100)
  const at80 = await companionDraws()
  await page.waitForTimeout(400)
  assert.equal(await companionDraws(), at80, 'Mascot draws stop even when a clip is active at 80% coverage')
  evidence.coverage = { below79, afterBlur79, at80, coveredDraws: 0,
    scope: 'Controlled Desktop endpoint samples through the installed visibility poller; pointer exit and DOM blur. No OS coverage measurement.' }
  checks.push('the installed visibility poller keeps mascot canvases drawing after blur and pointer exit at 79% coverage, and stops drawing at 80%')

  await page.evaluate(() => {
    window.__prismMascotNewSessionSource = window.__prismMascotIdentity.stage.closest('[data-composer-card]')
    window.__prismMascotHopPhases = []
    window.__prismMascotHopFrames = []
    window.__prismMascotHopObserver = new MutationObserver(records => {
      for (const record of records) if (record.type === 'attributes') {
        const phase = record.target.getAttribute('data-ag-mascot-hop')
        if (phase && window.__prismMascotHopPhases.at(-1) !== phase) {
          window.__prismMascotHopPhases.push(phase)
          const rect = record.target.getBoundingClientRect()
          window.__prismMascotHopFrames.push({ phase, connected: record.target.isConnected,
            overlay: record.target.hasAttribute('data-prism-mascot-hop-overlay'),
            position: getComputedStyle(record.target).position,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            animations: [...record.target.querySelectorAll('.ag-v2-mascot-canvas')].map(canvas => getComputedStyle(canvas).animationName) })
        }
      }
    })
    window.__prismMascotHopObserver.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-ag-mascot-hop'] })
  })
  await page.locator('[data-sidebar-new-session]').first().click({ noWaitAfter: true })
  await page.waitForFunction(() => window.__prismMascotIdentity.stage.getAttribute('data-ag-mascot-hop') === 'dive-out')
  const pausedHop = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const stage = window.__prismMascotIdentity.stage
    return { stageConnected: stage.isConnected, suspended: document.documentElement.getAttribute('data-prism-motion-occluded'),
      play: getComputedStyle(stage).getPropertyValue('--ag-prism-hop-play'),
      animations: stage.getAnimations({ subtree: true }).filter(animation => animation.animationName?.startsWith('ag-prism-'))
        .map(animation => ({ name: animation.animationName, state: animation.playState, time: animation.currentTime })) }
  })
  evidence.coverage.initialHop = pausedHop
  assert.ok(pausedHop.animations.some(animation => animation.name === 'ag-prism-mascot-dive-out'), 'The real hop has CSS animations to pause')
  assert.ok(pausedHop.animations.every(animation => animation.state === 'paused'))
  await page.waitForTimeout(1_300)
  const heldHop = await page.evaluate(() => {
    const stage = window.__prismMascotIdentity.stage
    return { phase: stage.getAttribute('data-ag-mascot-hop'), overlay: stage.hasAttribute('data-prism-mascot-hop-overlay'),
      phases: [...window.__prismMascotHopPhases],
      animations: stage.getAnimations({ subtree: true }).filter(animation => animation.animationName?.startsWith('ag-prism-'))
        .map(animation => ({ name: animation.animationName, state: animation.playState, time: animation.currentTime })) }
  })
  assert.equal(heldHop.phase, 'dive-out', 'Covered hop must not commit the new anchor or finish on wall time')
  assert.equal(heldHop.overlay, true)
  assert.deepEqual(heldHop.phases, ['dive-out'])
  assert.deepEqual(heldHop.animations, pausedHop.animations)
  assert.equal(await companionDraws(), at80)
  coveredRatio = 0.2
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-motion-occluded'))
  await page.waitForFunction(() => window.__prismMascotHopPhases.includes('pop-in'), undefined, { timeout: 10_000 })
  await page.waitForFunction(() => {
    const stage = window.__prismMascotIdentity.stage
    return !stage.hasAttribute('data-ag-mascot-hop') && stage.closest('[data-composer-card]')
  }, undefined, { timeout: 5_000 })
  evidence.newSessionNavigation = await page.evaluate(() => {
    window.__prismMascotHopObserver.disconnect()
    const saved = window.__prismMascotIdentity
    const stage = document.querySelector('[data-mascot-stage]')
    const card = stage?.closest('[data-composer-card]')
    const source = window.__prismMascotNewSessionSource
    return { distinctComposer: Boolean(card && card !== source), previousComposerConnected: source.isConnected,
      stageRetained: stage === saved.stage, actorsRetained: saved.actors.every(actor => actor.isConnected),
      canvasesRetained: saved.canvases.every(canvas => canvas.isConnected),
      phases: window.__prismMascotHopPhases, frames: window.__prismMascotHopFrames,
      overlayResidue: document.querySelectorAll('[data-prism-mascot-hop-overlay]').length }
  })
  assert.equal(evidence.newSessionNavigation.distinctComposer, true, 'The real new-session route must replace the editor anchor')
  assert.equal(evidence.newSessionNavigation.previousComposerConnected, false)
  assert.deepEqual(evidence.newSessionNavigation.phases, ['dive-out', 'pop-in'])
  assert.equal(evidence.newSessionNavigation.stageRetained, true)
  assert.equal(evidence.newSessionNavigation.actorsRetained, true)
  assert.equal(evidence.newSessionNavigation.canvasesRetained, true)
  assert.equal(evidence.newSessionNavigation.overlayResidue, 0)
  const [dive, pop] = evidence.newSessionNavigation.frames
  assert.equal(dive.connected && dive.overlay && dive.position === 'fixed', true)
  assert.ok(dive.animations.every(name => name === 'ag-prism-mascot-dive-out'))
  assert.equal(pop.connected && !pop.overlay && pop.position === 'absolute', true)
  assert.ok(pop.animations.every(name => name === 'ag-prism-mascot-pop-in'))
  evidence.coverage.hop = { heldMs: 1300, pausedHop, heldHop, resumedAt20: true, phases: evidence.newSessionNavigation.phases }
  checks.push('a real new-session hop holds its CSS animation and dive timer while 80% covered, then resumes at 20% on the same actors without skipping either phase')
  checks.push('real new-session navigation unmounts the old editor, plays painted dive-out and pop-in on the same stage/actors/canvases, and releases the temporary viewport overlay')
  if (process.env.PRISM_MASCOT_CORE_ONLY === '1') {
    evidence.validationScope = 'Core animation acceptance only. Seasonal pixels, tavern fallback, Codex and roster editing were not run in this pass.'
  } else {

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'off')
  const winterOn = await redPixels()
  assert.ok(winterOn > 0, 'The original winter hat/scarf paints red pixels on the Clawd canvas')
  await settings('appearance')
  const seasonal = dialog.getByRole('switch', { name: '季节特效', exact: true })
  await saved(() => seasonal.click()); await close()
  const winterOff = await redPixels()
  assert.equal(winterOff, 0)
  await settings('appearance'); await saved(() => seasonal.click()); await close()
  const winterRestored = await redPixels()
  assert.ok(winterRestored > 0, 'The restored winter layer paints the current pet pose')
  assert.equal(await page.evaluate(() => window.__prismMascotIdentity.actors.every(actor => actor.isConnected)), true)
  evidence.winter = { onRedPixels: winterOn, offRedPixels: winterOff, restoredRedPixels: winterRestored, season: '2026-12-09 browser calendar; real Host and animation clocks' }
  checks.push('the seasonal switch removes and restores painted upstream winter layers without replacing the actors')
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  assert.equal(stageChunkRequests.length, 0)
  assert.equal(codexChunkRequests.length, 0)
  await settings('workspace')
  await dialog.locator('[data-prism-mascot-theater-open]').click()
  await dialog.locator('[data-testid="prism-star-tavern-stage"]').waitFor({ state: 'visible' })
  assert.equal(stageChunkRequests.length, 1)
  assert.ok(stageChunkRequests[0].endsWith('/client.mascot-stage.js'))
  assert.equal(await dialog.locator('[data-testid="prism-star-tavern-canvas"]').evaluate(canvas => [canvas.width, canvas.height]).then(value => value[0] > 0 && value[1] > 0), true)
  const theaterSlot = dialog.locator('[data-testid="prism-tavern-slot-d"]')
  const tavern = await dialog.locator('[data-testid="prism-star-tavern-canvas"]').elementHandle()
  const tavernDraws = () => tavern.evaluate(canvas => window.__prismMascotDraws.get(canvas) ?? 0)
  const beforeTavern = await tavernDraws()
  const tavernSample = coverageSamples.length
  coveredRatio = 0.79
  await page.mouse.move(-10, -10)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(([canvas, n]) => canvas.isConnected && window.__prismMascotDraws.get(canvas) > n + 3, [tavern, beforeTavern])
  const at79Tavern = await tavernDraws()
  assert.ok(coverageSamples.slice(tavernSample).some(sample => sample.coveredRatio === 0.79))
  coveredRatio = 0.8
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(() => document.documentElement.getAttribute('data-prism-motion-occluded') === '1')
  const at80Tavern = await tavernDraws()
  await page.waitForTimeout(450)
  assert.equal(await tavernDraws(), at80Tavern)
  coveredRatio = 0.2
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(([canvas, n]) => canvas.isConnected && window.__prismMascotDraws.get(canvas) > n + 2, [tavern, at80Tavern])
  evidence.tavernMotion = { renderer: await tavern.evaluate(canvas => window.__prismTavernRenderer.get(canvas) ?? '2D'), before:beforeTavern, at79:at79Tavern, at80:at80Tavern, coveredDraws:0, resumed:await tavernDraws() }
  await tavern.dispose()
  checks.push('The same Star Tavern canvas draws after pointer exit and blur at 79%, holds at 80%, then resumes at 20% without focus. Coverage uses the controlled visibility endpoint.')
  assert.equal(await theaterSlot.getAttribute('aria-pressed'), 'true')
  await theaterSlot.click({ noWaitAfter: true })
  const profilePatch = join(home, 'profiles/web/cordis.patch.yml')
  const expectedRoster = 'r:c1,k1,w1+m'
  let persistedRoster
  const deadline = performance.now() + 30_000
  do {
    const settings = await readFile(profilePatch, 'utf8')
    persistedRoster = /^\s+mascot:\s*['"]?([^'"\r\n]+)['"]?\s*$/m.exec(settings)?.[1]?.trim()
    if (persistedRoster === expectedRoster) break
    await delay(100)
  } while (performance.now() < deadline)
  assert.equal(persistedRoster, expectedRoster, 'The Host persists the changed theater roster')
  assert.equal(await theaterSlot.getAttribute('aria-pressed'), 'false')
  await page.setViewportSize({ width: 390, height: 844 })
  const stageFrame = await dialog.locator('[data-testid="prism-star-tavern-frame"]').boundingBox()
  assert.ok(stageFrame && stageFrame.x >= 0 && stageFrame.x + stageFrame.width <= 391)
  evidence.theaterNarrowFrame = stageFrame
  await page.screenshot({ path: join(output, 'theater-390.png') })
  await dialog.locator('[data-prism-mascot-theater-close]').click()
  await dialog.locator('[data-testid="prism-star-tavern-canvas"]').waitFor({ state: 'detached' })
  assert.equal(stageChunkRequests.length, 1)
  await dialog.locator('[data-prism-mascot-stage-open]').click()
  await dialog.locator('[data-ag-mascot-stage-view]').waitFor({ state: 'visible' })
  const rosterSlot = dialog.locator('[data-ag-stage-slot="d"]')
  assert.equal(await rosterSlot.getAttribute('aria-pressed'), 'false', 'the casting-stage roster reflects the theater edit after closing the native dialog')
  await saved(() => rosterSlot.click())
  assert.equal(await rosterSlot.getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await close()
  checks.push('the beta.10 Star Tavern chunk loads on demand, renders the injected upstream cast, persists a slot edit across native surfaces, fits 390px and releases its canvas on close')

  const cat = page.locator('[data-mascot-stage] [data-mascot-id="cat"]')
  await cat.focus(); await page.keyboard.press('Enter')
  // Animated actors can keep moving indefinitely. Use a real mouse at a
  // hit-tested point rather than waiting for two identical layout frames.
  async function clickActor(options) {
    const { x, y } = await cat.evaluate(actor => {
      const rect = actor.getBoundingClientRect()
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
      if (!actor.contains(document.elementFromPoint(x, y))) throw new Error('Cat is covered')
      return { x, y }
    })
    await page.mouse.click(x, y, options)
  }
  await clickActor({ delay: 500 })
  await clickActor({ button: 'right' })
  await page.keyboard.down('Alt')
  try { await clickActor() } finally { await page.keyboard.up('Alt') }
  await openStage()
  assert.equal(codexChunkRequests.length, 0)
  await dialog.locator('[data-ag-stage-codex-load]').focus()
  await page.keyboard.press('Space')
  await dialog.locator('[data-ag-mascot-codex-view]').waitFor({ state: 'visible' })
  assert.equal(await dialog.locator('[data-ag-stage-codex-toggle]').evaluate(button => button === button.ownerDocument.activeElement), true,
    'Deferred keyboard activation hands focus to the mounted toggle')
  assert.equal(await dialog.locator('[data-ag-codex-entry="poke"]').getAttribute('data-discovered'), '1')
  evidence.trustedGestures = {}
  for (const [id, hint] of [['pet', /360/], ['feed_donut', /右键/], ['feed_coffee', /Alt/]]) {
    const entry = dialog.locator(`[data-ag-codex-entry="${id}"]`)
    assert.equal(await entry.getAttribute('data-discovered'), '1', `Real ${id} interaction must be recorded`)
    const text = await entry.locator('.ag-cs-codex-entry-desc').innerText()
    assert.match(text, hint)
    evidence.trustedGestures[id] = text
  }
  checks.push('trusted press-and-hold, right click and Alt-click discover petting, donut and coffee with matching Codex instructions')
  const codexXpText = await dialog.locator('[data-ag-codex-pet="cat"]').innerText()
  const codexXp = Number(codexXpText.match(/(?:^|\n)(\d+)(?:\/| · )/)?.[1] ?? 0)
  assert.ok(codexXp >= 4, `Expected the trusted interaction to grant XP, got: ${codexXpText}`)
  evidence.bondXpAfterInteraction = codexXp
  assert.equal(codexChunkRequests.length, 1)
  assert.ok(codexChunkRequests[0].endsWith('/client.mascot-codex.js'))
  evidence.codexChunkRequests = [...codexChunkRequests]
  assert.deepEqual(await dialog.locator('[data-ag-mascot-stage-canvas]').evaluate(canvas => [canvas.width, canvas.height]), [0, 0])
  await dialog.locator('[data-ag-codex-pet="cat"]').click()
  assert.equal(await dialog.locator('[data-ag-codex-pet="cat"]').evaluate(button => button === button.ownerDocument.activeElement), true)
  assert.equal(await dialog.locator('[data-ag-mascot-codex-view]').getAttribute('data-ag-codex-filter-pet'), 'cat')
  await page.screenshot({ path: join(output, 'codex-desktop.png') })
  checks.push('trusted keyboard interaction earns real XP; the original styled Codex chunk loads only on request and releases the hidden stage canvas')

  await dialog.locator('[data-ag-stage-codex-toggle]').click()
  await page.waitForFunction(() => document.querySelector('[data-ag-mascot-stage-canvas]')?.width > 0)
  await saved(() => dialog.locator('[data-ag-stage-slot="d"]').click())
  assert.equal(await dialog.locator('[data-ag-stage-slot="d"]').getAttribute('aria-pressed'), 'false')
  await saved(() => dialog.locator('[data-ag-stage-slot="d"]').click())
  await page.keyboard.press('Escape')
  assert.equal(await dialog.isVisible(), true)
  assert.equal(await page.locator('#ag-prism-mascot-codex-css').count(), 0)
  const persisted = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), bondKey)
  // The native renderer may record another legitimate interaction while the
  // Codex is open. Preserve the observed progress instead of assuming that
  // the first poke is the only event in this real-time acceptance run.
  assert.ok(persisted.pets.cat.xp >= 4)
  assert.ok(persisted.codex.poke.n >= 1)
  checks.push('returning from Codex restores the painted stage; native roster edits persist, and stage Escape flushes Bond while keeping settings open')

  await close(); await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-mascot-stage] [data-mascot-id="cat"]').waitFor()
  const beforeDirect = codexChunkRequests.length
  await settings('workspace')
  const directCodex = dialog.locator('[data-prism-mascot-codex-open]')
  await directCodex.waitFor({state:'visible'})
  const progress = dialog.locator('[data-prism-mascot-progress]')
  await page.waitForFunction(() => document.querySelector('[data-prism-mascot-progress]')?.textContent?.includes('/18'))
  const summary = await progress.innerText()
  const snapshot = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), bondKey)
  const level = Math.max(...bondCore.PET_SPECIES.map(key => bondCore.resolveBondLevel(snapshot.pets[key]?.xp ?? 0).lv))
  const found = bondCore.CODEX_CATALOG.filter(entry => snapshot.codex[entry.id]?.n || snapshot.codex[entry.id]?.p?.length).length
  assert.equal(summary, `Lv.${level} · ${found}/${bondCore.CODEX_CATALOG.length}`)
  assert.equal(codexChunkRequests.length, beforeDirect)
  await directCodex.focus()
  await page.keyboard.press('Enter')
  await dialog.locator('[data-ag-mascot-codex-view]').waitFor({ state: 'visible' })
  assert.equal(await dialog.locator('[data-ag-stage-codex-toggle]').evaluate(el => el === el.ownerDocument.activeElement), true)
  evidence.directCodex = { summary, level, found }
  checks.push('After reload the workspace shows the highest bond level and discovered entry count without preloading Codex. Enter opens the saved Codex directly and transfers focus to its toggle.')
  const persistedXp = persisted.pets.cat.xp
  assert.ok(persistedXp >= codexXp)
  const reloaded = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), bondKey)
  assert.ok(reloaded.pets.cat.xp >= persistedXp, 'Reload preserves the committed cat XP')
  assert.ok(reloaded.codex.poke.n >= persisted.codex.poke.n, 'Reload preserves the discovered interaction')
  assert.equal(await dialog.locator('[data-ag-codex-entry="poke"]').getAttribute('data-discovered'), '1')
  const reloadedCard = await dialog.locator('[data-ag-codex-pet="cat"]').innerText()
  const shownXp = Number(reloadedCard.match(/(?:^|\n)(\d+)(?:\/| · )/)?.[1] ?? 0)
  assert.ok(shownXp >= persistedXp, 'The Codex displays committed progress or later interactions')
  assert.ok(reloadedCard.includes('Lv.' + bondCore.resolveBondLevel(shownXp).lv))
  evidence.bondXpAfterReload = reloaded.pets.cat.xp
  await page.setViewportSize({ width: 390, height: 844 })
  await dialog.locator('[data-ag-mascot-codex-view]').scrollIntoViewIfNeeded()
  const rects = await dialog.locator('[data-ag-codex-pet]').evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width }
  }))
  assert.ok(rects.every(rect => rect.left >= 0 && rect.right <= 391 && rect.width > 0))
  evidence.narrowCards = rects
  await page.screenshot({ path: join(output, 'codex-390.png') })
  checks.push('Bond discoveries and XP survive a native page reload and the real Codex pet filters fit at 390px')

  await page.setViewportSize({ width: 1440, height: 1000 })
  await saved(() => dialog.locator('[data-prism-setting="enabled"]').click())
  await page.locator('[data-mascot-stage]').waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-mascot-stage]').count(), 0)
  const disabledResidue = await page.evaluate(() => ({
    codexView: document.querySelectorAll('[data-ag-mascot-codex-view]').length,
    codexStyle: document.querySelectorAll('#ag-prism-mascot-codex-css').length,
    hopStyle: document.querySelectorAll('#ag-prism-mascot-hop-style').length,
  }))
  evidence.disabledResidue = disabledResidue
  assert.deepEqual(disabledResidue, { codexView: 0, codexStyle: 0, hopStyle: 0 })
  await saved(() => dialog.locator('[data-prism-setting="enabled"]').click())
  await close()
  await page.locator('[data-mascot-stage] [data-mascot-id="cat"]').waitFor()
  assert.ok((await page.evaluate(key => JSON.parse(localStorage.getItem(key)), bondKey)).pets.cat.xp >= 4)
  checks.push('disable removes the live stage, Codex view and owned styles; re-enable keeps the persisted Bond progress')

  await settings('workspace')
  const lineup = dialog.locator('[data-prism-roster]')
  const picker = dialog.locator('[data-prism-mascot-select]')
  const rosterBefore = await picker.inputValue()
  const preset = id => lineup.locator(`[data-mascot-preset="${id}"]`)
  const expectRoster = value => page.waitForFunction(expected => document.querySelector('[data-prism-mascot-select]')?.value === expected, value)
  const roles = () => lineup.locator('[data-mascot-role]').evaluateAll(nodes => nodes.map(n => n.dataset.mascotRole))
  if (rosterBefore !== 'crab') await saved(() => preset('crab').click())
  await expectRoster('crab')
  await preset('crab').focus()
  await saved(() => page.keyboard.press('ArrowRight'))
  await expectRoster('minis')
  assert.deepEqual(await roles(), ['c','k','m'])
  assert.equal(await preset('minis').getAttribute('aria-checked'), 'true')
  assert.equal(await preset('minis').evaluate(el => el === el.ownerDocument.activeElement), true)
  await saved(() => lineup.locator('[data-prism-mascot-disable]').click())
  await expectRoster('off')
  assert.deepEqual(await roles(), ['off'])
  await saved(() => lineup.locator('[data-prism-mascot-undo]').click())
  await expectRoster('minis')
  await saved(() => picker.selectOption('whale'))
  await expectRoster('whale')
  assert.deepEqual(await roles(), ['w'])
  assert.equal(await lineup.locator('[aria-checked="true"]').count(), 0)
  checks.push('Keyboard changes the preset and native selection together. Disable and Undo restore the minis, and the original solo whale option keeps its own lineup.')

  const search = dialog.locator('input[id$="-settings-search"]')
  for (const [term, target] of [['bond xp','codex'],['star pixel','tavern'],['mascot full','quad-minis']]) {
    await search.fill(term)
    await dialog.locator(`[data-prism-search-target="${target}"]`).click()
    assert.equal(await dialog.locator(`[data-roster-target="${target}"]`).evaluate(el => el === el.ownerDocument.activeElement), true)
    assert.equal(await picker.inputValue(), 'whale')
  }
  await saved(() => page.keyboard.press('Space'))
  await expectRoster('quad-minis')
  await search.fill('')
  await dialog.locator('[data-prism-tab="workspace"]').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await lineup.scrollIntoViewIfNeeded()
  const cardRects = await lineup.locator('[role="radio"]').evaluateAll(nodes => nodes.map(el => {
    const {left,right,width,height} = el.getBoundingClientRect()
    return {left,right,width,height,overflow:el.scrollWidth > el.clientWidth + 1}
  }))
  evidence.rosterCards = cardRects
  assert.equal(cardRects.length, 5)
  assert.ok(cardRects.every(rect => rect.left >= 0 && rect.right <= 391 && rect.width >= 44 && rect.height >= 44 && !rect.overflow))
  assert.ok(cardRects[4].width > cardRects[0].width * 1.9)
  await lineup.screenshot({ path:join(output,'roster-390.png'),animations:'disabled' })
  checks.push('Native settings search focuses Codex, Tavern and a roster preset without changing the whale. Space applies the focused preset; all five cards fit 390px.')

  // The page was reloaded for Codex, so its Tavern factory has not been fetched yet.
  const stageRoute = /\/client\.mascot-stage\.js(?:\?.*)?$/
  let blockedStage = 0
  const failStage = route => { blockedStage++; return route.abort('failed') }
  await page.route(stageRoute, failStage)
  await dialog.locator('[data-prism-mascot-theater-open]').click()
  const lite = dialog.locator('[data-prism-mascot-lite-stage]')
  await lite.waitFor({state:'visible'})
  assert.ok(blockedStage > 0)
  await page.unroute(stageRoute, failStage)
  assert.equal(await lite.locator('[data-tavern-slot]').count(), 5)
  await saved(() => lite.locator('[data-tavern-slot="d"]').click())
  await expectRoster('r:c1,k1,w1+m')
  await lite.screenshot({path:join(output,'roster-fallback-390.png'),animations:'disabled'})
  await dialog.locator('[data-prism-mascot-theater-retry]').click()
  await dialog.locator('[data-testid="prism-star-tavern-canvas"]').waitFor({state:'visible'})
  assert.equal(await dialog.locator('[data-testid="prism-tavern-slot-d"]').getAttribute('aria-pressed'),'false')
  await dialog.locator('[data-prism-mascot-theater-close]').click()
  await lineup.locator('[data-prism-roster-custom]').waitFor()
  assert.deepEqual(await roles(),['c','k','w','m'])
  await page.setViewportSize({ width:1440, height:1000 })
  await saved(() => preset('quad-minis').click())
  await expectRoster('quad-minis')
  await close()
  checks.push('A blocked Tavern chunk exposes the five live fallback controls. A persisted custom roster survives retry into the real canvas and updates the lineup after close.')
  assert.deepEqual(errors, [])
  }
} catch (error) {
  errors.push(sanitize(error.message))
  if (page && !page.isClosed()) evidence.hopFailure = await page.evaluate(() => ({
    phases: window.__prismMascotHopPhases, frames: window.__prismMascotHopFrames,
    sourceConnected: window.__prismMascotNewSessionSource?.isConnected,
    stage: [...document.querySelectorAll('[data-mascot-stage]')].map(stage => ({
      phase: stage.getAttribute('data-ag-mascot-hop'), overlay: stage.hasAttribute('data-prism-mascot-hop-overlay'),
      parentTag: stage.parentElement?.tagName, onComposer: Boolean(stage.closest('[data-composer-card]')),
    })),
    cards: [...document.querySelectorAll('[data-composer-card]')].map(card => ({
      source: card === window.__prismMascotNewSessionSource, display: getComputedStyle(card).display,
      conversation: card.closest('[data-conversation-content]')?.getAttribute('data-conversation-session'),
    })),
  })).catch(() => null)
  if (page && !page.isClosed()) evidence.codexFailure = await page.evaluate(() => ({
    input: window.__prismCodexInput,
    buttons: [...document.querySelectorAll('[data-ag-stage-codex-load]')].map(button => ({
      disabled: button.disabled, busy: button.getAttribute('aria-busy'), hidden: button.hidden,
      text: button.textContent, stageOpen: !button.closest('[data-ag-mascot-stage-view]')?.hidden,
    })),
    resources: performance.getEntriesByType('resource').filter(entry => entry.name.includes('mascot-codex')).map(entry => ({
      name: new URL(entry.name).pathname, duration: entry.duration, bytes: entry.transferSize,
    })),
  })).catch(() => null)
  if (page && !page.isClosed()) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  coveredRatio = 0.2
  if (dialog && !page?.isClosed()) {
    const theaterClose = dialog.locator('[data-prism-mascot-theater-close]')
    if (await theaterClose.count().catch(() => 0)) await theaterClose.click({ timeout: 2_000 }).catch(() => {})
  }
  if (page && original && !page.isClosed()) {
    const disabledOriginal = { ...original, settings: { ...original.settings, enabled: false } }
    await importSettings(disabledOriginal).then(close).catch(error => { errors.push(`Restore disabled settings failed: ${sanitize(error.message)}`) })
  }
  if (page && !page.isClosed() && originalBond !== undefined) {
    await page.evaluate(({ key, value }) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value),
      { key: bondKey, value: originalBond }).catch(error => { errors.push(`Bond state restore failed: ${sanitize(error.message)}`) })
  }
  if (page && original?.settings?.enabled && !page.isClosed()) {
    await importSettings(original).then(close).catch(error => { errors.push(`Restore settings failed: ${sanitize(error.message)}`) })
  }
  await browser?.close().catch(() => {})
  clearTimeout(timer)
  if (host && host.exitCode === null) { const exited = once(host, 'exit'); host.kill(); await exited }
  await writeFile(join(output, 'host.log'), sanitize(logs))
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
}
assert.deepEqual(errors, [])
console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
