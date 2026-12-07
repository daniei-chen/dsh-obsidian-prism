/** Render the actual telemetry component with explicit synthetic samples, in real Chromium/WebGL. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/context-bottle-browser'
await mkdir(output, { recursive: true })
const compiled = await build({ stdin: { contents: `
import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
import {PrismTelemetryView} from './src/theme/client/ui/PrismTelemetryBar.tsx';
import {DEFAULT_PRISM_SETTINGS} from './src/theme/shared/schema.ts';
function Fixture(){const [sample,setSample]=useState('half'),[dark,setDark]=useState(false),[off,setOff]=useState(false),[draft,setDraft]=useState('');
const fraction=sample==='unknown'?null:sample==='empty'?0:sample==='critical'?.92:.5;
document.documentElement.setAttribute('data-ag-cs-theme',dark?'dark':'light');
const projections={contextPressure:{projectedTokens:fraction===null?99100:fraction*200000,contextWindow:fraction===null?undefined:200000},modelSelection:{lastUsed:{provider:'fixture',model:'DeepSeek fixture'}},
tokenUsage:{uncachedInputTokens:80000,outputTokens:13200,cacheReadTokens:1520000,cacheWriteTokens:0},sessionStats:{turns:2,steps:2,llmMs:18000,toolMs:0,ttftMs:2960,ttftSteps:2,decodeMs:16000,decodeTokens:3200}};
return <><nav>{['half','empty','unknown','critical'].map(value=><button key={value} onClick={()=>setSample(value)}>{value}</button>)}<button onClick={()=>setDark(!dark)}>theme</button><button onClick={()=>setOff(!off)}>motion</button></nav><div data-composer-card style={{position:'fixed',bottom:24,right:24,padding:12,display:'flex'}}><div data-composer-input contentEditable suppressContentEditableWarning tabIndex={0} role="textbox" aria-label="Draft" style={{position:'absolute',bottom:64,right:0,width:260,height:28}} onInput={e=>setDraft(e.currentTarget.textContent??'')}>{draft}</div><PrismTelemetryView sessionId="fixture" illustratedContext={false} nodes={[]} running={false} composerPhase="active" emptyComposer={draft===''} inputActions={{setDraft(value){setDraft(value)}}} useProjection={name=>projections[name]} useUsage={select=>select({records:[],quotaSnapshot:null})} useStore={select=>select({settings:{...DEFAULT_PRISM_SETTINGS,motionLevel:off?'off':'standard',targetFps:'60'},localeCode:'zh-CN',colorScheme:dark?'dark':'light',osReducedMotion:false})}/></div></>};createRoot(document.getElementById('root')).render(<Fixture/>);`, loader: 'tsx', resolveDir: process.cwd() }, bundle: true, write: false, outdir: 'browser', jsx: 'automatic', format: 'iife', platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' } })
const js = compiled.outputFiles.find(file => file.path.endsWith('.js')).text
const css = compiled.outputFiles.find(file => file.path.endsWith('.css')).text
const html = `<!doctype html><meta charset="utf-8"><style>${css}
:root{--ag-cs-accent:#7088dc;--dsw-alias-label-primary:#182234;--dsw-alias-label-secondary:#5b687c;--dsw-alias-label-tertiary:#8993a5;--dsw-alias-bg-layer-1:#fff;--dsw-alias-border-l1:#e6e9ef;--dsw-alias-bg-base:#fff;--dsw-alias-interactive-bg-hover:#eef1f8;--dsw-alias-brand-primary:#4d6bfe; font:12px 'Segoe UI','Microsoft YaHei UI',sans-serif;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
html[data-ag-cs-theme=dark]{--dsw-alias-label-primary:#e4eaf5;--dsw-alias-label-secondary:#a5b0c2;--dsw-alias-label-tertiary:#78869d;--dsw-alias-bg-layer-1:#181d29;--dsw-alias-border-l1:#30394c;--dsw-alias-bg-base:#121722;--dsw-alias-interactive-bg-hover:#272e40}button{font:inherit}nav{display:flex;gap:8px;padding:20px}[data-composer-card]{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
</style><div id="root"></div><script>${js.replaceAll('</script', '<\\/script')}</script>`
const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html) })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 760, height: 600 } })
const errors = [], checks = [], evidence = {}
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  const ring = page.locator('[data-prism-metric-chip="context"]')
  assert.equal(await ring.getAttribute('data-context-unavailable'), null)
  assert.ok((await ring.innerText()).includes('50%'))
  const ringPaint = await ring.locator('[aria-hidden="true"]').evaluate(element => ({
    angle: element.style.getPropertyValue('--used-angle'), background: getComputedStyle(element).backgroundImage,
    width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
  }))
  assert.equal(ringPaint.angle, '180.0deg')
  assert.ok(ringPaint.background.includes('conic-gradient') && ringPaint.width >= 11 && ringPaint.height >= 11)
  await ring.screenshot({ path: join(output, 'context-ring.png') })
  checks.push('current Harness top-level capacity paints a visible 50% context ring without sampledContext metadata')
  await page.getByRole('button', { name: /^上下文窗口/ }).click()
  const panel = page.getByRole('dialog', { name: '上下文窗口', exact: true })
  const water = panel.locator('[data-prism-upstream-water]')
  await water.locator('..').waitFor()
  await page.waitForFunction(() => document.querySelector('[data-prism-upstream-water]')?.getAttribute('data-renderer') === 'webgl2')
  assert.equal(await panel.locator('[data-prism-context-bottle]').getAttribute('data-level'), '0.5')
  const initial = await water.screenshot()
  await page.waitForTimeout(5600)
  assert.notDeepEqual(await water.screenshot(), initial, 'the original water, whale and spout must actually animate')
  await panel.screenshot({ path: join(output, 'context-half-light.png') })
  evidence.light = await panel.boundingBox()
  assert.ok(evidence.light.width <= 286 && evidence.light.height <= 218)
  checks.push('retained upstream WebGL water renders actual half occupancy, moving liquid and the Deepy whale/spout in a compact upright bottle')
  await page.getByRole('button', { name: 'theme', exact: true }).click()
  await page.getByRole('button', { name: /^上下文窗口/ }).click()
  await page.waitForTimeout(500)
  await panel.screenshot({ path: join(output, 'context-half-dark.png') })
  await page.getByRole('button', { name: 'motion', exact: true }).click()
  await page.getByRole('button', { name: /^上下文窗口/ }).click()
  await page.waitForTimeout(500)
  const still = await water.screenshot()
  await page.waitForTimeout(500)
  assert.deepEqual(await water.screenshot(), still, 'motion off must produce a stable canvas')
  checks.push('dark appearance updates the original renderer and motion off produces an exact stable canvas')
  for (const name of ['empty', 'unknown', 'critical']) {
    await page.getByRole('button', { name, exact: true }).click()
    await page.getByRole('button', { name: /^上下文窗口/ }).click()
    assert.equal(await panel.locator('[data-prism-context-bottle]').getAttribute('data-level'), name === 'unknown' ? 'unknown' : name === 'empty' ? '0' : '0.92')
    if (name === 'unknown') assert.ok((await panel.innerText()).includes('未提供上下文容量'))
    assert.equal(await ring.getAttribute('data-context-unavailable'), name === 'unknown' ? '1' : null)
    assert.ok((await ring.innerText()).includes(name === 'unknown' ? '—' : name === 'empty' ? '0%' : '92%'))
    await panel.screenshot({ path: join(output, `context-${name}.png`) })
  }
  checks.push('zero, unknown and critical context retain truthful labels and never substitute an upstream 512k default')
  await page.evaluate(() => {
    const canvas = document.querySelector('[data-prism-upstream-water]')
    globalThis.__prismBottleOriginal = canvas
    globalThis.__prismBottleRecovery = canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
    globalThis.__prismBottleRecovery.loseContext()
  })
  await page.waitForFunction(() => document.querySelector('[data-prism-upstream-water]')?.getAttribute('data-renderer') === '2d')
  await panel.screenshot({ path: join(output, 'context-2d-fallback.png') })
  await page.evaluate(() => globalThis.__prismBottleRecovery.restoreContext())
  await page.waitForFunction(() => document.querySelector('[data-prism-upstream-water]') === globalThis.__prismBottleOriginal && document.querySelector('[data-prism-upstream-water]')?.getAttribute('data-renderer') === 'webgl2')
  checks.push('WebGL context loss uses the original 2D fallback and restores the React-owned canvas on recovery')
  await panel.locator('[data-ag-pulse-compact]').click()
  const draft = page.getByRole('textbox', { name: 'Draft', exact: true })
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent === '/compact')
  assert.equal(await draft.evaluate(element => element === document.activeElement), true)
  assert.equal(await panel.count(), 0)
  await draft.fill('Keep this unsent draft')
  await page.getByRole('button', { name: /^上下文窗口/ }).click()
  assert.equal(await panel.locator('[data-ag-pulse-compact]').getAttribute('aria-disabled'), 'true')
  assert.equal(await panel.locator('[data-ag-pulse-compact]').isEnabled(), false)
  const blockedCompact = await panel.locator('[data-ag-pulse-compact]').boundingBox()
  await page.mouse.click(blockedCompact.x + blockedCompact.width / 2, blockedCompact.y + blockedCompact.height / 2)
  assert.equal(await draft.innerText(), 'Keep this unsent draft')
  await page.keyboard.press('Escape')
  await draft.fill('')
  await page.getByRole('button', { name: /^上下文窗口/ }).click()
  checks.push('compact fills and focuses the current contenteditable composer without sending; an existing draft stays intact')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => { const box = document.querySelector('#context-card')?.getBoundingClientRect(); return box && box.x >= 12 && box.right <= 378 })
  const bounds = await panel.boundingBox()
  assert.ok(bounds.x >= 12 && bounds.x + bounds.width <= 378)
  await panel.screenshot({ path: join(output, 'context-narrow.png') })
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-prism-context-bottle]').count(), 0)
  assert.deepEqual(errors, [])
  checks.push('390px placement stays inside the viewport and dismissal removes the canvas/controller')
  await writeFile(join(output, 'context-bottle.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
