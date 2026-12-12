/** Current client performance behavior in a cold-started, isolated native web profile. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { chromium } from 'playwright'

const boundary = await realpath(resolve('.artifacts'))
function confined(value) {
  const path = resolve(value), suffix = relative(boundary, path)
  assert.ok(suffix && !isAbsolute(suffix) && !suffix.startsWith('..'), 'Use only an isolated profile and output inside .artifacts')
  return path
}
assert.ok(process.env.PRISM_PERF_TEST_HOME, 'Supply a populated synthetic profile; never the daily application')
const home = await realpath(confined(process.env.PRISM_PERF_TEST_HOME)); confined(home)
const output = confined(process.env.PRISM_PERF_OUTPUT ?? process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-host-perf')
await mkdir(output, { recursive: true }); confined(await realpath(output))
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const installedFiles = []
for (const name of (await readdir('lib')).filter(file => file.endsWith('.js')).sort()) {
  const file = `lib/${name}`, built = await readFile(file)
  assert.deepEqual(await readFile(join(installed, file)), built, `Install the current build before testing: ${file}`)
  installedFiles.push({ file, bytes: built.length, sha256: createHash('sha256').update(built).digest('hex') })
}
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const providers = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providers.length && providers.every(url => url.origin === 'http://127.0.0.1:5192'), 'Use only the synthetic loopback provider')
const executable = process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe'
const cli = process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js'
const host = spawn(executable, ['--expose-internals', cli, 'web', '--no-open', '--port', '5195'], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
})
const hostClosed = once(host, 'close').catch(() => {})
const sanitize = value => value.replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
let logs = '', startupTimer
const started = new Promise((fulfill, reject) => {
  startupTimer = setTimeout(() => reject(new Error('Isolated native host startup timed out')), 30000)
  const receive = chunk => {
    logs += chunk.toString()
    const match = logs.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
    if (match) { clearTimeout(startupTimer); fulfill(match[0]) }
  }
  host.stdout.on('data', receive); host.stderr.on('data', receive)
  host.once('error', reject)
  host.once('exit', code => reject(new Error(`Isolated host exited before ready (${code})`)))
})
let browser, page, restoreSettings
const checks = [], errors = []
try {
  const url = await started
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  async function settings(tab) {
    if (!await dialog.isVisible()) {
      await page.getByRole('button', { name: '账号菜单', exact: true }).click()
      await page.getByRole('menuitem', { name: '设置', exact: true }).click()
    }
    await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
    await dialog.locator(`[data-prism-tab="${tab}"]`).click()
  }
  async function set(field, value) {
    const control = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)
    if (await control.getAttribute('aria-pressed') !== 'true') {
      const [response] = await Promise.all([
        page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/settings/mutate'),
        control.click(),
      ])
      assert.equal(response.status(), 200)
      await response.finished()
    }
    await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { field, value })
  }
  async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
  const readSetting = field => dialog.locator(`[data-prism-setting="${field}"][aria-pressed="true"]`).getAttribute('data-prism-setting-value')
  await settings('all')
  const performanceMode = await readSetting('performanceMode'), homeLayout = await readSetting('homeLayout')
  await settings('workspace')
  const hostPerf = await readSetting('hostPerf')
  await close()
  restoreSettings = async () => {
    await settings('all')
    await set('performanceMode', performanceMode)
    await set('homeLayout', homeLayout)
    await settings('workspace')
    await set('hostPerf', hostPerf)
    await close()
  }
  await settings('workspace'); await set('hostPerf', 'on'); await close()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-host-perf') === '1')
  await page.evaluate(() => {
    const style = document.createElement('style'); style.id = 'prism-audit-test-css'
    style.textContent = '@keyframes prismAudit{from{opacity:.5}to{opacity:1}}.prism-audit-anim{animation:prismAudit 2s linear infinite!important}'
    document.head.append(style)
    const fixture = document.createElement('div'); fixture.id = 'prism-audit-test'; fixture.style.cssText = 'position:fixed;top:150px;left:350px;pointer-events:none'
    fixture.innerHTML = '<span id="audit-ambient" class="prism-audit-anim animate-pulse">Ambient</span><div data-prism-session-running><span id="audit-running" class="prism-audit-anim animate-pulse">Running</span></div><span id="audit-late" class="prism-audit-anim" style="position:fixed;top:-5000px">Offscreen</span>'
    document.body.append(fixture)
    const inputPulse = document.createElement('span'); inputPulse.id = 'audit-input'; inputPulse.className = 'prism-audit-anim animate-pulse'; inputPulse.textContent = 'Input'
    document.querySelector('[data-composer-card]').append(inputPulse)
    document.querySelector('#audit-late').classList.add('animate-pulse')
  })
  const late = page.locator('#audit-late')
  await page.waitForFunction(() => document.querySelector('#audit-late')?.getAttribute('data-ag-hp-offscreen') === '1')
  assert.equal(await late.evaluate(node => getComputedStyle(node).animationPlayState), 'paused')
  await late.evaluate(node => node.classList.remove('animate-pulse'))
  await page.waitForFunction(() => !document.querySelector('#audit-late')?.hasAttribute('data-ag-hp-offscreen'))
  assert.equal(await late.evaluate(node => getComputedStyle(node).animationPlayState), 'running')
  checks.push('late class changes are observed automatically; offscreen CSS pauses and resumes in actual Chromium')
  await settings('all'); await set('performanceMode', 'performance'); await close()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal(await page.locator('html').getAttribute('data-ag-hp-blur'), null)
  assert.equal(await page.locator('#audit-ambient').evaluate(node => getComputedStyle(node).animationPlayState), 'running')
  await page.evaluate(() => { document.documentElement.setAttribute('data-prism-motion-occluded', '1'); window.dispatchEvent(new Event('dsh:prism:motion-visibility')) })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-hp-blur') === '1')
  assert.equal(await page.locator('#audit-ambient').evaluate(node => getComputedStyle(node).animationPlayState), 'paused')
  for (const id of ['audit-running', 'audit-input']) assert.equal(await page.locator(`#${id}`).evaluate(node => getComputedStyle(node).animationPlayState), 'running', id)
  await page.evaluate(() => { document.documentElement.removeAttribute('data-prism-motion-occluded'); window.dispatchEvent(new Event('dsh:prism:motion-visibility')) })
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-hp-blur'))
  assert.equal(await page.locator('#audit-ambient').evaluate(node => getComputedStyle(node).animationPlayState), 'running')
  checks.push('blur continues ambient CSS; measured occlusion pauses ambient CSS while preserving running/input indicators, then resumes')
  const editor = page.locator('[data-composer-input][contenteditable="true"]').first()
  await editor.click(); await editor.fill('native performance input check')
  assert.equal(await editor.innerText(), 'native performance input check')
  await editor.press('Control+A'); await editor.press('Backspace')
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent === '')
  checks.push('the real native editor accepts and clears a draft with performance observation enabled')
  await settings('workspace'); await set('hostPerf', 'off'); await close()
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-host-perf'))
  assert.equal(await page.locator('#ag-prism-host-perf-css').count(), 0)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal(await page.locator('html').getAttribute('data-ag-hp-blur'), null)
  checks.push('disable removes performance styles/flags and its visibility listener without a page restart')
  await page.evaluate(() => { for (const id of ['prism-audit-test', 'prism-audit-test-css', 'audit-input']) document.getElementById(id)?.remove() })
  await settings('all'); await set('homeLayout', 'studio'); await close()
  await page.locator('[data-sidebar-new-session]').click()
  await page.locator('[data-prism-home-tab="quotas"]').click()
  await page.locator('[data-prism-home-empty="quotas"]').waitFor()
  assert.equal(await page.locator('[data-prism-home-empty="quotas"] button').count(), 0)
  checks.push('the installed native Home Studio explains unavailable quotas without a dummy refresh button')
  await page.screenshot({ path: join(output, 'native-home-quotas.png') })
  assert.deepEqual(errors, [])
  await restoreSettings()
  restoreSettings = undefined
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, errors, installedFiles, settingsRestored: true,
    scope: 'Installed Windows Harness web UI. CSS animation measurements use synthetic blur and measured-occlusion signals and block model requests.' }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  if (page) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  await writeFile(join(output, 'failure.json'), JSON.stringify({ checks, errors, message: sanitize(String(error)) }, null, 2))
  throw new Error(sanitize(String(error)))
} finally {
  clearTimeout(startupTimer)
  await restoreSettings?.().catch(error => console.error(sanitize(error.message)))
  await browser?.close()
  host.kill()
  await hostClosed
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
}
