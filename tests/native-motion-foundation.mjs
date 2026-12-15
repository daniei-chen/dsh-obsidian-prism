/** Installed motion/input acceptance. Real Harness controls; hidden synthetic profile only. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.origin })
let promptRequests = 0
await context.route('**/api/session/prompt', route => { promptRequests++; return route.abort() })
const page = await context.newPage()
page.setDefaultTimeout(15000)
const checks = [], errors = [], evidence = {}
let original, originalDraft, originalPreference
page.on('pageerror', error => errors.push(error.message))
await page.addInitScript(() => {
  const animate = Element.prototype.animate
  window.__motionFoundation = []
  Element.prototype.animate = function (keyframes, options) {
    if (Array.isArray(keyframes)) {
      window.__motionFoundation.push({ tag: this.tagName, testid: this.getAttribute('data-testid'),
        slot: this.closest('[data-slot]')?.getAttribute('data-slot'), submit: this.hasAttribute('data-composer-submit'),
        permission: this.hasAttribute('data-prism-permission-trigger'), frames: keyframes.map(frame => ({ transform: frame.transform, scale: frame.scale })) })
      if (window.__motionFoundation.length > 300) window.__motionFoundation.shift()
    }
    return animate.call(this, keyframes, options)
  }
})
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const editor = page.locator('[data-composer-input][contenteditable="true"]')
async function settings() {
  if (!await dialog.isVisible()) {
    if (!await page.getByRole('button', { name: '账号菜单', exact: true }).isVisible()) await page.locator('[data-sidebar-opener]').click()
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="config"]').click()
}
async function apply(settings) {
  await settingsDialogImport({ settings })
}
async function settingsDialogImport(payload) {
  await settings()
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => /配置已安全校验并导入/.test(document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
  await dialog.locator('[data-prism-export]').click()
  const saved = JSON.parse(await dialog.locator('textarea').inputValue())
  for (const [key, value] of Object.entries(payload.settings ?? {})) assert.deepEqual(saved.settings[key], value, key)
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
async function clearTrace() { await page.evaluate(() => { window.__motionFoundation = [] }) }
async function hostPresses() {
  return page.evaluate(() => window.__motionFoundation.filter(entry => entry.frames.some(frame => /0\.965/.test(frame.transform ?? frame.scale ?? ''))))
}
async function caretVisible(visible) {
  await page.waitForFunction(visible => Boolean(document.querySelector('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]')) === visible, visible)
}
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await editor.waitFor()
  originalDraft = await editor.textContent()
  originalPreference = await page.locator('[data-prism-theme-toggle]').getAttribute('data-preference')
  await settings()
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue())
  delete original.thought
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  const baseline = { ...original.settings, enabled: true, motionLevel: 'standard', ignoreReducedMotion: false, smoothCaret: true, strictInputFocus: 'off', contextMenu: true }
  await apply(baseline)
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'standard')

  for (const selector of ['[data-slot="conversation.input.model"] button', '[data-slot="conversation.input.permission"] button']) {
    const control = page.locator(selector).first()
    await control.waitFor({ state: 'visible' })
    await clearTrace()
    await control.click()
    assert.deepEqual(await hostPresses(), [], selector + ' must keep its own press owner')
    await page.keyboard.press('Escape')
  }
  checks.push('trusted native model and permission menu clicks retain their actions without a duplicate 0.965 button spring')

  await editor.click()
  await editor.fill('Synthetic motion acceptance; never submitted.')
  const submit = page.locator('[data-composer-submit]').first()
  await submit.waitFor({ state: 'visible' })
  const box = await submit.boundingBox()
  assert.ok(box)
  await clearTrace()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(2, 2)
  await page.mouse.up()
  assert.deepEqual(await hostPresses(), [])
  assert.equal(promptRequests, 0)
  checks.push('trusted send-button press and cancelled release leave native send ownership intact with zero model submissions')

  await clearTrace()
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  assert.ok((await hostPresses()).length > 0, 'ordinary native control must still receive the generic press spring')
  await page.getByRole('menuitem', { name: '设置', exact: true }).waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  checks.push('an ordinary account-menu button still gets the analytical press spring and opens the original native menu')

  await editor.click()
  await editor.fill('Native caret trailing spaces   ')
  await page.keyboard.press('End')
  await caretVisible(true)
  evidence.caret = await page.locator('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]').evaluate(node => {
    const box = node.getBoundingClientRect(), editor = document.querySelector('[data-composer-input]').getBoundingClientRect()
    return { x: box.x, y: box.y, height: box.height, editor: { x: editor.x, y: editor.y, right: editor.right, bottom: editor.bottom } }
  })
  assert.ok(evidence.caret.x >= evidence.caret.editor.x - 2 && evidence.caret.x <= evidence.caret.editor.right + 2)
  await page.keyboard.press('Control+A')
  await caretVisible(false)
  await page.keyboard.press('ArrowRight')
  await caretVisible(true)
  assert.equal(await editor.textContent(), 'Native caret trailing spaces   ')
  checks.push('the installed caret tracks a real Lexical trailing-space insertion, hides for a noncollapsed selection and leaves editor text unchanged')

  const cdp = await context.newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: '输入', selectionStart: 2, selectionEnd: 2 })
  await caretVisible(false)
  await cdp.send('Input.insertText', { text: '输入' })
  await caretVisible(true)
  assert.ok((await editor.textContent()).endsWith('输入'))
  await cdp.detach()
  checks.push('Chromium IME composition hides the custom caret and a real committed insert restores it without intercepting input')

  const draft = await editor.textContent()
  await apply({ ...baseline, smoothCaret: false })
  await page.waitForFunction(() => !document.querySelector('.ag-cs-smooth-caret, [data-ag-cs-smooth-caret]'))
  await editor.click()
  assert.equal(await editor.textContent(), draft)
  await apply(baseline)
  await editor.click()
  await caretVisible(true)
  checks.push('native smooth-caret settings retire owned DOM and restore it on re-enable while retaining the resident draft')

  await editor.fill('')
  await caretVisible(true)
  await editor.fill(Array.from({ length: 24 }, (_, index) => `Native line ${index + 1}`).join('\n'))
  await page.keyboard.press('Control+End')
  await caretVisible(true)
  evidence.multiline = await page.locator('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]').evaluate(node => {
    const caret = node.getBoundingClientRect(), host = document.querySelector('[data-composer-input]').getBoundingClientRect()
    return { caret: { x: caret.x, y: caret.y, height: caret.height }, host: { x: host.x, y: host.y, right: host.right, bottom: host.bottom } }
  })
  assert.ok(evidence.multiline.caret.y >= evidence.multiline.host.y - 2 && evidence.multiline.caret.y < evidence.multiline.host.bottom + 2)
  checks.push('empty and multiline native drafts keep the actual insertion edge within the editor after a real scroll-to-end')

  await page.setViewportSize({ width: 390, height: 844 })
  await editor.click()
  await page.keyboard.press('End')
  await caretVisible(true)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390))
  await page.screenshot({ path: join(output, 'native-motion-390.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  checks.push('the native editor and custom caret remain usable at 390px with no horizontal overflow')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => !document.querySelector('.ag-cs-smooth-caret'))
  await apply({ ...baseline, ignoreReducedMotion: true })
  await editor.click()
  await page.keyboard.press('Control+End')
  await caretVisible(true)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await apply(baseline)
  checks.push('a Chromium reduced-motion change retires the custom caret and the explicit native override restores it without changing the draft')

  const prose = page.locator('[data-conversation-content] p').filter({ hasText: /./ }).first()
  await prose.scrollIntoViewIfNeeded()
  const selected = await prose.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    return selection.toString()
  })
  assert.ok(selected.trim())
  await prose.click({ button: 'right' })
  const menu = page.locator('[data-testid="prism-context-menu"]')
  await menu.waitFor({ state: 'visible' })
  await page.keyboard.press('End')
  await page.keyboard.press('Home')
  assert.equal(await page.locator('[data-prism-ctx-action="copy"]').evaluate(node => document.activeElement === node), true)
  await page.keyboard.press('Enter')
  await menu.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), selected)
  await page.locator('[data-slot="conversation.input.model"] button').first().click({ button: 'right' })
  assert.equal(await menu.count(), 0)
  checks.push('trusted transcript context-menu keyboard navigation copies the selected native prose; model controls retain their own context-menu behavior')

  async function openProseMenu() {
    await prose.scrollIntoViewIfNeeded()
    await prose.evaluate(node => {
      const range = document.createRange(); range.selectNodeContents(node)
      const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range)
    })
    await prose.click({ button: 'right' })
    await menu.waitFor({ state: 'visible' })
  }
  await editor.fill('')
  await openProseMenu()
  const commands = await menu.locator('[data-prism-ctx-action]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-prism-ctx-action')))
  evidence.contextCommands = commands
  assert.ok(commands.includes('plan') && commands.includes('compact'))
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'detached' })
  for (const command of commands.filter(value => value !== 'copy')) {
    // Each command is a separate user interaction. Clear the previous draft
    // through the native editor and wait for its owner to release the draft.
    await editor.focus()
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Backspace')
    await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent.trim() === ''
      && !document.querySelector('[data-composer-card][data-has-draft="true"], [data-composer-draft="true"]'))
    await openProseMenu()
    await menu.locator(`[data-prism-ctx-action="${command}"]`).click()
    await page.waitForFunction(command => document.querySelector('[data-composer-input]')?.textContent.startsWith('/' + command)
      || document.querySelector('[data-testid="prism-ctx-toast"]'), command)
    const draft = await editor.textContent()
    assert.ok(draft.startsWith('/' + command), `${command} must reach the editable composer`)
    if (command === 'compact') assert.equal(draft, '/compact')
    else assert.ok(draft.includes('> ' + selected.trim().split(/\r?\n/)[0]), `${command} retains selected quote`)
  }
  await editor.fill('Preserve this native draft.')
  await openProseMenu()
  await menu.locator('[data-prism-ctx-action="plan"]').click()
  assert.equal(await editor.textContent(), 'Preserve this native draft.')
  await openProseMenu()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'detached' })
  assert.equal(promptRequests, 0)
  checks.push('every available native context command prepares a quoted editable draft (compact stays bare); nonempty drafts and Escape dismissal are preserved with zero submissions')

  await editor.fill('')
  const toggle = page.locator('[data-prism-theme-toggle]')
  const before = await toggle.getAttribute('data-preference')
  await toggle.click()
  await page.waitForFunction(before => document.querySelector('[data-prism-theme-toggle]')?.getAttribute('data-preference') !== before, before)
  await page.waitForFunction(() => !document.querySelector('[data-prism-theme-transition]'))
  await toggle.click()
  await page.waitForFunction(() => !document.querySelector('[data-prism-theme-transition]'))
  checks.push('trusted native theme switches finish their transition and retain the Harness preference owner')

  await apply({ ...baseline, enabled: false })
  await page.waitForFunction(() => !document.querySelector('.ag-cs-smooth-caret'))
  await prose.click({ button: 'right' })
  assert.equal(await menu.count(), 0)
  await clearTrace()
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  assert.deepEqual(await hostPresses(), [])
  await page.getByRole('menuitem', { name: '设置', exact: true }).waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  checks.push('theme disable removes delegated spring behavior and caret while preserving the original native account action')
  assert.equal(promptRequests, 0)
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  evidence.failure = await page.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 500), trace: window.__motionFoundation?.slice(-30) })).catch(() => ({}))
  await page.screenshot({ path: join(output, 'failure-motion.png') }).catch(() => {})
  throw error
} finally {
  if (original) await settingsDialogImport(original).catch(error => errors.push('restore settings: ' + error.message))
  if (originalPreference) {
    const toggle = page.locator('[data-prism-theme-toggle]')
    if (originalPreference === 'system') await toggle.click({ button: 'right' }).catch(() => {})
    else if (await toggle.getAttribute('data-preference').catch(() => null) !== originalPreference) await toggle.click().catch(() => {})
  }
  if (originalDraft !== undefined) await editor.fill(originalDraft).catch(() => {})
  await writeFile(join(output, 'motion-foundation.json'), JSON.stringify({ checks, errors, evidence, promptRequests }, null, 2))
  await browser.close()
}
console.log(JSON.stringify({ checks, errors, promptRequests }, null, 2))
