/** Installed native settings readiness and Host snapshot consistency. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PRISM_PROBE_URL, output = process.env.PRISM_PROBE_OUTPUT
assert.ok(url && output && new URL(url).hostname === '127.0.0.1' && new URL(url).port === '5193')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const checks = [], errors = [], evidence = {}
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
let mutations = 0, mutationRequests = 0, describePosts = 0, firstFailureStatus = null, releaseInitial, releaseRecovery
let failNextMutation = false
let releaseHeldMalformed
let failedMutationPayload = null
const describeStatuses = []
const firstGate = new Promise(resolve => { releaseInitial = resolve })
const recoveryGate = new Promise(resolve => { releaseRecovery = resolve })
const heldMalformedGate = new Promise(resolve => { releaseHeldMalformed = resolve })
let notifyFirstSeen, notifyRecoverySeen
const firstSeen = new Promise(resolve => { notifyFirstSeen = resolve })
const recoverySeen = new Promise(resolve => { notifyRecoverySeen = resolve })
let notifyMalformedStarted, notifyRecoveryDescribe
const malformedStarted = new Promise(resolve => { notifyMalformedStarted = resolve })
let recoveryDescribe = new Promise(resolve => { notifyRecoveryDescribe = resolve })
const observeRequest = request => {
  if (new URL(request.url()).pathname === '/api/settings/mutate') mutationRequests++
}
page.on('pageerror', error => errors.push(error.message))
page.on('request', observeRequest)
page.on('response', response => {
  if (new URL(response.url()).pathname === '/api/settings/describe') describeStatuses.push(response.status())
})
page.setDefaultTimeout(15000)

async function openPrism(tab) {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  if (tab) await dialog.locator('[data-prism-tab="' + tab + '"]').click()
}

try {
  await page.addInitScript(() => {
    window.__prismSettingsReadinessTrace = []
    window.__prismHoldSettingsRetry = false
    window.__prismHeldSettingsRetryTimers = 0
    const nativeSetTimeout = window.setTimeout
    window.setTimeout = function (handler, delay, ...args) {
      if (window.__prismHoldSettingsRetry && delay === 1500) {
        window.__prismHeldSettingsRetryTimers++
        return 0x7ffffff0
      }
      return Reflect.apply(nativeSetTimeout, window, [handler, delay, ...args])
    }
    const observer = new MutationObserver(records => {
      if (!records.some(record => record.type === 'childList' || record.attributeName === 'data-prism-settings-readiness')) return
      const statuses = [...document.querySelectorAll('[data-prism-settings-readiness]')].map(node => node.getAttribute('data-prism-settings-readiness'))
      for (const status of statuses) {
        if (window.__prismSettingsReadinessTrace.at(-1) !== status) window.__prismSettingsReadinessTrace.push(status)
      }
    })
    const attach = () => {
      if (!document.documentElement) return
      observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-prism-settings-readiness'] })
    }
    if (document.documentElement) attach()
    else document.addEventListener('DOMContentLoaded', attach, { once: true })
  })
  await page.route('**/api/session/prompt', route => route.abort())
  await page.route('**/api/settings/mutate', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    const message = route.request().postDataJSON()
    assert.equal(message?.type, 'client-request', 'settings writes use the documented client-request envelope')
    assert.equal(message?.method, 'settings/mutate')
    assert.ok(typeof message.rpcId === 'string' && message.rpcId.length > 0, 'settings mutations carry their RPC id')
    const args = message.payload?.args
    assert.ok(args && typeof args === 'object' && !Array.isArray(args), 'settings/mutate carries its named argument object')
    assert.ok(Object.keys(args).every(key => ['ns', 'ops', 'expectedRevision'].includes(key)),
      'settings/mutate carries only its documented parameter names')
    const { ns: namespace, ops, expectedRevision } = args
    assert.equal(namespace, 'ui-prism', 'installed Prism writes target only the ui-prism namespace')
    assert.ok(Array.isArray(ops) && ops.length > 0, 'a settings write contains one or more explicit path operations')
    assert.ok(ops.every(op => op && (op.op === 'set' || op.op === 'unset') && Array.isArray(op.path) && op.path.every(part => typeof part === 'string')),
      'every settings operation carries a valid path-addressed set or unset')
    assert.ok(expectedRevision === undefined || typeof expectedRevision === 'number', 'the expected revision is numeric when supplied')
    if (failNextMutation) {
      failNextMutation = false
      failedMutationPayload = {
        type: message.type,
        method: message.method,
        namespace,
        operations: ops.map(op => ({ op: op.op, path: op.path })),
        expectedRevisionType: typeof expectedRevision,
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'server-response',
          rpcId: message.rpcId,
          result: { ok: false, error: { code: 'gateway/internal', message: 'isolated settings mutation refusal', details: {} } },
        }),
      })
    }
    mutations++
    return route.continue()
  })
  await page.route('**/api/settings/describe', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    describePosts++
    if (describePosts === 1) {
      notifyFirstSeen()
      await firstGate
      firstFailureStatus = 503
      return route.fulfill({ status: firstFailureStatus, contentType: 'text/plain', body: 'isolated one-time settings read failure' })
    }
    if (describePosts === 2) {
      notifyRecoverySeen()
      await recoveryGate
    }
    return route.continue()
  })

  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await firstSeen
  await page.getByText(/Prism queue fixture|RC8 原生会话验收/).first().waitFor({ state: 'visible' })
  await openPrism()
  const section = dialog.locator('[data-prism-settings-section]')
  const loadingNotice = section.locator('[data-prism-settings-readiness="loading"]')
  await loadingNotice.waitFor({ state: 'visible' })
  await page.getByText('正在读取 Prism 设置', { exact: true }).waitFor()
  assert.equal(await dialog.locator('[data-prism-setting]').count(), 0, 'loading must not expose placeholder-backed settings')
  assert.equal(await dialog.locator('[data-prism-toggle]').count(), 0, 'loading must not expose a false Disabled toggle')
  evidence.loading = { localized: true, settingControls: 0, quickToggles: 0, mutations }
  checks.push('installed settings remain localized and expose no placeholder controls while the real Host describe request is pending')

  releaseInitial()
  await recoverySeen
  await section.locator('[data-prism-settings-readiness="loading"]').waitFor({ state: 'visible' })
  const traceWhileRetryPending = await page.evaluate(() => [...window.__prismSettingsReadinessTrace])
  assert.ok(traceWhileRetryPending.includes('loading'), 'the Host retry must continue to present a loading state instead of a false disabled value')
  assert.equal(await dialog.locator('[data-prism-setting]').count(), 0)
  assert.equal(mutations, 0)
  evidence.failedRead = { httpStatus: firstFailureStatus, hostRetryRequestPending: true, observedStates: traceWhileRetryPending, mutations }
  releaseRecovery()

  await dialog.locator('[data-prism-settings-readiness]').waitFor({ state: 'detached' })
  await dialog.locator('[data-prism-tab="appearance"][aria-selected="true"]').waitFor()
  checks.push('the native settings Host recovers after an injected describe failure without exposing a false disabled state')

  await openPrism('config')
  const config = dialog.locator('[data-prism-config-tab]')
  await config.locator('[data-prism-export]').click()
  await page.waitForFunction(() => {
    const value = document.querySelector('[data-prism-config-tab] textarea')?.value.trim()
    return !!value && value.startsWith('{')
  })
  const exported = JSON.parse(await config.locator('textarea').inputValue())
  const saved = exported.settings && typeof exported.settings === 'object' ? exported.settings : exported
  assert.equal(typeof saved.enabled, 'boolean', 'exported Host settings must include the master switch')
  assert.equal(typeof saved.language, 'string', 'exported Host settings must include the language preference')
  evidence.hostSaved = { enabled: saved.enabled, language: saved.language, exportSchema: exported.schema ?? null }

  await dialog.locator('[data-prism-tab="all"]').click()
  const readySection = dialog.locator('[data-prism-settings-section]')
  const enabledControl = readySection.locator('[data-prism-setting="enabled"]')
  const languageControl = readySection.locator('[data-prism-setting="language"]')
  await enabledControl.waitFor({ state: 'visible' })
  await languageControl.waitFor({ state: 'visible' })
  assert.equal(await enabledControl.getAttribute('data-prism-setting-value'), String(saved.enabled))
  assert.equal(await enabledControl.getAttribute('aria-pressed'), String(saved.enabled))
  assert.equal(await languageControl.inputValue(), saved.language)
  assert.equal(await languageControl.getAttribute('data-prism-setting-value'), saved.language)
  assert.equal(await languageControl.getAttribute('aria-label'), 'Prism 界面语言', 'language control should use the Harness Chinese locale')
  const htmlLanguage = await page.locator('html').getAttribute('lang')
  const localized = {
    htmlLanguage,
    panelTitle: await readySection.getByText('Prism · 黑曜棱镜控制中心', { exact: true }).textContent(),
    panelSubtitle: await readySection.getByText('移植自 Obsidian Prism 并为 DeepSeek Harness 深度适配', { exact: true }).textContent(),
    enabledLabel: (await enabledControl.innerText()).trim(),
    searchLabel: await readySection.getByText('搜索设置项', { exact: true }).textContent(),
    appearanceTab: await readySection.getByRole('tab', { name: '外观与材质', exact: true }).textContent(),
    updateButton: await readySection.getByRole('button', { name: '检查更新', exact: true }).textContent(),
  }
  assert.ok(htmlLanguage?.toLowerCase().startsWith('zh'), 'Prism auto language must follow the Chinese Harness locale, got ' + htmlLanguage)
  assert.equal(localized.enabledLabel, saved.enabled ? '已开启' : '已关闭')
  evidence.prismControls = { enabled: await enabledControl.getAttribute('data-prism-setting-value'), language: await languageControl.inputValue(), languageLabel: await languageControl.getAttribute('aria-label'), ...localized }
  await page.screenshot({ path: join(output, 'settings-readiness-recovered.png') })
  checks.push('the recovered settings panel, control center and update actions follow the Chinese Harness locale and retain the Host values')

  evidence.describe = { requests: describePosts, statuses: [...describeStatuses], recoveredAfterInjected503: describeStatuses.includes(503) && describeStatuses.some(status => status >= 200 && status < 300), observedStates: await page.evaluate(() => [...window.__prismSettingsReadinessTrace]) }
  assert.ok(evidence.describe.recoveredAfterInjected503, 'a failed Host describe must recover through a later real 2xx response')
  evidence.settingsMutations = mutations
  assert.equal(mutations, 0, 'readiness inspection, retry, and export must not mutate Host settings')
  assert.equal(mutationRequests, 0, 'no settings mutation should have been attempted before the controlled refusal')

  // Hold a mirror refresh after a failed write, then answer with a malformed
  // descriptor while ConfigForm continues to expose its last ready value.
  let describeControl = 'held-error'
  let recoveryDescribeReady = false
  recoveryDescribe = new Promise(resolve => { notifyRecoveryDescribe = resolve })
  await page.unroute('**/api/settings/describe')
  await page.route('**/api/settings/describe', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    describePosts++
    const message = route.request().postDataJSON()
    if (describeControl === 'held-error') {
      describeControl = 'malformed-held'
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'server-response',
          rpcId: message.rpcId,
          result: { ok: false, error: { code: 'gateway/internal', message: 'isolated held-view refresh failure', details: {} } },
        }),
      })
    }
    if (describeControl === 'malformed-held') {
      notifyMalformedStarted()
      await heldMalformedGate
      const response = await route.fetch()
      const body = await response.json()
      const namespaces = body?.result?.value?.namespaces
      assert.ok(Array.isArray(namespaces), 'the isolated Host returned its descriptor for the malformed sample')
      const prism = namespaces.find(namespace => namespace.ns === 'ui-prism')
      assert.ok(prism && prism.value && typeof prism.value === 'object')
      prism.value = { ...prism.value, enabled: 'not-a-boolean' }
      return route.fulfill({ response, body: JSON.stringify(body) })
    }
    if (describeControl === 'recovery') {
      describeControl = 'after-recovery'
      if (!recoveryDescribeReady) {
        recoveryDescribeReady = true
        notifyRecoveryDescribe()
      }
    }
    return route.continue()
  })

  const originalEnabled = await enabledControl.getAttribute('data-prism-setting-value')
  failNextMutation = true
  await enabledControl.click()
  const heldError = readySection.locator('[data-prism-settings-readiness="error"]')
  await heldError.waitFor({ state: 'visible' })
  await readySection.getByText('当前无法读取最新设置。上次确认的设置仍保留，编辑功能暂时锁定。', { exact: true }).waitFor()
  assert.equal(await enabledControl.getAttribute('data-prism-setting-value'), originalEnabled,
    'a refused write must not optimistically change the confirmed toggle value')
  assert.equal(await enabledControl.evaluate(node => node.hasAttribute('inert')), true,
    'writes must be inert while the held snapshot is in error')
  const errorWriteCoverage = await readySection.evaluate(root => {
    const nodes = [...root.querySelectorAll('[data-prism-settings-write]')]
    return { count: nodes.length, inert: nodes.filter(node => node.hasAttribute('inert')).length }
  })
  assert.ok(errorWriteCoverage.count > 0 && errorWriteCoverage.inert === errorWriteCoverage.count,
    'every write region must be inert while the held snapshot is in error')
  assert.ok(failedMutationPayload, 'the controlled refusal observed a real Host mutation request')
  await malformedStarted

  await dialog.locator('[data-prism-tab="config"]').click()
  const configTab = dialog.locator('[data-prism-config-tab]')
  const lockedExportButton = configTab.locator('[data-prism-export]')
  const lockedImportButton = configTab.locator('[data-prism-import]')
  const lockedResetButton = configTab.locator('[data-prism-reset]')
  await lockedExportButton.waitFor({ state: 'visible' })
  assert.equal(await lockedImportButton.evaluate(node => node.hasAttribute('inert')), true)
  assert.equal(await lockedResetButton.evaluate(node => node.hasAttribute('inert')), true)
  await lockedExportButton.click()
  await page.waitForFunction(() => {
    const value = document.querySelector('[data-prism-config-tab] textarea')?.value.trim()
    return !!value && value.startsWith('{')
  })
  const lockedExport = JSON.parse(await configTab.locator('textarea').inputValue())
  assert.equal(lockedExport.settings?.enabled ?? lockedExport.enabled, saved.enabled)
  assert.equal(lockedExport.settings?.language ?? lockedExport.language, saved.language)

  await dialog.locator('[data-prism-tab="all"]').click()
  const lockedSearch = readySection.getByRole('searchbox', { name: '搜索设置项', exact: true })
  await lockedSearch.waitFor({ state: 'visible' })
  assert.equal(await lockedSearch.evaluate(node => node.hasAttribute('inert')), false)
  await lockedSearch.fill('语言')
  const lockedResults = readySection.getByRole('region', { name: '搜索设置项', exact: true })
  await lockedResults.getByRole('button').first().waitFor({ state: 'visible' })
  await lockedSearch.fill('')
  await lockedResults.waitFor({ state: 'detached' })
  evidence.lockedReadSurface = {
    mutationRequests, forwardedMutations: mutations, enabled: originalEnabled,
    exportMatchesConfirmed: true, searchResultsRendered: true, writesInert: true,
  }
  checks.push('a held-view refresh failure keeps the confirmed toggle and locks writes while navigation, search and export remain usable')

  describeControl = 'recovery'
  await page.evaluate(() => { window.__prismHoldSettingsRetry = true })
  releaseHeldMalformed()
  const invalidNotice = readySection.locator('[data-prism-settings-readiness="invalid"]')
  await invalidNotice.waitFor({ state: 'visible' })
  await invalidNotice.getByText('Prism 设置格式无法识别', { exact: true }).waitFor()
  assert.equal(await enabledControl.getAttribute('data-prism-setting-value'), originalEnabled,
    'a malformed descriptor must not replace the confirmed form value with a default')
  assert.equal(await enabledControl.evaluate(node => node.hasAttribute('inert')), true)
  const malformedEvaluation = {
    confirmedValuePreserved: true,
    writesInert: true,
    retryVisible: await invalidNotice.getByRole('button', { name: '重试读取', exact: true }).isVisible(),
  }
  assert.equal(malformedEvaluation.retryVisible, true)

  const retryButton = invalidNotice.getByRole('button', { name: '重试读取', exact: true })
  const describesBeforeManualRetry = describePosts
  await retryButton.click()
  await recoveryDescribe
  assert.equal(describePosts, describesBeforeManualRetry + 1,
    'the explicit retry starts a new describe request instead of relying on the automatic retry timer')
  await readySection.locator('[data-prism-settings-readiness]').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('[data-prism-setting="enabled"]')?.hasAttribute('inert') === false)
  assert.equal(await enabledControl.getAttribute('data-prism-setting-value'), originalEnabled)
  assert.equal(await enabledControl.getAttribute('aria-pressed'), String(saved.enabled))
  const heldAutomaticRetryTimers = await page.evaluate(() => {
    window.__prismHoldSettingsRetry = false
    return window.__prismHeldSettingsRetryTimers
  })
  assert.ok(heldAutomaticRetryTimers >= 1,
    'the malformed state schedules its normal automatic retry, held only to isolate the explicit retry click')
  evidence.malformedRecovery = {
    ...malformedEvaluation,
    formValueRestored: await enabledControl.getAttribute('data-prism-setting-value'),
    forwardedMutations: mutations,
    describeRequests: describePosts,
    heldAutomaticRetryTimers,
    controlledRefusal: failedMutationPayload,
  }
  assert.equal(mutations, 0, 'the controlled refusal and malformed recovery must never forward a settings write')
  checks.push('an invalid descriptor is surfaced as invalid rather than disabled, and explicit retry recovers the confirmed settings without writing')

  await page.unroute('**/api/settings/describe')
  await page.route('**/api/settings/describe', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    const response = await route.fetch()
    const body = await response.json()
    const namespaces = body?.result?.value?.namespaces
    assert.ok(Array.isArray(namespaces), 'the isolated Harness returned its documented settings descriptor')
    const prism = namespaces.find(namespace => namespace.ns === 'ui-prism')
    assert.ok(prism && prism.value && typeof prism.value === 'object', 'the isolated descriptor contains the Prism namespace')
    prism.value = { ...prism.value, enabled: false }
    return route.fulfill({ response, body: JSON.stringify(body) })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText(/Prism queue fixture|RC8 原生会话验收/).first().waitFor({ state: 'visible' })
  await page.locator('[data-composer-card]').first().waitFor({ state: 'attached' })
  await openPrism('all')
  const disabledControl = dialog.locator('[data-prism-settings-section] [data-prism-setting="enabled"][data-prism-setting-value="false"]')
  await disabledControl.waitFor({ state: 'visible' })
  assert.equal(await disabledControl.getAttribute('aria-pressed'), 'false')
  assert.equal((await disabledControl.innerText()).trim(), '已关闭')
  assert.equal(mutations, 0, 'rendering an explicitly disabled synthetic Host snapshot must not enable or persist it')
  evidence.explicitlyDisabledSnapshot = { enabled: await disabledControl.getAttribute('data-prism-setting-value'), label: (await disabledControl.innerText()).trim(), responseOnlyOverride: true, mutations }
  checks.push('an explicitly disabled Host snapshot remains Chinese and disabled without any corrective write')

  // A real SettingsDescribeValue.writable=false keeps the confirmed Prism
  // values readable while every write region must lock and read/export tools
  // must remain reachable by pointer and keyboard.
  await page.unroute('**/api/settings/describe')
  await page.route('**/api/settings/describe', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    const response = await route.fetch()
    const body = await response.json()
    const view = body?.result?.value
    assert.equal(typeof view?.writable, 'boolean', 'the installed Host describes its writable capability')
    view.writable = false
    return route.fulfill({ response, body: JSON.stringify(body) })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText(/Prism queue fixture|RC8 原生会话验收/).first().waitFor({ state: 'visible' })
  await page.locator('[data-composer-card]').first().waitFor({ state: 'attached' })
  await openPrism('all')
  const readonlySection = dialog.locator('[data-prism-settings-section]')
  const readonlyNotice = readonlySection.locator('[data-prism-settings-readonly]')
  await readonlyNotice.waitFor({ state: 'visible' })
  assert.equal((await readonlyNotice.innerText()).trim(), '设置已读取，但 Harness 当前不允许写入。现有值保持不变，编辑功能已锁定。')
  const readonlyEnabled = readonlySection.locator('[data-prism-setting="enabled"]')
  await readonlyEnabled.waitFor({ state: 'visible' })
  assert.equal(await readonlyEnabled.getAttribute('data-prism-setting-value'), String(saved.enabled))
  assert.equal(await readonlyEnabled.getAttribute('aria-pressed'), String(saved.enabled))
  const readonlyWrites = await readonlySection.evaluate(root => {
    const nodes = [...root.querySelectorAll('[data-prism-settings-write]')]
    return { count: nodes.length, inert: nodes.filter(node => node.hasAttribute('inert')).length }
  })
  assert.ok(readonlyWrites.count > 0 && readonlyWrites.inert === readonlyWrites.count,
    'a real Host read-only snapshot must make every write region inert')
  const readonlyMutationRequestsBefore = mutationRequests
  const readonlyTabs = dialog.locator('[data-prism-tab]')
  assert.ok(await readonlyTabs.count() > 0)
  assert.equal(await readonlyTabs.evaluateAll(nodes => nodes.every(node => !node.hasAttribute('inert'))), true,
    'settings navigation must remain usable while writes are locked')
  const readonlyConfigTab = dialog.locator('[data-prism-tab="config"]')
  await readonlyConfigTab.focus()
  assert.equal(await readonlyConfigTab.evaluate(node => document.activeElement === node), true,
    'the configuration tab must remain keyboard reachable in read-only mode')
  await page.keyboard.press('Enter')
  const readonlyConfig = dialog.locator('[data-prism-config-tab]')
  const readonlyExport = readonlyConfig.locator('[data-prism-export]')
  await readonlyExport.waitFor({ state: 'visible' })
  assert.equal(await readonlyConfig.locator('[data-prism-import]').evaluate(node => node.hasAttribute('inert')), true)
  assert.equal(await readonlyConfig.locator('[data-prism-reset]').evaluate(node => node.hasAttribute('inert')), true)
  await readonlyExport.click()
  await page.waitForFunction(() => {
    const value = document.querySelector('[data-prism-config-tab] textarea')?.value.trim()
    return !!value && value.startsWith('{')
  })
  const readonlyExportValue = JSON.parse(await readonlyConfig.locator('textarea').inputValue())
  assert.equal(readonlyExportValue.settings?.enabled ?? readonlyExportValue.enabled, saved.enabled)
  assert.equal(readonlyExportValue.settings?.language ?? readonlyExportValue.language, saved.language)
  await dialog.locator('[data-prism-tab="all"]').click()
  const readonlySearch = readonlySection.getByRole('searchbox', { name: '搜索设置项', exact: true })
  await readonlySearch.waitFor({ state: 'visible' })
  assert.equal(await readonlySearch.evaluate(node => node.hasAttribute('inert')), false)
  await readonlySearch.fill('语言')
  const readonlyResults = readonlySection.getByRole('region', { name: '搜索设置项', exact: true })
  await readonlyResults.getByRole('button').first().waitFor({ state: 'visible' })
  await readonlySearch.fill('')
  await readonlyResults.waitFor({ state: 'detached' })
  await page.waitForTimeout(100)
  assert.equal(mutationRequests, readonlyMutationRequestsBefore, 'read-only navigation, search and export must not attempt a mutate request')
  assert.equal(mutations, 0)
  evidence.realReadOnlySnapshot = {
    writable: false,
    statusText: (await readonlyNotice.innerText()).trim(),
    confirmedEnabled: saved.enabled,
    writeRegions: readonlyWrites,
    keyboardTab: true,
    exportMatchesConfirmed: true,
    searchResultsRendered: true,
    forwardedMutations: mutations,
    mutationRequests: mutationRequests - readonlyMutationRequestsBefore,
  }
  checks.push('a real Host writable=false snapshot preserves confirmed values, locks every write region and leaves localized navigation, search and export usable')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'settings-readiness-failure.png') }).catch(() => {})
  throw error
} finally {
  releaseInitial()
  releaseRecovery()
  releaseHeldMalformed()
  evidence.settingsMutations = mutations
  evidence.settingsMutationRequests = mutationRequests
  evidence.describePosts = describePosts
  evidence.describeStatuses = [...describeStatuses]
  evidence.failedMutationPayload = failedMutationPayload
  page.off('request', observeRequest)
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {})
  await writeFile(join(output, 'settings-readiness.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close()
}
