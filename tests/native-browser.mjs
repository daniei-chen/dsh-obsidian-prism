/** Real native browser/guide acceptance in the isolated local Harness fixture. No model requests. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url)
assert.equal(new URL(url).hostname, '127.0.0.1')
assert.ok(['5189', '5193'].includes(new URL(url).port), 'Only isolated QA ports are accepted')
const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
await mkdir(output, { recursive: true })
const server = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  response.end('<!doctype html><html><title>Prism Browser QA</title><body><h1>Prism Browser QA</h1><p>Local deterministic website.</p></body></html>')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const target = `http://127.0.0.1:${server.address().port}/docs`
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 } })
await page.route('**/api/session/prompt', route => route.abort())
const errors = [], checks = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
page.setDefaultTimeout(15000)
async function preference(value) {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '通用设置', exact: true }).click()
  const row = page.getByText('网页链接默认打开方式', { exact: true }).locator('../..')
  if (!(await row.getByRole('button').innerText()).includes(value)) {
    await row.getByRole('button').click()
    const accepted = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('linkOpening'))
    await page.getByRole('menuitem', { name: value, exact: true }).click()
    const response = await accepted
    assert.equal(response.status(), 200)
    await response.finished()
  }
  await row.getByRole('button').filter({ hasText: value }).waitFor()
  await page.getByRole('dialog', { name: '设置', exact: true }).getByRole('button', { name: '关闭', exact: true }).click()
}
async function addWebsite() {
  await page.evaluate(target => {
    const anchor = document.createElement('a')
    anchor.href = target; anchor.textContent = 'Prism website acceptance'; anchor.id = 'prism-native-link-qa'
    const prose = document.querySelector('[data-conversation-content] p')
    if (!prose) throw new Error('The populated native conversation must contain a rendered paragraph')
    prose.append(anchor)
  }, target)
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  const rightToggle = page.locator('[data-sidebar-right-expand]')
  await rightToggle.locator('svg[data-anim-icon="panel-right"]').waitFor()
  evidence.rightToggle = await rightToggle.evaluate(node => ({
    icons: node.querySelectorAll('svg[data-anim-icon="panel-right"]').length,
    nativeAction: node.hasAttribute('data-sidebar-right-expand'),
  }))
  assert.deepEqual(evidence.rightToggle, { icons: 1, nativeAction: true })
  await rightToggle.click()
  const guide = page.locator('[data-prism-native-guide]')
  await guide.waitFor()
  assert.equal(await guide.getByRole('textbox').count(), 1)
  assert.ok(await guide.locator('[data-prism-guide-entry="browser"]').isVisible(), 'Enable the native browser only in this test fixture')
  evidence.surfaces = await page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;background-color:var(--dsw-specific-sidebar-fill);color:var(--dsw-alias-label-primary)'
    document.body.append(probe)
    const captionColor = getComputedStyle(probe).backgroundColor
    probe.remove()
    return {
      captionColor,
      guideColor: getComputedStyle(document.querySelector('[data-prism-native-guide]')).backgroundColor,
      sidebarColor: getComputedStyle(document.querySelector('[data-sidebar-root]')).backgroundColor,
    }
  })
  assert.deepEqual(evidence.surfaces, { captionColor: 'rgb(255, 255, 255)', guideColor: 'rgb(255, 255, 255)', sidebarColor: 'rgb(252, 252, 252)' })
  await page.screenshot({ path: join(output, 'native-browser-guide.png') })
  await guide.screenshot({ path: join(output, 'native-browser-guide-region.png') })
  checks.push('white native caption sampler and start page, with the near-white sidebar kept separate')

  const input = guide.getByRole('textbox')
  await input.click()
  const focus = await input.evaluate(element => {
    const field = getComputedStyle(element), pill = getComputedStyle(element.closest('form'))
    return { innerOutline: field.outlineStyle, innerShadow: field.boxShadow, outerColor: pill.outlineColor, outerShadow: pill.boxShadow }
  })
  assert.equal(focus.innerOutline, 'none', 'native input must not regain a rectangular focus ring')
  assert.equal(focus.innerShadow, 'none')
  assert.ok(!/rgb\(\d+, \d+, 2[0-5]\d\)/.test(focus.outerColor), 'the search pill must not show a blue focus glow')
  await guide.screenshot({ path: join(output, 'native-browser-search-focused.png') })
  evidence.focus = focus
  checks.push('search focus has no blue outer glow or duplicate rectangular inner outline')
  await input.fill('终端')
  await input.press('Enter')
  await page.getByRole('tab', { name: /终端/ }).waitFor()
  checks.push('start-page search opens the actual native terminal')
  await page.getByRole('button', { name: '新标签页', exact: true }).click()
  await guide.waitFor()
  await guide.getByRole('textbox').fill(target)
  await guide.getByRole('textbox').press('Enter')
  const address = page.locator('[data-prism-browser-toolbar] input')
  await address.waitFor()
  assert.equal(await address.inputValue(), target)
  await page.frameLocator('[data-sidebar-right-tab] iframe').getByRole('heading', { name: 'Prism Browser QA' }).waitFor()
  await page.screenshot({ path: join(output, 'native-browser-loaded.png') })
  checks.push('guide URL opens a working native browser with compact controls, rather than an Omni preview')

  await preference('应用内侧边栏')
  await addWebsite()
  await page.locator('#prism-native-link-qa').click()
  await address.last().waitFor()
  assert.equal(await address.last().inputValue(), target)
  assert.equal(await page.locator('[data-testid="prism-omni-pane"]').count(), 0)
  const before = await page.locator('[data-dockkit-strip] [role="tab"]').count()
  await preference('默认浏览器')
  const popup = page.waitForEvent('popup')
  await page.locator('#prism-native-link-qa').click()
  const external = await popup
  // Chromium can emit the popup with an already-loaded initial blank document.
  await external.waitForURL(target, { waitUntil: 'domcontentloaded', timeout: 15000 })
  await external.getByRole('heading', { name: 'Prism Browser QA' }).waitFor({ timeout: 15000 })
  assert.equal(external.url(), target)
  await external.close()
  assert.equal(await page.locator('[data-dockkit-strip] [role="tab"]').count(), before)
  checks.push('ordinary transcript links follow both native default destinations without an empty URL pane')
  await preference('应用内侧边栏')

  await page.getByRole('button', { name: '新标签页', exact: true }).click()
  await guide.waitFor()
  assert.equal(await guide.getByRole('heading', { name: '最近打开', exact: true }).count(), 0, 'visited websites must not reintroduce recent items')
  await page.getByRole('button', { name: '全屏', exact: true }).click()
  await page.setViewportSize({ width: 832, height: 1317 })
  await page.screenshot({ path: join(output, 'native-browser-guide-reference-size.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await guide.waitFor()
  const narrow = await guide.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    return { left: bounds.left, right: bounds.right, viewport: innerWidth, scroll: element.scrollWidth, width: element.clientWidth }
  })
  assert.ok(narrow.left >= 0 && narrow.right <= narrow.viewport + 1)
  assert.ok(narrow.scroll <= narrow.width + 1)
  await page.screenshot({ path: join(output, 'native-browser-guide-390.png') })
  checks.push('visited websites do not create recent history; native tools fit a 390px guide without horizontal overflow')
  evidence.narrow = narrow
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'browser-smoke.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, errors, body: (await page.locator('body').innerText()).slice(-1600) }, null, 2))
  throw error
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
