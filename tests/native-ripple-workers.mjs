/** Real Harness WebGL workers, via the isolated native browser launcher. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference' })
await context.route('**/api/session/prompt', route => route.abort())
const page = await context.newPage()
await page.addInitScript(() => {
  const nativeWorker = window.Worker
  const records = window.__prismWorkerRecords = []
  const objects = window.__prismWorkerFiles = new Set()
  const nativeCreate = URL.createObjectURL.bind(URL), nativeRevoke = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = blob => {
    const url = nativeCreate(blob)
    if (blob.type === 'application/javascript') objects.add(url)
    return url
  }
  URL.revokeObjectURL = url => { objects.delete(url); return nativeRevoke(url) }
  window.Worker = class extends nativeWorker {
    constructor(url, options) {
      super(url, options)
      if (!objects.has(String(url))) return
      const record = { mode: '', ready: false, firstFrame: false, probeOk: false, draws: 0, terminated: false, events: [] }
      const started = performance.now()
      const note = name => record.events.push({ name, ms: Math.round(performance.now() - started) })
      records.push(record)
      this.addEventListener('message', ({ data }) => {
        if (data.type === 'ready') { record.ready = true; note('ready') }
        if (data.type === 'first-frame') record.firstFrame = true
        if (data.type === 'probe') record.probeOk = data.ok === true
        if (data.type === 'error' || data.type === 'contextlost') note(data.reason || data.type)
      })
      this.addEventListener('error', event => note(event.message || 'worker-error'))
      const send = this.postMessage.bind(this), terminate = this.terminate.bind(this)
      this.postMessage = (data, transfer) => {
        if (data.type === 'init') { record.mode = data.mode; note('init') }
        if (data.type === 'dispose') note('dispose')
        if (data.type === 'draw') record.draws++
        return send(data, transfer)
      }
      this.terminate = () => { record.terminated = true; note('terminate'); terminate() }
    }
  }
})
const errors = [], checks = [], evidence = {}
let original
page.on('pageerror', error => errors.push(error.message))
page.setDefaultTimeout(15000)
async function config() {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="config"]').click()
  return dialog
}
async function importSettings(settings) {
  const dialog = await config()
  await dialog.locator('textarea').fill(JSON.stringify({ settings }))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const dialog = await config()
  await dialog.locator('[data-prism-export]').click()
  original = JSON.parse(await dialog.locator('textarea').inputValue()).settings
  assert.ok(original)
  await importSettings({ ...original, enabled: true, homeRipple: true, homeGlow: true,
    convRipple: 'full', motionLevel: 'ultra', performanceMode: 'quality', batterySaver: 'off' })
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.locator('[data-phase="hero"]').waitFor({ state: 'visible' })
  await page.mouse.move(900, 450)
  await page.waitForFunction(() => {
    const workers = window.__prismWorkerRecords
    return workers.some(w => w.probeOk) && workers.some(w => w.mode === 'glow' && w.firstFrame && !w.terminated)
      && workers.some(w => w.mode === 'field' && w.firstFrame && !w.terminated)
  })
  evidence.home = await page.evaluate(() => window.__prismWorkerRecords.length)
  checks.push('the real native home renders its light and glyph field in OffscreenCanvas WebGL2 workers')

  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-root] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await page.locator('.ag-cs-conv-glow').first().waitFor({ state: 'visible' })
  await page.waitForFunction(count => window.__prismWorkerRecords.slice(count)
    .some(w => w.mode === 'glow' && w.firstFrame && !w.terminated), evidence.home)
  evidence.workers = await page.evaluate(() => window.__prismWorkerRecords)
  checks.push('native chat navigation renders the installed conversation glow in its own worker')

  const fallback = await context.newPage()
  try {
    await fallback.addInitScript(() => {
      window.__prismBlockedBlobWorkers = 0
      window.Worker = class extends window.Worker {
        constructor(url, options) {
          if (String(url).startsWith('blob:')) {
            window.__prismBlockedBlobWorkers++
            throw new DOMException('Blob workers blocked in test', 'SecurityError')
          }
          super(url, options)
        }
      }
    })
    await fallback.goto(url.href, { waitUntil: 'domcontentloaded' })
    await fallback.locator('[data-sidebar-new-session]').first().click()
    await fallback.mouse.move(900, 450)
    await fallback.waitForFunction(() => window.__prismBlockedBlobWorkers > 0 &&
      ['.ag-cs-brand-glow', '.ag-cs-ripple-canvas'].every(selector => {
        const canvas = document.querySelector(`[data-phase="hero"] canvas${selector}`)
        return canvas?.width > 0 && canvas?.height > 0 && getComputedStyle(canvas).visibility === 'visible'
      }))
    evidence.fallback = await fallback.evaluate(() => window.__prismBlockedBlobWorkers)
  } finally { await fallback.close(); await page.bringToFront() }
  checks.push('worker construction rejection keeps the native home rendered on ordinary canvases')

  await importSettings({ ...original, enabled: false })
  await page.waitForFunction(() => window.__prismWorkerRecords.every(w => w.terminated) && !window.__prismWorkerFiles.size)
  evidence.cleaned = true
  checks.push('disabling Prism terminates the render workers and revokes every observed worker URL')
  assert.deepEqual(errors, [])
} catch (error) {
  evidence.workers = await page.evaluate(() => window.__prismWorkerRecords).catch(() => undefined)
  await page.screenshot({ path: join(output, 'failure.png'), timeout: 3000 }).catch(() => {})
  throw error
} finally {
  if (original) await importSettings(original).catch(error => errors.push(String(error.message)))
  await browser.close()
  await writeFile(join(output, 'ripple-workers.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
}
assert.deepEqual(errors, [])
