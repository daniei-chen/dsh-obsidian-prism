/** Installed beta settings, real local media, and peer-window runtime synchronization. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-services')
const scratch = resolve(process.env.PRISM_TEST_TMP ?? join(process.cwd(), '..', '.dsh-prism-test-temp'))
for (let parent = scratch; ; parent = dirname(parent)) {
  assert.equal(existsSync(join(parent, '.git')), false, 'media fixtures must stay outside source checkouts')
  if (dirname(parent) === parent) break
}
await mkdir(scratch, { recursive: true }); await mkdir(output, { recursive: true })
const fixtures = await mkdtemp(join(scratch, 'native-media-'))
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
page.setDefaultTimeout(15000)
const checks = [], errors = [], evidence = {}, suggestions = []
context.on('page', p => p.on('pageerror', error => errors.push(error.message)))
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
async function settings() {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="beta"]').click()
}
async function closeSettings() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function save(area, field, action) {
  const receipt = page.waitForResponse(r => r.url().endsWith(`/prism-api/${area}/rpc`) && r.request().postData()?.includes(`"${field}"`))
  await action()
  const response = await receipt, body = await response.json()
  assert.equal(response.status(), 200); assert.equal(body.ok, true, body.error)
  return body
}
async function path(value) {
  await settings()
  await dialog.getByPlaceholder('本地图片或视频路径', { exact: true }).fill(value)
  return save('wallpaper', 'mediaPath', () => dialog.locator('[data-prism-wallpaper-apply]').click())
}
async function toggleTheme() {
  await settings()
  const header = dialog.locator('[data-prism-settings-section]').getByRole('button', { name: '已开启', exact: true })
  const receipt = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('"enabled"'))
  await header.click(); assert.equal((await receipt).status(), 200)
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-style'))
  assert.equal(await page.locator('#ag-prism-wallpaper-root').count(), 0)
  const enabled = page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('"enabled"'))
  await dialog.getByRole('button', { name: '已关闭', exact: true }).click(); assert.equal((await enabled).status(), 200)
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-ag-cs-style'))
  await closeSettings()
}
try {
  await context.route('**/prism-api/suggester/rpc', async route => {
    const body = route.request().postDataJSON()
    if (body.action !== 'suggest') return route.continue()
    suggestions.push(body)
    await route.fulfill({ json: { ok: true, suggestion: '请继续核实上一条结果中的边界条件。' } })
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540
    const c = canvas.getContext('2d'); c.fillStyle = '#5ec89d'; c.fillRect(0, 0, 960, 540)
    c.fillStyle = '#688dec'; c.fillRect(480, 0, 480, 540)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const imagePath = join(fixtures, 'synthetic-bands.png')
  await writeFile(imagePath, Buffer.from(image, 'base64'))
  await path(imagePath)
  const overlay = dialog.getByRole('slider', { name: '对话遮罩', exact: true })
  await save('wallpaper', 'convOverlay', () => overlay.press('End'))
  if (await dialog.locator('[data-prism-wallpaper-opt="true"]').getAttribute('aria-pressed') !== 'true') {
    await save('wallpaper', 'enabled', () => dialog.locator('[data-prism-wallpaper-opt="true"]').click())
  }
  for (const [label, key, press] of [['壁纸透明度', 'opacity', 'End'], ['高斯模糊 (px)', 'blurPx', 'Home'], ['深色遮罩浓度', 'dimOverlay', 'Home']]) {
    const control = dialog.getByRole('slider', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')}`) })
    const target = key === 'opacity' ? '0.85' : '0'
    if (await control.inputValue() !== target) await save('wallpaper', key, () => control.press(press))
  }
  await closeSettings()
  const media = page.locator('#ag-prism-wallpaper-root img')
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960)
  evidence.image = await media.evaluate(element => ({ opacity: getComputedStyle(element).opacity,
    filter: getComputedStyle(element).filter, parent: element.parentElement.parentElement.hasAttribute('data-prism-conversation-surface') }))
  assert.deepEqual(evidence.image, { opacity: '0.85', filter: 'none', parent: true })
  assert.equal(await page.locator('html').evaluate(root => root.style.getPropertyValue('--ag-prism-wp-conv-scrim')), '100%')
  const scrim = await page.locator('[data-conversation-content]').first().evaluate(element => getComputedStyle(element).backgroundColor)
  assert.notEqual(scrim, 'rgba(0, 0, 0, 0)', 'the independent conversation scrim must paint above the wallpaper')
  await settings()
  await save('wallpaper', 'convOverlay', () => dialog.getByRole('button', { name: '跟随主题', exact: true }).click())
  await closeSettings()
  assert.equal(await page.locator('html').evaluate(root => root.style.getPropertyValue('--ag-prism-wp-conv-scrim')), '')
  await page.screenshot({ path: join(output, 'wallpaper-image.png') })
  await toggleTheme()
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960)
  checks.push('native wallpaper image is rendered in the real conversation layer, and survives reload and theme off/on')

  const peer = await context.newPage()
  await peer.goto(url, { waitUntil: 'domcontentloaded' })
  await peer.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960)
  await page.bringToFront(); await settings()
  await save('wallpaper', 'enabled', () => dialog.locator('[data-prism-wallpaper-opt="false"]').click())
  await peer.waitForFunction(() => !document.querySelector('#ag-prism-wallpaper-root'))
  checks.push('saving wallpaper in one window updates a peer whose settings panel has never been opened')
  await peer.close()

  const movie = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180
    const c = canvas.getContext('2d'), chunks = []
    const stream = canvas.captureStream(8)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    const stopped = new Promise(resolve => { recorder.onstop = resolve })
    recorder.start()
    for (let i = 0; i < 5; i++) {
      c.fillStyle = '#677ce5'; c.fillRect(0, 0, 320, 180)
      c.fillStyle = '#7cd8c4'; c.fillRect(i * 50, 0, 40, 180)
      await new Promise(resolve => setTimeout(resolve, 140))
    }
    recorder.stop(); await stopped; stream.getTracks().forEach(track => track.stop())
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })
  const videoPath = join(fixtures, 'synthetic-loop.webm')
  await writeFile(videoPath, Buffer.from(movie, 'base64'))
  await path(videoPath)
  await save('wallpaper', 'enabled', () => dialog.locator('[data-prism-wallpaper-opt="true"]').click())
  await closeSettings()
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.readyState >= 2)
  const video = await page.locator('#ag-prism-wallpaper-root video').elementHandle()
  await settings()
  await save('wallpaper', 'opacity', () => dialog.getByRole('slider', { name: /^壁纸透明度/ }).press('Home'))
  await save('wallpaper', 'fit', () => dialog.getByRole('combobox', { name: '填充适配模式', exact: true }).selectOption('contain'))
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').evaluate((element, original) => element === original, video), true)
  assert.equal(await video.evaluate(element => getComputedStyle(element).opacity), '0.05')
  assert.equal(await video.evaluate(element => getComputedStyle(element).objectFit), 'contain')
  await closeSettings()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false })
    window.dispatchEvent(new Event('blur'))
  })
  assert.equal(await video.evaluate(element => element.paused), true)
  await page.evaluate(() => { delete document.hasFocus; window.dispatchEvent(new Event('focus')) })
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === false)
  await toggleTheme()
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.readyState >= 2)
  checks.push('actual WebM wallpaper streams and loops; presentation edits retain its decoder, blur/focus pauses and resumes, and theme re-enable restores it')
  await settings()
  await save('wallpaper', 'enabled', () => dialog.locator('[data-prism-wallpaper-opt="false"]').click())

  await save('suggester', 'enabled', () => dialog.locator('[data-prism-suggester-opt="true"]').click())
  await closeSettings()
  await page.getByTestId('prism-ghost-overlay').waitFor({ state: 'visible' })
  assert.ok(suggestions.length > 0)
  assert.ok(suggestions.at(-1).sessionId.startsWith('session-'))
  assert.ok(suggestions.at(-1).turns.some(turn => turn.role === 'assistant'))
  await settings(); await dialog.locator('[data-prism-tab="config"]').click()
  const configDraft = dialog.locator('textarea')
  await configDraft.fill('{"keep":"my settings draft"}'); await configDraft.press('Tab')
  assert.equal(await configDraft.inputValue(), '{"keep":"my settings draft"}')
  assert.equal(await page.locator('[data-composer-input]').textContent(), '')
  await closeSettings()
  await page.getByTestId('prism-ghost-accept-btn').click()
  const composer = page.locator('[data-composer-input][contenteditable="true"]')
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent === '请继续核实上一条结果中的边界条件。')
  await composer.fill('')
  await toggleTheme()
  await page.getByTestId('prism-ghost-overlay').waitFor({ state: 'visible' })
  await settings(); await save('suggester', 'enabled', () => dialog.locator('[data-prism-suggester-opt="false"]').click())
  await closeSettings()
  assert.equal(await page.getByTestId('prism-ghost-overlay').count(), 0)
  checks.push('native active-session predictions collect the visible assistant response, preserve an open settings JSON draft, apply through Lexical, survive re-enable, and disappear on disable')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-services.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, evidence, errors, message: error.message }, null, 2)); throw error
} finally { await browser.close() }
