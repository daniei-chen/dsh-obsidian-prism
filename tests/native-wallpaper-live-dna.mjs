/** Installed synthetic H.264/WebCodecs palette recovery. No Wallpaper Engine/WGC capture.
 * Run through native-browser-isolated.mjs --live-dna with a stopped .artifacts profile.
 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT
const ffmpeg = resolve(process.env.PRISM_LIVE_DNA_FFMPEG ?? '.artifacts/ffmpeg-build-20261211/ffmpeg.exe')
const mkFrame = color => execFileSync(ffmpeg, [
  '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=' + color + ':s=320x180:r=12',
  '-frames:v', '1', '-c:v', 'libx264', '-profile:v', 'baseline', '-tune', 'zerolatency', '-f', 'h264', 'pipe:1',
], { windowsHide: true })
const black = mkFrame('black'), green = mkFrame('0x30bd61'), blue = mkFrame('0x2233ef')
const require = createRequire(import.meta.url)
const { wsServer } = createRequire(require.resolve('playwright'))('playwright-core/lib/utilsBundle')
const server = new wsServer({ host: '127.0.0.1', port: 0 })
await once(server, 'listening')
const token = randomBytes(24).toString('hex')
const descriptor = { id: randomBytes(16).toString('hex'), token, port: server.address().port, fps: 12, workshopId: '8147381', switchSeq: 1 }
let clock = 0
let seq = 1
let phase = black
let streaming = false
function status(socket) {
  socket.send(JSON.stringify({ type: 'scene_state', status: 'streaming', switchSeq: seq, workshopId: seq === 1 ? '8147381' : '8147382' }))
}
server.on('connection', (socket, request) => {
  if (request.url !== '/stream?token=' + token) return socket.close()
  status(socket)
})
const interval = setInterval(() => {
  if (!streaming) return
  const header = Buffer.alloc(10)
  header[0] = 1; header[1] = 1
  header.writeUInt16LE(320, 2); header.writeUInt16LE(180, 4); header.writeUInt32LE(clock += 90, 6)
  for (const socket of server.clients) if (socket.readyState === 1) socket.send(Buffer.concat([header, phase]))
}, 100)
const preview = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64')
const initial = {
  ok: true, enabled: true, source: 'local', mediaPath: 'synthetic-cover.png', mediaType: 'image',
  opacity: 0.6, blurPx: 0, pauseOnBlur: false, revision: 'isolated-live-dna',
  steamSceneId: descriptor.workshopId, liveScene: descriptor, mediaRecipes: { 'steam:8147381': { customized: true } },
}
let browser
const checks = [], evidence = {}, errors = []
try {
  browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const target = new URL(route.request().url())
    if (/\/api\/session\/prompt(?:\/|$)/.test(target.pathname)
      || target.origin !== url.origin && !['about:', 'data:', 'blob:'].includes(target.protocol)) return route.abort()
    return route.continue()
  })
  await page.route('**/prism-api/wallpaper/media?*', route => route.fulfill({ contentType: 'image/png', body: preview }))
  await page.route('**/prism-api/wallpaper/rpc', route => {
    const { action } = route.request().postDataJSON()
    if (action === 'get-config') return route.fulfill({ json: initial })
    if (action === 'live-scene-viewer') return route.fulfill({ json: { ok: true } })
    return route.continue()
  })
  await page.goto(url.href)
  await page.locator('[data-sidebar-root]').waitFor()
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', { detail })), initial)
  const layer = page.locator('#ag-prism-wallpaper-root .ag-prism-wp-live-layer')
  await layer.waitFor({ state: 'attached', timeout: 12000 })
  streaming = true
  await page.locator('[data-prism-live-frame="worker"]').waitFor({ timeout: 10000 })
  const snapshot = () => page.evaluate(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root')
    return { curator: JSON.parse(root.dataset.prismWallpaperCurator), palette: JSON.parse(root.dataset.prismWallpaperPalette) }
  })
  const first = await snapshot()
  assert.equal(first.curator.mediaKey, 'steam:8147381')
  assert.equal(first.curator.customized, true)
  assert.ok(first.palette[0].every(value => value < 45), JSON.stringify(first.palette))
  phase = green
  await page.waitForFunction(() => {
    const rgb = JSON.parse(document.querySelector('#ag-prism-wallpaper-root').dataset.prismWallpaperPalette)[0]
    return rgb[1] > 130 && rgb[0] < 110 && rgb[2] < 130
  })
  const recovered = await snapshot()
  evidence.first = { swatch: first.palette[0], key: first.curator.mediaKey }
  evidence.recovered = recovered.palette[0]
  checks.push('Installed Worker decodes a black first frame then recovers the live optical palette from the color stream')
  await page.evaluate(() => { window.fixtureCanvas = document.querySelector('.ag-prism-wp-live-layer canvas') })
  streaming = false
  seq = 2
  phase = blue
  const next = { ...initial, revision: 'isolated-live-dna-switch', steamSceneId: '8147382',
    liveScene: { ...descriptor, workshopId: '8147382', switchSeq: 2 }, mediaRecipes: {} }
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', { detail })), next)
  const pending = await snapshot()
  assert.equal(pending.curator.mediaKey, 'steam:8147382')
  assert.notDeepEqual(pending.palette, recovered.palette)
  for (const socket of server.clients) if (socket.readyState === 1) status(socket)
  streaming = true
  await page.waitForFunction(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root')
    const rgb = JSON.parse(root.dataset.prismWallpaperPalette)[0]
    return root.querySelector('[data-prism-live-frame="worker"]') && rgb[2] > 175 && rgb[0] < 95 && rgb[1] < 100
  })
  const switched = await snapshot()
  const sameCanvas = await page.evaluate(() => window.fixtureCanvas === document.querySelector('.ag-prism-wp-live-layer canvas'))
  assert.equal(sameCanvas, true)
  assert.equal(switched.curator.customized, false)
  evidence.switched = { key: switched.curator.mediaKey, swatch: switched.palette[0], sameCanvas }
  checks.push('Hot switching clears the old palette and applies new scene pixels on the same decoder canvas')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', { detail: { enabled: false, liveScene: null } })))
  await page.locator('#ag-prism-wallpaper-root').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-wp-live'))
  assert.deepEqual(errors, [])
  checks.push('Disabling releases the live renderer and its styling')
} catch (error) {
  errors.push(String(error.message).replaceAll(token, '[redacted]'))
  throw new Error(errors.at(-1))
} finally {
  clearInterval(interval)
  await browser?.close()
  for (const socket of server.clients) socket.terminate()
  await new Promise(resolveClose => server.close(resolveClose))
  await writeFile(join(output, 'live-dna.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
}
const smoke = spawnSync(process.execPath, ['tests/native-browser.mjs'], {
  env: process.env, windowsHide: true, stdio: 'inherit', timeout: 45000,
})
assert.equal(smoke.status, 0)
