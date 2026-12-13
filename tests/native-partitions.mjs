/** Installed partitions, with a disposable web profile and no model requests. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-partitions'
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
await page.route('**/api/session/prompt', route => route.abort())
const org = page.locator('.prism-organization')
const groups = org.locator('[data-prism-partition]')
const project = org.locator('[data-prism-org-project]')
const editor = org.locator('form.prism-org-editor')
const name = editor.getByRole('textbox', { name: '名称', exact: true })
const button = label => org.getByRole('button', { name: label, exact: true })
const save = () => button('保存').click()
const ready = () => page.locator('.prism-organization[aria-busy="false"]').waitFor({ state: 'visible' })
const order = () => groups.locator('.prism-org-group-head > button:first-child').allTextContents()
const assignment = scope => scope.locator('.prism-org-assignment select')
async function committed(click) {
  const receipt = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('organizationJson'))
  await click()
  assert.equal((await receipt).status(), 200)
  await ready()
}
let original
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  original = await exportSettings()
  delete original.thought
  const fresh = { ...original.settings, projectPartitions: 'on', sidebarStudio: 'off', organizationJson: '{}' }
  await restore({ settings: fresh })
  await close()
  await ready()
  await project.first().waitFor()
  const list = await project.evaluateAll(nodes => nodes.map(node => ({ id: node.dataset.prismOrgProject, count: node.querySelectorAll('[data-prism-org-session]').length })))
  const target = list.sort((a, b) => b.count - a.count)[0]
  const byId = org.locator('[data-prism-org-project=' + JSON.stringify(target.id) + ']')
  const chooseNew = () => assignment(byId).selectOption({ label: '＋ 新建分区…' })
  const initial = await byId.locator('[data-prism-org-session]').evaluateAll(nodes => nodes.map(n => n.dataset.prismOrgSession))
  const writes = []
  page.on('request', r => { if (r.url().endsWith('/api/settings/mutate') && r.postData()?.includes('organizationJson')) writes.push(r.method()) })
  await chooseNew()
  await name.fill('Canceled')
  await name.press('Escape')
  await editor.waitFor({ state: 'hidden' })
  assert.equal(await groups.count(), 0)
  assert.equal(writes.length, 0)
  await chooseNew()
  await name.fill('Delta')
  await committed(save)
  await button('Delta').waitFor()
  const delta = await groups.first().getAttribute('data-prism-partition')
  assert.ok(delta)
  assert.equal(await assignment(byId).inputValue(), delta)
  assert.equal(writes.length, 1)
  checks.push('Escape leaves placement untouched; creating a partition on a real workspace assigns it in one native settings write')
  await button('新建分组').click()
  await name.fill('  dELTa  ')
  await save()
  await editor.getByRole('alert').waitFor()
  assert.equal(await name.inputValue(), '  dELTa  ')
  assert.ok(await name.evaluate(el => document.activeElement === el))
  assert.equal(writes.length, 1)
  await name.fill('Echo')
  assert.equal(await editor.getByRole('alert').count(), 0)
  await committed(save)
  await button('Echo').waitFor()
  const echo = await groups.last().getAttribute('data-prism-partition')
  assert.ok(echo)
  assert.equal(await button('上移分区 · Delta').isDisabled(), true)
  assert.equal(await button('下移分区 · Echo').isDisabled(), true)
  checks.push('Case-insensitive duplicate rejection keeps the draft and issues no write; order controls stop at both boundaries')
  await committed(() => button('Echo').click())
  assert.equal(await button('Echo').getAttribute('aria-expanded'), 'false')
  await committed(() => assignment(byId).selectOption(echo))
  await byId.waitFor()
  assert.equal(await button('Echo').getAttribute('aria-expanded'), 'true')
  assert.equal(await assignment(byId).inputValue(), echo)
  await committed(() => button('上移分区 · Echo').click())
  assert.deepEqual(await order(), ['Echo', 'Delta'])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await ready()
  await byId.waitFor()
  assert.deepEqual(await order(), ['Echo', 'Delta'])
  assert.equal(await assignment(byId).inputValue(), echo)
  checks.push('Moving into a folded partition reopens it. Group order, assignment and workspace identity survive reload')
  const sessions = byId.locator('[data-prism-org-session]')
  evidence.visibleBefore = initial.length
  if (initial.length > 8) {
    await byId.locator('.prism-org-more').waitFor()
    assert.equal(await sessions.count(), 8)
    await byId.locator('.prism-org-more').click()
    assert.deepEqual(await sessions.evaluateAll(nodes => nodes.map(n => n.dataset.prismOrgSession).sort()), [...initial].sort())
    await byId.locator('.prism-org-more').click()
    assert.equal(await sessions.count(), 8)
    const search = org.locator('.prism-org-search input')
    await committed(() => byId.locator('.prism-org-project-head button').first().click())
    await committed(() => button('Echo').click())
    const writesBeforeSearch = writes.length
    await search.fill('  rc8  ')
    await sessions.nth(8).waitFor()
    const results = await sessions.evaluateAll(nodes => nodes.map(n => n.dataset.prismOrgSession))
    assert.ok(results.every(id => initial.includes(id)))
    assert.equal(await byId.locator('.prism-org-more').count(), 0)
    const late = sessions.nth(8)
    const activeId = await late.getAttribute('data-prism-org-session')
    await late.click()
    await byId.locator('[data-prism-org-session][aria-current="page"]').waitFor({ timeout: 5000 })
    await search.fill('')
    assert.equal(await button('Echo').getAttribute('aria-expanded'), 'false')
    assert.equal(writes.length, writesBeforeSearch)
    await committed(() => button('Echo').click())
    assert.equal(await byId.locator('.prism-org-project-head button').first().getAttribute('aria-expanded'), 'false')
    await committed(() => byId.locator('.prism-org-project-head button').first().click())
    assert.equal(await sessions.count(), 8)
    assert.equal(await byId.locator('[data-prism-org-session][aria-current="page"]').getAttribute('data-prism-org-session'), activeId)
    checks.push('Selecting a late search result keeps the same native conversation visible in the short page')
    evidence.matchCount = results.length
    checks.push('Searching across two folded levels exposes later hits, clearing it restores both folds without persisting search state')
    checks.push('The assigned workspace reveals all original session identities beyond the first eight and collapses again')
  }
  const chosen = sessions.first()
  await chosen.focus()
  await chosen.press('Shift+F10')
  const menu = page.locator('[role="menu"]:visible').last()
  await menu.waitFor({ timeout: 5000 })
  const rect = await menu.boundingBox()
  assert.ok(rect && rect.y > 40 && rect.x > 4)
  evidence.keyboardMenu = rect
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  const pinTarget = sessions.nth(3)
  const chosenId = await pinTarget.getAttribute('data-prism-org-session')
  const pinned = byId.locator('[data-prism-org-session=' + JSON.stringify(chosenId) + ']')
  const more = pinned.locator('..').locator('.prism-org-session-more')
  assert.equal(await pinned.locator('[data-prism-org-pin]').count(), 0)
  await more.click()
  await menu.waitFor({ timeout: 5000 })
  await menu.evaluate(async node => { await Promise.allSettled(node.getAnimations({subtree:true}).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)) })
  evidence.menuItems = await menu.getByRole('menuitem').allTextContents()
  await page.screenshot({ path: join(output, 'session-options.png') })
  const clickItem = async pattern => {
    await menu.getByRole('menuitem').filter({ hasText: pattern }).first().click({timeout: 3500})
    await menu.waitFor({ state: 'hidden' })
  }
  const pin = pinned.locator('[data-prism-org-pin]')
  await clickItem(/^置顶/)
  try {
    await pin.waitFor({timeout:3500})
    assert.equal(await sessions.first().getAttribute('data-prism-org-session'), chosenId)
  } finally {
    await more.click()
    await clickItem(/取消置顶|解除置顶/)
  }
  await pin.waitFor({state:'hidden'})
  assert.equal(await sessions.nth(3).getAttribute('data-prism-org-session'), chosenId)
  checks.push('Pinning a real session in the native menu moves it to the top; unpinning restores its original position')
  const unread = pinned.locator('.prism-org-unread')
  assert.equal(await unread.count(), 0)
  await more.click()
  await clickItem(/标为未读/)
  try {
    await unread.waitFor({ timeout: 4500 })
  } finally {
    await more.click()
    await clickItem(/标为已读/)
  }
  await unread.waitFor({ state: 'hidden', timeout: 4000 })
  checks.push('Marking a session unread and read again through Harness toggles the partition badge on the same row')
  checks.push('Shift+F10 opens the native session menu at the intended row; the visible more button opens it by pointer')
  await page.screenshot({ path: join(output, 'partitions.png') })
  await button('编辑 · Echo').click()
  assert.ok(await name.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length))
  await committed(() => button('移除分组').click())
  await byId.waitFor()
  assert.equal(await assignment(byId).inputValue(), '')
  assert.deepEqual(await sessions.evaluateAll(nodes => nodes.map(n => n.dataset.prismOrgSession)), initial)
  checks.push('Removing the partition keeps the original native workspace and session identities')
  await restore({ settings: { ...fresh, sidebarStudio: 'on' } }); await close()
  const mode = value => page.locator('[data-prism-org-mode="' + value + '"]')
  await committed(() => mode('chat').click())
  const addProject = async (label, kind) => {
    await button('新建项目').click()
    await name.fill(label)
    await editor.getByRole('combobox', { name: 'Chat 模式', exact: true }).selectOption(kind)
    await committed(save)
    await button(label).waitFor()
  }
  await addProject('Quiet', 'pure')
  await addProject('Creative', 'spark')
  const directory = page.waitForResponse(r => r.url().endsWith('/prism-api/chat-tools') && r.request().method() === 'GET')
  const permissionReads = []
  const recordPermission = response => {
    if (new URL(response.url()).pathname === '/prism-api/chat-permissions') permissionReads.push(response)
  }
  page.on('response', recordPermission)
  await button('新建对话 · Quiet').click()
  const catalog = await (await directory).json()
  assert.equal(catalog.available, true)
  assert.ok(catalog.tools.length > 0)
  evidence.toolCount = catalog.tools.length
  const placement = org.locator('[data-prism-chat-session-placement] select')
  await placement.waitFor({ timeout: 10000 })
  await ready()
  const organization = async () => {
    const snapshot = JSON.parse((await exportSettings()).settings.organizationJson)
    await close()
    return snapshot
  }
  const before = await organization()
  const [newSession] = Object.keys(before.chatSessions)
  assert.ok(newSession && !initial.includes(newSession))
  page.off('response', recordPermission)
  assert.equal(permissionReads.length, 2, 'Expected a capability probe and a post-command receipt')
  const responses = await Promise.allSettled(permissionReads.map(r => r.json()))
  for (const result of responses) if (result.status === 'rejected') throw result.reason
  const [probe, confirmation] = responses.map(result => result.value)
  assert.equal(probe.available, true)
  assert.equal(probe.sessionId, newSession)
  assert.equal(probe.initialized, false)
  evidence.preflight = { available: probe.available, initialized: probe.initialized }
  assert.equal(confirmation.sessionId, newSession)
  assert.equal(confirmation.initialized, true)
  assert.equal(confirmation.sandbox, 'read-only')
  assert.equal(confirmation.initialMode, 'read-only')
  assert.equal(confirmation.effectiveMode, 'read-only')
  evidence.permission = { initialized: confirmation.initialized, sandbox: confirmation.sandbox,
    initialMode: confirmation.initialMode, effectiveMode: confirmation.effectiveMode }
  const frozen = before.sessionInstructions[newSession]
  assert.equal(frozen.permissions.initialized, true)
  assert.equal(frozen.permissions.sandbox, 'read-only')
  const destination = before.chatProjects.find(p => p.name === 'Creative').id
  await committed(() => placement.selectOption(destination))
  const after = await organization()
  assert.equal(after.chatSessions[newSession], destination)
  assert.deepEqual(after.sessionInstructions[newSession], frozen)
  await committed(() => mode('code').click())
  assert.deepEqual(await sessions.evaluateAll(nodes => nodes.map(n => n.dataset.prismOrgSession)), initial)
  await committed(() => mode('chat').click())
  assert.equal(await placement.inputValue(), destination)
  checks.push('Pure admission is read-only; moving to a Spark project and switching Code/Chat keeps the original frozen session policy and Code identities')
  await restore({ settings: { ...fresh, projectPartitions: 'off' } }); await close()
  await org.waitFor({ state: 'hidden' })
  await page.locator('[data-row-key^="session:"]').first().waitFor()
  assert.equal(await page.locator('[data-prism-organization-owner]').count(), 0)
  checks.push('Disabling partitions restores the native sidebar owner and real rows')
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  errors.push(error.message)
  throw error
} finally {
  if (original) await restore(original).catch(error => errors.push('Restore failed: ' + error.message))
  await browser.close()
  await writeFile(join(output, 'native-partitions.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
}
assert.deepEqual(errors, [])
