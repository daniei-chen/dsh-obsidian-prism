/** Real Chromium events for the native observer adapter. No Harness profile or model requests. */
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const bundle = await build({
  entryPoints: ['src/theme/client/runtime/dom-observation.ts'],
  bundle: true, write: false, format: 'iife', globalName: 'PrismDom', target: 'chrome120',
})
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent(`<!doctype html><body>
    <main style="margin-top:10000px">
      <section id="auto" style="content-visibility:auto;contain-intrinsic-size:300px;height:300px"><span id="auto-child">Visible after scroll</span></section>
      <section id="match" hidden="until-found">Visible after fragment navigation</section>
    </main>`)
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.evaluate(() => {
    window.domEvents = []
    window.owner = PrismDom.createPrismDomObserver(document)
    for (const id of ['auto', 'match']) {
      const element = document.getElementById(id)
      window.owner.observeVisibility(element, ({ visible, detail, source }) => {
        window.domEvents.push({ id, visible, source: source ?? 'intersection', trusted: detail.isTrusted ?? null })
      })
    }
  })
  await page.waitForFunction(() => window.domEvents.some(e => e.id === 'auto' && !e.visible && e.source === 'intersection'))
  // Offscreen content auto may already be skipped before subscription. Bring
  // it into view first to observe both trusted state changes after registration.
  await page.locator('#auto').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => window.domEvents.some(e => e.id === 'auto' && e.visible && e.source === 'content-visibility' && e.trusted))
  await page.waitForFunction(() => !window.owner.isSkipped(document.querySelector('#auto-child')))
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForFunction(() => window.domEvents.some(e => e.id === 'auto' && !e.visible && e.source === 'content-visibility' && e.trusted))
  assert.ok(await page.evaluate(() => window.owner.isSkipped(document.querySelector('#auto-child'))))
  await page.evaluate(() => { location.hash = 'match' })
  await page.waitForFunction(() => window.domEvents.some(e => e.id === 'match' && e.visible && e.source === 'beforematch' && e.trusted))
  assert.equal(await page.locator('#match').getAttribute('hidden'), null)
  assert.equal(await page.evaluate(() => window.owner.isSkipped(document.querySelector('#match'))), false)
  const scheduled = await page.evaluate(async () => {
    const tasks = window.owner.tasks
    if (typeof scheduler?.postTask !== 'function' || typeof TaskController !== 'function') {
      throw new Error('Expected Chromium native scheduler and TaskController')
    }
    const executed = []
    const retired = tasks.schedule('scan', () => executed.push('replaced'), { priority: 'background', delay: 80 })
    const current = tasks.schedule('scan', () => executed.push('current'), { priority: 'background', delay: 80 })
    retired.cancel()
    current.promote('user-visible', 0)
    await new Promise(resolve => setTimeout(resolve, 120))
    const controller = new AbortController()
    const consumed = []
    const run = tasks.runChunked([1, 2, 3], value => {
      consumed.push(value)
      const start = performance.now()
      while (performance.now() - start < 5) { /* exceed the 3.5ms slice budget */ }
    }, { signal: controller.signal })
    controller.abort()
    await run
    return { executed, consumed }
  })
  assert.deepEqual(scheduled, { executed: ['current'], consumed: [1] })
  const events = await page.evaluate(() => {
    window.owner.dispose()
    return [...window.domEvents]
  })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ events, scheduled, errors }, null, 2))
} finally { await browser.close() }
