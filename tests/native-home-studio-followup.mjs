/**
 * Serial acceptance against an EXISTING synthetic Host on 5193. Starts only headless
 * Chromium; never starts/stops a Host/provider, builds/installs or sends a prompt.
 * Native UI may create/reuse real empty Sessions in the confined synthetic profile;
 * create payload shapes and returned IDs are recorded, never fabricated. Main supplies
 * PRISM_PROBE_URL, PRISM_PROBE_OUTPUT and
 * PRISM_CONTENT_HOME (or PRISM_BROWSER_TEST_HOME), then runs this file serially.
 * Cache probes only observe installed product calls and read existing browser data.
 * Nonempty actual native data, product local+IDB writes and persisted reload snapshots
 * are required. Product readFull is verified when observed; already-ready native
 * replacement needs no extra read and leaves loading hydration explicitly unaccepted.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193', 'Use the existing isolated Host on 5193')
assert.ok(process.env.PRISM_PROBE_OUTPUT, 'Set PRISM_PROBE_OUTPUT')
const syntheticHome = process.env.PRISM_CONTENT_HOME ?? process.env.PRISM_BROWSER_TEST_HOME
assert.ok(syntheticHome, 'Supply the isolated Host synthetic profile')
const boundary = await realpath(resolve('.artifacts')), home = await realpath(resolve(syntheticHome))
function within(parent, child) {
  const suffix = relative(parent, child)
  return suffix !== '' && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`)
}
assert.ok(within(boundary, home), 'Only a synthetic profile inside .artifacts is allowed')
const output = resolve(process.env.PRISM_PROBE_OUTPUT)
assert.ok(within(boundary, output), 'Keep followup output inside .artifacts')
let ancestor = output
for (;;) {
  try { ancestor = await realpath(ancestor); break }
  catch (error) { if (error.code !== 'ENOENT') throw error; ancestor = dirname(ancestor) }
}
assert.ok(ancestor === boundary || within(boundary, ancestor), 'Output ancestor must resolve inside .artifacts')
assert.ok(output !== home && !within(home, output) && !within(output, home)
  && ancestor !== home && !within(home, ancestor), 'Output must be separate from the synthetic profile')
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providers = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providers.length && providers.every(provider => provider.origin === 'http://127.0.0.1:5192'),
  'Require only the existing synthetic loopback providers; this runner starts none')
await mkdir(output, { recursive: true })
const outputReal = await realpath(output)
assert.ok(within(boundary, outputReal) && outputReal !== home && !within(home, outputReal) && !within(outputReal, home))

const PANEL = '[data-ag-cs-home-panel]'
const EXPAND = '[data-prism-home-expand]'
const SIDE = '[data-prism-home-quota-side]'
const CACHE = 'dsh:prism:usageRollup:v1'
const DB = 'dsh-prism-home-studio-v1'
const EXPANDED = 'ag_prism_home_studio_expanded'
const checks = [], errors = []
const evidence = { phase: 'startup', cases: [], settingsImports: [], nativeReads: [], nativeBlankCreates: [], homeEntries: [], scopes: [], limits: [
  'Existing synthetic Host and actual native Session data only. Native UI lifecycle/New Session may create or reuse real empty Sessions in the confined .artifacts profile. Only unmodified browser create requests with native identity/location/preset fields are allowed; prompt/fork/model/permission/delete mutations remain blocked. No compiler/module injection, test collector or forged quota/cache/Session/response.',
  'Storage wrappers forward the exact receiver/arguments/result; observations are bounded and the inspector excludes its own IDB gets. No cache data is seeded or written by the probe.',
  'Overflow/cold-tier pressure, failures and stale hydration remain unit coverage; the runner does not create usage to reach them.',
  'Persistence means reload in the same fresh Chromium context, not browser-process/OS restart, cross-window concurrency or durable native backup.',
] }
const cleanup = { settingsRestored: false, settingsDraftRestored: false, expansionPreferenceRestored: false,
  navigationRestored: false, browserClosed: false, browserCache: 'fresh disposable context; no shared browser profile',
  localDraft: 'unsubmitted local drafts end with the browser context; native-created empty Sessions may remain in the isolated profile',
  nativeBlankSessions: { profile: relative(boundary, home), policy: 'retain actual created/reused empty Sessions in the confined synthetic profile; never delete Sessions', returnedIds: [] },
  nativeSessionModelPermissionWrites: 0, forbiddenNativeWrites: 0 }
const nativeIds = new Set(), existingBlankIds = new Set(), catalogIds = new Set(), localDraftIds = new Set(), nativeBlankCreateIds = new Set(), nativeBlankState = new Map(), responseReads = new Set(), forbidden = []
const CASE_IDS = ['desktop-toggle', 'rapid-aria', 'quota-absence', 'narrow-390', 'native-cache-persistence', 'native-cache-reload']
let browser, context, page, original, originalDraft, originalExpansion, initialRoute, failure, prompts = 0
const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/gi, '$1[redacted]')
const sha = value => createHash('sha256').update(value).digest('hex')
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  return value
}
const fingerprint = value => sha(JSON.stringify(canonical(value)))
function requestShape(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, requestShape(item)])) : typeof value
}
function blankCreateRequest(request) {
  assert.equal(new URL(request.url()).origin, url.origin)
  assert.equal(request.method(), 'POST', 'Native empty create must be a POST')
  assert.ok(['fetch', 'xhr'].includes(request.resourceType()), 'Only the native browser UI may create an empty Session')
  assert.equal(request.frame().page().context(), context)
  assert.equal(new URL(request.frame().url()).origin, url.origin)
  const body = request.postDataJSON(), args = body?.payload?.args, values = args?.request
  assert.ok(args && typeof args === 'object' && !Array.isArray(args))
  assert.deepEqual(Object.keys(args), ['request'], 'Native create may carry only its request argument')
  assert.ok(values && typeof values === 'object' && !Array.isArray(values), 'Require the actual native create request object')
  for (const [key, value] of Object.entries(values)) {
    assert.ok(['sessionId', 'workspaceId', 'cwd', 'agentPreset'].includes(key), `Unexpected native create field ${key}`)
    assert.equal(typeof value, 'string', `Native create ${key} must be a string`)
  }
  assert.ok(!(Object.hasOwn(values, 'workspaceId') && Object.hasOwn(values, 'cwd')), 'Native create location must be unambiguous')
  return { requestShape: requestShape(body), request: values }
}
function observeBlankCreate(request, record) {
  const knownBefore = new Set(nativeIds)
  let timer
  const pending = Promise.race([
    (async () => {
      const response = await request.response()
      assert.ok(response, 'Native create must receive a real Host response')
      record.httpStatus = response.status()
      const body = await response.json(), value = body.result?.ok === true ? body.result.value : null
      assert.equal(response.status(), 200); assert.equal(body.result?.ok, true, 'Native empty create must be accepted')
      assert.ok(typeof value?.sessionId === 'string' && value.sessionId, 'Native create must return its actual Session ID')
      return value.sessionId
    })(),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Native empty create response timeout')), 10000) }),
  ]).then(id => {
    record.returnedSessionId = id
    record.previouslyObservedInNativeList = knownBefore.has(id)
    record.status = 'accepted-created-or-reused'
    nativeBlankCreateIds.add(id)
    const observed = nativeBlankState.get(id)
    if (observed) { assert.equal(observed.blank, true, 'Returned Session must remain blank'); assert.equal(observed.running, false) }
  }).catch(error => {
    record.status = 'failed'; record.error = sanitize(error.message)
    errors.push(`Native empty create: ${record.error}`)
  }).finally(() => { clearTimeout(timer); responseReads.delete(pending) })
  responseReads.add(pending)
}
function passed(id, detail) { checks.push(detail); evidence.cases.push({ id, status: 'passed', detail }) }
function scoped(id, reason) {
  assert.ok(!id.startsWith('native-cache-'), 'Cache production/reload acceptance must never be scoped')
  evidence.cases.push({ id, status: 'not-exercised', reason })
  evidence.scopes.push({ id, reason })
}
async function restore(label, action) {
  try { await action(); cleanup[label] = true }
  catch (error) { errors.push(`${label}: ${sanitize(error.message)}`); failure ??= error }
}
async function settings() {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: '账号菜单', exact: true })
    if (!await account.isVisible()) await page.locator('[data-sidebar-opener]').click()
    await account.click()
    const entry = page.getByRole('menuitem', { name: '设置', exact: true })
    await entry.waitFor({ state: 'visible' })
    await entry.click()
    await dialog.waitFor({ state: 'visible' })
  }
  // The native settings host can replace the whole Prism subtree while it
  // hydrates. Resolve controls from the live document rather than retaining
  // handles from the first section render.
  if (!await page.locator('[data-prism-settings-section]').isVisible()) {
    const prism = page.getByRole('dialog', { name: '设置', exact: true })
      .getByRole('button', { name: 'Prism 主题', exact: true })
    await prism.waitFor({ state: 'visible' })
    await prism.click()
  }
  const config = page.locator('[data-prism-tab="config"]:visible').first()
  await config.waitFor({ state: 'visible' })
  if (await config.getAttribute('aria-selected') !== 'true') await config.click()
  await page.locator('[data-prism-export]:visible').first().waitFor({ state: 'visible' })
  await page.locator('[data-prism-import-file]').first().waitFor({ state: 'attached' })
  return dialog
}
async function closeSettings(dialog) {
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  await dialog.waitFor({ state: 'hidden' })
}
async function exportSettings() {
  const dialog = await settings()
  originalDraft ??= await dialog.locator('textarea').inputValue()
  await dialog.locator('[data-prism-export]').click()
  const result = JSON.parse(await dialog.locator('textarea').inputValue())
  await closeSettings(dialog)
  // Never round-trip exported/redacted auxiliary credentials or native appearance.
  return { settings: result.settings }
}
async function apply(values, restoring = false) {
  const dialog = await settings()
  await dialog.locator('[data-prism-export]').click()
  const before = JSON.parse(await dialog.locator('textarea').inputValue()).settings
  const changedKeys = Object.keys(values).filter(key => !isDeepStrictEqual(before[key], values[key]))
  const record = { restoring, changedKeys, status: 'started' }
  evidence.settingsImports.push(record)
  if (changedKeys.length) {
    const receipt = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate')
      .then(response => ({ response }), error => ({ error }))
    await dialog.locator('[data-prism-import-file]').setInputFiles({ name: 'home-studio-followup-settings.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ settings: values })) })
    const settled = await receipt
    if (settled.error) {
      record.status = 'failed'
      record.visibleStatus = await dialog.locator('[data-prism-config-status]').textContent()
      throw new Error(`${evidence.phase}: ${settled.error.message}; ${record.visibleStatus}`)
    }
    assert.equal(settled.response.status(), 200)
    const body = await settled.response.json()
    assert.equal(body.result?.ok, true, 'Native settings mutation must accept the import')
    await page.waitForFunction(() => [
      '配置已安全校验并导入', '設定已安全驗證並匯入', 'Configuration validated and imported',
      '設定を検証して読み込みました', '구성이 검증되어 적용되었습니다', 'Configuracion validada e importada',
      'Configuration validee et importee', 'Konfiguration geprueft und importiert', 'Yapilandirma dogrulandi ve ice aktarildi',
    ].includes(document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
    await dialog.locator('[data-prism-export]').click()
    const saved = JSON.parse(await dialog.locator('textarea').inputValue()).settings
    for (const [key, value] of Object.entries(values)) assert.deepEqual(saved[key], value, `Saved setting ${key}`)
  }
  record.status = changedKeys.length ? 'accepted-and-export-verified' : 'already-current-export-verified'
  await closeSettings(dialog)
}
async function settle(expanded) {
  await page.waitForFunction(({ panel, expanded }) => {
    const node = document.querySelector(panel), button = node?.querySelector('[data-prism-home-expand]')
    return node && button && (node.getAttribute('data-expanded') === '1') === expanded
      && button.getAttribute('aria-expanded') === String(expanded) && !node.hasAttribute('data-ag-hs-anim')
      && !node.style.clipPath && !node.style.transform && !node.style.willChange
  }, { panel: PANEL, expanded })
}
async function expanded(value) {
  const panel = page.locator(PANEL)
  if ((await panel.getAttribute('data-expanded') === '1') !== value) await panel.locator(EXPAND).click()
  await settle(value)
}
async function overview() {
  await page.locator(`${PANEL} [data-prism-home-tab="overview"]`).click()
}
async function ensureHomeEntry() {
  const visible = () => page.locator(PANEL).waitFor({ state: 'visible', timeout: 5000 }).then(() => true, error => {
    if (error.name !== 'TimeoutError') throw error
    return false
  })
  if (await visible()) return
  await Promise.all([...responseReads])
  // Prefer an existing native blank. Native UI may create/reuse a real empty
  // Session in the isolated profile; no direct create request is issued here.
  const rows = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]:visible')
  const keys = await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-row-key')))
  const key = keys.find(value => existingBlankIds.has(value.slice('session:'.length)))
  const entry = { nativeBlankSessionsObserved: existingBlankIds.size, visibleExistingBlankFound: Boolean(key),
    clickedNativeNewSession: false }
  evidence.homeEntries.push(entry)
  if (key) {
    await rows.nth(keys.indexOf(key)).click()
    if (await visible()) return
  }
  const opener = page.locator('[data-sidebar-new-session]:visible').first()
  if (!await opener.isVisible()) {
    await page.locator('[data-sidebar-opener]').click()
    await opener.waitFor({ state: 'visible' })
  }
  entry.clickedNativeNewSession = true
  const createsBefore = evidence.nativeBlankCreates.length
  await opener.click()
  await page.locator(PANEL).waitFor({ state: 'visible' })
  await Promise.all([...responseReads])
  const id = await page.locator(PANEL).evaluate(node => node.closest('[data-conversation-session]')?.getAttribute('data-conversation-session') ?? null)
  if (id && !nativeIds.has(id) && !nativeBlankCreateIds.has(id)) localDraftIds.add(id)
  entry.localDraftIdentityObserved = Boolean(id && localDraftIds.has(id))
  entry.nativeBlankCreateReturnedIds = evidence.nativeBlankCreates.slice(createsBefore).map(record => record.returnedSessionId).filter(Boolean)
  assert.equal(await page.locator('[data-composer-stop]:visible').count(), 0)
  const editors = await page.locator('[data-conversation-content][data-content-phase="active"] [data-composer-input]:visible').allTextContents()
  assert.ok(editors.every(text => text.trim() === ''), 'Native draft entry must remain empty')
  assert.equal(prompts, 0); assert.deepEqual(forbidden, [])
}
async function surface() {
  return page.locator(PANEL).evaluate(node => {
    const body = node.querySelector('[data-prism-home-body]'), side = node.querySelector('[data-prism-home-quota-side]')
    const rect = node.getBoundingClientRect()
    return { width: node.clientWidth, scrollWidth: node.scrollWidth, left: rect.left, right: rect.right, viewport: innerWidth,
      columns: getComputedStyle(body).gridTemplateColumns.split(/\s+/).filter(Boolean),
      expanded: node.getAttribute('data-expanded'), aria: node.querySelector('[data-prism-home-expand]')?.getAttribute('aria-expanded'),
      region: side && { tag: side.tagName, role: side.getAttribute('role'), label: side.getAttribute('aria-label'), insideAside: Boolean(side.closest('aside')) },
      overview: node.querySelector('[data-prism-home-tab="overview"]')?.getAttribute('aria-selected'),
      emptyUsage: Boolean(node.querySelector('[data-prism-home-empty="overview"]')),
      // Omit updated-at captions; compare only stable actual rendered usage, not a generated expectation.
      usage: node.querySelector('[role="tabpanel"]:not([hidden])')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      motion: { panel: node.getAttribute('data-motion'), root: document.documentElement.getAttribute('data-ag-cs-motion'),
        performance: document.documentElement.getAttribute('data-ag-cs-perf-mode'), battery: document.documentElement.getAttribute('data-ag-cs-battery-saving') } }
  })
}
async function quotaSurface() {
  return page.locator(PANEL).evaluate(node => {
    const root = node.querySelector('[data-prism-home-quota-side]') ?? node.querySelector('[role="tabpanel"]:not([hidden])')
    return { empty: Boolean(root?.querySelector('[data-prism-home-empty="quotas"]')),
      sync: root?.querySelectorAll('[data-ag-hs-sync]').length ?? 0, meters: root?.querySelectorAll('[role="meter"]').length ?? 0,
      pools: root?.querySelectorAll('[data-prism-quota-card]').length ?? 0,
      poolCount: root?.querySelector('[data-prism-home-pool-count]')?.textContent ?? null,
      text: root?.querySelector('[data-prism-home-empty="quotas"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      numericClaims: [...(root?.querySelectorAll('[role="meter"], [data-prism-quota-reset]') ?? [])].map(el => ({
        value: el.getAttribute('aria-valuenow'), reset: el.getAttribute('datetime') })) }
  })
}
function noQuotaClaims(value) {
  assert.equal(value.empty, true)
  assert.equal(value.sync, 0, 'No real refresh capability means no refresh control')
  assert.equal(value.pools, 0); assert.equal(value.meters, 0); assert.equal(value.poolCount, null)
  assert.deepEqual(value.numericClaims, [])
  assert.ok(value.text.length > 0, 'Native no-capability state must explain the absence')
  assert.ok(!/\d\s*%/.test(value.text), 'No-capability text must not invent remaining capacity')
}

// Read-only inspector: enumerate first and abort an upgrade so this probe cannot create a DB.
async function cacheSnapshot() {
  return page.evaluate(async ({ key, dbName }) => {
    const observations = window.__homeStudioFollowup
    const local = localStorage.getItem(key)
    if (!indexedDB.databases) return { local, row: null, scope: 'indexedDB.databases unavailable; no speculative open' }
    const names = await indexedDB.databases()
    if (!names.some(db => db.name === dbName)) return { local, row: null, scope: 'Product database does not exist' }
    return new Promise(resolveSnapshot => {
      let db, tx, finished = false
      const finish = result => {
        if (finished) return
        finished = true; clearTimeout(timer); db?.close(); resolveSnapshot({ local, ...result })
      }
      const timer = setTimeout(() => { finish({ row: null, error: 'Read-only cache inspection timeout' }); try { tx?.abort() } catch {} }, 5000)
      const open = indexedDB.open(dbName)
      open.onupgradeneeded = () => { open.transaction?.abort(); finish({ row: null, error: 'Database disappeared before read; upgrade aborted' }) }
      open.onerror = open.onblocked = () => finish({ row: null, error: 'Read-only cache open failed/blocked' })
      open.onsuccess = () => {
        db = open.result
        if (finished) { db.close(); return }
        if (!db.objectStoreNames.contains('scopes')) { finish({ row: null, error: 'Product scopes store missing' }); return }
        try {
          tx = db.transaction('scopes', 'readonly')
          let get
          observations.inspect = true
          try { get = tx.objectStore('scopes').get(key) } finally { observations.inspect = false }
          tx.oncomplete = () => finish({ row: get.result ?? null })
          tx.onerror = tx.onabort = () => finish({ row: null, error: 'Read-only cache transaction failed' })
        } catch (error) { finish({ row: null, error: error.message }) }
      }
    })
  }, { key: CACHE, dbName: DB })
}
function cacheSummary(snapshot) {
  const local = snapshot.local === null ? null : JSON.parse(snapshot.local)
  const full = snapshot.row ? JSON.parse(snapshot.row.full) : null
  return { localChars: snapshot.local?.length ?? 0, localRecords: local && Object.keys(local).length,
    localSha256: snapshot.local === null ? null : sha(snapshot.local), fullRecords: full && Object.keys(full).length,
    fullSha256: full && fingerprint(full), manifestMatches: snapshot.row ? snapshot.row.v === 1 && snapshot.row.local === snapshot.local : null,
    scope: snapshot.scope, error: snapshot.error }
}
function checkedRecords(snapshot) {
  assert.ok(!snapshot.error, snapshot.error)
  assert.ok(typeof snapshot.local === 'string', 'Actual product local snapshot is required')
  assert.equal(snapshot.row?.v, 1, `Actual committed product IDB snapshot is required: ${snapshot.scope ?? 'row missing'}`)
  assert.equal(snapshot.row.local, snapshot.local, 'Product full-tier manifest must match the actual local snapshot')
  assert.ok(snapshot.local.length <= 72_000)
  const local = JSON.parse(snapshot.local), full = JSON.parse(snapshot.row.full)
  const ids = Object.keys(full)
  assert.ok(ids.length >= 1 && ids.length <= 600, 'Require a nonempty bounded native full snapshot; overflow remains unit scope')
  const real = id => nativeIds.has(id) || catalogIds.has(id)
  const stable = id => real(id) && !nativeBlankCreateIds.has(id)
  const drafts = [], createdBlanks = []
  for (const [id, rec] of Object.entries(full)) {
    assert.equal(rec.sessionId, id); assert.ok(rec.days && typeof rec.days === 'object'); assert.equal(rec._cold, undefined)
    if (real(id) && !nativeBlankCreateIds.has(id)) continue
    assert.ok(nativeBlankCreateIds.has(id) || localDraftIds.has(id), 'Every persisted record must be attributable to actual native data, a real UI create response or the observed native empty draft')
    assert.deepEqual(rec.days, {}, 'Native empty Session/draft must have no usage buckets')
    assert.equal(rec.calls, 0); assert.equal(rec.hasModelDetail, false)
    assert.ok(rec.usageObservation?.tokens == null || rec.usageObservation.tokens === 0, 'Native empty Session/draft cannot create measured usage')
    if (nativeBlankCreateIds.has(id)) createdBlanks.push(id)
    else drafts.push(id)
  }
  assert.ok(ids.some(id => nativeIds.has(id) && stable(id)), 'Effective fixture must retain at least one actual Host Session independent of this runner\'s empty creations/drafts')
  for (const [id, rec] of Object.entries(local)) assert.deepEqual(rec, full[id], 'Local hot tier must contain exact product full-tier records')
  return { local, full, nativeLocal: Object.fromEntries(Object.entries(local).filter(([id]) => stable(id))),
    nativeFull: Object.fromEntries(Object.entries(full).filter(([id]) => stable(id))), localDrafts: drafts, createdBlanks }
}

try {
  browser = await chromium.launch({ headless: true })
  context = await browser.newContext({ viewport: { width: 1120, height: 900 }, serviceWorkers: 'block', reducedMotion: 'no-preference' })
  context.setDefaultTimeout(15000)
  await context.addInitScript(({ cache, dbName }) => {
    const probe = window.__homeStudioFollowup = { localWrites: [], idbWrites: [], idbReads: [], clicks: [], inspect: false }
    const bounded = (list, value) => { list.push(value); if (list.length > 24) list.shift() }
    const stack = () => new Error().stack?.split('\n').slice(2, 7).join('\n')
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (...args) {
      const result = Reflect.apply(setItem, this, args)
      if (this === window.localStorage && args[0] === cache) bounded(probe.localWrites, { chars: String(args[1]).length, at: performance.now(), stack: stack() })
      return result
    }
    for (const method of ['put', 'get']) {
      const original = IDBObjectStore.prototype[method]
      IDBObjectStore.prototype[method] = function (...args) {
        const request = Reflect.apply(original, this, args)
        const key = method === 'put' ? args[1] : args[0]
        if (!probe.inspect && this.transaction.db.name === dbName && this.name === 'scopes' && key === cache) {
          const record = { at: performance.now(), stack: stack(), requestSucceeded: false, completed: false }
          bounded(method === 'put' ? probe.idbWrites : probe.idbReads, record)
          request.addEventListener('success', () => {
            record.requestSucceeded = true
            if (method === 'get') {
              record.full = request.result?.full ?? null; record.version = request.result?.v ?? null
              record.manifestMatches = request.result?.local === localStorage.getItem(cache)
            }
          })
          this.transaction.addEventListener('complete', () => { record.completed = record.requestSucceeded })
          this.transaction.addEventListener('abort', () => { record.error = 'transaction aborted' })
          request.addEventListener('error', () => { record.error = request.error?.name ?? 'request failed' })
        }
        return request
      }
    }
    document.addEventListener('click', event => {
      const button = event.target.closest?.('[data-prism-home-expand]'), panel = button?.closest('[data-ag-cs-home-panel]')
      if (!panel) return
      const read = () => ({ expanded: panel.getAttribute('data-expanded'), aria: button.getAttribute('aria-expanded'), phase: panel.getAttribute('data-ag-hs-anim') })
      const record = { trusted: event.isTrusted, focused: document.activeElement === button,
        detail: event.detail, at: performance.now(), before: read() }
      bounded(probe.clicks, record)
      queueMicrotask(() => { record.after = read() })
    }, true)
  }, { cache: CACHE, dbName: DB })
  await context.route('**/*', async route => {
    const request = route.request(), target = new URL(request.url())
    if (target.origin !== url.origin && !['data:', 'blob:', 'about:'].includes(target.protocol)) { await route.abort('blockedbyclient'); return }
    if (/\/api\/sessions?\/prompt(?:\/|$)/.test(target.pathname)) { prompts++; await route.abort('blockedbyclient'); return }
    if (target.pathname === '/api/session/create') {
      const record = { phase: evidence.phase, method: request.method(), path: target.pathname,
        source: 'unmodified native browser UI/lifecycle', profile: relative(boundary, home), status: 'validating' }
      evidence.nativeBlankCreates.push(record)
      try { Object.assign(record, blankCreateRequest(request)) }
      catch (error) {
        record.status = 'blocked'; record.error = sanitize(error.message)
        forbidden.push(target.pathname); await route.abort('blockedbyclient'); return
      }
      record.status = 'forwarded'
      observeBlankCreate(request, record)
      await route.continue(); return
    }
    if (/\/api\/sessions?\/(?:create|new|fork|delete|remove|selectModel|setPermissions|setConfig)(?:\/|$)/.test(target.pathname)) {
      forbidden.push(target.pathname); await route.abort('blockedbyclient'); return
    }
    await route.continue()
  })
  page = await context.newPage()
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  context.on('response', response => {
    const path = new URL(response.url()).pathname
    if (!/\/api\/sessions?\/(?:list|history)$/.test(path)) return
    const pending = (async () => {
      const body = await response.json(), value = body.result?.ok === true ? body.result.value : null
      if (Array.isArray(value?.items)) for (const item of value.items) {
        if (typeof item.sessionId !== 'string') continue
        nativeIds.add(item.sessionId)
        nativeBlankState.set(item.sessionId, { blank: item.blank, running: item.running })
        if (nativeBlankCreateIds.has(item.sessionId)) {
          assert.equal(item.blank, true, 'Native UI-created Session must remain blank')
          assert.equal(item.running, false, 'Native UI-created Session must not run a prompt/tool')
        }
        if (item.blank === true) existingBlankIds.add(item.sessionId)
        for (const child of item.projections?.values?.subagentCatalog ?? []) {
          if (typeof child.id === 'string' && child.id) catalogIds.add(child.id)
        }
      }
      evidence.nativeReads.push({ path, httpStatus: response.status(), accepted: body.result?.ok === true,
        items: Array.isArray(value?.items) ? value.items.length : undefined,
        events: Array.isArray(value?.events) ? value.events.length : undefined })
    })().catch(error => {
      evidence.nativeReads.push({ path, error: sanitize(error.message) })
      errors.push(`Native read ${path}: ${sanitize(error.message)}`)
    })
    responseReads.add(pending); void pending.finally(() => responseReads.delete(pending))
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await page.locator('style[data-plugin-css="@deepseek-ai/dsh-client-ui-prism/prism-core.css"]').waitFor({ state: 'attached', timeout: 30000 })
  initialRoute = page.url()
  originalExpansion = await page.evaluate(key => localStorage.getItem(key), EXPANDED)
  original = await exportSettings()
  evidence.phase = 'enable only native Home Studio presentation through file import'
  // Override both exported aliases; keep original.settings intact for exact finally restoration.
  await apply({ ...original.settings, enabled: true, homeLayout: 'studio', homeMode: 'studio', language: 'zh-CN', lang: 'zh-CN',
    motionLevel: 'ultra', performanceMode: 'balanced', ignoreReducedMotion: true, batterySaver: 'off', autoUpdate: 'off' })
  // Navigate home, then use existing native blank/draft controls if necessary.
  const homeUrl = new URL(url); homeUrl.pathname = '/'; homeUrl.hash = ''
  await page.goto(homeUrl.href, { waitUntil: 'domcontentloaded' })
  await ensureHomeEntry()
  await page.locator('[data-prism-home-skeleton]').waitFor({ state: 'detached' })
  await overview(); await expanded(false)

  evidence.phase = 'desktop expand/collapse and actual accessibility/layout'
  const compact = await surface()
  await expanded(true)
  const desktop = await surface()
  assert.equal(desktop.aria, 'true'); assert.equal(desktop.columns.length, 2)
  assert.ok(desktop.width > compact.width + 20, 'Real desktop expansion must widen the actual panel')
  assert.equal(desktop.region?.tag, 'DIV'); assert.equal(desktop.region.role, 'region')
  assert.ok(desktop.region.label); assert.equal(desktop.region.insideAside, false)
  await expanded(false); assert.equal((await surface()).aria, 'false'); await expanded(true)
  evidence.desktop = { compact, expanded: desktop }
  passed('desktop-toggle', 'Actual desktop Home Studio expands/collapses with matching ARIA, two columns and a named div region outside aside')

  evidence.phase = 'native range and contribution keyboard navigation'
  const ranges = page.locator(`${PANEL} [data-prism-home-range]`)
  const previousRange = await ranges.evaluateAll(nodes => nodes.findIndex(n => n.getAttribute('aria-pressed') === 'true'))
  assert.ok(previousRange >= 0 && await ranges.count() > 1)
  await ranges.first().focus()
  await page.keyboard.press('End')
  assert.ok(await ranges.last().evaluate(node => node === document.activeElement && node.getAttribute('aria-pressed') === 'true'))
  await page.keyboard.press('ArrowRight')
  assert.ok(await ranges.first().evaluate(node => node === document.activeElement && node.getAttribute('aria-pressed') === 'true'))
  await ranges.nth(previousRange).click()
  passed('keyboard-range', 'Native usage range buttons follow End and wraparound arrow navigation with matching focus and active dates')
  const cells = page.locator(`${PANEL} [data-ag-cs-home-heat] button[data-date]`)
  if (await cells.count()) {
    await cells.last().focus()
    await page.keyboard.press('ArrowLeft')
    const previousWeek = cells.nth((await cells.count()) - 8)
    assert.ok(await previousWeek.evaluate(node => node === document.activeElement && node.tabIndex === 0))
    const described = await previousWeek.getAttribute('aria-describedby')
    assert.ok(described)
    const tip = page.locator(`[role="tooltip"][id="${described}"]`)
    await tip.waitFor()
    assert.ok((await tip.innerText()).includes(await previousWeek.getAttribute('data-date')))
    const bounds = await tip.boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= page.viewportSize().width)
    await page.keyboard.press('Escape')
    await tip.waitFor({state:'detached'})
    assert.ok(await previousWeek.evaluate(node => node === document.activeElement))
    passed('heatmap-keyboard', 'Actual contribution grid moves one week by keyboard and Escape closes its bounded date tooltip without losing focus')
  } else {
    assert.ok(await page.locator(`${PANEL} [data-prism-home-empty="overview"]`).isVisible())
    evidence.heatmapSkipped = 'No settled native usage; no dates fabricated.'
  }

  evidence.phase = 'trusted rapid collapse/re-expand during the real delayed commit'
  const attempts = []
  evidence.rapid = { input: 'native focused button, two trusted Space activations', attempts }
  for (let attempt = 0; attempt < 3; attempt++) {
    await expanded(true)
    const button = page.locator(`${PANEL} ${EXPAND}`)
    await button.scrollIntoViewIfNeeded()
    await button.focus()
    assert.equal(await button.evaluate(node => node === document.activeElement), true)
    await page.evaluate(() => { window.__homeStudioFollowup.clicks.length = 0 })
    // Space clicks the focused native button on keyup. Avoid geometry-dependent
    // mouse coordinates and actionability waits between the two activations.
    await page.keyboard.press('Space')
    await page.keyboard.press('Space')
    const clicks = await page.evaluate(() => window.__homeStudioFollowup.clicks)
    attempts.push(clicks)
    assert.equal(clicks.length, 2, 'Two native Space activations must reach the focused expand button')
    assert.ok(clicks.every(click => click.trusted && click.focused && click.detail === 0), 'Both clicks must be trusted keyboard activations of the focused button')
    await settle(true)
    if (clicks[1].before.phase === 'collapse-out') break
  }
  evidence.rapid.settled = await surface()
  assert.equal(await page.evaluate(key => localStorage.getItem(key), EXPANDED), '1')
  if (attempts.at(-1)[1].before.phase === 'collapse-out') {
    passed('rapid-aria', 'Two trusted focused-button Space activations overlap the actual collapse-out delay; final expanded view, ARIA and preference agree with no inline animation residue')
  } else scoped('rapid-aria', 'Two trusted focused-button Space activations settled correctly, but no second activation reached the real collapse-out phase in three attempts; the race itself is not accepted')

  evidence.phase = 'real quota capability absence and native Inspect navigation'
  const beforeQuota = await quotaSurface()
  const absent = beforeQuota.sync === 0 && beforeQuota.pools === 0 && beforeQuota.meters === 0
  if (absent) noQuotaClaims(beforeQuota)
  await page.locator(`${PANEL} ${SIDE} [data-ag-hs-inspect]`).click()
  const quotasTab = page.locator(`${PANEL} [data-prism-home-tab="quotas"]`)
  assert.equal(await quotasTab.getAttribute('aria-selected'), 'true')
  assert.equal(await quotasTab.evaluate(node => node === document.activeElement), true)
  assert.equal(await page.locator(`${PANEL} ${EXPAND}`).getAttribute('aria-expanded'), 'true')
  const tabQuota = await quotaSurface()
  if (absent) noQuotaClaims(tabQuota)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await ensureHomeEntry(); await settle(true)
  const reloadQuota = await quotaSurface()
  evidence.quotas = { before: beforeQuota, nativeTab: tabQuota, afterReload: reloadQuota }
  if (absent) {
    noQuotaClaims(reloadQuota)
    assert.equal(reloadQuota.text, beforeQuota.text)
    passed('quota-absence', 'Installed native no-capability state survives Inspect and reload without a refresh control, pool, meter, reset ETA or fictional quota percentage')
  } else scoped('quota-absence', 'Installed Host exposes a quota surface/capability; the runner preserves it and does not remove its provider to manufacture an absent-capability case')

  evidence.phase = 'real 390px responsive layout'
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(selector => {
    const node = document.querySelector(selector), body = node?.querySelector('[data-prism-home-body]')
    if (!node || !body) return false
    const rect = node.getBoundingClientRect()
    return getComputedStyle(body).gridTemplateColumns.split(/\s+/).length === 1 && rect.left >= -1 && rect.right <= innerWidth + 1
  }, PANEL)
  const narrow = await surface()
  assert.equal(narrow.columns.length, 1); assert.ok(narrow.scrollWidth <= narrow.width + 1)
  await page.locator(`${PANEL} ${SIDE}`).scrollIntoViewIfNeeded()
  evidence.narrow = narrow
  await page.screenshot({ path: join(outputReal, 'home-studio-390.png') })
  passed('narrow-390', 'Actual 390px panel uses one column, stays inside the viewport and has no internal horizontal overflow')
  await page.setViewportSize({ width: 1120, height: 900 })
  await overview(); await expanded(true)

  evidence.phase = 'require actual NativeHomeUsageCache production from real native data'
  await page.waitForFunction(() => window.__homeStudioFollowup.localWrites.length > 0
    && window.__homeStudioFollowup.idbWrites.some(write => write.completed), undefined, { timeout: 8000 })
  await Promise.all([...responseReads])
  const observations = await page.evaluate(() => window.__homeStudioFollowup)
  evidence.cacheProducer = { localWrites: observations.localWrites.map(value => ({ ...value, stack: sanitize(value.stack) })),
    idbWrites: observations.idbWrites.map(value => ({ ...value, stack: sanitize(value.stack) })),
    nativeSessionIdsObserved: nativeIds.size }
  const beforeCache = await cacheSnapshot()
  evidence.cacheBeforeReload = cacheSummary(beforeCache)
  assert.ok(nativeIds.size >= 1, 'Valid fixture requires at least one Session from an unmodified native sessions.list response')
  assert.ok(observations.localWrites.length > 0 && observations.idbWrites.some(write => write.completed), 'Actual product writes must commit in both browser tiers')
  const beforeRecords = checkedRecords(beforeCache)
  evidence.cacheBeforeReload.nativeRecordIdsSha256 = fingerprint(Object.keys(beforeRecords.nativeFull).sort())
  evidence.cacheBeforeReload.localDraftsExcludedFromNativeCount = beforeRecords.localDrafts.length
  evidence.cacheBeforeReload.nativeUICreatedEmptySessionIds = beforeRecords.createdBlanks
  passed('native-cache-persistence', 'Actual installed native home source commits matching local and IDB snapshots with at least one existing Host Session independent of this runner\'s real empty creations/drafts')

  evidence.phase = 'require real persisted snapshots and native ready authority across reload'
  const beforeView = await surface()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await ensureHomeEntry()
  await page.locator('[data-prism-home-skeleton]').waitFor({ state: 'detached' }); await settle(true)
  await Promise.all([...responseReads])
  // Entry recreation may naturally add real native empty Sessions/drafts. Wait for
  // its real native ready publication and corresponding committed cache manifest.
  await page.waitForFunction(() => window.__homeStudioFollowup.localWrites.length > 0
    && window.__homeStudioFollowup.idbWrites.some(write => write.completed), undefined, { timeout: 8000 })
  // Native ready publication is the cache producer in the real entry. Do not
  // force a loading phase, delay a native response or add product IO for this test.
  // Sample product reads before any inspector read in this reloaded document.
  const reads = await page.evaluate(() => window.__homeStudioFollowup.idbReads)
  const productRead = reads.some(read => read.completed && read.manifestMatches && read.version === 1 && read.full
    && fingerprint(JSON.parse(read.full)) === fingerprint(beforeRecords.full))
  if (reads.length) assert.ok(productRead, 'An observed product full-tier read must commit and match the persisted baseline')
  else evidence.scopes.push({ id: 'loading-cache-hydration',
    reason: 'Reload exposed native ready replacement and committed new cache writes without a product full-tier read. Actual IDB persistence and native authority are checked; loading cache hydration/early first paint are not accepted. No extra IO or network delay was introduced.' })
  const afterCache = await cacheSnapshot(), afterView = await surface()
  evidence.cacheAfterReload = cacheSummary(afterCache)
  // A later native create may reuse an existing blank ID. Recheck the baseline
  // with the final observed IDs too; only verified zero-usage blanks are excluded.
  const baselineRecords = checkedRecords(beforeCache), afterRecords = checkedRecords(afterCache)
  assert.deepEqual(afterRecords.nativeLocal, baselineRecords.nativeLocal, 'Exact actual native local-tier records must survive reload')
  assert.deepEqual(afterRecords.nativeFull, baselineRecords.nativeFull, 'Exact actual native full-tier records must survive reload')
  assert.equal(afterView.usage, beforeView.usage, 'Native rendered usage must stay identical across reload')
  evidence.cacheReload = { productReads: reads.map(({ full: value, ...read }) => ({ ...read, stack: sanitize(read.stack),
    fullSha256: typeof value === 'string' ? fingerprint(JSON.parse(value)) : null })),
    nativeFullBeforeSha256: fingerprint(baselineRecords.nativeFull), nativeFullAfterSha256: fingerprint(afterRecords.nativeFull),
    localEmptyDrafts: { before: beforeRecords.localDrafts.length, after: afterRecords.localDrafts.length },
    nativeUICreatedEmptySessionIds: { before: beforeRecords.createdBlanks, after: afterRecords.createdBlanks },
    comparisonScope: 'Exact native records independent of observed UI-created empty Sessions/drafts; those entries are separately attributed to real responses and checked for zero usage, never fabricated or deleted',
    usageBeforeSha256: sha(beforeView.usage), usageAfterSha256: sha(afterView.usage), browserRestart: false,
    productReadVerified: productRead, observedPath: productRead ? 'product-full-tier-read-and-native-ready-replacement' : 'native-ready-replacement',
    restorationScope: 'Actual committed IDB snapshots are read by the inspector before/after reload and ready production is mandatory. Product full-tier reads are checked when present. Ready-only replacement does not claim loading hydration, early first paint or disk/browser-restart durability.' }
  passed('native-cache-reload', productRead
    ? 'Product reads the baseline before inspector access; actual native local/full records and rendered usage remain equal after authoritative ready replacement'
    : 'Actual committed IDB/local snapshots and rendered native usage survive reload with authoritative ready production; product loading hydration is explicitly unaccepted because no full-tier read was needed/observed')
  for (const id of ['native-cache-persistence', 'native-cache-reload']) assert.ok(evidence.cases.some(entry => entry.id === id && entry.status === 'passed'))
  assert.equal(prompts, 0); assert.deepEqual(forbidden, []); assert.deepEqual(errors, [])
} catch (error) {
  failure = error
  errors.push(sanitize(error.message))
  evidence.failure = { phase: evidence.phase, stack: sanitize(error.stack) }
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(outputReal, 'home-studio-followup-failure.png'), timeout: 5000 }).catch(() => {})
  }
} finally {
  // Recover an owned page if an acceptance navigation crashed/closed it. Each
  // restoration is independent so one failure cannot skip the remaining work.
  if (context && original) await restore('restorePageReady', async () => {
    if (!page || page.isClosed()) {
      page = await context.newPage()
      page.on('pageerror', error => errors.push(sanitize(error.message)))
      await page.setViewportSize({ width: 1120, height: 900 })
      await page.goto(initialRoute ?? url.href, { waitUntil: 'domcontentloaded' })
    } else {
      // A responsive page can still retain an interrupted animation/menu. Retire
      // that document before opening native settings for exact restoration.
      await page.setViewportSize({ width: 1120, height: 900 })
      await page.reload({ waitUntil: 'domcontentloaded' })
    }
    await page.locator('[data-sidebar-root]').waitFor()
    cleanup.restoreDocumentReloaded = true
  })
  if (page && !page.isClosed()) {
    if (original) await restore('settingsRestored', async () => {
      evidence.phase = 'restore original native Prism settings by file import'
      await page.setViewportSize({ width: 1120, height: 900 })
      await apply(original.settings, true)
      assert.deepEqual((await exportSettings()).settings, original.settings)
    })
    if (originalDraft !== undefined) await restore('settingsDraftRestored', async () => {
      const dialog = await settings()
      await dialog.locator('textarea').fill(originalDraft)
      assert.equal(await dialog.locator('textarea').inputValue(), originalDraft)
      await closeSettings(dialog)
    })
    if (originalExpansion !== undefined) await restore('expansionPreferenceRestored', async () => {
      await page.evaluate(({ key, value }) => { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) },
        { key: EXPANDED, value: originalExpansion })
      assert.equal(await page.evaluate(key => localStorage.getItem(key), EXPANDED), originalExpansion)
    })
    if (initialRoute) await restore('navigationRestored', async () => {
      await page.goto(initialRoute, { waitUntil: 'domcontentloaded' })
      await page.locator('[data-sidebar-root]').waitFor()
      assert.equal(page.url(), initialRoute, 'Restore the exact original native URL, including its route and authentication query')
    })
  }
  await Promise.all([...responseReads])
  if (prompts || forbidden.length) {
    errors.push(`Blocked unexpected native writes: prompts=${prompts}, paths=${JSON.stringify(forbidden)}`)
    failure ??= new Error('Unexpected native Session/model/permission mutation attempted')
  }
  cleanup.nativeBlankSessions.returnedIds = [...nativeBlankCreateIds]
  cleanup.nativeBlankSessions.responses = evidence.nativeBlankCreates.map(({ returnedSessionId, status }) => ({ returnedSessionId, status }))
  cleanup.nativeBlankSessions.listBlankVerification = [...nativeBlankCreateIds].map(sessionId => ({ sessionId,
    observed: nativeBlankState.get(sessionId) ?? 'not-observed-in-list' }))
  cleanup.forbiddenNativeWrites = prompts + forbidden.length
  cleanup.nativeSessionModelPermissionWrites = evidence.nativeBlankCreates.filter(record => record.status === 'accepted-created-or-reused').length + prompts + forbidden.length
  if (original && (!cleanup.settingsRestored || !cleanup.settingsDraftRestored || !cleanup.expansionPreferenceRestored || !cleanup.navigationRestored)) {
    failure ??= new Error('Native followup restoration incomplete')
  }
  if (browser) await browser.close().then(() => { cleanup.browserClosed = true }).catch(error => {
      errors.push('browser close: ' + sanitize(error.message)); failure ??= error
    })
  for (const id of CASE_IDS) if (!evidence.cases.some(entry => entry.id === id)) {
    evidence.cases.push({ id, status: 'not-run-after-failure', reason: evidence.failure?.phase ?? 'startup/restoration failure' })
  }
  const mandatoryPassed = CASE_IDS.every(id => evidence.cases.some(entry => entry.id === id && entry.status === 'passed'))
  const status = failure || errors.length ? 'failed' : mandatoryPassed ? 'passed' : 'scoped'
  await writeFile(join(outputReal, 'home-studio-followup.json'), JSON.stringify({ status, checks, errors, evidence, cleanup, prompts,
    completeParity: false, scope: 'Existing synthetic Host 5193, headless Chromium, actual native UI/data. Actual committed cache production and persisted reload snapshots with native ready authority are mandatory with >=1 real Host Session independent of this runner\'s empty creations/drafts; empty/missing/unattributed data fails. Existing product reads are checked without forcing extra IO; a ready-only path leaves loading hydration explicitly unaccepted. Native UI may create/reuse real empty Sessions retained in the confined .artifacts profile with request shapes and returned IDs recorded; prompt/fork/model/permission/delete mutations remain blocked. No direct create API, Host/provider startup, build, fake Sessions/quotas, compiled module injection or overflow seeding.' }, null, 2) + '\n')
}
if (failure) throw new Error(sanitize(failure.message))
assert.deepEqual(errors, [])
console.log(JSON.stringify({ status: CASE_IDS.every(id => evidence.cases.some(entry => entry.id === id && entry.status === 'passed')) ? 'passed' : 'scoped', checks, errors, scopes: evidence.scopes,
  cleanup, prompts, receipt: join(outputReal, 'home-studio-followup.json') }, null, 2))
