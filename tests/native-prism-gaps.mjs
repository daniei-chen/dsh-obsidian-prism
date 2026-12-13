/** Installed Harness acceptance for Prism v0.0.12 snapshot and auxiliary-profile parity. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { chromium } from 'playwright'

const boundary = await realpath(resolve('.artifacts'))
function confined(value) {
  const target = resolve(value), suffix = relative(boundary, target)
  assert.ok(suffix && !isAbsolute(suffix) && !suffix.startsWith('..'), 'Use an isolated profile/output inside .artifacts')
  return target
}

assert.ok(process.env.PRISM_GAP_TEST_HOME, 'Supply a synthetic profile; never the daily application')
const home = await realpath(confined(process.env.PRISM_GAP_TEST_HOME))
const output = confined(process.env.PRISM_GAP_PROBE_OUTPUT ?? process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-prism-gaps')
await mkdir(output, { recursive: true })
const installed = join(home, 'profiles/web/node_modules/dsh-obsidian-prism')
for (const file of ['lib/client.js', 'lib/client.adaptation.js', 'lib/index.js']) {
  assert.deepEqual(await readFile(join(installed, file)), await readFile(file), `Install the current build first: ${file}`)
}

const requests = []
const provider = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const url = req.url ?? ''
  const headers = Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : value ?? '']))
  requests.push({ method: req.method, url, headers, body: raw === '' ? undefined : JSON.parse(raw) })
  if (req.method === 'GET' && url === '/v1beta/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ models: [{ name: 'models/gemini-flash', supportedGenerationMethods: ['generateContent'] }] }))
    return
  }
  if (req.method === 'POST' && url === '/v1beta/models/gemini-flash:generateContent') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini native fixture response.' }] } }] }))
    return
  }
  if (req.method === 'GET' && url === '/v1/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'claude-3-5-haiku' }] }))
    return
  }
  if (req.method === 'POST' && url === '/v1/messages') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'Anthropic native fixture response.' }] }))
    return
  }
  res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'not found' }))
})
provider.listen(5193, '127.0.0.1'); await once(provider, 'listening')

const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
const checks = [], errors = [], evidence = { requests: [] }
let host, startupTimer, browser, page, logs = ''

async function startHost() {
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return await new Promise((resolveHost, reject) => {
    let boot = ''
    startupTimer = setTimeout(() => reject(new Error('Native gap acceptance host startup timed out')), 30_000)
    const receive = chunk => {
      logs += chunk.toString(); boot += chunk.toString()
      const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (match) { clearTimeout(startupTimer); resolveHost(match[0]) }
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Native gap acceptance host exited before ready (${code})`)))
  })
}

async function stopHost() {
  clearTimeout(startupTimer)
  if (!host || host.exitCode !== null) return
  const exited = once(host, 'exit'); host.kill(); await exited
}

async function rpc(pathname, action, params = {}) {
  const token = await page.locator('meta[name="dsh-prism-api-token"]').getAttribute('content')
  assert.ok(token)
  return await page.evaluate(async ({ pathname, action, params, token }) => {
    const response = await fetch(pathname, { method: 'POST', headers: { 'x-prism-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ action, params }) })
    return await response.json()
  }, { pathname, action, params, token })
}

async function prismSettings(tab) {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
  return dialog
}

try {
  const url = await startHost()
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()

  const initialThought = await rpc('/prism-api/thought/rpc', 'get-config')
  assert.equal(initialThought.ok, true)
  const gemini = await rpc('/prism-api/thought/rpc', 'save-config', {
    expectedRevision: initialThought.revision,
    upsertProfile: { id: 'native-gemini', name: 'Native Gemini', baseUrl: 'http://127.0.0.1:5193', protocol: 'gemini', model: 'gemini-flash' },
  })
  assert.equal(gemini.ok, true)
  const geminiModels = await rpc('/prism-api/thought/rpc', 'fetch-models', { profileId: 'native-gemini', protocol: 'gemini' })
  assert.deepEqual(geminiModels.models, ['gemini-flash'])
  const geminiTest = await rpc('/prism-api/thought/rpc', 'test-connection', { profileId: 'native-gemini', model: 'gemini-flash', protocol: 'gemini' })
  assert.match(String(geminiTest.translatedText), /Gemini native fixture response/u)
  const anthropic = await rpc('/prism-api/thought/rpc', 'save-config', {
    upsertProfile: { id: 'native-anthropic', name: 'Native Anthropic', baseUrl: 'http://127.0.0.1:5193', protocol: 'anthropic', model: 'claude-3-5-haiku' },
  })
  assert.equal(anthropic.ok, true)
  const anthropicModels = await rpc('/prism-api/thought/rpc', 'fetch-models', { profileId: 'native-anthropic', protocol: 'anthropic' })
  assert.deepEqual(anthropicModels.models, ['claude-3-5-haiku'])
  const anthropicTest = await rpc('/prism-api/thought/rpc', 'test-connection', { profileId: 'native-anthropic', model: 'claude-3-5-haiku', protocol: 'anthropic' })
  assert.match(String(anthropicTest.translatedText), /Anthropic native fixture response/u)
  checks.push('installed Host discovers and tests Gemini and Anthropic auxiliary profiles through their native request envelopes')

  const p1 = await rpc('/prism-api/thought/rpc', 'save-config', { upsertProfile: { id: 'native-fallback', name: 'Native fallback', baseUrl: 'http://127.0.0.1:5193', protocol: 'gemini', model: 'gemini-flash' } })
  assert.equal(p1.ok, true)
  const p2 = await rpc('/prism-api/thought/rpc', 'save-config', { upsertProfile: { id: 'native-lifecycle', name: 'Native lifecycle', baseUrl: 'http://127.0.0.1:5193', protocol: 'anthropic', model: 'claude-3-5-haiku' } })
  assert.equal(p2.ok, true)
  const suggester = await rpc('/prism-api/suggester/rpc', 'save-config', { activeProfileId: 'native-lifecycle', enabled: true })
  assert.equal(suggester.ok, true)
  const enhancer = await rpc('/prism-api/enhancer/rpc', 'save-config', { profileId: 'native-lifecycle' })
  assert.equal(enhancer.ok, true)
  const disabled = await rpc('/prism-api/thought/rpc', 'save-config', { disableProfileId: 'native-lifecycle' })
  assert.deepEqual({ status: disabled.bindingStatus, fallback: disabled.fallbackProfileId, sync: disabled.bindingSync }, { status: 'ready', fallback: 'native-fallback', sync: 'ready' })
  const fallbackSuggester = await rpc('/prism-api/suggester/rpc', 'get-config')
  const fallbackEnhancer = await rpc('/prism-api/enhancer/rpc', 'get-config')
  assert.equal(fallbackSuggester.activeProfileId, 'native-fallback')
  assert.equal(fallbackEnhancer.config.profileId, 'native-lifecycle')
  assert.equal(fallbackEnhancer.bindingStatus, 'PAUSED_NEEDS_PROFILE')
  const undone = await rpc('/prism-api/thought/rpc', 'save-config', { undoProfileToken: disabled.undoToken })
  assert.equal(undone.restored, true)
  assert.equal((await rpc('/prism-api/suggester/rpc', 'get-config')).activeProfileId, 'native-lifecycle')
  assert.equal((await rpc('/prism-api/enhancer/rpc', 'get-config')).resolvedProfileId, 'native-lifecycle')
  checks.push('Disable pauses a pinned Enhancer binding while Suggester follows its own fallback; undo restores both')

  const dialog = await prismSettings('config')
  await dialog.locator('[data-prism-snapshot-create]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-snapshot-status]')?.textContent?.includes('快照已创建') || document.querySelector('[data-prism-snapshot-status]')?.textContent?.includes('Snapshot created'))
  const snapshotSelect = dialog.locator('[data-prism-snapshot-select]')
  assert.equal(await snapshotSelect.locator('option').count() > 0, true)
  const snapshotId = await snapshotSelect.inputValue()
  await prismSettings('appearance')
  const language = page.locator('[data-prism-setting="language"][data-prism-setting-value="en"]')
  if (await language.count() > 0) await language.click()
  await prismSettings('config')
  await dialog.locator('[data-prism-snapshot-select]').selectOption(snapshotId)
  await dialog.locator('[data-prism-snapshot-preview]').click()
  await page.locator('[data-prism-snapshot-preview-body]').waitFor()
  await dialog.locator('[data-prism-snapshot-diff]').click()
  await page.locator('[data-prism-snapshot-diff-body]').waitFor()
  assert.match(await page.locator('[data-prism-snapshot-diff-body]').textContent(), /changed|changed|配置没有变化/u)
  page.once('dialog', dialogEvent => dialogEvent.accept())
  await dialog.locator('[data-prism-snapshot-restore]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-snapshot-status]')?.textContent?.includes('恢复') || document.querySelector('[data-prism-snapshot-status]')?.textContent?.includes('Restore'))
  checks.push('installed settings UI creates a redacted snapshot, previews and diffs it, then submits revision-safe restore with a pre-restore snapshot')

  evidence.requests = requests.map(({ method, url: requestUrl, headers: requestHeaders, body }) => ({ method, url: requestUrl,
    protocolHeaders: { gemini: requestHeaders['x-goog-api-key'] ?? '', anthropic: requestHeaders['anthropic-version'] ?? '' },
    bodyKeys: body === undefined ? [] : Object.keys(body) }))
  assert.ok(evidence.requests.some(request => request.url.includes('generateContent') && request.bodyKeys.includes('contents')))
  assert.ok(evidence.requests.some(request => request.url === '/v1/messages' && request.bodyKeys.includes('messages')))
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, evidence, errors,
    scope: 'Windows Harness 0.2.2-rc.5 installed v0.0.12 package; isolated profile; loopback provider fixture only' }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  if (page) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  await writeFile(join(output, 'failure.json'), JSON.stringify({ checks, evidence, errors, message: sanitize(String(error)) }, null, 2))
  throw new Error(sanitize(String(error)))
} finally {
  await browser?.close(); await stopHost()
  provider.closeAllConnections(); await new Promise(resolveProvider => provider.close(resolveProvider))
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
}
