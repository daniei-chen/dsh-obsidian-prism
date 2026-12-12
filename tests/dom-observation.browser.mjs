/** Real Chromium events for the native observer adapter. No Harness profile or model requests. */
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const bundle = await build({
  stdin: {
    contents: `export { createPrismDomObserver } from './src/theme/client/runtime/dom-observation.ts'
      export { ThoughtTranslatorController } from './src/theme/client/runtime/thought-translator.ts'`,
    resolveDir: process.cwd(), loader: 'ts',
  },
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
  const queueContract = await page.evaluate(() => {
    const delivered = []
    const sub = window.owner.subscribe([{ target: document.body, options: { childList: true } },
      { target: document.documentElement, options: { attributes: true, attributeFilter: ['data-native-queue-test'] } }],
      records => delivered.push(records.map(record => record.type)))
    document.body.append(document.createElement('i'))
    const drained = window.owner.drainMutations()
    window.owner.replayRecords(drained)
    document.body.append(document.createElement('b'))
    document.documentElement.setAttribute('data-native-queue-test', '1')
    window.owner.discardMutations()
    sub.unsubscribe()
    document.documentElement.removeAttribute('data-native-queue-test')
    return { drained: drained.length, delivered }
  })
  assert.deepEqual(queueContract, { drained: 1, delivered: [['childList'], ['childList'], ['attributes']] })
  await page.evaluate(() => {
    window.detachedProbe = document.createElement('div')
    window.detachedProbe.style.cssText = 'width:100px;height:100px'
    document.body.append(window.detachedProbe)
    window.owner.observeSize(window.detachedProbe, () => {})
    window.owner.observeVisibility(window.detachedProbe, () => {})
  })
  await page.waitForFunction(() => window.owner.getSize(window.detachedProbe)?.contentRect.width === 100)
  const pruning = await page.evaluate(() => {
    const target = window.detachedProbe
    target.remove()
    return { removed: window.owner.pruneDetached(), sizeReleased: !window.owner.getSize(target) }
  })
  assert.deepEqual(pruning, { removed: 2, sizeReleased: true })
  const events = await page.evaluate(() => {
    window.owner.dispose()
    return [...window.domEvents]
  })
  await page.setContent(`<!doctype html><meta name="dsh-prism-api-token" content="fixture">
    <main style="height:240px;overflow-y:auto">
      <div data-variant="think"><div data-reasoning-content>Nearby reasoning</div></div>
      <div style="height:2200px"></div>
      <div id="distant" data-variant="think"><div data-reasoning-content>Distant reasoning</div></div>
      <div data-variant="tool"><span data-testid="tool-summary">Distant summary</span></div>
    </main>
    <aside data-sidebar-scrollport style="height:160px;overflow:auto">
      <div style="height:2600px"></div>
      <div data-row-key="session:fixture"><span></span><span>Distant title</span></div>
    </aside>`)
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.evaluate(() => {
    window.translationCalls = []
    window.fetch = async (url, init) => {
      if (url !== '/prism-api/thought/rpc') throw new Error('Unexpected fixture request')
      const { kind, text } = JSON.parse(init.body)
      window.translationCalls.push({ kind, text })
      return Response.json({ ok: true, translatedText: 'Translated ' + text })
    }
    window.owner = PrismDom.createPrismDomObserver(document)
    window.translator = new PrismDom.ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'bilingual', localeCode: 'en',
      translateToolSummaries: true, translateTitles: true, observeDom: window.owner.subscribe,
      observeVisibility: window.owner.observeVisibility, tasks: window.owner.tasks,
    })
  })
  await page.getByText('Translated Nearby reasoning', { exact: true }).waitFor()
  const calls = () => page.evaluate(() => window.translationCalls.map(call => call.text).sort())
  assert.deepEqual(await calls(), ['Nearby reasoning'])
  await page.locator('main').evaluate(node => { node.scrollTop = 1800 })
  await page.waitForFunction(() => window.translationCalls.length === 3)
  assert.deepEqual(await calls(), ['Distant reasoning', 'Distant summary', 'Nearby reasoning'])
  await page.locator('aside').evaluate(node => { node.scrollTop = 2100 })
  await page.waitForFunction(() => window.translationCalls.length === 4)
  assert.deepEqual(await calls(), ['Distant reasoning', 'Distant summary', 'Distant title', 'Nearby reasoning'])
  await page.getByText('Translated Distant title', { exact: true }).waitFor({ state: 'attached' })
  await page.locator('main').evaluate(node => {
    node.scrollTop = 0
    const remount = document.getElementById('distant').cloneNode(true)
    remount.id = 'cached-remount'
    remount.innerHTML = '<div data-reasoning-content>Distant reasoning</div>'
    node.append(remount)
  })
  await page.locator('#cached-remount [data-testid="prism-thought-translated"]').waitFor({ state: 'attached' })
  const afterCacheHydration = await calls()
  assert.equal(afterCacheHydration.length, 4)
  assert.ok(await page.locator('#cached-remount').evaluate(node => node.getBoundingClientRect().top > 800))
  await page.evaluate(() => {
    window.translator.destroy()
    window.owner.dispose()
  })
  assert.equal(await page.locator('[data-testid="prism-thought-translated"]').count(), 0)
  assert.equal(await page.locator('[data-row-key] > span').last().textContent(), 'Distant title')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ events, scheduled, queueContract, pruning, translationViewport: { calls: afterCacheHydration, hydratedOutsideViewport: true,
    restoredOnDisable: true }, errors }, null, 2))
} finally { await browser.close() }
