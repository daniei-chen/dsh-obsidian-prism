/** Installed upstream keyboard, partitions, isolated Chat permissions and update settings. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-adaptation'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(20000)
const errors = [], checks = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function settings(tab = 'all') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function set(key, value) {
  const control = dialog.locator(`[data-prism-setting="${key}"][data-prism-setting-value="${value}"]`)
  if (await control.getAttribute('aria-pressed') === 'true') return
  const saved = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes(`"${key}"`))
  await control.click(); assert.equal((await saved).status(), 200)
  await page.waitForFunction(({ key, value }) => document.querySelector(`[data-prism-setting="${key}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { key, value })
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function exportSettings() {
  await settings('config'); await dialog.locator('[data-prism-export]').click()
  return JSON.parse(await dialog.locator('textarea').inputValue())
}
async function restore(value) {
  await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(value))
  const saved = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate'))
  await dialog.locator('[data-prism-import]').click(); assert.equal((await saved).status(), 200)
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
let original
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  original = await exportSettings(); delete original.thought
  original.settings = { ...original.settings, projectPartitions: 'off', sidebarStudio: 'off', periodicModelPicker: 'off', autoUpdate: 'off', updateChannel: 'stable', organizationJson: '{}' }
  await restore(original)
  await settings(); await set('autoUpdate', 'off'); await set('updateChannel', 'beta'); await close()
  await page.reload({ waitUntil: 'domcontentloaded' }); await settings()
  assert.equal(await dialog.locator('[data-prism-setting="updateChannel"][data-prism-setting-value="beta"]').getAttribute('aria-pressed'), 'true')
  assert.ok((await dialog.locator('[data-prism-plugin-card]').innerText()).includes('预览版'))
  await set('updateChannel', 'stable'); await set('periodicModelPicker', 'keyboard3d'); await close()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  const model = page.getByRole('button', { name: /选择模型，当前/ })
  const before = await model.innerText()
  await model.click()
  await page.getByRole('button', { name: '元素周期表 · 3D 模型键盘', exact: true }).click()
  const keyboard = page.locator('#ag-prism-periodic-picker-root')
  await keyboard.waitFor({ state: 'visible' })
  const actual = keyboard.locator('button[data-aux-id][data-available="1"]')
  assert.ok(await actual.count() >= 1, 'the keyboard must have a live native model')
  assert.equal(await model.innerText(), before, 'opening/browsing the keyboard must not select a model')
  await page.screenshot({ path: join(output, 'periodic-keyboard.png') })
  evidence.keyboard = await keyboard.evaluate(root => ({ stage: root.getAttribute('data-stage-mode'), gl: root.getAttribute('data-gl-stage'), width: root.getBoundingClientRect().width }))
  const target = keyboard.locator('button[data-aux-id][data-available="1"][aria-pressed="false"]').last()
  const targetName = await target.getAttribute('aria-label')
  // WebGL owns pointer picking, while the original transparent hit buttons retain keyboard access.
  await target.focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(before => document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.textContent !== before, before)
  evidence.keyboard.selection = await model.innerText()
  assert.notEqual(evidence.keyboard.selection, before)
  evidence.keyboard.target = targetName
  await page.mouse.move(1, 1)
  await keyboard.locator('button[data-ag-pp-effort]').first().waitFor({ state: 'attached' })
  evidence.keyboard.efforts = await keyboard.locator('button[data-ag-pp-effort]').evaluateAll(buttons => buttons.map(button => ({ id: button.getAttribute('data-ag-pp-effort'), label: button.textContent })))
  const effort = keyboard.locator('button[data-ag-pp-effort][data-active="0"]').last()
  if (await effort.count()) {
    const previousEffort = await model.innerText()
    await effort.focus(); await page.keyboard.press('Space')
    await page.waitForFunction(previous => document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.textContent !== previous, previousEffort)
    evidence.keyboard.effort = await model.innerText()
  }
  await page.keyboard.press('Escape')
  await keyboard.waitFor({ state: 'hidden' })
  await model.click()
  await page.getByRole('menuitemradio', { name: /DeepSeek-V4.1-Flash/ }).click()
  await page.locator('[data-prism-native-model]').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.disabled)
  let restoredModel = await model.innerText()
  checks.push('original upstream model keyboard loads on demand with the actual native catalog, preserves selection on browsing, commits through native keyboard actions and closes with Escape')
  await settings(); await set('periodicModelPicker', 'standard'); await close()
  const beforeFlat = await model.innerText()
  await model.click()
  await page.getByRole('button', { name: '元素周期表 · 2D', exact: true }).click()
  await keyboard.waitFor({ state: 'visible' })
  await page.waitForFunction(() => window.__agPrismPeriodicPicker?.getStatus().rendererMode === '2d-dom')
  evidence.flat = await keyboard.evaluate(root => ({ status: window.__agPrismPeriodicPicker.getStatus(),
    canvases: [...root.querySelectorAll('canvas')].map(canvas => canvas.className), text: root.innerText,
    available: [...root.querySelectorAll('[data-aux-index]')].map(element => ({ index: element.getAttribute('data-aux-index'), label: element.getAttribute('aria-label') })) }))
  assert.deepEqual(evidence.flat.canvases.filter(name => name !== 'ag-cs-prism-rim-cv'), [], 'upstream 2D picker must not allocate a renderer canvas')
  assert.ok(await keyboard.locator('button[data-available="1"]').count() >= 1, 'upstream flat view must receive the native catalog')
  assert.ok(!/512K/i.test(evidence.flat.text), 'unknown native context capacity must not use the upstream 512K fallback')
  assert.equal(await model.innerText(), beforeFlat)
  const flatTarget = keyboard.locator('button[data-aux-id][data-available="1"][aria-pressed="false"]').last()
  await flatTarget.click()
  await page.waitForFunction(previous => document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.textContent !== previous, beforeFlat)
  await page.waitForFunction(() => !document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.disabled)
  evidence.flat.selection = await model.innerText()
  const beforeFlatEffort = evidence.flat.selection
  await keyboard.locator('button[data-ag-pp-effort][aria-checked="false"]').last().click()
  await page.waitForFunction(previous => document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.textContent !== previous, beforeFlatEffort)
  await page.waitForFunction(() => !document.querySelector('[data-composer-card] button[aria-label^="选择模型"]')?.disabled)
  evidence.flat.effort = await model.innerText()
  restoredModel = evidence.flat.effort
  await page.screenshot({ path: join(output, 'periodic-2d.png') })
  await page.keyboard.press('Escape')
  await keyboard.waitFor({ state: 'hidden' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settings()
  assert.equal(await dialog.locator('[data-prism-setting="periodicModelPicker"][data-prism-setting-value="standard"]').getAttribute('aria-pressed'), 'true')
  checks.push('original pure-DOM 2D picker receives native models, preserves selection on browsing, commits real model and effort choices, has no renderer canvas and retains its mode after reload')
  await settings(); await set('projectPartitions', 'on'); await set('sidebarStudio', 'on'); await close()
  const org = page.locator('.prism-organization')
  await org.waitFor({ state: 'visible' })
  assert.equal(await page.locator('[data-prism-organization-mount]').count(), 1)
  await org.getByRole('button', { name: '新建分组', exact: true }).click()
  await org.getByRole('textbox', { name: '名称', exact: true }).fill('Prism QA partition')
  await org.getByRole('button', { name: '保存', exact: true }).click()
  await org.getByRole('button', { name: 'Prism QA partition', exact: true }).waitFor()
  const assignment = org.getByRole('combobox', { name: /^所属分组/ }).first()
  const partitionId = await assignment.locator('option').filter({ hasText: 'Prism QA partition' }).getAttribute('value')
  const assigned = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('organizationJson'))
  await assignment.selectOption(partitionId)
  await (await assigned).finished()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await org.getByRole('button', { name: 'Prism QA partition', exact: true }).waitFor()
  assert.ok(await org.locator(`[data-prism-org-project] select option[value="${partitionId}"]:checked`).count() >= 1)
  await page.screenshot({ path: join(output, 'partitions.png') })
  checks.push('three-level native workspace partitions create, assign and persist after reload')
  await page.locator('[data-prism-org-mode="chat"]').click()
  await org.getByRole('button', { name: '新建项目', exact: true }).click()
  await org.getByRole('textbox', { name: '名称', exact: true }).fill('Prism QA read-only')
  await org.getByRole('combobox', { name: 'Chat 模式', exact: true }).selectOption('pure')
  await org.getByRole('button', { name: '保存', exact: true }).click()
  await org.locator('[data-prism-org-project]').waitFor()
  await org.getByRole('button', { name: '新建对话 · Prism QA read-only', exact: true }).click()
  await page.locator('[data-composer-card] button').filter({ hasText: /仅可读|仅可查看|Read Only|read-only/ }).waitFor()
  await page.waitForFunction(() => {
    const card = document.querySelector('[data-composer-card]')
    return card?.querySelector('[data-composer-input]') !== null
  })
  const afterCreate = await exportSettings()
  const organization = JSON.parse(afterCreate.settings.organizationJson)
  assert.equal(Object.keys(organization.chatSessions).length, 1)
  evidence.chatSession = Object.keys(organization.chatSessions)[0]
  await close()
  await page.locator('[data-prism-org-mode="code"]').click()
  await org.getByRole('button', { name: /RC8/ }).first().click()
  assert.equal(await model.innerText(), restoredModel)
  await page.locator('[data-prism-org-mode="chat"]').click()
  await page.screenshot({ path: join(output, 'chat-space.png') })
  checks.push('Pure Chat creates a distinct native session with confirmed read-only initialization and preserves the existing Code conversation')
  await restore(original); await close()
  await page.locator('.prism-organization').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('[data-prism-organization-owner]').count(), 0)
  await page.locator('[data-row-key^="session:"]').first().waitFor({ state: 'visible' })
  checks.push('turning organization features off restores the unmodified native project/session list')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-adaptation.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  await writeFile(join(output, 'failed-evidence.json'), JSON.stringify({ checks, evidence, errors, message: error.message }, null, 2))
  console.error(JSON.stringify({ checks, errors, message: error.message }, null, 2))
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally { await browser.close() }
