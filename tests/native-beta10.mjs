/**
 * Installed beta.10 acceptance; owns only the synthetic web Host on 5195, never a model service.
 * PRISM_BETA10_TEST_HOME=.artifacts/upstream-audit/native-home node tests/native-beta10.mjs
 * Optional PRISM_BETA10_OUTPUT (or PRISM_PROBE_OUTPUT) defaults to .artifacts/native-beta10.
 * Mouse/key gestures, scroll metrics, real Canvas/WebGL calls and timers remain native.
 * Blur/focus events are controlled visible-window signals, not an OS desktop-focus measurement.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const boundary = await realpath(resolve('.artifacts'))
function within(parent, target) {
  const suffix = relative(parent, target)
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`)
}
function confined(value) {
  const target = resolve(value)
  assert.ok(target !== boundary && within(boundary, target), 'Use a synthetic profile/output strictly inside .artifacts')
  return target
}
async function canonicalDestination(value) {
  let ancestor = value
  const missing = []
  for (;;) {
    try { return join(await realpath(ancestor), ...missing) }
    catch (error) {
      if (error.code !== 'ENOENT' || dirname(ancestor) === ancestor) throw error
      missing.unshift(basename(ancestor)); ancestor = dirname(ancestor)
    }
  }
}
assert.ok(process.env.PRISM_BETA10_TEST_HOME, 'Set PRISM_BETA10_TEST_HOME to the populated synthetic profile; never the daily application')
const home = await realpath(confined(process.env.PRISM_BETA10_TEST_HOME)); confined(home)
const output = confined(await canonicalDestination(confined(process.env.PRISM_BETA10_OUTPUT ?? process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-beta10')))
assert.ok(!within(home, output) && !within(output, home), 'The output and synthetic profile must be separate directories')
await mkdir(output, { recursive: true })
const outputReal = await realpath(output); confined(outputReal)
assert.ok(!within(home, outputReal) && !within(outputReal, home), 'The output and synthetic profile must be separate directories')
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const installedBytes = []
// Include all deferred chunks, so stale optics/workbench code cannot pass against a newer main entry.
const builtFiles = (await readdir('lib')).filter(name => name.endsWith('.js')).sort()
for (const required of ['client.js', 'client.adaptation.js', 'index.js']) assert.ok(builtFiles.includes(required), `Build ${required} first`)
for (const name of builtFiles) {
  const file = `lib/${name}`, current = await readFile(file)
  assert.ok((await readFile(join(installed, file))).equals(current), `Install the current build before testing: ${file}`)
  installedBytes.push({ file, bytes: current.length, sha256: createHash('sha256').update(current).digest('hex') })
}
const profilePatch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providerUrls = [...profilePatch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providerUrls.length && providerUrls.every(url => url.origin === 'http://127.0.0.1:5192'), 'The synthetic profile must use only the existing local 5192 provider; no model service is started by this runner')

const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
const startedAt = new Date().toISOString(), checks = [], evidence = {}, errors = [], blockedRequests = [], cleanup = {}
let host, hostClosed, hostEnded = false, startupTimer, logs = '', browser, context, page, original, originalDraft
let longKey, restoreDraft, restoreSettings, failure, middleDown = false
const origin = 'http://127.0.0.1:5195'
const contentSelector = '[data-conversation-content][data-content-phase="active"]'

async function startHost() {
  // Refuse to attach to, kill, or borrow an already running Host on the reserved port.
  const probe = createServer()
  await new Promise((fulfill, reject) => {
    probe.once('error', reject)
    probe.listen({ host: '127.0.0.1', port: 5195, exclusive: true }, fulfill)
  })
  await new Promise((fulfill, reject) => probe.close(error => error ? reject(error) : fulfill()))
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  hostClosed = new Promise(fulfill => host.once('close', (code, signal) => { hostEnded = true; fulfill({ code, signal }) }))
  return new Promise((fulfill, reject) => {
    startupTimer = setTimeout(() => reject(new Error('Isolated beta.10 Host startup timed out')), 30000)
    const receive = chunk => {
      logs += chunk.toString()
      const match = logs.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (!match) return
      const url = new URL(match[0])
      if (url.origin !== origin) { reject(new Error('Unexpected native Host origin')); return }
      clearTimeout(startupTimer); fulfill(url.href)
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Isolated beta.10 Host exited before ready (${code})`)))
  })
}
async function stopHost() {
  clearTimeout(startupTimer)
  if (!host) return
  if (!hostEnded) host.kill()
  let timeout
  try {
    cleanup.hostExit = await Promise.race([hostClosed, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('The owned beta.10 Host did not stop within 15 seconds')), 15000)
    })])
  } finally { clearTimeout(timeout) }
}

/** Transparent observers only: call the browser's original implementation before recording a real draw. */
function instrumentNativePage() {
  const draws = [], inputs = [], keys = [], ids = new WeakMap()
  const transfers = new WeakMap(), workerUrls = new WeakMap(), workerCanvases = []
  let nextId = 1
  const idOf = canvas => {
    if (!ids.has(canvas)) ids.set(canvas, nextId++)
    return ids.get(canvas)
  }
  const transfer = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'transferControlToOffscreen')
  if (typeof transfer?.value === 'function') Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', {
    ...transfer, value: function (...args) {
      const offscreen = Reflect.apply(transfer.value, this, args)
      transfers.set(offscreen, this)
      return offscreen
    },
  })
  if (typeof Worker === 'function') {
    const post = Object.getOwnPropertyDescriptor(Worker.prototype, 'postMessage')
    if (typeof post?.value === 'function') Object.defineProperty(Worker.prototype, 'postMessage', {
      ...post, value: function (...args) {
        const result = Reflect.apply(post.value, this, args)
        // Retain the DOM canvas after transfer/detachment; requests are never counted as draws.
        try {
          const data = args[0], canvas = data?.type === 'init' ? transfers.get(data.canvas) : undefined
          if (canvas?.matches('canvas.ag-cs-conv-glow')) workerCanvases.push({
            url: workerUrls.get(this), canvas, mode: data.mode, initAt: performance.now(),
          })
        } catch {}
        return result
      },
    })
    globalThis.Worker = new Proxy(Worker, { construct(target, args, newTarget) {
      const worker = Reflect.construct(target, args, newTarget)
      try { workerUrls.set(worker, new URL(String(args[0]), document.baseURI).href) } catch {}
      return worker
    } })
  }
  for (const [type, methods] of [
    ['CanvasRenderingContext2D', ['putImageData', 'drawImage']],
    ['WebGLRenderingContext', ['drawArrays', 'drawElements']],
    ['WebGL2RenderingContext', ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']],
  ]) {
    const prototype = globalThis[type]?.prototype
    if (!prototype) continue
    for (const method of methods) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, method)
      if (typeof descriptor?.value !== 'function') continue
      const original = descriptor.value
      Object.defineProperty(prototype, method, { ...descriptor, value: function (...args) {
        const result = Reflect.apply(original, this, args)
        const canvas = this.canvas
        // Count retired canvases too: a leaked renderer must fail cleanup rather than disappear from the measurement.
        if (canvas instanceof HTMLCanvasElement && canvas.matches('canvas.ag-cs-conv-glow')) draws.push({
          at: performance.now(), canvas: idOf(canvas), api: type, method,
          width: canvas.width, height: canvas.height, connected: canvas.isConnected,
        })
        return result
      } })
    }
  }
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'auxclick']) document.addEventListener(type, event => {
    if (event.button !== 1 && !(event.type === 'pointerdown' && event.button === 0)) return
    const target = event.target instanceof Element ? event.target : event.target?.parentElement
    const record = { at: performance.now(), type, button: event.button, trusted: event.isTrusted,
      tag: target?.tagName, link: Boolean(target?.closest('a[href]')),
      editor: Boolean(target?.closest('[data-composer-input]')), conversation: Boolean(target?.closest('[data-conversation-scroll]')) }
    // Browser-originated events can run microtasks between listeners. Read final cancellation only after dispatch.
    inputs.push({ record, event })
  }, true)
  document.addEventListener('keydown', event => {
    if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
    keys.push({ event, trusted: event.isTrusted, key: event.key,
      editor: Boolean(event.target?.closest?.('[data-composer-input]')) })
  }, true)
  Object.defineProperty(window, '__prismBeta10Audit', { value: {
    draws,
    keys() { return keys.map(({ event, ...record }) => ({ ...record, prevented: event.defaultPrevented })) },
    inputsSince(start) { return inputs.slice(start).map(({ record, event }) => ({ ...record, prevented: event.defaultPrevented })) },
    snapshot() {
      const at = performance.now(), root = document.documentElement
      return { at, timeOrigin: performance.timeOrigin, drawCount: draws.length, inputCount: inputs.length,
        hidden: document.hidden, focused: document.hasFocus(),
        root: Object.fromEntries(['data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-prism-motion-occluded', 'data-ag-cs-win-blur']
          .map(name => [name, root.getAttribute(name)])),
        workerCanvases: workerCanvases.map(({ canvas, ...binding }) => ({ ...binding, canvas: idOf(canvas), connected: canvas.isConnected })),
        hosts: [...document.querySelectorAll('.ag-cs-conv-aura-host')].map(host => ({
          phase: host.getAttribute('data-aura-phase'), sleep: host.getAttribute('data-aura-sleep'),
          canvases: [...host.querySelectorAll('canvas')].map(canvas => ({ id: idOf(canvas), width: canvas.width, height: canvas.height })),
        })) }
    },
  } })
}

/** Runs in each dedicated worker, with no messages or changes to its render loop. */
function instrumentNativeWorker() {
  if (globalThis.__prismBeta10WorkerAudit) return
  const draws = [], methods = [], installedAt = performance.timeOrigin + performance.now()
  Object.defineProperty(globalThis, '__prismBeta10WorkerAudit', { value: { draws, methods, installedAt } })
  for (const type of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const prototype = globalThis[type]?.prototype
    if (!prototype) continue
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, method)
      if (typeof descriptor?.value !== 'function') continue
      const original = descriptor.value
      Object.defineProperty(prototype, method, { ...descriptor, value: function (...args) {
        const result = Reflect.apply(original, this, args)
        const canvas = this.canvas
        if (canvas instanceof OffscreenCanvas) draws.push({
          epochAt: performance.timeOrigin + performance.now(), api: type, method,
          width: canvas.width, height: canvas.height,
        })
        return result
      } })
      methods.push(`${type}.${method}`)
    }
  }
}

// Keep collected buffers even after Playwright reports a worker closed. Its unread tail
// cannot be recovered after termination, so a retirement inside a sample is a coverage gap.
const nativeWorkers = []
function observeNativeWorker(worker) {
  const state = { worker, id: nativeWorkers.length + 1, url: worker.url(), closed: false, closedAt: null,
    draws: [], methods: [], installedAt: null, error: null }
  nativeWorkers.push(state)
  worker.on('close', () => { state.closed = true; state.closedAt = performance.timeOrigin + performance.now() })
  state.install = worker.evaluate(instrumentNativeWorker).catch(error => { state.error = sanitize(String(error)) })
}
async function collectNativeWorkers() {
  await Promise.all(nativeWorkers.map(async state => {
    await state.install
    if (state.closed || state.error) return
    try {
      const buffer = await state.worker.evaluate(start => {
        const { draws, methods, installedAt } = globalThis.__prismBeta10WorkerAudit
        return { draws: draws.slice(start), methods, installedAt }
      }, state.draws.length)
      state.draws.push(...buffer.draws)
      state.methods = buffer.methods; state.installedAt = buffer.installedAt
    } catch (error) { state.error = sanitize(String(error)) }
  }))
}
function nativeWorkerDraws(state) {
  return nativeWorkers.flatMap(worker => {
    const bindings = state.workerCanvases.filter(binding => binding.url === worker.url)
    if (bindings.length !== 1 || nativeWorkers.filter(candidate => candidate.url === worker.url).length !== 1) return []
    const binding = bindings[0]
    return worker.draws.filter(draw => draw.epochAt <= state.timeOrigin + state.at).map(({ epochAt, ...draw }) => ({
      ...draw, at: epochAt - state.timeOrigin, realm: 'worker', worker: worker.id, canvas: binding.canvas,
      connected: binding.connected, connectionObservedAt: state.at,
    }))
  })
}
async function record(name, value) {
  checks.push(name); evidence[name] = value
  await writeFile(join(output, 'progress.json'), JSON.stringify({ status: 'running', startedAt, checks, evidence, errors, blockedRequests }, null, 2))
  console.log(`[native-beta10] ${name}`)
}
async function audit() {
  const state = await page.evaluate(() => window.__prismBeta10Audit.snapshot())
  await collectNativeWorkers()
  const workers = nativeWorkers.map(({ id, url, closed, closedAt, methods, installedAt, error, draws }) => {
    const bindings = state.workerCanvases.filter(binding => binding.url === url)
    return { id, url, closed, closedAt, methods, installedAt, error, cachedDrawCount: draws.length,
      canvas: bindings[0]?.canvas ?? null, mappingCount: bindings.length,
      urlCount: nativeWorkers.filter(worker => worker.url === url).length }
  })
  for (const binding of state.workerCanvases) if (!workers.some(worker => worker.url === binding.url)) {
    workers.push({ url: binding.url, canvas: binding.canvas, closed: false, error: 'Worker was not observed' })
  }
  const workerDrawCount = nativeWorkerDraws(state).length
  return { ...state, pageDrawCount: state.drawCount, workerDrawCount, drawCount: state.drawCount + workerDrawCount, workers }
}
async function sampleAura(ms, evidenceKey = 'lastAuraSample') {
  const before = await audit()
  await page.waitForTimeout(ms)
  const after = await audit()
  const pageDraws = await page.evaluate(({ start, end }) => window.__prismBeta10Audit.draws.slice(start, end), { start: before.pageDrawCount, end: after.pageDrawCount })
  const workerDraws = nativeWorkerDraws(after).filter(draw => draw.at > before.at)
  const draws = [...pageDraws, ...workerDraws].sort((left, right) => left.at - right.at)
  const elapsedMs = after.at - before.at
  const coverageGaps = after.workers.filter(worker => {
    if (worker.canvas === null) return false
    if (worker.closed && worker.closedAt <= before.timeOrigin + before.at) return false
    return worker.closed || worker.error || worker.mappingCount !== 1 || worker.urlCount !== 1 || !worker.methods?.length
      || worker.installedAt > before.timeOrigin + before.at
  }).map(worker => ({ worker: worker.id, url: worker.url, error: worker.error, closed: worker.closed,
    closedAt: worker.closedAt, installedAt: worker.installedAt, mappingCount: worker.mappingCount, urlCount: worker.urlCount }))
  const sample = { before, after, elapsedMs, count: draws.length, pageCount: pageDraws.length, workerCount: workerDraws.length,
    fps: draws.length * 1000 / elapsedMs, draws, coverageGaps }
  evidence[evidenceKey] = sample
  assert.deepEqual(coverageGaps, [], 'Actual worker draw coverage must be complete throughout the sample')
  return sample
}
function movingAura(sample) {
  assert.equal(sample.before.hidden, false); assert.equal(sample.after.hidden, false)
  assert.equal(sample.before.focused, true); assert.equal(sample.after.focused, true)
  assert.equal(sample.before.hosts.length, 1); assert.equal(sample.after.hosts.length, 1)
  assert.deepEqual(sample.before.hosts[0].canvases.map(canvas => canvas.id), sample.after.hosts[0].canvases.map(canvas => canvas.id), 'Continuous idle must use the same real native canvas')
  for (const state of [sample.before, sample.after]) {
    assert.equal(state.hosts[0].phase, 'idle'); assert.notEqual(state.hosts[0].sleep, '1')
    assert.ok(state.hosts[0].canvases.some(canvas => canvas.width > 0 && canvas.height > 0))
  }
  assert.ok(sample.count >= 3, `Focused idle must continue painting beyond the old 1200ms sleep (${sample.count} real draws)`)
  assert.ok(sample.fps <= 26, `Balanced idle must remain low frequency (${sample.fps.toFixed(2)} real draws/s)`)
  assert.ok(sample.draws.every(draw => draw.connected && draw.width > 0 && draw.height > 0
    && sample.before.hosts[0].canvases.some(canvas => canvas.id === draw.canvas)))
}
async function noMiddle() {
  await page.waitForFunction(() => !document.querySelector('[data-prism-middle-scroll], .ag-cs-mid-scroll-reticle'))
}
async function metrics(port) {
  return port.evaluate(element => ({ top: element.scrollTop, floor: element.scrollHeight - element.clientHeight,
    width: element.clientWidth, height: element.clientHeight, connected: element.isConnected,
    session: element.closest('[data-conversation-content]')?.getAttribute('data-conversation-session'),
    marked: element.hasAttribute('data-prism-middle-scroll') }))
}
async function currentPort() {
  const port = await page.locator(`${contentSelector} [data-conversation-scroll]:visible`).first().elementHandle()
  assert.ok(port, 'The fixture must expose a real active native conversation scrollport')
  return port
}
async function positionReader(port) {
  await port.evaluate(element => { element.scrollTop = Math.min(900, (element.scrollHeight - element.clientHeight) / 3) })
  await page.waitForTimeout(180)
  const state = await metrics(port)
  assert.ok(state.floor > 2000 && state.top > 150 && state.top < state.floor - 600, 'Use the seeded long chat with real space to scroll in both directions')
  return state
}
async function readingPoint(port) {
  return port.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const interactive = 'a[href],button,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="dialog"],[role="menu"],[data-composer-seat],[data-composer-card]'
    // Hit-test real padding/message space, yielding to the fixture's independently scrolling code/table readers.
    for (const fraction of [.4, .3, .5, .6]) for (const offset of [16, 36, 60, rect.width / 2, rect.width - 28]) {
      const x = rect.left + offset, y = Math.max(130, rect.top) + Math.min(rect.height, innerHeight - rect.top) * fraction
      if (x <= 0 || x >= innerWidth || y < 120 || y > innerHeight - 190) continue
      const target = document.elementFromPoint(x, y)
      if (!target || !element.contains(target) || target.closest(interactive)) continue
      let nested = false
      for (let node = target; node && node !== element; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (node.scrollWidth > node.clientWidth + 4 && /auto|scroll|overlay/.test(style.overflowX)
          || node.scrollHeight > node.clientHeight + 4 && /auto|scroll|overlay/.test(style.overflowY)) { nested = true; break }
      }
      if (!nested && x < rect.left + element.clientLeft + element.clientWidth) return { x, y, tag: target.tagName }
    }
    throw new Error('No non-interactive native reading point is visible; inspect the failure screenshot rather than injecting a replacement scrollport')
  })
}
async function activeMiddle(port) {
  await page.waitForFunction(element => element.getAttribute('data-prism-middle-scroll') === '1', port)
  const reticle = page.locator('.ag-cs-mid-scroll-reticle')
  assert.equal(await reticle.count(), 1)
  assert.equal(await reticle.getAttribute('aria-hidden'), 'true')
  assert.equal(await reticle.evaluate(element => getComputedStyle(element).pointerEvents), 'none')
}
async function armCruise(port) {
  const point = await readingPoint(port), before = await audit()
  // Keep the browser's trusted click below the source's 260ms click/hold
  // boundary. GPU scheduling is real; do not add an artificial hold delay.
  await page.mouse.click(point.x, point.y, { button: 'middle' })
  const inputs = await page.evaluate(start => window.__prismBeta10Audit.inputsSince(start), before.inputCount)
  evidence.lastCruiseAdmission = { point, inputs, metrics: await metrics(port) }
  await activeMiddle(port)
  assert.ok(inputs.some(input => input.type === 'mousedown' && input.trusted && input.prevented && input.button === 1), 'The installed controller must own an actual trusted middle press')
  return { point, inputs, start: await metrics(port) }
}
async function waitMoved(port, top, direction = 1) {
  await page.waitForFunction(({ element, top, direction }) => (element.scrollTop - top) * direction > 18,
    { element: port, top, direction }, { timeout: 4000 })
  return metrics(port)
}
async function stableScroll(port, ms = 400) {
  const before = await metrics(port)
  await page.waitForTimeout(ms)
  const after = await metrics(port)
  assert.ok(Math.abs(after.top - before.top) <= 2, `Scroll must remain stopped (${before.top} -> ${after.top})`)
  return { before, after, ms }
}
async function nativeRouteClick(locator) {
  await locator.scrollIntoViewIfNeeded()
  await locator.evaluate(element => {
    const rect = element.getBoundingClientRect()
    let target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    if (!(target instanceof HTMLElement)) target = target?.parentElement
    if (!target || !element.contains(target)) throw new Error('The real native route control is obscured')
    target.click()
  })
}

try {
  const url = await startHost()
  browser = await chromium.launch({ headless: true })
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference', serviceWorkers: 'block' })
  context.setDefaultTimeout(15000)
  await context.addInitScript(instrumentNativePage)
  await context.route('**/*', async route => {
    const request = route.request(), target = new URL(request.url())
    const prompt = /\/api\/session\/prompt(?:\/|$)/.test(target.pathname)
    if (prompt || target.origin !== origin && !['about:', 'data:', 'blob:'].includes(target.protocol)) {
      blockedRequests.push({ kind: prompt ? 'prompt' : 'external', method: request.method(), url: sanitize(`${target.origin}${target.pathname}`) })
      await route.abort(); return
    }
    await route.continue()
  })
  page = await context.newPage(); page.setDefaultTimeout(15000)
  page.on('worker', observeNativeWorker)
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  async function settings(tab = 'all') {
    if (!await dialog.isVisible()) {
      await page.getByRole('button', { name: '账号菜单', exact: true }).click()
      await page.getByRole('menuitem', { name: '设置', exact: true }).click()
    }
    await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
    await dialog.locator(`[data-prism-tab="${tab}"]`).click()
  }
  async function closeSettings() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
  async function saved(action) {
    const [response] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate'), action(),
    ])
    assert.equal(response.status(), 200); await response.finished()
  }
  async function exportSettings() {
    await settings('config'); await dialog.locator('[data-prism-export]').click()
    const payload = JSON.parse(await dialog.locator('textarea').inputValue())
    delete payload.thought; delete payload.nativeAppearance
    return payload
  }
  async function importSettings(payload) {
    await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(payload))
    await saved(() => dialog.locator('[data-prism-import]').click())
    await page.waitForFunction(() => Boolean(document.querySelector('[data-prism-config-status]')?.textContent?.trim()))
    await closeSettings()
  }
  async function set(field, value) {
    await settings()
    const control = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)
    if (await control.getAttribute('aria-pressed') !== 'true') await saved(() => control.click())
    await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { field, value })
    await closeSettings()
  }
  async function setEnabled(value) {
    await settings()
    const control = dialog.locator('[data-prism-setting="enabled"]:visible').first()
    const expected = Boolean(value)
    if ((await control.getAttribute('aria-pressed')) !== String(expected)) {
      await saved(() => control.click())
    }
    await page.waitForFunction(expected => {
      const section = [...document.querySelectorAll('[data-prism-settings-section]')].find(element => element.getClientRects().length)
      return section?.querySelector('[data-prism-setting="enabled"]')?.getAttribute('aria-pressed') === String(expected)
    }, expected)
    await closeSettings()
  }
  original = await exportSettings()
  restoreSettings = async () => {
    await importSettings(original)
    const restored = await exportSettings()
    assert.deepEqual(restored.settings, original.settings, 'Restore the synthetic profile through the actual native settings form')
    await closeSettings(); cleanup.settingsRestored = true
  }
  await importSettings({ ...original, settings: { ...original.settings,
    enabled: true, language: 'zh-CN', lang: 'zh-CN', motionLevel: 'standard', ignoreReducedMotion: false,
    performanceMode: 'balanced', targetFps: 'native', ambientIntensity: '100', darkAura: 'balanced',
    seasonalTouches: false, mascot: 'off', batterySaver: 'off', customCss: 'off',
    homeLayout: 'classic', sidebarStudio: 'off', projectPartitions: 'off', sidebarNavFold: 'off',
    promptEnhancer: 'off', contextGuard: 'off', strictInputFocus: 'off', hostPerf: 'off', thoughtTranslate: 'off', autoUpdate: 'off',
  } })
  const workspace = page.locator('[data-sidebar-workspaces]')
  const nativeRows = workspace.locator('[data-row-key^="session:"]')
  const organizationRows = page.locator('[data-prism-org-session]')
  function orgSession(id) { return page.locator(`[data-prism-org-session="${id}"]`).first() }
  function hostSession(id) { return page.locator(`[data-row-key="session:${id}"]`).first() }
  async function visibleNativeSessions() {
    const sessions = [], seen = new Set()
    for (let index = 0, count = await organizationRows.count(); index < count; index++) {
      const target = organizationRows.nth(index), id = await target.getAttribute('data-prism-org-session')
      if (!id || seen.has(id)) continue
      seen.add(id)
      if (await target.isVisible()) sessions.push({ id, text: (await target.innerText()).trim() })
    }
    for (let index = 0, count = await nativeRows.count(); index < count; index++) {
      const target = nativeRows.nth(index), key = await target.getAttribute('data-row-key')
      const id = key?.startsWith('session:') ? key.slice('session:'.length) : ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      if (await target.isVisible()) sessions.push({ id, text: (await target.innerText()).trim() })
    }
    return sessions
  }
  async function openLongChat() {
    if (await page.locator(`${contentSelector}[data-conversation-session="${longKey.slice(8)}"] [data-chat-flow]`).count()) return
    const id = longKey.slice('session:'.length)
    let row = orgSession(id)
    if (!await row.isVisible()) row = hostSession(id)
    await row.waitFor({ state: 'visible' })
    await nativeRouteClick(row)
    await page.waitForFunction(({ selector, key }) => document.querySelector(`${selector}[data-conversation-session="${key.slice(8)}"] [data-chat-flow]`), { selector: contentSelector, key: longKey })
  }
  await revealDemonstrationChats(page)
  const candidates = await visibleNativeSessions()
  const fixtureTitle = /\[PRISM-CONTENT-ACCEPTANCE\]|Prism local content acceptance/iu
  candidates.sort((left, right) => Number(fixtureTitle.test(right.text)) - Number(fixtureTitle.test(left.text)))
  let code
  const triedSessions = []
  for (const candidate of candidates) {
    triedSessions.push({ id: candidate.id, title: candidate.text })
    let target = orgSession(candidate.id)
    if (!await target.isVisible()) target = hostSession(candidate.id)
    await target.waitFor({ state: 'visible' })
    await nativeRouteClick(target)
    const contentSelectorForCandidate = `${contentSelector}[data-conversation-session="${candidate.id}"]`
    await page.locator(`${contentSelectorForCandidate} [data-chat-flow]`).waitFor({ state: 'attached', timeout: 5000 }).catch(() => {})
    const matchingCode = page.locator(`${contentSelectorForCandidate} pre`).filter({ hasText: 'line 1800:' })
    // The native flow mounts before the saved response and highlighted code.
    // Wait for the known content fixture rather than racing its empty shell.
    if (fixtureTitle.test(candidate.text)) {
      await matchingCode.waitFor({ state: 'attached', timeout: 15000 }).catch(() => {})
    }
    if (await matchingCode.count() === 1) { longKey = `session:${candidate.id}`; code = matchingCode; break }
  }
  assert.ok(longKey && code, `The isolated profile must expose the actual saved 1,800-line native reply; inspected ${JSON.stringify(triedSessions)}`)
  const codeText = await code.innerText()
  assert.ok(codeText.split('\n').length >= 1800)
  const editor = () => page.locator('[data-composer-input][contenteditable="true"]:visible').first()
  originalDraft = await editor().innerText()
  restoreDraft = async () => {
    if (await dialog.isVisible()) await closeSettings()
    await openLongChat(); await editor().fill(originalDraft)
    await page.locator('[data-prism-beta10-link]').evaluateAll(elements => elements.forEach(element => element.remove()))
    cleanup.draftRestored = true
  }
  await record('fixture/current-installed-build-and-real-long-chat', { installedBytes, nativeLines: codeText.split('\n').length, metrics: await metrics(await currentPort()) })

  if (!process.argv.includes('--reading-only')) {
  // Exercise the newly indexed native controls through the actual revision-aware settings form.
  await settings()
  const speedCard = dialog.locator('[data-prism-setting="telemetrySpeedCard"]')
  if (await speedCard.isChecked()) {
    await saved(() => speedCard.click())
    await page.waitForFunction(() => document.querySelector('[data-prism-setting="telemetrySpeedCard"]')?.checked === false)
  }
  const searchBox = dialog.getByRole('searchbox', { name: '搜索设置项', exact: true })
  await searchBox.fill('telemetrySpeedCard')
  const speedResult = dialog.locator('[class*="searchResultSelect"]')
  await speedResult.waitFor({ state: 'visible' })
  assert.match(await speedResult.innerText(), /telemetrySpeedCard/)
  await speedResult.click()
  assert.equal(await speedCard.evaluate(element => element.closest('[class*="row"]')?.getAttribute('data-prism-search-focus')), '1')
  const speedReset = dialog.locator('[data-prism-field-reset="telemetrySpeedCard"]')
  await speedReset.waitFor({ state: 'visible' })
  await saved(() => speedReset.click())
  await page.waitForFunction(() => document.querySelector('[data-prism-setting="telemetrySpeedCard"]')?.checked === true)
  await searchBox.fill('language')
  const languageResult = dialog.locator('[class*="searchResultSelect"]')
  await languageResult.waitFor({ state: 'visible' })
  assert.match(await languageResult.innerText(), /language/)
  await languageResult.click()
  assert.equal(await dialog.locator('[data-prism-setting="language"]').first().evaluate(element =>
    element.closest('[class*="row"]')?.getAttribute('data-prism-search-focus')), '1')
  await record('settings/native-field-search-focus-and-default-reset', {
    modifiedOnlyReset: true, speedCardRestored: await speedCard.isChecked(), languageIndexed: true,
  })
  await closeSettings()

  // Keep the real session/catalog owner, but verify both retained upstream renderers in Turkish.
  const periodicSettings = { ...original, settings: { ...original.settings, enabled: true, language: 'tr', periodicModelPicker: 'keyboard3d' } }
  await importSettings(periodicSettings)
  await openLongChat()
  const modelTrigger = page.locator('[data-composer-card] button[aria-haspopup="menu"]')
    .filter({ has: page.locator('[data-provider-id][data-model-id]') }).first()
  await modelTrigger.click()
  await page.getByRole('button', { name: /Periodic table · 3D model keyboard|元素周期表 · 3D 模型键盘/ }).click()
  const keyboard = page.locator('#ag-prism-periodic-picker-root')
  await keyboard.waitFor({ state: 'visible' })
  assert.equal(await keyboard.getAttribute('aria-label'), 'Periyodik Tablo 3D Model Seçici')
  const available3d = keyboard.locator('button[data-aux-id][data-available="1"], button[data-ag-pp-z][data-available="1"]')
  assert.ok(await available3d.count() >= 1, '3D keyboard must expose the real native catalog')
  assert.ok(await keyboard.locator('button[aria-pressed="true"][data-available="1"]').count() >= 1,
    '3D catalog state must mark an available native model as selected')
  const nativeTelemetry = await page.evaluate(() => {
    const active = document.querySelector('[data-conversation-content][data-content-phase="active"]')
    const sessionId = active?.getAttribute('data-conversation-session') ?? ''
    const records = window[Symbol.for('dsh-obsidian-prism.periodic-telemetry.v1')]
    const value = records instanceof Map ? records.get(sessionId)?.value ?? null : null
    const screen = document.querySelector('#ag-prism-periodic-picker-root .ag-pp-tele-screen')
    return { sessionId, value, available: screen?.getAttribute('data-telemetry-available') ?? null, text: screen?.textContent ?? '' }
  })
  assert.ok(nativeTelemetry.sessionId, 'periodic telemetry must be keyed to the active native session')
  const hasCapacity = typeof nativeTelemetry.value?.maxTokens === 'number' && nativeTelemetry.value.maxTokens > 0
  assert.equal(nativeTelemetry.available, hasCapacity ? '1' : '0', 'Bento telemetry availability must follow the real native capacity sample')
  const nobleKey = keyboard.locator('button[data-ag-pp-z="10"]').first()
  evidence.periodic3dNobleKey = await nobleKey.evaluate(element => {
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element)
    return { width: rect.width, height: rect.height, pointerEvents: style.pointerEvents,
      available: element.getAttribute('data-available'), label: element.getAttribute('aria-label') }
  })
  const stageModeButton = keyboard.locator('[data-testid="ag-pp-stage-mode-btn"]')
  assert.equal(await keyboard.getAttribute('data-stage-mode'), 'fullscreen')
  await stageModeButton.click()
  await page.waitForFunction(() => document.querySelector('#ag-prism-periodic-picker-root')?.getAttribute('data-stage-mode') === 'drawer')
  const stageCanvas = await keyboard.locator('.ag-pp-gl-canvas').boundingBox()
  assert.ok(stageCanvas && stageCanvas.width > 0 && stageCanvas.height > 0, '3D stage must expose its real canvas bounds')
  const inspectPoint = { x: stageCanvas.x + stageCanvas.width * 0.105, y: stageCanvas.y + stageCanvas.height * 0.245 }
  evidence.periodic3dPointer = { canvas: stageCanvas, point: inspectPoint }
  await page.mouse.move(inspectPoint.x, inspectPoint.y, { steps: 3 })
  await keyboard.locator('.ag-pp-spec-title').filter({ hasText: /1 H.*Hydrogen/ }).waitFor({ state: 'visible' })
  await page.waitForFunction(() => /Grup 1 · Ametal/.test(document.querySelector('#ag-prism-periodic-picker-root [data-testid="ag-pp-inspector-deck"]')?.textContent ?? ''))
  assert.equal(await keyboard.getAttribute('data-stage-mode'), 'drawer')
  const threeDText = await keyboard.innerText()
  evidence.periodic3dLocalization = await page.evaluate(() => {
    const root = document.querySelector('#ag-prism-periodic-picker-root')
    const getText = selector => root?.querySelector(selector)?.textContent?.trim() ?? null
    const pack = window.__agPeriodicI18n9Loc?.getPack?.('tr') ?? null
    return {
      locale: document.documentElement.getAttribute('data-ag-cs-lang'),
      pickerText: root?.innerText ?? '',
      inspectorText: root?.querySelector('[data-testid="ag-pp-inspector-deck"]')?.textContent?.trim() ?? '',
      ariaLabel: root?.getAttribute('aria-label'),
      hasTurkishDetailPack: Boolean(pack?.elTag?.[1] && pack?.groups?.noble === 'Soygaz'),
      cardState: getText('.ag-pp-state-tag'),
      cardTitle: getText('.ag-pp-spec-title'),
      cardTagline: getText('.ag-pp-spec-tagline'),
      cardMicroTags: [...(root?.querySelectorAll('.ag-pp-micro-tag') ?? [])].map(node => node.textContent?.trim()).filter(Boolean),
      canvasCount: root?.querySelectorAll('canvas').length ?? 0,
    }
  })
  assert.match(threeDText, /Hydrogen/, '3D detail card must expose the real hovered native element')
  assert.match(evidence.periodic3dLocalization.inspectorText, /Grup 1 · Ametal/, '3D accessible detail must use the Turkish upstream pack')
  await record('periodic/3d-turkish-detail-and-session-telemetry', {
    ariaLabel: await keyboard.getAttribute('aria-label'), stage: await keyboard.getAttribute('data-stage-mode'),
    availableModels: await available3d.count(), telemetry: nativeTelemetry,
  })
  await page.keyboard.press('Escape'); await keyboard.waitFor({ state: 'hidden' })

  await importSettings({ ...periodicSettings, settings: { ...periodicSettings.settings, periodicModelPicker: 'standard' } })
  await openLongChat(); await modelTrigger.click()
  await page.getByRole('button', { name: /Periodic table · 2D|元素周期表 · 2D/ }).click()
  const flatPicker = page.locator('#ag-prism-periodic-picker-root')
  await flatPicker.waitFor({ state: 'visible' })
  assert.equal(await flatPicker.getAttribute('aria-label'), 'Periyodik Tablo Model Seçici')
  assert.equal(await flatPicker.getAttribute('data-picker-variant'), 'standard')
  const available2d = flatPicker.locator('button[data-aux-id][data-available="1"], button[data-z][data-available="1"]')
  assert.ok(await available2d.count() >= 1, '2D table must expose the real native catalog')
  const element2d = flatPicker.locator('button[data-z="10"]').first()
  await element2d.hover()
  await flatPicker.locator('[data-testid="ag-pp-well-sub"]').filter({ hasText: /Soygaz/ }).waitFor()
  const flatText = await flatPicker.innerText()
  assert.match(flatText, /Grup|Soygaz|Etkin model/, '2D detail text must use the Turkish upstream pack')
  assert.doesNotMatch(flatText, /512K/i, '2D offline telemetry must not fall back to a fabricated capacity')
  await record('periodic/2d-turkish-detail-native-catalog-and-no-fake-capacity', {
    ariaLabel: await flatPicker.getAttribute('aria-label'), availableModels: await available2d.count(),
    title: await flatPicker.locator('[data-testid="ag-pp-well-title"]').innerText(),
    subtitle: await flatPicker.locator('[data-testid="ag-pp-well-sub"]').innerText(),
  })
  await page.keyboard.press('Escape'); await flatPicker.waitFor({ state: 'hidden' })
  }

  // Force one legitimate settings-driven remount after route selection; a route-held resting canvas is a different contract.
  await set('motionLevel', 'off')
  await page.locator('.ag-cs-conv-aura-host').waitFor({ state: 'detached' })
  await set('motionLevel', 'standard')
  await page.bringToFront()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-perf-mode') === 'balanced'
    && document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-phase') === 'idle'
    && !document.querySelector('.ag-cs-conv-aura-host')?.hasAttribute('data-aura-sleep'))
  await page.waitForTimeout(1500)
  const idleEarly = await sampleAura(1600, 'auraIdleEarly'), idleLate = await sampleAura(1600, 'auraIdleLate')
  movingAura(idleEarly); movingAura(idleLate)
  await page.screenshot({ path: join(output, 'aura-balanced-idle.png') })
  await record('aura/balanced-idle-continues-at-low-frequency', { idleEarly, idleLate })

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  movingAura(await sampleAura(900))
  await page.evaluate(() => { document.documentElement.setAttribute('data-prism-motion-occluded', '1'); window.dispatchEvent(new Event('dsh:prism:motion-visibility')) })
  await page.waitForFunction(() => document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-sleep') === '1')
  await page.waitForTimeout(120)
  const blurredAura = await sampleAura(1100)
  assert.equal(blurredAura.count, 0, 'Measured coverage must pause the real renderer')
  await page.evaluate(() => { document.documentElement.removeAttribute('data-prism-motion-occluded'); window.dispatchEvent(new Event('dsh:prism:motion-visibility')) })
  await page.waitForFunction(() => !document.querySelector('.ag-cs-conv-aura-host')?.hasAttribute('data-aura-sleep'))
  const focusedAura = await sampleAura(900); movingAura(focusedAura)
  await record('aura/blur-continues-coverage-pauses-and-resumes-real-draws', { signal: 'synthetic blur and measured-occlusion event; no hidden/hasFocus overrides', blurredAura, focusedAura })

  await set('performanceMode', 'performance')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-perf-mode') === 'performance'
    && document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-sleep') === '1')
  await page.waitForTimeout(1500)
  const performanceAura = await sampleAura(1400)
  assert.equal(performanceAura.count, 0, 'Performance idle must settle to zero actual draws')
  await page.screenshot({ path: join(output, 'aura-performance-static.png') })
  await record('aura/performance-idle-stays-static', performanceAura)
  await set('performanceMode', 'balanced')
  await page.waitForTimeout(1500)
  const balancedAgain = await sampleAura(1000); movingAura(balancedAgain)
  await set('motionLevel', 'off')
  await page.locator('.ag-cs-conv-aura-host').waitFor({ state: 'detached' })
  await page.waitForTimeout(180)
  const motionOffAura = await sampleAura(1100)
  assert.equal(motionOffAura.count, 0, 'Motion-off must also stop retired aura canvases')
  assert.equal(motionOffAura.after.hosts.length, 0)
  await record('aura/balanced-resumes-and-motion-off-cleans-renderer', { balancedAgain, motionOffAura })
  await set('motionLevel', 'standard')

  const themeToggle = page.locator('[data-prism-theme-toggle]')
  const previousTheme = await themeToggle.getAttribute('data-preference')
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await themeToggle.click()
    await page.waitForFunction(previous => document.querySelector('[data-prism-theme-toggle]')?.getAttribute('data-preference') !== previous, previousTheme)
    assert.equal(await page.locator('html').getAttribute('data-prism-theme-transition'), null)
    const reducedPreference = await themeToggle.getAttribute('data-preference')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await themeToggle.click()
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-prism-theme-transition'))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-theme-transition'))
    assert.notEqual(await themeToggle.getAttribute('data-preference'), reducedPreference, 'Canceling visual motion retains the accepted native theme write')
    await record('theme/real-reduced-motion-skips-and-cancels-native-reveal', {
      reducedPreference, committedAfterCancellation: await themeToggle.getAttribute('data-preference'),
      signal: 'Chromium prefers-reduced-motion emulation; native theme button, setter and ViewTransition are real',
    })
  } finally {
    if (previousTheme === 'system') await themeToggle.click({ button: 'right' })
    else if (await themeToggle.getAttribute('data-preference') !== previousTheme) await themeToggle.click()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }

  const readingFlow = page.locator(`${contentSelector} [data-chat-flow]`).first()
  const readingTurns = await readingFlow.locator('[data-user-message]').count()
  assert.ok(readingTurns > 0, 'The native saved chat must contain real user turns')
  const oldReadingAttributes = await readingFlow.evaluate(flow => {
    const previous = { tabindex: flow.getAttribute('tabindex'), anchor: document.documentElement.getAttribute('data-ag-cs-active-turn') }
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    return previous
  })
  try {
    // Enter through a real prose click, with no test-only focusability or focus().
    await readingFlow.locator('[data-user-message] [data-message-bubble]').first().click()
    await page.keyboard.press('Alt+ArrowDown')
    const readingAnchor = await readingFlow.evaluate(flow => {
      const target = flow.querySelector('[data-user-message]')
      return { key: document.documentElement.getAttribute('data-ag-cs-active-turn'),
        expected: target.getAttribute('data-chat-anchor-key') ?? '0', sonar: target.getAttribute('data-ag-cs-sonar') }
    })
    assert.equal(readingAnchor.key, readingAnchor.expected); assert.equal(readingAnchor.sonar, '1')
    await editor().click(); await page.keyboard.press('Alt+ArrowUp')
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-active-turn')), readingAnchor.key)
    assert.ok(await editor().evaluate(element => element === document.activeElement))
    const keys = await page.evaluate(() => window.__prismBeta10Audit.keys())
    assert.ok(keys.some(key => key.trusted && !key.editor && key.prevented))
    assert.ok(keys.some(key => key.trusted && key.editor && !key.prevented))
    assert.equal(await readingFlow.getAttribute('tabindex'), oldReadingAttributes.tabindex)
    await record('reading/trusted-alt-navigation-yields-to-native-editor', { readingTurns, readingAnchor, keys, entry: 'trusted native prose click; no injected tabindex/focus' })
  } finally {
    await readingFlow.evaluate((flow, previous) => {
      if (previous.anchor === null) document.documentElement.removeAttribute('data-ag-cs-active-turn')
      else document.documentElement.setAttribute('data-ag-cs-active-turn', previous.anchor)
    }, oldReadingAttributes)
  }

  let port = await currentPort()
  const holdStart = await positionReader(port), holdPoint = await readingPoint(port), holdAudit = await audit()
  await page.mouse.move(holdPoint.x, holdPoint.y); await page.mouse.down({ button: 'middle' }); middleDown = true
  await activeMiddle(port)
  const reticleAppearance = await page.locator('.ag-cs-mid-scroll-reticle').evaluate(ring => {
    const style = getComputedStyle(ring), theme = document.documentElement.getAttribute('data-ag-cs-theme')
    return { theme, background: style.backgroundColor, backdrop: style.backdropFilter,
      arrows: [...ring.querySelectorAll('span')].map(arrow => getComputedStyle(arrow).opacity) }
  })
  assert.equal(reticleAppearance.background, reticleAppearance.theme === 'light' ? 'rgba(248, 250, 254, 0.88)' : 'rgba(16, 19, 27, 0.82)')
  assert.equal(reticleAppearance.backdrop, 'blur(8px)')
  await page.mouse.move(holdPoint.x, holdPoint.y + 4)
  const pendingDeadzone = await stableScroll(port, 420)
  await page.mouse.move(holdPoint.x, holdPoint.y + 90, { steps: 5 })
  const held = await waitMoved(port, holdStart.top)
  await page.screenshot({ path: join(output, 'middle-hold.png') })
  await page.mouse.up({ button: 'middle' }); middleDown = false
  await noMiddle()
  const released = await stableScroll(port)
  const holdInputs = await page.evaluate(start => window.__prismBeta10Audit.inputsSince(start), holdAudit.inputCount)
  assert.ok(holdInputs.some(input => input.type === 'mousedown' && input.trusted && input.prevented))
  assert.ok(holdInputs.some(input => input.type === 'mouseup' && input.trusted))
  await record('middle/trusted-hold-deadzone-and-release', { reticleAppearance, holdPoint, holdStart, pendingDeadzone, held, released, inputs: holdInputs })

  await positionReader(port)
  const cruise = await armCruise(port)
  await page.mouse.move(cruise.point.x, cruise.point.y + 85)
  const cruiseDown = await waitMoved(port, cruise.start.top)
  await page.mouse.move(cruise.point.x, cruise.point.y + 3)
  const cruiseDeadzone = await stableScroll(port, 650)
  await activeMiddle(port)
  await page.mouse.move(cruise.point.x, cruise.point.y - 85)
  const cruiseUp = await waitMoved(port, cruiseDeadzone.after.top, -1)
  await page.screenshot({ path: join(output, 'middle-cruise.png') })
  await page.keyboard.press('Escape'); await noMiddle()
  const escaped = await stableScroll(port)
  await record('middle/cruise-both-directions-deadzone-and-escape', { cruise, cruiseDown, cruiseDeadzone, cruiseUp, escaped })

  const toggled = await armCruise(port)
  await page.mouse.click(toggled.point.x, toggled.point.y, { button: 'middle', delay: 40 })
  await noMiddle(); await stableScroll(port)
  const blurCruise = await armCruise(port)
  await page.mouse.move(blurCruise.point.x, blurCruise.point.y + 80)
  await waitMoved(port, blurCruise.start.top)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await noMiddle(); const blurStopped = await stableScroll(port, 600)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await record('middle/second-middle-toggle-and-window-blur-cancel', { toggled, blurCruise, blurStopped, blurSignal: 'synthetic window event' })

  const editorCruise = await armCruise(port)
  await editor().click(); await noMiddle()
  assert.ok(await editor().evaluate(element => document.activeElement === element))
  await editor().fill('Prism beta10 native editor protection')
  const editorAudit = await audit()
  await editor().click({ button: 'middle' }); await noMiddle()
  assert.equal(await editor().innerText(), 'Prism beta10 native editor protection')
  const editorInputs = await page.evaluate(start => window.__prismBeta10Audit.inputsSince(start), editorAudit.inputCount)
  assert.ok(editorInputs.some(input => input.type === 'mousedown' && input.editor && input.trusted && !input.prevented), 'Middle input in the real native editor must remain unclaimed')
  await editor().click(); await page.keyboard.type(' keyboard')
  assert.equal(await editor().innerText(), 'Prism beta10 native editor protection keyboard')
  await editor().fill(originalDraft)
  await record('middle/native-editor-click-focus-and-typing-remain-functional', { editorCruise, editorInputs })

  // The saved content fixture has no links. Add only a real harmless anchor, never substitute a reader/controller.
  await page.locator(`${contentSelector} [data-chat-flow]`).first().evaluate(flow => {
    const link = document.createElement('a')
    link.href = 'about:blank#prism-beta10-link'; link.target = '_blank'; link.rel = 'noopener noreferrer'
    link.textContent = 'Prism beta10 native middle-link fixture'; link.setAttribute('data-prism-beta10-link', '')
    link.style.cssText = 'display:inline-block;padding:6px;margin:8px;'
    flow.prepend(link)
  })
  const link = page.locator('[data-prism-beta10-link]')
  await link.scrollIntoViewIfNeeded()
  const linkCruise = await armCruise(port), linkAudit = await audit()
  const [popup] = await Promise.all([context.waitForEvent('page'), link.click({ button: 'middle' })])
  await popup.waitForLoadState('domcontentloaded')
  assert.ok(popup.url().startsWith('about:blank'), 'The real link default action must open only the harmless blank tab')
  await noMiddle()
  const linkInputs = await page.evaluate(start => window.__prismBeta10Audit.inputsSince(start), linkAudit.inputCount)
  for (const type of ['mousedown', 'auxclick']) assert.ok(linkInputs.some(input => input.type === type && input.link && input.trusted && !input.prevented), `Native middle-link ${type} must retain its browser default`)
  await popup.close(); await page.bringToFront()
  await link.evaluate(element => element.remove())
  assert.equal(await code.innerText(), codeText, 'The native long reply must remain unchanged after the temporary link is removed')
  await record('middle/real-middle-link-opens-blank-tab-and-retires-cruise', { linkCruise, linkInputs, fixture: 'one temporary real about:blank anchor in the native flow; removed after use' })

  let otherTarget, otherKey
  const otherRows = []
  for (let index = 0, count = await organizationRows.count(); index < count; index++) {
    const candidate = organizationRows.nth(index)
    const id = await candidate.getAttribute('data-prism-org-session')
    const text = (await candidate.innerText()).trim()
    const visible = await candidate.isVisible()
    otherRows.push({ id, text, visible })
    if (visible && id && id !== longKey.slice('session:'.length)) { otherTarget = candidate; otherKey = id; break }
  }
  if (!otherTarget) for (let index = 0, count = await nativeRows.count(); index < count; index++) {
    const candidate = nativeRows.nth(index)
    const key = await candidate.getAttribute('data-row-key')
    const text = (await candidate.innerText()).trim()
    const visible = await candidate.isVisible()
    otherRows.push({ id: key, text, visible })
    if (visible && key?.startsWith('session:') && key !== longKey) {
      otherTarget = candidate; otherKey = key.slice('session:'.length); break
    }
  }
  assert.ok(otherTarget && otherKey,
    `The adapted native session list must expose another real session: ${JSON.stringify(otherRows.slice(0, 8))}`)
  await otherTarget.scrollIntoViewIfNeeded()
  await positionReader(port)
  const routeCruise = await armCruise(port)
  // Exercise the rendered native organization session button and its real Harness session owner.
  await nativeRouteClick(otherTarget)
  await page.waitForFunction(({ selector, key }) => document.querySelector(`${selector}[data-conversation-session="${key}"] [data-chat-flow]`), { selector: contentSelector, key: otherKey })
  await noMiddle()
  const routeStopped = await stableScroll(await currentPort(), 500)
  assert.equal((await metrics(port)).marked, false)
  await openLongChat(); port = await currentPort(); await positionReader(port)
  const closeCruise = await armCruise(port)
  await nativeRouteClick(page.locator('[data-sidebar-new-session]').first())
  await page.waitForFunction(({ selector, key }) => !document.querySelector(`${selector}[data-conversation-session="${key.slice(8)}"]`), { selector: contentSelector, key: longKey })
  await noMiddle()
  assert.equal((await metrics(port)).marked, false)
  await record('middle/native-route-switch-and-close-to-home-cleanup', { routeCruise, routeStopped, closeCruise, activation: 'native sidebar HTMLElement.click; no pointerdown or manual history mutation' })

  await openLongChat(); port = await currentPort(); await positionReader(port)
  const disableCruise = await armCruise(port)
  await setEnabled(false)
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-style'))
  await noMiddle(); await page.locator('.ag-cs-conv-aura-host').waitFor({ state: 'detached' })
  await page.waitForTimeout(200)
  const disabledAura = await sampleAura(1200)
  assert.equal(disabledAura.count, 0, 'Theme disable must leave zero real draws, including detached aura canvases')
  await stableScroll(port)
  const disabledPoint = await readingPoint(port), disabledAudit = await audit()
  await page.mouse.click(disabledPoint.x, disabledPoint.y, { button: 'middle', delay: 40 }); await noMiddle()
  const disabledInputs = await page.evaluate(start => window.__prismBeta10Audit.inputsSince(start), disabledAudit.inputCount)
  assert.ok(disabledInputs.some(input => input.type === 'mousedown' && input.trusted && !input.prevented), 'Disabled theme must release the middle-button entry listener')
  await page.keyboard.press('Escape')
  await page.screenshot({ path: join(output, 'beta10-disabled-cleanup.png') })
  await setEnabled(true)
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-ag-cs-style'))
  await positionReader(port)
  const reenabled = await armCruise(port)
  await page.keyboard.press('Escape'); await noMiddle(); await stableScroll(port)
  await record('lifecycle/disable-cleans-middle-and-aura-and-reenable-binds-once', { disableCruise, disabledAura, disabledInputs, reenabled })

  assert.equal(blockedRequests.filter(request => request.kind === 'prompt').length, 0, 'No native prompt submission may be attempted')
  assert.deepEqual(errors, [])
  assert.doesNotMatch(logs, /entry did not activate|entries did not activate|EADDRINUSE/, 'The owned isolated Host and current package must activate')
} catch (error) {
  failure = sanitize(error.stack ?? error)
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
    evidence.failureAudit = await audit().catch(() => undefined)
    evidence.failureScrollports = await page.locator('[data-conversation-scroll]').evaluateAll(elements => elements.map(element => ({
      top: element.scrollTop, height: element.clientHeight, scrollHeight: element.scrollHeight,
      phase: element.closest('[data-conversation-content]')?.getAttribute('data-content-phase'),
      marked: element.hasAttribute('data-prism-middle-scroll'),
    }))).catch(() => undefined)
  }
} finally {
  clearTimeout(startupTimer)
  const attempt = async (name, action) => {
    try { await action() } catch (error) {
      cleanup[name] = sanitize(String(error)); failure ??= `Cleanup failed (${name}): ${sanitize(String(error))}`
    }
  }
  if (page && !page.isClosed()) {
    if (middleDown) await attempt('middleRelease', () => page.mouse.up({ button: 'middle' }))
    await attempt('escape', () => page.keyboard.press('Escape'))
    if (restoreDraft) await attempt('draftRestoreError', restoreDraft)
    if (restoreSettings) await attempt('settingsRestoreError', restoreSettings)
  }
  await attempt('browserCloseError', async () => { await browser?.close(); cleanup.browserClosed = true })
  await attempt('hostStopError', stopHost)
  if (errors.length) failure ??= `Native page errors: ${errors.join('; ')}`
  if (blockedRequests.some(request => request.kind === 'prompt')) failure ??= 'A native prompt submission was attempted and blocked'
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
  const result = { status: failure ? 'failed' : 'passed', startedAt, checks, evidence, errors, blockedRequests, cleanup,
    scope: 'One owned Windows Harness web Host on 5195 with the current installed build and saved synthetic long chat. Trusted Chromium mouse/key input, unmodified scroll metrics and real Canvas/WebGL draw-call timestamps. Synthetic window blur/focus signals; no OS focus or hardware FPS claim. No model service, prompt submission or external navigation.',
    ...(failure ? { failure } : {}) }
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2))
  if (failure) await writeFile(join(output, 'failure.json'), JSON.stringify(result, null, 2))
}
if (failure) throw new Error(failure)
console.log(JSON.stringify({ checks, errors, cleanup, output }, null, 2))
