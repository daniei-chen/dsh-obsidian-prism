import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-custom-css')
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = [], checks = [], evidence = {}
await page.route('**/api/session/prompt', route => route.abort())
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
let original, originalCss
async function settings(tab) {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.waitFor({ state: 'visible' })
  if (!await page.locator('[data-prism-settings-section]').isVisible()) {
    const prism = dialog.getByRole('button', { name: 'Prism 主题', exact: true })
    await prism.waitFor({ state: 'visible' })
    await prism.click()
  }
  await page.locator('[data-prism-settings-section]').waitFor({ state: 'visible' })
  const tabButton = page.locator(`[data-prism-tab="${tab}"]:visible`).first()
  await tabButton.waitFor({ state: 'visible' })
  if (await tabButton.getAttribute('aria-selected') !== 'true') await tabButton.click()
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function readCss() {
  return page.evaluate(async () => (await fetch('/prism-api/custom-css', { headers: { 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content } })).json())
}
async function importConfig(payload) {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入' || !document.querySelector('[role="dialog"]'))
}
async function edit(text) {
  await settings('workspace')
  const source = dialog.locator('[data-prism-custom-css-source]')
  await source.waitFor({ state: 'visible' })
  await page.waitForFunction(() => !document.querySelector('[data-prism-custom-css-source]').disabled)
  const before = await source.inputValue()
  await source.fill(text)
  if (before === text) return
  const receipt = page.waitForResponse(response => response.url().endsWith('/prism-api/custom-css') && response.request().method() === 'POST')
  await dialog.locator('[data-prism-custom-css-save]').click()
  assert.equal((await receipt).status(), 200)
  await dialog.locator('[data-prism-custom-css-status]').waitFor()
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  originalCss = await readCss()
  await settings('config'); await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()); delete original.thought
  await importConfig({ settings: { ...original.settings, customCss: 'off' } })
  await edit('')
  const template = dialog.locator('[data-prism-custom-css-template]')
  const editor = dialog.locator('[data-prism-custom-css-source]')
  const reload = dialog.locator('[data-prism-custom-css-reload]')
  const disabledStatus = dialog.locator('[data-prism-custom-css-file-status]')
  await disabledStatus.waitFor({ state: 'visible' })
  assert.equal((await disabledStatus.innerText()).trim(), '已关闭（本地文件保留不受影响）')
  const empty = await readCss()
  await template.click()
  const inserted = await editor.inputValue()
  assert.match(inserted, /--ag-prism-chat-font/)
  assert.match(inserted, /data-composer-card/)
  assert.ok(await template.isDisabled())
  const confirmReload = async accept => {
    const handled = page.waitForEvent('dialog').then(async prompt => {
      assert.equal(prompt.type(), 'confirm')
      await (accept ? prompt.accept() : prompt.dismiss())
    })
    await Promise.all([handled, reload.click()])
  }
  await confirmReload(false)
  assert.equal(await editor.inputValue(), inserted)
  assert.deepEqual(await readCss(), empty)
  await confirmReload(true)
  await dialog.locator('[data-prism-custom-css-template]:enabled').waitFor()
  assert.equal(await editor.inputValue(), '')
  assert.deepEqual(await readCss(), empty)
  checks.push('Template insertion and cancelled reload preserve the draft without writing CSS. Confirmed reload restores the empty file.')
  checks.push('A disabled custom CSS switch reports that the local file is preserved instead of presenting the file as missing.')
  await edit('@import "https://example.test/blocked.css"; html [data-composer-card] { border-radius: 19px !important; }')
  assert.ok(await template.isDisabled())
  await dialog.locator('[data-prism-custom-css-enabled]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-custom-css-enabled]')?.checked === true)
  await close()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '19px')
  assert.ok(!(await readCss()).css.includes('@import "https:'))
  checks.push('native custom.css editor saves through the authenticated Host gateway, strips remote imports with the original upstream sanitizer and changes the real composer')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-composer-card]').waitFor({ state: 'visible' })
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '19px')
  checks.push('local CSS and opt-in preference both survive reload')
  await settings('workspace')
  const group = dialog.locator('[data-appearance-target="customAssets"]')
  const draftSource = dialog.locator('[data-prism-custom-css-source]')
  await page.waitForFunction(() => !document.querySelector('[data-prism-custom-css-source]')?.disabled)
  const diskBefore = await readCss()
  const unsaved = `${diskBefore.css}\n/* synthetic draft kept during group disable */`
  await draftSource.fill(unsaved)
  const search = dialog.locator('input[id$="-settings-search"]')
  const originalDraft = await draftSource.elementHandle()
  await search.fill('nativeContentSize')
  await dialog.locator('[data-prism-search-target="nativeContentSize"]').waitFor()
  await draftSource.waitFor({state:'hidden'})
  await search.fill('customCss')
  await draftSource.waitFor({state:'visible'})
  assert.equal(await draftSource.evaluate((node, original) => node === original, originalDraft), true)
  assert.equal(await draftSource.inputValue(), unsaved)
  assert.equal((await readCss()).css, diskBefore.css)
  await originalDraft.dispose()
  await search.fill('')
  checks.push('Filtering to the content size and back retains the same CSS editor, unsaved text and original file.')
  await group.click()
  await dialog.locator('[data-appearance-target="customAssets"][aria-checked="false"]:enabled').waitFor()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius !== '19px')
  assert.equal(await draftSource.isVisible(),false)
  await group.click()
  await dialog.locator('[data-appearance-target="customAssets"][aria-checked="true"]:enabled').waitFor()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '19px')
  assert.equal(await draftSource.inputValue(),unsaved)
  assert.equal((await readCss()).css,diskBefore.css)
  checks.push('Disabling and restoring Custom Fonts & Styles removes and reapplies the saved 19px composer radius while retaining the unsaved CSS draft without writing it to disk.')
  await edit(':root { --ag-prism-ui-font: "Prism UI", sans-serif; --ag-prism-chat-font: "Prism Chat", serif; --ag-prism-code-font: "Prism Code", monospace; } html[data-ag-cs-style]{--font-sans:"Prism Order";}')
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-prism-css-chat'))
  await importConfig({ settings: { ...original.settings, customCss: 'on', chatFont: 'harmony', codeFont: 'jetbrains' } })
  await close()
  await page.waitForFunction(() => document.querySelector('#ag-prism-custom-fonts-style')?.textContent.includes('HarmonyOS'))
  evidence.fonts = await page.evaluate(() => {
    const fixture = document.createElement('div')
    fixture.hidden = true
    fixture.innerHTML = '<pre><code><span style="font-family:serif">syntax</span><i data-icon-font style="font-family:Glyphs">icon</i></code></pre><div class="ag-cs-inline-diff-body"><span>diff</span></div>'
    document.body.append(fixture)
    const family = el => getComputedStyle(el).fontFamily
    try {
      return { ui: family(document.querySelector('[data-sidebar-root]')), input: family(document.querySelector('[data-composer-input]')),
        code: family(fixture.querySelector('span')), icon: family(fixture.querySelector('i')), diff: family(fixture.querySelector('div span')),
        userLast: getComputedStyle(document.documentElement).getPropertyValue('--font-sans').includes('Prism Order') }
    } finally { fixture.remove() }
  })
  const { fonts } = evidence
  assert.match(fonts.ui, /Prism UI/)
  assert.match(fonts.input, /Prism Chat/)
  assert.match(fonts.code, /Prism Code/)
  assert.match(fonts.diff, /Prism Code/)
  assert.equal(fonts.icon, 'Glyphs')
  assert.equal(fonts.userLast, true)
  checks.push('Template variables style native sidebar and composer, plus controlled code, nested diff and icon samples after changing font presets')
  // Delay one authenticated view of the previous revision. The real editor
  // must invalidate it on save, even with a long interval between polls.
  await settings('workspace')
  await page.waitForFunction(() => !document.querySelector('[data-prism-custom-css-source]')?.disabled)
  const held = Promise.withResolvers(), release = Promise.withResolvers()
  let delayed = false
  const route = async request => {
    if (delayed || request.request().method() !== 'GET') return request.continue()
    delayed = true
    const snapshot = await request.fetch()
    held.resolve()
    await release.promise
    await request.fulfill({ response: snapshot }).catch(() => {}) // superseded request can be aborted
  }
  await page.route('**/prism-api/custom-css', route)
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('dsh:prism:custom-css-changed')))
    await Promise.race([held.promise, page.waitForTimeout(5000).then(() => { throw new Error('Missing pre-save read') })])
    await edit('html [data-composer-card] { border-radius: 27px !important; }')
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '27px', null, { timeout: 2000 })
  } finally {
    release.resolve()
    await page.unroute('**/prism-api/custom-css', route)
  }
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  assert.equal(await page.locator('[data-composer-card]').evaluate(el => getComputedStyle(el).borderRadius), '27px')
  checks.push('A trusted editor save supersedes a held pre-save Host read and the delayed response cannot overwrite the new rules')
  await edit('/* no active rules */')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-prism-custom-css') === 'empty'
    && !document.querySelector('style[data-prism-custom-css]')
    && !document.documentElement.hasAttribute('data-prism-css-chat')
    && getComputedStyle(document.querySelector('[data-composer-input]')).fontFamily.includes('HarmonyOS'))
  checks.push('A comment-only sheet removes the user overrides and restores the selected chat preset')
  const cssPath = process.env.PRISM_CUSTOM_CSS_TEST_PATH
  if (cssPath) {
    const absolute = resolve(cssPath), boundary = resolve('.artifacts')
    assert.ok(relative(boundary, absolute) && !relative(boundary, absolute).startsWith('..'))
    assert.equal(absolute.endsWith(join('ui-prism', 'custom.css')), true)
    await writeFile(absolute, 'html [data-composer-card] { border-radius: 23px !important; }')
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-card]')).borderRadius === '23px')
    checks.push('external edits to the isolated local CSS file hot-reload without reopening settings')
  }
  await settings('workspace')
  await page.waitForFunction(() => !document.querySelector('[data-prism-custom-css-source]').disabled)
  const staleText = 'html [data-composer-card] { border-radius: 29px !important; }'
  await dialog.locator('[data-prism-custom-css-source]').fill(staleText)
  const state = await readCss()
  await page.evaluate(async state => {
    await fetch('/prism-api/custom-css', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content }, body: JSON.stringify({ revision: state.revision, css: 'html [data-composer-card] { border-radius: 17px !important; }' }) })
  }, state)
  const conflict = page.waitForResponse(response => response.url().endsWith('/prism-api/custom-css') && response.request().method() === 'POST')
  await dialog.locator('[data-prism-custom-css-save]').click()
  assert.equal((await conflict).status(), 409)
  await dialog.locator('[data-prism-custom-css-status][role="alert"]').waitFor()
  assert.equal(await dialog.locator('[data-prism-custom-css-source]').inputValue(), staleText)
  checks.push('a stale editor cannot overwrite a concurrent CSS change and retains its unsaved text for review')
  await dialog.locator('[data-prism-custom-css-enabled]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-custom-css-enabled]')?.checked === false)
  await close()
  await page.waitForFunction(() => !document.querySelector('style[data-prism-custom-css]'))
  assert.notEqual(await page.locator('[data-composer-card]').evaluate(element => getComputedStyle(element).borderRadius), '17px')
  checks.push('disabling custom styles removes the entire injected stylesheet and restores native theme geometry')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(output, 'native-css-restored.png') })
  await writeFile(join(output, 'native-custom-css.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await writeFile(join(output, 'failure-evidence.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  if (originalCss) await page.evaluate(async css => {
    const headers = { 'Content-Type': 'application/json', 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content }
    const current = await (await fetch('/prism-api/custom-css', { headers })).json()
    await fetch('/prism-api/custom-css', { method: 'POST', headers, body: JSON.stringify({ css, revision: current.revision }) })
  }, originalCss.css).catch(() => {})
  if (original) await importConfig(original).catch(() => {})
  await browser.close()
}
