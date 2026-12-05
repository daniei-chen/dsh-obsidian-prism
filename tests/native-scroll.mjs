/** Real rc.5 return-to-tail ownership, motion settings, interruption and Studio focus. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-scroll'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15000)
const errors = [], checks = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function settings(field, value) {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="all"]').click()
  const control = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)
  if (await control.getAttribute('aria-pressed') !== 'true') {
    const receipt = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes(`"${field}"`))
    await control.click(); assert.equal((await receipt).status(), 200)
  }
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
async function atTop() {
  await page.locator('[data-conversation-scroll]').evaluate(element => { element.scrollTop = 0; element.dispatchEvent(new Event('scroll')) })
  await page.locator('[data-scroll-to-bottom][data-prism-scroll-native]').waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.querySelector('[data-conversation-scroll]')?.scrollTop < 2)
}
const metrics = () => page.locator('[data-conversation-scroll]').evaluate(element => ({ top: element.scrollTop, floor: element.scrollHeight - element.clientHeight }))
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /Prism local content acceptance/ }).first().click()
  await page.locator('[data-chat-flow]').waitFor()
  await settings('motionLevel', 'standard'); await settings('scrollBottomMotion', 'smooth')
  await atTop()
  const start = await metrics()
  assert.ok(start.floor > 2000, 'fixture must contain actual long native content')
  await page.locator('[data-scroll-to-bottom]').click()
  await page.waitForTimeout(100)
  const progress = await metrics()
  assert.ok(progress.top > 0 && progress.top < progress.floor - 10, 'smooth choice must visibly progress rather than jump')
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-conversation-scroll]')
    return Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop) < 2 && document.querySelector('[data-chat-following-tail]')
  })
  checks.push('smooth mode moves the real native viewport and returns tail-follow ownership to Harness')
  evidence.glide = { start, progress, settled: await metrics() }

  await atTop(); await page.locator('[data-scroll-to-bottom]').click()
  await page.waitForTimeout(80)
  await page.locator('[data-conversation-scroll]').dispatchEvent('wheel')
  const interrupted = await metrics()
  await page.waitForTimeout(650)
  const stopped = await metrics()
  assert.ok(stopped.top < stopped.floor - 10)
  assert.ok(Math.abs(stopped.top - interrupted.top) < 2)
  checks.push('reader wheel input cancels the glide without subsequently forcing a return to the tail')

  await settings('scrollBottomMotion', 'instant'); await atTop()
  await page.locator('[data-scroll-to-bottom]').click()
  const instant = await metrics()
  assert.ok(Math.abs(instant.floor - instant.top) < 2)
  await settings('scrollBottomMotion', 'smooth'); await settings('motionLevel', 'off'); await atTop()
  await page.locator('[data-scroll-to-bottom]').click()
  const reduced = await metrics()
  assert.ok(Math.abs(reduced.floor - reduced.top) < 2)
  await settings('motionLevel', 'standard')
  checks.push('instant mode and motion-off both retain the original immediate native return action')

  await page.locator('[data-sidebar-new-session]').first().click()
  await settings('homeLayout', 'studio')
  const studioClose = page.locator('[data-ag-cs-home-seat]').getByRole('button', { name: /关闭|Close/ })
  await studioClose.focus(); await studioClose.click()
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-composer-input'))
  assert.equal(await page.locator('[data-ag-cs-home-seat]').count(), 0)
  checks.push('closing Home Studio restores keyboard focus to the resident native Lexical input')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-scroll.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, evidence, errors, message: error.message }, null, 2)); throw error
} finally { await browser.close() }
