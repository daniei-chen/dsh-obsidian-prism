/**
 * Installed Harness web acceptance for the real thought translator's warm-cache microtask.
 * $env:PRISM_TRANSLATION_TEST_HOME='.artifacts/upstream-audit/native-home'
 * $env:PRISM_TRANSLATION_OUTPUT='.artifacts/native-translation-cache'
 * node tests/native-translation-cache.mjs
 * Run only after the current build is installed and the other owner of Host 5195 has stopped.
 * Requires the saved RC8 demonstration's real thinking process/disclosure, not injected content.
 * Owns one synthetic Host on 5195; never starts a provider or submits a prompt.
 * Only translation/get-config replies are fixtures. Native UI, observers, frames and clicks are real.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const origin = 'http://127.0.0.1:5195'
const contentSelector = '[data-conversation-content][data-content-phase="active"]'
const bodySelector = '[data-reasoning-content], [class*="thinkBody"], [data-testid="reasoning-body"], [data-markdown-variant="compact"]'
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
assert.ok(process.env.PRISM_TRANSLATION_TEST_HOME, 'Set PRISM_TRANSLATION_TEST_HOME to the populated synthetic home; never use the daily application')
const home = await realpath(confined(process.env.PRISM_TRANSLATION_TEST_HOME)); confined(home)
const output = confined(await canonicalDestination(confined(process.env.PRISM_TRANSLATION_OUTPUT ?? '.artifacts/native-translation-cache')))
assert.ok(!within(home, output) && !within(output, home), 'The output and synthetic home must be separate directories')
await mkdir(output, { recursive: true })
const outputReal = await realpath(output); confined(outputReal)
assert.ok(!within(home, outputReal) && !within(outputReal, home), 'The canonical output and synthetic home must be separate directories')
const digest = value => createHash('sha256').update(value).digest('hex')
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const installedBytes = []
const builtFiles = (await readdir('lib')).filter(name => name.endsWith('.js')).sort()
for (const name of ['client.js', 'client.adaptation.js', 'index.js']) assert.ok(builtFiles.includes(name), `Build ${name} first`)
for (const name of builtFiles) {
  const file = `lib/${name}`, built = await readFile(file), actual = await readFile(join(installed, file))
  assert.ok(actual.equals(built), `Install the current build, including deferred chunks, before testing: ${file}`)
  installedBytes.push({ file, bytes: built.length, sha256: digest(built) })
}
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providers = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providers.length && providers.every(url => url.origin === 'http://127.0.0.1:5192'),
  'The synthetic profile must use only the existing local 5192 provider; this runner never starts a model service')

const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
const translated = text => `缓存回填验收译文：${text}`
const startedAt = new Date().toISOString(), checks = [], evidence = { installedBytes }, errors = [], blockedRequests = [], rpc = [], cleanup = {}
let host, hostClosed, hostEnded = false, startupTimer, logs = '', browserServer, browser, context, page, failure, restoreSettings
let phase = 'setup', targetHash, acceptanceRpc, interrupted = false
let fixtureRevision = 'translation-cache-fixture', releaseRefresh
let refreshGate

async function bounded(name, ms, action) {
  let timer
  try {
    return await Promise.race([Promise.resolve().then(action), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${name} exceeded ${ms}ms`)), ms)
    })])
  } finally { clearTimeout(timer) }
}
async function startHost() {
  // Never attach to, stop, or borrow another runner's Host, including main's current Host.
  const probe = createServer()
  try {
    await bounded('Exclusive 5195 probe', 3000, () => new Promise((fulfill, reject) => {
      probe.once('error', reject)
      probe.listen({ host: '127.0.0.1', port: 5195, exclusive: true }, fulfill)
    }))
  } finally {
    if (probe.listening) await new Promise((fulfill, reject) => probe.close(error => error ? reject(error) : fulfill()))
  }
  assert.equal(interrupted, false, 'The run was interrupted before Host startup')
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  hostClosed = new Promise(fulfill => host.once('close', (code, signal) => { hostEnded = true; fulfill({ code, signal }) }))
  return new Promise((fulfill, reject) => {
    startupTimer = setTimeout(() => reject(new Error('Isolated translation Host startup timed out')), 25_000)
    const receive = chunk => {
      logs = (logs + chunk.toString()).slice(-2 * 1024 * 1024)
      const match = logs.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (!match) return
      const url = new URL(match[0])
      if (url.origin !== origin) { reject(new Error('Unexpected native Host origin')); return }
      clearTimeout(startupTimer); fulfill(url.href)
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Isolated translation Host exited before ready (${code})`)))
  })
}
async function stopHost() {
  clearTimeout(startupTimer)
  if (!host) return
  if (!hostEnded) host.kill()
  try { cleanup.hostExit = await bounded('Owned Host shutdown', 5000, () => hostClosed) }
  catch (error) {
    if (!hostEnded) host.kill('SIGKILL') // Only this spawn handle; never kill a port/PID discovered elsewhere.
    cleanup.hostExit = await bounded('Owned Host forced shutdown', 3000, () => hostClosed)
    cleanup.hostForced = sanitize(error.message)
  }
}

/** Observes the real native UI. No controller import, DOM write, clock mock, or patched browser API. */
function observeNativeThinking({ contentSelector, bodySelector, sessionId, source, expected }) {
  const ids = new WeakMap(), remembered = new Map(), clicks = [], samples = []
  let nextId = 1, armed, stopped = false
  const id = node => {
    if (!node) return null
    if (!ids.has(node)) ids.set(node, nextId++)
    return ids.get(node)
  }
  const attributes = node => node ? Object.fromEntries([...node.attributes].filter(attr =>
    /^(?:data-|aria-|role$)/.test(attr.name)).map(attr => [attr.name, attr.value])) : null
  function parts() {
    const content = [...document.querySelectorAll(contentSelector)].find(el => el.getAttribute('data-conversation-session') === sessionId)
    const block = content?.querySelector('[data-variant="think"]')
    const row = block?.querySelector('[data-disclosure-row]')
    const body = block?.querySelector(bodySelector)
    const sibling = body?.nextElementSibling
    const overlay = sibling?.matches('[data-testid="prism-thought-translated"]') ? sibling : null
    return { content, block, row, body, overlay }
  }
  function nativeOpen({ block, row, body }) {
    for (const node of [row, row?.closest('[data-open]'), block]) {
      if (!node || !block?.contains(node)) continue
      const expanded = node.getAttribute('aria-expanded'), open = node.getAttribute('data-open')
      if (expanded === 'true' || expanded === 'false') return expanded === 'true'
      if (open === 'true' || open === 'false') return open === 'true'
      if (node.getAttribute('data-state') === 'collapsed') return false
    }
    return Boolean(body) // Fallback is recorded alongside the actual native attributes.
  }
  function snapshot(css = false) {
    const p = parts(), text = p.overlay?.querySelector('.ag-prism-thought-text')?.textContent ?? null
    const result = { at: performance.now(), contentId: id(p.content), blockId: id(p.block), rowId: id(p.row), bodyId: id(p.body), overlayId: id(p.overlay),
      nativeOpen: nativeOpen(p), sourceText: p.body?.textContent ?? null, nativeRowText: p.row?.textContent ?? null,
      blockAttributes: attributes(p.block), rowAttributes: attributes(p.row), openOwnerAttributes: attributes(p.row?.closest('[data-open]')),
      bodyAttributes: attributes(p.body), overlayAttributes: attributes(p.overlay), overlayText: text,
      rootView: document.documentElement.getAttribute('data-ag-prism-thought-view'),
      overlayPresent: Boolean(p.overlay), overlayReady: p.body?.textContent === source && text === expected
        && p.body?.getAttribute('data-ag-prism-thought-source') === source
        && p.block?.getAttribute('data-ag-prism-thought-rendered')?.endsWith(`::thought::machine::zh-CN::${source}`),
      sourceHTML: p.body?.innerHTML ?? null, icons: [...(p.row?.querySelectorAll('svg') ?? [])].map(svg => ({ id: id(svg), html: svg.outerHTML })) }
    if (css) result.css = {
      bodyDisplay: p.body ? getComputedStyle(p.body).display : null,
      bodyVisibility: p.body ? getComputedStyle(p.body).visibility : null,
      overlayDisplay: p.overlay ? getComputedStyle(p.overlay).display : null,
      overlayVisibility: p.overlay ? getComputedStyle(p.overlay).visibility : null,
      bodyHasLayout: Boolean(p.body?.getClientRects().length), overlayHasLayout: Boolean(p.overlay?.getClientRects().length),
    }
    return result
  }
  function tree(root) {
    const nodes = [root], walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node)
    return nodes
  }
  function remember(name) {
    const p = parts()
    if (!p.body || !p.row) throw new Error('Open the real native thinking disclosure before capturing ownership')
    remembered.set(name, { ...p, nodes: tree(p.body), icons: [...p.row.querySelectorAll('svg')], snapshot: snapshot(true) })
    return snapshot(true)
  }
  function ownership(name) {
    const previous = remembered.get(name), p = parts(), nodes = p.body ? tree(p.body) : [], icons = [...(p.row?.querySelectorAll('svg') ?? [])]
    return { sameBlock: p.block === previous.block, sameRow: p.row === previous.row, sameBody: p.body === previous.body,
      sameSourceNodes: nodes.length === previous.nodes.length && nodes.every((node, index) => node === previous.nodes[index]),
      sameIcons: icons.length === previous.icons.length && icons.every((node, index) => node === previous.icons[index]),
      sourceTextUnchanged: p.body?.textContent === previous.snapshot.sourceText,
      sourceHTMLUnchanged: p.body?.innerHTML === previous.snapshot.sourceHTML,
      rowTextUnchanged: p.row?.textContent === previous.snapshot.nativeRowText,
      iconMarkupUnchanged: JSON.stringify(icons.map(svg => svg.outerHTML)) === JSON.stringify(previous.snapshot.icons.map(svg => svg.html)) }
  }
  function onClick(event) {
    const row = parts().row
    if (row && event.composedPath().includes(row)) clicks.push({ event, at: performance.now(), rowId: id(row), targetId: id(event.target) })
  }
  document.addEventListener('click', onClick, true)
  const observer = new MutationObserver(records => {
    if (!armed || stopped || armed.firstFrame) return
    const sample = armed, state = snapshot()
    if (sample.batches.length < 32) sample.batches.push({ at: state.at, mutations: records.slice(0, 12).map(record => ({
      type: record.type, targetId: id(record.target), attribute: record.attributeName,
      added: [...record.addedNodes].slice(0, 8).map(node => ({ id: id(node), name: node.nodeName })),
      removed: [...record.removedNodes].slice(0, 8).map(node => ({ id: id(node), name: node.nodeName })),
    })) })
    if (!sample.mutation && state.nativeOpen && state.sourceText === source) {
      sample.mutation = state
      // The native observer checkpoint and its microtasks run before the next native rAF.
      queueMicrotask(() => { if (!stopped) sample.microtask = snapshot() })
      sample.frameHandle = requestAnimationFrame(timestamp => {
        if (!stopped) sample.firstFrame = { timestamp, ...snapshot(true) }
      })
    }
    if (sample.mutation && state.overlayReady && sample.overlayObservedAt === null) sample.overlayObservedAt = state.at
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['aria-expanded', 'data-open', 'data-state', 'data-content-phase', 'data-ag-prism-thought-source', 'data-ag-prism-thought-rendered'] })
  window.__prismTranslationCacheAudit = {
    snapshot, remember, ownership,
    clicks: () => clicks.map(({ event, ...entry }) => ({ ...entry, trusted: event.isTrusted, prevented: event.defaultPrevented, button: event.button })),
    arm(name) {
      if (armed?.frameHandle) cancelAnimationFrame(armed.frameHandle)
      const before = snapshot()
      if (before.overlayPresent) throw new Error('A retained overlay cannot count as cache backfill')
      armed = { name, before, mutation: null, microtask: null, firstFrame: null, overlayObservedAt: null, batches: [] }
      samples.push(armed)
    },
    sample(name) {
      const sample = samples.find(entry => entry.name === name)
      if (!sample) return null
      const { frameHandle, ...result } = sample
      return result
    },
    stop() {
      stopped = true; observer.disconnect(); document.removeEventListener('click', onClick, true)
      if (armed?.frameHandle) cancelAnimationFrame(armed.frameHandle)
    },
  }
}

function counts() {
  const translations = rpc.filter(entry => entry.action === 'translate')
  return { totalRpc: rpc.length, translations: translations.length,
    targetTranslations: translations.filter(entry => entry.textSha256 === targetHash).length,
    byAction: Object.fromEntries([...new Set(rpc.map(entry => entry.action))].map(action => [action, rpc.filter(entry => entry.action === action).length])) }
}
async function record(name, detail) {
  checks.push(name); evidence[name] = { ...detail, rpc: counts() }
  await writeFile(join(output, 'progress.json'), JSON.stringify({ status: 'running', startedAt, checks, evidence, errors, rpc, blockedRequests }, null, 2))
  console.log(`[native-translation-cache] ${name}`)
}
const audit = (css = true) => page.evaluate(css => window.__prismTranslationCacheAudit.snapshot(css), css)
async function waitOverlay() {
  await page.waitForFunction(() => window.__prismTranslationCacheAudit.snapshot().overlayReady)
  await page.locator(`${contentSelector} [data-variant="think"] [data-testid="prism-thought-translated"]`).first().waitFor({ state: 'visible' })
  const state = await audit()
  assert.equal(state.css.bodyDisplay, 'none', 'Immersive mode hides the original only with a ready overlay')
  assert.equal(state.css.overlayHasLayout, true)
  return state
}
function sameNativeContent(actual, original) {
  assert.equal(actual.sourceText, original.sourceText, 'The original native thinking text must remain byte-for-byte unchanged')
  assert.equal(actual.sourceHTML, original.sourceHTML, 'Translation must not replace native markdown/text nodes')
  assert.equal(actual.nativeRowText, original.nativeRowText, 'The native disclosure label stays under Harness ownership')
  assert.deepEqual(actual.icons.map(svg => svg.html), original.icons.map(svg => svg.html), 'Native disclosure artwork stays intact')
}
async function verifyFrame(name, previous) {
  await page.waitForFunction(name => Boolean(window.__prismTranslationCacheAudit.sample(name)?.firstFrame), name, { timeout: 5000 })
  const sample = await page.evaluate(name => window.__prismTranslationCacheAudit.sample(name), name)
  evidence[`${name}/frame-observation`] = sample // Retain measurements even when an assertion below fails.
  assert.ok(sample.mutation, 'The real native thinking body must produce an observer checkpoint')
  assert.equal(sample.microtask?.overlayReady, true, 'Cached translation must be present in the observer microtask, before timers or rAF')
  assert.equal(sample.firstFrame.overlayReady, true, 'The first native animation frame must already contain the cached overlay')
  assert.ok(sample.overlayObservedAt !== null && sample.overlayObservedAt <= sample.firstFrame.at, 'Observe the real overlay mutation before the first frame')
  assert.notEqual(sample.firstFrame.overlayId, previous.overlayId, 'A retained overlay is not evidence of cache refill')
  return sample
}
const interrupt = () => {
  interrupted = true; failure ??= 'Translation acceptance interrupted'
  // Closing the owned page interrupts Playwright waits; finally still stops the owned browser/Host.
  if (page && !page.isClosed()) void page.close({ runBeforeUnload: false }).catch(() => {})
  else if (host && !hostEnded) host.kill()
}
process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt)

try {
  const url = await startHost()
  // Retain the owned process handle so a stuck browser close has a bounded force-stop path.
  browserServer = await chromium.launchServer({ headless: true, timeout: 15_000 })
  browser = await chromium.connect(browserServer.wsEndpoint(), { timeout: 10_000 })
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'no-preference' })
  context.setDefaultTimeout(8000); context.setDefaultNavigationTimeout(15_000)
  await context.route('**/*', async route => {
    const request = route.request(), target = new URL(request.url())
    const prompt = /\/api\/session\/prompt(?:\/|$)/.test(target.pathname)
    if (prompt || target.origin !== origin && !['about:', 'data:', 'blob:'].includes(target.protocol)) {
      blockedRequests.push({ kind: prompt ? 'prompt' : 'external', method: request.method(), url: sanitize(`${target.origin}${target.pathname}`) })
      await route.abort(); return
    }
    if (target.pathname !== '/prism-api/thought/rpc') { await route.continue(); return }
    const body = request.postDataJSON() ?? {}
    const entry = { at: new Date().toISOString(), phase, action: body.action ?? '(missing)', method: request.method(), fulfilled: false }
    rpc.push(entry)
    if (body.action === 'get-config') {
      // Browser-local flags isolate thinking from sidebar titles/tools without modifying service configuration.
      await route.fulfill({ json: { ok: true, revision: fixtureRevision, profiles: [], activeProfileId: '', translateTitles: false, translateToolSummaries: false } })
      entry.fulfilled = true; return
    }
    if (body.action === 'translate' && typeof body.text === 'string' && ['thought', 'title', 'toolSummary'].includes(body.kind)) {
      Object.assign(entry, { kind: body.kind, mode: body.mode, targetLang: body.targetLang, textLength: body.text.length, textSha256: digest(body.text) })
      const refreshing = phase === 'revision-refresh'
      if (refreshing) await refreshGate
      await route.fulfill({ json: { ok: true, translatedText: translated(body.text) + (refreshing ? '（新配置）' : ''), engine: 'machine' } })
      entry.fulfilled = true; return
    }
    blockedRequests.push({ kind: 'unexpected-thought-action', action: entry.action, method: request.method(), url: target.pathname })
    await route.abort() // Never forward a probe, model test, config write or translation to the real provider.
  })
  await context.routeWebSocket(/.*/, socket => {
    const target = new URL(socket.url())
    if (target.origin === origin.replace('http:', 'ws:')) { socket.connectToServer(); return }
    blockedRequests.push({ kind: 'external-websocket', url: sanitize(`${target.origin}${target.pathname}`) })
    socket.close()
  })
  page = await context.newPage()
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
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate', { timeout: 8000 }), action(),
    ])
    assert.equal(response.status(), 200)
    assert.equal(await bounded('Settings mutation response', 5000, () => response.finished()), null)
  }
  async function exportSettings() {
    await settings('config'); await dialog.locator('[data-prism-export]').click()
    const payload = JSON.parse(await dialog.locator('textarea').inputValue())
    delete payload.thought; delete payload.nativeAppearance
    assert.ok(payload.settings, 'Export the real persisted Prism settings')
    return payload
  }
  async function importSettings(payload, notice = true) {
    await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(payload))
    await saved(() => dialog.locator('[data-prism-import]').click())
    if (notice) await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
    await closeSettings()
  }
  async function setTranslation(value) {
    await settings()
    const control = dialog.locator(`[data-prism-setting="thoughtTranslate"][data-prism-setting-value="${value}"]`)
    if (await control.getAttribute('aria-pressed') !== 'true') await saved(() => control.click())
    await page.waitForFunction(value => document.querySelector(`[data-prism-setting="thoughtTranslate"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', value)
    await closeSettings()
  }
  const original = await exportSettings()
  await writeFile(join(output, 'settings-before.json'), JSON.stringify(original, null, 2))
  restoreSettings = async () => {
    await importSettings(original, false)
    const restored = await exportSettings()
    assert.deepEqual(restored.settings, original.settings, 'Restore settings through the actual native form and verify the exported values')
    await closeSettings(); cleanup.settingsRestored = true
  }
  await importSettings({ ...original, settings: { ...original.settings,
    enabled: true, language: 'zh-CN', lang: 'zh-CN', customCss: 'off', mascot: 'off', seasonalTouches: false,
    sidebarStudio: 'off', projectPartitions: 'off', sidebarNavFold: 'off', homeLayout: 'classic',
    promptEnhancer: 'off', contextGuard: 'off', hostPerf: 'off', autoUpdate: 'off',
    thoughtTranslate: 'off', thoughtTrigger: 'expand', thoughtView: 'immersive',
  } })
  const configured = await exportSettings()
  const verifiedSettings = {}
  for (const [field, value] of Object.entries({ enabled: true, language: 'zh-CN', sidebarStudio: 'off', projectPartitions: 'off',
    sidebarNavFold: 'off', thoughtTranslate: 'off', thoughtTrigger: 'expand', thoughtView: 'immersive' })) {
    assert.equal(configured.settings[field], value, `The native form must persist ${field}`)
    verifiedSettings[field] = configured.settings[field]
  }
  await closeSettings()
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-prism-thought-view'))
  await revealDemonstrationChats(page)
  const row = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first()
  const key = await row.getAttribute('data-row-key')
  assert.ok(key?.startsWith('session:'), 'Seed the saved RC8 chat with a real thinking process before running this suite')
  const sessionId = key.slice(8)
  async function openSession() {
    await row.click()
    await page.waitForFunction(({ selector, sessionId }) => [...document.querySelectorAll(selector)].some(el =>
      el.getAttribute('data-conversation-session') === sessionId && el.querySelector('[data-chat-flow]')), { selector: contentSelector, sessionId })
  }
  const content = page.locator(`${contentSelector}[data-conversation-session="${sessionId}"]`)
  const thought = () => content.locator('[data-variant="think"]').first()
  const disclosure = () => thought().locator('[data-disclosure-row]').first()
  async function showThinking() {
    if (!await disclosure().isVisible()) {
      const activity = content.locator('[data-process-activity="thinking"]').first()
      if (!await activity.isVisible()) await content.locator('[data-turn-process]').first().click()
      await activity.waitFor({ state: 'visible' }); await activity.click()
    }
    await disclosure().waitFor({ state: 'visible' })
    const state = await thought().evaluate((block, bodySelector) => {
      const row = block.querySelector('[data-disclosure-row]'), openOwner = row?.closest('[data-open]')
      return { collapsed: block.getAttribute('aria-expanded') === 'false' || block.getAttribute('data-state') === 'collapsed'
          || row?.getAttribute('aria-expanded') === 'false' || openOwner?.getAttribute('data-open') === 'false',
        body: Boolean(block.querySelector(bodySelector)) }
    }, bodySelector)
    if (state.collapsed || !state.body) await disclosure().click()
    await thought().locator(bodySelector).first().waitFor({ state: 'attached' })
  }
  await openSession(); await showThinking()
  const source = await thought().locator(bodySelector).first().textContent()
  assert.ok(source?.trim(), 'The fixture must contain persisted native thinking text; do not synthesize a browser body')
  targetHash = digest(source)
  await page.evaluate(observeNativeThinking, { contentSelector, bodySelector, sessionId, source, expected: translated(source) })
  async function toggle(open) {
    await disclosure().click()
    await page.waitForFunction(open => window.__prismTranslationCacheAudit.snapshot().nativeOpen === open, open)
    return audit()
  }
  await toggle(false); await toggle(true)
  const baselineClicks = await page.evaluate(() => window.__prismTranslationCacheAudit.clicks())
  assert.equal(baselineClicks.length, 2)
  assert.ok(baselineClicks.every(click => click.trusted && click.button === 0))
  const baseline = await page.evaluate(() => window.__prismTranslationCacheAudit.remember('off'))
  assert.ok(baseline.icons.length > 0, 'Use the actual native thinking disclosure with its original SVG artwork')
  assert.equal(baseline.overlayPresent, false); assert.equal(baseline.css.bodyHasLayout, true)
  const coldBefore = counts()
  phase = 'acceptance'
  await record('fixture/current-build-native-RC8-and-original-ownership', { sessionId, sourceSha256: targetHash, sourceLength: source.length,
    navigation: { helper: 'fixtures/native-navigation.mjs', verifiedSettings }, baseline, baselineClicks })

  await setTranslation('machine')
  const cold = await waitOverlay(), coldOwnership = await page.evaluate(() => window.__prismTranslationCacheAudit.ownership('off'))
  sameNativeContent(cold, baseline)
  assert.ok(Object.values(coldOwnership).every(value => value === true), 'Enabling translation must preserve every native source/icon/row node')
  assert.equal(counts().targetTranslations - coldBefore.targetTranslations, 1, 'The first expanded thinking body warms exactly one client cache entry')
  const warmCount = counts().translations
  await record('translation/cold-disclosure-warms-one-entry', { cold, coldOwnership })

  const collapsed = await toggle(false)
  const observeDisclosure = !collapsed.overlayPresent
  if (observeDisclosure) await page.evaluate(() => window.__prismTranslationCacheAudit.arm('disclosure-cache'))
  await toggle(true)
  const reopened = await waitOverlay()
  sameNativeContent(reopened, baseline)
  const disclosureFrame = observeDisclosure ? await verifyFrame('disclosure-cache', cold) : null
  await page.waitForTimeout(180) // Cross the real 50ms fallback scan and allow duplicate RPCs to surface.
  assert.equal(counts().translations, warmCount, 'Reopening the native disclosure must not repeat translation RPCs')
  const clicks = await page.evaluate(() => window.__prismTranslationCacheAudit.clicks())
  const translatedClicks = clicks.slice(baselineClicks.length)
  assert.equal(translatedClicks.length, 2)
  assert.ok(translatedClicks.every(click => click.trusted && click.button === 0))
  assert.deepEqual(translatedClicks.map(click => click.prevented), baselineClicks.map(click => click.prevented), 'Native click cancellation/ownership must match translation-off behavior')
  await record('cache/disclosure-reopens-with-native-click-ownership-and-no-RPC', { collapsed, reopened, translatedClicks, disclosureFrame,
    retainedOverlay: !observeDisclosure, note: observeDisclosure ? 'Observed real disclosure hydration.' : 'Native disclosure retained its overlay; route remount below supplies the cache-backfill proof.' })

  const beforeRoute = await page.evaluate(() => window.__prismTranslationCacheAudit.remember('before-route'))
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.waitForFunction(({ selector, sessionId }) => ![...document.querySelectorAll(selector)].some(el =>
    el.getAttribute('data-conversation-session') === sessionId), { selector: contentSelector, sessionId })
  const away = await audit()
  assert.equal(away.overlayPresent, false)
  await page.evaluate(() => window.__prismTranslationCacheAudit.arm('route-cache'))
  await openSession(); await showThinking()
  const returned = await waitOverlay(), routeFrame = await verifyFrame('route-cache', beforeRoute)
  assert.notEqual(returned.bodyId, beforeRoute.bodyId, 'The native route must really remount the thinking body to exercise cache refill')
  sameNativeContent(returned, baseline)
  await page.waitForTimeout(180)
  assert.equal(counts().translations, warmCount, 'Leaving and returning to the native conversation must reuse the warm client cache')
  await page.screenshot({ path: join(output, 'cache-warm-native-thinking.png'), timeout: 3000 })
  await record('cache/native-route-remount-backfills-in-microtask-before-first-frame', { beforeRoute, away, returned, routeFrame })

  await page.evaluate(() => window.__prismTranslationCacheAudit.remember('before-disable'))
  await setTranslation('off')
  await page.waitForFunction(() => !document.querySelector('[data-testid="prism-thought-translated"], [data-ag-prism-thought-source], [data-ag-prism-thought-rendered]')
    && !document.documentElement.hasAttribute('data-ag-prism-thought-view'))
  const disabled = await audit(), disabledOwnership = await page.evaluate(() => window.__prismTranslationCacheAudit.ownership('before-disable'))
  sameNativeContent(disabled, baseline)
  assert.equal(disabled.overlayPresent, false); assert.equal(disabled.css.bodyHasLayout, true); assert.notEqual(disabled.css.bodyDisplay, 'none')
  assert.ok(Object.values(disabledOwnership).every(value => value === true), 'Disable restores the same original native body/row/icons')
  const offClickStart = (await page.evaluate(() => window.__prismTranslationCacheAudit.clicks())).length
  await toggle(false); await toggle(true)
  await page.waitForTimeout(180)
  assert.equal(counts().translations, warmCount, 'Translation-off native clicks must not send translation RPCs')
  const offClicks = (await page.evaluate(() => window.__prismTranslationCacheAudit.clicks())).slice(offClickStart)
  assert.equal(offClicks.length, 2)
  assert.ok(offClicks.every(click => click.trusted && click.button === 0))
  assert.deepEqual(offClicks.map(click => click.prevented), baselineClicks.map(click => click.prevented))
  await page.screenshot({ path: join(output, 'translation-off-original-thinking.png'), timeout: 3000 })
  await record('lifecycle/off-removes-overlays-and-restores-original-native-content', { disabled, disabledOwnership,
    offReopened: await audit(), offClicks })

  await page.evaluate(() => window.__prismTranslationCacheAudit.remember('before-reenable'))
  await setTranslation('machine')
  const reenabled = await waitOverlay(), reenabledOwnership = await page.evaluate(() => window.__prismTranslationCacheAudit.ownership('before-reenable'))
  sameNativeContent(reenabled, baseline)
  assert.ok(Object.values(reenabledOwnership).every(value => value === true))
  await page.waitForTimeout(180)
  assert.equal(counts().translations, warmCount + 1, 'Re-enable clears the disabled cache and warms exactly once')
  assert.equal(counts().targetTranslations, coldBefore.targetTranslations + 2)
  await page.evaluate(() => window.__prismTranslationCacheAudit.remember('before-revision'))
  phase = 'revision-refresh'
  fixtureRevision = 'translation-cache-new-profile'
  refreshGate = new Promise(resolve => { releaseRefresh = resolve })
  const previousTranslations = counts().targetTranslations
  await page.evaluate(revision => window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', { detail: { revision } })), fixtureRevision)
  await bounded('Revision must request a new translation', 5000, async () => {
    while (counts().targetTranslations === previousTranslations) await page.waitForTimeout(25)
  })
  const pendingRefresh = await audit()
  assert.equal(pendingRefresh.overlayId, reenabled.overlayId)
  assert.equal(pendingRefresh.overlayText, reenabled.overlayText)
  assert.equal(pendingRefresh.css.bodyDisplay, 'none')
  releaseRefresh()
  await page.waitForFunction(() => window.__prismTranslationCacheAudit.snapshot().overlayText?.endsWith('（新配置）'))
  const refreshed = await audit()
  assert.equal(refreshed.overlayId, reenabled.overlayId)
  assert.equal(refreshed.css.bodyDisplay, 'none')
  assert.ok(Object.values(await page.evaluate(() => window.__prismTranslationCacheAudit.ownership('before-revision'))).every(value => value === true))
  assert.equal(counts().targetTranslations, previousTranslations + 1)
  await record('revision/retains-readable-overlay-during-delayed-replacement-and-reuses-native-nodes', { pendingRefresh, refreshed })
  acceptanceRpc = counts()
  await record('lifecycle/re-enable-warms-again-without-replacing-native-nodes', { reenabled, reenabledOwnership, acceptanceRpc })
  assert.deepEqual(errors, [])
  assert.ok(!rpc.some(entry => entry.phase === 'acceptance' && entry.action === 'translate' && (entry.kind !== 'thought' || entry.mode !== 'machine' || entry.targetLang !== 'zh-CN')),
    'The browser-local config must keep unrelated title/tool translation out of this test')
  assert.ok(!blockedRequests.some(entry => ['prompt', 'unexpected-thought-action'].includes(entry.kind)), 'No prompt or model/config probe may be attempted')
  assert.doesNotMatch(logs, /entry did not activate|entries did not activate|EADDRINUSE/, 'The owned isolated Host must activate the installed current package')
} catch (error) {
  failure ??= sanitize(error.stack ?? error)
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, 'failure.png'), timeout: 3000 }).catch(() => {})
    evidence.failureAudit = await bounded('Failure DOM snapshot', 2000, () => audit()).catch(() => undefined)
    evidence.failureFrames = await bounded('Failure frame samples', 2000, () => page.evaluate(() =>
      ['disclosure-cache', 'route-cache'].map(name => window.__prismTranslationCacheAudit?.sample(name)))).catch(() => undefined)
  }
} finally {
  releaseRefresh?.()
  phase = 'cleanup'; clearTimeout(startupTimer)
  const attempt = async (name, ms, action) => {
    try { await bounded(name, ms, action) }
    catch (error) { cleanup[name] = sanitize(String(error)); failure ??= `Cleanup failed (${name}): ${sanitize(String(error))}` }
  }
  if (page && !page.isClosed()) {
    await attempt('observerStopError', 2000, () => page.evaluate(() => window.__prismTranslationCacheAudit?.stop()))
    if (restoreSettings) await attempt('settingsRestoreError', 15_000, restoreSettings)
  } else if (restoreSettings) {
    cleanup.settingsRestored = false
    failure ??= 'The page closed before settings restoration; settings-before.json contains the recovery import'
  }
  // Close immediately after the restoration budget; a timed-out UI operation cannot continue mutating afterward.
  await attempt('browserCloseError', 5000, async () => { await browserServer?.close(); cleanup.browserClosed = true })
  if (cleanup.browserCloseError && browserServer) {
    await attempt('browserKillError', 3000, () => browserServer.kill())
    if (cleanup.browserKillError) browserServer.process()?.kill('SIGKILL')
    cleanup.browserForced = true
  }
  await attempt('hostStopError', 9000, stopHost)
  process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt)
  if (errors.length) failure ??= `Native page errors: ${errors.join('; ')}`
  if (blockedRequests.some(entry => ['prompt', 'unexpected-thought-action'].includes(entry.kind))) failure ??= 'A prompt or unexpected thought action was attempted and blocked'
  if (rpc.some(entry => !entry.fulfilled)) failure ??= 'A thought RPC did not finish with the deterministic browser response'
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
  const result = { status: failure ? 'failed' : 'passed', startedAt, finishedAt: new Date().toISOString(), checks, evidence,
    rpcCounts: counts(), acceptanceRpc, rpc, errors, blockedRequests, cleanup,
    scope: 'Owned Harness web Host 5195, byte-verified installed JS, saved synthetic RC8 thinking. Real native disclosure/route clicks and unchanged source/icon nodes. Native MutationObserver, queueMicrotask and first requestAnimationFrame evidence; no injected controller, replacement DOM, mocked clock, model service or prompt. Browser-local translate/get-config replies; title/tool summaries disabled only in the browser. No claim about real translation-provider quality or OS paint timing.',
    ...(failure ? { failure } : {}) }
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2))
  if (failure) await writeFile(join(output, 'failure.json'), JSON.stringify(result, null, 2))
}
if (failure) throw new Error(failure)
console.log(JSON.stringify({ checks, rpcCounts: counts(), acceptanceRpc, errors, cleanup, output }, null, 2))
