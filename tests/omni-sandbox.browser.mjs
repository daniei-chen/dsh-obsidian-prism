/** Real Chromium checks against an installed isolated Host, including direct navigation. */
import assert from 'node:assert/strict'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && new URL(url).port === '5193')
const root = await realpath(resolve('.artifacts'))
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/omni-sandbox-browser')
const suffix = relative(root, output)
assert.ok(suffix && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`))
await mkdir(output, { recursive: true })
const fixture = join(output, 'content')
await mkdir(fixture, { recursive: true })
await writeFile(join(fixture, 'local.js'), 'document.body.dataset.localScript="loaded";')
await writeFile(join(fixture, 'local.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="green"/></svg>')
await writeFile(join(fixture, 'ui-prism-thought.json'), '{"apiKey":"synthetic-secret-never-readable"}')
await writeFile(join(fixture, 'page.html'), `<!doctype html><meta charset="utf-8"><title>Isolated preview</title>
<img src="local.svg"><script src="local.js"></script><script>
(async () => {
  const result = { script: true };
  for (const [key, run] of Object.entries({parent:()=>parent.document.querySelector('meta[name="dsh-prism-api-token"]'),
    opener:()=>opener.document.documentElement, storage:()=>localStorage.getItem('fixture-secret')})) {
    try { result[key] = run() ? 'accessible' : 'empty' } catch { result[key] = 'blocked' }
  }
  try { const response = await fetch('/'); result.index = (await response.text()).includes('dsh-prism-api-token') ? 'token-readable' : 'readable' }
  catch { result.index = 'blocked' }
  try { const response = await fetch('/prism-api/thought/rpc', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'get-config'})});
    result.rpc = response.ok ? 'accessible' : 'rejected'; } catch { result.rpc = 'blocked' }
  document.body.dataset.result = JSON.stringify(result);
})();</script>`)

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext()
await context.route('**/api/session/prompt', route => route.abort())
const owner = await context.newPage()
const checks = [], evidence = {}, errors = []
try {
  await owner.goto(url, { waitUntil: 'domcontentloaded' })
  await owner.locator('[data-sidebar-root]').waitFor()
  const mounted = await owner.evaluate(async file => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]')?.content
    const response = await fetch(`/prism-api/omni/sandbox-init?path=${encodeURIComponent(file)}`, { headers: { 'X-Prism-Token': token } })
    return { status: response.status, body: await response.json() }
  }, join(fixture, 'page.html'))
  assert.equal(mounted.status, 200)
  assert.equal(mounted.body.ok, true)
  const sandboxUrl = mounted.body.sandboxUrl
  await owner.evaluate(source => {
    localStorage.setItem('fixture-secret', 'synthetic-owner-value')
    const frame = document.createElement('iframe'); frame.id = 'security-fixture'; frame.src = source
    document.body.append(frame)
  }, sandboxUrl)
  const embedded = owner.frameLocator('#security-fixture')
  await embedded.locator('body[data-result]').waitFor()
  const embeddedResult = JSON.parse(await embedded.locator('body').getAttribute('data-result'))
  assert.deepEqual(embeddedResult, { script: true, parent: 'blocked', opener: 'blocked', storage: 'blocked', index: 'blocked', rpc: 'blocked' })
  assert.equal(await embedded.locator('body').getAttribute('data-local-script'), 'loaded')
  assert.equal(await embedded.locator('img').evaluate(image => image.complete && image.naturalWidth === 16), true)
  evidence.embedded = embeddedResult
  checks.push('server CSP keeps HTML opaque even in an iframe without a sandbox attribute, while classic scripts and relative images render')

  const direct = await context.newPage()
  await direct.goto(new URL(sandboxUrl, url).href)
  await direct.locator('body[data-result]').waitFor()
  const directResult = JSON.parse(await direct.locator('body').getAttribute('data-result'))
  assert.equal(directResult.storage, 'blocked')
  assert.equal(directResult.index, 'blocked')
  assert.equal(directResult.rpc, 'blocked')
  assert.equal(await direct.locator('body').getAttribute('data-local-script'), 'loaded')
  evidence.direct = directResult
  checks.push('opening the scoped HTML URL directly cannot read owner storage, boot metadata or authenticated RPC responses')
  const denied = await owner.evaluate(async source => {
    const response = await fetch(source.replace(/page\.html$/, 'ui-prism-thought.json'))
    return { status: response.status, text: await response.text() }
  }, sandboxUrl)
  assert.equal(denied.status, 403)
  assert.ok(!denied.text.includes('synthetic-secret-never-readable'))
  checks.push('a mounted sibling Prism credential file remains forbidden through the actual scoped HTTP route')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'omni-security.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }))
} finally {
  await owner.evaluate(() => localStorage.removeItem('fixture-secret')).catch(() => {})
  await browser.close()
}
