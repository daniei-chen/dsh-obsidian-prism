/** Existing synthetic Host on 5193 only. No Host startup, provider startup or prompt submission.
 * Run serially after installing the current build. PRISM_CONTENT_HOME is supplied by the
 * isolated Host runner (PRISM_BROWSER_TEST_HOME is also accepted); settings/model restore
 * uses real native UI. The single rejected RPC per mode is explicitly a controlled fixture.
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

// Importable without launching a browser/Host. Input failure remains failure even if
// the independent receipt/projection observers subsequently prove a native commit.
export async function observeSelectionAttempt({ action, observeRequest, observeProjection, timing, now = Date.now }) {
  Object.assign(timing, { inputStartedAt: now(), inputAt: null, requestAt: null, responseAt: null, projectionAt: null, inputStatus: 'pending' })
  const receipt = Promise.resolve().then(observeRequest).then(async record => {
    timing.requestAt = record.requestAt
    try { return await record.receipt }
    finally { timing.responseAt = record.responseAt }
  })
  const projection = Promise.resolve().then(observeProjection).then(value => {
    timing.projectionAt = value.at
    return value
  })
  const input = Promise.resolve().then(action).then(() => {
    timing.inputStatus = 'completed'
    timing.inputCompletedAt = now()
  }, error => {
    timing.inputStatus = 'failed'
    timing.inputCompletedAt = now()
    timing.inputError = String(error.message)
    throw error
  })
  const settled = await Promise.allSettled([input, receipt, projection])
  for (const result of settled) if (result.status === 'rejected') throw result.reason
  return settled[1].value
}

// A quiet interval is an observation, not permission to replay an uncertain write.
// Drain every admitted request first; a request without a complete receipt blocks restoration.
export async function observeSelectionQuiet({ records, drain, quietMs = 1500, timeoutMs = 30_000, now = Date.now,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const startedAt = now()
  let count = -1, quietAt = null
  while (now() - startedAt < timeoutMs) {
    const snapshot = records().slice()
    await drain(snapshot)
    if (now() - startedAt >= timeoutMs) break
    if (records().length !== snapshot.length) { quietAt = null; continue }
    if (quietAt === null || records().length !== count) { count = records().length; quietAt = now() }
    if (now() - quietAt >= quietMs) return { startedAt, endedAt: now(), quietMs, requestCount: count }
    await pause(Math.min(100, quietMs - (now() - quietAt)))
  }
  throw new Error('Native writes did not drain and remain quiet before the recovery deadline')
}

export function createRecoverySelectionFence() {
  let engaged = false, permit = null
  return {
    engage() { engaged = true; permit = null },
    allowOnce(page, selection) { assert.ok(engaged); permit = { page, selection } },
    admit(page, selection) {
      if (!engaged) return true
      if (!permit || page !== permit.page || !isDeepStrictEqual(selection, permit.selection)) return false
      permit = null
      return true
    },
  }
}

// Runs in each page before product scripts. Timestamps are captured before event
// handlers and at DOM mutations, regardless of when Playwright's input RPC returns.
export function installPeriodicObservation() {
  window.__periodicFollowup = { revision: 0, state: null, projections: [], inputs: [] }
  const observe = () => {
    const state = window.__periodicFollowup
    const active = document.querySelector('[data-conversation-content][data-content-phase="active"]')
    const trigger = active?.querySelector('[data-composer-card] button[aria-haspopup="menu"]:has([data-provider-id][data-model-id])')
    const label = trigger?.querySelector('[data-provider-id][data-model-id]')
    const projection = { sessionId: active?.getAttribute('data-conversation-session'), provider: label?.getAttribute('data-provider-id'),
      model: label?.getAttribute('data-model-id'), label: trigger?.getAttribute('aria-label'),
      ready: !!trigger && !trigger.disabled && trigger.getAttribute('aria-busy') === 'false' }
    const signature = JSON.stringify(projection)
    if (signature === state.signature) return
    state.signature = signature
    const value = { ...projection, at: Date.now() }
    state.projections.push(value)
    void window.__periodicFollowupProjection?.(value)?.catch(() => {})
  }
  new MutationObserver(observe).observe(document, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['data-provider-id', 'data-model-id', 'data-conversation-session', 'data-content-phase', 'aria-label', 'aria-busy', 'disabled'] })
  const input = event => {
    const periodic = event.type === 'keydown' && event.code === 'Space'
      && event.target.closest?.('#ag-prism-periodic-picker-root button[data-aux-id], #ag-prism-periodic-picker-root button[data-ag-pp-effort]')
    const native = event.type === 'dsh:prism:select-model' && event.target.matches?.('[data-prism-native-model]')
    if (!periodic && !native) return
    const value = { at: Date.now(), kind: periodic ? 'Space keydown' : 'native selection event' }
    window.__periodicFollowup.inputs.push(value)
    void window.__periodicFollowupInput?.(value)?.catch(() => {})
  }
  document.addEventListener('keydown', input, true)
  document.addEventListener('dsh:prism:select-model', input, true)
  document.addEventListener('dsh:prism:model-state', event => {
    if (!event.detail?.open) return
    window.__periodicFollowup.state = JSON.parse(JSON.stringify(event.detail))
    window.__periodicFollowup.revision++
  }, true)
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-aux-id]')
    const picker = button?.closest('#ag-prism-periodic-picker-root')
    if (!picker) return
    window.__periodicFollowup.activation = {
      at: Date.now(),
      id: button.getAttribute('data-aux-id'),
      sessionBanner: picker.querySelector('[data-testid="ag-pp-session-banner"]')?.textContent,
      previewEffort: picker.querySelector('button[data-ag-pp-effort][aria-checked="true"]')?.getAttribute('data-ag-pp-effort'),
    }
  }, true)
}

async function run() {
const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output, 'Set PRISM_PROBE_OUTPUT')
const syntheticHome = process.env.PRISM_CONTENT_HOME ?? process.env.PRISM_BROWSER_TEST_HOME
assert.ok(syntheticHome, 'Use PRISM_CONTENT_HOME from the isolated Host runner or PRISM_BROWSER_TEST_HOME')
const boundary = await realpath(resolve('.artifacts')), home = await realpath(resolve(syntheticHome))
function within(parent, child) {
  const suffix = relative(parent, child)
  return suffix !== '' && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`)
}
assert.ok(within(boundary, home), 'Only a synthetic profile under .artifacts is allowed')
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providers = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providers.length && providers.every(provider => provider.origin === 'http://127.0.0.1:5192'), 'Require only synthetic loopback providers')
await mkdir(output, { recursive: true })
const outputReal = await realpath(output)
assert.ok(outputReal !== home && !within(home, outputReal) && !within(outputReal, home), 'Keep output separate from the synthetic profile')

const checks = [], errors = [], evidence = { phase: 'startup', settingsImports: [], modes: {}, selectionTimings: [], inputs: [], projections: [], controlledFixtures: [], limits: [
  'No fabricated model, effort, benchmark, token count, capacity, rate or pulse. The catalog is read from the actual Host.',
  'Catalog refresh uses actual settings/document-updated invalidation and an unmodified modelCatalog response. A changing provider roster is not manufactured.',
  'Controlled rejection tests a real native pending/error path but does not certify an actual permission denial or provider outage.',
  'Epoch milliseconds: inputStartedAt is the input command invocation; inputAt is captured before the DOM Space/native selection handler; requestAt/responseAt are independent Playwright network events; projectionAt is the first matching settled native DOM mutation in the browser. Null means unobserved. Deadlines remain correctness failures, not performance improvements.',
] }
const cleanup = { settingsRestored: false, modelRestored: false, navigationRestored: false }
let prompts = 0, original, originalSelection, originalSessionKey, failure, catalogLoads = 0
const selections = []
const writes = []
const activeTimings = new Map()
const selectionRequest = request => request.postDataJSON().payload.args.request
const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
const ROOT = '#ag-prism-periodic-picker-root'
const ACTIVE = '[data-conversation-content][data-content-phase="active"]'
const TRIGGER = `${ACTIVE} [data-composer-card] button[aria-haspopup="menu"]:has([data-provider-id][data-model-id])`
const SELECT = '/api/session/selectModel'
const MUTATE = '/api/settings/mutate'
const isSelection = request => new URL(request.url()).pathname === SELECT
const browser = await chromium.launch({ headless: true })
const contextOptions = { viewport: { width: 1120, height: 760 }, serviceWorkers: 'block', reducedMotion: 'no-preference' }
const context = await browser.newContext(contextOptions)
const requestRecords = new Map()
const recoveryFence = createRecoverySelectionFence()
let recovering = false, settingsOwner = null
let page
async function configureContext(target) {
  target.setDefaultTimeout(15000)
  await target.exposeBinding('__periodicFollowupInput', ({ page: owner }, input) => {
    evidence.inputs.push({ ...input, page: owner === page ? 'picker' : 'control' })
    const timing = activeTimings.get(owner)
    if (timing && timing.inputAt === null) timing.inputAt = input.at
  })
  await target.exposeBinding('__periodicFollowupProjection', ({ page: owner }, projection) => {
    evidence.projections.push({ ...projection, page: owner === page ? 'picker' : 'control' })
  })
  await target.addInitScript(installPeriodicObservation)
  await target.route('**/*', async route => {
    const target = new URL(route.request().url())
    if (/\/api\/session\/prompt(?:\/|$)/.test(target.pathname)) { prompts++; await route.abort(); return }
    if (target.pathname === SELECT && recovering) {
      const request = route.request(), record = requestRecords.get(request)
      const allowed = recoveryFence.admit(request.frame().page(), selectionRequest(request))
      if (record) record.blockedDuringRecovery = !allowed
      if (!allowed) { await route.abort(); return }
    }
    if (target.pathname === MUTATE && recovering) {
      const request = route.request(), allowed = request.frame().page() === settingsOwner
      const record = requestRecords.get(request)
      if (record) record.blockedDuringRecovery = !allowed
      if (!allowed) { await route.abort(); return }
      settingsOwner = null
    }
    if (target.origin !== url.origin && !['data:', 'blob:', 'about:'].includes(target.protocol)) { await route.abort(); return }
    await route.continue()
  })
  target.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path !== SELECT && path !== MUTATE) return
    const record = { request, path, page: request.frame().page(), requestAt: Date.now(), responseAt: null }
    writes.push(record); requestRecords.set(request, record)
    if (path === SELECT) {
      selections.push(record)
      const timing = activeTimings.get(record.page)
      if (timing && timing.requestAt === null) { record.timing = timing; timing.requestAt = record.requestAt }
    }
    // Start reading now, even when a keyboard command has not returned. Keep failures
    // handled until a consumer/drain observes them; never leave a rejected task orphaned.
    record.receipt = request.response().then(async response => {
      if (!response) throw new Error(`${path} failed: ${request.failure()?.errorText ?? 'missing response'}`)
      record.responseAt ??= Date.now()
      assert.equal(response.status(), 200)
      const envelope = await response.json()
      record.completedAt = Date.now()
      return envelope
    })
    record.receipt.catch(error => { record.receiptError = sanitize(error.message) })
  })
  target.on('response', response => {
    const record = requestRecords.get(response.request())
    if (record) {
      record.responseAt = Date.now()
      if (record.timing) record.timing.responseAt = record.responseAt
    }
    if (new URL(response.url()).pathname === '/api/session/modelCatalog' && response.ok()) catalogLoads++
  })
}
await configureContext(context)
page = await context.newPage()
page.on('pageerror', error => errors.push(sanitize(error.message)))
page.on('console', message => {
  if (message.type() === 'error') (evidence.consoleErrors ??= []).push(sanitize(message.text()))
})
page.on('requestfailed', request => {
  if (new URL(request.url()).pathname.includes('client.periodic')) {
    ;(evidence.chunkFailures ??= []).push({ path: new URL(request.url()).pathname, reason: request.failure()?.errorText })
  }
})
let controlPage, controlContext
const picker = (target = page) => target.locator(ROOT)
const trigger = (target = page) => target.locator(TRIGGER)
const nativeOptions = (target = page) => target.locator('[data-prism-native-model]')

async function settings(target = page) {
  const dialog = target.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    const account = target.getByRole('button', { name: '账号菜单', exact: true })
    if (!await account.isVisible()) await target.locator('[data-sidebar-opener]').click()
    await account.click(); await target.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="config"]').click()
  return dialog
}
async function exportSettings(target = page) {
  const dialog = await settings(target)
  await dialog.locator('[data-prism-export]').click()
  const result = JSON.parse(await dialog.locator('textarea').inputValue())
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  // This probe owns theme settings only, not independent translation/native appearance state.
  return { settings: result.settings }
}
async function apply(values, target = page) {
  evidence.phase = `settings import (${target === page ? 'picker page' : 'control page'}, ${values.periodicModelPicker ?? 'unchanged mode'})`
  const dialog = await settings(target)
  await dialog.locator('[data-prism-export]').click()
  const before = JSON.parse(await dialog.locator('textarea').inputValue()).settings
  const changedKeys = Object.keys(values).filter(key => !Object.is(before[key], values[key]))
  const record = { page: target === page ? 'picker' : 'control', changedKeys, status: 'started' }
  evidence.settingsImports.push(record)
  if (!changedKeys.length) {
    record.status = 'already-current-verified-by-native-export'
    await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
    return
  }
  // Use the actual file-import entry: File.text() supplies the payload directly,
  // independently of a controlled textarea's React draft from an earlier mount.
  const receipt = target.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate')
    .then(response => ({ response }), error => ({ error }))
  if (recovering) settingsOwner = target
  try {
    await dialog.locator('[data-prism-import-file]').setInputFiles({ name: 'periodic-followup-settings.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ settings: values })) })
    const settled = await receipt
    if (settled.error) {
      record.status = 'failed'
      record.visibleStatus = await dialog.locator('[data-prism-config-status]').evaluateAll(nodes => nodes[0]?.textContent ?? null)
      throw new Error(`${evidence.phase}: ${settled.error.message}; UI status=${record.visibleStatus ?? 'absent'}`)
    }
    const response = settled.response
    assert.equal(response.status(), 200); await response.finished()
    const body = await response.json()
    assert.equal(body.result.ok, true, JSON.stringify(body.result.error))
    // These are the actual nine Prism import-success captions, including the restored locale.
    await target.waitForFunction(() => [
      '配置已安全校验并导入', '設定已安全驗證並匯入', 'Configuration validated and imported',
      '設定を検証して読み込みました', '구성이 검증되어 적용되었습니다', 'Configuracion validada e importada',
      'Configuration validee et importee', 'Konfiguration geprueft und importiert', 'Yapilandirma dogrulandi ve ice aktarildi',
    ].includes(document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
    await dialog.locator('[data-prism-export]').click()
    const saved = JSON.parse(await dialog.locator('textarea').inputValue()).settings
    for (const [key, value] of Object.entries(values)) assert.deepEqual(saved[key], value, `saved setting ${key}`)
    record.status = 'accepted-and-export-verified'
    await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  } finally { settingsOwner = null }
}
async function closePicker(target = page) {
  await target.keyboard.press('Escape')
  await picker(target).waitFor({ state: 'detached' })
}
async function closeNativeMenu(target = page) {
  // ModelSelect owns the portal. Pending can blur a disabled row and close it already.
  if (await trigger(target).getAttribute('aria-expanded') === 'true') await trigger(target).press('Escape')
  await target.locator(`${TRIGGER}[aria-expanded="false"]`).waitFor({ state: 'attached' })
  await nativeOptions(target).waitFor({ state: 'detached' })
}
async function openNativeMenu(target = page) {
  if (await picker(target).count()) await closePicker(target)
  await target.locator(`${TRIGGER}:enabled[aria-busy="false"]`).waitFor({ state: 'visible' })
  assert.equal(await target.locator(ACTIVE).getAttribute('data-conversation-session'), originalSessionKey.slice('session:'.length))
  await closeNativeMenu(target)
  const revision = await target.evaluate(() => window.__periodicFollowup.revision)
  await trigger(target).click()
  await target.waitForFunction(({ previous, trigger }) => {
    const button = document.querySelector(trigger)
    const { revision, state } = window.__periodicFollowup
    return button?.getAttribute('aria-expanded') === 'true' && document.querySelector('[role="menu"] [data-prism-native-model]')
      && revision > previous && state.current && state.groups.length && !state.locked && !state.selecting
  }, { previous: revision, trigger: TRIGGER })
  await nativeOptions(target).waitFor({ state: 'visible' })
  return target.evaluate(() => window.__periodicFollowup.state)
}
async function readNativeState(target = page) {
  evidence.phase = 'read actual native model popup/catalog'
  const state = await openNativeMenu(target)
  await closeNativeMenu(target)
  return state
}
async function openPicker(mode) {
  evidence.phase = `open ${mode} from actual native model popup`
  await openNativeMenu()
  const startedAt = Date.now()
  await page.getByRole('button', { name: mode === 'standard' ? '元素周期表 · 2D' : '元素周期表 · 3D 模型键盘', exact: true }).click()
  const timing = { mode, dispatchMs: Date.now() - startedAt }
  ;(evidence.openTimings ??= []).push(timing)
  // Cold software WebGL initialization can exceed the ordinary UI deadline.
  // Keep its measured cost separate; a longer observation is not a speedup.
  await picker().waitFor({ state: 'visible', timeout: 60_000 })
  timing.visibleMs = Date.now() - startedAt
  assert.equal(await page.locator('html').getAttribute('data-ag-pp-open'), '1')
  await page.waitForFunction(mode => {
    const status = window.__agPrismPeriodicPicker?.getStatus()
    return status?.open && (mode === 'standard' ? status.rendererMode === '2d-dom' : status.stageMode === 'fullscreen')
  }, mode)
  await page.mouse.move(1, 1)
}
const identity = (provider, model) => 'native:' + JSON.stringify([provider, model])
// Attribute values are opaque; use DOM equality and an element handle, never concatenate an ID into CSS.
async function findModel(model) {
  const id = identity(model.provider, model.id)
  const pages = await page.evaluate(() => Math.max(1, window.__agPrismPeriodicPicker?.getAuxPageCount?.() ?? 1))
  for (let index = 0; index < pages; index++) {
    const button = await page.evaluateHandle(({ root, id }) => [...document.querySelectorAll(root + ' button[data-aux-id][data-available="1"]')]
      .find(button => button.getAttribute('data-aux-id') === id) ?? null, { root: ROOT, id })
    if (button.asElement()) return button.asElement()
    await button.dispose()
    if (pages > 1) {
      const next = (await page.evaluate(() => window.__agPrismPeriodicPicker.getAuxPage())) + 1
      await picker().locator(`button[data-page-index="${next % pages}"]`).click()
    }
  }
  throw new Error(`Actual native catalog model missing from picker: ${id}`)
}
async function activate(button) { await button.press('Space', { timeout: 30_000 }) }
async function effortButton(id) {
  const handle = await page.evaluateHandle(({ root, id }) => [...document.querySelectorAll(root + ' button[data-ag-pp-effort]')]
    .find(button => !button.hidden && button.getAttribute('data-ag-pp-effort') === id) ?? null, { root: ROOT, id })
  assert.ok(handle.asElement(), `Missing full native effort ID ${id}`)
  return handle.asElement()
}
async function waitNativeSelection(selection, models, target = page, since = 0) {
  const model = models.find(model => model.provider === selection.provider && model.id === selection.model)
  const effort = model.reasoning?.efforts.find(effort => effort.id === selection.reasoningEffort)
  const handle = await target.waitForFunction(({ selection, effort, sessionId, since, trigger }) => {
    const button = document.querySelector(trigger), label = button?.querySelector('[data-provider-id][data-model-id]')
    if (!button || button.disabled || button.getAttribute('aria-busy') !== 'false' || label?.getAttribute('data-provider-id') !== selection.provider
      || label.getAttribute('data-model-id') !== selection.model || (effort && !button.getAttribute('aria-label')?.includes(effort))) return false
    return window.__periodicFollowup.projections.find(value => value.at >= since && value.ready && value.sessionId === sessionId
      && value.provider === selection.provider && value.model === selection.model && (!effort || value.label?.includes(effort)))
  }, { selection, effort: effort?.name, sessionId: originalSelection.sessionId, since, trigger: TRIGGER })
  try { return await handle.jsonValue() } finally { await handle.dispose() }
}
async function boundedSelectionWait(promise, stage) {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${evidence.phase}: timed out waiting for ${stage}`)), 30_000)
    })])
  } finally { clearTimeout(timer) }
}
async function selectionResponse(request) {
  return boundedSelectionWait(requestRecords.get(request).receipt, 'selectModel response body')
}
async function commit(action, expected, models, target = page, projectPicker = false) {
  evidence.phase = typeof expected === 'function' ? 'native model return' : `native select ${JSON.stringify(expected)}`
  const start = selections.length
  const timing = { requestNumber: start + 1, page: target === page ? 'picker' : 'control' }
  evidence.selectionTimings.push(timing)
  activeTimings.set(target, timing)
  const envelope = await observeSelectionAttempt({ action, timing,
    observeRequest: async () => {
      // Context listeners predate the action. A timed-out input is never replayed.
      if (!selections[start]) await target.waitForRequest(isSelection, { timeout: 30_000 })
      const record = selections[start]
      assert.equal(record.page, target, 'The request must belong to this input page')
      return { requestAt: record.requestAt, get responseAt() { return record.responseAt }, receipt: selectionResponse(record.request) }
    },
    observeProjection: async () => {
      if (typeof expected === 'function') {
        const activation = await target.waitForFunction(since => {
          const value = window.__periodicFollowup.activation
          return value?.at >= since && value
        }, timing.inputStartedAt)
        try { expected = expected(await activation.jsonValue()) } finally { await activation.dispose() }
      }
      const projection = await waitNativeSelection(expected, models, target, timing.inputStartedAt)
      // The native projection timestamp is retained even if the picker fails to catch up.
      timing.projectionAt = projection.at
      if (projectPicker) {
        await waitPickerSelection(expected)
        timing.pickerObservedAt = Date.now()
      }
      return projection
    },
  })
  activeTimings.delete(target)
  assert.deepEqual(selectionRequest(selections[start].request), { sessionId: originalSelection.sessionId, ...expected })
  assert.equal(envelope.result.ok, true, JSON.stringify(envelope.result.error))
  assert.deepEqual(envelope.result.value.selected, expected)
  assert.equal(selections.length - start, 1, 'Each selection must send exactly one selectModel request')
  return { request: expected, accepted: envelope.result.value.selected }
}
async function commitPicker(action, expected, models) {
  return commit(action, expected, models, page, true)
}
function sessionLabel(selection) {
  const group = evidence.actualCatalog.find(group => group.id === selection.provider)
  const model = group.models.find(model => model.id === selection.model)
  const level = model.reasoning?.efforts.find(level => level.id === (selection.reasoningEffort ?? model.reasoning.defaultEffort))
  return `${model.name} [${group.name}]${level?.name ? ` (${level.name})` : ''}`
}
function expectedModelReturn(model, mode, result, activation) {
  assert.equal(activation?.id, identity(model.provider, model.id), 'Capture the target model before its selection handler')
  const initial = result.openingSelection
  const fallback = model.reasoning.defaultEffort ?? model.reasoning.efforts[0].id
  let reasoningEffort = fallback
  if (initial.provider === model.provider && initial.model === model.id && initial.reasoningEffort !== undefined) {
    // Upstream resolves local effort before the default. Native hydration clears that map
    // and seeds only the projected model. The 3D session banner follows that projection,
    // independently of the optimistic key highlight. 2D exposes the focused target's tier.
    const remembered = initial.reasoningEffort
    assert.ok(model.reasoning.efforts.some(level => level.id === remembered))
    if (mode === 'standard') {
      reasoningEffort = activation.previewEffort
      assert.ok(reasoningEffort === remembered || reasoningEffort === fallback, 'Unexpected model preview effort')
    } else {
      const switched = result.submissions.at(-1).accepted
      const openingShown = activation.sessionBanner.includes(sessionLabel(initial))
      const switchedShown = activation.sessionBanner.includes(sessionLabel(switched))
      assert.notEqual(openingShown, switchedShown, '3D must identify exactly one native session selection at activation')
      reasoningEffort = openingShown ? remembered : fallback
    }
  }
  result.modelReturn = { activation, defaultEffort: fallback, expectedEffort: reasoningEffort }
  return { provider: model.provider, model: model.id, reasoningEffort }
}
async function assertEfforts(model) {
  const expected = model.reasoning?.efforts ?? []
  if (expected.length < 2) return { scope: 'single/no adjustable tier; upstream may show a note', expected }
  await page.waitForFunction(({ root, ids }) => {
    const buttons = [...document.querySelectorAll(root + ' button[data-ag-pp-effort]')].filter(button => !button.hidden)
    return buttons.length === ids.length && ids.every(id => buttons.some(button => button.getAttribute('data-ag-pp-effort') === id))
  }, { root: ROOT, ids: expected.map(effort => effort.id) })
  const actual = await picker().locator('button[data-ag-pp-effort]').evaluateAll(buttons => buttons.filter(button => !button.hidden)
    .map(button => ({ id: button.getAttribute('data-ag-pp-effort'), name: button.textContent })))
  assert.deepEqual([...actual].sort((a, b) => a.id.localeCompare(b.id)), expected.map(({ id, name }) => ({ id, name })).sort((a, b) => a.id.localeCompare(b.id)))
  return actual
}
async function waitPickerSelection(selection) {
  // A shared effort ladder can look correct while the picker still targets the previous model.
  const group = evidence.actualCatalog.find(group => group.id === selection.provider)
  const model = group.models.find(model => model.id === selection.model)
  const title = `${model.name} [${group.name}]`
  evidence.phase = `wait for picker selection ${JSON.stringify(selection)}`
  await page.waitForFunction(({ root, id, title, effort }) => {
    const picker = document.querySelector(root)
    const pressed = picker?.querySelectorAll('button[data-aux-id][data-available="1"][aria-pressed="true"]')
    if (pressed?.length !== 1 || pressed[0].getAttribute('data-aux-id') !== id) return false
    const well = picker.querySelector('[data-testid="ag-pp-well-title"]')
    const inspected = well ? well.textContent.endsWith(' · ' + title)
      : picker.querySelector('[data-testid="ag-pp-session-banner"] + span')?.textContent === title
    if (!inspected) return false
    return effort === undefined || [...picker.querySelectorAll('button[data-ag-pp-effort]')].some(button =>
      !button.closest('[hidden]') && button.getAttribute('data-ag-pp-effort') === effort
      && (button.getAttribute('aria-checked') === 'true' || button.getAttribute('data-active') === '1'))
  }, { root: ROOT, id: identity(selection.provider, selection.model), title,
    effort: model.reasoning?.efforts.length >= 2 ? selection.reasoningEffort : undefined })
}
async function verifyCleanup(reason) {
  evidence.phase = `native picker cleanup after ${reason}`
  await page.waitForFunction(root => !document.querySelector(root) && !document.querySelector('.ag-pp-hold-ring')
    && !document.documentElement.hasAttribute('data-ag-pp-open') && !document.documentElement.hasAttribute('data-ag-pp-holding'), ROOT)
  checks.push(`${reason}: picker and hold/open markers removed`)
}
async function rejectOnce(model, other, current, models) {
  evidence.phase = 'controlled pending/refusal fixture with actual catalog models'
  const rejected = model.reasoning.efforts.find(effort => effort.id !== current.reasoningEffort)
  const expected = { provider: model.provider, model: model.id, reasoningEffort: rejected.id }
  const startRequests = selections.length
  let release, seen
  const gate = new Promise(resolveGate => { release = resolveGate })
  const arrived = new Promise(resolveArrived => { seen = resolveArrived })
  let intercepted = 0
  let routeError
  const handler = async route => {
    intercepted++
    const request = route.request().postDataJSON()
    seen(route.request()); await gate
    await route.fulfill({ status: 200, contentType: 'application/json', json: { type: 'server-response', rpcId: request.rpcId,
      result: { ok: false, error: { code: 'session/model-unavailable', message: 'Controlled periodic rejection fixture', details: { provider: model.provider, model: model.id } } } } })
      .catch(error => { routeError = error })
  }
  await page.route('**/api/session/selectModel', handler)
  try {
    await activate(await effortButton(rejected.id))
    const heldRequest = await boundedSelectionWait(arrived, 'controlled rejection request')
    assert.deepEqual(selectionRequest(heldRequest), { sessionId: originalSelection.sessionId, ...expected })
    await page.locator(`${TRIGGER}[aria-busy="true"]`).waitFor({ state: 'attached' })
    await activate(await effortButton(rejected.id))
    // Controlled pending fixture: hold this real request; A/B come from the unmodified Host catalog.
    await page.waitForTimeout(700)
    assert.equal(await trigger().getAttribute('aria-busy'), 'true', 'The controlled request must still hold native pending before B')
    const b = await findModel(other)
    const ids = { a: identity(model.provider, model.id), b: identity(other.provider, other.id) }
    assert.equal(await picker().locator('button[data-aux-id][data-available="1"]').evaluateAll((buttons, id) =>
      buttons.some(button => button.getAttribute('data-aux-id') === id), ids.a), true,
    'Controlled pending fixture requires real A and B on the same page for immediate DOM assertions')
    await activate(b)
    async function observeHeldPending(phase) {
      // Read both attributes together without paging, waiting for recovery or retaining stale nodes.
      const { aPressed, bPressed } = await picker().locator('button[data-aux-id][data-available="1"]').evaluateAll((buttons, ids) => ({
        aPressed: buttons.find(button => button.getAttribute('data-aux-id') === ids.a)?.getAttribute('aria-pressed') ?? null,
        bPressed: buttons.find(button => button.getAttribute('data-aux-id') === ids.b)?.getAttribute('aria-pressed') ?? null,
      }), ids)
      assert.equal(bPressed, 'false', `${phase}: synchronously refused B must be unselected`)
      assert.equal(aPressed, 'true', `${phase}: synchronous refusal must restore native A`)
      const pending = await trigger().getAttribute('aria-busy') === 'true'
      const actualSelectRequests = selections.length - startRequests
      assert.equal(pending, true, `${phase}: controlled pending must remain held`)
      assert.equal(actualSelectRequests, 1, `${phase}: actual select requests must remain exactly one`)
      assert.equal(intercepted, 1, `${phase}: native pending must refuse a second selection`)
      return { aPressed, bPressed, pending, actualSelectRequests, intercepted }
    }
    const immediate = await observeHeldPending('immediately after B')
    await page.waitForTimeout(700)
    const after700ms = await observeHeldPending('700ms after B')
    release()
    const body = await selectionResponse(heldRequest)
    assert.equal(routeError, undefined)
    assert.equal(body.result.ok, false)
    await waitNativeSelection(current, models)
    await waitPickerSelection(current)
    await page.getByText('Controlled periodic rejection fixture', { exact: false }).first().waitFor({ state: 'visible' })
    return { kind: 'controlled-rejection-fixture', forwardedToHost: false, expected, recovered: current, intercepted, synchronousRefusalRestored: true, unchangedPendingObservationMs: 700,
      heldPending: { kind: 'controlled-pending-fixture', catalogSource: 'unmodified actual Host catalog',
        nativeA: current, attemptedB: { provider: other.provider, model: other.id }, heldBeforeActionMs: 700, observedAfterActionMs: 700,
        immediate, after700ms },
      limit: 'Real client directory pending/refusal recovery; synthetic response only, not an actual native permission failure.' }
  } finally { release(); await page.unroute('**/api/session/selectModel', handler) }
}
async function telemetrySnapshot() {
  return page.evaluate(root => {
    const sessionId = document.querySelector('[data-conversation-content][data-content-phase="active"]')?.getAttribute('data-conversation-session')
    const records = window[Symbol.for('dsh-obsidian-prism.periodic-telemetry.v1')]
    const sample = records instanceof Map ? records.get(sessionId)?.value ?? null : null
    const screen = document.querySelector(root + ' .ag-pp-tele-screen')
    return { sessionId, sample, available: screen?.getAttribute('data-telemetry-available') ?? null,
      text: screen?.textContent ?? document.querySelector(root + ' [data-testid="ag-pp-well-sub"]')?.textContent ?? '' }
  }, ROOT)
}
async function liveRefresh(values, mode) {
  evidence.phase = `${mode} open catalog/telemetry refresh`
  const node = await picker().elementHandle(), beforeLoads = catalogLoads
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/modelCatalog' && response.ok())
    .then(response => ({ response }), error => ({ error }))
  await apply({ ...values, telemetryModule: 'off' }, controlPage)
  evidence.phase = `${mode} open catalog/telemetry refresh`
  const settled = await refreshed
  if (settled.error) throw new Error(`${evidence.phase}: ${settled.error.message}`)
  const response = settled.response, body = await response.json()
  assert.equal(body.result.ok, true)
  assert.deepEqual(body.result.value.groups, evidence.actualCatalog, 'Reloaded native catalog remains exactly the actual advertised catalog')
  await page.bringToFront()
  await page.waitForFunction(({ root, mode }) => {
    const element = document.querySelector(root)
    return element && window.__agPrismPeriodicPicker?.getStatus().open
      && (mode === 'standard' ? element.querySelector('[data-testid="ag-pp-well-sub"]')?.textContent?.endsWith('—')
        : element.querySelector('.ag-pp-tele-screen')?.getAttribute('data-telemetry-available') === '0')
  }, { root: ROOT, mode })
  assert.equal(await node.evaluate(element => element.isConnected && element === document.querySelector('#ag-prism-periodic-picker-root')), true)
  const disabled = await telemetrySnapshot()
  await apply(values, controlPage); await page.bringToFront()
  await page.waitForFunction(({ root, mode }) => {
    const active = document.querySelector('[data-conversation-content][data-content-phase="active"]')?.getAttribute('data-conversation-session')
    const sample = window[Symbol.for('dsh-obsidian-prism.periodic-telemetry.v1')]?.get(active)?.value
    const valid = Number.isFinite(sample?.usedTokens) && Number.isFinite(sample?.maxTokens) && Math.round(sample.maxTokens) > 0
    const compact = value => value >= 1e6 ? (value / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'
      : value >= 1000 ? (Math.round(value / 100) / 10).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(value))
    const node = document.querySelector(root)
    if (!node || !window.__agPrismPeriodicPicker?.getStatus().open) return false
    if (mode !== 'standard') return node.querySelector('.ag-pp-tele-screen')?.getAttribute('data-telemetry-available') === (valid ? '1' : '0')
      && node.querySelector('.ag-pp-tele-big-num')?.textContent === (valid
        ? compact(Math.min(Math.round(sample.maxTokens), Math.round(sample.usedTokens))) + ' / ' + compact(Math.round(sample.maxTokens)) : '—')
    const text = node.querySelector('[data-testid="ag-pp-well-sub"]')?.textContent ?? ''
    return valid ? text.includes(compact(Math.min(Math.round(sample.maxTokens), Math.round(sample.usedTokens))) + ' / ' + compact(Math.round(sample.maxTokens))) : text.endsWith('—')
  }, { root: ROOT, mode })
  assert.equal(await node.evaluate(element => element.isConnected), true)
  const enabled = await telemetrySnapshot()
  assert.equal(disabled.sessionId, enabled.sessionId)
  if (mode !== 'standard') assert.equal(await picker().locator('.ag-pp-tele-screen').getAttribute('data-has-pulse'), '0')
  await node.dispose()
  return { source: 'second page, actual native settings import; unchanged real Host catalog reload',
    catalogReloads: catalogLoads - beforeLoads, catalogModels: body.result.value.groups.flatMap(group => group.models.map(model => [group.id, model.id])),
    disabled, enabled, sameOpenPicker: true, rosterMutation: 'not attempted; no fabricated provider metadata' }
}
async function restoreModel(models, target) {
  evidence.phase = 'restore original Session selection from the native menu'
  await target.bringToFront()
  const state = await openNativeMenu(target)
  const expected = originalSelection.selection
  if (!isDeepStrictEqual(state.current, expected)) {
    // Match ModelSelect.submit: keep focus on the trigger while pending disables menu rows.
    await trigger(target).focus()
    recoveryFence.allowOnce(target, { sessionId: originalSelection.sessionId, ...expected })
    evidence.restoreSubmission = await commit(() => nativeOptions(target).evaluate((element, selection) => {
      element.dispatchEvent(new CustomEvent('dsh:prism:select-model', { bubbles: true, detail: selection }))
    }, expected), expected, models, target)
  }
  await closeNativeMenu(target)
  assert.deepEqual((await readNativeState(target)).current, expected, 'Restore the full native provider/model/effort tuple')
}
async function navigate(key, target = page) {
  if (await target.locator(`${ROOT}[data-stage-mode="fullscreen"]`).count()) {
    await picker(target).locator('[data-testid="ag-pp-stage-mode-btn"]').click()
    await target.waitForFunction(() => document.querySelector('#ag-prism-periodic-picker-root')?.getAttribute('data-stage-mode') === 'drawer')
  }
  const rows = target.locator('[data-sidebar-workspaces] [data-row-key^="session:"]:visible')
  const keys = await rows.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')))
  assert.ok(keys.includes(key), 'Saved synthetic native Session route must be visible')
  await rows.nth(keys.indexOf(key)).click()
  await target.waitForFunction(sessionId => document.querySelector('[data-conversation-content][data-content-phase="active"]')?.getAttribute('data-conversation-session') === sessionId,
    key.slice('session:'.length))
}

async function createControlPage() {
  // A separate context keeps recovery off the picker's document/renderer and input queue.
  controlContext = await browser.newContext(contextOptions)
  await configureContext(controlContext)
  controlPage = await controlContext.newPage()
  controlPage.on('pageerror', error => errors.push(sanitize(error.message)))
  await controlPage.goto(url.href, { waitUntil: 'domcontentloaded' })
  await controlPage.locator('[data-sidebar-root]').waitFor()
  return controlPage
}

async function quietWrites() {
  return observeSelectionQuiet({ records: () => writes, drain: drainWrites })
}

async function drainWrites(records = writes) {
  await boundedSelectionWait(Promise.all(records.map(async record => {
    try { await record.receipt }
    catch (error) { if (!record.blockedDuringRecovery) throw error }
  })), 'all admitted selection/settings receipts before page retirement')
}

async function recover() {
  recovering = true
  recoveryFence.engage() // Fence queued/late writes before touching either page.
  const recovery = evidence.recovery = { startedAt: Date.now(), steps: [] }
  let target = controlPage && !controlPage.isClosed() ? controlPage : await createControlPage()
  try {
    await apply({ enabled: true, language: 'zh-CN', lang: 'zh-CN', periodicModelPicker: 'off' }, target)
    recovery.steps.push('periodic disabled through independent native settings control page')
  } catch (error) {
    // Closing the old page below still retires its input queue. Never send Escape,
    // model changes, or settings changes into a renderer that already timed out.
    recovery.disableError = sanitize(error.message)
    errors.push('recovery disable: ' + sanitize(error.message))
  }
  // Preserve receipt evidence before closing the source page (closing may abort an
  // in-flight response while its Host write is still running). An uncertain receipt
  // fails recovery rather than racing an original-selection write against it.
  await drainWrites()
  await page.close({ runBeforeUnload: false })
  recovery.steps.push('picker page closed; old input queue retired')
  await context.close()
  if (recovery.disableError) {
    // The failed settings input may still be queued on this document. Retire it
    // too before restoring anything, then use a fresh authenticated native page.
    await controlContext.close()
    target = await createControlPage()
    recovery.steps.push('failed control document retired; fresh control page loaded')
  }
  recovery.beforeRestore = await quietWrites()
  if (originalSelection) {
    await revealDemonstrationChats(target)
    await navigate(originalSessionKey, target)
    cleanup.navigationRestored = true
    const models = evidence.actualCatalog.flatMap(group => group.models.map(model => ({ ...model, provider: group.id })))
    await restoreModel(models, target)
    const count = selections.length
    recovery.afterRestore = await quietWrites()
    assert.equal(selections.length, count, 'No queued/late selection may follow native restoration')
    const verified = (await readNativeState(target)).current
    assert.deepEqual(verified, originalSelection.selection, 'Exact native selection must survive the quiet interval')
    recovery.verifiedSelection = verified
    cleanup.modelRestored = true
  }
}

try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  original = await exportSettings()
  const baseline = { ...original.settings, enabled: true, language: 'zh-CN', lang: 'zh-CN', periodicModelPicker: 'standard',
    projectPartitions: 'off', sidebarStudio: 'off', sidebarNavFold: 'off', telemetryModule: 'on',
    motionLevel: 'standard', autoUpdate: 'off', thoughtTranslate: 'off', strictInputFocus: 'off' }
  await apply(baseline)
  await revealDemonstrationChats(page)
  const rows = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]:visible')
  const seeded = rows.filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  originalSessionKey = await seeded.first().getAttribute('data-row-key')
  await navigate(originalSessionKey)
  const state = await readNativeState()
  assert.ok(state.current && state.groups.length)
  const sessionId = await page.locator('[data-conversation-content][data-content-phase="active"]').getAttribute('data-conversation-session')
  assert.equal(sessionId, originalSessionKey.slice('session:'.length))
  originalSelection = { sessionId, selection: state.current }
  evidence.originalSelection = originalSelection
  evidence.sessionKey = originalSessionKey
  const models = state.groups.flatMap(group => group.models.map(model => ({ ...model, provider: group.id })))
  evidence.actualCatalog = state.groups
  checks.push('actual native popup/catalog read from the installed Host; original Session selection saved')
  assert.ok(models.length >= 2, 'The synthetic profile must have at least two actual native catalog models')
  const reasoner = [...models].sort((a, b) => (b.reasoning?.efforts.length ?? 0) - (a.reasoning?.efforts.length ?? 0))[0]
  assert.ok(reasoner.reasoning?.efforts.length >= 2, 'Require a real native model with multiple advertised reasoning efforts')
  const other = models.find(model => model.provider !== reasoner.provider || model.id !== reasoner.id)
  await createControlPage()
  await page.bringToFront()

  for (const mode of ['standard', 'keyboard3d']) {
    console.log('Verifying native periodic picker', mode)
    const values = { ...baseline, periodicModelPicker: mode }
    await apply(values)
    const before = await readNativeState(), startRequests = selections.length
    await openPicker(mode)
    const observed = new Set()
    const pages = await page.evaluate(() => Math.max(1, window.__agPrismPeriodicPicker?.getAuxPageCount?.() ?? 1))
    for (let index = 0; index < pages; index++) {
      for (const id of await picker().locator('button[data-aux-id][data-available="1"]').evaluateAll(buttons => buttons.map(button => button.getAttribute('data-aux-id')))) observed.add(id)
      if (pages > 1) await picker().locator(`button[data-page-index="${(index + 1) % pages}"]`).click()
    }
    assert.deepEqual([...observed].sort(), models.map(model => identity(model.provider, model.id)).sort())
    assert.equal(await picker().locator('button[data-ag-pp-z][data-available="1"], .ag-pp2d-cell[data-available="1"]').count(), 0,
      'Native display names cannot create Google element capabilities')
    await (await findModel(other)).focus()
    assert.equal(selections.length, startRequests, 'Opening, paging and focus do not select a model')
    const result = evidence.modes[mode] = { openingSelection: before.current, catalogIds: [...observed], status: await page.evaluate(() => window.__agPrismPeriodicPicker.getStatus()), submissions: [] }
    if (before.current.provider !== other.provider || before.current.model !== other.id) {
      result.submissions.push(await commitPicker(async () => activate(await findModel(other)), { provider: other.provider, model: other.id,
        ...other.reasoning?.defaultEffort === undefined ? {} : { reasoningEffort: other.reasoning.defaultEffort } }, models))
    }
    result.submissions.push(await commitPicker(async () => activate(await findModel(reasoner)),
      activation => expectedModelReturn(reasoner, mode, result, activation), models))
    await page.mouse.move(1, 1)
    result.completeEfforts = await assertEfforts(reasoner)
    let current = result.submissions.at(-1).accepted
    for (const effort of reasoner.reasoning.efforts) {
      if (current.reasoningEffort === effort.id) continue
      const expected = { provider: reasoner.provider, model: reasoner.id, reasoningEffort: effort.id }
      result.submissions.push(await commitPicker(async () => activate(await effortButton(effort.id)), expected, models))
      current = expected
    }
    result.rejection = await rejectOnce(reasoner, other, current, models)
    evidence.controlledFixtures.push({ mode, ...result.rejection })
    result.liveRefresh = await liveRefresh(values, mode)
    checks.push(`${mode}: exact real native model catalog, full reasoning ladder/labels, actual native commits, controlled refusal recovery, open catalog/telemetry refresh`)
    await closePicker(); await verifyCleanup(`${mode} Escape`)
    const native = await readNativeState()
    assert.deepEqual(native.current, current, 'The actual native menu retains the full accepted effort selection')
    await openPicker(mode)
    await apply({ ...values, periodicModelPicker: 'off' }, controlPage); await page.bringToFront()
    await verifyCleanup(`${mode} mode off`)
  }
  await apply(baseline)
  await openPicker('standard')
  const navigationTarget = await rows.evaluateAll((elements, originalKey) => elements.map(element => element.getAttribute('data-row-key')).find(key => key !== originalKey), originalSessionKey)
  assert.ok(navigationTarget, 'Require a second actual synthetic Session for navigation cleanup')
  const count = selections.length
  await navigate(navigationTarget)
  await verifyCleanup('native Session navigation')
  assert.equal(selections.length, count)
  await navigate(originalSessionKey)
  await trigger().waitFor({ state: 'visible' })
  cleanup.navigationRestored = true
  assert.equal(prompts, 0, 'The probe must never attempt a model prompt')
  assert.deepEqual(errors, [])
} catch (error) {
  failure = error
  evidence.failure = { phase: evidence.phase, stack: sanitize(error.stack) }
  let probeTimer
  try {
    evidence.failure.dom = await Promise.race([page.evaluate(() => {
      const root = document.getElementById('ag-prism-periodic-picker-root')
      return { root: root ? { rect: root.getBoundingClientRect().toJSON(), open: root.getAttribute('data-open'),
        display: getComputedStyle(root).display, visibility: getComputedStyle(root).visibility } : null,
        status: window.__agPrismPeriodicPicker?.getStatus?.(),
        chunks: performance.getEntriesByType('resource').filter(item => item.name.includes('client.periodic')).map(item => ({ path: new URL(item.name).pathname, duration: item.duration })),
      }
    }), new Promise(resolve => { probeTimer = setTimeout(() => resolve({ unavailable: 'Page evaluation exceeded 3000ms' }), 3000) })])
  } finally { clearTimeout(probeTimer) }
  errors.push(sanitize(error.message))
  await page.screenshot({ path: join(output, 'periodic-followup-failure.png'), timeout: 3000 }).catch(() => {})
} finally {
  if (original) {
    await recover().catch(error => {
      errors.push('recovery: ' + sanitize(error.message))
      evidence.restoreFailure = { phase: evidence.phase, stack: sanitize(error.stack) }
    })
    // Retire the old document even when drainage was uncertain; restoration must
    // never enqueue more work there. An uncertain model receipt stays a failure.
    if (!page.isClosed()) await page.close({ runBeforeUnload: false }).catch(error => errors.push('picker page close: ' + sanitize(error.message)))
    if (controlPage && !controlPage.isClosed()) {
      // A failed model restore must not prevent saved settings restoration. Retire
      // its document (including any timed-out input/import) and drain receipts first.
      let settingsTarget
      try {
        await drainWrites()
        await controlContext.close()
        const candidate = await createControlPage()
        await quietWrites()
        settingsTarget = candidate
      } catch (error) { errors.push('settings recovery preparation: ' + sanitize(error.message)) }
      if (settingsTarget) {
        await apply(original.settings, settingsTarget).then(async () => {
          const count = selections.length
          evidence.recovery.afterSettingsRestore = await quietWrites()
          assert.equal(selections.length, count, 'Restoring settings must not admit any late selectModel write')
          cleanup.settingsRestored = true
        }).catch(error => errors.push('settings restore: ' + sanitize(error.message)))
      } else errors.push('settings restore skipped: native write receipts remain uncertain')
    } else errors.push('settings restore skipped: no responsive control page')
  }
  evidence.selections = selections.map(({ request }) => selectionRequest(request))
  evidence.selectionReceipts = selections.map(({ request, page: owner, requestAt, responseAt, completedAt, receiptError, blockedDuringRecovery }) => ({
    page: owner === page ? 'picker' : 'control', selection: selectionRequest(request), requestAt, responseAt, completedAt, receiptError, blockedDuringRecovery,
  }))
  if (prompts) errors.push(`The probe attempted ${prompts} blocked model prompt(s)`)
  await browser.close().catch(error => errors.push('browser close: ' + sanitize(error.message)))
  await writeFile(join(output, 'periodic-followup.json'), JSON.stringify({ status: failure || errors.length ? 'failed' : 'passed', checks, errors, evidence, prompts, cleanup }, null, 2))
}
if (failure) throw new Error(sanitize(failure.message))
assert.deepEqual(errors, [])
assert.ok(cleanup.settingsRestored && cleanup.modelRestored && cleanup.navigationRestored)
console.log(JSON.stringify({ checks, errors, prompts, cleanup, receipt: 'periodic-followup.json' }, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
