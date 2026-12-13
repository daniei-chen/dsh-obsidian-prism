import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const compiled = await build({ stdin: { contents: `
import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
import {PrismTelemetryView} from './src/theme/client/ui/PrismTelemetryBar.tsx';
import {DEFAULT_PRISM_SETTINGS} from './src/theme/shared/schema.ts';
const timing=(ttft,decode,tokens)=>({kind:'assistant',turn:1,usage:{outputTokens:tokens},timing:{stepStartTime:0,firstTokenTime:ttft,completedTime:ttft+decode}});
function Fixture(){const [mode,setMode]=useState('normal'),[draft,setDraft]=useState(''),[metrics,setMetrics]=useState('');
const nodes=mode==='normal'?[timing(250,2000,100)]:mode==='burst'?[timing(1200,300,900)]:[timing(400,2000,100),timing(900,250,600)];
const projections={contextPressure:{projectedTokens:99100,contextWindow:200000},modelSelection:{lastUsed:{provider:'fixture',model:'DeepSeek fixture'}},tokenUsage:{uncachedInputTokens:40,outputTokens:mode==='burst'?900:700,cacheReadTokens:0,cacheWriteTokens:0},sessionStats:{turns:2,steps:2,llmMs:4000,toolMs:0,ttftMs:1300,ttftSteps:2,decodeMs:2250,decodeTokens:700}};
return <><nav>{['normal','burst','mixed'].map(value=><button key={value} onClick={()=>setMode(value)}>{value}</button>)}
<button onClick={()=>setMetrics('speed,ttft,cache,tokens,context')}>custom</button>
<button onClick={()=>setMetrics('speed')}>only speed</button></nav>
<div data-composer-card style={{position:'fixed',bottom:24,right:24,padding:12,display:'flex',justifyContent:'end',containerType:'inline-size',width:680}}>
<div data-composer-input contentEditable suppressContentEditableWarning tabIndex={0} role="textbox" aria-label="Draft" style={{position:'absolute',bottom:64,right:0,width:260,height:28}} onInput={e=>setDraft(e.currentTarget.textContent??'')}>{draft}</div>
<PrismTelemetryView sessionId="fixture" illustratedContext={false} nodes={nodes} running={false} composerPhase="active" emptyComposer={draft===''} inputActions={{setDraft(value){setDraft(value)}}} useProjection={name=>projections[name]} useUsage={select=>select({records:[],quotaSnapshot:null})} useStore={select=>select({settings:{...DEFAULT_PRISM_SETTINGS,telemetryMetrics:metrics,motionLevel:'off',targetFps:'60'},localeCode:'zh-CN',colorScheme:'light',osReducedMotion:false})}/></div></>};createRoot(document.getElementById('root')).render(<Fixture/>);`, loader: 'tsx', resolveDir: process.cwd() }, bundle: true, write: false, outdir: 'browser', jsx: 'automatic', format: 'iife', platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' } })
const js = compiled.outputFiles.find(file => file.path.endsWith('.js')).text
const css = compiled.outputFiles.find(file => file.path.endsWith('.css')).text
const html = `<!doctype html><meta charset="utf-8"><style>${css}:root{--ag-cs-accent:#7088dc;--dsw-alias-label-primary:#182234;--dsw-alias-label-secondary:#5b687c;--dsw-alias-label-tertiary:#8993a5;--dsw-alias-bg-layer-1:#fff;--dsw-alias-border-l1:#e6e9ef;--dsw-alias-bg-base:#fff;--dsw-alias-interactive-bg-hover:#eef1f8;--dsw-alias-brand-primary:#4d6bfe;font:12px 'Segoe UI',sans-serif;color:#182234;background:#fff}[data-composer-card]{border:1px solid #e6e9ef;background:#fff}</style><div id="root"></div><script>${js.replaceAll('</script', '<\\/script')}</script>`
const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html) })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 760, height: 600 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  const speed = page.locator('[data-prism-metric-chip="speed"]')
  await speed.waitFor()
  assert.match(await speed.innerText(), /50(?:\.0)?/)
  await page.getByRole('button', { name: 'burst', exact: true }).click()
  assert.equal(await speed.locator('strong').innerText(), '—')
  assert.equal(await page.locator('#ag-prism-pulse-bar').getAttribute('data-prism-rate-quality'), 'unreliable')
  await speed.click()
  const panel = page.getByRole('dialog', { name: '生成吞吐', exact: true })
  assert.ok((await panel.innerText()).includes('1.20s'))
  assert.ok((await panel.innerText()).includes('940'))
  await panel.getByRole('button', { name: '关闭数据面板', exact: true }).click()
  await page.getByRole('button', { name: 'mixed', exact: true }).click()
  assert.equal(await speed.locator('strong').innerText(), '—')
  assert.equal(await page.locator('#ag-prism-pulse-bar').getAttribute('data-prism-rate-quality'), 'unreliable')
  await speed.click()
  assert.ok((await panel.innerText()).includes('—'))
  assert.ok(!(await panel.innerText()).includes('311.1'))
  assert.deepEqual(await panel.locator('dd').allTextContents(), ['0.90s', '—', '50.0 tok/s', '—', '0%', '740'])
  const size = width => page.locator('[data-composer-card]').evaluate((el, value) => { el.style.width = `${value}px` }, width)
  const visibleChips = () => page.locator('[data-prism-metric-chip]:visible').evaluateAll(chips => chips.map(chip => chip.dataset.prismMetricChip))
  await size(640)
  assert.deepEqual(await visibleChips(), ['speed', 'cache', 'context'])
  await size(639)
  await page.locator('[data-prism-metric-chip="context"][aria-controls="speed-card"]').waitFor({ timeout: 3000 })
  assert.deepEqual(await visibleChips(), ['cache', 'context'])
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.prismMetricChip), 'context')
  await page.getByText('custom', { exact: true }).click()
  assert.deepEqual(await visibleChips(), ['speed', 'ttft', 'tokens', 'cache', 'context'])
  await size(514)
  assert.deepEqual(await visibleChips(), ['speed', 'ttft', 'context'])
  await size(394)
  assert.deepEqual(await visibleChips(), ['context'])
  await size(330)
  const ring = page.locator('[data-prism-metric-chip="context"]')
  assert.equal((await ring.boundingBox()).width, 28)
  assert.equal(await ring.getAttribute('aria-label'), '上下文窗口 49.6%')
  await page.getByText('only speed', { exact: true }).click()
  assert.deepEqual(await visibleChips(), ['speed'])
  await speed.click()
  await page.keyboard.press('Escape')
  assert.equal(await speed.evaluate(el => document.activeElement === el), true)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ checks: [
    'normal sustained native timing remains visible',
    'short high-rate burst is marked unreliable while TTFT and token totals remain visible',
    'a latest burst stays unavailable and does not fall back to the contaminated session aggregate',
    'the trusted rolling window remains separate from latest and session rates',
    'narrowing the composer moves the panel anchor and Escape returns focus to the visible chip',
    'explicit speed survives default collapse, a narrow ring preserves occupancy, and speed-only stays reachable',
  ], errors }, null, 2))
} catch (error) {
  console.error(JSON.stringify({ errors, body: await page.locator('body').innerText().catch(() => '') }, null, 2))
  throw error
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
