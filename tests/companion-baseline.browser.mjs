/** Measure painted feet, rather than transparent canvas boxes, in the retained upstream rig. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/companion-baseline'
await mkdir(output, { recursive: true })
const bundle = await build({ stdin: { contents: `
import { mountDualMascotStage } from './src/theme/client/runtime/upstream-dual-mascot-rig.js';
import './src/theme/client/styles/prism-core.css';
const host = document.querySelector('[data-mascot-stage]');
window.rig = mountDualMascotStage(host, { mascot: 'quad-minis', reducedMotion: true, pauseOnBlur: false });
rig.setHabitatPreview('off'); rig.inspectPose({ pose: 'idle', tick: 0 });
window.feet = () => [...host.querySelectorAll('.ag-v2-mascot-canvas, .ag-v2-mini-crab-canvas')].map(canvas => {
  const box = canvas.getBoundingClientRect(), data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let lastRow = -1;
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
    if (data[(y * canvas.width + x) * 4 + 3] > 250) { lastRow = y; break; }
  }
  return { id: canvas.dataset.miniCrab ?? canvas.parentElement.dataset.mascotId,
    y: box.top + (lastRow + 1) * box.height / canvas.height, painted: lastRow >= 0 };
});`, resolveDir: process.cwd() }, bundle: true, write: false, outdir: 'browser', format: 'iife', platform: 'browser' })
const js = bundle.outputFiles.find(file => file.path.endsWith('.js')).text
const css = bundle.outputFiles.find(file => file.path.endsWith('.css')).text
const html = `<!doctype html><html data-ag-cs-style="prism" data-ag-prism-native data-ag-cs-theme="light"><meta charset="utf-8"><style>${css}
body{margin:0;background:#fff;font:14px sans-serif}[data-composer-card]{position:absolute;left:24px;right:24px;top:260px;height:112px;border:0;border-top:1px solid #8295d9;border-radius:14px;background:#fafbff}
[data-composer-card]::after{content:'Native composer';position:absolute;top:24px;left:20px;color:#8c94a5}
</style><div data-composer-card><div class="ag-cs-mascot-stage" data-mascot-stage data-prism-upstream-mascot></div></div><script>${js.replaceAll('</script', '<\\/script')}</script></html>`
const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html) })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ headless: true })
const evidence = [], errors = [], checks = []
try {
  for (const dpr of [1, 1.25, 1.5, 2]) {
    const context = await browser.newContext({ viewport: { width: 1040, height: 500 }, deviceScaleFactor: dpr })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    await page.locator('[data-mini-crab="wizard"]').waitFor()
    for (const width of [1040, 390]) {
      await page.setViewportSize({ width, height: 500 })
      // Allow the upstream ResizeObserver's coalesced stage resize to finish.
      await page.waitForTimeout(350)
      for (const pose of ['idle', 'sleep', 'loaf']) {
        await page.evaluate(pose => rig.inspectPose({ pose, tick: 0 }), pose)
        const sample = await page.evaluate(() => ({ feet: feet(), rim: document.querySelector('[data-composer-card]').getBoundingClientRect().top + 1 }))
        evidence.push({ dpr, width, pose, ...sample })
        await page.screenshot({ path: join(output, `pets-${dpr}-${width}-${pose}.png`) })
        assert.equal(sample.feet.length, 7)
        assert.ok(sample.feet.every(foot => foot.painted), 'All four main and three miniature companions must paint')
        for (const foot of sample.feet) assert.ok(Math.abs(foot.y - sample.rim) <= 0.6,
          `${foot.id}/${pose}, DPR ${dpr}, width ${width}: painted feet ${foot.y} must meet the composer rim ${sample.rim}`)
      }
    }
    checks.push(`${dpr}x DPR: all seven companions share the painted resting baseline at desktop/390px widths, including sleep and loaf`)
    if (dpr === 1) {
      await page.setViewportSize({ width: 1040, height: 500 })
      await page.evaluate(() => { rig.inspectPose({ pose: 'idle', tick: 0 }); rig.stackOnto('whale', 'clawd') })
      await page.waitForTimeout(350)
      const tower = await page.evaluate(() => ({ feet: feet(), state: rig.getLayoutSnapshot() }))
      assert.ok(tower.state.towers.some(chain => chain.includes('whale') && chain.includes('clawd')))
      assert.ok(tower.feet.find(foot => foot.id === 'whale').y < tower.feet.find(foot => foot.id === 'clawd').y - 15)
      await page.screenshot({ path: join(output, 'pets-stacked.png') })
      await page.evaluate(() => { rig.triggerDemo('unstack'); rig.inspectPose(null); rig.setState({ reducedMotion: false }); rig.triggerDemo('toss') })
      await page.waitForFunction(() => rig.getLayoutSnapshot().actors.some(actor => actor.y < -10))
      // Upstream may land the tossed leader on a nearby companion as well as the floor.
      await page.waitForFunction(() => { const actor = rig.getLayoutSnapshot().actors[0]; return actor.stackedOn || Math.abs(actor.y) < 0.1 }, null, { timeout: 10000 })
      await page.evaluate(() => { rig.setState({ reducedMotion: true }); rig.triggerDemo('unstack'); rig.inspectPose({ pose: 'idle', tick: 0 }) })
      await page.waitForTimeout(350)
      const landed = await page.evaluate(() => feet())
      assert.ok(Math.max(...landed.map(foot => foot.y)) - Math.min(...landed.map(foot => foot.y)) <= 0.6)
      checks.push('original stacking and toss/gravity animations remain active and return to the common landing baseline')
    }
    await context.close()
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ checks, errors }, null, 2))
} finally {
  await writeFile(join(output, 'companion-baseline.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close(); await new Promise(resolve => server.close(resolve))
}
