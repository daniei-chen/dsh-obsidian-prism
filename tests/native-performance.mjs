/** Foreground Windows desktop profiling, confined to an existing synthetic local-model profile. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, realpath } from 'node:fs/promises'
import { join, relative, resolve, isAbsolute } from 'node:path'
import { _electron } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

assert.equal(process.platform, 'win32')
assert.ok(process.env.PRISM_DESKTOP_TEST_HOME, 'Specify a populated isolated desktop profile; never use the everyday application')
const boundary = await realpath(resolve('.artifacts'))
const home = await realpath(resolve(process.env.PRISM_DESKTOP_TEST_HOME))
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-performance')
function within(target) {
  const path = relative(boundary, target)
  assert.ok(path && !isAbsolute(path) && path !== '..' && !path.startsWith('..\\') && !path.startsWith('../'), 'Keep profiles and results inside this checkout’s .artifacts')
}
within(home); within(output)
await mkdir(output, { recursive: true }); within(await realpath(output))
const patch = await readFile(join(home, 'profiles/desktop/cordis.patch.yml'), 'utf8')
assert.match(patch, /id: llm-deepseek\s+config:\s+baseURL: http:\/\/127\.0\.0\.1:5192\s/)
const localService = await fetch('http://127.0.0.1:5192/__prism_fixture').then(response => response.json())
assert.equal(localService.fixture, 'prism-local-messages')
const desktop = await _electron.launch({
  executablePath: process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe',
  args: [`--user-data-dir=${join(output, 'user-data')}`,
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'],
  env: { ...process.env, DSH_HOME: home }, timeout: 45000,
})
const samples = [], errors = []
let page, cdp, configuration, gpu
const clean = value => value.replace(/([?&]token=)[^&\s"']+/g, '$1[redacted]')
async function report() {
  await writeFile(join(output, 'results.json'), JSON.stringify({
    environment: 'isolated Windows Electron; background throttling disabled for reproducible foreground sampling',
    configuration, gpu, samples, errors,
  }, null, 2))
}
async function measure(name, action) {
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(metric => [metric.name, metric.value]))
  const start = await metrics()
  await page.evaluate(() => {
    const state = window.__prismPerformance = { frames: [], longTasks: [], last: 0, start: performance.now(), frame: 0, stopMutations: 0 }
    state.observer = new PerformanceObserver(list => state.longTasks.push(...list.getEntries().map(entry => entry.duration)))
    state.observer.observe({ type: 'longtask' })
    state.mutations = new MutationObserver(records => { state.stopMutations += records.length })
    state.mutations.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-composer-stop'] })
    const tick = now => {
      if (state.last) state.frames.push(now - state.last)
      state.last = now; state.frame = requestAnimationFrame(tick)
    }
    state.frame = requestAnimationFrame(tick)
  })
  await cdp.send('Profiler.start')
  let profile
  try { await action() } finally { ({ profile } = await cdp.send('Profiler.stop')) }
  const end = await metrics()
  const timing = await page.evaluate(() => {
    const state = window.__prismPerformance
    state.observer.disconnect(); state.mutations.disconnect(); cancelAnimationFrame(state.frame)
    const frames = state.frames.sort((a, b) => a - b)
    return { durationMs: performance.now() - state.start, frames: frames.length,
      p50Ms: frames[Math.floor(frames.length * .5)], p95Ms: frames[Math.floor(frames.length * .95)], maxMs: frames.at(-1),
      over34: frames.filter(frame => frame > 34).length, longTasks: state.longTasks.length,
      blockingMs: state.longTasks.reduce((total, duration) => total + Math.max(0, duration - 50), 0),
      stopMutations: state.stopMutations, visible: !document.hidden, focused: document.hasFocus(),
      nodes: document.querySelectorAll('*').length,
      canvases: [...document.querySelectorAll('canvas')].map(canvas => ({ name: canvas.className, width: canvas.width, height: canvas.height })),
    }
  })
  // CPU profiles are local diagnostics; do not record authentication query values.
  for (const node of profile.nodes) node.callFrame.url = clean(node.callFrame.url)
  await writeFile(join(output, `${name}.cpuprofile`), JSON.stringify(profile))
  const sample = { name, timing, scriptMs: (end.ScriptDuration - start.ScriptDuration) * 1000,
    taskMs: (end.TaskDuration - start.TaskDuration) * 1000,
    layoutMs: (end.LayoutDuration - start.LayoutDuration) * 1000,
    styleMs: (end.RecalcStyleDuration - start.RecalcStyleDuration) * 1000,
    layouts: end.LayoutCount - start.LayoutCount, styles: end.RecalcStyleCount - start.RecalcStyleCount }
  samples.push(sample); await report()
  console.log(JSON.stringify({ name, scriptMs: Math.round(sample.scriptMs), p95Ms: timing.p95Ms,
    blockingMs: Math.round(timing.blockingMs), stopMutations: timing.stopMutations }))
}

try {
  page = await desktop.firstWindow({ timeout: 45000 })
  page.setDefaultTimeout(20000)
  page.on('pageerror', error => errors.push(clean(error.message)))
  gpu = await desktop.evaluate(({ BrowserWindow, app }) => {
    const target = BrowserWindow.getAllWindows()[0]
    target.setContentSize(1440, 1000)
    target.webContents.setBackgroundThrottling(false)
    return app.getGPUFeatureStatus()
  })
  cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable'); await cdp.send('Profiler.enable')
  await page.locator('[data-sidebar-root]').waitFor()
  await page.waitForTimeout(1500)
  configuration = await page.evaluate(() => ({
    performanceMode: document.documentElement.getAttribute('data-ag-cs-perf-mode'),
    targetFps: document.documentElement.getAttribute('data-ag-cs-target-fps'),
    motion: document.documentElement.getAttribute('data-ag-cs-motion'),
    devicePixelRatio, viewport: { width: innerWidth, height: innerHeight },
  }))
  const newChat = page.locator('[data-sidebar-root]').getByText('新会话', { exact: true }).first()
  await newChat.click(); await page.locator('[data-composer-card]').waitFor()
  await measure('home-idle', () => page.waitForTimeout(6000))
  await measure('home-pointer', async () => {
    for (let index = 0; index < 48; index++) {
      await page.mouse.move(500 + (index % 24) * 25, 330 + Math.sin(index / 5) * 160)
      await page.waitForTimeout(100)
    }
  })
  await revealDemonstrationChats(page, 3)
  const rows = page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  await rows.first().click(); await page.waitForTimeout(1500)
  await measure('conversation-idle', () => page.waitForTimeout(6000))
  await measure('switching', async () => {
    for (let index = 0; index < 9; index++) { await rows.nth(index % 3).click(); await page.waitForTimeout(450) }
  })
  const editor = page.locator('[data-composer-input][contenteditable="true"]').first()
  await editor.click()
  await measure('typing', async () => {
    await editor.pressSequentially('Profile native typing while the animated snow, companions and horizon remain visible. No external services.', { delay: 25 })
    await page.waitForTimeout(1200)
  })
  await editor.fill(''); await newChat.click(); await page.waitForTimeout(700)
  await editor.fill('Prism performance verification. Reply using the deterministic local service.')
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent.includes('Prism performance verification.'))
  await measure('send-stream', async () => {
    await page.locator('[data-composer-submit]').first().click()
    await page.locator('[data-composer-stop]').first().waitFor()
    await page.waitForTimeout(9000)
    await page.waitForFunction(() => !document.querySelector('[data-composer-stop]'), null, { timeout: 30000 })
  })
  const stream = samples.find(sample => sample.name === 'send-stream')
  assert.ok(stream.timing.stopMutations <= 4, 'The native stop marker must settle, never schedule an animation-frame feedback loop')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(output, 'final.png') })
} catch (error) {
  await writeFile(join(output, 'failure.txt'), clean(String(error)))
  await page?.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await report()
  await desktop.close()
}
