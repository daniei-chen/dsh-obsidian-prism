/** Native Markdown/streaming acceptance against the reserved deterministic model service. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, relative, join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PRISM_PROBE_URL, fixtureHome = process.env.PRISM_CONTENT_HOME
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
assert.ok(fixtureHome, 'PRISM_CONTENT_HOME must identify the isolated profile used by this browser')
const fixture = resolve(fixtureHome), artifacts = resolve('.artifacts')
assert.ok(relative(artifacts, fixture) && !relative(artifacts, fixture).startsWith('..'), 'Do not send QA content in a daily profile')
const patch = await readFile(join(fixture, 'profiles/web/cordis.patch.yml'), 'utf8')
assert.match(patch, /id: llm-deepseek\s+config:\s+baseURL: http:\/\/127\.0\.0\.1:5192\s/)
const marker = await fetch('http://127.0.0.1:5192/__prism_fixture').then(response => response.json())
assert.equal(marker.fixture, 'prism-local-messages', 'Start tests/fixtures/native-messages.mjs on the reserved model port')
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-content')
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(20000)
const errors = [], checks = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-new-session]').first().click()
  const editor = page.locator('[data-composer-card]:visible [contenteditable="true"][role="textbox"]')
  await editor.waitFor({ state: 'visible' })
  const model = page.getByRole('button', { name: /选择模型/ })
  if ((await model.getAttribute('aria-label'))?.includes('未选择')) {
    await model.click()
    await page.locator('[data-model-option]').first().click()
  }
  await editor.fill('[PRISM-CONTENT-ACCEPTANCE] Render the local wide-table and long-code fixture.')
  await page.locator('[data-composer-submit]:visible').click()
  const reply = page.locator('[data-conversation-content]').getByText('Prism content acceptance complete.', { exact: true })
  await reply.waitFor({ timeout: 90000 })
  await page.waitForFunction(() => !document.querySelector('[data-composer-stop]'))
  const after = await fetch('http://127.0.0.1:5192/__prism_fixture').then(response => response.json())
  assert.ok(after.requests > marker.requests, 'The completion must come from the deterministic local model')
  checks.push('new conversation completes real native streaming from the local Messages service')
  const table = page.locator('[data-conversation-content] table').filter({ hasText: 'Column 20' })
  await table.waitFor()
  assert.equal(await table.locator('thead th').count(), 20)
  assert.equal(await table.locator('tbody tr').count(), 24)
  const measureTable = () => table.evaluate(element => {
    const root = element.closest('[data-conversation-scroll]')
    let overflow = element.parentElement
    while (overflow && overflow !== root && !(overflow.scrollWidth > overflow.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(overflow).overflowX))) overflow = overflow.parentElement
    const rect = element.getBoundingClientRect(), bounds = root.getBoundingClientRect()
    return { rootWidth: bounds.width, rootScroll: root.scrollWidth, tableWidth: rect.width,
      scrollable: Boolean(overflow && overflow !== root), hostWidth: overflow?.clientWidth, hostScroll: overflow?.scrollWidth,
      finalCell: element.querySelector('tbody tr:last-child td:last-child')?.textContent }
  })
  const desktop = await measureTable()
  evidence.table = { desktop }
  assert.equal(desktop.finalCell?.trim(), 'value-24-20-readable')
  assert.ok(desktop.scrollable, 'a wide native Markdown table needs an independently scrollable wrapper')
  assert.ok(desktop.rootScroll <= desktop.rootWidth + 1, 'the table must not expand the entire conversation')
  const scroller = table.locator('..')
  await scroller.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('.md-table-wide')?.scrollLeft > 0)
  await table.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(output, 'native-wide-table.png') })
  await page.locator('[data-sidebar-right-expand]').click()
  await page.locator('[data-prism-native-guide]').waitFor()
  await page.waitForFunction(() => {
    const root = document.querySelector('[data-conversation-scroll]')
    return root && root.clientWidth > 0 && root.scrollWidth <= root.clientWidth + 1
  })
  const split = await measureTable()
  evidence.table.split = split
  assert.ok(split.scrollable && split.rootScroll <= split.rootWidth + 1)
  await table.locator('tbody tr:last-child td:last-child').scrollIntoViewIfNeeded()
  const lastColumnVisible = await table.evaluate(element => {
    const host = element.parentElement.getBoundingClientRect()
    const cell = element.querySelector('tbody tr:last-child td:last-child').getBoundingClientRect()
    return cell.left >= host.left - 1 && cell.right <= host.right + 1
  })
  assert.ok(lastColumnVisible, 'the final native column must be reachable in split view')
  await page.screenshot({ path: join(output, 'native-wide-table-split.png') })
  evidence.table = { desktop, split }
  checks.push('20 native Markdown columns and all 24 rows remain horizontally reachable without widening the conversation, including split view')

  const code = page.locator('[data-conversation-content] pre').filter({ hasText: 'line 1800:' })
  assert.equal(await code.count(), 1)
  const content = await code.innerText()
  assert.match(content, /Settings and 工作区/)
  assert.ok(!content.includes('Settings and 项目'), 'chrome translation cannot alter user code')
  await code.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(output, 'native-long-code.png') })
  evidence.code = { lines: content.split('\n').length, bytes: content.length, exactBoundaryCopy: true }
  checks.push('a native 1,800-line code block remains readable and unchanged by chrome localization')
  const menu = page.locator('header [aria-haspopup="menu"]').first()
  if (await menu.isVisible()) {
    await menu.click()
    const nativeMenu = page.getByRole('menu').last()
    await nativeMenu.waitFor({ state: 'visible' })
    const top = nativeMenu.getByRole('menuitem').first()
    await top.waitFor()
    assert.equal(await top.evaluate(element => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) }), true)
    await page.keyboard.press('Escape')
    checks.push('the native top menu retains pointer ownership above split-view content')
  }
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-content.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, evidence, errors, message: error.message.replace(/token=[^\s"']+/g, 'token=[redacted]') }, null, 2))
  throw error
} finally { await browser.close() }
