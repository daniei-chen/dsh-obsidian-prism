/** Installed settings UI with a browser-local suggester fixture. No provider or persistence claims. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
assert.ok(process.env.PRISM_CONTENT_HOME && process.env.PRISM_PROBE_OUTPUT, 'Run through native-browser-isolated.mjs --suggester-settings')
const output = join(process.env.PRISM_PROBE_OUTPUT, 'suggester-settings.json')
const rpc = '/prism-api/suggester/rpc'
const A = 'fixture-a', B = 'fixture-b'
const customA = 'a-custom', savedB = 'b-saved', selectedB = 'b-selected'
const catalogs = { [A]: ['a-first', 'a-second'], [B]: [savedB, selectedB] }
const connection = { ok: true, model: 'b-resolved', latencyMs: 137, suggestion: '合成联想示例', cacheSize: 1 }
const config = {
  ok: true, revision: 'fixture-0', enabled: false, ttlMinutes: 15, bindingStatus: 'ready', cacheSize: 3,
  activeProfileId: A, modelsByProfile: { [A]: customA, [B]: savedB },
  profiles: [A, B].map(id => ({ id, name: id, enabled: true, model: `${id}-default`, protocol: 'openai-compat',
    baseUrl: `http://127.0.0.1:5192/${id}/v1`, maskedApiKey: '', hasApiKey: false })),
}
const actions = [], checks = [], errors = []
const blocked = { external: 0, prompt: 0, provider: 0, settingsWrite: 0, unexpectedRpc: 0 }
const evidence = {
  fixtureLimits: 'Installed settings in headless Chromium, zh-CN. Suggester configuration, saves, catalogs and cache are in memory. No model or disk persistence tested.',
  actions, blocked, cacheCounts: [],
}
let phase = 'startup', expected, revision = 0
const releaseA = Promise.withResolvers()
// Playwright's locator timeout does not cover a held route or Request.response().
async function bounded(promise) {
  const timeout = Promise.withResolvers()
  const timer = setTimeout(() => timeout.reject(new DOMException('Fixture timed out', 'TimeoutError')), 15_000)
  try { return await Promise.race([promise, timeout.promise]) } finally { clearTimeout(timer) }
}
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', serviceWorkers: 'block' })
  context.setDefaultTimeout(15_000)
  function block(route, kind) {
    blocked[kind]++
    return route.abort('blockedbyclient')
  }
  function readBody(request) {
    try { return request.postDataJSON() ?? {} } catch { return {} }
  }
  // Page routes take priority. Any alternate URL or second page must fail closed for the suggester.
  await context.route('**/*', route => {
    const request = route.request(), target = new URL(request.url())
    if (target.origin === 'http://127.0.0.1:5192') return block(route, 'provider')
    if (target.origin !== url.origin) return block(route, 'external')
    if (/^\/api\/session\/prompt(?:\/|$)/.test(target.pathname)) return block(route, 'prompt')
    if (target.pathname.startsWith('/prism-api/suggester/')) return block(route, 'unexpectedRpc')
    if (target.pathname === '/api/settings/mutate') return block(route, 'settingsWrite')
    if (/^\/prism-api\/(thought|enhancer)\/rpc$/.test(target.pathname) && readBody(request).action !== 'get-config') return block(route, 'provider')
    return route.continue()
  })
  await context.routeWebSocket(target => target.origin !== url.origin.replace('http:', 'ws:'), socket => {
    blocked.external++
    return socket.close()
  })
  const page = await context.newPage()
  page.on('pageerror', () => errors.push(`Page error during ${phase}`))
  await page.route('**/prism-api/thought/rpc', route => {
    if (readBody(route.request()).action !== 'get-config' || new URL(route.request().url()).origin !== url.origin) return block(route, 'provider')
    return route.fulfill({ json: { ok: true, activeProfileId: B, profiles: [{ ...config.profiles[1], protocol: 'anthropic', hasApiKey: true, maskedApiKey: '***fixture' }] } })
  })
  await page.route('**/prism-api/suggester/rpc', async route => {
    const request = route.request(), target = new URL(request.url())
    const { action, params = {} } = readBody(request)
    const known = ['get-config', 'fetch-models', 'save-config', 'clear-cache', 'suggest', 'test-connection', 'cancel']
    const record = { phase, action: known.includes(action) ? action : 'unknown' }
    actions.push(record)
    if (target.origin !== url.origin || target.pathname !== rpc || request.method() !== 'POST') return block(route, 'unexpectedRpc')
    if (action === 'get-config') return route.fulfill({ json: config })
    if (action === 'suggest') return block(route, 'provider')
    // Permit one specific request per gesture, including its exact profile and model. Never log raw payloads.
    const step = expected
    if (!step || step.action !== action || !params || typeof params !== 'object') return block(route, 'unexpectedRpc')
    const { expectedRevision, mutationId, ...patch } = params
    if (!isDeepStrictEqual(action === 'save-config' ? patch : params, step.params)) return block(route, 'unexpectedRpc')
    expected = undefined
    Object.assign(record, step.params)
    if (action === 'save-config') {
      if (expectedRevision !== config.revision || !mutationId) return block(route, 'unexpectedRpc')
      if (patch.ttlMinutes !== undefined) config.ttlMinutes = patch.ttlMinutes
      else if (patch.activeProfileId) config.activeProfileId = patch.activeProfileId
      else config.modelsByProfile[patch.profileId] = patch.model
      config.revision = `fixture-${++revision}`
      record.revision = config.revision
      return route.fulfill({ json: config })
    }
    if (action === 'test-connection') {
      config.cacheSize = connection.cacheSize
      return route.fulfill({ json: connection })
    }
    if (action === 'clear-cache') {
      const cleared = config.cacheSize
      config.cacheSize = 0
      return route.fulfill({ json: { ok: true, cleared } })
    }
    if (action !== 'fetch-models') return block(route, 'unexpectedRpc')
    if (!step.delayed) return route.fulfill({ json: { ok: true, models: catalogs[patch.profileId] } })
    step.delayed.resolve(request)
    await releaseA.promise
    try { await route.fulfill({ json: { ok: true, models: ['a-late'] } }) }
    catch { if (!request.failure()) errors.push('Late catalog reply failed') }
  })

  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  const profile = dialog.locator('[data-prism-suggester-profile]')
  const model = dialog.locator('[data-prism-suggester-model]')
  const catalog = dialog.locator('[data-prism-suggester-catalog]')
  const fetchModels = dialog.locator('[data-prism-suggester-fetch]')
  const clear = dialog.locator('[data-prism-suggester-clear]')
  const ttl = dialog.getByRole('spinbutton', { name: '建议缓存 TTL (分钟)', exact: true })
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  async function perform(action, params, gesture) {
    assert.equal(expected, undefined)
    expected = { action, params }
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === rpc && readBody(r.request()).action === action), gesture(),
    ])
    assert.equal(response.status(), 200)
    const result = await response.json()
    assert.equal(result.ok, true)
    assert.equal(expected, undefined)
    await paint()
    return result
  }
  async function checkCache(count) {
    const badge = dialog.locator(`[data-prism-suggester-cache][data-count="${count}"]`)
    await badge.waitFor({ state: 'visible' })
    assert.ok((await badge.innerText()).includes(`已缓存 ${count} 条`))
    evidence.cacheCounts.push(count)
  }
  async function checkTtl(minutes) {
    assert.equal(await ttl.inputValue(), String(minutes))
    const pressed = dialog.locator('[data-prism-suggester-ttl][aria-pressed="true"]')
    assert.equal(await pressed.getAttribute('data-prism-suggester-ttl'), String(minutes))
  }
  async function checkProfile(id, override) {
    assert.equal(await profile.inputValue(), id)
    assert.equal(await model.inputValue(), override)
    assert.equal(await catalog.count(), 0)
  }
  async function switchTo(id, override) {
    await perform('save-config', { activeProfileId: id }, () => profile.selectOption(id))
    await checkProfile(id, override)
  }
  async function fetchCatalog(id, selection) {
    await perform('fetch-models', { profileId: id }, () => fetchModels.click())
    await catalog.waitFor({ state: 'visible' })
    assert.deepEqual(await catalog.evaluate(select => Array.from(select.options, option => option.value)), ['', ...catalogs[id]])
    assert.equal(await catalog.inputValue(), selection)
  }

  async function openSettings() {
    await page.locator('[data-sidebar-root]').waitFor()
    if (!await dialog.isVisible()) {
      const account = page.getByRole('button', { name: '账号菜单', exact: true })
      if (!await account.isVisible()) await page.locator('[data-sidebar-opener]').click()
      await account.click()
      await page.getByRole('menuitem', { name: '设置', exact: true }).click()
    }
    await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
    await dialog.locator('[data-prism-tab="beta"]').click()
    await checkCache(3)
  }

  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await openSettings()
  await checkProfile(A, customA)
  assert.deepEqual(await profile.evaluate(select => Array.from(select.options, option => option.value)), [A, B])
  assert.ok(actions.length && actions.every(row => row.action === 'get-config'))
  checks.push('Only configuration reads occurred before explicit interaction. Both synthetic profiles loaded with a cache count of 3.')

  phase = 'catalog-A'
  await fetchCatalog(A, '')
  assert.ok(await catalog.evaluate(select => select.selectedOptions[0]?.disabled === true))
  assert.equal(await model.inputValue(), customA)
  assert.equal(revision, 0)
  checks.push('The disabled blank choice preserves the unlisted A override without a save.')

  phase = 'switch-B'
  await switchTo(B, savedB)
  phase = 'catalog-B'
  await fetchCatalog(B, savedB)
  phase = 'select-B'
  await perform('save-config', { profileId: B, model: selectedB }, () => catalog.selectOption(selectedB))
  assert.equal(await model.inputValue(), selectedB)
  assert.deepEqual(config.modelsByProfile, { [A]: customA, [B]: selectedB })
  checks.push('Switching removes A’s list. Selecting a B model submits only B’s override.')

  phase = 'return-A'
  await switchTo(A, customA)
  phase = 'pending-A'
  const delayed = Promise.withResolvers()
  expected = { action: 'fetch-models', params: { profileId: A }, delayed }
  await fetchModels.click()
  await dialog.locator('[data-prism-suggester-fetch][aria-busy="true"]').waitFor()
  const lateRequest = await bounded(delayed.promise)
  phase = 'leave-A'
  await switchTo(B, selectedB)
  phase = 'release-A'
  releaseA.resolve()
  const lateResponse = await bounded(lateRequest.response())
  if (lateResponse) {
    assert.deepEqual(await lateResponse.json(), { ok: true, models: ['a-late'] })
    evidence.lateA = 'delivered'
  } else {
    assert.match(lateRequest.failure()?.errorText ?? '', /ABORTED/)
    evidence.lateA = 'canceled'
  }
  await paint()
  await checkProfile(B, selectedB)
  phase = 'refetch-B'
  await fetchCatalog(B, selectedB)
  checks.push('Releasing the held A request after switching to B leaves B’s override intact and its catalog empty until an explicit B fetch.')

  assert.equal(revision, 4)
  await checkTtl(15)
  for (const ttlMinutes of [5, 15, 60, 30]) {
    phase = `ttl-${ttlMinutes}`
    const preset = dialog.locator(`[data-prism-suggester-ttl="${ttlMinutes}"]`)
    const saved = await perform('save-config', { ttlMinutes }, () => preset.click())
    assert.equal(saved.ttlMinutes, ttlMinutes)
    assert.deepEqual(saved.modelsByProfile, { [A]: customA, [B]: selectedB })
    await checkTtl(ttlMinutes)
  }
  phase = 'reload-ttl'
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await openSettings()
  assert.ok(actions.some(row => row.phase === phase && row.action === 'get-config'))
  await checkTtl(30)
  await checkProfile(B, selectedB)
  checks.push('The 5, 15, 30 and 60 minute presets each save once and update the numeric input. Reloading restores 30 minutes and B’s saved override from the fixture.')

  phase = 'clear-cache'
  assert.deepEqual(await perform('clear-cache', {}, () => clear.click()), { ok: true, cleared: 3 })
  await checkCache(0)
  checks.push('The visible cache badge changes from 3 to 0 after the controlled clear-cache reply.')

  phase = 'test-connection'
  await perform('test-connection', { profileId: B, model: selectedB }, () => dialog.getByRole('button', { name: '测试联想', exact: true }).click())
  const status = dialog.locator('[data-prism-beta-status]').filter({ hasText: connection.suggestion })
  await status.waitFor({ state: 'visible' })
  const report = await status.innerText()
  assert.ok(report.includes(connection.model) && report.includes(`${connection.latencyMs} ms`) && report.includes(connection.suggestion))
  await checkCache(connection.cacheSize)
  assert.equal(await model.inputValue(), selectedB)
  assert.equal(revision, 8) // Four binding edits and four distinct TTL presets; diagnostics never write.
  evidence.mockConnection = { model: connection.model, latencyMs: connection.latencyMs, suggestionShown: true, cacheSize: connection.cacheSize }
  checks.push('The explicit B connection test displays the simulated response model, latency and suggestion, updates the badge to 1 and preserves the selected override.')
  phase = 'duplicate-profile'
  await dialog.locator('[data-prism-tab="thought"]').click()
  const currentProfile = dialog.locator('[data-prism-thought-profile-select]')
  const copy = dialog.locator('[data-prism-thought-copy-profile]:enabled')
  const keyField = dialog.locator('[data-prism-thought-workbench] input[type=password][placeholder^="API Key"]')
  const profileModel = dialog.getByPlaceholder('模型名称', { exact: true })
  const guard = page.locator('[data-prism-profile-guard]')
  const stay = guard.locator('[data-prism-profile-stay]')
  const discard = guard.locator('[data-prism-profile-discard]')
  const assertNoWrites = async () => {
    await paint()
    assert.equal(revision, 8)
    assert.equal(blocked.provider + blocked.settingsWrite + blocked.unexpectedRpc, 0)
  }
  await copy.waitFor()
  assert.equal(await currentProfile.inputValue(), B)
  assert.ok((await keyField.getAttribute('placeholder')).includes('***fixture'))
  // A newly entered key alone must trigger the guard. Never log its value.
  const reveal = dialog.locator('[data-prism-profile-reveal]')
  const newKeyCopy = dialog.locator('[data-prism-profile-copy-key]')
  assert.equal(await reveal.count() + await newKeyCopy.count(), 0)
  // Keep the OS clipboard untouched: the test receives only a synthetic key in this page.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{
      writeText: async text => { window.__profileCopied = text === 'fixture-only' },
    } })
  })
  await keyField.fill('fixture-only')
  await reveal.click()
  const visibleDraft = dialog.locator('[data-prism-profile-fields] input[type=text][placeholder^="API Key"]')
  assert.ok(await visibleDraft.inputValue() === 'fixture-only')
  await newKeyCopy.click()
  await page.waitForFunction(() => window.__profileCopied === true)
  await profileModel.focus()
  await keyField.waitFor()
  await assertNoWrites()
  checks.push('Only a newly entered key can be revealed or copied. A page-local clipboard stub receives the synthetic value and focus leaving the field restores masking.')
  await copy.click()
  await guard.waitFor()
  assert.equal(await currentProfile.inputValue(), B)
  assert.ok(!(await guard.innerText()).includes('fixture-only'))
  assert.ok(await guard.locator('[data-prism-profile-save-leave]').isVisible())
  await stay.click()
  await guard.waitFor({ state: 'hidden' })
  assert.equal(await currentProfile.inputValue(), B)
  assert.ok(await keyField.inputValue() === 'fixture-only')
  await assertNoWrites()
  checks.push('A typed key alone guards Copy. Stay keeps the current profile and its key draft without a write or provider request.')

  phase = 'discard-and-copy'
  const draftModel = 'unsaved-copy-model'
  await profileModel.fill(draftModel)
  await copy.click()
  await guard.waitFor()
  assert.equal(await currentProfile.inputValue(), B)
  assert.equal(await profileModel.inputValue(), draftModel)
  assert.ok(!(await guard.innerText()).includes('fixture-only'))
  await discard.click()
  await guard.waitFor({ state: 'hidden' })
  assert.equal(await keyField.inputValue(), '')
  assert.equal(await keyField.getAttribute('placeholder'), 'API Key')
  assert.equal(await currentProfile.inputValue(), '')
  assert.equal(await dialog.getByLabel('辅助端点协议', { exact: true }).inputValue(), 'anthropic')
  assert.equal(await dialog.getByPlaceholder('API Base URL', { exact: true }).inputValue(), config.profiles[1].baseUrl)
  assert.equal(await profileModel.inputValue(), draftModel)
  await assertNoWrites()
  checks.push('Explicit discard continues Copy with the current unsaved model, endpoint and Anthropic protocol, without a saved key, typed key or profile write.')
} catch (error) {
  errors.push(`${error.name === 'TimeoutError' ? 'Timeout' : 'Check failed'} during ${phase}`)
} finally {
  releaseA.resolve()
  await browser.close()
  if (blocked.prompt || blocked.provider || blocked.settingsWrite || blocked.unexpectedRpc) errors.push('Forbidden request blocked')
  const receipt = { status: errors.length ? 'failed' : 'passed', checks, errors, evidence }
  await writeFile(output, JSON.stringify(receipt, null, 2))
  console.log(JSON.stringify(receipt, null, 2))
  if (errors.length) process.exitCode = 1
}
