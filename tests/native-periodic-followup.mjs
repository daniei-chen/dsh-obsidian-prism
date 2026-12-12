/** Existing synthetic Host on 5193 only. No Host startup, provider startup or prompt submission.
 * Run serially after installing the current build. PRISM_CONTENT_HOME is supplied by the
 * isolated Host runner (PRISM_BROWSER_TEST_HOME is also accepted); settings/model restore
 * uses real native UI. The single rejected RPC per mode is explicitly a controlled fixture.
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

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

const checks = [], errors = [], evidence = { phase: 'startup', settingsImports: [], modes: {}, selectionTimings: [], controlledFixtures: [], limits: [
  'No fabricated model, effort, benchmark, token count, capacity, rate or pulse. The catalog is read from the actual Host.',
  'Catalog refresh uses actual settings/document-updated invalidation and an unmodified modelCatalog response. A changing provider roster is not manufactured.',
  'Controlled rejection tests a real native pending/error path but does not certify an actual permission denial or provider outage.',
] }
const cleanup = { settingsRestored: false, modelRestored: false, navigationRestored: false }
let prompts = 0, original, originalSelection, originalSessionKey, failure, catalogLoads = 0
const selections = []
const selectionRequest = request => request.postDataJSON().payload.args.request
const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
const ROOT = '#ag-prism-periodic-picker-root'
const ACTIVE = '[data-conversation-content][data-content-phase="active"]'
const TRIGGER = `${ACTIVE} [data-composer-card] button[aria-haspopup="menu"]:has([data-provider-id][data-model-id])`
const SELECT = '/api/session/selectModel'
const isSelection = request => new URL(request.url()).pathname === SELECT
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1120, height: 760 }, serviceWorkers: 'block', reducedMotion: 'no-preference' })
context.setDefaultTimeout(15000)
await context.addInitScript(() => {
  window.__periodicFollowup = { revision: 0, state: null }
  document.addEventListener('dsh:prism:model-state', event => {
    if (!event.detail?.open) return
    window.__periodicFollowup.state = JSON.parse(JSON.stringify(event.detail))
    window.__periodicFollowup.revision++
  }, true)
  // Capture before the picker handles Space. A native refresh can land between focus and click.
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-aux-id]')
    const picker = button?.closest('#ag-prism-periodic-picker-root')
    if (!picker) return
    window.__periodicFollowup.activation = {
      id: button.getAttribute('data-aux-id'),
      sessionBanner: picker.querySelector('[data-testid="ag-pp-session-banner"]')?.textContent,
      previewEffort: picker.querySelector('button[data-ag-pp-effort][aria-checked="true"]')?.getAttribute('data-ag-pp-effort'),
    }
  }, true)
})
await context.route('**/*', async route => {
  const target = new URL(route.request().url())
  if (/\/api\/session\/prompt(?:\/|$)/.test(target.pathname)) { prompts++; await route.abort(); return }
  if (target.origin !== url.origin && !['data:', 'blob:', 'about:'].includes(target.protocol)) { await route.abort(); return }
  await route.continue()
})
const page = await context.newPage()
page.on('pageerror', error => errors.push(sanitize(error.message)))
page.on('request', request => {
  if (isSelection(request)) selections.push({ request, at: Date.now() })
})
page.on('response', response => { if (new URL(response.url()).pathname === '/api/session/modelCatalog' && response.ok()) catalogLoads++ })
let controlPage
const picker = () => page.locator(ROOT)
const trigger = () => page.locator(TRIGGER)
const nativeOptions = () => page.locator('[data-prism-native-model]')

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
}
async function closePicker() {
  await page.keyboard.press('Escape')
  await picker().waitFor({ state: 'detached' })
}
async function closeNativeMenu() {
  // ModelSelect owns the portal. Pending can blur a disabled row and close it already.
  if (await trigger().getAttribute('aria-expanded') === 'true') await trigger().press('Escape')
  await page.locator(`${TRIGGER}[aria-expanded="false"]`).waitFor({ state: 'attached' })
  await nativeOptions().waitFor({ state: 'detached' })
}
async function openNativeMenu() {
  if (await picker().count()) await closePicker()
  await page.locator(`${TRIGGER}:enabled[aria-busy="false"]`).waitFor({ state: 'visible' })
  assert.equal(await page.locator(ACTIVE).getAttribute('data-conversation-session'), originalSessionKey.slice('session:'.length))
  await closeNativeMenu()
  const revision = await page.evaluate(() => window.__periodicFollowup.revision)
  await trigger().click()
  await page.waitForFunction(({ previous, trigger }) => {
    const button = document.querySelector(trigger)
    const { revision, state } = window.__periodicFollowup
    return button?.getAttribute('aria-expanded') === 'true' && document.querySelector('[role="menu"] [data-prism-native-model]')
      && revision > previous && state.current && state.groups.length && !state.locked && !state.selecting
  }, { previous: revision, trigger: TRIGGER })
  await nativeOptions().waitFor({ state: 'visible' })
  return page.evaluate(() => window.__periodicFollowup.state)
}
async function readNativeState() {
  evidence.phase = 'read actual native model popup/catalog'
  const state = await openNativeMenu()
  await closeNativeMenu()
  return state
}
async function openPicker(mode) {
  evidence.phase = `open ${mode} from actual native model popup`
  await openNativeMenu()
  await page.getByRole('button', { name: mode === 'standard' ? '元素周期表 · 2D' : '元素周期表 · 3D 模型键盘', exact: true }).click()
  await picker().waitFor({ state: 'visible' })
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
async function waitNativeSelection(selection, models) {
  const model = models.find(model => model.provider === selection.provider && model.id === selection.model)
  const effort = model.reasoning?.efforts.find(effort => effort.id === selection.reasoningEffort)
  await page.waitForFunction(({ selection, effort, trigger }) => {
    const button = document.querySelector(trigger)
    const label = button?.querySelector('[data-provider-id][data-model-id]')
    return button && !button.disabled && button.getAttribute('aria-busy') === 'false' && label?.getAttribute('data-provider-id') === selection.provider
      && label.getAttribute('data-model-id') === selection.model && (!effort || button.getAttribute('aria-label')?.includes(effort))
  }, { selection, effort: effort?.name, trigger: TRIGGER })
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
  // Playwright retains the response on its Request even if WebGL delayed the keyboard action.
  const receipt = await boundedSelectionWait(request.response(), 'selectModel response')
  if (!receipt) throw new Error(`selectModel failed: ${request.failure()?.errorText ?? 'missing response'}`)
  assert.equal(receipt.status(), 200)
  return boundedSelectionWait(receipt.json(), 'selectModel response body')
}
async function commit(action, expected, models) {
  evidence.phase = typeof expected === 'function' ? 'native model return' : `native select ${JSON.stringify(expected)}`
  const start = selections.length, startedAt = Date.now()
  const timing = { requestNumber: start + 1 }
  evidence.selectionTimings.push(timing)
  await action()
  timing.actionMs = Date.now() - startedAt
  if (typeof expected === 'function') {
    expected = expected(await page.evaluate(() => window.__periodicFollowup.activation))
    evidence.phase = `native select ${JSON.stringify(expected)}`
  }
  // The listener predates the action. Give a late dispatch its own deadline and never replay a key.
  if (!selections[start]) await page.waitForRequest(isSelection, { timeout: 30_000 })
  const { request, at } = selections[start]
  timing.requestAfterMs = at - startedAt
  const envelope = await selectionResponse(request)
  timing.receiptAfterMs = Date.now() - startedAt
  assert.deepEqual(selectionRequest(request), { sessionId: originalSelection.sessionId, ...expected })
  assert.equal(envelope.result.ok, true, JSON.stringify(envelope.result.error))
  assert.deepEqual(envelope.result.value.selected, expected)
  await waitNativeSelection(expected, models)
  assert.equal(selections.length - start, 1, 'Each selection must send exactly one selectModel request')
  return { request: expected, accepted: envelope.result.value.selected }
}
async function commitPicker(action, expected, models) {
  const submission = await commit(action, expected, models)
  await waitPickerSelection(submission.accepted)
  return submission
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
async function restoreModel(models) {
  evidence.phase = 'restore original Session selection from the native menu'
  await page.bringToFront()
  const state = await openNativeMenu()
  const expected = originalSelection.selection
  if (!isDeepStrictEqual(state.current, expected)) {
    // Match ModelSelect.submit: keep focus on the trigger while pending disables menu rows.
    await trigger().focus()
    evidence.restoreSubmission = await commit(() => nativeOptions().evaluate((element, selection) => {
      element.dispatchEvent(new CustomEvent('dsh:prism:select-model', { bubbles: true, detail: selection }))
    }, expected), expected, models)
    await closeNativeMenu()
    assert.deepEqual((await readNativeState()).current, expected)
  } else await closeNativeMenu()
  cleanup.modelRestored = true
}
async function navigate(key) {
  if (await page.locator(`${ROOT}[data-stage-mode="fullscreen"]`).count()) {
    await picker().locator('[data-testid="ag-pp-stage-mode-btn"]').click()
    await page.waitForFunction(() => document.querySelector('#ag-prism-periodic-picker-root')?.getAttribute('data-stage-mode') === 'drawer')
  }
  const rows = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]:visible')
  const keys = await rows.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')))
  assert.ok(keys.includes(key), 'Saved synthetic native Session route must be visible')
  await rows.nth(keys.indexOf(key)).click()
  await page.waitForFunction(sessionId => document.querySelector('[data-conversation-content][data-content-phase="active"]')?.getAttribute('data-conversation-session') === sessionId,
    key.slice('session:'.length))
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
  controlPage = await context.newPage()
  controlPage.on('pageerror', error => errors.push(sanitize(error.message)))
  await controlPage.goto(url.href, { waitUntil: 'domcontentloaded' }); await controlPage.locator('[data-sidebar-root]').waitFor()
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
  await restoreModel(models)
  assert.equal(prompts, 0, 'The probe must never attempt a model prompt')
  assert.deepEqual(errors, [])
} catch (error) {
  failure = error
  evidence.failure = { phase: evidence.phase, stack: sanitize(error.stack) }
  errors.push(sanitize(error.message))
  await page.screenshot({ path: join(output, 'periodic-followup-failure.png') }).catch(() => {})
} finally {
  if (originalSelection && !cleanup.modelRestored) {
    // Restore with the same enabled native options slot before importing any saved settings.
    try {
      await page.bringToFront()
      if (await picker().count()) await closePicker()
      if (await page.getByRole('dialog', { name: '设置', exact: true }).isVisible()) await page.keyboard.press('Escape')
      const active = await page.evaluate(selector => document.querySelector(selector)?.getAttribute('data-conversation-session'), ACTIVE)
      if (active !== originalSelection.sessionId) await navigate(originalSessionKey)
      cleanup.navigationRestored = true
    } catch (error) { errors.push('navigation restore: ' + sanitize(error.message)) }
    await restoreModel(evidence.actualCatalog.flatMap(group => group.models.map(model => ({ ...model, provider: group.id })))).catch(error => {
      errors.push('model restore: ' + sanitize(error.message))
      evidence.restoreFailure = { phase: evidence.phase, stack: sanitize(error.stack) }
    })
  }
  if (original) {
    const target = controlPage && !controlPage.isClosed() ? controlPage : page
    await apply(original.settings, target).then(() => { cleanup.settingsRestored = true }).catch(error => errors.push('settings restore: ' + sanitize(error.message)))
  }
  evidence.selections = selections.map(({ request }) => selectionRequest(request))
  await browser.close().catch(error => errors.push('browser close: ' + sanitize(error.message)))
  await writeFile(join(output, 'periodic-followup.json'), JSON.stringify({ status: failure || errors.length ? 'failed' : 'passed', checks, errors, evidence, prompts, cleanup }, null, 2))
}
if (failure) throw new Error(sanitize(failure.message))
assert.deepEqual(errors, [])
assert.ok(cleanup.settingsRestored && cleanup.modelRestored && cleanup.navigationRestored)
console.log(JSON.stringify({ checks, errors, prompts, cleanup, receipt: 'periodic-followup.json' }, null, 2))
