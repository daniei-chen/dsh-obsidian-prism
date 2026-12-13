/**
 * Installed, read-only storage and native sidebar ownership acceptance. Owns only Host 5195.
 * $env:PRISM_BOUNDARIES_TEST_HOME='.artifacts/upstream-audit/native-home'
 * node tests/native-boundaries.mjs
 * Optional PRISM_BOUNDARIES_OUTPUT (or PRISM_PROBE_OUTPUT): .artifacts/native-boundaries.
 * Never run alongside host-perf/Studio/chat-tools/beta10 or another owner of this profile.
 * No model service, prompt, browser-plugin installation, log read/decompression or log write.
 * --preflight-only checks installed bytes and the independent file inventory without starting Host.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const origin = 'http://127.0.0.1:5195'
const quietMs = 31_500 // Exceeds the service's 30-second TTL; no accelerated page clock.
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
assert.ok(process.env.PRISM_BOUNDARIES_TEST_HOME, 'Set PRISM_BOUNDARIES_TEST_HOME to .artifacts/upstream-audit/native-home; never use the daily application')
const home = await realpath(confined(process.env.PRISM_BOUNDARIES_TEST_HOME)); confined(home)
const sessionsRoot = await realpath(join(home, 'sessions'))
assert.ok(within(home, sessionsRoot), 'The session root must remain inside the synthetic home')
const output = confined(process.env.PRISM_BOUNDARIES_OUTPUT ?? process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-boundaries')
await mkdir(output, { recursive: true })
const outputReal = await realpath(output); confined(outputReal)
assert.ok(!within(home, outputReal) && !within(outputReal, home), 'Keep output and the synthetic profile separate')

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const installedBytes = []
const builtFiles = (await readdir('lib')).filter(name => name.endsWith('.js')).sort()
for (const name of ['client.js', 'index.js', 'client.adaptation.js']) assert.ok(builtFiles.includes(name), `Build ${name} first`)
for (const name of builtFiles) {
  const file = `lib/${name}`, built = await readFile(file), actual = await readFile(join(installed, file))
  assert.equal(actual.length, built.length, `Install the current build: ${file}`)
  assert.equal(digest(actual), digest(built), `Install the current build: ${file}`)
  installedBytes.push({ file, bytes: built.length, sha256: digest(built) })
}
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providerUrls = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providerUrls.length && providerUrls.every(url => url.origin === 'http://127.0.0.1:5192'),
  'Only the existing synthetic local 5192 provider is permitted; this runner never starts a model service')

/** Independent copy of the documented on-disk naming grammar, not the plugin's aggregation. */
function generation(name) {
  const match = /^session(?:\.v([1-9][0-9]*))?\.jsonl(\.zstd)?$/.exec(name)
  if (!match) return undefined
  const version = Number(match[1] ?? 0)
  return Number.isSafeInteger(version) ? { name, version, compression: match[2] ? 'zstd' : 'none' } : undefined
}
function encodeId(id) {
  if (id === '.') return '~002E'
  if (id === '..') return '~002E~002E'
  let result = ''
  for (let index = 0; index < id.length; index++) {
    const character = id[index]
    result += /^[A-Za-z0-9._-]$/.test(character) ? character : `~${id.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0')}`
  }
  return result
}
function decodeId(segment) {
  const id = segment.replace(/~([0-9A-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
  assert.ok(id && encodeId(id) === segment, 'Session directories must use canonical native ID encoding')
  return id
}

/** Enumerate only root/project/session/canonical-file metadata. Never read a log or a header. */
async function diskInventory() {
  const files = new Map(), encodings = new Set()
  let ignoredGenerations = 0, visited = 0
  const projects = await readdir(sessionsRoot, { withFileTypes: true })
  assert.ok(projects.length <= 512, 'Use the bounded synthetic corpus')
  for (const project of projects) {
    assert.ok(!project.isSymbolicLink(), 'Synthetic session projects must not be symlinks')
    if (!project.isDirectory()) continue
    const projectPath = join(sessionsRoot, project.name)
    assert.ok(within(sessionsRoot, await realpath(projectPath)), 'Project directory escaped the session root')
    for (const session of await readdir(projectPath, { withFileTypes: true })) {
      assert.ok(!session.isSymbolicLink(), 'Synthetic session directories must not be symlinks')
      if (!session.isDirectory()) continue
      assert.ok(++visited <= 5_000, 'Use fewer than 5,001 synthetic session directories for an exact comparison')
      const directory = join(projectPath, session.name)
      assert.ok(within(sessionsRoot, await realpath(directory)), 'Session directory escaped the session root')
      const candidates = []
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const candidate = generation(entry.name)
        if (!candidate) continue
        assert.ok(entry.isFile() && !entry.isSymbolicLink(), 'A canonical session artifact must be a regular file')
        candidates.push(candidate); encodings.add(candidate.compression)
      }
      if (!candidates.length) continue // Pending/unmaterialized sessions do not imply a zero-byte file.
      assert.ok(encodings.size === 1, 'The native JSONL backend refuses mixed physical encodings')
      candidates.sort((left, right) => right.version - left.version)
      const selected = candidates[0], id = decodeId(session.name)
      assert.ok(!files.has(id), 'Duplicate session IDs across project directories are invalid')
      const path = join(directory, selected.name)
      assert.ok(within(sessionsRoot, await realpath(path)), 'Selected artifact escaped the session root')
      const identity = await stat(path, { bigint: true })
      assert.ok(identity.size >= 0n && identity.size <= BigInt(Number.MAX_SAFE_INTEGER), 'Fixture file size must be a safe integer')
      files.set(id, { id, bytes: Number(identity.size), version: selected.version, compression: selected.compression,
        identity: `${identity.dev}:${identity.ino}:${identity.size}:${identity.mtimeNs}:${identity.ctimeNs}` })
      ignoredGenerations += candidates.length - 1
    }
  }
  assert.ok(files.size > 0, 'Populate the synthetic profile with real session files first')
  return { files, ignoredGenerations }
}

function unchanged(before, after) {
  assert.deepEqual([...after.files.keys()].sort(), [...before.files.keys()].sort(), 'Storage inspection must not create/remove session files')
  for (const [id, file] of before.files) assert.equal(after.files.get(id)?.identity, file.identity, `Session file changed during the read-only sample: ${id}`)
}

function noPrivateFields(value) {
  if (!value || typeof value !== 'object') return
  for (const [key, nested] of Object.entries(value)) {
    assert.ok(!/^(?:cwd|location|headers?|events?|messages?|content|path)$/i.test(key), `Storage JSON must not expose ${key}`)
    noPrivateFields(nested)
  }
}

/** Sum actual selected-file stats with BigInt; do not import shared/service calculations. */
function verifyStorage(result, inventory) {
  noPrivateFields(result)
  assert.equal(result?.ok, true, 'The real authenticated storage GET must succeed')
  assert.deepEqual(Object.keys(result).sort(), ['cached', 'ok', 'snapshot'])
  const sample = result.snapshot
  assert.deepEqual(Object.keys(sample).sort(), ['scope', 'sampledAt', 'expiresAt', 'sessions', 'knownCount', 'unknownCount', 'knownBytes',
    'maxBytes', 'overflow', 'listedCount', 'scannedCount', 'duplicateCount', 'invalidCount', 'statCount', 'truncated'].sort())
  assert.equal(sample.scope, 'current-profile-current-session-files')
  assert.equal(sample.truncated, false); assert.equal(sample.invalidCount, 0); assert.equal(sample.duplicateCount, 0)
  assert.equal(sample.scannedCount, sample.listedCount)
  assert.ok(Number.isSafeInteger(sample.sampledAt) && sample.sampledAt > 0)
  assert.ok(sample.expiresAt >= sample.sampledAt && sample.expiresAt - sample.sampledAt <= 30_000)
  const seen = new Set()
  let unknown = 0, total = 0n, maximum = null
  for (const session of sample.sessions) {
    assert.deepEqual(Object.keys(session).sort(), ['bytes', 'id'])
    assert.equal(typeof session.id, 'string'); assert.ok(!seen.has(session.id), 'A session must be counted once')
    seen.add(session.id)
    const disk = inventory.files.get(session.id)
    if (disk) {
      assert.equal(session.bytes, disk.bytes, `Real JSONL selected-file stat differs: ${session.id}`)
      total += BigInt(disk.bytes)
      maximum = maximum === null ? disk.bytes : Math.max(maximum, disk.bytes)
    } else {
      assert.equal(session.bytes, null, 'A listed session without a materialized file must remain unknown')
      unknown++
    }
  }
  for (const id of inventory.files.keys()) assert.ok(seen.has(id), `A materialized fixture session is missing from storage GET: ${id}`)
  assert.ok(total <= BigInt(Number.MAX_SAFE_INTEGER), 'Use a safe-size fixture for exact UI comparison')
  assert.equal(sample.knownBytes, Number(total)); assert.equal(sample.maxBytes, maximum)
  assert.equal(sample.knownCount, inventory.files.size); assert.equal(sample.unknownCount, unknown)
  assert.equal(sample.sessions.length, sample.knownCount + sample.unknownCount)
  assert.equal(sample.overflow, false)
  return { knownBytes: Number(total), maxBytes: maximum, knownCount: inventory.files.size, unknownCount: unknown,
    ignoredGenerations: inventory.ignoredGenerations, sessions: sample.sessions.map(({ id, bytes }) => ({ id, bytes })) }
}

const preflight = await diskInventory()
if (process.argv.includes('--preflight-only')) {
  console.log(JSON.stringify({ status: 'preflight-passed', installedFiles: installedBytes.length,
    selectedSessionFiles: preflight.files.size, ignoredGenerations: preflight.ignoredGenerations, hostStarted: false }, null, 2))
} else {
  await run()
}

async function run() {
  const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]').replaceAll(home, '[synthetic-home]')
  const checks = [], evidence = { installedBytes }, errors = [], blockedRequests = [], storageRequests = [], cleanup = {}
  let host, hostClosed, hostEnded = false, startupTimer, logs = '', browser, context, page, failure
  let restoreSettings, cleanupTabs, dialog, rightSession, original, baselineIds, selectedSessionId
  const createdTabs = new Set()
  const interrupt = () => { host?.kill(); void browser?.close() }
  process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt)

  async function record(name, detail) {
    checks.push(name); evidence[name] = detail
    await writeFile(join(output, 'progress.json'), JSON.stringify({ checks, evidence, errors, blockedRequests }, null, 2))
    console.log(`[native-boundaries] ${name}`)
  }
  async function startHost() {
    // Bind-and-release verifies exclusivity; do not attach to or kill another owner's Host.
    const probe = createServer()
    try {
      await new Promise((fulfill, reject) => {
        probe.once('error', reject)
        probe.listen({ host: '127.0.0.1', port: 5195, exclusive: true }, fulfill)
      })
    } finally {
      if (probe.listening) await new Promise((fulfill, reject) => probe.close(error => error ? reject(error) : fulfill()))
    }
    host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
      '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
      'web', '--no-open', '--port', '5195',
    ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    hostClosed = new Promise(fulfill => host.once('close', (code, signal) => { hostEnded = true; fulfill({ code, signal }) }))
    return new Promise((fulfill, reject) => {
      let boot = ''
      startupTimer = setTimeout(() => reject(new Error('Isolated boundaries Host startup timed out')), 30_000)
      const receive = chunk => {
        const text = chunk.toString(); logs = (logs + text).slice(-2 * 1024 * 1024); boot += text
        const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
        if (!match) return
        const url = new URL(match[0]); assert.equal(url.origin, origin)
        clearTimeout(startupTimer); fulfill(url.href)
      }
      host.stdout.on('data', receive); host.stderr.on('data', receive)
      host.once('error', reject)
      host.once('exit', code => reject(new Error(`Isolated boundaries Host exited before ready (${code})`)))
    })
  }
  async function stopHost() {
    clearTimeout(startupTimer)
    if (!host) return
    if (!hostEnded) host.kill()
    let timeout
    try {
      cleanup.hostExit = await Promise.race([hostClosed, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('The owned boundaries Host did not stop within 15 seconds')), 15_000)
      })])
    } finally { clearTimeout(timeout) }
  }
  async function settings(tab = 'workspace') {
    if (!await dialog.isVisible()) {
      const account = page.getByRole('button', { name: /^(账号菜单|Account menu)$/ })
      const opener = page.locator('[data-sidebar-opener]:visible').first()
      if (!await account.isVisible() && await opener.isVisible()) await opener.click()
      await account.click()
      await page.getByRole('menuitem', { name: /^(设置|Settings)$/ }).click()
    }
    await dialog.getByRole('button', { name: /^(Prism 主题|Prism Theme)$/ }).click()
    await dialog.locator(`[data-prism-tab="${tab}"]`).click()
  }
  async function closeSettings() { await dialog.getByRole('button', { name: /^(关闭|Close)$/ }).first().click() }
  async function saved(action, key) {
    const [response] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate'
        && (!key || response.request().postData()?.includes(`"${key}"`))), action(),
    ])
    assert.equal(response.status(), 200, 'The native settings form must accept the edit'); await response.finished()
  }
  async function exportSettings() {
    await settings('config'); await dialog.locator('[data-prism-export]').click()
    const value = JSON.parse(await dialog.locator('textarea').inputValue())
    delete value.thought; delete value.nativeAppearance // No credentials or appearance writes in this test.
    return value
  }
  async function importSettings(value) {
    await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(value))
    await dialog.locator('[data-prism-import]').click()
    await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
    const confirmed = (await exportSettings()).settings
    for (const key of ['enabled', 'language', 'storageGuard', 'sidePanelVerticalTabs', 'sidePanelHoverExpand', 'nativeSidebarGuide', 'hiddenDockTabs', 'sidebarStudio', 'projectPartitions']) {
      assert.deepEqual(confirmed[key], value.settings[key], `Native import applied ${key}`)
    }
  }
  async function set(field, value) {
    const segmented = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)
    if (await segmented.count()) {
      if (await segmented.getAttribute('aria-pressed') !== 'true') await saved(() => segmented.click(), field)
      await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { field, value })
    } else {
      const name = field === 'storageGuard' ? /日志大小|日志存储|Read-only log sizes|Session log/ : /侧栏.*标签|侧边.*标签|Sidebar.*tab|Vertical.*tab/i
      const checkbox = dialog.getByRole('checkbox', { name })
      if (await checkbox.isChecked() !== (value === 'on')) await saved(() => checkbox.setChecked(value === 'on'), field)
      assert.equal(await checkbox.isChecked(), value === 'on')
    }
  }
  const storageResponse = () => page.waitForResponse(response => new URL(response.url()).pathname === '/prism-api/storage'
    && response.request().method() === 'GET')
  async function noStorage(ms, description) {
    const before = storageRequests.length
    await page.waitForTimeout(ms)
    assert.equal(storageRequests.length, before, description)
    return { elapsedMs: ms, requestsBefore: before, requestsAfter: storageRequests.length }
  }
  async function nativeTabs() {
    return rightSession.locator('[data-dockkit-strip] [role="tab"]').evaluateAll(tabs => tabs.map(tab => {
      const title = tab.querySelector('[data-sidebar-right-tab]')
      return { id: title?.getAttribute('data-sidebar-right-tab') ?? tab.getAttribute('data-dockkit-tab'),
        occurrence: title?.getAttribute('data-sidebar-right-occurrence'), selected: tab.getAttribute('aria-selected') === 'true' }
    }))
  }
  async function trackTabs() {
    const tabs = await nativeTabs()
    assert.ok(tabs.every(tab => tab.id), 'Native tab IDs must be observable through the shipped title metadata')
    if (baselineIds) for (const tab of tabs) if (!baselineIds.has(tab.id)) createdTabs.add(tab.id)
    return tabs
  }
  const nativeTab = id => rightSession.locator('[data-dockkit-strip] [role="tab"]').filter({ has: page.locator(`[data-sidebar-right-tab="${id}"]`) })
  async function ensureExpanded() {
    const expand = page.locator('[data-sidebar-right-expand]')
    if (await expand.isVisible()) await expand.click()
  }
  async function guide() {
    await ensureExpanded()
    const guide = rightSession.locator('[data-prism-native-guide]:visible').first()
    if (!await guide.isVisible()) {
      const existing = rightSession.getByRole('tab', { name: /开始|Start|新标签页|New tab/ }).first()
      if (await existing.count()) await existing.click()
      else await rightSession.getByRole('button', { name: '新标签页', exact: true }).first().click()
    }
    await guide.waitFor(); await trackTabs()
    const more = guide.getByRole('button', { name: '更多工具', exact: true })
    if (await more.isVisible() && await more.getAttribute('aria-expanded') !== 'true') await more.click()
    return guide
  }
  async function management(guide) {
    const details = guide.locator('[data-prism-guide-management]')
    await details.waitFor()
    if (!await details.evaluate(element => element.open)) await details.locator('summary').click()
    return details
  }
  const entryCheckbox = (details, identity) => details.locator('li').filter({ has: page.getByText(identity, { exact: true }) }).getByRole('checkbox')
  async function navigate(id, keyboard = false) {
    await page.locator('[data-prism-native-sidebar-toggle]').click()
    const panel = page.locator('[data-prism-native-sidebar]')
    await panel.waitFor()
    assert.equal(await panel.getAttribute('data-session-id'), selectedSessionId)
    if (keyboard) {
      await page.keyboard.press('Home')
      const ids = await panel.locator('[data-prism-native-tab]').evaluateAll(rows => rows.map(row => row.getAttribute('data-prism-native-tab')))
      const index = ids.indexOf(id); assert.ok(index >= 0)
      for (let step = 0; step < index; step++) await page.keyboard.press('ArrowDown')
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-prism-native-tab')), id)
      await page.keyboard.press('Enter')
    } else await panel.locator(`[data-prism-native-tab="${id}"]`).click()
    await panel.waitFor({ state: 'detached' })
    await page.waitForFunction(id => [...document.querySelectorAll('[data-sidebar-right-session]:not([hidden]) [data-dockkit-strip] [role="tab"][aria-selected="true"] [data-sidebar-right-tab]')]
      .some(element => element.getAttribute('data-sidebar-right-tab') === id), id)
  }
  async function bounds(locator) {
    return locator.evaluate(element => {
      const rect = element.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: element.clientWidth,
        scrollWidth: element.scrollWidth, viewport: innerWidth, viewportHeight: innerHeight }
    })
  }
  function assertBounds(value, description, vertical = false) {
    assert.ok(value.left >= -1 && value.right <= value.viewport + 1, `${description} must fit the viewport`)
    assert.ok(value.scrollWidth <= value.width + 1, `${description} must not overflow horizontally`)
    if (vertical) assert.ok(value.top >= 0 && value.bottom <= value.viewportHeight + 1, `${description} must fit vertically`)
  }

  try {
    const url = await startHost()
    browser = await chromium.launch({ headless: true, timeout: 30_000 })
    console.log(`[native-boundaries] headless Chromium ${browser.version()} launched`)
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', serviceWorkers: 'block' })
    await context.route('**/*', async route => {
      const request = route.request(), target = new URL(request.url())
      const prompt = /\/api\/session\/prompt(?:\/|$)/.test(target.pathname)
      if (prompt || target.origin !== origin && !['about:', 'data:', 'blob:'].includes(target.protocol)) {
        blockedRequests.push({ kind: prompt ? 'prompt' : 'external', method: request.method(), url: sanitize(`${target.origin}${target.pathname}`) })
        await route.abort(); return
      }
      await route.continue()
    })
    page = await context.newPage(); page.setDefaultTimeout(15_000)
    page.on('pageerror', error => errors.push(sanitize(error.message)))
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname === '/prism-api/storage') storageRequests.push({ method: request.method(), refresh: url.searchParams.get('refresh') === '1' })
    })
    console.log('[native-boundaries] loading isolated client')
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }); await page.locator('[data-sidebar-root]').waitFor()
    console.log('[native-boundaries] sidebar mounted')
    dialog = page.getByRole('dialog', { name: /^(设置|Settings)$/ })
    original = await exportSettings()
    restoreSettings = async () => {
      await importSettings(original)
      assert.deepEqual((await exportSettings()).settings, original.settings, 'Restore the original synthetic preferences through the native form')
      await closeSettings(); cleanup.settingsRestored = true
    }
    await importSettings({ ...original, settings: { ...original.settings, enabled: true, language: 'zh-CN',
      storageGuard: 'off', sidePanelVerticalTabs: 'off', sidePanelHoverExpand: 'off', nativeSidebarGuide: 'off', hiddenDockTabs: '', sidebarStudio: 'off', projectPartitions: 'off',
      motionLevel: 'standard', performanceMode: 'balanced', strictInputFocus: 'off', contextGuard: 'off', promptEnhancer: 'off', thoughtTranslate: 'off', autoUpdate: 'off' } })
    await closeSettings()
    storageRequests.length = 0 // Count the entire off-state reload, including first paint.
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
    await revealDemonstrationChats(page)
    const conversation = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]').filter({ hasText: /RC8|Prism · 原生对话与工作区/ }).first()
    const key = await conversation.getAttribute('data-row-key')
    assert.ok(key?.startsWith('session:'), 'Use the populated Chinese demonstration fixture')
    selectedSessionId = key.slice('session:'.length)
    await conversation.click()
    rightSession = page.locator(`[data-sidebar-right-session="${selectedSessionId}"]:not([data-sidebar-right-panel])`)
    await rightSession.waitFor({ state: 'attached' })
    await settings()
    await noStorage(1500, 'storageGuard off must issue zero storage requests, even in its visible settings slot')
    assert.equal(storageRequests.length, 0)
    await record('storage-off-zero-requests', { requests: 0 })

    const before = await diskInventory()
    const initialResponse = storageResponse()
    await set('storageGuard', 'on')
    const initial = await initialResponse; assert.equal(initial.status(), 200)
    const first = await initial.json()
    await dialog.locator('[data-prism-storage-bytes]').waitFor()
    assert.equal(storageRequests.length, 1); assert.equal(first.cached, false)
    const after = await diskInventory(); unchanged(before, after)
    const storageEvidence = verifyStorage(first, after)
    assert.equal(await dialog.locator('[data-prism-storage-known]').innerText(), String(first.snapshot.knownCount))
    assert.equal(await dialog.locator('[data-prism-storage-unknown]').innerText(), String(first.snapshot.unknownCount))
    await record('real-storage-get-vs-independent-jsonl-stats', storageEvidence)

    const token = await page.locator('meta[name="dsh-prism-api-token"]').getAttribute('content')
    assert.match(token ?? '', /^[a-f0-9]{64}$/i)
    const headers = { 'X-Prism-Token': token, Origin: origin }
    const unauthenticated = await context.request.get(`${origin}/prism-api/storage`)
    assert.equal(unauthenticated.status(), 401)
    noPrivateFields(await unauthenticated.json())
    const post = await context.request.post(`${origin}/prism-api/storage`, { headers, data: {} })
    assert.equal(post.status(), 405); noPrivateFields(await post.json())
    const cached = await context.request.get(`${origin}/prism-api/storage`, { headers })
    assert.equal(cached.status(), 200)
    const cachedBody = await cached.json(); assert.equal(cachedBody.cached, true)
    verifyStorage(cachedBody, after)
    assert.equal(cachedBody.snapshot.sampledAt, first.snapshot.sampledAt)
    await record('storage-auth-method-privacy-and-cache', { unauthenticated: 401, post: 405, cached: true, noPrivateFields: true })

    const storageView = () => dialog.locator('[data-prism-native-storage]').evaluate(element => ({
      stats: [...element.querySelectorAll('dd')].map(stat => stat.textContent),
      sampledAt: element.querySelector('time')?.getAttribute('datetime'),
    }))
    const manualStorage = url => url.pathname === '/prism-api/storage' && url.searchParams.get('refresh') === '1'
    const firstView = await storageView()
    let releaseRefresh
    const heldRefresh = new Promise(fulfill => { releaseRefresh = fulfill })
    const holdResponse = async route => {
      // Delay the real Host response; the successful payload remains native.
      const response = await route.fetch()
      await heldRefresh
      await route.fulfill({ response })
    }
    await page.route(manualStorage, holdResponse)
    let refreshed
    try {
      const refreshResponse = storageResponse()
      await dialog.locator('[data-prism-native-storage-refresh]').click()
      await dialog.locator('[data-prism-native-storage][aria-busy="true"]').waitFor()
      await dialog.locator('[data-prism-storage-retained]').waitFor()
      assert.deepEqual(await storageView(), firstView, 'A delayed refresh must preserve every previous statistic and its sample time')
      assert.equal(await dialog.locator('[data-prism-native-storage-refresh]').isDisabled(), true)
      await page.screenshot({ path: join(output, 'storage-refresh-pending.png') })
      releaseRefresh()
      refreshed = await refreshResponse
    } finally {
      releaseRefresh()
      await page.unroute(manualStorage, holdResponse)
    }
    assert.equal(refreshed.status(), 200)
    const fresh = await refreshed.json(); assert.equal(fresh.cached, false)
    await dialog.locator('[data-prism-native-storage][aria-busy="false"]').waitFor()
    await dialog.locator('[data-prism-storage-retained]').waitFor({ state: 'detached' })
    assert.equal((await storageView()).sampledAt, new Date(fresh.snapshot.sampledAt).toISOString())
    assert.equal(new URL(refreshed.url()).searchParams.get('refresh'), '1')
    const afterRefresh = await diskInventory(); unchanged(after, afterRefresh)
    verifyStorage(fresh, afterRefresh)
    await noStorage(1000, 'One refresh gesture must issue exactly one request')
    assert.equal(storageRequests.length, 2)
    await record('one-manual-refresh-bypasses-fresh-cache', { uiRequests: storageRequests.slice(), cached: false, retainedDuringDelay: true })

    const freshView = await storageView()
    const unavailableResponse = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'private-error-path-not-for-ui' }) })
    await page.route(manualStorage, unavailableResponse)
    try {
      const failedResponse = storageResponse()
      await dialog.locator('[data-prism-native-storage-refresh]').click()
      assert.equal((await failedResponse).status(), 503)
      await dialog.locator('[data-prism-native-storage][aria-busy="false"]').waitFor()
      await dialog.locator('[data-prism-native-storage] [role="alert"]').waitFor()
      assert.deepEqual(await storageView(), freshView, 'A failed refresh must retain the last successful native sample')
      assert.equal(await dialog.locator('[data-prism-storage-retained]').isVisible(), true)
      assert.ok(!(await dialog.locator('[data-prism-native-storage]').innerText()).includes('private-error-path-not-for-ui'))
      await page.screenshot({ path: join(output, 'storage-refresh-failed.png') })
    } finally { await page.unroute(manualStorage, unavailableResponse) }
    const retryResponse = storageResponse()
    await dialog.locator('[data-prism-native-storage-refresh]').click()
    const retry = await retryResponse; assert.equal(retry.status(), 200)
    const retried = await retry.json(); assert.equal(retried.cached, false)
    await dialog.locator('[data-prism-native-storage][aria-busy="false"]').waitFor()
    assert.equal(await dialog.locator('[data-prism-storage-retained]').count(), 0)
    assert.equal(await dialog.locator('[data-prism-native-storage] [role="alert"]').count(), 0)
    assert.equal((await storageView()).sampledAt, new Date(retried.snapshot.sampledAt).toISOString())
    const afterRetry = await diskInventory(); unchanged(afterRefresh, afterRetry); verifyStorage(retried, afterRetry)
    await record('storage-failed-refresh-retains-sample-and-native-retry-recovers', {
      injectedStatus: 503, previousStatsAndTimeRetained: true, privateErrorNotRendered: true, nativeRetry: 200,
    })

    await dialog.locator('[data-prism-tab="appearance"]').click()
    await dialog.locator('[data-prism-native-storage]').waitFor({ state: 'detached' })
    const tabQuiet = await noStorage(quietMs, 'Leaving the settings tab must stop storage probing past the cache TTL')
    await closeSettings()
    const closedQuiet = await noStorage(quietMs, 'Closing settings must stop storage probing past the cache TTL')
    await record('tab-hidden-and-settings-closed-no-background-poll', { tabQuiet, closedQuiet })
    await settings()
    await dialog.locator('[data-prism-native-storage][aria-busy="false"]').waitFor()
    assert.ok((await storageView()).sampledAt, 'Reopening settings restores the usable storage view')
    await set('storageGuard', 'off')
    await dialog.locator('[data-prism-native-storage]').waitFor({ state: 'detached' })
    await set('sidePanelVerticalTabs', 'on'); await closeSettings()
    await page.locator('[data-prism-native-sidebar-toggle]').waitFor()
    await noStorage(1000, 'Turning storageGuard off must unmount the reader')

    // Protect existing resource tabs. A guide replaced through its own launcher is intentionally consumed.
    baselineIds = new Set((await nativeTabs()).map(tab => tab.id))
    cleanupTabs = async () => {
      if (await dialog.isVisible()) await closeSettings()
      await page.setViewportSize({ width: 1440, height: 1000 }); await ensureExpanded()
      for (const id of [...createdTabs].reverse()) {
        const tab = nativeTab(id)
        if (!await tab.count()) continue
        // A sole guide cannot close; the native owner retains it as the empty pane.
        if ((await nativeTabs()).length === 1 && await tab.getByText(/^(?:开始|Start|新标签页|New tab)$/).count()) {
          cleanup.retainedNativeGuide = id
          continue
        }
        // Both routes are native controls and run the resource owner's cleanup.
        await tab.hover()
        const close = tab.getByRole('button', { name: /^(?:关闭|Close)$/ }).first()
        if (await close.count()) await close.click()
        else {
          await tab.click({ button: 'right' })
          await page.getByRole('menuitem', { name: /^(?:关闭|Close)$/ }).click()
        }
        await tab.waitFor({ state: 'detached' })
      }
      const remaining = new Set((await nativeTabs()).map(tab => tab.id))
      for (const id of baselineIds) assert.ok(remaining.has(id), 'Pre-existing native tabs must survive cleanup')
      cleanup.onlyCreatedTabsClosed = true
    }
    const terminals = []
    let terminalIdentity
    for (let index = 0; index < 2; index++) {
      const start = await guide()
      const entry = start.locator('[data-prism-guide-entry="terminal"]')
      assert.equal(await entry.count(), 1, 'The existing native terminal guide entry is required; do not enable a new browser/Host plugin')
      terminalIdentity = await entry.getAttribute('data-prism-guide-identity')
      if (index === 0) {
        const hint = entry.locator('[data-prism-guide-shortcut="terminal.new"]')
        await hint.waitFor()
        const keys = await hint.locator('kbd').allTextContents()
        assert.ok(keys.length && keys.every(Boolean))
        assert.ok(await entry.getAttribute('aria-keyshortcuts'))
        await record('native-terminal-shortcut-hint', { keyCount: keys.length, accessible: true })
      }
      const guideId = await start.evaluate(element => element.closest('div[data-sidebar-right-tab]')?.getAttribute('data-sidebar-right-tab'))
      assert.ok(guideId, 'The guide must belong to an observed native tab')
      baselineIds.delete(guideId)
      if (index === 0) await entry.click()
      else {
        const trigger = start.locator('[data-prism-guide-entry="terminal"] + button[aria-haspopup="menu"]')
        await trigger.click()
        const chooser = page.getByRole('menu').filter({ has: page.getByRole('menuitemradio') })
        await chooser.waitFor()
        const choices = await chooser.getByRole('menuitemradio').count()
        const label = await trigger.getAttribute('aria-label')
        assert.ok(choices > 0 && label && label !== 'shell')
        await page.keyboard.press('Escape')
        await chooser.waitFor({ state: 'detached' })
        assert.ok(await trigger.evaluate(node => node === document.activeElement))
        await trigger.click()
        await chooser.waitFor()
        const selected = chooser.getByRole('menuitemradio', { checked: true })
        const option = (await selected.count()) ? selected.first() : chooser.getByRole('menuitemradio').first()
        await option.click()
        await record('native-shell-picker-and-escape', { choices, focusReturned: true, localized: true })
      }
      await page.waitForFunction(id => ![...document.querySelectorAll('[data-sidebar-right-session]:not([hidden]) [data-dockkit-strip] [role="tab"][aria-selected="true"] [data-sidebar-right-tab]')]
        .some(element => element.getAttribute('data-sidebar-right-tab') === id), guideId)
      await rightSession.locator('.xterm:visible').last().waitFor()
      const selected = (await trackTabs()).filter(tab => tab.selected)
      assert.equal(selected.length, 1, 'Use the existing single-pane synthetic native sidebar layout')
      terminals.push(selected[0])
    }
    assert.notEqual(terminals[0].id, terminals[1].id, 'The real native owner must create distinct terminal tabs')
    assert.ok(terminals.every(tab => tab.occurrence), 'Observe the native resource occurrence identities')
    await record('two-real-native-terminal-tabs', { tabs: terminals, entryIdentity: terminalIdentity })

    // Observe the indicator as Chromium inserts it; do not stretch a short
    // flight to compensate for protocol round trips on a busy machine.
    await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      window.__tabFlights = []
      const selector = '[data-sidebar-right-session]:not([hidden]) [data-dockkit-strip] [role="tab"][aria-selected="true"] [data-sidebar-right-occurrence][data-sidebar-right-tab]'
      const initial = document.querySelector(selector)
      const strip = initial?.closest('[data-dockkit-strip]')
      window.__tabState = () => {
        const next = document.querySelector(selector), root = document.documentElement.dataset
        return { tier: root.agCsMotion, perf: root.agCsPerfMode, suspended: root.prismMotionOccluded, hidden: document.hidden,
          initialAttached: initial?.isConnected, sameStrip: strip === next?.closest('[data-dockkit-strip]'),
          selectedCount: document.querySelectorAll(selector).length, sameTitle: next === initial,
          activeWidth: next?.closest('[role="tab"]')?.getBoundingClientRect().width, flights: window.__tabFlights }
      }
      window.__tabObserver = new MutationObserver(mutations => {
        for (const mutation of mutations) for (const layer of mutation.addedNodes) {
          if (!(layer instanceof HTMLElement) || !layer.hasAttribute('data-prism-tab-flight')) continue
          const bar = layer.firstElementChild
          const effect = bar?.getAnimations()[0]?.effect
          const active = document.querySelector('[data-sidebar-right-session]:not([hidden]) [data-dockkit-strip] [role="tab"][aria-selected="true"]')
          const rect = active?.getBoundingClientRect()
          const frame = layer.getBoundingClientRect()
          window.__tabFlights.push({ direction: Math.sign(parseFloat(effect?.getKeyframes()[0].transform.match(/translate3d\(([-.\d]+)/)?.[1])),
            aligned: !!rect && Math.abs(frame.left + parseFloat(bar.style.left) - rect.left - 4) < 1
              && Math.abs(parseFloat(bar.style.width) - rect.width + 8) < 1,
            thickness: bar.offsetHeight, transparent: getComputedStyle(layer).pointerEvents === 'none',
            titleSpring: !!active?.querySelector('[data-sidebar-right-occurrence] svg')?.getAnimations().length,
            closeAnimated: !!active?.querySelector('[data-dockkit-tab-close] svg')?.getAnimations().length })
        }
      })
      window.__tabObserver.observe(document.body, { childList: true })
    })
    for (const [index, terminal] of terminals.entries()) {
      await nativeTab(terminal.id).click()
      try { await page.waitForFunction(count => window.__tabFlights.length >= count, index + 1) }
      catch (error) { evidence.tabState = await page.evaluate(() => window.__tabState()); throw error }
      await page.locator('[data-prism-tab-flight]').waitFor({ state: 'detached' })
      assert.equal((await nativeTabs()).find(t => t.id === terminal.id)?.selected, true)
    }
    const flights = await page.evaluate(() => { window.__tabObserver.disconnect(); return window.__tabFlights })
    assert.equal(flights.length, 2)
    assert.ok(flights.every(f => f.aligned && f.thickness === 3 && f.transparent && f.titleSpring && !f.closeAnimated))
    assert.equal(flights[0].direction * flights[1].direction, -1)
    await record('native-tab-selection-glide-and-cleanup', { flights })

    let start = await guide(), details = await management(start)
    const checkbox = entryCheckbox(details, terminalIdentity)
    assert.equal(await checkbox.count(), 1, 'Guide management must target an exact provider:entry identity')
    const beforeHide = await trackTabs()
    await settings()
    await set('nativeSidebarGuide', 'on')
    await closeSettings()
    const shipped = rightSession.locator('[data-sidebar-right-guide]:visible').first()
    await shipped.waitFor()
    await shipped.locator('[data-sidebar-right-guide-entry="terminal"]').waitFor()
    assert.equal(await rightSession.locator('[data-prism-native-guide]:visible').count(), 0)
    const more = shipped.locator('button[aria-haspopup="menu"]').filter({ hasText: /更多|More/ })
    const hasActions = !!(await more.count())
    if (hasActions) {
      await more.first().click()
      await page.getByRole('menu').first().waitFor()
      await page.keyboard.press('Escape')
    }
    await settings()
    await set('nativeSidebarGuide', 'off')
    await closeSettings()
    await shipped.waitFor({ state: 'detached' })
    start = await guide(); details = await management(start)
    assert.deepEqual((await trackTabs()).map(tab => tab.id).sort(), beforeHide.map(tab => tab.id).sort())
    assert.equal(await entryCheckbox(details, terminalIdentity).isChecked(), true)
    await record('native-and-prism-guide-handoff', { providerTerminal: true, moreMenuOpened: hasActions, tabIdsPreserved: true })
    await saved(() => checkbox.click(), 'hiddenDockTabs')
    await start.locator(`[data-prism-guide-identity="${terminalIdentity}"]`).waitFor({ state: 'detached' })
    assert.equal(await checkbox.isChecked(), false)
    const hiddenTabs = await trackTabs()
    assert.deepEqual(hiddenTabs.map(tab => tab.id).sort(), beforeHide.map(tab => tab.id).sort(), 'Hiding a launcher must not close any native tab')
    for (const terminal of terminals) assert.equal(hiddenTabs.find(tab => tab.id === terminal.id)?.occurrence, terminal.occurrence)
    const navigationTrigger = page.locator('[data-prism-native-sidebar-toggle]')
    await navigationTrigger.click({ button: 'right' })
    const hoverOption = page.getByRole('menuitemcheckbox', { name: '悬停时自动展开' })
    await hoverOption.waitFor()
    assert.equal(await hoverOption.getAttribute('aria-checked'), 'false')
    await saved(() => hoverOption.click(), 'sidePanelHoverExpand')
    await page.getByRole('menuitemcheckbox', { name: '悬停时自动展开', checked: true }).waitFor()
    await page.keyboard.press('Escape')
    await hoverOption.waitFor({ state: 'detached' })
    const draft = start.getByRole('textbox')
    await draft.focus()
    await page.mouse.move(2, 500)
    await navigationTrigger.hover()
    const preview = page.locator('[data-prism-nav-mode="preview"]')
    await preview.waitFor()
    assert.ok(await draft.evaluate(node => node === document.activeElement))
    const anchorBounds = await navigationTrigger.boundingBox(), panelBounds = await preview.boundingBox()
    await page.mouse.move(anchorBounds.x + anchorBounds.width / 2, panelBounds.y - 4)
    await page.waitForTimeout(360) // longer than the collapse delay, while crossing the seam
    assert.ok(await preview.isVisible())
    await preview.hover()
    await page.mouse.move(2, 500)
    await preview.waitFor({ state: 'detached' })
    assert.ok(await draft.evaluate(node => node === document.activeElement))
    await record('hover-preview-seam-and-draft-focus', { contextToggle: true, seamHoldMs: 360, draftFocusRetained: true })
    await navigationTrigger.click()
    const keyboardPanel = page.locator('[data-prism-native-sidebar]'); await keyboardPanel.waitFor()
    const rowIds = await keyboardPanel.locator('[data-prism-native-tab]').evaluateAll(rows => rows.map(row => row.getAttribute('data-prism-native-tab')))
    const terminalMarks = await keyboardPanel.locator('[data-prism-native-tab]').evaluateAll((rows, ids) => rows
      .filter(row => ids.includes(row.dataset.prismNativeTab))
      .map(row => ({ number: row.querySelector('[data-prism-tab-ordinal]')?.textContent,
        description: row.getAttribute('aria-description'), stripe: getComputedStyle(row, '::before').backgroundColor,
        width: getComputedStyle(row, '::before').width })), terminals.map(tab => tab.id))
    assert.equal(terminalMarks.length, 2)
    const positions = terminalMarks.map(mark => Number(mark.number?.slice(1)))
    assert.ok(positions[0] >= 1 && positions[1] > positions[0])
    assert.ok(terminalMarks.every((mark, i) => mark.description?.startsWith(`${positions[i]} / `) && mark.width === '3px'))
    assert.notEqual(terminalMarks[0].stripe, terminalMarks[1].stripe)
    await record('native-terminal-ordinal-and-palette', { terminalMarks })
    await page.keyboard.press('End')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-prism-native-tab')), rowIds.at(-1))
    await page.keyboard.press('ArrowDown')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-prism-native-tab')), rowIds[0])
    await page.keyboard.press('Escape')
    await keyboardPanel.waitFor({ state: 'detached' })
    assert.equal(await navigationTrigger.evaluate(element => element === element.ownerDocument.activeElement), true)
    await page.evaluate(() => {
      window.__prismSidebarFocus = []
      document.addEventListener('focusin', event => {
        const target = event.target
        window.__prismSidebarFocus.push({ tag: target.tagName, cls: target.className,
          tab: target.closest('[data-sidebar-right-tab]')?.getAttribute('data-sidebar-right-tab'),
          nav: target.getAttribute('data-prism-native-tab') })
      })
      window.__prismSidebarKeys = []
      for (const type of ['keydown', 'keypress', 'beforeinput', 'input']) document.addEventListener(type, event => {
        queueMicrotask(() => window.__prismSidebarKeys.push({ type, key: event.key,
          prevented: event.defaultPrevented, trusted: event.isTrusted, target: event.target.className }))
      }, true)
    })
    await navigate(terminals[0].id, true)
    await rightSession.locator(`div[data-sidebar-right-tab="${terminals[0].id}"] .xterm:visible`).waitFor()
    const focused = await trackTabs()
    assert.deepEqual(focused.map(tab => tab.id).sort(), beforeHide.map(tab => tab.id).sort(), 'Navigation must focus an existing native tab without opening/closing another')
    assert.equal(focused.find(tab => tab.id === terminals[0].id)?.selected, true)
    assert.equal(focused.find(tab => tab.id === terminals[0].id)?.occurrence, terminals[0].occurrence)
    await record('hide-launcher-preserves-tabs-and-navigation-focuses-existing-occurrence', { tabIds: focused.map(tab => tab.id), focusedId: terminals[0].id })

    await page.waitForFunction(id => {
      const body = document.querySelector(`[data-sidebar-right-session]:not([hidden]) div[data-sidebar-right-tab="${id}"]`)
      return body?.contains(document.activeElement) && document.activeElement?.matches('.xterm-helper-textarea')
    }, terminals[0].id)
    const marker = 'PRISM_FOCUS_CHECK_WITHOUT_ENTER'
    // ConPTY and the native terminal carrier can become writable before the
    // initial snapshot is painted. Wait for the real shell prompt, then type
    // at human cadence rather than flooding one-character input frames.
    await page.waitForFunction(id => /[>$#]/.test(document.querySelector(
      `div[data-sidebar-right-tab="${id}"] .xterm-rows`)?.textContent ?? ''), terminals[0].id)
    await page.keyboard.type(marker, { delay: 20 })
    const terminalRows = rightSession.locator(`div[data-sidebar-right-tab="${terminals[0].id}"] .xterm-rows`)
    await page.waitForFunction(({ id, marker }) => document.querySelector(`div[data-sidebar-right-tab="${id}"] .xterm-rows`)?.textContent?.includes(marker), { id: terminals[0].id, marker })
    await page.keyboard.press('Escape') // Clear the synthetic shell input; never execute it.
    await page.waitForFunction(({ id, marker }) => !document.querySelector(`div[data-sidebar-right-tab="${id}"] .xterm-rows`)?.textContent?.includes(marker), { id: terminals[0].id, marker })
    assert.equal(await terminalRows.isVisible(), true)
    await record('native-navigation-keyboard-and-terminal-input', { endAndWrap: true, escapeReturnsToTrigger: true,
      enterSelectsExistingTab: true, nativeTerminalReceivesTyping: true, shellInputClearedWithoutExecution: true })

    start = await guide(); details = await management(start)
    assert.equal(await entryCheckbox(details, terminalIdentity).isChecked(), false)
    await saved(() => entryCheckbox(details, terminalIdentity).click(), 'hiddenDockTabs')
    await start.locator(`[data-prism-guide-identity="${terminalIdentity}"]`).waitFor()
    assert.deepEqual((await trackTabs()).map(tab => tab.id).sort(), beforeHide.map(tab => tab.id).sort())
    await record('restore-launcher-keeps-native-tabs', { restored: true, tabIds: (await nativeTabs()).map(tab => tab.id) })
    assert.equal(await entryCheckbox(details, terminalIdentity).isChecked(), true)
    await saved(() => entryCheckbox(details, terminalIdentity).click(), 'hiddenDockTabs')

    const storageBeforeReload = storageRequests.length
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
    await rightSession.waitFor({ state: 'attached' }); await page.locator('[data-prism-native-sidebar-toggle]').waitFor()
    start = await guide(); details = await management(start)
    assert.equal(await entryCheckbox(details, terminalIdentity).isChecked(), false)
    assert.equal(await start.locator(`[data-prism-guide-identity="${terminalIdentity}"]`).count(), 0)
    for (const terminal of terminals) assert.ok((await nativeTabs()).some(tab => tab.id === terminal.id), 'Native tab IDs must survive a real page reload')
    const persisted = await exportSettings()
    assert.equal(persisted.settings.storageGuard, 'off'); assert.equal(persisted.settings.sidePanelVerticalTabs, 'on')
    assert.equal(persisted.settings.sidePanelHoverExpand, 'on')
    assert.ok(JSON.parse(persisted.settings.hiddenDockTabs).includes(terminalIdentity))
    await closeSettings()
    assert.equal(storageRequests.length, storageBeforeReload, 'Reload with storageGuard off must not probe storage')
    await record('real-reload-persists-hidden-entry-and-sidebar-preference', { hiddenIdentity: terminalIdentity, sidePanelVerticalTabs: 'on', storageGuard: 'off' })

    await page.setViewportSize({ width: 390, height: 844 })
    start = await guide(); details = await management(start)
    await details.locator('summary').scrollIntoViewIfNeeded()
    // Resize can still be animating the native left drawer over the guide. Exercise
    // the actual checkbox hit target and persistence before taking geometry/screenshots.
    const narrowCheckbox = entryCheckbox(details, terminalIdentity)
    await saved(() => narrowCheckbox.click(), 'hiddenDockTabs')
    await start.locator(`[data-prism-guide-identity="${terminalIdentity}"]`).waitFor()
    assert.equal(await narrowCheckbox.isChecked(), true)
    const shortcutFits = await start.locator('[data-prism-guide-shortcut="terminal.new"]').evaluate(node => {
      const button = node.closest('button').getBoundingClientRect()
      const picker = node.closest('button').nextElementSibling.getBoundingClientRect()
      return [...node.querySelectorAll('kbd')].every(key => {
        const r = key.getBoundingClientRect()
        return r.width > 0 && r.left >= button.left && r.right <= button.right && r.bottom <= button.bottom
          && (r.top >= picker.bottom || r.right <= picker.left)
      })
    })
    assert.ok(shortcutFits)
    await saved(() => narrowCheckbox.click(), 'hiddenDockTabs')
    await start.locator(`[data-prism-guide-identity="${terminalIdentity}"]`).waitFor({ state: 'detached' })
    assert.equal(await narrowCheckbox.isChecked(), false)
    await page.waitForFunction(() => document.getAnimations().filter(animation => animation instanceof CSSTransition)
      .every(animation => animation.playState !== 'running'))
    const guideBounds = await bounds(start), managementBounds = await bounds(details)
    assertBounds(guideBounds, '390px native guide'); assertBounds(managementBounds, '390px guide management')
    await page.screenshot({ path: join(output, 'guide-management-390.png') })
    await rightSession.locator('[data-sidebar-right-toggle]').last().click()
    await page.locator('[data-sidebar-right-expand]').waitFor()
    const countBeforeNavigation = (await nativeTabs()).length
    await navigationTrigger.focus()
    await page.keyboard.press('Shift+F10')
    await hoverOption.waitFor()
    const menuBounds = await bounds(hoverOption)
    assertBounds(menuBounds, '390px sidebar hover preference')
    await page.keyboard.press('Escape')
    await hoverOption.waitFor({ state: 'detached' })
    assert.ok(await navigationTrigger.evaluate(node => document.activeElement === node))
    await record('390px-shell-shortcut-and-keyboard-menu', { shortcutFits, keyboardMenu: true, escapeRestoresFocus: true })
    await page.locator('[data-prism-native-sidebar-toggle]').click()
    const navigator = page.locator('[data-prism-native-sidebar]'); await navigator.waitFor()
    const navigationBounds = await bounds(navigator); assertBounds(navigationBounds, '390px native tab navigator', true)
    assert.ok(await navigator.locator('[data-prism-tab-ordinal]').evaluateAll(badges => badges.length >= 2 && badges.every(badge => {
      const rect = badge.getBoundingClientRect(), row = badge.closest('button')
      return rect.width > 0 && rect.right <= row.getBoundingClientRect().right && rect.left > row.firstElementChild.getBoundingClientRect().right
    })))
    await navigator.locator(`[data-prism-native-tab="${terminals[1].id}"]`).click({ trial: true })
    await page.waitForFunction(() => document.getAnimations().filter(animation => animation instanceof CSSTransition)
      .every(animation => animation.playState !== 'running'))
    const rowBounds = await navigator.locator('[data-prism-native-tab]').evaluateAll(rows => rows.map(row => {
      const rect = row.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }
    }))
    for (let index = 1; index < rowBounds.length; index++) assert.ok(rowBounds[index].top >= rowBounds[index - 1].bottom, 'Native navigation must lay out vertically')
    await page.screenshot({ path: join(output, 'native-tab-navigation-390.png') })
    await navigator.locator(`[data-prism-native-tab="${terminals[1].id}"]`).click()
    await navigator.waitFor({ state: 'detached' })
    await rightSession.locator(`div[data-sidebar-right-tab="${terminals[1].id}"] .xterm:visible`).waitFor()
    assert.equal((await nativeTabs()).length, countBeforeNavigation)
    assert.equal((await nativeTabs()).find(tab => tab.id === terminals[1].id)?.selected, true)
    await record('390px-guide-management-and-native-tab-navigation-bounds', { guideBounds, managementBounds, navigationBounds,
      realCheckboxHideAndRestore: true })

    assert.equal(blockedRequests.filter(request => request.kind === 'prompt').length, 0, 'No native prompt may be attempted')
    assert.deepEqual(errors, [])
    evidence.storageRequests = storageRequests.slice()
  } catch (error) {
    failure = sanitize(error.stack ?? String(error))
    console.error('[native-boundaries] failed after %d checks: %s', checks.length, failure.split('\n')[0])
    if (original && page && !page.isClosed()) evidence.focusFailure = await page.locator('body').evaluate(() => ({
      active: { tag: document.activeElement?.tagName, cls: document.activeElement?.className },
      documentFocused: document.hasFocus(), keys: window.__prismSidebarKeys,
      trace: window.__prismSidebarFocus,
      terminals: [...document.querySelectorAll('[data-sidebar-right-session]:not([hidden]) .xterm-helper-textarea')]
        .map(element => ({ tab: element.closest('[data-sidebar-right-tab]')?.getAttribute('data-sidebar-right-tab'),
          disabled: element.disabled, readOnly: element.readOnly, visible: !!element.getClientRects().length })),
    }), undefined, { timeout: 3000 }).catch(() => undefined)
    if (page && !page.isClosed()) await page.screenshot({ path: join(output, 'failure.png'), timeout: 5000 }).catch(() => {})
  } finally {
    clearTimeout(startupTimer)
    const attempt = async (name, action) => {
      try { await action() } catch (error) { cleanup[name] = sanitize(String(error)); failure ??= `Cleanup failed (${name}): ${sanitize(String(error))}` }
    }
    if (original && page && !page.isClosed()) {
      await attempt('escapeError', () => page.keyboard.press('Escape'))
      if (cleanupTabs) await attempt('nativeTabCleanupError', cleanupTabs)
      if (restoreSettings) await attempt('settingsRestoreError', restoreSettings)
    }
    await attempt('browserCloseError', async () => { await browser?.close(); cleanup.browserClosed = true })
    await attempt('hostStopError', stopHost)
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt)
    await writeFile(join(output, 'native-host.log'), sanitize(logs))
    const result = { status: failure ? 'failed' : 'passed', checks, evidence, errors, blockedRequests, cleanup,
      scope: 'One owned native web Host on 5195. Real authenticated storage GET vs independent selected JSONL generation stats, no log/header reads or file writes. Native terminal/tab owners, guide preferences and actual reload/390px geometry. No model service, prompt or external navigation.',
      ...(failure ? { failure } : {}) }
    await writeFile(join(output, failure ? 'failure.json' : 'result.json'), JSON.stringify(result, null, 2))
  }
  if (failure) throw new Error(failure)
  console.log(JSON.stringify({ checks, errors, cleanup, output }, null, 2))
}
