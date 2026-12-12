/** Installed settings adaptation. Local font permission/results and Auto model
 * metadata are controlled fixtures; configuration writes use the real Host. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
await context.route('**/api/session/prompt', route => route.abort())
await context.addInitScript(() => {
  window.__fontQueryFixture = { mode: 'success', calls: 0 }
  const query = async () => {
    const probe = window.__fontQueryFixture
    probe.calls++
    if (probe.mode === 'denied') throw new DOMException('Controlled font permission denial', 'NotAllowedError')
    if (probe.mode === 'empty') return []
    return [{ family: 'Inter' }, { family: 'inter' }, { family: 'Courier New' }, { family: 'bad; color:red' }]
  }
  window.__enableFontQueryFixture = enabled => Object.defineProperty(window, 'queryLocalFonts', {
    configurable: true, value: enabled ? query : undefined,
  })
  window.__enableFontQueryFixture(true)
  window.__modelBridgeFixture = { current: null, injecting: false, selections: [] }
  document.addEventListener('dsh:prism:model-state', event => {
    if (!window.__modelBridgeFixture.injecting) window.__modelBridgeFixture.current = event.detail
  })
  document.addEventListener('dsh:prism:select-model', event => window.__modelBridgeFixture.selections.push(event.detail))
})
const page = await context.newPage()
page.setDefaultTimeout(15000)
const checks = [], errors = [], evidence = { fixtureLimits: 'Headless native Harness; controlled font API outcomes and model metadata. No physical font permission, OS rendering performance or provider Auto capability claim.' }
let original
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function settings(tab = 'workspace') {
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: '账号菜单', exact: true })
    if (!await account.isVisible()) await page.locator('[data-sidebar-opener]').click()
    await account.click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: /^(Prism 主题|Prism teması)$/ }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function readSettings() {
  await settings('config'); await dialog.locator('[data-prism-export]').click()
  return JSON.parse(await dialog.locator('textarea').inputValue()).settings
}
async function importSettings(settings) {
  await settingsTabImport(settings)
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
async function settingsTabImport(value) {
  await settings('config'); await dialog.locator('textarea').fill(JSON.stringify({ settings: value }))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => /配置已安全校验并导入|safely validated and imported|Yapılandırma doğrulandı/i.test(document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
}
async function queryFonts(mode) {
  await page.evaluate(mode => {
    window.__fontQueryFixture.mode = mode
    window.__enableFontQueryFixture(mode !== 'unsupported')
  }, mode)
  await dialog.locator('[data-prism-code-load-fonts]').click()
  const status = dialog.locator(`[data-prism-font-query-status="code"][data-prism-font-query-result="${mode}"]`)
  await status.waitFor({ state: 'visible' })
  return status.innerText()
}
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  original = await readSettings()
  const baseline = { ...original, enabled: true, language: 'zh-CN', autoUpdate: 'off', strictInputFocus: 'off',
    effortSliderModule: 'on', chatFont: 'custom', chatFontCustom: 'Arial', codeFont: 'custom', codeFontCustom: 'Courier New' }
  await importSettings(baseline)
  await settings('appearance')
  async function language(value) {
    const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate')
    await dialog.locator('select[data-prism-setting="language"]').selectOption(value)
    assert.equal((await saved).status(), 200)
  }
  await language('tr')
  await dialog.getByRole('tab', { name: 'Çalışma alanı', exact: true }).click()
  const customChat = dialog.locator('input[data-prism-setting="chatFontCustom"]')
  const customCode = dialog.locator('input[data-prism-setting="codeFontCustom"]')
  assert.ok((await customChat.getAttribute('aria-label')).includes('Sohbet metninin yazı tipi'))
  assert.ok((await customCode.getAttribute('aria-label')).includes('Kod için eş aralıklı yazı tipi'))
  assert.notEqual(await customChat.getAttribute('placeholder'), await customCode.getAttribute('placeholder'))
  assert.match(await customCode.getAttribute('placeholder'), /Maple Mono/)
  await dialog.locator('[data-prism-chat-load-fonts]').click()
  await dialog.locator('[data-prism-font-query-status="chat"][data-prism-font-query-result="success"]').waitFor()
  const fontFeedback = await dialog.locator('[data-prism-font-query-status="chat"]').innerText()
  assert.match(fontFeedback, /2 .*yazı tipi/i)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await settings('appearance')
  assert.equal(await dialog.locator('select[data-prism-setting="language"]').inputValue(), 'tr')
  await dialog.getByRole('tab', { name: 'Görünüm', exact: true }).waitFor()
  await language('zh-CN')
  await dialog.getByRole('tab', { name: '排版与交互', exact: true }).waitFor()
  evidence.language = { saved: 'tr', restored: 'zh-CN', fontFeedback, hostDialogLanguage: 'zh-CN' }
  checks.push('Turkish workspace and font labels, distinct examples and localized query feedback update on selection, persist through reload and return to Chinese inside the native settings dialog')
  await settings()
  assert.equal(await page.evaluate(() => window.__fontQueryFixture.calls), 0)
  assert.match(await queryFonts('success'), /2/)
  assert.deepEqual(await dialog.locator('select[data-prism-setting="codeFontCustom"] option').evaluateAll(nodes => nodes.map(node => node.value).filter(Boolean)), ['Courier New', 'Inter'])
  checks.push('local fonts are queried only by explicit input; installed settings report the filtered, deduplicated successful count')
  assert.match(await queryFonts('denied'), /权限/)
  assert.equal(await dialog.locator('select[data-prism-setting="codeFontCustom"]').count(), 0)
  assert.match(await queryFonts('empty'), /未找到/)
  assert.match(await queryFonts('unsupported'), /不支持/)
  assert.equal(await page.evaluate(() => window.__fontQueryFixture.calls), 3, 'Unsupported API does not issue a request')
  evidence.fontQuery = { explicitQueries: 3, successfulFamilies: ['Courier New', 'Inter'], denied: true, empty: true, unsupported: true }
  checks.push('installed font settings distinguish permission denial, empty results and unsupported API without changing font preferences')

  const chat = dialog.locator('input[data-prism-setting="chatFontCustom"]')
  let fontWrites = 0
  const observe = request => { if (new URL(request.url()).pathname === '/api/settings/mutate') fontWrites++ }
  page.on('request', observe)
  const persisted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate')
  const preview = await chat.evaluate(input => {
    input.focus()
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    for (const draft of ['Times', 'Times New Roman, bad; color:red']) {
      setter.call(input, draft)
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    }
    const style = document.getElementById('ag-prism-custom-fonts-style')?.textContent ?? ''
    return { family: getComputedStyle(document.querySelector('[data-composer-input]')).fontFamily,
      unsafe: style.includes('bad; color:red'), max: input.maxLength, retainedFocus: document.activeElement === input }
  })
  assert.equal(preview.max, 160)
  assert.equal(preview.unsafe, false)
  assert.equal(preview.retainedFocus, true)
  assert.ok(preview.family.includes('Times New Roman'))
  assert.equal((await persisted).status(), 200)
  await chat.press('Enter')
  assert.equal((await readSettings()).chatFontCustom, 'Times New Roman')
  page.off('request', observe)
  assert.equal(fontWrites, 1)
  evidence.fontPreview = { ...preview, fontWrites }
  checks.push('two rapid edits immediately preview sanitized composer typography and persist a single normalized change without a duplicate Enter or blur write')
  await settings()

  for (const field of ['chat', 'code']) {
    let mutations = 0
    const count = request => { if (new URL(request.url()).pathname === '/api/settings/mutate') mutations++ }
    page.on('request', count)
    const write = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/mutate')
    await dialog.locator(`[data-prism-clear-${field}-font]`).click()
    assert.equal((await write).status(), 200)
    await page.waitForFunction(field => document.querySelector(`select[data-prism-setting="${field}Font"]`)?.value === 'default', field)
    const actual = await readSettings()
    page.off('request', count)
    assert.equal(actual[`${field}Font`], 'default')
    assert.equal(actual[`${field}FontCustom`], '')
    assert.equal(mutations, 1, 'Font mode and stack reset in one native settings mutation')
    if (field === 'chat') assert.equal(actual.codeFontCustom, 'Courier New')
    await settings()
    checks.push(`the installed ${field} font reset persists default mode and an empty stack in one native write`)
  }
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  const reloaded = await readSettings()
  assert.equal(reloaded.chatFont, 'default'); assert.equal(reloaded.chatFontCustom, '')
  assert.equal(reloaded.codeFont, 'default'); assert.equal(reloaded.codeFontCustom, '')
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  checks.push('both font resets survive a real native page reload')

  await page.getByRole('button', { name: /选择模型/ }).first().click()
  await page.locator('.ces-track').waitFor()
  await page.evaluate(() => {
    const fixture = window.__modelBridgeFixture, native = fixture.current
    if (!native?.current) throw new Error('The actual native model bridge must be ready')
    const { provider, model } = native.current
    const detail = { ...native, current: { ...native.current, reasoningEffort: 'auto' }, effectiveEffort: 'auto',
      groups: native.groups.map(group => group.id !== provider ? group : { ...group, models: group.models.map(item => item.id !== model ? item : {
        ...item, reasoning: { defaultEffort: 'auto', efforts: [{ id: 'auto', name: 'Auto' }] },
      }) }) }
    fixture.injecting = true
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail }))
    fixture.injecting = false; fixture.selections = []
  })
  const auto = page.locator('.ces-track[role="status"]')
  await auto.waitFor({ state: 'visible' })
  assert.equal(await auto.getAttribute('aria-valuenow'), null)
  assert.equal(await auto.getAttribute('aria-valuemax'), null)
  assert.ok((await auto.getAttribute('aria-label')).includes('Auto'))
  await auto.dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true })
  await auto.click({ force: true })
  assert.equal(await page.evaluate(() => window.__modelBridgeFixture.selections.length), 0)
  evidence.autoEffort = { source: 'Controlled one-Auto directory snapshot delivered to the installed adapter; actual native model identity retained.', role: 'status', selections: 0 }
  checks.push('the installed adapter presents a single explicit Auto effort as a status without slider ARIA or model selections')
  await page.keyboard.press('Escape')
  await page.screenshot({ path: join(output, 'settings-compat.png') })
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'settings-compat-failure.png') }).catch(() => {})
  throw error
} finally {
  if (original) {
    await page.keyboard.press('Escape').catch(() => {})
    await importSettings(original).catch(error => errors.push(`Restore failed: ${error.message}`))
  }
  await browser.close()
  await writeFile(join(output, 'settings-compat.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
}
assert.deepEqual(errors, [])
console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
