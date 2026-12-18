/** Real saved native code cards; synthetic profile and headless Chromium only. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'
import { clickNativePrismSettings, waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const checks = [], errors = [], evidence = {}
const active = '[data-conversation-content][data-content-phase="active"]'
const contentFixtureTitle = /\[PRISM-CONTENT-ACCEPTANCE\]|Prism local content acceptance/iu
let prompts = 0, original
let settingsBooted = false
await page.route('**/api/session/prompt', route => { prompts++; return route.abort() })
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function nativePrismReady() {
  // The theme removes its own data-sidebar-root marker when disabled.
  await page.locator('[data-slot="sidebar"] > *, [data-sidebar-root]').first().waitFor({ state: 'attached', timeout: 30000 })
  // This stylesheet is registered by the real client plugin even when its theme is disabled.
  await page.locator('style[data-plugin-css="@deepseek-ai/dsh-client-ui-prism/prism-core.css"]')
    .waitFor({ state: 'attached', timeout: 30000 })
}
async function settings() {
  // rc.3 mounts the saved-session list after the shell. Opening Settings before
  // that boundary can be undone when the session model replaces the sheet.
  // The final restore runs after a 390px navigation and must use the already
  // booted shell instead of waiting for one particular saved-session title.
  if (!settingsBooted) {
    await waitForNativeSettingsBoot(page)
    settingsBooted = true
  }
  await nativePrismReady()
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: /^(账号菜单|Account menu)$/ })
    if (!await account.isVisible()) await page.locator('[data-sidebar-opener]').click()
    await account.click()
    await page.getByRole('menuitem', { name: /^(设置|Settings)(?:\s|$)/ }).click()
  }
  await dialog.waitFor({ state: 'visible' })
  const prism = dialog.getByRole('button', { name: 'Prism 主题', exact: true })
  await prism.waitFor({ state: 'visible', timeout: 30000 })
  await clickNativePrismSettings(page, dialog)
  // The rc.2 settings host replaces the native dialog subtree when a plugin
  // section is selected, so scope this next control from the live document.
  const configTab = page.locator('[data-prism-tab="config"]:visible').first()
  await configTab.waitFor({ state: 'visible' })
  if (await configTab.getAttribute('aria-selected') !== 'true') await configTab.click()
}
async function apply(payload) {
  await settings()
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await dialog.locator('[data-prism-import]').click()
  // rc.3 can unmount the native settings surface immediately after a successful
  // import. Accept that persistence boundary as well as the short-lived status
  // node; the behavior assertions below still fail if the import did not apply.
  await page.waitForFunction(() => {
    const status = document.querySelector('[data-prism-config-status]')?.textContent ?? ''
    return /配置已安全校验并导入/.test(status) || !document.querySelector('[role="dialog"]')
  })
  // rc.3 keeps the settings portal and its pointer-blocking mask mounted after
  // a successful import. Close it explicitly before using the native sidebar.
  if (await dialog.isVisible()) await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  // Import is the native persistence boundary; the newer Harness may close and
  // remount its settings surface immediately afterward. The following real UI
  // assertions verify the imported behavior, and the final import restores the
  // original isolated profile settings.
}
async function savedCodeCandidates() {
  await revealDemonstrationChats(page)
  const workspace = page.locator('[data-sidebar-workspaces]')
  const rows = workspace.locator('[data-row-key^="session:"]:visible')
  const matching = rows.filter({ hasText: contentFixtureTitle })
  // revealDemonstrationChats intentionally stops as soon as RC8 is visible.
  // The saved content acceptance replies are older, behind the native history expander.
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await matching.count()) {
      return matching.evaluateAll(elements => elements.map(row => ({ key: row.getAttribute('data-row-key'), title: row.textContent })))
    }
    const more = workspace.getByText(/^展开其余.*个会话$/).first()
    if (!await more.isVisible()) break
    const count = await rows.count()
    await more.click()
    await page.waitForFunction(previous => [...document.querySelectorAll('[data-sidebar-workspaces] [data-row-key^="session:"]')]
      .filter(row => row.getClientRects().length > 0).length > previous, count)
  }
  evidence.visibleSessions = await rows.evaluateAll(elements => elements.map(row => ({ key: row.getAttribute('data-row-key'), title: row.textContent })))
  assert.fail(`Native history exposes no saved content-acceptance session: ${JSON.stringify(evidence.visibleSessions)}`)
}
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await settings()
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue())
  delete original.thought
  delete original.nativeAppearance
  const baseline = { ...original.settings, enabled: true, language: 'zh-CN', lang: 'zh-CN',
    projectPartitions: 'off', autoUpdate: 'off', sidebarNavFold: 'off', seasonalTouches: false,
    mascot: 'off', homeLayout: 'classic', thoughtTranslate: 'off' }
  await apply({ ...original, settings: baseline })
  const candidates = await savedCodeCandidates()
  evidence.candidates = candidates
  evidence.triedSessions = []
  let pre
  for (const candidate of candidates) {
    assert.match(candidate.key ?? '', /^session:[A-Za-z0-9_-]+$/)
    const sessionId = candidate.key.slice('session:'.length)
    evidence.triedSessions.push(candidate.key)
    await page.locator(`[data-row-key="${candidate.key}"]:visible`).first().click()
    const content = page.locator(`${active}[data-conversation-session="${sessionId}"]`)
    // Newer Harness builds nest the step-process surface inside the main chat
    // flow. Either container can be the first match; the saved code probe below
    // is scoped to the exact session and remains the authoritative readiness check.
    await content.locator('[data-chat-flow]').first().waitFor({ state: 'attached', timeout: 15000 })
    // Native route identity mounts before its saved response and syntax highlighting.
    // Scope to this exact session and wait for the actual saved boundary, not the old route.
    const probe = content.locator('.md-code-block pre').filter({ hasText: '// line 1800: deterministic content preserves Settings and 工作区; do not translate user code.' })
    await probe.waitFor({ state: 'attached', timeout: 15000 }).catch(() => {})
    if (await probe.count() === 1) { pre = probe; evidence.sessionKey = candidate.key; break }
  }
  assert.ok(pre, `Saved native 1,800-line reply missing after loading content sessions: ${JSON.stringify(evidence.triedSessions)}`)
  const text = await pre.textContent()
  assert.ok(text.split('\n').length >= 1800)
  const block = pre.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," md-code-block ")][1]')
  const fold = block.locator('.ag-cs-code-fold-btn')
  await fold.waitFor({ state: 'visible' })
  assert.match(await fold.textContent(), /1800/)
  const handles = await block.evaluateHandle(element => ({ block: element, pre: element.querySelector('pre'), button: element.querySelector('.ag-cs-code-fold-btn') }))
  checks.push('the saved native 1,800-line response receives one real fold action and retains its exact code')

  // Use the real sticky header with its native scrollport. No geometry is mocked.
  await block.evaluate(element => {
    const port = element.closest('[data-conversation-scroll]')
    assertNative(port)
    function assertNative(value) { if (!value) throw new Error('Native scrollport missing') }
    const top = element.getBoundingClientRect().top - port.getBoundingClientRect().top
    port.scrollTop += top + 120
  })
  const before = await block.evaluate(element => {
    const port = element.closest('[data-conversation-scroll]')
    return { scroll: port.scrollTop, top: element.getBoundingClientRect().top, portTop: port.getBoundingClientRect().top,
      height: element.querySelector('pre').getBoundingClientRect().height }
  })
  // The header is native sticky, so a trusted click remains within this code card.
  await fold.click()
  assert.equal(await block.getAttribute('data-ag-cs-code-folded'), '1')
  const after = await block.evaluate(element => {
    const port = element.closest('[data-conversation-scroll]')
    const code = element.querySelector('pre'), style = getComputedStyle(code)
    return { scroll: port.scrollTop, maxScroll: port.scrollHeight - port.clientHeight, top: element.getBoundingClientRect().top,
      height: code.getBoundingClientRect().height, maxHeight: style.maxHeight, boxSizing: style.boxSizing,
      paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, overflow: style.overflow }
  })
  evidence.folding = { before, after }
  assert.ok(before.top < before.portTop)
  assert.equal(after.maxHeight, '156px')
  assert.ok(after.height <= 157)
  assert.ok(after.scroll < before.scroll, 'Folding a card above the viewport compensates its own scroll position')
  const target = Math.max(0, before.scroll + Math.round(before.top - before.portTop - 12))
  assert.ok(Math.abs(after.scroll - Math.min(after.maxScroll, target)) < 2, 'Only one compensation, including at native scroll limits')
  assert.equal(await pre.textContent(), text)
  await fold.click()
  assert.equal(await block.getAttribute('data-ag-cs-code-folded'), null)
  checks.push('trusted sticky-header folding anchors the actual native scrollport, limits visible height, and expands without changing code')

  await page.setViewportSize({ width: 390, height: 844 })
  await pre.scrollIntoViewIfNeeded()
  await fold.click()
  assert.equal(await block.getAttribute('data-ag-cs-code-folded'), '1')
  assert.equal(await pre.textContent(), text)
  await page.screenshot({ path: join(output, 'workbench-code-390.png') })
  checks.push('390px native long-code folding remains actionable without truncating stored text')

  await page.setViewportSize({ width: 1440, height: 1000 })
  await apply({ ...original, settings: { ...baseline, enabled: false } })
  assert.equal(await page.locator('.ag-cs-code-fold-btn').count(), 0)
  assert.equal(await page.locator('[data-ag-cs-code-folded],[data-ag-cs-code-sticky],[data-ag-cs-code-actions]').count(), 0)
  assert.equal(await pre.textContent(), text)
  await apply({ ...original, settings: baseline })
  await block.locator('.ag-cs-code-fold-btn').waitFor({ state: 'attached' })
  assert.equal(await block.locator('.ag-cs-code-fold-btn').count(), 1)
  evidence.identity = await handles.evaluate(record => ({ sameBlock: record.block.isConnected,
    samePre: record.block.querySelector('pre') === record.pre,
    retiredButtonDetached: !record.button.isConnected }))
  assert.deepEqual(evidence.identity, { sameBlock: true, samePre: true, retiredButtonDetached: true })
  checks.push('disable removes owned code UI and fold markers; re-enable uses the same native card and code with one fresh action')
  assert.equal(prompts, 0)
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'failure-workbench-code.png') }).catch(() => {})
  throw error
} finally {
  if (original) await apply(original).catch(error => errors.push('restore: ' + error.message))
  await writeFile(join(output, 'workbench-code.json'), JSON.stringify({ checks, errors, evidence, prompts }, null, 2))
  await browser.close()
}
console.log(JSON.stringify({ checks, errors, prompts }, null, 2))
