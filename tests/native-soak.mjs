/** Real-time endurance over an isolated, synthetic native profile. Never targets the daily desktop app. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile, appendFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port), 'Use an isolated native fixture')
const duration = Number(process.env.PRISM_SOAK_DURATION_MS ?? 60_000)
assert.ok(Number.isFinite(duration) && duration >= 1000 && duration <= 24 * 3600_000)
const interval = Number(process.env.PRISM_SOAK_INTERVAL_MS ?? 5000)
assert.ok(Number.isFinite(interval) && interval >= 100 && interval <= 30_000)
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-soak')
await mkdir(output, { recursive: true })
const started = Date.now(), errors = [], samples = [], resets = []
let cycles = 0, status = 'running', failure
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference' })
page.setDefaultTimeout(15000)
await page.clock.setFixedTime(new Date('2026-12-04T12:00:00+08:00'))
page.on('pageerror', error => errors.push(error.message.replace(/token=[^\s"']+/g, 'token=[redacted]')))
const cdp = await page.context().newCDPSession(page)
await cdp.send('Performance.enable')
async function report() {
  await writeFile(join(output, 'soak-state.json'), JSON.stringify({ status, startedAt: new Date(started).toISOString(),
    updatedAt: new Date().toISOString(), requestedMs: duration, elapsedMs: Date.now() - started, cycles, resets, samples, errors, failure }, null, 2))
}
async function remember() {
  await page.locator('.ag-cs-conv-aura-host').waitFor({ state: 'attached' })
  await page.waitForFunction(() => document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-sleep') === '1')
  const state = await page.evaluate(() => {
    const host = document.querySelector('.ag-cs-conv-aura-host'), stage = document.querySelector('[data-mascot-stage]')
    if (!host || !stage) throw new Error('The endurance fixture must enable conversation glow and quad-minis')
    window.__prismSoak = { host, canvas: host.querySelector('canvas'), stage, actors: [...stage.querySelectorAll('[data-mascot-id]')] }
    return { image: host.parentElement.style.getPropertyValue('--ag-cs-conv-resting-image'), actors: window.__prismSoak.actors.length }
  })
  assert.ok(state.image.startsWith('url("data:image/png'))
  assert.equal(state.actors, 4)
  return { image: createHash('sha256').update(state.image).digest('hex') }
}
async function continuity(expected) {
  const state = await page.evaluate(() => {
    const { host, canvas, stage, actors } = window.__prismSoak
    return { sameCanvas: host.isConnected && host.querySelector('canvas') === canvas,
      sameActors: stage.isConnected && actors.every(actor => stage.contains(actor)),
      image: host.parentElement.style.getPropertyValue('--ag-cs-conv-resting-image'),
      veils: document.querySelectorAll('.ag-cs-liftoff-veil').length,
      snow: document.querySelectorAll('[data-prism-seasonal-snow]').length,
      rigs: document.querySelectorAll('[data-mascot-stage]').length }
  })
  assert.equal(state.sameCanvas, true); assert.equal(state.sameActors, true)
  assert.equal(createHash('sha256').update(state.image).digest('hex'), expected.image)
  assert.equal(state.veils, 0); assert.equal(state.snow, 1); assert.equal(state.rigs, 1)
}
async function resourceSample() {
  await cdp.send('HeapProfiler.collectGarbage')
  const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(metric => [metric.name, metric.value]))
  const dom = await cdp.send('Memory.getDOMCounters')
  const sample = { cycle: cycles, elapsedMs: Date.now() - started, heapBytes: metrics.JSHeapUsedSize, ...dom }
  samples.push(sample)
  await appendFile(join(output, 'resource-samples.jsonl'), JSON.stringify(sample) + '\n')
  // These are ceilings for this controlled fixture, not a cross-device memory SLA.
  const base = samples[0]
  if (samples.length > 2) {
    assert.ok(sample.jsEventListeners <= base.jsEventListeners + 300, 'event listeners accumulate after settled menu/route cycles')
    assert.ok(sample.nodes <= base.nodes * 1.5 + 1000, 'detached/native DOM nodes grow beyond the warmed fixture budget')
    assert.ok(sample.heapBytes <= base.heapBytes * 2.5 + 20 * 1024 * 1024, 'retained JS heap exceeds the controlled fixture budget')
  }
}
async function resetTheme() {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  for (const name of ['已开启', '已关闭']) {
    const saved = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('enabled'))
    await dialog.getByRole('button', { name, exact: true }).click()
    const response = await saved; assert.equal(response.status(), 200); await response.finished()
    await page.waitForFunction(enabled => document.documentElement.hasAttribute('data-ag-cs-style') === enabled, name === '已关闭')
  }
  await page.keyboard.press('Escape')
  resets.push({ cycle: cycles, elapsedMs: Date.now() - started })
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await revealDemonstrationChats(page, 3)
  const rows = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]').filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  await rows.first().waitFor()
  const count = Math.min(await rows.count(), 4)
  assert.ok(count >= 3, 'Prepare at least three populated synthetic conversations')
  // Warm all native route caches before retaining a resource baseline.
  for (let index = 0; index < count; index++) {
    const row = rows.nth(index), key = await row.getAttribute('data-row-key')
    await row.click()
    await page.waitForFunction(key => Boolean(document.querySelector(`[data-conversation-session="${key.slice(8)}"]`)), key)
  }
  let expected = await remember()
  await resourceSample(); await report()
  while (Date.now() - started < duration) {
    const row = rows.nth(cycles % count), key = await row.getAttribute('data-row-key')
    await row.click()
    await page.waitForFunction(key => Boolean(document.querySelector(`[data-conversation-session="${key.slice(8)}"]`)), key)
    await continuity(expected)
    await page.getByRole('button', { name: /^(?:生成吞吐|缓存命中率|上下文窗口)/ }).nth(cycles % 3).click()
    const card = page.locator('[data-prism-metrics-only][role="dialog"]')
    await card.waitFor({ state: 'visible' })
    const geometry = await card.evaluate(element => {
      const rect = element.getBoundingClientRect()
      return { metric: element.getAttribute('data-prism-metric'), width: rect.width, height: rect.height, left: rect.left, right: rect.right,
        gap: document.querySelector('[data-composer-card]').getBoundingClientRect().top - rect.bottom }
    })
    const context = geometry.metric === 'context'
    assert.ok(geometry.width <= (context ? 286 : 234) && geometry.height <= (context ? 218 : 186))
    assert.ok(geometry.left >= 0 && geometry.right <= 1441 && Math.abs(geometry.gap - 8) <= 1)
    await page.keyboard.press('Escape'); await card.waitFor({ state: 'detached' })
    if (cycles % 12 === 0) {
      await page.getByRole('button', { name: /选择模型，当前/ }).click()
      await page.getByRole('slider', { name: '推理等级', exact: true }).waitFor({ state: 'visible' })
      await page.keyboard.press('Escape')
      await page.locator('[data-prism-model-menu]').waitFor({ state: 'detached' })
    }
    if (cycles > 0 && cycles % 60 === 0) { await resetTheme(); expected = await remember() }
    if (cycles > 0 && cycles % 120 === 0) {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      await page.waitForTimeout(50_000)
      const painted = await page.locator('[data-mascot-stage]').evaluate(stage => [...stage.querySelectorAll('canvas')].filter(canvas => {
        const context = canvas.getContext('2d')
        return context && canvas.width > 0 && canvas.height > 0 && context.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
      }).length)
      assert.ok(painted >= 7, 'visible-window idle companions must retain their painted canvases after the 45-second doze threshold')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      expected = await remember()
    }
    if (cycles % 30 === 0) await resourceSample()
    assert.deepEqual(errors, [])
    cycles++
    if (cycles % 12 === 0) { await report(); console.log(`native-soak: ${cycles} settled cycles; ${Math.round((Date.now() - started) / 60000)} elapsed minutes; ${resets.length} theme resets; no page errors`) }
    await page.waitForTimeout(Math.min(interval, Math.max(0, duration - (Date.now() - started))))
  }
  await resourceSample()
  await page.screenshot({ path: join(output, 'soak-final.png') })
  status = 'passed'
  await report()
  console.log(`native-soak passed: ${cycles} cycles, ${resets.length} resets, ${Math.round((Date.now() - started) / 1000)} seconds, zero page errors.`)
} catch (error) {
  status = 'failed'; failure = error.message.replace(/token=[^\s"']+/g, 'token=[redacted]')
  await page.screenshot({ path: join(output, 'soak-failure.png') }).catch(() => {})
  await report()
  throw error
} finally { await browser.close() }
