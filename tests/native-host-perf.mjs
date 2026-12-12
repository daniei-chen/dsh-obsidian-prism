/** Current client performance behavior in a cold-started, isolated native web profile. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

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
const mediaFixtures = []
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
  // Controlled fixtures only: real Chromium PNG decoding inside a saved native
  // message. The canvas data URL makes no external image/provider request.
  const nativeMessage = page.locator('[data-conversation-content][data-content-phase="active"] [data-user-message] [data-message-bubble]').first()
  async function insertMediaFixture() {
    await nativeMessage.waitFor({ state: 'attached' })
    const fixture = await nativeMessage.evaluateHandle(async message => {
      const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 600
      const context = canvas.getContext('2d'); context.fillStyle = '#356'; context.fillRect(0, 0, 600, 600)
      const source = canvas.toDataURL('image/png')
      const root = document.createElement('span'); root.setAttribute('data-prism-audit-media', '')
      root.style.cssText = 'position:fixed;top:150px;left:350px;pointer-events:none'
      const images = [document.createElement('img'), document.createElement('img')]
      images[1].setAttribute('decoding', 'sync')
      for (const image of images) {
        image.alt = 'Controlled Prism performance PNG fixture'
        image.width = 2; image.height = 2; image.src = source; root.append(image)
      }
      // Record before insertion: the enabled observer may hint at load time.
      const initial = images.map(image => ({ attribute: image.getAttribute('decoding'), property: image.decoding,
        source: image.getAttribute('src'), width: image.width, height: image.height, loading: image.getAttribute('loading') }))
      message.append(root)
      await Promise.all(images.map(image => image.decode()))
      return { root, images, initial }
    })
    mediaFixtures.push(fixture)
    return fixture
  }
  async function expectMediaHints(fixture, enabled) {
    await page.waitForFunction(({ fixture, enabled }) => fixture.images.every((image, index) =>
      image.getAttribute('decoding') === (enabled ? 'async' : fixture.initial[index].attribute)
      && image.decoding === (enabled ? 'async' : fixture.initial[index].property)), { fixture, enabled })
    const actual = await fixture.evaluate(({ images, initial }) => images.map((image, index) => ({
      attribute: image.getAttribute('decoding'), hasAttribute: image.hasAttribute('decoding'), property: image.decoding,
      decoded: image.complete && image.naturalWidth === 600 && image.naturalHeight === 600,
      sourceAndLayoutUnchanged: image.getAttribute('src') === initial[index].source && image.width === initial[index].width
        && image.height === initial[index].height && image.getAttribute('loading') === initial[index].loading,
      offloaded: image.hasAttribute('data-ag-hp-media-offloaded'),
    })))
    assert.deepEqual(actual, [null, 'sync'].map(attribute => ({
      attribute: enabled ? 'async' : attribute, hasAttribute: enabled || attribute !== null,
      property: enabled ? 'async' : attribute ?? 'auto', decoded: true, sourceAndLayoutUnchanged: true, offloaded: false,
    })))
  }
  await settings('workspace'); await set('hostPerf', 'off'); await close()
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-host-perf'))
  await revealDemonstrationChats(page)
  const savedChat = page.locator('[data-sidebar-workspaces]')
    .locator('[data-row-key^="session:"]:visible, [data-prism-org-session]:visible')
    .filter({ hasText: /RC8|Prism · 原生对话与工作区/ }).first()
  await savedChat.click()
  const mediaFixture = await insertMediaFixture()
  await expectMediaHints(mediaFixture, false)
  await settings('workspace'); await set('hostPerf', 'on'); await close()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-host-perf') === '1')
  await expectMediaHints(mediaFixture, true)
  checks.push('hostPerf enables async decoding on real decoded data-URL PNG fixtures in a native message; sources, dimensions and loading stay intact')
  await page.evaluate(() => {
    const style = document.createElement('style'); style.id = 'prism-audit-test-css'
    style.textContent = '@keyframes prismAudit{from{opacity:.5}to{opacity:1}}.prism-audit-anim{animation:prismAudit 2s linear infinite!important}'
    document.head.append(style)
    const fixture = document.createElement('div'); fixture.id = 'prism-audit-test'; fixture.style.cssText = 'position:fixed;top:150px;left:350px;pointer-events:none'
    fixture.innerHTML = '<span id="audit-ambient" class="prism-audit-anim animate-pulse">Ambient</span><div data-prism-session-running><span id="audit-running" class="prism-audit-anim animate-pulse">Running</span></div><span id="audit-late" class="prism-audit-anim" style="position:fixed;top:-5000px">Offscreen</span><section id="audit-late-native" aria-expanded="false" style="position:fixed;top:-5000px;width:40px;height:40px"><div>Late native marker fixture</div></section>'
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
  const lateNative = page.locator('#audit-late-native')
  await page.waitForFunction(() => document.querySelector('#audit-late-native')?.getAttribute('data-ag-hp-offscreen') === '1')
  assert.equal(await lateNative.evaluate(node => getComputedStyle(node).contain), 'layout style')
  // Change only an existing descendant's identity, with no child-list mutation.
  await lateNative.evaluate(node => node.firstElementChild.setAttribute('data-chat-flow-kind', 'assistant'))
  await page.waitForFunction(() => !document.querySelector('#audit-late-native')?.hasAttribute('data-ag-hp-offscreen'))
  assert.equal(await lateNative.evaluate(node => getComputedStyle(node).contain), 'none')
  checks.push('an existing descendant gaining a native message marker retires collapsed offscreen containment in actual Chromium')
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
  await expectMediaHints(mediaFixture, false)
  assert.equal(await page.locator('#ag-prism-host-perf-css').count(), 0)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal(await page.locator('html').getAttribute('data-ag-hp-blur'), null)
  checks.push('disable removes performance styles/flags and its visibility listener without a page restart')
  checks.push('live hostPerf disable restores missing decoding as no attribute (property auto), restores explicit sync, and leaves PNG sources/layout intact')
  await page.evaluate(() => { for (const id of ['prism-audit-test', 'prism-audit-test-css', 'audit-input']) document.getElementById(id)?.remove() })
  await settings('workspace'); await set('hostPerf', 'on'); await close()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-host-perf') === '1')
  await expectMediaHints(mediaFixture, true)
  await settings('all'); await set('homeLayout', 'studio'); await close()
  await page.locator('[data-sidebar-new-session]').click()
  await page.waitForFunction(({ images }) => images.every(image => !image.isConnected), mediaFixture)
  await expectMediaHints(mediaFixture, false)
  checks.push('a real native new-session route detaches the controlled message images and restores their exact decoding attributes while hostPerf stays enabled')
  await page.locator('[data-prism-home-tab="quotas"]').click()
  await page.locator('[data-prism-home-empty="quotas"]').waitFor()
  assert.equal(await page.locator('[data-prism-home-empty="quotas"] button').count(), 0)
  checks.push('the installed native Home Studio explains unavailable quotas without a dummy refresh button')
  await page.screenshot({ path: join(output, 'native-home-quotas.png') })
  await savedChat.click()
  const routeMediaFixture = await insertMediaFixture()
  await expectMediaHints(routeMediaFixture, true)
  await expectMediaHints(mediaFixture, false)
  assert.equal(await page.locator('html').getAttribute('data-ag-cs-host-perf'), '1')
  await settings('workspace'); await set('hostPerf', 'off'); await close()
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-host-perf'))
  await expectMediaHints(routeMediaFixture, false)
  await expectMediaHints(mediaFixture, false)
  checks.push('returning through native saved-chat navigation discovers newly decoded PNG fixtures; a second disable restores exact attributes without re-hinting detached images')
  assert.deepEqual(errors, [])
  await restoreSettings()
  restoreSettings = undefined
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, errors, installedFiles, settingsRestored: true,
    scope: 'Installed Windows Harness web UI; model prompts are blocked. CSS checks use synthetic blur and the native >=80%-coverage occlusion signal, not measured OS coverage. Media checks use controlled 600x600 canvas PNG data URLs inserted into saved native messages, with actual Chromium decoding/property reflection and no external image requests. The late-message marker is a controlled fixture; route changes use native new-session/saved-chat controls. No GPU memory, hardware FPS or deterministic obsolete-callback race claim.' }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  if (page) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  await writeFile(join(output, 'failure.json'), JSON.stringify({ checks, errors, message: sanitize(String(error)) }, null, 2))
  throw new Error(sanitize(String(error)))
} finally {
  clearTimeout(startupTimer)
  for (const fixture of mediaFixtures) {
    await fixture.evaluate(({ root }) => root.remove()).catch(() => {})
    await fixture.dispose().catch(() => {})
  }
  await restoreSettings?.().catch(error => console.error(sanitize(error.message)))
  await browser?.close()
  host.kill()
  await hostClosed
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
}
