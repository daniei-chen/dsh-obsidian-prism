/**
 * Run serially against the main thread's already-running hidden synthetic Host.
 * Only suggest responses are synthetic; Beta/settings/navigation/editor remain native.
 * Starts headless Chromium, never starts/stops a Host or builds/installs a package.
 */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const target = new URL(process.env.PRISM_PROBE_URL)
assert.equal(target.origin, 'http://127.0.0.1:5193', 'Use the existing isolated synthetic Host on 5193')
assert.ok(process.env.PRISM_PROBE_OUTPUT, 'PRISM_PROBE_OUTPUT is required')
const output = resolve(process.env.PRISM_PROBE_OUTPUT)
await mkdir(output, { recursive: true })

const SUGGESTION = '请继续核实上一条结果中的边界条件。'
const LATE_SUGGESTION = 'PRISM_FOLLOWUP_LATE_MUST_NOT_APPEAR'
const SETTLE_GUARD = 'PRISM_FOLLOWUP_SETTLE_GUARD'
const EDITOR = '[data-composer-input][data-lexical-editor][contenteditable="true"]'
const OVERLAY = '[data-testid="prism-ghost-overlay"]'
const checks = [], errors = [], requests = [], held = []
const evidence = { cleanup: {}, timing: {}, syntheticActions: ['suggest'] }
let browser, context, page, cdp, dialog, originalTheme, originalSuggester, originalJsonDraft, originalDraft
let fixtureRowKey, fixtureSessionId, failure, stage = 'startup', promptRequests = 0, mode = 'immediate', restoring = false

function configFields(state) {
  return { enabled: state.enabled, ttlMinutes: state.ttlMinutes,
    activeProfileId: state.activeProfileId, modelsByProfile: state.modelsByProfile }
}
function conversation() {
  return page.locator(`[data-conversation-content][data-content-phase="active"][data-conversation-session="${fixtureSessionId}"]`)
}
function editor() { return conversation().locator(`${EDITOR}:visible`) }
// Readiness belongs to the selected native conversation. The document-wide
// bridge lookup below is diagnostic only, since a cached editor can come first.
function promptSnapshot({ sessionId, readyOnly = false }) {
  const hidden = '[hidden], [inert], [aria-hidden="true"], .hidden, [data-content-phase]:not([data-content-phase="active"])'
  const excluded = 'aside, [data-sidebar-chat], [data-resource-pane], [data-side-panel-focus-scope="true"], [data-testid="side-question-panel"], [data-testid="subagent-tab-conversation"], [role="dialog"], [role="menu"], [role="listbox"], .monaco-editor, .cm-editor'
  const blockers = '.ag-cs-ctx-menu, .ag-cs-diff-ctx-menu, .ag-omni-menu, [role="dialog"], [role="menu"], [role="listbox"], [aria-modal="true"], [data-testid="permission-takeover"], [data-approval-panel], [data-testid="interaction-takeover-card"], [data-testid="slash-command-menu"], [data-testid="model-selector-panel"], .ag-prism-sidebar-modal'
  const describe = element => element && ({ tag: element.tagName.toLowerCase(),
    attributes: element.getAttributeNames().filter(name => /^(data-|role$|hidden$|inert$|aria-hidden$)/.test(name)),
    role: element.getAttribute('role'), testId: element.getAttribute('data-testid'),
    classes: [...element.classList].slice(0, 6) })
  const visibility = element => {
    if (!element) return 'missing'
    if (!element.isConnected) return 'detached'
    // Check the conversation shell's phase independently of Lexical's plain input mode.
    const ancestor = element.closest(hidden) ?? element.closest('[data-conversation-content]')?.closest('[data-phase]:not([data-phase="active"])')
    if (ancestor) return { hiddenAncestor: describe(ancestor), phase: ancestor.getAttribute('data-phase'), contentPhase: ancestor.getAttribute('data-content-phase') }
    for (let node = element; node; node = node.parentElement) {
      if (node.style.display === 'none' || node.style.visibility === 'hidden' || node.style.opacity === '0') return { inlineHiddenAncestor: describe(node) }
    }
    return typeof element.checkVisibility === 'function' && !element.checkVisibility() ? 'checkVisibility=false' : 'visible'
  }
  const visible = element => visibility(element) === 'visible'
  const roots = [...document.querySelectorAll('[data-conversation-content]')]
  const selected = roots.filter(element => element.dataset.conversationSession === sessionId
    && element.dataset.contentPhase === 'active' && !element.closest(excluded))
  const root = selected[0]
  const owned = element => element.closest('[data-conversation-content]') === root && !element.closest(excluded)
  const editors = [...(root?.querySelectorAll('[data-composer-input][data-lexical-editor][contenteditable="true"]') ?? [])].filter(owned)
  const visibleEditors = editors.filter(visible)
  const input = visibleEditors[0] ?? editors[0]
  const blocking = [...document.querySelectorAll(blockers)].filter(visible)
  const draftMarkers = [...document.querySelectorAll('[data-has-draft="true"], [data-composer-draft="true"], [data-composer-stop]')]
    .filter(element => !element.closest(excluded) && (element.closest('[data-conversation-content]') ?? root) === root && visible(element))
  const assistants = [...(root?.querySelectorAll('[data-chat-group-part="response"], [data-assistant-markdown]') ?? [])].filter(owned)
  // The second readiness check deliberately runs with the settle-guard draft present.
  const ready = Boolean(selected.length === 1 && visibleEditors.length === 1 && input.dataset.phase === 'plain'
    && !input.closest('[aria-disabled="true"], [contenteditable="false"]') && !input.matches(':disabled, [readonly]')
    && !blocking.length && !draftMarkers.some(element => element.hasAttribute('data-composer-stop'))
    && assistants.some(element => visible(element) && element.textContent.trim()))
  if (readyOnly) return ready
  const picked = document.querySelector('[data-composer-root] textarea')
    ?? document.querySelector('[data-composer-card] textarea')
    ?? document.querySelector('[data-testid="composer-input"]')
    ?? document.querySelector('textarea[data-prism-composer]')
    ?? document.querySelector('[data-composer-card] [contenteditable="true"]')
    ?? document.querySelector('[data-composer-card] [role="textbox"]')
    ?? document.querySelector('[role="textbox"][contenteditable="true"]')
    ?? document.querySelector('textarea')
  const probe = window.__prismPromptFollowup, mutations = probe?.mutations, now = performance.now()
  return { ready, themeActive: document.documentElement.hasAttribute('data-ag-cs-style'),
    roots: roots.map(element => ({
      sessionId: element.getAttribute('data-conversation-session'), phase: element.getAttribute('data-content-phase') })),
    editorCount: editors.length, visibleEditorCount: visibleEditors.length, editorPhase: input?.dataset.phase,
    editorVisibility: visibility(input), sharedLookupMatches: picked === input, sharedLookup: describe(picked),
    sharedLookupVisibility: visibility(picked), draftLength: input?.textContent.trim().length,
    lexicalGhost: Boolean(input?.querySelector('[data-lexical-ghost-text], .lexical-ghost-text')),
    blocking: blocking.map(describe), draftMarkers: draftMarkers.map(describe),
    assistantCandidates: assistants.slice(-6).map(element => ({ ...describe(element), visibility: visibility(element), textLength: element.textContent.trim().length })),
    draftApplications: probe?.draftApplications, confirmedConfigEvents: probe?.configEvents,
    suggesterResources: performance.getEntriesByType('resource').filter(entry => /suggester/i.test(new URL(entry.name).pathname))
      .map(entry => ({ path: new URL(entry.name).pathname, finished: entry.responseEnd > 0, durationMs: entry.duration })).slice(-6),
    mutationActivity: mutations && { observedForMs: now - mutations.start,
      records: mutations.records, maxQuietGapMs: Math.max(mutations.maxQuietGapMs, now - mutations.last),
      currentQuietMs: now - mutations.last, targets: Object.entries(mutations.targets).sort((a, b) => b[1] - a[1]).slice(0, 12) } }
}
async function readyConversation() {
  await page.waitForFunction(promptSnapshot, { sessionId: fixtureSessionId, readyOnly: true })
  assert.equal(await editor().count(), 1, 'The selected native session must own exactly one visible composer')
}
async function replaceNativeDraft(text) {
  await editor().click()
  if (text) await editor().fill(text)
  else {
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
  }
  await page.waitForFunction(({ sessionId, text }) => [...document.querySelectorAll('[data-conversation-content]')]
    .find(root => root.dataset.conversationSession === sessionId && root.dataset.contentPhase === 'active')
    ?.querySelector('[data-composer-input]')?.textContent === text, { sessionId: fixtureSessionId, text })
}
async function noGhost() {
  await page.locator(OVERLAY).waitFor({ state: 'detached' })
  assert.equal(await page.locator(OVERLAY).count(), 0)
}
async function ghost() {
  const ghost = conversation().locator(OVERLAY)
  await ghost.waitFor({ state: 'visible' })
  assert.equal(await page.locator(OVERLAY).count(), 1)
  assert.ok(await editor().evaluate((input, selector) => input.parentElement === document.querySelector(selector)?.parentElement, OVERLAY),
    'The ghost must be adjacent to the selected native editor')
  assert.match(await ghost.textContent(), /请继续核实/)
}
async function settings(tab = 'beta') {
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: '账号菜单', exact: true })
    if (!await account.isVisible()) await page.locator('[data-sidebar-opener]').click()
    await account.click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function closeSettings() {
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  await dialog.waitFor({ state: 'hidden' })
}
async function suggesterState() {
  return page.evaluate(async () => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]')?.getAttribute('content')
    if (!token) throw new Error('Native Prism API token is missing')
    const response = await fetch('/prism-api/suggester/rpc', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Prism-Token': token },
      body: JSON.stringify({ action: 'get-config' }),
    })
    const state = await response.json()
    if (!response.ok || state.ok !== true) throw new Error('Native suggester get-config failed')
    return state
  })
}
async function enabled(value) {
  await settings('beta')
  const button = dialog.locator(`[data-prism-suggester-opt="${value}"]`)
  // UI reads are asynchronous. Verify the hydrated selection against the real service.
  const current = await suggesterState()
  await page.waitForFunction(value => document.querySelector(
    `[data-prism-suggester-opt="${value}"]`)?.getAttribute('aria-pressed') === 'true', current.enabled)
  if (current.enabled !== value) {
    const receipt = page.waitForResponse(response => {
      if (new URL(response.url()).pathname !== '/prism-api/suggester/rpc') return false
      const body = response.request().postDataJSON()
      return body?.action === 'save-config' && body.params?.enabled === value
    })
    await button.click()
    const response = await receipt, body = await response.json()
    assert.equal(response.status(), 200)
    assert.equal(body.ok, true, body.error)
    assert.equal(body.enabled, value)
  }
  await page.waitForFunction(value => document.querySelector(
    `[data-prism-suggester-opt="${value}"]`)?.getAttribute('aria-pressed') === 'true', value)
  assert.equal((await suggesterState()).enabled, value)
}
async function exportTheme() {
  await settings('config')
  const previous = await dialog.locator('textarea').inputValue()
  await dialog.locator('[data-prism-export]').click()
  await page.waitForFunction(previous => {
    const value = document.querySelector('[data-prism-settings-section] textarea')?.value
    if (!value) return false
    try { return Boolean(JSON.parse(value).settings) && (value !== previous || JSON.parse(previous).settings) }
    catch { return false }
  }, previous)
  const payload = JSON.parse(await dialog.locator('textarea').inputValue())
  // Exported auxiliary profiles are redacted: never round-trip their credentials.
  delete payload.thought
  delete payload.nativeAppearance
  return payload
}
async function importTheme(payload) {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  const receipt = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/settings/mutate')
  await dialog.locator('[data-prism-import]').click()
  assert.equal((await receipt).status(), 200)
  await page.waitForFunction(() => /配置已安全校验并导入|validated and imported/i.test(
    document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
  assert.deepEqual((await exportTheme()).settings, payload.settings)
}
async function unchangedFor(milliseconds, text = '') {
  const before = requests.length
  await page.waitForTimeout(milliseconds)
  assert.equal(await page.locator(OVERLAY).count(), 0)
  assert.equal(await editor().textContent(), text)
  assert.equal(requests.length, before, 'A native blocker must not start another suggest request')
  assert.equal(promptRequests, 0)
}
async function awaitHeld() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const pending = held.find(entry => !entry.released)
    if (pending) return pending
    await page.waitForTimeout(50)
  }
  throw new Error('Expected an installed suggester request to be held')
}
async function releaseHeld(pending) {
  pending.release()
  let timeout
  try {
    await Promise.race([pending.finished, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Late suggest route did not settle')), 10000)
    })])
  } finally { clearTimeout(timeout) }
}
async function attempt(label, action) {
  try { await action(); evidence.cleanup[label] = true }
  catch (error) { evidence.cleanup[label] = false; errors.push(`restore ${label}: ${error.message}`); failure ??= error }
}

try {
  browser = await chromium.launch({ headless: true })
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
  page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  dialog = page.getByRole('dialog', { name: '设置', exact: true })
  // Observe real input and draft events without replacing input, fetch, clocks or timers.
  await page.addInitScript(() => {
    const probe = { sessionId: null, emptyInputAt: null, draftApplications: 0, configEvents: [] }
    Object.defineProperty(window, '__prismPromptFollowup', { value: probe, configurable: true })
    document.addEventListener('input', event => {
      const element = event.target?.closest?.('[data-composer-input][data-lexical-editor]')
      const root = element?.closest('[data-conversation-content]')
      if (root?.dataset.contentPhase === 'active' && root.dataset.conversationSession === probe.sessionId
        && !element.textContent.trim()) probe.emptyInputAt = performance.now()
    }, true)
    document.addEventListener('dsh:prism:apply-draft', () => { probe.draftApplications++ }, true)
    window.addEventListener('dsh:prism:suggester-config', event => {
      probe.configEvents.push({ at: performance.now(), enabled: event.detail?.enabled })
      if (probe.configEvents.length > 8) probe.configEvents.shift()
    })
  })
  await context.route('**/api/session/prompt**', route => { promptRequests++; return route.abort('blockedbyclient') })
  await context.route('**/prism-api/suggester/rpc', async route => {
    const body = route.request().postDataJSON()
    if (body?.action !== 'suggest') return route.continue()
    const timing = await page.evaluate(() => ({ now: performance.now(), empty: window.__prismPromptFollowup.emptyInputAt }))
    const record = { ordinal: requests.length + 1, mode, sessionId: body.sessionId,
      hasAssistant: body.turns?.some(turn => turn.role === 'assistant') === true,
      sinceEmptyInputMs: timing.empty === null ? null : timing.now - timing.empty }
    requests.push(record)
    let pending
    if (mode === 'hold' && !restoring) {
      let release, done
      const gate = new Promise(resolve => { release = resolve })
      const finished = new Promise(resolve => { done = resolve })
      pending = { released: false, finished, done, release() { this.released = true; release() } }
      held.push(pending)
      await gate
    }
    try {
      await route.fulfill({ json: restoring ? { ok: false, reason: 'probe-cleanup' }
        : { ok: true, suggestion: pending ? LATE_SUGGESTION : SUGGESTION } })
      record.outcome = 'fulfilled'
    } catch (error) {
      // Browser fetch abort may retire an intercepted route before late fulfillment.
      record.outcome = 'cancelled-before-delivery'
      if (!route.request().failure() && !/closed|handled|invalid interception|aborted|cancelled/i.test(error.message)) {
        errors.push(`suggest route: ${error.message}`)
      }
    } finally { pending?.done?.() }
  })

  await page.goto(target.href, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  stage = 'baseline-settings'
  originalSuggester = configFields(await suggesterState())
  await settings('config')
  originalJsonDraft = await dialog.locator('textarea').inputValue()
  originalTheme = await exportTheme()
  await enabled(false)
  await importTheme({ ...originalTheme, settings: { ...originalTheme.settings,
    enabled: true, language: 'zh-CN', lang: 'zh-CN', projectPartitions: 'off', sidebarNavFold: 'off',
    strictInputFocus: 'off', contextGuard: 'off', promptEnhancer: 'off', thoughtTranslate: 'off', autoUpdate: 'off' } })
  await closeSettings()
  stage = 'selected-session-readiness'
  await revealDemonstrationChats(page)
  const row = page.locator('[data-row-key^="session:"]:visible').filter({ hasText: /RC8/ }).first()
  await row.waitFor({ state: 'visible' })
  fixtureRowKey = await row.getAttribute('data-row-key')
  fixtureSessionId = fixtureRowKey.slice('session:'.length)
  assert.match(fixtureSessionId, /^session-[a-z0-9-]+$/i)
  await row.click()
  await readyConversation()
  evidence.selectedSession = await page.evaluate(promptSnapshot, { sessionId: fixtureSessionId })
  assert.equal(evidence.selectedSession.editorPhase, 'plain', 'The fixture must exercise native plain-mode Lexical')
  originalDraft = await editor().textContent()
  await replaceNativeDraft(SETTLE_GUARD)
  stage = 'native-enable'
  const beforeEnable = requests.length
  await enabled(true)
  await closeSettings()
  await readyConversation()
  evidence.enabledBeforeSettle = (await suggesterState()).enabled
  assert.ok(evidence.enabledBeforeSettle)
  await noGhost()
  await unchangedFor(850, SETTLE_GUARD)
  assert.equal(requests.length, beforeEnable, 'The existing draft must block the initial suggestion')
  stage = 'first-750ms-ghost'
  await page.evaluate(sessionId => {
    const probe = window.__prismPromptFollowup, now = performance.now()
    probe.sessionId = sessionId
    const mutations = probe.mutations = { start: now, last: now, records: 0, maxQuietGapMs: 0, targets: {} }
    // Lexical handles Backspace in keydown and can commit a DOM change without
    // emitting a browser input event. Time the actual nonempty-to-empty edit.
    const input = [...document.querySelectorAll('[data-conversation-content]')]
      .find(root => root.dataset.conversationSession === sessionId && root.dataset.contentPhase === 'active')
      .querySelector('[data-composer-input]')
    probe.emptyInputAt = null
    const empty = new MutationObserver(() => {
      if (!input.textContent.trim()) {
        probe.emptyInputAt ??= performance.now()
        empty.disconnect()
      }
    })
    empty.observe(input, { childList: true, subtree: true, characterData: true })
    const observer = new MutationObserver(records => {
      const relevant = records.filter(record => {
        const element = record.target.nodeType === 1 ? record.target : record.target.parentElement
        if (element?.closest('[data-ag-prism-suggester-owned]')) return false
        const changed = [...record.addedNodes, ...record.removedNodes]
        return !changed.length || !changed.every(node => node.nodeType === 1 && node.matches('[data-ag-prism-suggester-owned]'))
      })
      if (!relevant.length) return
      const time = performance.now()
      mutations.maxQuietGapMs = Math.max(mutations.maxQuietGapMs, time - mutations.last)
      mutations.last = time
      mutations.records += relevant.length
      for (const record of relevant) {
        const element = record.target.nodeType === 1 ? record.target : record.target.parentElement
        const key = `${record.attributeName ?? record.type}:${element?.tagName.toLowerCase()}${[...(element?.classList ?? [])].slice(0, 3).map(name => `.${name}`).join('')}`
        if (Object.hasOwn(mutations.targets, key) || Object.keys(mutations.targets).length < 64) mutations.targets[key] = (mutations.targets[key] ?? 0) + 1
      }
    })
    // Match the Ghost subscription, including style writes from unrelated UI.
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['data-session-selected', 'data-state', 'data-streaming', 'data-composer-stop', 'role', 'aria-modal', 'readonly', 'disabled',
        'hidden', 'inert', 'aria-hidden', 'aria-disabled', 'contenteditable', 'style', 'class', 'data-phase', 'data-content-phase',
        'data-conversation-session', 'data-conversation-content', 'data-composer-input', 'data-lexical-ghost-text',
        'data-has-draft', 'data-composer-draft', 'data-approval-panel', 'data-side-panel-focus-scope', 'data-sidebar-chat', 'data-testid'] })
    probe.stopObserving = () => { empty.disconnect(); observer.disconnect() }
  }, fixtureSessionId)
  const firstIndex = requests.length
  await replaceNativeDraft('')
  await page.waitForTimeout(600)
  assert.equal(requests.length, firstIndex, 'The 750ms settle must not issue a request at 600ms')
  assert.equal(await page.locator(OVERLAY).count(), 0)
  await ghost()
  const first = requests[firstIndex]
  assert.ok(first && first.hasAssistant, 'Actual native transcript must include an assistant turn')
  assert.equal(first.sessionId, fixtureSessionId, 'Suggest must sample the selected native session')
  assert.equal(requests.length, firstIndex + 1, 'One settled composer must produce one initial suggest')
  assert.ok(first.sinceEmptyInputMs >= 725, `750ms settle fired too early: ${first.sinceEmptyInputMs}ms`)
  evidence.timing = { configuredSettleMs: 750, noRequestAtMs: 600, observedRequestAfterInputMs: first.sinceEmptyInputMs,
    lowerBoundToleranceMs: 25, usesRealBrowserTimers: true }
  evidence.sessionKey = fixtureRowKey
  evidence.firstGhost = await page.evaluate(promptSnapshot, { sessionId: fixtureSessionId })
  checks.push('real RC8 session and assistant transcript produce one ghost after the native 750ms settle')

  stage = 'native-tab-draft'
  const applications = await page.evaluate(() => window.__prismPromptFollowup.draftApplications)
  await editor().focus()
  await page.keyboard.press('Tab')
  await editor().filter({ hasText: SUGGESTION }).waitFor({ state: 'visible' })
  assert.equal(await editor().textContent(), SUGGESTION)
  await noGhost()
  assert.equal(promptRequests, 0)
  assert.equal(await page.evaluate(() => window.__prismPromptFollowup.draftApplications), applications + 1)
  checks.push('trusted Tab applies exactly one native editable draft and attempts zero session prompts')

  stage = 'typed-draft-blocker'
  await replaceNativeDraft('')
  await ghost()
  await editor().focus()
  await page.keyboard.insertText('PRISM_FOLLOWUP_TYPED_DRAFT')
  await noGhost()
  await unchangedFor(1000, 'PRISM_FOLLOWUP_TYPED_DRAFT')
  checks.push('real typed Lexical input hides the ghost and blocks replacement or sampling over a draft')

  stage = 'native-ime-blocker'
  await replaceNativeDraft('')
  await ghost()
  await editor().focus()
  cdp = await context.newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: '输入', selectionStart: 2, selectionEnd: 2 })
  await noGhost()
  const composingText = await editor().textContent()
  assert.ok(composingText.includes('输入'))
  await unchangedFor(1000, composingText)
  await cdp.send('Input.insertText', { text: '输入' })
  await cdp.detach(); cdp = undefined
  assert.ok((await editor().textContent()).includes('输入'))
  assert.ok(!(await editor().textContent()).includes(SUGGESTION))
  checks.push('Chromium IME composition hides the ghost, blocks sampling and preserves the native committed text')

  stage = 'native-menu-blocker'
  await replaceNativeDraft('')
  await ghost()
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).waitFor({ state: 'visible' })
  await noGhost()
  await unchangedFor(1000)
  await page.keyboard.press('Tab')
  assert.equal(await editor().textContent(), '')
  assert.equal(promptRequests, 0)
  await page.keyboard.press('Escape')
  checks.push('actual native account menu suppresses the ghost and retains Tab without draft insertion')

  stage = 'settings-draft-blocker'
  await settings('config')
  await dialog.locator('textarea').fill('{"keep":"prompt followup settings draft"}')
  await dialog.locator('textarea').press('Tab')
  await unchangedFor(850)
  assert.equal(await dialog.locator('textarea').inputValue(), '{"keep":"prompt followup settings draft"}')
  checks.push('the native settings JSON editor retains its own draft and Tab ownership')

  stage = 'dismissal-through-theme-refresh'
  await closeSettings()
  await ghost()
  await editor().focus()
  await page.keyboard.press('Escape')
  await noGhost()
  const beforeThemeRefresh = requests.length
  const refreshedTheme = await exportTheme()
  const motionLevel = refreshedTheme.settings.motionLevel === 'subtle' ? 'ultra' : 'subtle'
  await importTheme({ ...refreshedTheme, settings: { ...refreshedTheme.settings, motionLevel } })
  await closeSettings()
  await unchangedFor(1600)
  await noGhost()
  assert.equal(requests.length, beforeThemeRefresh, 'Unrelated theme settings must retain the dismissed turn')
  evidence.dismissalRefresh = { trustedEscape: true, changedSetting: 'motionLevel', observationMs: 1600,
    additionalRequests: requests.length - beforeThemeRefresh, overlayRevived: false }
  checks.push('trusted Escape dismissal survives an actual theme setting save without another suggestion request')

  stage = 'late-reply-after-disable'
  await enabled(false)
  mode = 'hold'
  await enabled(true)
  await closeSettings()
  const pending = await awaitHeld()
  await enabled(false)
  await closeSettings()
  assert.equal((await suggesterState()).enabled, false)
  await releaseHeld(pending)
  await noGhost()
  await unchangedFor(1600)
  assert.ok(!(await page.locator('body').textContent()).includes(LATE_SUGGESTION))
  evidence.lateReply = { disabledBeforeRelease: true, outcome: requests.at(-1).outcome,
    observationMs: 1600, overlayRevived: false }
  checks.push('a held synthetic suggest released after confirmed native disable cannot revive a ghost or draft')
  assert.ok(requests.slice(firstIndex).every(request => request.sessionId === fixtureSessionId && request.hasAssistant),
    'Every suggestion must belong to the selected session and include an assistant turn')
  assert.equal(promptRequests, 0)
  assert.deepEqual(errors, [])
} catch (error) {
  failure = error
  errors.push(error.message)
  evidence.failureStage = stage
  if (page && !page.isClosed()) {
    try { evidence.failureState = await page.evaluate(promptSnapshot, { sessionId: fixtureSessionId }) }
    catch (snapshotError) { evidence.failureStateError = snapshotError.message }
    try { await page.screenshot({ path: join(output, 'failure-prompt.png'), timeout: 5000 }); evidence.failureScreenshot = 'failure-prompt.png' }
    catch (screenshotError) { evidence.failureScreenshotError = screenshotError.message }
  }
} finally {
  restoring = true
  if (page && !page.isClosed()) await page.evaluate(() => window.__prismPromptFollowup?.stopObserving?.()).catch(() => {})
  for (const pending of held) await attempt('heldRouteSettled', () => releaseHeld(pending))
  if (cdp) await attempt('imeEnded', async () => {
    await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await cdp.detach()
  })
  if (page && originalSuggester) await attempt('suggesterPausedForRestore', async () => {
    await enabled(false); await closeSettings()
  })
  if (page && originalDraft !== undefined) await attempt('composerDraftRestored', async () => {
    if (await dialog.isVisible()) await closeSettings()
    assert.equal(await page.locator(`[data-row-key="${fixtureRowKey}"]`).count() > 0, true)
    await replaceNativeDraft(originalDraft)
    assert.equal(await editor().textContent(), originalDraft)
  })
  if (page && originalTheme) await attempt('themeSettingsRestored', async () => { await importTheme(originalTheme) })
  if (page && originalSuggester) await attempt('suggesterConfigRestored', async () => {
    await enabled(originalSuggester.enabled)
    assert.deepEqual(configFields(await suggesterState()), originalSuggester)
  })
  if (page && originalJsonDraft !== undefined) await attempt('settingsJsonDraftRestored', async () => {
    await settings('config')
    await dialog.locator('textarea').fill(originalJsonDraft)
    assert.equal(await dialog.locator('textarea').inputValue(), originalJsonDraft)
    await closeSettings()
  })
  if (promptRequests !== 0) { errors.push(`Blocked ${promptRequests} unexpected native prompt attempts`); failure ??= new Error('Native prompt attempted') }
  if (errors.length && !failure) failure = new Error('Browser or restoration errors')
  const result = { status: failure ? 'failed' : 'passed', checks, errors, evidence, promptRequests,
    suggestions: requests, completeParity: false,
    scope: 'Existing synthetic Host on 5193, real native Beta settings/session/Lexical and real browser timers; only suggest responses synthesized. No Host launch/build/install/model call.',
    limits: 'Main must run serially after its unified build/install. Readiness and diagnostics only inspect DOM and observe mutations; they do not disable animation or change product guards. A ghost timeout with no suggest requests remains an acceptance failure. CDP IME is Chromium composition, not an OS IME claim. An aborted intercepted fetch can cancel late fulfillment before delivery; outcome is recorded. No real provider quality/host suggestion-cache/TTL or complete-parity claim. Settings values are restored; revision receipts and cleared ephemeral caches are not byte-for-byte restored.' }
  try { await writeFile(join(output, 'prompt-followup.json'), JSON.stringify(result, null, 2) + '\n') }
  finally { await browser?.close() }
}
if (failure) throw failure
console.log(JSON.stringify({ checks, errors, promptRequests, output: join(output, 'prompt-followup.json') }, null, 2))
