/** Installed original enhancer and safety controls; synthetic native profile only. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'
const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-runtime-adaptation')
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true }), page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15000)
const errors = [], checks = [], evidence = {}
let promptRequests = 0
await page.route('**/api/session/prompt', route => { promptRequests++; return route.abort() })
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
let original, originalEnhancer
async function settings(tab = 'workspace') {
  if (!await dialog.isVisible()) { await page.getByRole('button', { name: '账号菜单', exact: true }).click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click() }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function api(action, params = {}) { return page.evaluate(async ({ action, params }) => (await fetch('/prism-api/enhancer/rpc', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content }, body: JSON.stringify({ action, params }),
})).json(), { action, params }) }
async function set(field, value) {
  const control = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)
  if (await control.getAttribute('aria-pressed') !== 'true') { await control.click(); await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { field, value }) }
}
async function restore() {
  await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(original)); await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page); await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await settings('config'); await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()); delete original.thought
  originalEnhancer = await api('get-config')
  await settings(); for (const key of ['promptEnhancer', 'contextGuard', 'strictInputFocus', 'hostPerf']) await set(key, 'on')
  await dialog.locator('[data-prism-compact-threshold]').selectOption('85')
  await page.waitForFunction(() => document.querySelector('[data-prism-compact-threshold]').value === '85')
  await dialog.locator('[data-prism-enhancer-load]').click()
  await dialog.locator('[data-prism-enhancer-model]').fill('synthetic-rewrite-model')
  await dialog.locator('[data-prism-enhancer-turns]').fill('2')
  const receipt = page.waitForResponse(response => response.url().endsWith('/prism-api/enhancer/rpc') && response.request().postData()?.includes('save-config'))
  await dialog.locator('[data-prism-enhancer-save]').click(); assert.equal((await receipt).status(), 200)
  await dialog.locator('[data-prism-enhancer-status]').waitFor()
  assert.equal((await api('get-config')).config.model, 'synthetic-rewrite-model')
  await close()
  const editor = page.locator('[data-composer-input][contenteditable="true"]'), enhance = page.locator('[data-testid="prism-prompt-enhancer-btn"]')
  await enhance.waitFor()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-host-perf') === '1')
  checks.push('all four upstream runtime controls save through native settings; independent enhancer model and countdown threshold are persisted')
  evidence.dom = await page.evaluate(() => ({ composer: document.querySelector('[data-composer-card]').outerHTML.slice(0, 10000), messages: [...document.querySelectorAll('[data-conversation-content] *')].map(e => [...e.attributes].filter(a => a.name.startsWith('data-')).map(a => `${a.name}=${a.value}`).join(' ')).filter(Boolean).slice(0, 70) }))
  const originalText = '请修复 src/app.ts 中的问题并添加验证。'
  const enhancedText = '请检查 src/app.ts 中的问题，保留原有接口，补充回归验证并报告结果。'
  let enhancements = 0
  await page.route('**/prism-api/enhancer/rpc', async route => {
    const body = route.request().postDataJSON()
    if (body.action !== 'enhance') return route.continue()
    enhancements++
    await route.fulfill({ json: { ok: true, enhanced: enhancedText, tokensPreserved: true } })
  })
  await editor.click(); await editor.fill(originalText)
  const control = id => page.getByTestId(`prism-prompt-enhancer-${id}`)
  await control('preview').click()
  await control('panel').waitFor()
  assert.equal(enhancements, 0)
  assert.equal(await editor.textContent(), originalText)
  await control('retry').click()
  await control('edit').click()
  await control('edit-input').fill('本地修改后的提示词。')
  assert.equal(await editor.textContent(), originalText)
  await control('replace').click()
  await page.waitForFunction(() => document.querySelector('[data-composer-input]').textContent === '本地修改后的提示词。')
  await control('restore').click()
  await page.waitForFunction(text => document.querySelector('[data-composer-input]').textContent === text, originalText)
  assert.equal(enhancements, 1)
  checks.push('local preview sends nothing; an explicit synthetic enhancement can be edited, applied and restored through the real native editor')
  await enhance.click()
  await page.waitForFunction(text => document.querySelector('[data-composer-input]').textContent === text, enhancedText)
  const restoreButton = page.locator('[data-testid="prism-prompt-enhancer-restore"]')
  await restoreButton.click()
  await page.waitForFunction(text => document.querySelector('[data-composer-input]').textContent === text, originalText)
  checks.push('original upstream enhance and restore buttons change the real native editor and preserve its draft pipeline')
  await page.setViewportSize({ width: 390, height: 844 })
  const narrow = await enhance.boundingBox()
  assert.ok(narrow && narrow.x >= 0 && narrow.x + narrow.width <= 390)
  await page.screenshot({ path: join(output, 'prompt-composer-390.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  checks.push('the original enhancer remains inside the real native composer at 390px without a floating overlay')
  let releaseRequest, requestSeen
  const held = new Promise(resolve => { releaseRequest = resolve }), seen = new Promise(resolve => { requestSeen = resolve })
  await page.unroute('**/prism-api/enhancer/rpc')
  await page.route('**/prism-api/enhancer/rpc', async route => {
    if (route.request().postDataJSON().action !== 'enhance') return route.continue()
    requestSeen(); await held; await route.fulfill({ json: { ok: true, enhanced: enhancedText, tokensPreserved: true } })
  })
  await enhance.click(); await seen
  await editor.fill('等待期间手动修改的新草稿。'); releaseRequest()
  const preview = page.locator('[data-testid="prism-prompt-enhancer-panel"]'); await preview.waitFor()
  assert.ok((await editor.textContent()).includes('等待期间手动修改'))
  await page.screenshot({ path: join(output, 'prompt-preview-conflict.png') })
  await page.keyboard.press('Escape'); await preview.waitFor({ state: 'detached' })
  checks.push('a response arriving after manual edits opens the original preview and preserves the newer draft')
  await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace')
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent === '')
  await settings(); await close()
  const before = await page.evaluate(() => document.activeElement === document.querySelector('[data-composer-input]'))
  await page.evaluate(() => document.querySelector('[data-composer-input]').focus())
  assert.equal(await editor.evaluate(element => document.activeElement === element), before)
  await editor.click(); await page.keyboard.type('native focus check')
  assert.equal(await editor.textContent(), 'native focus check')
  checks.push('strict focus blocks unsolicited composer focus while actual pointer focus and keyboard editing remain functional')
  const occupancy = await page.locator('[data-prism-metric-chip="context"]').innerText()
  assert.match(occupancy, /\d+(?:\.\d+)?%/)
  assert.ok(parseFloat(occupancy) < 85, 'This seeded native session must be below the configured compact threshold')
  await editor.fill(''); assert.equal(await page.locator('.ag-pcg-cd').count(), 0)
  checks.push('the installed context guard reads real native capacity and stays idle below its configured threshold')
  const conversationGoal = (await page.locator('[data-user-message] [data-message-bubble]').first().textContent()).replace(/\s+/g, ' ').trim().slice(0, 120)
  await editor.click(); await editor.fill('/clear keep'); await editor.press('Enter')
  await page.waitForFunction(() => {
    const text = document.querySelector('[data-composer-input]')?.textContent || ''
    return text.length > 20 && !text.startsWith('/clear') && !document.querySelector('[data-user-message]')
  })
  evidence.cleanRestartDraft = await editor.textContent()
  assert.ok(conversationGoal && evidence.cleanRestartDraft.replace(/\s+/g, ' ').includes(conversationGoal), 'the new native draft must carry the actual conversation goal')
  assert.equal(promptRequests, 0, 'clean restart prepares an editable brief without sending a model request')
  await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace')
  checks.push('the original clean-restart command opens a native blank chat with an editable conversation brief and no model request')
  await page.reload({ waitUntil: 'domcontentloaded' }); await enhance.waitFor()
  await settings(); assert.equal(await dialog.locator('[data-prism-compact-threshold]').inputValue(), '85')
  await dialog.locator('[data-prism-enhancer-load]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-enhancer-model]')?.disabled === false)
  assert.equal(await dialog.locator('[data-prism-enhancer-model]').inputValue(), 'synthetic-rewrite-model')
  checks.push('runtime choices, independent enhancer settings and context threshold survive reload')
  for (const key of ['promptEnhancer', 'contextGuard', 'strictInputFocus', 'hostPerf']) await set(key, 'off')
  await close(); await enhance.waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-host-perf'))
  await page.evaluate(() => document.querySelector('[data-composer-input]').focus())
  assert.ok(await editor.evaluate(element => document.activeElement === element))
  checks.push('disabling removes original enhancer controls, focus interception and host animation markers without a page restart')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-runtime-adaptation.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) { await page.screenshot({ path: join(output, 'failure-runtime.png') }).catch(() => {}); await writeFile(join(output, 'failure-runtime.json'), JSON.stringify({ checks, errors, evidence, message: error.message }, null, 2)); throw error }
finally {
  if (originalEnhancer) await api('save-config', originalEnhancer.config).catch(() => {})
  if (original) await restore().catch(() => {})
  await browser.close()
}
