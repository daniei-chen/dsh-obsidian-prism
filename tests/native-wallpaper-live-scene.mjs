/** Installed Wallpaper Engine scene acceptance on an isolated Harness Host. */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { cp, mkdir, readFile, readdir, realpath, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { chromium } from 'playwright'

const exec = promisify(execFile)
assert.equal(process.env.PRISM_ALLOW_VISIBLE_SCENE_TEST, '1',
  'This interactive test opens and closes visible Wallpaper Engine previews. Use the headless scene tests for routine verification.')
const artifacts = await realpath('.artifacts')
const confined = async value => {
  const target = await realpath(resolve(value))
  const suffix = relative(artifacts, target)
  assert.ok(suffix && suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix))
  return target
}
const profile = await confined(process.env.PRISM_WALLPAPER_TEST_HOME)
const engine = await confined(process.env.PRISM_WALLPAPER_ENGINE)
const bridge = await confined(process.env.PRISM_WALLPAPER_SCENE_BRIDGE)
const ffmpeg = process.env.PRISM_WALLPAPER_FFMPEG ? await confined(process.env.PRISM_WALLPAPER_FFMPEG) : undefined
const outputName = process.argv[2]
assert.match(outputName, /^[a-z0-9][a-z0-9-]+$/i)
await mkdir(join(artifacts, outputName))
const output = await confined(join(artifacts, outputName))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const patch = await readFile(join(profile, 'profiles/web/cordis.patch.yml'), 'utf8')
const providers = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providers.length && providers.every(url => url.origin === 'http://127.0.0.1:5192'))
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = await confined(join(profile, 'profiles/web/node_modules', manifest.name, 'lib'))
const installedFiles = []
for (const file of (await readdir('lib')).filter(file => file.endsWith('.js')).sort()) {
  const built = await readFile(join('lib', file))
  assert.deepEqual(await readFile(join(installed, file)), built, file)
  installedFiles.push({ file: 'lib/' + file, bytes: built.length, sha256: digest(built) })
}
const processes = async () => (await exec('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true })).stdout
assert.doesNotMatch(await processes(), /^"(wallpaper(?:32|64)?|ui32|obsidian-prism-wgc-bridge)\.exe",/mi)
const workshop = join(output, 'steamapps', 'workshop', 'content', '431960')
await mkdir(workshop, { recursive: true })
await cp(join(engine, '..', 'projects', 'defaultprojects', 'deep_space'), join(workshop, '31010'), { recursive: true })
const projectFile = join(workshop, '31010', 'project.json')
const project = JSON.parse(await readFile(projectFile, 'utf8'))
Object.assign(project.general.properties, {
  showControls: { type: 'bool', text: '显示调试参数', value: false, order: 10 },
  glow: { type: 'slider', text: '亮度', value: 25, min: 0, max: 100, step: 5, order: 11,
    condition: 'showControls.value == true' },
  layerTexture: { type: 'scenetexture', text: '场景纹理', value: '', order: 12 },
  assetFolder: { type: 'directory', text: '素材目录', value: '', order: 13 },
})
await writeFile(projectFile, JSON.stringify(project))
await cp(join(workshop, '31010'), join(workshop, '31011'), { recursive: true })
const secondProject = join(workshop, '31011', 'project.json')
await writeFile(secondProject, JSON.stringify({ ...project, title: 'Deep Space · alternate angle' }))
const secondScene = join(workshop, '31011', 'scene.json')
const secondSceneData = JSON.parse(await readFile(secondScene, 'utf8'))
secondSceneData.objects[1].angles = '0.000 0.000 2.000'
await writeFile(secondScene, JSON.stringify(secondSceneData))
const isolatedEnv = {}
for (const key of ['APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']) {
  isolatedEnv[key] = join(output, key)
  await mkdir(isolatedEnv[key])
}
const config = join(profile, 'ui-prism-wallpaper.json')
const wePreferences = join(engine, '..', 'config.json')
const originalWePreferences = await readFile(wePreferences)
const previous = await readFile(config).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
const checks = [], errors = [], evidence = { installedFiles }
let host, browser, page, timer, logs = '', sceneToken = ''
const redact = value => {
  const sanitized = String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
    .replace(/(http:\/\/127\.0\.0\.1:5195\/)[^\s\x1b"']+/g, '$1[redacted]')
  return sceneToken ? sanitized.replaceAll(sceneToken, '[redacted]') : sanitized
}
const rpc = (action, params = {}) => page.evaluate(async ({ action, params }) => {
  const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
  const response = await fetch('/prism-api/wallpaper/rpc', {
    method: 'POST', headers: { 'x-prism-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ action, params }),
  })
  return response.json()
}, { action, params })
const receipt = async (action, operation) => {
  const waiting = page.waitForResponse(res => res.url().endsWith('/prism-api/wallpaper/rpc')
    && res.request().postDataJSON()?.action === action, { timeout: 32000 })
  const [response] = await Promise.all([waiting, operation()])
  const state = await response.json()
  assert.equal(state.ok, true, state.code ?? state.error)
  return state
}
async function openHost() {
  let boot = ''
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], {
    env: { ...process.env, ...isolatedEnv, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: profile,
      PRISM_WALLPAPER_SCENE_BRIDGE_SHA256: digest(await readFile(bridge)) },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const url = await new Promise((ready, reject) => {
    timer = setTimeout(() => reject(new Error('Isolated Harness startup timed out')), 30000)
    const receive = chunk => {
      logs += chunk
      boot += chunk
      const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (match) { clearTimeout(timer); ready(match[0]) }
    }
    host.stdout.on('data', receive)
    host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error('Harness exited with status ' + code)))
  })
  return url
}
async function closeHost() {
  clearTimeout(timer)
  if (host && host.exitCode === null) {
    const closed = once(host, 'exit')
    host.kill()
    await closed
  }
}
try {
  await writeFile(config, JSON.stringify({ enabled: false, source: 'builtin', pauseOnBlur: false, opacity: 0.85 }))
  const url = await openHost()
  browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'] })
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(() => {
    window.Worker = class extends window.Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', ({ data }) => {
          if (data?.type === 'mica') window.__prismSceneMica = (window.__prismSceneMica ?? 0) + 1
          if (data?.type !== 'first_frame' || !data.dnaRgba) return
          const pixels = new Uint32Array(data.dnaRgba)
          window.__prismSceneFrame = { width: data.width, height: data.height, colors: new Set(pixels).size }
        })
      }
    }
  })
  await page.route('**/api/session/prompt', route => route.abort())
  page.on('pageerror', error => errors.push(redact(error.message)))
  await page.goto(url)
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="beta"]').click()
  await dialog.locator('[data-prism-wallpaper-gallery-filter="steam"]').click()
  await dialog.getByRole('textbox', { name: 'Steam 创意工坊目录' }).fill(workshop)
  await receipt('authorize-steam', () => dialog.getByRole('button', { name: '连接目录', exact: true }).click())
  await receipt('scan-steam', () => dialog.getByRole('button', { name: '扫描壁纸', exact: true }).click())
  const selected = await receipt('select-steam', () => dialog.locator('[data-prism-wallpaper-gallery-card="steam-31010"]').click())
  assert.ok(selected.liveScene, 'Wallpaper Engine bridge did not start')
  sceneToken = selected.liveScene.token
  assert.deepEqual(Object.keys(selected.liveScene).sort(), ['fps', 'id', 'port', 'token'])
  const stage = page.locator('.ag-prism-wp-live-layer')
  await page.waitForFunction(() => document.querySelector('[data-prism-live-frame="worker"] canvas')?.style.opacity === '1')
  const dimensions = await page.evaluate(() => window.__prismSceneFrame)
  assert.ok(dimensions.width >= 320 && dimensions.height >= 180 && dimensions.colors > 50, JSON.stringify(dimensions))
  checks.push('Native gallery starts the real Wallpaper Engine scene and the upstream Worker paints a decoded frame')
  evidence.dimensions = dimensions
  evidence.decoder = await stage.getAttribute('data-prism-live-frame')
  const panel = dialog.locator('[data-prism-scene-properties]')
  const weFixture = JSON.parse((await readFile(wePreferences, 'utf8')).replace(/^\uFEFF/, ''))
  const currentUser = process.env.USERNAME || process.env.USER
  assert.ok(currentUser)
  weFixture[currentUser] = { ...weFixture[currentUser], wproperties: {
    ...weFixture[currentUser]?.wproperties,
    [projectFile]: { Monitor0: { showControls: { value: true }, glow: 85, schemecolor: '0.5 0.25 1' },
      Monitor1: { showControls: false, glow: 40 }, },
  } }
  const importFixture = JSON.stringify(weFixture, null, 2)
  await writeFile(wePreferences, importFixture)
  await panel.getByRole('button', { name: '场景参数', exact: true }).click()
  const enabled = panel.getByRole('checkbox', { name: '显示调试参数' })
  await enabled.waitFor()
  assert.equal(await panel.getByRole('slider', { name: /亮度/ }).count(), 0)
  const imported = await receipt('import-scene-properties', () => panel.getByRole('button', { name: '导入 Wallpaper Engine 参数' }).click())
  assert.equal(imported.applied, true)
  assert.equal(imported.values.glow, 85)
  assert.equal(imported.values.schemecolor, '#8040ff')
  assert.equal(await readFile(wePreferences, 'utf8'), importFixture)
  checks.push('The active preview imports the native user and monitor overrides without rewriting Wallpaper Engine settings')
  const gain = panel.getByRole('slider', { name: /亮度/ })
  await gain.fill('70')
  await panel.getByRole('textbox', { name: '场景纹理' }).fill('preview.jpg')
  await panel.getByRole('textbox', { name: '素材目录' }).fill('materials')
  const savedProperties = await receipt('set-scene-properties', () => panel.getByRole('button', { name: '应用', exact: true }).click())
  assert.equal(savedProperties.applied, true)
  assert.equal(savedProperties.values.glow, 70)
  assert.equal(savedProperties.values.layerTexture, 'preview.jpg')
  assert.equal(savedProperties.values.assetFolder, 'materials')
  assert.equal((await rpc('set-scene-properties', { id: '31010', values: { layerTexture: '../31011/preview.jpg' } })).code, 'invalid-scene-asset')
  assert.equal((await rpc('set-scene-properties', { id: '31010', values: { assetFolder: workshop } })).code, 'invalid-scene-asset')
  checks.push('Scene texture and folder values are resolved inside the selected Workshop item')
  assert.equal((await rpc('get-config')).steamSceneProperties, undefined)
  assert.equal((await rpc('set-scene-properties', { id: '31009', values: { glow: 80 } })).code, 'scene-not-selected')
  assert.equal((await rpc('set-scene-properties', { id: '31010', expectedRevision: 'stale', values: { glow: 80 } })).code, 'settings-conflict')
  checks.push('Scene controls evaluate upstream conditions, normalize a native slider, and apply properties to the owned preview')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root')
    return JSON.parse(root?.dataset.prismWallpaperLiving ?? '{}').micaMode === 'worker'
      && document.querySelector('[data-composer-card]')?.style.getPropertyValue('--ag-wp-mica-input').includes('gradient(')
  })
  checks.push('Actual Worker samples paint the native composer Mica texture')
  const { port, id } = selected.liveScene
  const observeStream = () => page.evaluate(({ port, token }) => new Promise((ready, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/stream?token=' + token)
    let frames = 0
    socket.onmessage = event => { if (typeof event.data !== 'string') frames++ }
    socket.onerror = () => reject(new Error('Could not open authenticated scene stream'))
    setTimeout(() => { socket.close(); ready(frames) }, 2300)
  }), { port, token: sceneToken })
  const captureRate = async (mode, expected) => {
    const applied = page.waitForResponse(res => {
      const request = res.request().postDataJSON()
      return res.url().endsWith('/prism-api/wallpaper/rpc') && request?.action === 'live-scene-viewer'
        && expected(request.params?.fps)
    })
    await page.emulateMedia({ reducedMotion: mode })
    assert.equal((await (await applied).json()).ok, true)
  }
  await captureRate('reduce', fps => fps === 0)
  // Drain packets already encoded before the Host applied the control command.
  await new Promise(ready => setTimeout(ready, 900))
  const pausedFrames = await observeStream()
  assert.ok(pausedFrames <= 1, 'Scene continued capturing under reduced motion: ' + pausedFrames)
  await captureRate('no-preference', fps => fps > 0)
  let resumedFrames = 0
  for (let attempt = 0; attempt < 4 && resumedFrames <= 5; attempt++) resumedFrames = await observeStream()
  assert.ok(resumedFrames > 5, 'Scene failed to resume: ' + resumedFrames)
  evidence.frames = { paused: pausedFrames, resumed: resumedFrames }
  checks.push('Reduced-motion pause and resume propagate from the installed renderer to the capture process')
  assert.equal((await rpc('live-scene-viewer', { sceneId: '0'.repeat(32), viewerId: 'wpv_other', fps: 0 })).ok, false)
  assert.equal((await rpc('live-scene-viewer', { sceneId: id, viewerId: 'wpv_other', fps: 100 })).ok, false)
  checks.push('The viewer operation rejects stale scene identifiers and unsupported capture rates')
  await page.screenshot({ path: join(output, 'prism-live-scene.png') })
  const savedSelection = await readFile(config)
  const persisted = JSON.parse(savedSelection)
  assert.equal(persisted.steamSceneId, '31010')
  assert.ok(!savedSelection.includes(sceneToken))
  assert.equal((await rpc('set-config', { enabled: false })).liveScene, null)
  for (let attempt = 0; attempt < 12; attempt++) {
    if (!/^"obsidian-prism-wgc-bridge\.exe",/mi.test(await processes())) break
    await new Promise(ready => setTimeout(ready, 350))
  }
  assert.doesNotMatch(await processes(), /^"obsidian-prism-wgc-bridge\.exe",/mi)
  checks.push('Disabling wallpaper clears the descriptor and releases the capture process')
  await page.close()
  await closeHost()
  await writeFile(config, savedSelection)
  const restartedUrl = await openHost()
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.route('**/api/session/prompt', route => route.abort())
  page.on('pageerror', error => errors.push(redact(error.message)))
  const recovered = page.waitForResponse(res => res.url().endsWith('/prism-api/wallpaper/rpc')
    && res.request().postDataJSON()?.action === 'restore-live-scene')
  await page.goto(restartedUrl)
  const restored = await (await recovered).json()
  assert.ok(restored.liveScene)
  assert.notEqual(restored.liveScene.id, id)
  assert.notEqual(restored.liveScene.token, sceneToken)
  sceneToken = restored.liveScene.token
  await page.locator('[data-prism-live-frame="worker"]').waitFor()
  const restoredProperties = await rpc('get-scene-properties', { id: '31010' })
  assert.equal(restoredProperties.values.glow, 70)
  const normalized = await rpc('set-scene-properties', {
    id: '31010', expectedRevision: restoredProperties.revision, values: { glow: 200, unknown: 'ignored' },
  })
  assert.equal(normalized.values.glow, 100)
  assert.equal(normalized.values.unknown, undefined)
  const reset = await rpc('reset-scene-properties', { id: '31010', expectedRevision: normalized.revision })
  assert.equal(reset.applied, true)
  assert.equal(reset.values.glow, 25)
  assert.equal(reset.values.showControls, false)
  evidence.coldRestart = { savedWorkshopId: persisted.steamSceneId, rolledCredential: true, workerRendered: true }
  evidence.properties = { saved: 70, clamped: 100, reset: 25, applied: true }
  checks.push('A cold Harness restart restores the authorized scene with a fresh stream credential and Worker frame')
  checks.push('Scene properties persist across a cold restart and reset to the project defaults')
  await page.locator('.ag-prism-wp-live-layer canvas').evaluate(canvas => { window.__originalSceneCanvas = canvas })
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  const restartedDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await restartedDialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await restartedDialog.locator('[data-prism-tab="beta"]').click()
  await restartedDialog.locator('[data-prism-wallpaper-gallery-filter="steam"]').click()
  await receipt('scan-steam', () => restartedDialog.getByRole('button', { name: '扫描壁纸', exact: true }).click())
  const switched = await receipt('select-steam', () => restartedDialog.locator('[data-prism-wallpaper-gallery-card="steam-31011"]').click())
  assert.ok(switched.liveScene)
  assert.equal(switched.liveScene.id, restored.liveScene.id, 'Expected an in-place bridge rebind')
  assert.equal(switched.liveScene.switchSeq, 1)
  assert.equal(switched.liveScene.workshopId, '31011')
  await page.waitForFunction(() => document.querySelector('[data-prism-live-frame="worker"] canvas') === window.__originalSceneCanvas)
  evidence.warmSwitch = { sequence: switched.liveScene.switchSeq, sameDecoderCanvas: true, sameBridgeSession: true }
  checks.push('Selecting another Workshop scene rebinds the capture bridge and reveals a new frame in the same Worker canvas')
  if (ffmpeg) {
    const currentProperties = restartedDialog.locator('[data-prism-scene-properties]')
    await currentProperties.getByRole('button', { name: '场景参数', exact: true }).click()
    const bake = currentProperties.getByRole('button', { name: '录制 15 秒并用作壁纸', exact: true })
    const done = page.waitForResponse(response => response.url().endsWith('/prism-api/wallpaper/rpc')
      && response.request().postDataJSON()?.action === 'bake-scene')
    await bake.click()
    const progress = currentProperties.getByRole('progressbar')
    await progress.waitFor()
    await Promise.race([
      page.waitForFunction(() => (document.querySelector('[data-prism-scene-properties] progress')?.value ?? 0) >= 10),
      done.then(async response => {
        const state = await response.json()
        throw new Error('Recorder finished before progress was observed (' + (state.code ?? state.ok) + ')')
      }),
    ])
    const percent = Number(await progress.getAttribute('value'))
    assert.ok(percent >= 10 && percent < 100)
    const cancel = await receipt('cancel-scene-bake', () => currentProperties.getByRole('button', { name: '取消录制', exact: true }).click())
    assert.equal(cancel.ok, true)
    assert.equal((await (await done).json()).cancelled, true)
    assert.equal((await rpc('get-config')).liveScene.id, switched.liveScene.id)
    await progress.waitFor({ state: 'hidden' })
    evidence.recordingProgress = { percent, cancelled: true, keptLiveScene: true }
    checks.push('Recorder progress follows actual encoder messages and cancelling keeps the live scene')
    const baked = await receipt('bake-scene', () => bake.click())
    assert.equal(baked.baked, true)
    assert.equal(baked.mediaType, 'video')
    assert.equal(baked.steamSceneId, '31011')
    assert.equal(baked.liveScene, null)
    const recorded = await confined(baked.mediaPath)
    assert.equal(relative(join(profile, 'prism-wallpaper', 'rendered-cache'), recorded).split(sep).length, 1)
    const ffprobe = join(ffmpeg, '..', 'ffprobe.exe')
    const probe = JSON.parse((await exec(ffprobe, ['-v', 'error', '-of', 'json', '-show_streams', recorded], { windowsHide: true })).stdout)
    const video = probe.streams.find(stream => stream.codec_type === 'video')
    assert.equal(video.codec_name, 'h264')
    assert.equal(video.avg_frame_rate, '60/1')
    assert.equal(Number(video.duration), 15)
    await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.readyState >= 2)
    evidence.bake = { seconds: Number(video.duration), frames: Number(video.nb_frames), codec: video.codec_name, nativeVideoReady: true }
    checks.push('The gallery records a real 60 fps H.264 loop and applies it as a decoded native video')
    const cachedPanel = restartedDialog.locator('[data-prism-scene-properties]')
    const replayed = await receipt('switch-scene-mode', () => cachedPanel.getByRole('button', {
      name: '切回实时场景', exact: true,
    }).click())
    assert.ok(replayed.liveScene)
    assert.equal(replayed.steamSceneId, baked.steamSceneId)
    assert.equal(replayed.mediaType, 'image')
    sceneToken = replayed.liveScene.token
    checks.push('The baked wallpaper retains its Workshop scene and switches back through the native gallery')
    const cached = await receipt('bake-scene', () => cachedPanel.getByRole('button', {
      name: '录制 15 秒并用作壁纸', exact: true,
    }).click())
    assert.equal(cached.cached, true)
    assert.equal(cached.mediaPath, baked.mediaPath)
    assert.equal(cached.liveScene, null)
    checks.push('Recording the same scene and properties reuses the validated cached MP4')
    const resumed = await receipt('select-steam', () => restartedDialog.locator('[data-prism-wallpaper-gallery-card="steam-31010"]').click())
    assert.ok(resumed.liveScene)
    sceneToken = resumed.liveScene.token
    await page.locator('[data-prism-live-frame="worker"]').waitFor()
    const cache = join(profile, 'prism-wallpaper', 'rendered-cache')
    const before = (await readdir(cache)).sort()
    const interrupted = rpc('bake-scene', { id: '31010', durationSec: 15 })
    let writing = false
    for (let attempt = 0; attempt < 40 && !writing; attempt++) {
      writing = (await readdir(cache)).some(file => /\.part\.\d+\.mp4$/.test(file))
      if (!writing) await new Promise(resolve => setTimeout(resolve, 150))
    }
    assert.ok(writing, 'Wait for an actual recorder to begin before interrupting it')
    const switchedToBuiltin = await rpc('set-config', { source: 'builtin', builtinId: 'daylight-blinds', enabled: true, mediaPath: '' })
    assert.equal(switchedToBuiltin.source, 'builtin')
    assert.equal((await interrupted).ok, false)
    for (let attempt = 0; attempt < 20; attempt++) {
      if ((await readdir(cache)).length === before.length) break
      await new Promise(resolve => setTimeout(resolve, 150))
    }
    assert.deepEqual((await readdir(cache)).sort(), before)
    assert.equal((await rpc('get-config')).source, 'builtin')
    assert.doesNotMatch(await processes(), /^"obsidian-prism-wgc-bridge\.exe",/mi)
    checks.push('Switching during real capture cancels the recorder and preserves the newer artwork')
  }
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(redact(error.message))
  evidence.runtime = await page?.evaluate(() => ({
    micaFrames: window.__prismSceneMica ?? 0,
    tag: document.documentElement.getAttribute('data-ag-wp-mica'),
    motion: document.documentElement.getAttribute('data-ag-cs-motion'),
    perf: document.documentElement.getAttribute('data-ag-cs-perf-mode'),
    focus: document.hasFocus(),
    living: JSON.parse(document.querySelector('#ag-prism-wallpaper-root')?.dataset.prismWallpaperLiving ?? '{}'),
    textures: [...document.querySelectorAll('[style*="--ag-wp-mica"]')].length,
  })).catch(() => undefined)
  await page?.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw new Error(redact(error.stack))
} finally {
  if (page && !page.isClosed()) await rpc('set-config', { enabled: false }).catch(() => {})
  await browser?.close()
  await closeHost()
  if (previous) await writeFile(config, previous)
  else await unlink(config).catch(error => { if (error.code !== 'ENOENT') throw error })
  await writeFile(wePreferences, originalWePreferences)
  await writeFile(join(output, 'host.log'), redact(logs))
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, errors, evidence }, null, 2) + '\n')
}
console.log({ checks, errors, dimensions: evidence.dimensions, frames: evidence.frames })
