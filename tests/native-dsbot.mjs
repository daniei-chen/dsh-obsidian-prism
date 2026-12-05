/** Real DS Bot 0.4.7 composer geometry, with synthetic bots in an isolated profile. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && new URL(url).port === '5194', 'use only the isolated DS Bot fixture')
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-dsbot'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(20000)
await page.clock.setFixedTime(new Date('2026-12-05T12:00:00+08:00'))
const checks = [], errors = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
const card = page.locator('[data-composer-card][data-bt-composer]')
async function geometry(label, minimum) {
  // Creating a Bot mounts its settings panel and can replace the native input.
  // Measure the settled visible composer rather than a detached transition node.
  await page.waitForFunction(minimum => {
    const input = document.querySelector('[data-composer-card][data-bt-composer]')
    const bounds = input?.getBoundingClientRect()
    return bounds && bounds.width >= minimum && bounds.height > 0 && bounds.height < 180
  }, minimum)
  const size = await card.evaluate(element => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  })
  assert.ok(size && size.width >= minimum && size.height < 180, `${label}: the native input must keep horizontal usable space`)
  assert.ok(size.x >= 0 && size.x + size.width <= page.viewportSize().width + 1)
  evidence[label] = size
  assert.equal(await card.locator('[data-prism-usage-mode]:visible').count(), 0, 'DS Bot does not inherit Prism metric controls')
  await page.screenshot({ path: join(output, `${label}.png`) })
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '新建', exact: true }).waitFor()
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await page.getByRole('option', { name: '新建 Bot', exact: true }).click()
  const create = page.getByRole('dialog', { name: '创建 Bot', exact: true })
  await create.getByRole('textbox', { name: '名字', exact: true }).fill(`Prism compatibility QA ${Date.now()}`)
  await create.getByRole('button', { name: '创建', exact: true }).click()
  await create.waitFor({ state: 'hidden' })
  await geometry('new-bot', 650)
  const input = card.locator('[data-composer-input][contenteditable="true"]')
  await input.fill('本地布局验收：保留 DS Bot 原生输入和语音操作。')
  await geometry('draft', 650)
  await input.fill('')
  await geometry('cleared-draft', 650)
  checks.push('a newly created native DS Bot, a draft and an empty draft retain a horizontal composer without extra metrics')
  await page.setViewportSize({ width: 390, height: 844 })
  const collapse = page.getByRole('button', { name: '收起侧边栏', exact: true })
  if (await collapse.isVisible()) await collapse.click()
  await geometry('narrow', 260)
  assert.equal(await card.getByRole('button', { name: '添加', exact: true }).isVisible(), true)
  assert.ok(await card.getByRole('button', { name: /听写|开始语音对话/ }).count() >= 1)
  checks.push('390px DS Bot input fits the viewport and retains native addition and voice controls')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.waitForFunction(() => document.querySelector('[data-mascot-stage] canvas') !== null)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(350)
  assert.equal(await page.locator('[data-mascot-stage]').evaluate(stage => [...stage.querySelectorAll('canvas')].some(canvas => canvas.width > 0 && canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0))), true)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  checks.push('DS Bot retains painted upstream companions when its visible window loses focus')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-dsbot.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, errors, message: error.message }, null, 2))
  throw error
} finally { await browser.close() }
