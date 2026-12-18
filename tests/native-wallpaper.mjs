/** Installed upstream gallery/HUD acceptance. Owns only the isolated Host on 5195. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, writeFile, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { chromium } from 'playwright'
import { deflateSync } from 'node:zlib'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const boundary = await realpath(resolve('.artifacts'))
function confined(value) {
  const target = resolve(value), suffix = relative(boundary, target)
  assert.ok(suffix && !isAbsolute(suffix) && !suffix.startsWith('..'), 'Use an isolated profile/output inside .artifacts')
  return target
}
assert.ok(process.env.PRISM_WALLPAPER_TEST_HOME, 'Supply a stopped synthetic profile; never use the daily application')
const home = await realpath(confined(process.env.PRISM_WALLPAPER_TEST_HOME)); confined(home)
const output = confined(process.env.PRISM_WALLPAPER_OUTPUT ?? '.artifacts/native-wallpaper')
await mkdir(output, { recursive: true })
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const files = (await readdir('lib')).filter(file => file.endsWith('.js')).sort()
for (const file of files) assert.deepEqual(await readFile(join(installed, 'lib', file)), await readFile(join('lib', file)), `Install current build: ${file}`)
const scratch = resolve(process.env.PRISM_TEST_TMP ?? '../.dsh-prism-test-temp')
for (let parent = scratch; ; parent = dirname(parent)) {
  assert.equal(existsSync(join(parent, '.git')), false, 'Media fixtures must stay outside source checkouts')
  if (dirname(parent) === parent) break
}
await mkdir(scratch, { recursive: true })
const mediaDirectory = await mkdtemp(join(scratch, 'native-wallpaper-'))
const configPath = join(home, 'ui-prism-wallpaper.json')
const original = existsSync(configPath) ? await readFile(configPath) : undefined
const checks = [], errors = [], evidence = { installedFiles: files.length, consoleErrors: [] }
const checkSharedSize = process.argv.includes('--shared-size')
const checkInactiveSlot = process.argv.includes('--inactive-slot')
const opacityDragOnly = process.argv.includes('--opacity-drag')
const opticsDragOnly = process.argv.includes('--optics-drag')
const runtimeStatusOnly = process.argv.includes('--runtime-status-only')
if (opticsDragOnly) assert.ok(!opacityDragOnly && !checkInactiveSlot && !checkSharedSize, 'Run --optics-drag separately')
const sanitize = value => String(value).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
let host, browser, page, peer, fallbackPage, timer, initialThemePreference, logs = ''

async function startHost() {
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return await new Promise((resolveHost, reject) => {
    let boot = ''
    timer = setTimeout(() => reject(new Error('Native wallpaper Host startup timed out')), 30_000)
    const receive = chunk => {
      logs += chunk.toString(); boot += chunk.toString()
      const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (match) { clearTimeout(timer); resolveHost(match[0]) }
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Native wallpaper Host exited before ready (${code})`)))
  })
}

async function rpc(action, params = {}, target = page) {
  return await target.evaluate(async ({ action, params }) => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    const response = await fetch('/prism-api/wallpaper/rpc', { method: 'POST', headers: { 'x-prism-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ action, params }) })
    return await response.json()
  }, { action, params })
}

async function settings() {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible() && page.viewportSize().width < 600) {
    await page.locator('[data-sidebar-opener]').click()
    await page.getByRole('button', { name: '账号菜单', exact: true }).waitFor({ state: 'visible' })
  }
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="beta"]').click()
  await dialog.locator('[data-prism-wallpaper-gallery]').waitFor()
  const quickTune = dialog.locator('[data-prism-wallpaper-quick-tune]')
  if (await quickTune.count() && !evidence.selectionSummary) {
    const writes = []
    const record = request => {
      if (!request.url().endsWith('/prism-api/wallpaper/rpc')) return
      const action = request.postDataJSON()?.action
      if (action && !action.startsWith('get-')) writes.push(action)
    }
    page.on('request', record)
    const previousViewport = page.viewportSize()
    try {
      assert.equal(await quickTune.evaluate(node => node.open), false)
      const name = dialog.locator('[data-prism-wallpaper-summary-name]')
      await name.waitFor()
      const selection = await rpc('get-config')
      if (selection.mediaPath && selection.source !== 'builtin' && !selection.steamSceneId && !selection.steamArtworkId) {
        await page.waitForFunction(expected => document.querySelector('[data-prism-wallpaper-summary-name]')?.textContent === expected, basename(selection.mediaPath))
      }
      const fold = quickTune.locator('summary')
      await fold.focus()
      await page.keyboard.press('Enter')
      assert.equal(await quickTune.evaluate(node => node.open), true)
      await page.keyboard.press('Space')
      assert.equal(await quickTune.evaluate(node => node.open), false)
      await page.setViewportSize({ width:390, height:844 })
      const summary = dialog.locator('[data-prism-wallpaper-summary]')
      await summary.scrollIntoViewIfNeeded()
      const bounds = await summary.boundingBox()
      assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= 391)
      assert.equal(writes.length, 0)
      evidence.selectionSummary = { confirmedName:await name.textContent(), collapsedByDefault:true,
        trustedKeyboardToggle:true, writesOnToggle:0, narrowBounds:{ width:bounds.width, left:bounds.x } }
      await page.screenshot({path:join(output,'wallpaper-summary-390.png')})
      checks.push('saved artwork summary and localized Quick Tune are collapsed by default, support trusted keyboard toggles without writes, and fit 390px')
    } finally {
      page.off('request', record)
      if (previousViewport) await page.setViewportSize(previousViewport)
    }
  }
  if (await quickTune.count() && !await quickTune.evaluate(node => node.open)) await quickTune.locator('summary').click()
  return dialog
}

async function setHomeLayout(value) {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="all"]').click()
  const control = dialog.locator(`[data-prism-setting="homeLayout"][data-prism-setting-value="${value}"]`)
  await control.waitFor({ state: 'visible' })
  if (await control.getAttribute('aria-pressed') !== 'true') {
    const receipt = page.waitForResponse(response =>
      response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('"homeLayout"'))
    await control.click()
    assert.equal((await receipt).status(), 200)
  }
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}

async function save(action, operate) {
  const receipt = page.waitForResponse(response => response.url().endsWith('/prism-api/wallpaper/rpc') && response.request().postDataJSON()?.action === action)
  const [response] = await Promise.all([receipt, operate()])
  const result = await response.json()
  assert.equal(result.ok, true, JSON.stringify(result))
  return result
}
const card = id => page.locator(`[data-prism-wallpaper-gallery-card="${id}"]`)
const hud = id => page.getByTestId(`prism-wp-hud-${id}`)

async function checkOpacityDrag(dialog, initial) {
  assert.equal(initial.enabled, true)
  const slider = dialog.getByRole('slider', { name: /^壁纸透明度/ })
  await slider.scrollIntoViewIfNeeded()
  const start = await slider.evaluate(input => ({ value: input.valueAsNumber, min: Number(input.min), max: Number(input.max) }))
  assert.equal(start.value, initial.opacity)
  const box = await slider.boundingBox()
  assert.ok(box)
  const move = fraction => page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2, { steps: 4 })
  // The decoded image can be hidden behind the WebGL stage. Sample whichever layer is actually painted.
  const painted = async expected => {
    const sample = await page.waitForFunction(value => {
      const root = document.querySelector('#ag-prism-wallpaper-root')
      const image = root?.querySelector('img.ag-prism-wallpaper-media')
      if (!image?.complete || !image.naturalWidth || document.documentElement.dataset.agPrismWallpaper !== 'on') return false
      const layer = [root.querySelector('.ag-prism-wp-webgl'), image].find(node => {
        if (!node?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0
          && rect.left < innerWidth && rect.top < innerHeight
      })
      if (!layer) return false
      const opacity = Number(getComputedStyle(layer).opacity)
      return Math.abs(opacity - value) < 0.001 && { layer: layer.tagName, opacity }
    }, expected)
    try { return await sample.jsonValue() } finally { await sample.dispose() }
  }
  const previews = [], writes = []
  const record = request => {
    if (!request.url().endsWith('/prism-api/wallpaper/rpc')) return
    const body = request.postDataJSON()
    if (body?.action === 'set-config') writes.push(body.params?.opacity)
  }
  await painted(start.value)
  page.on('request', record)
  let held = false
  try {
    await move((start.value - start.min) / (start.max - start.min))
    await page.mouse.down()
    held = true
    let last = start.value
    for (const fraction of [0.6, 0.4, 0.2]) {
      await move(fraction)
      const value = Number(await slider.inputValue())
      assert.ok(value < last, `Dragging left must lower opacity from ${last}, got ${value}`)
      previews.push({ value, ...await painted(value) })
      assert.deepEqual(writes, [], 'Dragging must preview without saving intermediate values')
      last = value
    }
    const during = await rpc('get-config')
    assert.equal(during.revision, initial.revision)
    assert.equal(during.opacity, start.value)
    const writesDuringDrag = writes.length
    assert.equal(writesDuringDrag, 0)
    const saved = await save('set-config', async () => { await page.mouse.up(); held = false })
    assert.equal(saved.opacity, last)
    await slider.blur()
    await painted(last)
    await page.waitForTimeout(350) // Catch a second write from change, blur or a delayed commit.
    assert.equal((await rpc('get-config')).opacity, last)
    const releaseWrites = writes.slice(writesDuringDrag)
    assert.deepEqual(releaseWrites, [last])

    const restored = await save('set-config', () => slider.fill(String(start.value)))
    assert.equal(restored.opacity, start.value)
    assert.equal(restored.mediaPath, initial.mediaPath)
    await slider.blur()
    await painted(start.value)
    assert.equal(Number(await slider.inputValue()), start.value)
    const restoreWrites = writes.slice(writesDuringDrag + releaseWrites.length)
    assert.deepEqual(restoreWrites, [start.value], 'Restoring the fixture is a separate edit')
    evidence.opacityDrag = { initial: start.value, previews, writesDuringDrag, releaseWrites, restoreWrites, restored: restored.opacity }
    checks.push('installed opacity slider previews three visible changes without writes, saves once on release and restores the original opacity')
  } finally {
    page.off('request', record)
    if (held) await page.mouse.up().catch(() => {})
  }
}

async function checkOpticsDrag(dialog, initial) {
  assert.equal(initial.enabled, true)
  const writes = [], expectedWrites = [], gestures = []
  const record = request => {
    if (!request.url().endsWith('/prism-api/wallpaper/rpc')) return
    const body = request.postDataJSON()
    if (body?.action !== 'set-config') return
    const { expectedRevision, mutationId, ...patch } = body.params ?? {}
    writes.push(patch)
  }
  // Check the renderer, not just the range's local draft. The conversation scrim lives on html.
  const preview = async (field, value) => {
    const sample = await page.waitForFunction(({ field, value }) => {
      const root = document.querySelector('#ag-prism-wallpaper-root')
      const html = document.documentElement
      if (!root || html.dataset.agPrismWallpaper !== 'on') return false
      const [node, property, expected] = field === 'blurPx' ? [root, '--ag-wp-blur', value + 'px']
        : field === 'dimOverlay' ? [root, '--ag-wp-dim', String(value)]
          : [html, '--ag-prism-wp-conv-scrim', Math.round(value * 100) + '%']
      const rendered = getComputedStyle(node).getPropertyValue(property).trim()
      return rendered === expected && { value, rendered }
    }, { field, value })
    try { return await sample.jsonValue() } finally { await sample.dispose() }
  }
  let current = initial, release
  const gesture = async (field, selector, keyboard = false) => {
    const slider = dialog.locator('input[type="range"]' + selector)
    await slider.scrollIntoViewIfNeeded()
    const start = await slider.evaluate(input => ({ value: input.valueAsNumber, min: Number(input.min), max: Number(input.max) }))
    // Auto has no persisted numeric value; Chromium snaps the fallback to the range step.
    if (current[field] !== null) assert.equal(start.value, current[field])
    const box = await slider.boundingBox()
    assert.ok(box)
    const move = fraction => page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2, { steps: 4 })
    if (keyboard) {
      await slider.focus()
      release = () => page.keyboard.up('ArrowLeft')
    } else {
      await move((start.value - start.min) / (start.max - start.min))
      release = () => page.mouse.up()
      await page.mouse.down()
    }
    const previews = []
    let last = start.value
    for (const fraction of [0.62, 0.74, 0.87]) {
      if (keyboard) await page.keyboard.down('ArrowLeft') // Repeated keydown, one keyup.
      else await move(fraction)
      const value = Number(await slider.inputValue())
      assert.ok(keyboard ? value === last - 1 : value > last, field + ' did not advance from ' + last + ': ' + value)
      previews.push(await preview(field, value))
      assert.deepEqual(writes, expectedWrites, field + ' saved before release')
      last = value
    }
    await page.waitForTimeout(350) // A debounced save while held is also premature.
    const during = await rpc('get-config')
    assert.equal(during.revision, current.revision)
    assert.equal(during[field], current[field])
    assert.deepEqual(writes, expectedWrites, field + ' saved while held')
    const saved = await save('set-config', async () => { await release(); release = undefined })
    expectedWrites.push({ [field]: last })
    assert.equal(saved[field], last)
    assert.notEqual(saved.revision, current.revision)
    await slider.blur()
    await page.waitForTimeout(350) // Catch duplicate change, blur or delayed commits.
    const persisted = await rpc('get-config')
    assert.deepEqual(writes, expectedWrites, field + ' must save exactly one single-field patch on release')
    assert.equal(persisted.revision, saved.revision)
    for (const key of ['mediaPath', 'enabled', 'opacity', 'blurPx', 'dimOverlay', 'convOverlay']) {
      assert.equal(persisted[key], key === field ? last : current[key], key)
    }
    assert.equal(Number(await slider.inputValue()), last)
    await preview(field, last)
    gestures.push({ field, input: keyboard ? 'keyboard' : 'pointer', initial: current[field], previews, releaseWrite: writes.at(-1) })
    current = persisted
  }
  page.on('request', record)
  try {
    await gesture('blurPx', '[data-prism-wallpaper-blur]')
    await gesture('dimOverlay', '[data-prism-wallpaper-dim]')
    await gesture('convOverlay', '[data-prism-wallpaper-conv-overlay]')
    await gesture('blurPx', '[data-prism-wallpaper-blur]', true)
    evidence.opticsDrag = { gestures, writes }
    checks.push('native blur, dim and conversation sliders preview without writes and save only their own field once on release, including held blur keys')
  } finally {
    page.off('request', record)
    if (release) await release().catch(() => {})
  }
}

async function checkWallpaperMotionOverrides(dialog) {
  const homeHint = '壁纸启用时暂停首页涟漪和首页光效。'
  const messages = {}
  for (const [key, count, expected] of [
    ['homeRipple', 2, homeHint],
    ['homeGlow', 2, homeHint],
    ['convRipple', 4, '壁纸启用时暂停对话涟漪；底部光晕由壁纸选项单独控制。'],
  ]) {
    const hint = dialog.locator(`[data-prism-motion-override="${key}"]`)
    await hint.waitFor({ state: 'visible' })
    messages[key] = await hint.innerText()
    assert.equal(messages[key], expected, `Wallpaper motion hint for ${key}`)
    const options = dialog.locator(`button[data-prism-setting="${key}"]`).filter({ visible: true })
    assert.equal(await options.count(), count, `Visible motion options for ${key}`)
    for (const option of await options.all()) assert.ok(await option.isEnabled(), `Disabled motion option for ${key}`)
  }

  // All mounts the Beta checkbox alongside the appearance controls. Wait for both
  // runtime consumers, since the checkbox updates before the Host confirms a save.
  const aura = dialog.locator('[data-prism-wallpaper-field="bottomAura"]')
  const initial = (await rpc('get-config')).bottomAura
  assert.equal(typeof initial, 'boolean')
  const waitForAura = async enabled => {
    await page.locator('html[data-ag-prism-wallpaper="on"][data-ag-cs-wallpaper="true"]'
      + `[data-prism-wallpaper-bottom-aura="${enabled}"][data-ag-wp-bottom-aura="${enabled ? '1' : '0'}"]`).waitFor({ state: 'attached' })
    assert.equal(await aura.isChecked(), enabled)
  }
  const transitions = []
  const setAura = async enabled => {
    const saved = await save('set-config', () => aura.setChecked(enabled))
    assert.equal(saved.enabled, true)
    assert.equal(saved.bottomAura, enabled)
    await waitForAura(enabled)
    transitions.push(saved.bottomAura)
  }
  await waitForAura(initial)
  try {
    if (!initial) await setAura(true)
    await setAura(false)
    await setAura(true)
  } finally {
    if (await aura.isChecked() !== initial) await setAura(initial)
  }
  const restored = (await rpc('get-config')).bottomAura
  assert.equal(restored, initial)
  evidence.wallpaperMotionOverrides = { messages, controlsEnabled: true, bottomAura: { initial, transitions, restored } }
  checks.push('wallpaper explains home and conversation motion without locking preferences; bottom aura switches off and on at both runtime markers and returns to its saved value')
}

function depthPng(width, height) {
  const chunk = (type, data) => {
    const payload = Buffer.concat([Buffer.from(type), data])
    const frame = Buffer.alloc(8 + payload.length)
    frame.writeUInt32BE(data.length); payload.copy(frame, 4)
    let crc = 0xffffffff
    for (const byte of payload) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
    frame.writeUInt32BE((crc ^ 0xffffffff) >>> 0, frame.length - 4)
    return frame
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 16
  const raster = Buffer.alloc((width * 2 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = Math.floor(width * 0.28); x < Math.floor(width * 0.63); x++) {
    raster.writeUInt16BE(65535, y * (width * 2 + 1) + 1 + x * 2)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raster)), chunk('IEND', Buffer.alloc(0))])
}

async function recordFixtureVideo(page, darkIntro = 0) {
  return await page.evaluate(async darkIntro => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180
    const context = canvas.getContext('2d'), stream = canvas.captureStream(8), recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const chunks = []; recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    const stopped = new Promise(resolveStopped => { recorder.onstop = resolveStopped })
    recorder.start()
    for (let frame = 0; frame < 5 + darkIntro; frame++) {
      if (frame < darkIntro) {
        context.fillStyle = '#000'; context.fillRect(0, 0, 320, 180)
      } else {
        context.fillStyle = '#677ce5'; context.fillRect(0, 0, 320, 180)
        context.fillStyle = '#7cd8c4'; context.fillRect((frame - darkIntro) * 50, 0, 40, 180)
      }
      await new Promise(resolveFrame => setTimeout(resolveFrame, 140))
    }
    recorder.stop(); await stopped; stream.getTracks().forEach(track => track.stop())
    const blob = new Blob(chunks, { type: 'video/webm' })
    // Verify the generated VP8 input separately from the installed plugin's
    // stream, so a broken recording cannot masquerade as a playback failure.
    const probe = document.createElement('video')
    const url = URL.createObjectURL(blob)
    try {
      probe.muted = true
      probe.src = url
      await probe.play()
      if (probe.videoWidth !== 320 || probe.videoHeight !== 180) throw new Error('Invalid recorded frame dimensions')
    } finally {
      probe.pause()
      probe.removeAttribute('src')
      probe.load()
      URL.revokeObjectURL(url)
    }
    return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
  }, darkIntro)
}

wallpaperRun: try {
  // Own a deterministic wallpaper fixture even after a previous interrupted run.
  // The stopped synthetic profile's original file is restored in finally.
  const migratedMediaPath = join(mediaDirectory, 'legacy-light.png')
  await writeFile(migratedMediaPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
  const inactiveMediaPath = join(mediaDirectory, 'legacy-inactive.png')
  await writeFile(inactiveMediaPath, await readFile(migratedMediaPath))
  const historicMediaPath = join(mediaDirectory, 'legacy-hash-only.png')
  await writeFile(historicMediaPath, await readFile(migratedMediaPath))
  const historicRealPath = await realpath(historicMediaPath)
  const historicHash = createHash('sha256').update(process.platform === 'win32'
    ? historicRealPath.toLowerCase() : historicRealPath).digest('hex').slice(0, 16)
  const historicKey = `local:loc_${historicHash}`
  const inactiveId = 'loc_legacy_inactive'
  const migratedId = `loc_${createHash('sha256').update(process.platform === 'win32'
    ? resolve(migratedMediaPath).toLowerCase() : resolve(migratedMediaPath)).digest('hex').slice(0, 16)}`
  const upstreamConfig = { schemaVersion: 2, singleSlotMigrated: false, enabled: false, preWallpaperTheme: 'light',
    opacity: 0.36, blurPx: 0, dimOverlay: 0.2,
    library: { recent: [{ id: migratedId, path: migratedMediaPath, kind: 'image', name: 'legacy-light.png', addedAt: 2 },
      { id: inactiveId, path: inactiveMediaPath, kind: 'image', name: 'legacy-inactive.png', addedAt: 1 }], favorites: [] },
    mediaRecipes: { [`local:${migratedId}`]: { stage: 'island', exposure: 0.66, blurPx: 2,
      focalMode: 'left', selectedSwatchIndex: 2, customized: true, updatedAt: 3 },
      [`local:${inactiveId}`]: { stage: 'aperture', exposure: 0.74, blurPx: 1,
        focalMode: 'right', customized: true, updatedAt: 4 },
      [historicKey]: { stage: 'island', exposure: 0.71, blurPx: 2, customized: true, updatedAt: 5 } },
    mediaPresets: { [`local:${migratedId}`]: { fit: 'contain', dimOverlay: 0.31, updatedAt: 3 },
      [`local:${inactiveId}`]: { fit: 'contain', dimOverlay: 0.23, updatedAt: 4 },
      [historicKey]: { fit: 'contain', dimOverlay: 0.26, updatedAt: 5 },
      'steam:31001': { opacity: 0.42, exposure: 0.69, convOverlay: 0.39, fit: 'contain', updatedAt: 6 } },
    slots: { dark: { source: { kind: 'builtin', builtinId: 'obsidian-caustics', path: '', steamId: '' } },
      light: { source: { kind: 'local', builtinId: 'daylight-blinds', path: migratedMediaPath, steamId: '' },
        stage: 'melt', directorMood: 'auto', fit: 'cover', preset: 'balanced', vibe: 'ambient', exposure: 0.52, blurPx: 3,
        advanced: { focalMode: 'auto', depthSandwich: 'auto', selectedSwatchIndex: 0 } } } }
  if (checkInactiveSlot) {
    const inactivePathKey = process.platform === 'win32' ? inactiveMediaPath.toLowerCase() : inactiveMediaPath
    const legacyFavorite = `recent:loc_${createHash('sha256').update(inactivePathKey).digest('hex').slice(0, 16)}`
    upstreamConfig.singleSlotMigrated = true
    delete upstreamConfig.opacity
    upstreamConfig.slots.dark = {
      source: { kind: ' BUILTIN ', builtinId: ' obsidian-facets ' }, exposure: 0.48, blurPx: 0,
    }
    upstreamConfig.slots.light = { source: { kind: ' LOCAL ', path: inactiveMediaPath }, exposure: 0.74,
      stage: 'aperture', blurPx: 1, fit: 'contain', dimOverlay: 0.23, advanced: { focalMode: 'right' } }
    upstreamConfig.library.recent = []
    upstreamConfig.library.favorites = [legacyFavorite]
    delete upstreamConfig.mediaRecipes[`local:${inactiveId}`]
    delete upstreamConfig.mediaPresets[`local:${inactiveId}`]
  }
  await writeFile(configPath, '\uFEFF' + JSON.stringify(upstreamConfig))
  const url = await startHost()
  browser = await chromium.launch({ headless: true })
  // Record in a blank context before the Harness page starts any animation
  // or installs canvas instrumentation. Both clips must independently decode.
  let movie, darkMovie
  if (!opacityDragOnly && !opticsDragOnly) {
    const recorderPage = await browser.newPage()
    movie = await recordFixtureVideo(recorderPage)
    darkMovie = await recordFixtureVideo(recorderPage, 3)
    await recorderPage.close()
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.route('**/api/session/prompt', route => route.abort())
  let coveredRatio = 0
  if (checkSharedSize) {
    await context.addInitScript(() => { window.dshDesktop = { protocolVersion: 1 } })
    // Fixture only for the OS sample; all installed motion controllers remain real.
    await context.route('**/prism-api/window-visibility', route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ available: true, coveredRatio, minimized: false }),
    }))
  }
  page = await context.newPage(); page.setDefaultTimeout(15_000)
  if (checkSharedSize) {
    await page.addInitScript(() => {
      const observers = window.__prismNativeSizeObservers = []
      window.ResizeObserver = class extends window.ResizeObserver {
        constructor(callback) { super(callback); this.targets = new Set(); observers.push(this) }
        observe(target, options) { super.observe(target, options); this.targets.add(target) }
        unobserve(target) { super.unobserve(target); this.targets.delete(target) }
        disconnect() { super.disconnect(); this.targets.clear() }
      }
      const visibility = window.__prismNativeVisibilityObservers = []
      window.IntersectionObserver = class extends window.IntersectionObserver {
        constructor(callback, options) { super(callback, options); this.targets = new Set(); visibility.push(this) }
        observe(target) { super.observe(target); this.targets.add(target) }
        unobserve(target) { super.unobserve(target); this.targets.delete(target) }
        disconnect() { super.disconnect(); this.targets.clear() }
      }
      const snowDraws = window.__prismSnowDraws = new WeakMap()
      const snowPaintTimes = window.__prismSnowPaintTimes = new WeakMap()
      const wheelTimes = window.__prismSnowWheelTimes = []
      window.addEventListener('wheel', event => {
        if (event.isTrusted) wheelTimes.push(performance.now())
      }, { passive: true, capture: true })
      const clearRect = CanvasRenderingContext2D.prototype.clearRect
      CanvasRenderingContext2D.prototype.clearRect = function(...args) {
        if (this.canvas.parentElement?.hasAttribute('data-prism-seasonal-snow')) {
          snowDraws.set(this.canvas, (snowDraws.get(this.canvas) ?? 0) + 1)
          const times = snowPaintTimes.get(this.canvas) ?? []
          times.push(performance.now())
          if (times.length > 96) times.shift()
          snowPaintTimes.set(this.canvas, times)
        }
        return clearRect.apply(this, args)
      }
    })
  }
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push(sanitize(message.text())) })
  context.on('page', next => next.on('pageerror', error => errors.push(sanitize(error.message))))
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  const importedLegacy = await rpc('get-config')
  assert.equal(importedLegacy.enabled, false)
  if (checkInactiveSlot) {
    assert.equal(importedLegacy.source, 'builtin')
    assert.equal(importedLegacy.builtinId, 'obsidian-caustics')
    assert.equal(importedLegacy.opacity, 0.48)
    checks.push('native Host imports the beta.10 V2 fixture with its distinct dark source and optics still selected')
  } else {
    assert.equal(importedLegacy.source, 'local')
    assert.equal(importedLegacy.mediaPath, resolve(migratedMediaPath))
    assert.equal(importedLegacy.opacity, 0.66)
    assert.equal(importedLegacy.blurPx, 2)
    assert.equal(importedLegacy.stage, 'island')
    assert.equal(importedLegacy.fit, 'contain')
    assert.equal(importedLegacy.dimOverlay, 0.31)
    assert.equal(importedLegacy.mediaRecipes[`path:${resolve(migratedMediaPath).toLowerCase()}`].selectedSwatchIndex, 2)
    evidence.legacyConfigImport = { bom: true, migratedLightSourceOnce: true, source: importedLegacy.source,
      migratedPath: importedLegacy.mediaPath, preservedRecipeAndFraming: true, retainedNativeThemeOwner: true }
    checks.push('native Host startup imports BOM-prefixed beta.10 V2 config, migrates the one-time custom light source, and restores its local recipe and framing')
  }
  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-root]').getByText(/^RC8 原生会话验收/).filter({ visible: true }).first().click()
  initialThemePreference = await page.locator('[data-prism-theme-toggle]').getAttribute('data-preference')
  if (await page.locator('html').getAttribute('data-ag-cs-theme') !== 'dark') {
    await page.locator('[data-prism-theme-toggle]').click()
    await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-theme') === 'dark'
      && !document.documentElement.hasAttribute('data-prism-theme-transition'))
  }
  const dialog = await settings()
  if (runtimeStatusOnly) {
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-runtime-status', { detail: {
        enabled: true, renderMode: 'image', lastError: '', mediaFallback: '', mediaKind: 'image', mediaReady: true,
        swatchStart: 'rgb(16, 32, 48)', swatchEnd: 'rgb(224, 236, 248)',
      } }))
    })
    const liveSwatch = dialog.locator('[data-prism-wallpaper-swatch-live="true"]')
    await liveSwatch.waitFor()
    const liveSwatchStyle = await liveSwatch.evaluate(node => getComputedStyle(node).backgroundImage)
    assert.match(liveSwatchStyle, /rgb\(16, 32, 48\)/)
    assert.match(liveSwatchStyle, /rgb\(224, 236, 248\)/)
    evidence.selectionSummary = { ...(evidence.selectionSummary ?? {}), liveSwatch: true, swatchStart: 'rgb(16, 32, 48)', swatchEnd: 'rgb(224, 236, 248)' }
    checks.push('installed wallpaper settings card follows the live runtime palette in its selection swatch')
    const videoPath = join(mediaDirectory, 'Runtime status video.webm')
    const imagePath = join(mediaDirectory, 'Runtime status image.png')
    const statusImage = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540
      const context = canvas.getContext('2d'); context.fillStyle = '#5ec89d'; context.fillRect(0, 0, 960, 540)
      return canvas.toDataURL('image/png').split(',')[1]
    })
    await Promise.all([writeFile(videoPath, Buffer.from(movie, 'base64')), writeFile(imagePath, Buffer.from(statusImage, 'base64'))])
    const mediaRoute = path => clientUrl => clientUrl.pathname === '/prism-api/wallpaper/media'
      && clientUrl.searchParams.get('path') === path
    await page.route(mediaRoute(videoPath), route => route.fulfill({ status:503, body:'' }))
    await dialog.getByPlaceholder('本地图片或视频路径', { exact:true }).fill(videoPath)
    const videoSelection = await save('set-config', () => dialog.locator('[data-prism-wallpaper-apply]').click())
    await dialog.getByRole('button', { name:'关闭', exact:true }).first().click()
    await page.locator('#ag-prism-wallpaper-root[data-prism-wallpaper-render-mode="fallback-builtin"][data-prism-wallpaper-media-fallback="video-stream-blocked"]').waitFor()
    const fallbackSettings = await settings()
    const fallbackState = fallbackSettings.locator('[data-prism-wallpaper-summary-state]')
    await fallbackState.waitFor()
    assert.equal(await fallbackState.getAttribute('data-prism-wallpaper-summary-state'), 'runtimeFallback')
    assert.equal(await fallbackState.textContent(), '素材无法显示，已安全切换到内置壁纸')
    const fallbackConfig = await rpc('get-config')
    assert.equal(fallbackConfig.revision, videoSelection.revision)
    assert.equal(fallbackConfig.mediaPath, videoPath)
    await fallbackSettings.getByRole('button', { name:'关闭', exact:true }).first().click()
    checks.push('a repeated video failure is shown in Chinese as a temporary built-in fallback without changing the saved selection')

    await page.unroute(mediaRoute(videoPath))
    await page.route(mediaRoute(imagePath), route => route.fulfill({ status:503, body:'' }))
    const imageSettings = await settings()
    await imageSettings.getByPlaceholder('本地图片或视频路径', { exact:true }).fill(imagePath)
    const imageSelection = await save('set-config', () => imageSettings.locator('[data-prism-wallpaper-apply]').click())
    await imageSettings.getByRole('button', { name:'关闭', exact:true }).first().click()
    await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img[data-render-mode="blob-fallback"]')?.naturalWidth > 0)
    const recoveredSettings = await settings()
    const recoveredState = recoveredSettings.locator('[data-prism-wallpaper-summary-state]')
    await recoveredState.waitFor()
    assert.equal(await recoveredState.getAttribute('data-prism-wallpaper-summary-state'), 'runtimeRecovered')
    assert.equal(await recoveredState.textContent(), '图片已通过备用方式恢复')
    const recoveredConfig = await rpc('get-config')
    assert.equal(recoveredConfig.revision, imageSelection.revision)
    assert.equal(recoveredConfig.mediaPath, imagePath)
    evidence.runtimeStatus = { videoFallbackLocalized:true, imageBlobRecoveryLocalized:true,
      savedSelectionsPreserved:true, safeHostBlobDecoded:true }
    checks.push('an image restored by the bounded Host Blob fallback shows its distinct Chinese recovery status')
    await recoveredSettings.getByRole('button', { name:'关闭', exact:true }).first().click()
  } else {
  const inactive = importedLegacy.library.recent.find(entry => entry.path === resolve(inactiveMediaPath))
  assert.ok(inactive, 'The imported inactive artwork remains available in the native gallery')
  if (checkInactiveSlot) {
    assert.deepEqual(importedLegacy.library.favorites, [`recent:${inactive.id}`])
    await page.locator('[data-prism-wallpaper-gallery-filter="fav"]').click()
    await card(`recent-${inactive.id}`).waitFor()
  }
  const selectedInactive = await save('select-recent', () => card(`recent-${inactive.id}`).click())
  assert.equal(selectedInactive.mediaPath, resolve(inactiveMediaPath))
  assert.equal(selectedInactive.opacity, 0.74)
  assert.equal(selectedInactive.blurPx, 1)
  assert.equal(selectedInactive.stage, 'aperture')
  assert.equal(selectedInactive.focalMode, 'right')
  assert.equal(selectedInactive.fit, 'contain')
  assert.equal(selectedInactive.dimOverlay, 0.23)
  await page.locator('#ag-prism-wallpaper-root img.ag-prism-wallpaper-media').waitFor()
  await page.waitForFunction(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root')
    const image = root?.querySelector('img.ag-prism-wallpaper-media')
    const painted = root?.querySelector('.ag-prism-wp-webgl') ?? image
    return image?.complete && image.naturalWidth > 0 && painted && getComputedStyle(painted).opacity === '0.74'
  })
  evidence.inactiveRecipeImport = { selectedFromGallery: true, recipeRestored: true,
    framingRestored: true, decoded: true, opacity: selectedInactive.opacity,
    sourceWasInactiveAtStartup: importedLegacy.mediaPath !== selectedInactive.mediaPath }
  if (opticsDragOnly) {
    try { await checkOpticsDrag(dialog, selectedInactive) } finally {
      await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
    }
    assert.deepEqual(errors, [])
    // Exit through the outer finally: restore the stopped profile byte-for-byte, without extra RPC writes.
    break wallpaperRun
  }
  if (opacityDragOnly || (!checkInactiveSlot && !checkSharedSize)) await checkOpacityDrag(dialog, selectedInactive)
  if (opacityDragOnly) {
    await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
    assert.deepEqual(errors, [])
    break wallpaperRun
  }
  if (checkInactiveSlot) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    const reloaded = await rpc('get-config')
    assert.equal(reloaded.mediaPath, selectedInactive.mediaPath)
    for (const field of ['opacity', 'blurPx', 'stage', 'fit', 'dimOverlay', 'focalMode']) {
      assert.equal(reloaded[field], selectedInactive[field], field)
    }
    assert.deepEqual(reloaded.library.favorites, importedLegacy.library.favorites)
    await settings()
    await page.locator('[data-prism-wallpaper-gallery-filter="all"]').click()
    evidence.inactiveSlotImport = { retainedDarkArtwork: true, importedFavoriteWithoutRecent: true,
      selectedFromFavorites: true, restoredOpticsAndFraming: true, persistedAfterReload: true }
    checks.push('native Favorites selects the imported light-slot artwork and preserves its optics, framing and favorite after reload')

    const themeToggle = page.locator('[data-prism-theme-toggle]')
    const themePreference = await themeToggle.getAttribute('data-preference')
    const edited = await rpc('set-config', { expectedRevision: reloaded.revision, preWallpaperTheme: 'light',
      slots: { light: { source: { kind: 'local', path: migratedMediaPath }, preset: 'focus', fit: 'contain',
        advanced: { focalMode: 'left' } } } })
    assert.equal(edited.ok, true)
    assert.equal(edited.mediaPath, reloaded.mediaPath)
    assert.equal(edited.opacity, reloaded.opacity)
    assert.equal(edited.preWallpaperTheme, 'light')
    assert.equal(edited.legacyLightSlot.preset, 'focus')
    assert.equal(edited.legacyLightSlot.exposure, 0.66)
    assert.equal(edited.legacyLightSlot.blurPx, 2)
    assert.equal(edited.legacyLightSlot.stage, 'island')
    assert.equal(edited.legacyLightSlot.advanced.focalMode, 'left')
    assert.equal(edited.legacyLightSlot.advanced.selectedSwatchIndex, 2)
    assert.equal((await rpc('set-config', { expectedRevision: reloaded.revision,
      slots: { light: { exposure: 0.9 } } })).code, 'settings-conflict')
    const reset = await rpc('set-config', { expectedRevision: edited.revision, syncLightDarkSlot: true,
      resetRecipeKey: `path:${reloaded.mediaPath.toLowerCase()}`,
      resetSlotValues: { exposure: 0.42, blurPx: 3, advanced: { selectedSwatchIndex: 2 } },
      slots: { light: { exposure: 0.59, advanced: { focalMode: 'right' } } } })
    assert.equal(reset.ok, true)
    assert.equal(reset.mediaPath, reloaded.mediaPath)
    assert.equal(reset.legacyLightSlot.exposure, 0.59)
    assert.equal(reset.legacyLightSlot.blurPx, 3)
    assert.equal(reset.legacyLightSlot.advanced.focalMode, 'right')
    assert.equal(reset.legacyLightSlot.advanced.selectedSwatchIndex, 2)
    await page.reload({ waitUntil: 'domcontentloaded' })
    const persisted = await rpc('get-config')
    assert.deepEqual(persisted.legacyLightSlot, reset.legacyLightSlot)
    assert.equal(persisted.syncLightDarkSlot, true)
    assert.equal(await themeToggle.getAttribute('data-preference'), themePreference)
    const editedArtwork = persisted.library.recent.find(entry => entry.path === resolve(migratedMediaPath))
    assert.ok(editedArtwork)
    await settings()
    await page.locator('[data-prism-wallpaper-gallery-filter="all"]').click()
    const chosen = await save('select-recent', () => card(`recent-${editedArtwork.id}`).click())
    assert.equal(chosen.mediaPath, editedArtwork.path)
    assert.equal(chosen.opacity, 0.59)
    assert.equal(chosen.fit, 'contain')
    assert.equal(chosen.focalMode, 'right')
    evidence.inactiveSlotEdit = { activeArtworkRetained: true, nativeThemeRetained: true, staleRevisionRejected: true,
      restoredDestinationRecipe: { exposure: edited.legacyLightSlot.exposure, blurPx: edited.legacyLightSlot.blurPx },
      persisted: true, synchronizedReset: true, explicitExposure: 0.59, restoredFromGallery: true }
    checks.push('native Host restores the destination light recipe before explicit edits, rejects stale revisions, synchronizes reset and restores the artwork from the gallery')
  } else {
    checks.push('an inactive beta.10 local-ID recipe imports at startup and the real native gallery restores its optics and framing when selected later')
  }
  const localPathInput = dialog.getByPlaceholder('本地图片或视频路径', { exact: true })
  const thumbnail = card(`recent-${inactive.id}`).locator('img')
  await thumbnail.scrollIntoViewIfNeeded()
  await page.waitForFunction(image => image.hasAttribute('src') && image.complete && image.naturalWidth > 0, await thumbnail.elementHandle())
  const thumbnailNode = await thumbnail.elementHandle()
  await dialog.locator('[data-prism-settings-modified-only]').scrollIntoViewIfNeeded()
  await page.waitForFunction(image => !image.hasAttribute('src'), thumbnailNode)
  await thumbnail.scrollIntoViewIfNeeded()
  await page.waitForFunction(image => image.hasAttribute('src') && image.complete && image.naturalWidth > 0, thumbnailNode)
  assert.equal(await thumbnail.evaluate((image, previous) => image === previous, thumbnailNode), true)
  evidence.thumbnailLifetime = { realIntersectionExit: true, sourceReleasedOffscreen: true, sameImageReloadedAndDecoded: true,
    limits: 'Actual protected image and browser intersection/decode; does not measure immediate browser-cache or GPU memory reclamation.' }
  checks.push('installed native gallery releases an offscreen protected thumbnail and decodes it again on the same image when scrolled back')
  await thumbnailNode.dispose()
  const applyLocalPath = () => dialog.locator('[data-prism-wallpaper-apply]').click()
  assert.ok(!importedLegacy.library.recent.some(entry => entry.path === historicRealPath))
  await localPathInput.fill(historicMediaPath)
  const historic = await save('set-config', applyLocalPath)
  const nativeHistoricKey = `path:${historicRealPath.toLowerCase()}`
  assert.equal(historic.mediaPath, historicRealPath)
  assert.equal(historic.opacity, 0.71)
  assert.equal(historic.fit, 'contain')
  assert.equal(historic.dimOverlay, 0.26)
  assert.equal(historic.mediaRecipes[nativeHistoricKey].customized, true)
  assert.ok(!Object.hasOwn(historic.mediaRecipes, historicKey) && !Object.hasOwn(historic.mediaPresets, historicKey))
  const clearedHistoric = await save('reset-media-preset', () => dialog.locator('[data-prism-wallpaper-reset-preset]').click())
  assert.ok(!Object.hasOwn(clearedHistoric.mediaRecipes, nativeHistoricKey))
  await save('select-recent', () => card(`recent-${inactive.id}`).click())
  await localPathInput.fill(historicMediaPath)
  const revisitedHistoric = await save('set-config', applyLocalPath)
  assert.equal(revisitedHistoric.opacity, 0.36)
  assert.equal(revisitedHistoric.fit, 'cover')
  assert.ok(!Object.hasOwn(revisitedHistoric.mediaRecipes, nativeHistoricKey))
  evidence.hashOnlyRecipeImport = { restoredOpacity: historic.opacity, restoredFit: historic.fit,
    restoredDim: historic.dimOverlay, consumedAlias: true, resetAfterReselection: true }
  checks.push('manual selection restores a hash-only recipe outside recent history, and reset survives selecting the file again')
  const nested = await rpc('set-config', { expectedRevision: revisitedHistoric.revision,
    slots: { dark: { preset: 'focus', exposure: 0.43, advanced: { zonalSidebarTrans: 0.51 } },
      light: { preset: 'airy', exposure: 0.7 } } })
  assert.equal(nested.ok, true)
  assert.equal(nested.opacity, 0.43)
  assert.equal(nested.blurPx, 10)
  assert.equal(nested.zonalReadingMask, 0.92)
  assert.equal(nested.zonalSidebarTrans, 0.51)
  const staleNested = await rpc('set-config', { expectedRevision: revisitedHistoric.revision, slot: 'dark', patch: { preset: 'airy' } })
  assert.equal(staleNested.code, 'settings-conflict')
  assert.equal((await rpc('get-config')).preset, 'focus')
  evidence.legacyNestedPreset = { opacity: nested.opacity, blurPx: nested.blurPx,
    readingMask: nested.zonalReadingMask, sidebarTrans: nested.zonalSidebarTrans, staleEditRejected: true }
  await page.reload({ waitUntil: 'domcontentloaded' })
  assert.equal((await rpc('get-config')).opacity, 0.43)
  await settings()
  checks.push('authenticated native Host applies the beta.10 nested preset tuple, honors explicit fields and rejects a stale revision')

  const legacyBuiltin = 'builtin:monolith-meridian'
  const nativeBuiltin = 'builtin:liquid-mica'
  const guarded = await rpc('get-config')
  const unguardedMaps = await rpc('set-config', { mediaRecipes: { [legacyBuiltin]: { exposure: 0.72, customized: true } } })
  assert.equal(unguardedMaps.code, 'settings-conflict')
  assert.equal(unguardedMaps.revision, guarded.revision)
  const seededMaps = await rpc('set-config', { expectedRevision: guarded.revision,
    mediaRecipes: { [legacyBuiltin]: { exposure: 0.72, stage: 'island', customized: true } },
    mediaPresets: { [legacyBuiltin]: { fit: 'contain', dimOverlay: 0.28 } } })
  assert.equal(seededMaps.ok, true)
  assert.equal(seededMaps.opacity, guarded.opacity)
  assert.equal(seededMaps.mediaRecipes[nativeBuiltin].opacity, 0.72)
  assert.ok(!Object.hasOwn(seededMaps.mediaRecipes, legacyBuiltin))
  const staleMaps = await rpc('set-config', { expectedRevision: guarded.revision, mediaRecipes: { [legacyBuiltin]: null } })
  assert.equal(staleMaps.code, 'settings-conflict')
  const patchedMaps = await rpc('set-config', { expectedRevision: seededMaps.revision,
    mediaRecipes: { [legacyBuiltin]: { focalMode: 'right' } }, mediaPresets: { [legacyBuiltin]: { dimOverlay: 0.32 } } })
  assert.equal(patchedMaps.ok, true)
  assert.equal(patchedMaps.mediaRecipes[nativeBuiltin].stage, 'island')
  assert.equal(patchedMaps.mediaPresets[nativeBuiltin].fit, 'contain')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settings()
  const activatedMaps = await save('set-config', () => card('builtin-liquid-mica').click())
  assert.equal(activatedMaps.opacity, 0.72)
  assert.equal(activatedMaps.focalMode, 'right')
  assert.equal(activatedMaps.fit, 'contain')
  assert.equal(activatedMaps.dimOverlay, 0.32)
  await page.locator('canvas[data-prism-wallpaper-builtin]').waitFor()
  const flatExposure = await rpc('set-config', { expectedRevision: activatedMaps.revision, exposure: .61, opacity: .22 })
  assert.equal(flatExposure.ok, true); assert.equal(flatExposure.opacity, .61)
  const aliasReset = await rpc('reset-media-preset', { expectedRevision: flatExposure.revision, mediaKey: legacyBuiltin })
  assert.equal(aliasReset.ok, true)
  assert.ok(!Object.hasOwn(aliasReset.mediaRecipes, nativeBuiltin))
  assert.equal(aliasReset.opacity, .36)
  evidence.legacyExposureAndReset = { exposureOverridesOpacity: true, resetThroughBuiltinAlias: true }
  checks.push('native Host honors flat exposure precedence and resets the active recipe through its beta.10 builtin alias')
  const deletedMaps = await rpc('set-config', { expectedRevision: aliasReset.revision,
    mediaRecipes: { [legacyBuiltin]: null }, mediaPresets: { [legacyBuiltin]: null } })
  assert.equal(deletedMaps.ok, true)
  assert.ok(!Object.hasOwn(deletedMaps.mediaRecipes, nativeBuiltin) && !Object.hasOwn(deletedMaps.mediaPresets, nativeBuiltin))
  const returnedFromMaps = await rpc('set-config', { expectedRevision: deletedMaps.revision, mediaPath: historicRealPath })
  assert.equal(returnedFromMaps.opacity, nested.opacity)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settings()
  evidence.legacyArtworkMapPatch = { revisionRequired: true, staleEditRejected: true, inactiveArtworkStayedInactive: true,
    aliasMapped: true, partialFieldsPreserved: true, galleryRestored: true, deletedThroughAlias: true }
  checks.push('revisioned beta.10 artwork map patches merge partial values, restore from the real gallery and delete through historical aliases')

  const builtin = 'builtin-liquid-mica'
  await save('set-config', () => card(builtin).click())
  await page.locator('canvas[data-prism-wallpaper-builtin]').waitFor()
  const selectedBuiltin = await rpc('get-config')
  assert.equal(selectedBuiltin.source, 'builtin')
  assert.equal(selectedBuiltin.opacity, 0.36)
  assert.equal(selectedBuiltin.fit, 'cover')
  await save('toggle-favorite', () => card(builtin).locator('..').getByRole('button', { name: '收藏', exact: true }).click())
  await page.locator('[data-prism-wallpaper-gallery-filter="fav"]').click()
  assert.equal(await card(builtin).isVisible(), true)
  await page.locator('[data-prism-wallpaper-gallery-search]').fill('no-matching-wallpaper')
  assert.equal(await page.locator('[data-prism-wallpaper-gallery-empty]').isVisible(), true)
  await page.locator('[data-prism-wallpaper-gallery-search-clear]').click()
  assert.equal(await page.locator('[data-prism-wallpaper-gallery-filter="fav"]').getAttribute('aria-pressed'), 'true')
  await page.locator('[data-prism-wallpaper-gallery-search]').fill('no-matching-wallpaper')
  await page.locator('[data-prism-wallpaper-gallery-filter-clear]').click()
  assert.equal(await page.locator('[data-prism-wallpaper-gallery-filter="all"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('[data-prism-wallpaper-gallery-search]').inputValue(), '')
  checks.push('search clear preserves the favorite filter while the empty-state reset restores all wallpaper sources')
  checks.push('actual native settings select a procedural builtin, favorite it and filter/search the gallery')

  await save('set-config', () => dialog.locator('[data-prism-wallpaper-field="vibe"]').selectOption('static'))
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root')?.style.getPropertyValue('--ag-prism-wp-scale') === '1')
  await save('set-config', () => dialog.locator('[data-prism-wallpaper-field="vibe"]').selectOption(selectedBuiltin.vibe))
  evidence.staticVibe = { scale: 1, restoredVibe: selectedBuiltin.vibe }
  checks.push('saved static vibe reaches the native surface solver and removes the parallax scale')

  const initialPerformance = await page.locator('html').getAttribute('data-ag-cs-perf-mode')
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false })
  await dialog.locator('[data-prism-tab="all"]').click()
  const selectPerformance = async mode => {
    const control = dialog.locator(`[data-prism-setting="performanceMode"][data-prism-setting-value="${mode}"]`)
    if (await control.getAttribute('aria-pressed') !== 'true') await control.click()
    await page.waitForFunction(value => document.documentElement.getAttribute('data-ag-cs-perf-mode') === value, mode)
  }
  try {
    if (checkSharedSize) {
      await page.locator('#ag-prism-wallpaper-root [data-prism-wallpaper-builtin]').waitFor()
      const hints = dialog.locator('[data-prism-wallpaper-override]')
      await hints.nth(2).waitFor()
      assert.equal(await hints.count(), 3)
      const messages = await hints.filter({ visible: true }).allInnerTexts()
      assert.equal(messages.length, 3)
      for (const message of messages) assert.match(message, /壁纸/)

      for (const [selector, count] of [
        ['button[data-prism-setting="palette"]', 3],
        ['button[data-prism-setting="darkAuraStyle"]', 2],
        ['button[data-prism-setting="darkAura"]', 3],
        ['button[data-prism-host-theme-opt]', 3],
      ]) {
        const options = dialog.locator(selector).filter({ visible: true })
        assert.equal(await options.count(), count, `Expected ${count} visible options for ${selector}`)
        for (const option of await options.all()) assert.ok(await option.isEnabled(), `Disabled option for ${selector}`)
      }
      evidence.wallpaperOverrides = { messages, controlsEnabled: true }
      checks.push('active wallpaper shows three Chinese override hints and keeps palette, aura style, aura strength and host theme editable')
      await checkWallpaperMotionOverrides(dialog)
    }
    evidence.proceduralPerformance = []
    for (const [mode, shaderCap, canvasCap] of [['performance', 1, 1], ['balanced', 1.25, 1.5], ['quality', 1.25, 2]]) {
      await selectPerformance(mode)
      const frame = await page.waitForFunction(({ shaderCap, canvasCap }) => {
        const canvas = document.querySelector('[data-prism-wallpaper-builtin]')
        const root = canvas?.closest('#ag-prism-wallpaper-root')
        if (!root || devicePixelRatio !== 2) return false
        const gpuWidth = Math.min(1600, Math.round(innerWidth * shaderCap * 0.72))
        const cpuWidth = Math.min(1920, Math.round(innerWidth * canvasCap * 0.75))
        if (canvas.width !== gpuWidth && canvas.width !== cpuWidth) return false
        if (shaderCap === 1 && root.dataset.prismWallpaperMotion !== 'static') return false
        return { width: canvas.width, height: canvas.height, renderer: canvas.width === gpuWidth ? 'webgl2' : '2d',
          devicePixelRatio, motion: root.dataset.prismWallpaperMotion }
      }, { shaderCap, canvasCap })
      evidence.proceduralPerformance.push({ mode, ...await frame.jsonValue() })
      await frame.dispose()
      if (mode === 'performance') {
        await page.locator('#ag-prism-wallpaper-root canvas.ag-prism-wp-fx').waitFor({ state: 'detached' })
        assert.equal(await page.locator('#ag-prism-wallpaper-root .ag-prism-wp-grain').evaluate(node => node.hidden || getComputedStyle(node).display === 'none'), true)
        evidence.performanceGrainHidden = true
      } else if (mode === 'balanced') {
        const painted = await page.waitForFunction(() => {
          const canvas = document.querySelector('#ag-prism-wallpaper-root canvas.ag-prism-wp-fx')
          const context = canvas?.getContext('2d')
          if (!context || canvas.width < 320 || canvas.height < 200) return false
          const pixels = context.getImageData(0, 0, canvas.width, Math.floor(canvas.height / 2)).data
          let paintedPixels = 0
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) paintedPixels++
          return paintedPixels > 0 && { width: canvas.width, height: canvas.height, paintedPixels }
        })
        evidence.proceduralAtmosphere = await painted.jsonValue()
        await painted.dispose()
      }
    }
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
    await cdp.detach()
    if (initialPerformance) await selectPerformance(initialPerformance)
    await dialog.locator('[data-prism-tab="beta"]').click()
  }
  checks.push('native performance preferences resize a running procedural canvas at device pixel ratio 2 and make performance mode static')

  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540
    const context = canvas.getContext('2d'); context.fillStyle = '#5ec89d'; context.fillRect(0, 0, 960, 540)
    context.fillStyle = '#688dec'; context.fillRect(480, 0, 480, 540)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const imagePath = join(mediaDirectory, 'Gallery bands.png')
  await writeFile(imagePath, Buffer.from(image, 'base64'))
  await dialog.getByPlaceholder('本地图片或视频路径', { exact: true }).fill(imagePath)
  const local = await save('set-config', () => dialog.locator('[data-prism-wallpaper-apply]').click())
  assert.equal(local.source, 'local'); assert.equal(local.mediaType, 'image')
  await page.locator('#ag-prism-wallpaper-root canvas.ag-prism-wp-fx').waitFor({ state: 'detached' })
  checks.push('the upstream procedural atmosphere paints real pixels, detaches in performance mode and releases the layer when selecting a local image')
  assert.equal(local.opacity, 0.36, 'A different artwork without a saved look uses the upstream exposure')
  await save('set-config', () => dialog.getByRole('slider', { name: /^壁纸透明度/ }).fill('0.55'))
  const entry = local.library.recent.find(item => item.path === imagePath)
  assert.ok(entry)
  const recentId = `recent-${entry.id}`
  await card(recentId).scrollIntoViewIfNeeded()
  await page.waitForFunction(id => document.querySelector(`[data-prism-wallpaper-gallery-card="${id}"] img`)?.naturalWidth === 960, recentId)
  evidence.upstreamStageDom = await page.locator('#ag-prism-wallpaper-root').evaluate(root => {
    const stage = root.querySelector(':scope > .ag-prism-wp-stage')
    const media = stage?.querySelector(':scope > img.ag-prism-wp-media.ag-prism-wallpaper-media')
    const dim = root.querySelector(':scope > .ag-prism-wp-dim.ag-prism-wallpaper-scrim')
    const html = document.documentElement
    return { stagePosition: stage && getComputedStyle(stage).position,
      stageContainsMedia: Boolean(media), dimIsRootChild: Boolean(dim?.parentElement === root),
      rootState: Object.fromEntries(['data-ag-wp-live', 'data-ag-prism-wp-stage', 'data-ag-prism-wp-scene',
        'data-ag-wp-surface', 'data-ag-wp-mood', 'data-ag-wp-act', 'data-ag-wp-depth-sandwich']
        .map(attribute => [attribute, html.getAttribute(attribute)])) }
  })
  assert.equal(evidence.upstreamStageDom.stagePosition, 'absolute')
  assert.equal(evidence.upstreamStageDom.stageContainsMedia, true)
  assert.equal(evidence.upstreamStageDom.dimIsRootChild, true)
  assert.ok(['dark', 'light'].includes(evidence.upstreamStageDom.rootState['data-ag-wp-live']))
  assert.ok(['melt', 'island', 'aperture'].includes(evidence.upstreamStageDom.rootState['data-ag-prism-wp-stage']))
  assert.ok(['home', 'conv'].includes(evidence.upstreamStageDom.rootState['data-ag-prism-wp-scene']))
  assert.ok(['clear', 'smoked'].includes(evidence.upstreamStageDom.rootState['data-ag-wp-surface']))
  assert.ok(evidence.upstreamStageDom.rootState['data-ag-wp-act'])
  await save('toggle-favorite', () => card(recentId).locator('..').getByRole('button', { name: '收藏', exact: true }).click())
  const stream = await page.evaluate(async id => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    const route = `/prism-api/wallpaper/media/recent/${id}`
    const denied = await fetch(route)
    const range = await fetch(route, { headers: { 'X-Prism-Token': token, Range: 'bytes=0-7' } })
    return { denied: denied.status, status: range.status, type: range.headers.get('content-type'), bytes: [...new Uint8Array(await range.arrayBuffer())] }
  }, entry.id)
  assert.deepEqual(stream, { denied: 401, status: 206, type: 'image/png', bytes: [137, 80, 78, 71, 13, 10, 26, 10] })
  evidence.stream = { denied: stream.denied, status: stream.status, type: stream.type }
  checks.push('builtin-to-local path selection persists a real PNG, decodes its queued thumbnail and serves authenticated byte ranges')

  const blob = await rpc('get-media-blob')
  assert.equal(blob.ok, true)
  assert.equal(blob.mimeType, 'image/png')
  assert.equal(blob.base64, image)
  const head = await page.evaluate(async () => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    const response = await fetch('/prism-api/wallpaper/media', { method: 'HEAD', headers: { 'X-Prism-Token': token } })
    return { status: response.status, bytes: Number(response.headers.get('content-length')), bodyBytes: (await response.arrayBuffer()).byteLength }
  })
  assert.deepEqual(head, { status: 200, bytes: Buffer.from(image, 'base64').length, bodyBytes: 0 })
  evidence.mediaRead = { blobMatchesFixture: true, head }
  checks.push('the real Host returns the exact configured PNG via the bounded Blob fallback and serves HEAD metadata without a body')

  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-wp-mica') === '1'
    && document.querySelector('[data-composer-card]')?.style.getPropertyValue('--ag-wp-mica-input').startsWith('url('))
  evidence.staticMica = await page.evaluate(async () => {
    const zones = [
      ['[data-prism-compact-header]', '--ag-wp-mica-top'], ['[data-sidebar-root]', '--ag-wp-mica-side'],
      ['[data-composer-card]', '--ag-wp-mica-input'], ['[data-conversation-content]', '--ag-wp-mica-read'],
    ]
    const decoded = []
    for (const [selector, property] of zones) {
      const element = document.querySelector(selector), value = element.style.getPropertyValue(property)
      const bitmap = await createImageBitmap(await (await fetch(value.slice(5, -2))).blob())
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
      const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0)
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
      decoded.push({ zone: property, width: bitmap.width, height: bitmap.height, painted: rgba.some(channel => channel > 0),
        applied: getComputedStyle(element).backgroundImage.includes('blob:') })
      bitmap.close()
    }
    return decoded
  })
  assert.equal(evidence.staticMica.length, 4)
  assert.ok(evidence.staticMica.every(zone => zone.painted && zone.applied && zone.width > 2 && zone.height > 2))
  checks.push('real static Mica textures decode with painted pixels and apply to the native header, sidebar, editor and reading surface')

  await page.evaluate(() => {
    window.__prismWallpaperGl = { draws: 0, painted: false, textures: 0, deleted: 0, lost: 0 }
    const stats = window.__prismWallpaperGl
    for (const [name, field] of [['createTexture', 'textures'], ['deleteTexture', 'deleted']]) {
      const original = WebGL2RenderingContext.prototype[name]
      WebGL2RenderingContext.prototype[name] = function(...args) {
        if (this.canvas.classList.contains('ag-prism-wp-webgl')) stats[field]++
        return original.apply(this, args)
      }
    }
    const original = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function(...args) {
      const result = original.apply(this, args)
      if (this.canvas.classList.contains('ag-prism-wp-webgl') && !this.getParameter(this.FRAMEBUFFER_BINDING)) {
        stats.draws++
        const pixel = new Uint8Array(4)
        this.readPixels(Math.floor(this.drawingBufferWidth / 2), Math.floor(this.drawingBufferHeight / 2), 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel)
        if (pixel[3] > 0 && pixel.slice(0, 3).some(channel => channel > 0)) stats.painted = true
      }
      return result
    }
    document.addEventListener('webglcontextlost', event => {
      if (event.target.classList?.contains('ag-prism-wp-webgl')) stats.lost++
    }, true)
  })
  const blur = dialog.locator('[data-prism-wallpaper-blur]')
  await blur.focus()
  await save('set-config', () => blur.press('End'))
  await page.waitForFunction(() => window.__prismWallpaperGl.painted)
  const imageStage = await page.locator('.ag-prism-wp-webgl').elementHandle()
  assert.equal(await imageStage.evaluate(canvas => canvas.parentElement?.matches('#ag-prism-wallpaper-root > .ag-prism-wp-stage')), true)
  evidence.webglStage = { geometry: await page.locator('.ag-prism-wp-webgl').boundingBox() }
  await page.waitForFunction(() => {
    const image = document.querySelector('#ag-prism-wallpaper-root img')
    return image && Number.parseFloat(getComputedStyle(image).opacity) < 0.001
  })
  assert.ok(Number.parseFloat(await page.locator('#ag-prism-wallpaper-root img').evaluate(image => getComputedStyle(image).opacity)) < 0.001)
  await page.waitForTimeout(700)
  const settledDraws = await page.evaluate(() => window.__prismWallpaperGl.draws)
  await page.waitForTimeout(400)
  assert.equal(await page.evaluate(() => window.__prismWallpaperGl.draws), settledDraws, 'Static optical stage must sleep after interpolation settles')
  evidence.webglStage.idleDraws = 0
  const dispatchPeek = active => page.evaluate(active => window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-peek', { detail: active })), active)
  await dispatchPeek(true)
  await page.waitForFunction(() => {
    const image = document.querySelector('#ag-prism-wallpaper-root img')
    const canvas = document.querySelector('#ag-prism-wallpaper-root .ag-prism-wp-webgl')
    return Number(getComputedStyle(image).opacity) > 0.999 && getComputedStyle(canvas).visibility === 'hidden'
  })
  await dispatchPeek(false)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#ag-prism-wallpaper-root .ag-prism-wp-webgl')).visibility === 'visible')
  assert.equal(await imageStage.evaluate(canvas => canvas === document.querySelector('#ag-prism-wallpaper-root .ag-prism-wp-webgl')), true)
  evidence.webglStage.peekRevealsSameImage = true
  fallbackPage = await context.newPage()
  await fallbackPage.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
      if (kind === 'webgl2' && this.classList.contains('ag-prism-wp-webgl')) return null
      return original.call(this, kind, ...args)
    }
  })
  await fallbackPage.goto(url, { waitUntil: 'domcontentloaded' })
  await fallbackPage.waitForFunction(() => {
    const image = document.querySelector('#ag-prism-wallpaper-root img')
    return image?.naturalWidth === 960 && getComputedStyle(image).filter === 'blur(24px)'
      && Math.abs(Number.parseFloat(getComputedStyle(image).opacity) - 0.55) < 0.001
  })
  assert.equal(await fallbackPage.locator('.ag-prism-wp-webgl').count(), 0)
  evidence.webglStage.unsupportedFallback = 'same decoded native image with CSS blur'
  await fallbackPage.close(); fallbackPage = undefined
  await page.bringToFront()
  await blur.focus()
  await save('set-config', () => blur.press('Home'))
  await page.locator('.ag-prism-wp-webgl').waitFor({ state: 'detached' })
  assert.equal(await imageStage.evaluate(canvas => canvas.width === 0 && canvas.height === 0), true)
  const gl = await page.evaluate(() => window.__prismWallpaperGl)
  assert.ok(gl.draws > 0 && gl.painted && gl.textures > 0 && gl.textures === gl.deleted)
  evidence.webglStage.resources = gl
  await page.waitForFunction(() => {
    const image = document.querySelector('#ag-prism-wallpaper-root img')
    return image && Math.abs(Number.parseFloat(getComputedStyle(image).opacity) - 0.55) < 0.001
  })
  checks.push('native blur paints with the original WebGL2 stage and sleeps at idle; unavailable WebGL retains the image, and zero blur deletes every allocated texture')

  let releaseRemove, removedOnHost
  const removedReady = new Promise(resolveReady => { removedOnHost = resolveReady })
  const held = new Promise(resolveHeld => { releaseRemove = resolveHeld })
  await page.route('**/prism-api/wallpaper/rpc', async route => {
    if (route.request().postDataJSON()?.action !== 'remove-recent') return route.continue()
    const response = await route.fetch(); removedOnHost(); await held; await route.fulfill({ response })
  })
  const removedReceipt = page.waitForResponse(response => response.url().endsWith('/prism-api/wallpaper/rpc') && response.request().postDataJSON()?.action === 'remove-recent')
  await card(recentId).locator('..').getByRole('button', { name: '移除最近项', exact: true }).click()
  await removedReady
  const favoriteReceipt = page.waitForResponse(response => response.url().endsWith('/prism-api/wallpaper/rpc') && response.request().postDataJSON()?.action === 'toggle-favorite')
  await card('builtin-daylight-blinds').locator('..').getByRole('button', { name: '收藏', exact: true }).click()
  releaseRemove()
  assert.equal((await (await removedReceipt).json()).removed, true)
  assert.equal((await (await favoriteReceipt).json()).ok, true)
  await page.getByRole('button', { name: '撤销', exact: true }).waitFor()
  await save('restore-recent', () => page.getByRole('button', { name: '撤销', exact: true }).click())
  await page.unroute('**/prism-api/wallpaper/rpc')
  assert.ok((await rpc('get-library')).library.recent.some(item => item.id === entry.id))
  checks.push('a delayed real remove response retains Undo while a later favorite is queued, and restores the recent item')
  await page.locator('[data-prism-wallpaper-gallery]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(output, 'gallery-desktop.png') })

  await dialog.locator('[data-prism-wallpaper-hud-open]').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByTestId('prism-wallpaper-hud').waitFor()
  assert.equal(await hud('mood-focus').innerText(), '专注')
  assert.equal(await hud('power').locator('svg').count(), 1)
  assert.equal(await page.getByTestId('prism-wallpaper-hud').evaluate(element => getComputedStyle(element).position), 'fixed')
  await save('set-config', () => hud('mood-focus').click())
  await hud('adv-toggle').click()
  await save('set-config', () => hud('stage-island').click())
  await save('set-config', () => hud('gene-swatch-1').click())
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root')?.dataset.prismWallpaperStage === 'island')
  assert.equal((await rpc('get-config')).selectedSwatchIndex, 1)
  const compareRevision = (await rpc('get-config')).revision
  const divider = page.getByRole('slider', { name: '原图对照' })
  const curtain = page.locator('#ag-prism-wp-split-curtain')
  const rawImage = page.locator('.ag-prism-wp-raw-mirror')
  await hud('compare').click()
  await divider.waitFor({ state: 'visible' })
  assert.equal(await divider.getAttribute('aria-valuenow'), '50')
  await page.waitForFunction(() => document.querySelector('.ag-prism-wp-raw-mirror')?.naturalWidth === 960)
  assert.equal(await rawImage.evaluate(img => img.currentSrc === document.querySelector('.ag-prism-wallpaper-media').currentSrc), true)
  const compareGeometry = await curtain.boundingBox()
  const knob = await divider.boundingBox()
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2)
  await page.mouse.down()
  await page.mouse.move(compareGeometry.x + compareGeometry.width * .7, knob.y + knob.height / 2, { steps: 5 })
  await page.mouse.up()
  assert.equal(await divider.getAttribute('aria-valuenow'), '70')
  await divider.press('Home')
  assert.equal(await divider.getAttribute('aria-valuenow'), '10')
  const points = [0.84, 0.96].map(fraction => Math.round(compareGeometry.x + compareGeometry.width * fraction))
  points.push(Math.floor(compareGeometry.x / 2))
  const sample = async path => {
    const png = await page.screenshot(path ? { path } : {})
    return page.evaluate(async ({ png, points }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width; canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      bitmap.close()
      return points.map(x => [...ctx.getImageData(x, 575, 1, 1).data])
    }, { png: png.toString('base64'), points })
  }
  const beforeCut = await sample()
  await divider.press('End')
  assert.equal(await divider.getAttribute('aria-valuenow'), '90')
  const afterCut = await sample(join(output, 'wallpaper-comparison.png'))
  const difference = (before, after) => before.slice(0, 3).reduce((sum, color, index) => sum + Math.abs(color - after[index]), 0)
  assert.ok(difference(beforeCut[0], afterCut[0]) > 25, JSON.stringify({ beforeCut, afterCut, points }))
  assert.ok(difference(beforeCut[1], afterCut[1]) < 8, JSON.stringify({ beforeCut, afterCut, points }))
  assert.ok(difference(beforeCut[2], afterCut[2]) < 8, JSON.stringify({ beforeCut, afterCut, points }))
  assert.equal(await rawImage.evaluate(image => getComputedStyle(image).pointerEvents), 'none')
  assert.equal(await page.locator('[data-prism-conversation-surface]').first().evaluate(element => getComputedStyle(element).clipPath), 'none')
  await divider.press('Escape')
  await rawImage.waitFor({ state: 'detached' })
  assert.equal(await hud('compare').evaluate(button => document.activeElement === button), true)
  assert.equal((await rpc('get-config')).revision, compareRevision)
  evidence.comparison = { pointer: 70, keyboard: [10, 90], beforeCut, afterCut, focusRestored: true, persisted: false }
  await hud('compare').click()
  await divider.waitFor({ state: 'visible' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => {
    const rect = document.querySelector('#ag-prism-wp-split-curtain')?.getBoundingClientRect()
    return rect && rect.width > 0 && rect.right <= innerWidth + 1
  })
  await divider.press('Home')
  const narrow = await divider.boundingBox()
  assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 390)
  evidence.comparison.narrow = narrow
  await page.setViewportSize({ width: 1440, height: 1000 })
  await hud('close').click()
  await divider.waitFor({ state: 'detached' })
  // Record delivery across settings hydration/viewport reflow separately from
  // the async Host refresh, so a missed pointer activation cannot look like a HUD failure.
  const reopenRequests = []
  const recordReopen = request => {
    if (request.url().endsWith('/prism-api/wallpaper/rpc')) reopenRequests.push(request.postDataJSON()?.action)
  }
  page.on('request', recordReopen)
  await page.evaluate(() => {
    window.__prismHudReopenEvents = []
    window.__prismHudReopenCapture = event => {
      const button = event.target.closest?.('[data-prism-wallpaper-hud-open]')
      if (button) window.__prismHudReopenEvents.push({ type: event.type, connected: button.isConnected })
    }
    for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, window.__prismHudReopenCapture, true)
  })
  await (await settings()).locator('[data-prism-wallpaper-hud-open]').click()
  try {
    await dialog.waitFor({ state: 'hidden' })
    await hud('peek').waitFor({ state: 'visible' })
  } finally {
    page.off('request', recordReopen)
    evidence.hudReopen = { requests: reopenRequests, ...await page.evaluate(() => {
      for (const type of ['pointerdown', 'pointerup', 'click']) document.removeEventListener(type, window.__prismHudReopenCapture, true)
      return { events: window.__prismHudReopenEvents, hudPresent: Boolean(document.querySelector('[data-testid="prism-wallpaper-hud"]')) }
    }) }
  }
  checks.push('the original split curtain reveals the actual still image without clipping native controls, accepts pointer and keyboard input, and removes the preview without saving')

  const parallaxStage = page.locator('#ag-prism-wallpaper-root > .ag-prism-wp-stage')
  await page.mouse.move(375, 275)
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root > .ag-prism-wp-stage')?.style.transform.includes('scale(1.022)'))
  const parallaxLeft = await parallaxStage.evaluate(stage => stage.style.transform)
  await page.mouse.move(1110, 680)
  await page.waitForFunction(previous => document.querySelector('#ag-prism-wallpaper-root > .ag-prism-wp-stage')?.style.transform !== previous, parallaxLeft)
  const parallaxRight = await parallaxStage.evaluate(stage => stage.style.transform)
  assert.match(parallaxLeft, /^translate3d\([1-9]/)
  assert.match(parallaxRight, /^translate3d\(-/)
  await page.keyboard.down('Alt')
  await page.keyboard.down('Shift')
  await page.keyboard.down('p')
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-prism-wallpaper-peek'))
  assert.equal(await parallaxStage.evaluate(stage => stage.style.transform), '')
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#ag-prism-wallpaper-root img')).opacity) > 0.999)
  await page.keyboard.up('Shift')
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-wallpaper-peek'))
  await page.keyboard.up('p')
  await page.keyboard.up('Alt')
  const editor = page.locator('[data-composer-card] [contenteditable="true"]').first()
  await editor.focus()
  await page.keyboard.down('Alt')
  await page.keyboard.down('Shift')
  await page.keyboard.down('p')
  assert.equal(await page.locator('html').evaluate(root => root.hasAttribute('data-prism-wallpaper-peek')), false)
  await page.keyboard.up('p'); await page.keyboard.up('Shift'); await page.keyboard.up('Alt')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'off'
    || document.documentElement.getAttribute('data-ag-cs-motion-level') === 'off')
  await page.mouse.move(560, 280)
  assert.equal(await parallaxStage.evaluate(stage => stage.style.transform), '')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') !== 'off'
    && document.documentElement.getAttribute('data-ag-cs-motion-level') !== 'off')
  evidence.parallaxAndPeek = { parallaxLeft, parallaxRight, reducedMotionClearsShift: true, shortcutReleasedOnModifier: true, editorKeepsFocus: true }
  checks.push('the native stage follows real pointer motion, clears the shift for peek and reduced motion, and holds Alt+Shift+P outside the editor until the modifier releases')
  await hud('peek').hover(); await page.mouse.down()
  assert.equal(await page.locator('html').evaluate(root => root.hasAttribute('data-prism-wallpaper-peek')), true)
  await page.waitForFunction(() => Math.abs(Number.parseFloat(getComputedStyle(document.querySelector('#ag-prism-wallpaper-root img')).opacity) - 1) < 0.001)
  assert.ok(Math.abs(Number.parseFloat(await page.locator('#ag-prism-wallpaper-root img').evaluate(image => getComputedStyle(image).opacity)) - 1) < 0.001)
  await page.mouse.move(20, 20); await page.mouse.up()
  assert.equal(await page.locator('html').evaluate(root => root.hasAttribute('data-prism-wallpaper-peek')), false)
  await save('set-config', () => hud('power').click())
  assert.equal(await page.locator('#ag-prism-wallpaper-root').count(), 0)
  assert.equal(await page.locator('[style*="--ag-wp-mica"]').count(), 0)
  assert.equal(await page.locator('html').getAttribute('data-ag-wp-mica'), null)
  assert.equal(await hud('power').isVisible(), true)
  await save('set-config', () => hud('power').click())
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960)
  await hud('fold').click(); await hud('expand').click()
  await page.screenshot({ path: join(output, 'hud-desktop.png') })
  checks.push('upstream floating HUD changes real optics, peeks without saving, folds/expands and can re-enable its own wallpaper')

  const studioRevision = (await rpc('get-config')).revision
  await hud('studio').click()
  await dialog.locator('[data-prism-wallpaper-gallery]').waitFor()
  await page.getByTestId('prism-wallpaper-hud').waitFor({ state: 'detached' })
  assert.equal(await dialog.locator('[data-prism-tab="beta"]').getAttribute('aria-selected'), 'true')
  assert.ok(await dialog.locator('[data-prism-wallpaper-hud-open]').evaluate(el => {
    const rect = el.getBoundingClientRect()
    return document.activeElement === el && rect.top >= 0 && rect.bottom <= innerHeight
  }))
  assert.equal((await rpc('get-config')).revision, studioRevision)
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  checks.push('HUD returns to the native settings gallery, focuses the visible wallpaper control and leaves the revision unchanged')
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.getByTestId('prism-wp-home-plaque').waitFor({ state: 'visible' })
  await page.waitForFunction(() => !document.querySelector('.ag-cs-ripple-host'))
  const plaque = page.getByTestId('prism-wp-home-plaque')
  await save('set-config', () => plaque.locator('[data-swatch-index="2"]').click())
  assert.equal((await rpc('get-config')).selectedSwatchIndex, 2)
  await plaque.hover()
  await page.getByTestId('prism-wp-plaque-peek').hover(); await page.mouse.down()
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-prism-wallpaper-peek'))
  await page.mouse.move(20, 20); await page.mouse.up()
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-wallpaper-peek'))
  await page.screenshot({ path: join(output, 'home-plaque-desktop.png') })
  evidence.homePlaque = { desktop: await plaque.boundingBox(), background: await page.evaluate(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root'), media = root.querySelector('img')
    return { wallpaper: document.documentElement.getAttribute('data-ag-cs-wallpaper'),
      active: document.documentElement.getAttribute('data-ag-prism-wallpaper'),
      root: root.getBoundingClientRect().toJSON(), media: media.getBoundingClientRect().toJSON(),
      opacity: getComputedStyle(media).opacity, position: getComputedStyle(root).position }
  }) }
  await page.setViewportSize({ width: 390, height: 844 })
  evidence.homePlaque.narrow = await plaque.boundingBox()
  assert.ok(evidence.homePlaque.narrow.x >= 0 && evidence.homePlaque.narrow.x + evidence.homePlaque.narrow.width <= 391)
  const narrowComposer = await page.locator('[data-composer-card]').boundingBox()
  assert.ok(evidence.homePlaque.narrow.y + evidence.homePlaque.narrow.height < narrowComposer.y, 'Plaque must leave the native narrow editor reachable')
  await page.screenshot({ path: join(output, 'home-plaque-390.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await plaque.hover()
  await save('set-config', () => page.getByTestId('prism-wp-plaque-hide').click())
  await plaque.waitFor({ state: 'detached' })
  assert.equal((await rpc('get-config')).homePlaque, false)
  await settings(); await dialog.locator('[data-prism-wallpaper-hud-open]').click()
  await hud('adv-toggle').click()
  await save('set-config', () => hud('home-plaque').click())
  await hud('close').click()
  await plaque.waitFor({ state: 'visible' })
  if (!await page.locator('[data-sidebar-new-session]').first().isVisible()) await page.locator('[data-sidebar-opener]').click()
  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-root]').getByText(/^RC8 原生会话验收/).filter({ visible: true }).first().click()
  await plaque.waitFor({ state: 'hidden' })
  await page.locator('[data-prism-theme-toggle]').focus()
  await page.keyboard.down('Alt'); await page.keyboard.down('Shift'); await page.keyboard.down('KeyV')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-wp-admire') === '1')
  await page.waitForTimeout(300)
  await page.keyboard.up('KeyV'); await page.keyboard.up('Shift'); await page.keyboard.up('Alt')
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-wp-admire'))
  checks.push('native home plaque swatches and dismissal persist, the HUD restores it, it fits 390px and hides in chats; trusted admire keys release cleanly')
  await settings(); await dialog.locator('[data-prism-wallpaper-hud-open]').click()

  peer = await context.newPage(); peer.setDefaultTimeout(30_000)
  await peer.goto(url, { waitUntil: 'domcontentloaded' })
  await peer.waitForFunction(() => Boolean(document.querySelector('#ag-prism-wallpaper-root')), undefined, { timeout:30_000 })
  await page.bringToFront()
  await save('set-config', () => hud('mood-immersive').click())
  await peer.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root')?.dataset.prismWallpaperMood === 'immersive')
  checks.push('a second real Harness window restores the selected stage and receives HUD saves through peer invalidation')
  await peer.close(); peer = undefined

  await page.setViewportSize({ width: 390, height: 844 })
  const toolbar = page.getByTestId('prism-wallpaper-hud')
  const toolbarRect = await toolbar.boundingBox()
  assert.ok(toolbarRect && toolbarRect.x >= 0 && toolbarRect.x + toolbarRect.width <= 391
    && toolbarRect.y >= 0 && toolbarRect.y + toolbarRect.height <= 845, 'The complete styled HUD stays in the viewport')
  await page.screenshot({ path: join(output, 'hud-390.png') })
  await hud('close').click()
  await settings()
  await page.locator('[data-prism-wallpaper-gallery]').scrollIntoViewIfNeeded()
  const geometry = await page.locator('[data-prism-wallpaper-gallery-search]').evaluate(element => {
    const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height, left: rect.left, right: rect.right }
  })
  assert.ok(geometry.height > 20 && geometry.height < 60, 'Search remains one row tall in a column layout')
  assert.ok(geometry.left >= 0 && geometry.right <= 391)
  await page.screenshot({ path: join(output, 'gallery-390.png') })
  evidence.narrowSearch = geometry
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960)
  const reloaded = await rpc('get-config')
  assert.equal(reloaded.directorMood, 'immersive'); assert.equal(reloaded.stage, 'island')
  assert.ok(reloaded.library.favorites.includes(`recent:${entry.id}`))
  assert.equal(await page.getByTestId('prism-wallpaper-hud').count(), 0)
  checks.push('390px gallery/search and HUD stay in the viewport; optics and favorites survive reload without auto-opening the toolbar')

  await page.setViewportSize({ width: 1440, height: 1000 })
  const videoPath = join(mediaDirectory, 'Gallery loop.webm')
  await writeFile(videoPath, Buffer.from(movie, 'base64'))
  await page.evaluate(() => {
    window.__prismWallpaperReadbacks = { ambient: 0, mica: 0 }
    window.__prismVideoEvents = []
    const traceVideo = event => {
      const video = event.target
      if (!(video instanceof HTMLVideoElement) || !video.closest('#ag-prism-wallpaper-root')) return
      window.__prismVideoEvents.push([event.type, video.readyState, video.networkState, video.paused, video.error?.code])
      if (window.__prismVideoEvents.length > 30) window.__prismVideoEvents.shift()
    }
    for (const name of ['loadstart', 'loadedmetadata', 'play', 'playing', 'pause', 'error', 'stalled']) {
      document.addEventListener(name, traceVideo, true)
    }
    const original = CanvasRenderingContext2D.prototype.getImageData
    CanvasRenderingContext2D.prototype.getImageData = function(...args) {
      if (this.canvas.width === 16 && this.canvas.height === 9) window.__prismWallpaperReadbacks.ambient++
      if (this.canvas.width === 30 && this.canvas.height === 17) window.__prismWallpaperReadbacks.mica++
      return original.apply(this, args)
    }
  })
  await settings()
  await dialog.getByPlaceholder('本地图片或视频路径', { exact: true }).fill(videoPath)
  assert.equal((await save('set-config', () => dialog.locator('[data-prism-wallpaper-apply]').click())).mediaType, 'video')
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.readyState >= 2 && !document.querySelector('#ag-prism-wallpaper-root video').paused)
  await page.waitForFunction(() => window.__prismWallpaperReadbacks.ambient > 0 && window.__prismWallpaperReadbacks.mica > 0)
  evidence.videoSamples = await page.evaluate(() => ({ ...window.__prismWallpaperReadbacks,
    ambientPainted: Boolean(document.querySelector('.ag-prism-wp-ambient')?.style.backgroundImage),
    sharedFrame: document.querySelector('#ag-prism-wallpaper-root video').__agRvfcHandle > 0 }))
  assert.equal(evidence.videoSamples.ambientPainted, true)
  assert.equal(evidence.videoSamples.sharedFrame, true)
  const video = await page.locator('#ag-prism-wallpaper-root video').elementHandle()
  const selectActivity = async mode => {
    const panel = await settings()
    const saved = await save('set-config', () => panel.locator('[data-prism-wallpaper-field="vibe"]').selectOption(mode))
    assert.equal(saved.vibe, mode)
    await panel.getByRole('button', { name: '关闭', exact: true }).first().click()
    await panel.waitFor({ state: 'hidden' })
  }
  await selectActivity('static')
  await page.waitForFunction(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root')
    return root && JSON.parse(root.dataset.prismWallpaperLiving ?? '{}').ambilightActive === false
  })
  await page.mouse.move(840, 300)
  await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))))
  assert.equal(await parallaxStage.evaluate(stage => stage.style.transform), '')
  await selectActivity('ambient')
  await page.mouse.move(760, 350)
  await page.waitForFunction(() => {
    const root = document.querySelector('#ag-prism-wallpaper-root')
    return root?.querySelector('.ag-prism-wp-stage')?.style.transform.includes('scale(1.022)')
      && JSON.parse(root.dataset.prismWallpaperLiving ?? '{}').ambilightActive === true
  })
  await selectActivity('reactive')
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').evaluate((element, originalVideo) => element === originalVideo, video), true)
  assert.equal((await rpc('get-config')).vibe, 'reactive')
  evidence.wallpaperActivity = { staticClearsPointer: true, staticStopsAmbilight: true, ambientRestoresBoth: true, reactiveSaved: true, sameVideo: true }
  checks.push('native wallpaper activity switches static, ambient and reactive through Host persistence and preserves the real WebM decoder')
  await settings()
  await dialog.locator('[data-prism-tab="all"]').click()
  await selectPerformance('performance')
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === true)
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').evaluate((element, originalVideo) => element === originalVideo, video), true)
  await selectPerformance('balanced')
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === false)
  checks.push('native performance mode pauses the actual WebM decoder and balanced mode resumes the same video element')
  await page.evaluate(() => {
    window.__prismWallpaperThemeEvidence = { animations: [], pauses: [] }
    const original = document.documentElement.animate
    document.documentElement.animate = function(keyframes, options) {
      if (options?.pseudoElement === '::view-transition-new(root)') window.__prismWallpaperThemeEvidence.animations.push({ keyframes, options })
      return original.call(this, keyframes, options)
    }
    window.__prismWallpaperCaptureObserver = new MutationObserver(() => {
      window.__prismWallpaperThemeEvidence.pauses.push({ capture: document.documentElement.hasAttribute('data-prism-theme-transition'), paused: document.querySelector('#ag-prism-wallpaper-root video')?.paused })
    })
    window.__prismWallpaperCaptureObserver.observe(document.querySelector('#ag-prism-wallpaper-root'), { attributes: true, attributeFilter: ['data-paused'] })
  })
  const preference = await page.locator('[data-prism-theme-toggle]').getAttribute('data-preference')
  await page.locator('[data-prism-theme-toggle]').click()
  await page.waitForFunction(() => window.__prismWallpaperThemeEvidence.animations.length > 0 && !document.documentElement.hasAttribute('data-prism-theme-transition'))
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === false)
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').evaluate((element, originalVideo) => element === originalVideo, video), true)
  evidence.theme = await page.evaluate(() => window.__prismWallpaperThemeEvidence)
  assert.equal(evidence.theme.animations[0].options.duration, 360)
  assert.ok(evidence.theme.pauses.some(sample => sample.capture && sample.paused))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-motion') === 'off'
    || document.documentElement.getAttribute('data-ag-cs-motion-level') === 'off')
  const animationsBefore = evidence.theme.animations.length
  await page.locator('[data-prism-theme-toggle]').click()
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-theme-transition'))
  assert.equal(await page.evaluate(() => window.__prismWallpaperThemeEvidence.animations.length), animationsBefore)
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').evaluate((element, originalVideo) => element === originalVideo, video), true)
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-wp-mica')
    && !document.querySelector('#ag-prism-wallpaper-root video').__agRvfcHandle)
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').evaluate(element => element.paused), true)
  if (preference === 'system') await page.locator('[data-prism-theme-toggle]').click({ button: 'right' })
  // The second click restores an explicit starting preference; system needs its own command.
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-theme-transition'))
  await page.evaluate(() => { window.__prismWallpaperCaptureObserver.disconnect() })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  checks.push('real WebM shares Mica/ambient frame sampling and paints environment light; a 360ms native reveal pauses/resumes the same decoder and reduced motion releases the sampler')
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === false)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === true)
  await page.evaluate(() => {
    const video = document.querySelector('#ag-prism-wallpaper-root video')
    const originalPlay = video.play
    window.__prismVideoPolicyProbe = { attempts: 0, rejected: 0, trusted: false }
    video.play = function() {
      const probe = window.__prismVideoPolicyProbe
      probe.attempts++
      if (probe.attempts === 1) {
        probe.rejected++
        return Promise.reject(new DOMException('Synthetic browser autoplay policy', 'NotAllowedError'))
      }
      return originalPlay.call(this)
    }
    const trustedKey = event => {
      if (!event.isTrusted) return
      window.__prismVideoPolicyProbe.trusted = true
      document.removeEventListener('keydown', trustedKey, true)
    }
    document.addEventListener('keydown', trustedKey, true)
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForFunction(() => window.__prismVideoPolicyProbe.attempts === 1)
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) {
      window.dispatchEvent(new Event('focus'))
      document.body.setAttribute('data-prism-synthetic-mutation', String(i))
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', bubbles: true }))
  })
  await page.waitForTimeout(250)
  assert.equal(await page.evaluate(() => window.__prismVideoPolicyProbe.attempts), 1)
  await page.keyboard.press('Control')
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.paused === false)
  evidence.videoPlaybackPolicy = await page.evaluate(() => window.__prismVideoPolicyProbe)
  assert.deepEqual(evidence.videoPlaybackPolicy, { attempts: 2, rejected: 1, trusted: true })
  await page.evaluate(() => document.body.removeAttribute('data-prism-synthetic-mutation'))
  checks.push('a synthetic NotAllowedError remains quiet across DOM/focus and untrusted events; a trusted keyboard gesture resumes real WebM playback once')

  // Exercise the portable static-image tier of upstream's depth sandwich with
  // a deterministic foreground silhouette that overlaps the native home plaque.
  // This uses only a local generated PNG and never submits a model prompt.
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.getByTestId('prism-wp-home-plaque').waitFor({ state: 'visible' })
  const depthImage = await page.evaluate(() => {
    const plaque = document.getElementById('ag-prism-wp-plaque').getBoundingClientRect()
    const canvas = document.createElement('canvas'); canvas.width = innerWidth; canvas.height = innerHeight
    const context = canvas.getContext('2d')
    context.fillStyle = '#183452'; context.fillRect(0, 0, canvas.width, canvas.height)
    // An uncropped still with one connected subject and partial plaque overlap:
    // the original analyzer retains all four gates, including 10–38% overlap.
    context.fillStyle = '#f2bc49'
    context.fillRect(plaque.right - plaque.width * 0.32, canvas.height * 0.26,
      canvas.width * 0.35, canvas.height * 0.70)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const depthPath = join(mediaDirectory, 'Foreground depth.png')
  await writeFile(depthPath, Buffer.from(depthImage, 'base64'))
  const depthConfig = await save('set-config', () => rpc('set-config', { enabled: true, source: 'local', mediaPath: depthPath,
    depthSandwich: 'auto', homePlaque: true, stage: 'melt', directorMood: 'auto', fit: 'cover' }))
  assert.equal(depthConfig.mediaPath, depthPath)
  assert.equal(depthConfig.mediaType, 'image')
  // A direct Host RPC writes storage; the settings UI normally publishes its
  // local confirmation. Reload deliberately exercises the real bootstrap path.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth > 0)
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-wp-depth-sandwich') === 'on'
    && document.querySelector('#ag-prism-wp-fg-canvas')?.width > 0)
  await page.waitForFunction(() => Number(getComputedStyle(document.getElementById('ag-prism-wp-fg-canvas')).opacity) > 0.99)
  evidence.depthSandwich = await page.locator('#ag-prism-wp-fg-canvas').evaluate(canvas => {
    const context = canvas.getContext('2d'), pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let painted = false
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index] > 0) { painted = true; break }
    return { width: canvas.width, height: canvas.height, painted,
      rootState: document.documentElement.getAttribute('data-ag-wp-depth-sandwich'),
      state: JSON.parse(document.getElementById('ag-prism-wallpaper-root').dataset.prismWallpaperLiving).depthSandwich,
      clip: canvas.style.clipPath, pointerEvents: getComputedStyle(canvas).pointerEvents,
      transform: canvas.style.transform,
      clipRight: canvas.getBoundingClientRect().right - Number.parseFloat(canvas.style.clipPath.split(' ')[1]),
      composerLeft: document.querySelector('[data-composer-card]').getBoundingClientRect().left,
      plaque: document.getElementById('ag-prism-wp-plaque')?.getBoundingClientRect().toJSON() }
  })
  assert.ok(evidence.depthSandwich.width > 0 && evidence.depthSandwich.height > 0 && evidence.depthSandwich.painted)
  assert.equal(evidence.depthSandwich.state.tier, 'tier2-auto')
  assert.equal(evidence.depthSandwich.state.reason, '4gate-passed')
  assert.equal(evidence.depthSandwich.pointerEvents, 'none')
  assert.match(evidence.depthSandwich.clip, /^inset\(/)
  assert.ok(evidence.depthSandwich.clipRight <= evidence.depthSandwich.composerLeft + 0.5)
  await page.mouse.move(700, 250)
  assert.equal(await page.locator('#ag-prism-wp-fg-canvas').evaluate(canvas => canvas.style.transform), '')
  await page.screenshot({ path: join(output, 'depth-sandwich-home.png') })
  const depthDialog = await settings()
  await depthDialog.locator('[data-prism-wallpaper-hud-open]').click()
  await depthDialog.waitFor({ state: 'hidden' })
  if (!await hud('depth-sandwich').isVisible()) await hud('adv-toggle').click()
  await hud('depth-sandwich').waitFor({ state: 'visible' })
  await save('set-config', () => hud('depth-sandwich').click())
  await page.waitForFunction(() => !document.getElementById('ag-prism-wp-fg-canvas'))
  assert.equal(await page.locator('html').getAttribute('data-ag-wp-depth-sandwich'), 'off')
  await save('set-config', () => hud('depth-sandwich').click())
  await page.waitForFunction(() => document.getElementById('ag-prism-wp-fg-canvas')?.width > 0)
  await hud('close').click()
  await page.locator('[data-sidebar-root]').getByText(/^RC8 原生会话验收/).filter({ visible: true }).first().click()
  await page.waitForFunction(() => !document.getElementById('ag-prism-wp-fg-canvas'))
  assert.equal(await page.locator('html').getAttribute('data-ag-wp-depth-sandwich'), 'off')
  evidence.depthSandwich.lifecycle = { nativeToggleOff: true, nativeToggleOn: true, releasedOnChat: true }
  checks.push('the original four-gate static depth paints a plaque-clipped foreground, keeps native controls clear, honors its real HUD switch and releases the canvas on chat navigation')

  // Sidecars are discovered by the installed Host from the selected file.
  const beauty = Buffer.from(depthImage, 'base64')
  const depthBytes = depthPng(144, 100)
  const stem = join(mediaDirectory, 'Companion depth')
  await writeFile(`${stem}.png`, beauty)
  await writeFile(`${stem}.depth.png`, depthBytes)
  await writeFile(`${stem}.fg.png`, beauty)
  await save('set-config', () => rpc('set-config', { mediaPath: `${stem}.png`, depthSandwich: 'auto' }))
  await page.locator('[data-sidebar-new-session]').first().click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  const depthTier = tier => page.waitForFunction(tier => {
    const status = JSON.parse(document.getElementById('ag-prism-wallpaper-root')?.dataset.prismWallpaperLiving || '{}')
    return status.depthSandwich?.tier === tier && document.getElementById('ag-prism-wp-fg-canvas')?.width > 0
  }, tier)
  await depthTier('tier1-fg')
  const companionAccess = await page.evaluate(async () => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    const headers = { 'x-prism-token': token }
    const main = await fetch('/prism-api/wallpaper/media', { method: 'HEAD', headers })
    const [id, kinds] = main.headers.get('x-prism-wallpaper-companions').split(':')
    const route = `/prism-api/wallpaper/media/companion/${id}`
    const denied = await fetch(`${route}/fg`, { method: 'HEAD' })
    const depth = await fetch(`${route}/depth`, { headers: { ...headers, Range: 'bytes=0-7' } })
    const stale = await fetch('/prism-api/wallpaper/media/companion/recent-000000000000000000000000/fg', { method: 'HEAD', headers })
    return { kinds, denied: denied.status, range: depth.status, stale: stale.status,
      png: [...new Uint8Array(await depth.arrayBuffer())] }
  })
  assert.deepEqual(companionAccess, { kinds: 'fg,depth', denied: 401, range: 206, stale: 404, png: [137, 80, 78, 71, 13, 10, 26, 10] })
  await writeFile(`${stem}.fg.png`, 'not a PNG')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await depthTier('tier1-depth')
  const depthPainted = await page.locator('#ag-prism-wp-fg-canvas').evaluate(canvas => {
    const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    return { foreground: rgba.some((value, index) => index % 4 === 3 && value > 0),
      background: rgba.some((value, index) => index % 4 === 3 && value === 0) }
  })
  assert.deepEqual(depthPainted, { foreground: true, background: true })
  evidence.companionDepth = { ...companionAccess, foregroundPreferred: true, invalidForegroundFallsBack: true, depthPainted }
  checks.push('protected same-name PNG companions give explicit foreground priority, reject an invalid foreground and paint the real 16-bit depth fallback')

  const masterDialog = await settings()
  await save('set-config', () => card('builtin-daylight-blinds').click())
  await page.addInitScript(() => {
    const stats = window.__prismMaster = { avif: false, depth: false, painted: false }
    const upload = WebGL2RenderingContext.prototype.texImage2D
    WebGL2RenderingContext.prototype.texImage2D = function (...args) {
      const result = upload.apply(this, args)
      if (this.canvas.classList.contains('ag-prism-wp-webgl')) {
        const image = args.find(value => value instanceof HTMLImageElement)
        if (image?.src.startsWith('data:image/avif;')) stats.avif = image.naturalWidth > 0
        if (image?.src.startsWith('data:image/png;')) stats.depth = image.naturalWidth > 0
      }
      return result
    }
    const draw = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      const result = draw.apply(this, args)
      if (this.canvas.classList.contains('ag-prism-wp-webgl') && !this.getParameter(this.FRAMEBUFFER_BINDING)) {
        const pixel = new Uint8Array(4)
        this.readPixels(this.drawingBufferWidth >> 1, this.drawingBufferHeight >> 1, 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel)
        stats.painted ||= pixel[3] > 0 && pixel.slice(0, 3).some(channel => channel > 0)
      }
      return result
    }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__prismMaster.avif && window.__prismMaster.depth && window.__prismMaster.painted
    && document.getElementById('ag-prism-wallpaper-root')?.hasAttribute('data-prism-wallpaper-master'))
  assert.equal(await page.locator('[data-prism-wallpaper-builtin]').evaluate(canvas => getComputedStyle(canvas).visibility), 'hidden')
  evidence.daylightMaster = await page.evaluate(() => window.__prismMaster)
  await page.screenshot({ path: join(output, 'daylight-master.png') })
  fallbackPage = await context.newPage()
  await fallbackPage.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      if (kind === 'webgl2' && this.classList.contains('ag-prism-wp-webgl')) return null
      return original.call(this, kind, ...args)
    }
  })
  await fallbackPage.goto(url, { waitUntil: 'domcontentloaded' })
  await fallbackPage.locator('[data-prism-wallpaper-builtin]').waitFor({ state: 'visible' })
  assert.equal(await fallbackPage.locator('[data-prism-wallpaper-master], .ag-prism-wp-webgl').count(), 0)
  await fallbackPage.close(); fallbackPage = undefined
  await page.bringToFront()
  const masterCanvas = await page.locator('.ag-prism-wp-webgl').elementHandle()
  const nextDialog = await settings()
  await save('set-config', () => card('builtin-liquid-mica').click())
  await page.locator('[data-prism-wallpaper-master], .ag-prism-wp-webgl').waitFor({ state: 'detached' })
  assert.equal(await masterCanvas.evaluate(canvas => canvas.width === 0 && canvas.height === 0), true)
  assert.ok(await nextDialog.locator('[data-prism-wallpaper-gallery]').isVisible())
  evidence.daylightMaster.fallbackVisible = true
  evidence.daylightMaster.releasedOnSourceChange = true
  checks.push('the bundled Daylight Blinds AVIF and depth PNG paint through upstream WebGL, preserve a procedural fallback, and release the stage on source change')

  const liquidKey = 'builtin:liquid-mica'
  const causticsKey = 'builtin:obsidian-caustics'
  async function openRecipeHud() {
    const settingsDialog = await settings()
    await settingsDialog.locator('[data-prism-wallpaper-hud-open]').click()
    await hud('adv-toggle').waitFor({ state: 'visible' })
    if (!await hud('stage-aperture').isVisible()) await hud('adv-toggle').click()
    await hud('stage-aperture').waitFor({ state: 'visible' })
  }
  await openRecipeHud()
  await save('set-config', () => hud('stage-aperture').click())
  const customized = await save('set-config', () => hud('gene-swatch-2').click())
  const liquidRecipe = customized.mediaRecipes[liquidKey]
  assert.equal(liquidRecipe.stage, 'aperture')
  assert.equal(liquidRecipe.selectedSwatchIndex, 2)
  await hud('close').click()
  await settings()
  await save('set-config', () => card('builtin-obsidian-caustics').click())
  await openRecipeHud()
  await save('set-config', () => hud('stage-island').click())
  const caustics = await save('set-config', () => hud('gene-swatch-1').click())
  assert.equal(caustics.mediaRecipes[causticsKey].selectedSwatchIndex, 1)
  await page.waitForFunction(key => {
    const data = document.querySelector('#ag-prism-wallpaper-root')?.dataset.prismWallpaperCurator
    const curator = JSON.parse(data || '{}')
    return curator.mediaKey === key && curator.customized === true
  }, causticsKey)
  const recommendation = await page.locator('#ag-prism-wallpaper-root').evaluate(root => JSON.parse(root.dataset.prismWallpaperCurator))
  const reset = await save('set-config', () => hud('gene-reset').click())
  assert.equal(Object.hasOwn(reset.mediaRecipes, causticsKey), false)
  assert.deepEqual(reset.mediaRecipes[liquidKey], liquidRecipe)
  assert.equal(reset.stage, 'melt')
  assert.equal(reset.opacity, recommendation.recommendedExposure)
  assert.equal(reset.selectedSwatchIndex, 0)
  await page.waitForFunction(key => {
    const curator = JSON.parse(document.querySelector('#ag-prism-wallpaper-root')?.dataset.prismWallpaperCurator || '{}')
    return curator.mediaKey === key && curator.customized === false
  }, causticsKey)
  await hud('close').click()
  const lightDialog = await settings()
  const restoredRecipe = await save('set-config', () => card('builtin-liquid-mica').click())
  assert.equal(restoredRecipe.stage, 'aperture')
  assert.equal(restoredRecipe.selectedSwatchIndex, 2)
  const revisited = await save('set-config', () => card('builtin-obsidian-caustics').click())
  assert.equal(revisited.selectedSwatchIndex, 0)
  assert.equal(Object.hasOwn(revisited.mediaRecipes, causticsKey), false)
  evidence.recipeReset = { appliedRecommendation: true, removedActiveRecipe: true, keptOtherRecipe: true, restoredOtherRecipe: true,
    curatorCustomizesOnlyStoredRecipe: true }
  checks.push('the real curator HUD resets only the active artwork recipe and restores the other artwork customization on return')

  const fit = lightDialog.getByRole('combobox', { name: '填充适配模式' })
  const dim = lightDialog.getByRole('slider', { name: /^深色遮罩浓度/ })
  const convOverlay = revisited.convOverlay
  if (await fit.inputValue() === 'cover') await save('set-config', () => fit.selectOption('contain'))
  await save('set-config', () => fit.selectOption('cover'))
  if (Number(await dim.inputValue()) === 0.45) await save('set-config', () => dim.fill('0.35'))
  await save('set-config', () => dim.fill('0.45'))
  await save('select-recent', () => card(recentId).click())
  await save('set-config', () => fit.selectOption('contain'))
  await save('set-config', () => dim.fill('0.3'))
  const builtinFraming = await save('set-config', () => card('builtin-obsidian-caustics').click())
  assert.equal(builtinFraming.fit, 'cover')
  assert.equal(builtinFraming.dimOverlay, 0.45)
  const artworkFraming = await save('select-recent', () => card(recentId).click())
  assert.equal(artworkFraming.fit, 'contain')
  assert.equal(artworkFraming.dimOverlay, 0.30)
  assert.equal(artworkFraming.convOverlay, convOverlay)
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.style.objectFit === 'contain')
  const fieldReset = await save('reset-optics-field', () => lightDialog.locator('[data-prism-wallpaper-reset-field="fit"]').click())
  assert.equal(fieldReset.fit, 'cover')
  assert.equal(fieldReset.dimOverlay, 0.30)
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.style.objectFit === 'cover')
  const presetReset = await save('reset-media-preset', () => lightDialog.locator('[data-prism-wallpaper-reset-preset]').click())
  assert.equal(presetReset.removed, true)
  assert.equal(Object.hasOwn(presetReset.mediaPresets, presetReset.mediaKey), false)
  assert.equal(Object.hasOwn(presetReset.mediaRecipes, presetReset.mediaKey), false)
  assert.deepEqual(presetReset.mediaPresets[causticsKey], builtinFraming.mediaPresets[causticsKey])
  assert.equal(presetReset.dimOverlay, 0.45)
  assert.equal(presetReset.opacity, 0.36)
  assert.equal(presetReset.blurPx, 0)
  assert.equal(presetReset.convOverlay, convOverlay)
  assert.equal(presetReset.mediaPath, artworkFraming.mediaPath)
  checks.push('individual and whole-preset resets use upstream defaults while retaining the selected artwork and the other saved presets')
  evidence.presetResets = { singleFieldKeptDimming: true, presetRemoved: true, otherPresetRetained: true, opacity: presetReset.opacity, blurPx: presetReset.blurPx }
  await save('set-config', () => card('builtin-obsidian-caustics').click())
  evidence.artworkFraming = { builtinFit: builtinFraming.fit, artworkFit: artworkFraming.fit,
    builtinDim: builtinFraming.dimOverlay, artworkDim: artworkFraming.dimOverlay, conversationSurfacePreserved: true }
  checks.push('real settings and gallery restore each artwork fit and dimming while retaining native conversation opacity')

  const pauseOnLight = lightDialog.locator('[data-prism-wallpaper-field="pauseOnLightTheme"]')
  assert.equal(await pauseOnLight.isChecked(), false)
  await save('set-config', () => pauseOnLight.check())
  await page.keyboard.press('Escape')
  await lightDialog.waitFor({ state: 'hidden' })
  await revealDemonstrationChats(page)
  await page.locator('[data-sidebar-root]').getByText(/^RC8 原生会话验收/).filter({ visible: true }).first().click()
  const toggle = page.locator('[data-prism-theme-toggle]')
  if (await page.locator('html').getAttribute('data-ag-cs-theme') === 'light') {
    await toggle.click()
    await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-theme') === 'dark')
  }
  const beforeLightPreference = await toggle.getAttribute('data-preference')
  const beforeLightWallpaper = await rpc('get-config')
  await save('set-config', () => toggle.click())
  const restore = page.getByTestId('prism-wallpaper-theme-restore')
  await restore.waitFor({ state: 'visible' })
  await page.locator('#ag-prism-wallpaper-root').waitFor({ state: 'detached' })
  assert.equal(await toggle.getAttribute('data-preference'), 'light')
  assert.equal((await rpc('get-config')).enabled, false)
  // Keep the installed action alive past its original six-second deadline.
  await restore.hover()
  await restore.focus()
  await page.mouse.move(1, 1)
  await page.waitForTimeout(6250)
  assert.ok(await restore.evaluate(el => el.isConnected && el === document.activeElement && !el.disabled))
  await save('set-config', () => restore.click())
  await restore.waitFor({ state: 'detached' })
  await page.locator('#ag-prism-wallpaper-root [data-prism-wallpaper-builtin]').waitFor()
  assert.equal(await toggle.getAttribute('data-preference'), beforeLightPreference)
  const recoveredWallpaper = await rpc('get-config')
  assert.equal(recoveredWallpaper.enabled, true)
  assert.equal(recoveredWallpaper.builtinId, beforeLightWallpaper.builtinId)
  await save('set-config', () => toggle.click())
  await restore.waitFor({ state: 'visible' })
  const peerUpdate = await rpc('set-config', { opacity: 0.61 })
  assert.equal(peerUpdate.ok, true)
  await restore.click()
  await restore.waitFor({ state: 'detached' })
  const guardedWallpaper = await rpc('get-config')
  assert.equal(guardedWallpaper.revision, peerUpdate.revision)
  assert.equal(guardedWallpaper.enabled, false)
  assert.equal(await toggle.getAttribute('data-preference'), 'light')
  evidence.lightThemePause = { optIn: true, previousPreference: beforeLightPreference,
    wallpaperRestored: true, sourceRetained: true, staleRestoreRejected: true, focusedAfterPointerExitMs: 6250 }
  checks.push('the opt-in Light switch persists a wallpaper pause, offers native restore, and rejects a stale restore after a separate edit')
  if (checkSharedSize) {
    const inSeason = await page.evaluate(() => {
      const date = new Date()
      return date.getFullYear() === 2026 && date.getMonth() === 11
        || date.getFullYear() === 2027 && date.getMonth() === 0 && date.getDate() === 1
    })
    if (!inSeason) {
      await page.clock.setFixedTime(new Date('2026-12-04T12:00:00+08:00'))
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.locator('[data-sidebar-root]').waitFor()
    }
    const resumeSettings = await settings()
    await resumeSettings.locator('[data-prism-tab="all"]').click()
    await resumeSettings.locator('[data-prism-setting="palette"]').first().waitFor()
    assert.equal(await resumeSettings.locator('[data-prism-wallpaper-override]').count(), 0, 'Wallpaper override hints remain while off')
    await resumeSettings.locator('[data-prism-tab="beta"]').click()
    checks.push('wallpaper override hints are absent from All while wallpaper is off')
    const resumed = await save('set-config', () => resumeSettings.locator('[data-prism-wallpaper-opt="true"]').click())
    assert.equal(resumed.ok, true)
    await page.keyboard.press('Escape')
    await resumeSettings.waitFor({ state: 'hidden' })
    const snow = page.locator('[data-prism-seasonal-snow] canvas')
    const wallpaper = page.locator('#ag-prism-wallpaper-root')
    await snow.waitFor({ state: 'visible' })
    await wallpaper.waitFor({ state: 'visible' })
    await page.waitForFunction(() => {
      const snowRoot = document.querySelector('[data-prism-seasonal-snow]')
      const wallpaperSeat = document.querySelector('#ag-prism-wallpaper-root')?.parentElement
      const rimCard = snowRoot?.closest('[data-composer-card][data-ag-cs-prism-box="1"]')
      return window.__prismNativeSizeObservers.some(observer =>
        observer.targets.has(snowRoot) && observer.targets.has(wallpaperSeat) && observer.targets.has(rimCard))
    })
    const desktop = await snow.evaluate(canvas => canvas.width)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForFunction(width => {
      const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')
      return canvas?.width > 0 && canvas.width < width
    }, desktop)
    const narrow = await snow.evaluate(canvas => canvas.width)
    const hostSurface = await wallpaper.evaluateHandle(root => root.parentElement)
    const stopSettings = await settings()
    await save('set-config', () => stopSettings.locator('[data-prism-wallpaper-opt="false"]').click())
    await page.keyboard.press('Escape')
    await stopSettings.waitFor({ state: 'hidden' })
    await wallpaper.waitFor({ state: 'detached' })
    assert.equal(await hostSurface.evaluate(surface => window.__prismNativeSizeObservers.some(observer =>
      observer.targets.has(surface) && observer.targets.has(document.querySelector('[data-prism-seasonal-snow]')))), false)
    evidence.sharedSize = { desktop, narrow, rimSharesObserver: true, wallpaperReleased: true, snowRetained: await snow.isVisible() }
    assert.equal(evidence.sharedSize.snowRetained, true)
    await hostSurface.dispose()
    checks.push('seasonal snow, wallpaper and the native composer rim share one ResizeObserver, and releasing wallpaper leaves snow active')

    const snowCanvas = await snow.elementHandle()
    await page.mouse.move(24, 70)
    await page.waitForTimeout(2_700)
    const idlePaints = await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas))
    assert.ok(idlePaints > 0)
    await page.waitForTimeout(260)
    assert.ok(await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas)) > idlePaints)
    await page.mouse.move(195, 805)
    await page.waitForFunction(({ canvas, idlePaints }) => canvas.isConnected && window.__prismSnowDraws.get(canvas) > idlePaints,
      { canvas: snowCanvas, idlePaints })
    assert.equal(await snow.evaluate((current, original) => current === original, snowCanvas), true)
    await page.waitForTimeout(2_700)
    const beforeKeyboard = await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas))
    await page.waitForTimeout(260)
    assert.ok(await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas)) > beforeKeyboard)
    await page.locator('[data-composer-card]:visible [data-composer-input][role="textbox"][contenteditable="true"]').first().focus()
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction(({ canvas, beforeKeyboard }) => canvas.isConnected && window.__prismSnowDraws.get(canvas) > beforeKeyboard,
      { canvas: snowCanvas, beforeKeyboard })
    await page.mouse.move(320, 440)
    await page.evaluate(() => { window.__prismSnowWheelTimes.length = 0 })
    for (let index = 0; index < 10; index++) {
      await page.mouse.wheel(0, -24)
      await page.waitForTimeout(38)
    }
    // Pointer activity can raise the paint rate; idle no longer stops snowfall.
    await page.mouse.move(195, 805)
    await page.waitForTimeout(450)
    evidence.snowScrollPacing = await snowCanvas.evaluate(canvas => {
      const wheels = window.__prismSnowWheelTimes
      const frames = window.__prismSnowPaintTimes.get(canvas)
      const first = wheels[0], last = wheels.at(-1)
      const gaps = times => times.slice(1).map((time, index) => time - times[index])
      return { trustedWheels: wheels.length,
        busyGaps: gaps(frames.filter(time => time >= first && time <= last + 150)),
        recoveredGaps: gaps(frames.filter(time => time >= last + 215)) }
    })
    assert.ok(evidence.snowScrollPacing.trustedWheels >= 6)
    assert.ok(evidence.snowScrollPacing.busyGaps.length >= 2)
    assert.ok(evidence.snowScrollPacing.busyGaps.every(gap => gap >= 96))
    assert.ok(evidence.snowScrollPacing.recoveredGaps.some(gap => gap < 86))
    checks.push('trusted native wheel input limits snow paint during activity and the same canvas recovers after the scroll window')
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
      window.dispatchEvent(new Event('blur'))
    })
    coveredRatio = .79
    const beforeBlur = await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas))
    await page.waitForTimeout(1300)
    assert.ok(await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas)) > beforeBlur)
    assert.equal(await page.locator('html').getAttribute('data-prism-motion-occluded'), null)
    coveredRatio = .8
    await page.waitForFunction(() => document.documentElement.getAttribute('data-prism-motion-occluded') === '1')
    await page.waitForTimeout(100)
    const at80 = await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas))
    await page.waitForTimeout(260)
    assert.equal(await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas)), at80)
    coveredRatio = .2
    await page.waitForFunction(({ canvas, at80 }) => !document.documentElement.hasAttribute('data-prism-motion-occluded')
      && window.__prismSnowDraws.get(canvas) > at80, { canvas: snowCanvas, at80 })
    await page.evaluate(() => { document.documentElement.removeAttribute('data-ag-cs-win-blur') })
    evidence.seasonalIdle = { idlePaints, continuedAfterIdle: true, continuedAfterBlur: true,
      coverageFixture: { continuedAt79: true, pausedAt80: true, resumedAt20: true }, sameCanvas: true,
      limits: 'Installed controllers with a deterministic overlap response; real Win32 geometry is checked separately.' }
    checks.push('snow continues beyond idle and blur, pauses at 80% coverage and resumes below the threshold on the same canvas')
    await snowCanvas.evaluate(canvas => { canvas.closest('[data-composer-card]').hidden = true })
    await page.waitForFunction(canvas => !canvas.isConnected, snowCanvas)
    const hiddenPaints = await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas))
    await page.waitForTimeout(160)
    assert.equal(await snowCanvas.evaluate(canvas => window.__prismSnowDraws.get(canvas)), hiddenPaints)
    await page.evaluate(() => { document.querySelector('[data-composer-card][hidden]').hidden = false })
    await page.waitForFunction(({ canvas, hiddenPaints }) => canvas.isConnected && window.__prismSnowDraws.get(canvas) > hiddenPaints,
      { canvas: snowCanvas, hiddenPaints })
    assert.equal(await snow.evaluate((canvas, previous) => canvas === previous, snowCanvas), true)
    evidence.seasonalAttachment = { hiddenComposerDetached: true, paintsStoppedWhileDetached: true, sameCanvasResumed: true,
      limits: 'Installed shared observers react to a controlled hidden attribute on the actual composer, not OS occlusion.' }
    checks.push('hiding the actual native composer detaches snow and stops painting; restoring it resumes the same canvas')
    await snowCanvas.dispose()

    const composerCard = page.locator('[data-composer-card]:visible').filter({
      has: page.locator('[data-composer-input][role="textbox"][contenteditable="true"]'),
    }).first()
    const composer = composerCard.locator('[data-composer-input][role="textbox"][contenteditable="true"]')
    const shedSelector = '.prism-seasonal-overlay > .ag-cs-snow-shed-cv'
    await page.keyboard.press('Escape')
    await composer.click()
    await composer.pressSequentially('native snow shed fixture', { delay: 20 })
    await page.waitForFunction(() => [...document.querySelectorAll('[data-composer-input][role="textbox"]')]
      .some(editor => editor.textContent?.includes('native snow shed fixture')), undefined, { timeout: 5_000 })
    evidence.shedProbe = await page.evaluate(() => {
      const root = document.querySelector('[data-prism-seasonal-snow]')
      const snowCanvas = root?.querySelector('canvas')
      const card = root?.closest('[data-composer-card]')
      const ctx = snowCanvas?.getContext('2d')
      let coveredColumns = 0
      if (ctx && snowCanvas) {
        const width = snowCanvas.width, columns = Math.min(64, width), y0 = Math.floor(snowCanvas.height * .64), y1 = Math.ceil(snowCanvas.height * .8)
        const data = ctx.getImageData(0, y0, width, y1 - y0).data
        for (let column = 0; column < columns; column += 1) {
          const x = Math.floor((column + .5) / columns * width)
          for (let y = 0; y < y1 - y0; y += 2) {
            const offset = (y * width + x) * 4
            if (data[offset + 3] >= 28 && data[offset] + data[offset + 1] + data[offset + 2] >= 420) { coveredColumns++; break }
          }
        }
      }
      const editor = card?.querySelector('[data-composer-input][role="textbox"][contenteditable="true"]')
      return { coverageColumns: coveredColumns, coverage: coveredColumns / 64,
        nativeEditorTextLength: editor?.textContent?.length ?? 0,
        mode: document.documentElement.getAttribute('data-ag-cs-motion'),
        performance: document.documentElement.getAttribute('data-ag-cs-perf-mode') }
    })
    assert.ok(evidence.shedProbe.coverage >= 0.04)
    assert.ok(evidence.shedProbe.nativeEditorTextLength >= 2)
    await page.waitForFunction(selector => {
      const canvas = document.querySelector(selector)
      if (!canvas || canvas.width <= 0 || canvas.height <= 0) return false
      const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
      if (!data) return false
      for (let alpha = 3; alpha < data.length; alpha += 64) if (data[alpha] > 0) return true
      return false
    }, shedSelector, { timeout: 5_000 })
    const shedCanvas = page.locator(shedSelector)
    const shedBounds = await shedCanvas.boundingBox()
    assert.ok(shedBounds && shedBounds.x >= 0 && shedBounds.x + shedBounds.width <= 391)
    const shedPixels = await shedCanvas.evaluate(canvas => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let painted = 0
      for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] > 0) painted += 1
      return { width: canvas.width, height: canvas.height, painted }
    })
    assert.ok(shedPixels.painted > 0)
    await page.waitForSelector(shedSelector, { state: 'detached', timeout: 2_500 })
    evidence.snowShed = { bounds: shedBounds, ...shedPixels, coverage: evidence.shedProbe, released: true }
    checks.push('the original beta.10 snow-coverage sampler paints a caret-local mist/dust canvas at 390px and releases it after its particles fade')

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.locator('[data-sidebar-new-session]').first().click()
    await setHomeLayout('studio')
    const homeSurface = page.locator('.ag-cs-home-panel')
    await homeSurface.waitFor({ state: 'visible' })
    const target = await homeSurface.elementHandle()
    await page.waitForFunction(element => window.__prismNativeVisibilityObservers.some(observer =>
      observer.rootMargin === '0px 0px 0px 0px' && observer.targets.has(element)), target)
    await revealDemonstrationChats(page)
    await page.locator('[data-sidebar-root]').getByText(/^RC8 原生会话验收/).filter({ visible: true }).first().click()
    await page.waitForFunction(element => !element.isConnected && window.__prismNativeVisibilityObservers.every(observer =>
      !observer.targets.has(element)), target)
    await target.dispose()
    evidence.visibility = { homeSurfaceObserved: true, releasedOnNavigation: true }
    checks.push('shared viewport observation releases the detached home surface after native chat navigation')
  }
  const workshopRoot = join(mediaDirectory, 'steamapps', 'workshop', 'content', '431960')
  const videoWorkshopFolder = join(workshopRoot, '31001')
  const workshopVideoPath = join(videoWorkshopFolder, 'motion.webm')
  const workshopCoverPath = join(videoWorkshopFolder, 'preview.png')
  const sceneWorkshopFolder = join(workshopRoot, '31002')
  const webWorkshopFolder = join(workshopRoot, '31003')
  const escapedWorkshopFolder = join(workshopRoot, '31004')
  await Promise.all([videoWorkshopFolder, sceneWorkshopFolder, webWorkshopFolder, escapedWorkshopFolder]
    .map(directory => mkdir(directory, { recursive: true })))
  await Promise.all([
    writeFile(join(videoWorkshopFolder, 'project.json'), JSON.stringify({
      type: 'video', title: 'Workshop lagoon', file: 'motion.webm', tags: ['ocean-light'],
    })),
    writeFile(workshopVideoPath, Buffer.from(movie, 'base64'), { flag: 'wx' }),
    writeFile(workshopCoverPath, Buffer.from(image, 'base64'), { flag: 'wx' }),
    writeFile(join(sceneWorkshopFolder, 'project.json'), JSON.stringify({
      type: 'scene', title: 'Workshop still', file: 'scene.pkg', preview: 'cover.png',
    })),
    writeFile(join(sceneWorkshopFolder, 'cover.png'), Buffer.from(image, 'base64')),
    writeFile(join(sceneWorkshopFolder, 'scene.pkg'), 'Synthetic scene metadata fixture'),
    writeFile(join(webWorkshopFolder, 'project.json'), JSON.stringify({ type: 'web', file: 'index.html' })),
    writeFile(join(webWorkshopFolder, 'preview.png'), Buffer.from(image, 'base64')),
    writeFile(join(escapedWorkshopFolder, 'project.json'), JSON.stringify({ type: 'video', file: '../31001/motion.webm' })),
  ])
  let workshopSettings = await settings()
  const steamFilter = page.locator('[data-prism-wallpaper-gallery-filter="steam"]')
  const workshopVideo = card('steam-31001')
  const workshopScene = card('steam-31002')
  await steamFilter.click()
  assert.equal((await rpc('scan-steam', { root: workshopRoot })).code, 'steam-not-authorized')
  await workshopSettings.getByRole('textbox', { name: 'Steam 创意工坊目录' }).fill(workshopRoot)
  const connected = await save('authorize-steam', () => workshopSettings.getByRole('button', { name: '连接目录', exact: true }).click())
  assert.equal(connected.steamRoot, await realpath(workshopRoot))
  const scanned = await save('scan-steam', () => workshopSettings.getByRole('button', { name: '扫描壁纸', exact: true }).click())
  assert.deepEqual(scanned.items.map(({ id, kind, hasPreview }) => ({ id, kind, hasPreview })), [
    { id: '31001', kind: 'video', hasPreview: true },
    { id: '31002', kind: 'scene', hasPreview: true },
  ])
  assert.ok(scanned.items.every(item => !('projectJsonPath' in item) && !('mediaPath' in item)))
  await page.locator('[data-prism-wallpaper-gallery-filter="steam-media"]').click()
  assert.ok(await workshopVideo.isVisible())
  assert.equal(await workshopScene.count(), 0)
  await page.locator('[data-prism-wallpaper-gallery-filter="scene"]').click()
  assert.ok(await workshopScene.isVisible())
  assert.equal(await workshopVideo.count(), 0)
  await steamFilter.click()
  assert.ok(await workshopScene.isVisible() && await workshopVideo.isVisible())
  checks.push('Workshop media and scene shortcuts isolate the corresponding scanned artwork and the directory view restores both')
  await workshopScene.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('[data-prism-wallpaper-gallery-card="steam-31002"] img')?.naturalWidth === 960)
  const previewAccess = await page.evaluate(async version => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    const route = '/prism-api/wallpaper/media/steam/' + version + '/31002'
    const denied = await fetch(route)
    const range = await fetch(route, { headers: { 'X-Prism-Token': token, Range: 'bytes=0-7' } })
    return { denied: denied.status, status: range.status, bytes: [...new Uint8Array(await range.arrayBuffer())] }
  }, scanned.version)
  assert.deepEqual(previewAccess, { denied: 401, status: 206, bytes: [137, 80, 78, 71, 13, 10, 26, 10] })
  const workshopSceneFilter = page.locator('[data-prism-workshop-filter="scene"]')
  const workshopAllFilter = page.locator('[data-prism-workshop-filter="all"]')
  const savedSceneFilter = await save('set-config', () => workshopSceneFilter.click())
  assert.equal(savedSceneFilter.steamFilter, 'scene')
  await workshopVideo.waitFor({ state: 'detached' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  workshopSettings = await settings()
  await steamFilter.click()
  await page.locator('[data-prism-workshop-filter="scene"][aria-pressed="true"]').waitFor()
  assert.equal(await workshopVideo.count(), 0)
  assert.equal(await workshopScene.isVisible(), true)
  await save('set-config', () => workshopAllFilter.click())
  await workshopVideo.waitFor()
  const search = page.locator('[data-prism-wallpaper-gallery-search]')
  await search.fill('ocean-light')
  assert.equal(await workshopScene.count(), 0)
  assert.equal(await workshopVideo.isVisible(), true)
  await search.fill('')
  await save('toggle-favorite', () => workshopScene.locator('..').getByRole('button', { name: '收藏', exact: true }).click())
  await page.locator('[data-prism-wallpaper-gallery-filter="fav"]').click()
  assert.equal(await workshopVideo.count(), 0)
  assert.equal(await workshopScene.isVisible(), true)
  await steamFilter.click()
  const beforeVideo = await rpc('get-config')
  // Keep the scanned video card mounted. Hide only this run's clip before its first playback.
  const scannedVideo = scanned.items.find(item => item.id === '31001')
  assert.ok(scannedVideo.mediaId)
  assert.equal(await workshopVideo.getAttribute('aria-pressed'), 'false')
  const parkedVideo = join(videoWorkshopFolder, 'motion.webm.offline')
  await rename(workshopVideoPath, parkedVideo)
  try {
    const selectedCover = await save('select-steam', () => workshopVideo.click())
    assert.equal(selectedCover.mediaType, 'image')
    assert.equal(selectedCover.mediaPath, await realpath(workshopCoverPath))
    assert.equal(selectedCover.steamArtworkId, scannedVideo.id)
    assert.equal(selectedCover.steamSceneId, '')
    assert.ok(selectedCover.activeRecentId)
    assert.notEqual(selectedCover.activeRecentId, scannedVideo.mediaId)
    await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img.ag-prism-wallpaper-media')?.naturalWidth === 960)
    await workshopVideo.getByText('✓', { exact: true }).waitFor()
    assert.equal(await workshopVideo.getAttribute('aria-pressed'), 'true')
    assert.equal(await workshopScene.getAttribute('aria-pressed'), 'false')
  } finally {
    await rename(parkedVideo, workshopVideoPath)
  }
  const selectedVideo = await save('select-steam', () => workshopVideo.click())
  assert.equal(selectedVideo.mediaType, 'video')
  assert.equal(selectedVideo.mediaPath, await realpath(workshopVideoPath))
  assert.equal(selectedVideo.activeRecentId, scannedVideo.mediaId)
  assert.equal(selectedVideo.library.recent[0].name, 'Workshop lagoon')
  assert.equal(selectedVideo.steamArtworkId, '31001')
  assert.equal(selectedVideo.steamSceneId, '')
  assert.equal(selectedVideo.opacity, 0.69)
  assert.equal(selectedVideo.fit, 'contain')
  assert.equal(selectedVideo.convOverlay, beforeVideo.convOverlay)
  const videoPreset = selectedVideo.mediaPresets['steam:31001']
  assert.deepEqual([videoPreset.opacity, videoPreset.exposure, videoPreset.convOverlay], [0.42, 0.69, 0.39])
  await page.waitForFunction(path => document.querySelector('input[placeholder="本地图片或视频路径"]')?.value === path
    && document.querySelector('[data-prism-wallpaper-gallery-card="steam-31001"]')?.getAttribute('aria-pressed') === 'true', selectedVideo.mediaPath)
  const sceneKey = 'steam:31002', sceneAlias = 'steam-scene:12345678901234567890'
  const seededScene = await rpc('set-config', { expectedRevision: selectedVideo.revision,
    slots: { light: { source: { kind: 'steam', steamId: '31002', mediaType: 'scene', sceneId: sceneAlias.slice(12) } } },
    mediaRecipes: { [sceneAlias]: { exposure: 0.61, customized: true, updatedAt: 4 } },
    mediaPresets: { [sceneAlias]: { scale: 1.6, focalX: 0.64, updatedAt: 4 } } })
  assert.equal(seededScene.ok, true)
  assert.equal(seededScene.mediaPath, selectedVideo.mediaPath)
  assert.equal(seededScene.legacyLightSlot.exposure, 0.61)
  assert.equal(seededScene.mediaRecipes[sceneKey].updatedAt, 4)
  assert.ok(seededScene.mediaPresets[sceneKey].updatedAt > 4)
  assert.ok(!Object.hasOwn(seededScene.mediaPresets, sceneAlias))
  await workshopSettings.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.waitForFunction(() => {
    const video = document.querySelector('#ag-prism-wallpaper-root video')
    return video?.readyState >= 2 && !video.paused && video.videoWidth === 320
  })
  evidence.workshopCoverFallback = { artworkId: scannedVideo.id, mediaIdChanged: true, checked: true, sceneUnselected: true, videoRestored: true }
  checks.push('a missing Workshop video falls back to its cover with only the scanned video card checked, then plays from the restored file without rescanning')
  evidence.workshopVideoIdentity = { selectedFromGallery: true, artworkId: selectedVideo.steamArtworkId,
    exposure: selectedVideo.opacity, fit: selectedVideo.fit,
    savedPreset: { opacity: videoPreset.opacity, exposure: videoPreset.exposure, convOverlay: videoPreset.convOverlay },
    nativeConversationOpacityRetained: true, filterSurvivedReload: true, decoded: true }
  checks.push('the native Workshop gallery remembers its saved filter and decodes a video with the preset saved under its upstream Steam artwork ID')
  await page.setViewportSize({ width: 390, height: 844 })
  let narrowWorkshop = await settings()
  await steamFilter.click()
  await workshopScene.scrollIntoViewIfNeeded()
  const narrowBounds = await workshopScene.boundingBox()
  assert.ok(narrowBounds && narrowBounds.x >= 0 && narrowBounds.x + narrowBounds.width <= 391)
  const selectedStill = await save('select-steam', () => workshopScene.click())
  assert.equal(selectedStill.mediaType, 'image')
  assert.equal(selectedStill.library.recent[0].name, 'Workshop still')
  assert.equal(selectedStill.opacity, 0.61)
  assert.equal(selectedStill.scale, 1.6)
  assert.equal(selectedStill.focalX, 0.64)
  assert.ok(selectedStill.mediaPresets[sceneKey].updatedAt >= seededScene.mediaPresets[sceneKey].updatedAt)
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img')?.naturalWidth === 960
    && !document.querySelector('#ag-prism-wallpaper-root video'))
  const resetScene = await rpc('reset-media-preset', { expectedRevision: selectedStill.revision, mediaKey: sceneAlias })
  assert.equal(resetScene.ok, true)
  assert.equal(resetScene.mediaKey, sceneKey)
  assert.equal(resetScene.mediaPath, selectedStill.mediaPath)
  assert.ok(!Object.hasOwn(resetScene.mediaPresets, sceneKey))
  assert.ok(!Object.hasOwn(resetScene, 'scale'))
  evidence.workshopPresetCompatibility = { retainedActiveVideo: true, lightPresetRefreshedOnSelection: true,
    selectedSceneFromGallery: true, restoredExposure: selectedStill.opacity, restoredScale: selectedStill.scale,
    restoredFocalX: selectedStill.focalX, resetByLegacyAlias: true }
  checks.push('an inactive Workshop scene alias refreshes its preset, restores the saved recipe and framing on native gallery selection, and resets the same artwork by its legacy ID')
  // The direct compatibility RPC is external to Settings' captured revision.
  await page.reload({ waitUntil: 'domcontentloaded' })
  narrowWorkshop = await settings()
  await steamFilter.click()
  const disconnect = await save('authorize-steam', () => narrowWorkshop.getByRole('button', { name: '断开目录', exact: true }).click())
  assert.equal(disconnect.steamRoot, '')
  assert.equal(disconnect.mediaPath, selectedStill.mediaPath)
  await workshopScene.waitFor({ state: 'detached' })
  const revokedPreview = await page.evaluate(async version => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]').content
    return (await fetch('/prism-api/wallpaper/media/steam/' + version + '/31002', { headers: { 'X-Prism-Token': token } })).status
  }, scanned.version)
  assert.equal(revokedPreview, 404)
  evidence.workshop = {
    importedVideoAndSceneCover: true, protectedPreview: { unauthorized: previewAccess.denied, range: previewAccess.status, revoked: revokedPreview },
    skipsWebAndEscapes: true, tagSearchAndFavorites: true, narrowWidth: 390, localSelectionSurvivesDisconnect: true,
  }
  checks.push('the real Steam gallery connects a local library, guards its thumbnails, filters and favorites work, video decodes, scene cover renders at 390px, and disconnect closes the catalog')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await narrowWorkshop.getByRole('button', { name: '关闭', exact: true }).first().click()

  const retryVideoPath = join(mediaDirectory, 'Recoverable video.webm')
  const blockedVideoPath = join(mediaDirectory, 'Unavailable video.webm')
  const recoveryImagePath = join(mediaDirectory, 'Recoverable image.png')
  await Promise.all([
    writeFile(retryVideoPath, Buffer.from(movie, 'base64')),
    writeFile(blockedVideoPath, Buffer.from(movie, 'base64')),
    writeFile(recoveryImagePath, Buffer.from(image, 'base64')),
  ])
  const mediaRoute = (path, clientUrl) => clientUrl.pathname === '/prism-api/wallpaper/media' && clientUrl.searchParams.get('path') === path
  let retryVideoRequests = 0, blockedVideoRequests = 0
  await page.route(clientUrl => mediaRoute(retryVideoPath, clientUrl), async route => {
    if (++retryVideoRequests === 1) await route.fulfill({ status: 503, body: '' })
    else await route.continue()
  })
  await page.route(clientUrl => mediaRoute(blockedVideoPath, clientUrl), async route => {
    blockedVideoRequests++
    await route.fulfill({ status: 503, body: '' })
  })
  await page.route(clientUrl => mediaRoute(recoveryImagePath, clientUrl), route => route.fulfill({ status: 503, body: '' }))
  const useFile = async path => {
    const panel = await settings()
    await panel.getByPlaceholder('本地图片或视频路径', { exact: true }).fill(path)
    const saved = await save('set-config', () => panel.locator('[data-prism-wallpaper-apply]').click())
    await panel.getByRole('button', { name: '关闭', exact: true }).first().click()
    await panel.waitFor({ state: 'hidden' })
    return saved
  }
  await useFile(retryVideoPath)
  await page.waitForFunction(() => {
    const video = document.querySelector('#ag-prism-wallpaper-root video')
    return video?.videoWidth === 320 && video.readyState >= 2 && !video.paused
  })
  assert.ok(retryVideoRequests >= 2)
  const blocked = await useFile(blockedVideoPath)
  await page.locator('#ag-prism-wallpaper-root[data-prism-wallpaper-render-mode="fallback-builtin"][data-prism-wallpaper-media-fallback="video-stream-blocked"]').waitFor()
  assert.equal(blockedVideoRequests, 2)
  const fallbackSettings = await settings()
  const fallbackStatus = fallbackSettings.locator('[data-prism-wallpaper-summary-state]')
  await fallbackStatus.waitFor()
  assert.equal(await fallbackStatus.getAttribute('data-prism-wallpaper-summary-state'), 'runtimeFallback')
  assert.equal(await fallbackStatus.textContent(), '素材无法显示，已安全切换到内置壁纸')
  await fallbackSettings.getByRole('button', { name: '关闭', exact: true }).first().click()
  const beforeRecovery = await rpc('get-config')
  assert.equal(beforeRecovery.revision, blocked.revision)
  assert.equal(beforeRecovery.source, 'local')
  assert.equal(beforeRecovery.mediaPath, blockedVideoPath)
  assert.equal(await page.locator('#ag-prism-wallpaper-root video').count(), 0)
  await useFile(retryVideoPath)
  await page.waitForFunction(() => {
    const root = document.getElementById('ag-prism-wallpaper-root')
    return root?.querySelector('video')?.videoWidth === 320 && !root.hasAttribute('data-prism-wallpaper-media-fallback')
      && !root.querySelector('[data-prism-wallpaper-builtin]')
  })
  evidence.videoRecovery = { transientRecovered: true, blockedAttempts: blockedVideoRequests, fallbackTemporary: true, nativeSelectionPreserved: true }
  checks.push('a real video retry recovers from a failed media response; repeated failure paints a temporary procedural fallback and preserves the saved artwork')

  const blobRecovery = page.waitForResponse(response => response.url().endsWith('/prism-api/wallpaper/rpc')
    && response.request().postDataJSON()?.action === 'get-media-blob')
  await useFile(recoveryImagePath)
  const recoveredImage = await (await blobRecovery).json()
  assert.equal(recoveredImage.ok, true)
  assert.equal(recoveredImage.base64, image)
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root img[data-render-mode="blob-fallback"]')?.naturalWidth === 960)
  const recoveredSettings = await settings()
  const runtimeState = recoveredSettings.locator('[data-prism-wallpaper-summary-state]')
  await runtimeState.waitFor()
  assert.equal(await runtimeState.getAttribute('data-prism-wallpaper-summary-state'), 'runtimeRecovered')
  assert.equal(await runtimeState.textContent(), '图片已通过备用方式恢复')
  await recoveredSettings.getByRole('button', { name: '关闭', exact: true }).first().click()
  const rejected = await rpc('get-media-blob', { mediaPath: imagePath })
  assert.equal(rejected.code, 'media-path-mismatch')
  evidence.imageRecovery = { decodedHostBlob: true, originalBytes: true, staleSourceRejected: true }
  checks.push('a blocked image stream automatically decodes the selected PNG through the real bounded Host fallback and rejects requests for another artwork')

  const darkIntroPath = join(mediaDirectory, 'Dark intro.webm')
  await writeFile(darkIntroPath, Buffer.from(darkMovie, 'base64'))
  await page.evaluate(() => {
    const trace = window.__prismVideoPaletteTrace = { samples: [], decoders: new Set() }
    const drawing = new WeakMap()
    const draw = CanvasRenderingContext2D.prototype.drawImage
    const read = CanvasRenderingContext2D.prototype.getImageData
    CanvasRenderingContext2D.prototype.drawImage = function(source, ...args) {
      if (this.canvas.width === 64 && this.canvas.height === 36 && source.tagName === 'VIDEO'
        && new URL(source.src).searchParams.get('path')?.endsWith('Dark intro.webm')) {
        drawing.set(this.canvas, source)
      }
      return draw.apply(this, [source, ...args])
    }
    CanvasRenderingContext2D.prototype.getImageData = function(...args) {
      const pixels = read.apply(this, args)
      const source = drawing.get(this.canvas)
      if (source) {
        trace.decoders.add(source)
        trace.samples.push({ time: source.currentTime, brightest: Math.max(...pixels.data.filter((_, i) => i % 4 !== 3)) })
      }
      return pixels
    }
  })
  await useFile(darkIntroPath)
  await page.waitForFunction(() => window.__prismVideoPaletteTrace.samples.some(sample => sample.brightest > 100))
  evidence.videoPaletteRecovery = await page.evaluate(() => ({
    samples: window.__prismVideoPaletteTrace.samples,
    decoderCount: window.__prismVideoPaletteTrace.decoders.size,
    paletteApplied: JSON.parse(document.querySelector('#ag-prism-wallpaper-root').dataset.prismWallpaperPalette)
      .some(color => color.some(channel => channel > 100)),
  }))
  assert.ok(evidence.videoPaletteRecovery.samples[0].brightest < 10)
  assert.ok(evidence.videoPaletteRecovery.samples.length <= 4)
  assert.equal(evidence.videoPaletteRecovery.decoderCount, 1)
  assert.equal(evidence.videoPaletteRecovery.paletteApplied, true)
  checks.push('the beta.10 director replaces a real black startup palette with a decoded color frame in at most three retries on the same decoder')

  const revealVideoPath = join(mediaDirectory, 'First frame reveal.webm')
  await writeFile(revealVideoPath, Buffer.from(movie, 'base64'))
  const decode = Promise.withResolvers()
  const revealRoute = clientUrl => mediaRoute(revealVideoPath, clientUrl)
  await page.route(revealRoute, async route => { await decode.promise; await route.continue() })
  await page.evaluate(() => {
    window.__prismRevealTransitions = []
    document.addEventListener('transitionrun', event => {
      if (event.propertyName !== 'opacity' || !event.target.matches('#ag-prism-wallpaper-root .ag-prism-wp-stage')) return
      const opacity = Number(getComputedStyle(event.target).opacity)
      window.__prismRevealTransitions.push({ opacity, duration: getComputedStyle(event.target).transitionDuration })
    })
  })
  const selecting = useFile(revealVideoPath)
  let hiddenUntilFirstFrame
  try {
    const hidden = await page.waitForFunction(() => {
      const stage = document.querySelector('#ag-prism-wallpaper-root .ag-prism-wp-stage[data-prism-wallpaper-loading]')
      return stage?.querySelector('video')?.readyState === 0 && getComputedStyle(stage).opacity === '0'
    }, undefined, { timeout: 10_000 })
    hiddenUntilFirstFrame = await hidden.jsonValue()
  } finally { decode.resolve() }
  await selecting
  await page.waitForFunction(() => {
    const stage = document.querySelector('#ag-prism-wallpaper-root .ag-prism-wp-stage')
    return stage?.querySelector('video')?.readyState >= 2 && !stage.hasAttribute('data-prism-wallpaper-loading')
      && getComputedStyle(stage).opacity === '1' && window.__prismRevealTransitions.length === 1
  })
  const revealTransition = await page.evaluate(() => window.__prismRevealTransitions[0])
  assert.ok(revealTransition.opacity < 1)
  assert.match(revealTransition.duration, /0\.35s/)
  await page.unroute(revealRoute)
  const exposureSettings = await settings()
  const exposureControl = exposureSettings.getByRole('slider', { name: /^壁纸透明度/ })
  const highExposure = await save('set-config', () => exposureControl.fill('0.95'))
  assert.equal(highExposure.opacity, 0.95)
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.style.opacity === '0.95')
  await exposureSettings.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#ag-prism-wallpaper-root video')?.style.opacity === '0.95')
  assert.equal((await rpc('get-config')).opacity, 0.95)
  evidence.firstFrameReveal = { heldBeforeDecode: hiddenUntilFirstFrame, ...revealTransition, reloadedExposure: 0.95 }
  checks.push('the native video stage waits for decode, paints the 350ms reveal and retains beta.10 exposure at 95% after reload')

  // The original HUD brand switch is independent of global adaptive tint.
  let brandDialog = await settings()
  await save('set-config', () => card('builtin-liquid-mica').click())
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-prism-wp-brand') === '1')
  const readBrand = async () => {
    // A live wallpaper setting can replace its stage while the root attributes
    // already reflect the committed value. Observe the new stage before
    // reading its scoped inline tokens.
    await page.waitForFunction(() => Boolean(document.querySelector('#ag-prism-wallpaper-root')))
    return page.evaluate(() => {
    const html = document.documentElement, style = getComputedStyle(html)
    return {
      enabled: html.getAttribute('data-ag-prism-wp-brand'), tint: html.getAttribute('data-ag-wp-tint'),
      hex: style.getPropertyValue('--ag-prism-wp-brand-hex').trim(), primary: style.getPropertyValue('--primary').trim(),
      fg: style.getPropertyValue('--ag-prism-wp-brand-fg').trim(), soft: style.getPropertyValue('--ag-prism-wp-brand-soft').trim(),
      border: style.getPropertyValue('--ag-prism-wp-brand-border').trim(), rgb: style.getPropertyValue('--ag-prism-wp-brand-rgb').trim(),
      spectrum: style.getPropertyValue('--ag-wp-prism-0').trim(), alias: style.getPropertyValue('--prism-wallpaper-tint').trim(),
      rootAccent: document.querySelector('#ag-prism-wallpaper-root')?.style.getPropertyValue('--prism-wp-accent') ?? '',
    }
    })
  }
  const brandOn = await readBrand()
  assert.match(brandOn.hex, /^#[0-9a-f]{6}$/i)
  assert.equal(brandOn.primary, brandOn.hex, 'Retained CSS consumes the original brand token')
  assert.equal(brandOn.alias, brandOn.hex); assert.equal(brandOn.rootAccent, brandOn.hex)
  for (const field of ['rgb', 'fg', 'soft', 'border', 'spectrum']) assert.ok(brandOn[field])
  const brandField = () => brandDialog.locator('[data-prism-wallpaper-field="brandResonance"]')
  assert.equal(await brandField().isChecked(), true)
  const brandOffReceipt = await save('set-config', () => brandField().uncheck())
  assert.equal(brandOffReceipt.brandResonance, false); assert.equal(brandOffReceipt.adaptiveTint, true)
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-prism-wp-brand'))
  const brandOff = await readBrand()
  assert.equal(brandOff.hex, ''); assert.equal(brandOff.alias, ''); assert.equal(brandOff.rootAccent, '')
  assert.equal(brandOff.spectrum, brandOn.spectrum)
  const brandReset = await save('reset-optics-field', () => brandDialog.locator('[data-prism-wallpaper-reset-field="brandResonance"]').click())
  assert.equal(brandReset.brandResonance, true)
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-prism-wp-brand') === '1')
  await save('set-config', () => brandField().uncheck())
  await brandDialog.locator('[data-prism-wallpaper-hud-open]').click()
  await brandDialog.waitFor({ state: 'hidden' })
  if (!await hud('brand-resonance').isVisible()) await hud('adv-toggle').click()
  assert.equal(await hud('brand-resonance').getAttribute('aria-pressed'), 'false')
  const hudBrandReceipt = await save('set-config', () => hud('brand-resonance').click())
  assert.equal(hudBrandReceipt.brandResonance, true); assert.equal(hudBrandReceipt.adaptiveTint, true)
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-prism-wp-brand') === '1')
  await hud('close').click()
  brandDialog = await settings()
  assert.equal(await brandField().isChecked(), true)
  await save('set-config', () => brandDialog.locator('[data-prism-wallpaper-field="adaptiveTint"]').uncheck())
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-wp-tint') === '0')
  const tintOff = await readBrand()
  assert.equal(tintOff.enabled, null); assert.equal(tintOff.spectrum, '')
  assert.equal((await rpc('get-config')).brandResonance, true)
  await save('set-config', () => brandDialog.locator('[data-prism-wallpaper-field="adaptiveTint"]').check())
  await save('set-config', () => brandField().uncheck())
  const persistedBrand = await rpc('get-config')
  assert.equal(persistedBrand.brandResonance, false); assert.equal(persistedBrand.adaptiveTint, true)
  evidence.brandResonance = { brandOn, brandOff, tintOff, brandReset: { brandResonance: brandReset.brandResonance },
    savedBeforeReload: { brandResonance: persistedBrand.brandResonance, adaptiveTint: persistedBrand.adaptiveTint },
    savedIndependently: true, hudAndSettingsAgree: true }
  await page.reload({ waitUntil: 'domcontentloaded' })
  brandDialog = await settings()
  await page.waitForFunction(() => document.querySelector('[data-prism-wallpaper-field="brandResonance"]')?.checked === false
    && document.querySelector('[data-prism-wallpaper-field="adaptiveTint"]')?.checked === true)
  assert.equal(await brandField().isChecked(), false)
  assert.equal(await brandDialog.locator('[data-prism-wallpaper-field="adaptiveTint"]').isChecked(), true)
  const afterBrandReload = await readBrand()
  assert.equal(afterBrandReload.enabled, null); assert.ok(afterBrandReload.spectrum)
  const rimOff = await rpc('set-config', { mascotResonance: false })
  assert.equal(rimOff.mascotResonance, false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-prism-wp-rim'))
  const rimAttributeOff = await page.locator('html').getAttribute('data-ag-prism-wp-rim')
  const rimOn = await rpc('set-config', { mascotResonance: true })
  assert.equal(rimOn.mascotResonance, true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-prism-wp-rim') === '1')
  const rimAttributeOn = await page.locator('html').getAttribute('data-ag-prism-wp-rim')
  brandDialog = await settings()
  await page.waitForFunction(() => document.querySelector('[data-prism-wallpaper-field="brandResonance"]')?.checked === false
    && document.querySelector('[data-prism-wallpaper-field="adaptiveTint"]')?.checked === true)
  assert.equal(await brandField().isChecked(), false)
  assert.equal(await brandDialog.locator('[data-prism-wallpaper-field="adaptiveTint"]').isChecked(), true)
  await save('set-config', () => brandField().check())
  await brandDialog.getByRole('button', { name: '关闭', exact: true }).first().click()
  evidence.brandResonance.afterReload = afterBrandReload
  evidence.brandResonance.mascotRimAttribute = { disabled: rimAttributeOff === null && rimOff.mascotResonance === false,
    enabled: rimAttributeOn === '1' && rimOn.mascotResonance === true, noVisualConsumerInPinnedSource: true }

  let presetDialog = await settings()
  const runtimePresets = [
    ['focus', 0.22, 0.56, 0.94, 0.44],
    ['balanced', 0.4, 0.42, 0.90, 0.64],
    ['airy', 0.62, 0.26, 0.86, 0.78],
  ]
  const appliedPresets = []
  for (const [preset, opacity, dimOverlay, zonalReadingMask, zonalSidebarTrans] of runtimePresets) {
    const receipt = await save('set-config', () => presetDialog.locator(`[data-prism-wallpaper-optical-preset="${preset}"]`).click())
    assert.equal(receipt.preset, preset)
    assert.equal(receipt.opacity, opacity); assert.equal(receipt.blurPx, 0); assert.equal(receipt.dimOverlay, dimOverlay)
    assert.equal(receipt.zonalReadingMask, zonalReadingMask)
    assert.equal(receipt.zonalSidebarTrans, zonalSidebarTrans)
    const live = await page.locator('#ag-prism-wallpaper-root').evaluate(root => ({
      imageOpacity: Number(root.querySelector('.ag-prism-wallpaper-media')?.style.opacity),
      savedDimOverlay: Number(root.style.getPropertyValue('--ag-wp-dim')),
      renderedReadingScrimAlpha: Number(root.style.getPropertyValue('--ag-wp-dim-alpha')),
    }))
    assert.equal(live.imageOpacity, opacity)
    assert.equal(live.savedDimOverlay, dimOverlay)
    assert.ok(Number.isFinite(live.renderedReadingScrimAlpha) && live.renderedReadingScrimAlpha > 0)
    appliedPresets.push({ preset, opacity, blurPx: 0, dimOverlay, zonalReadingMask, zonalSidebarTrans, live })
  }
  assert.ok(appliedPresets[0].live.renderedReadingScrimAlpha > appliedPresets[2].live.renderedReadingScrimAlpha,
    'The native beta.10 optical solver should reduce its reading veil as preset exposure rises')
  await page.reload({ waitUntil: 'domcontentloaded' })
  presetDialog = await settings()
  await page.waitForFunction(() => document.querySelector('[data-prism-wallpaper-optical-preset="airy"]')?.getAttribute('aria-pressed') === 'true')
  const presetReload = await rpc('get-config')
  assert.equal(presetReload.preset, 'airy')
  assert.equal(presetReload.zonalReadingMask, 0.86)
  assert.equal(presetReload.zonalSidebarTrans, 0.78)
  await save('set-config', () => presetDialog.getByRole('slider', { name: /^壁纸透明度/ }).fill('0.63'))
  await page.waitForFunction(() => document.querySelectorAll('[data-prism-wallpaper-optical-preset][aria-pressed="true"]').length === 0)
  await save('set-config', () => presetDialog.locator('[data-prism-wallpaper-optical-preset="airy"]').click())
  await page.setViewportSize({ width: 390, height: 860 })
  await presetDialog.locator('[data-prism-wallpaper-optical-preset="airy"]').scrollIntoViewIfNeeded()
  const narrowPreset = await presetDialog.locator('[data-prism-wallpaper-optical-preset="airy"]').evaluate(button => {
    const rect = button.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width }
  })
  assert.ok(narrowPreset.left >= 0 && narrowPreset.right <= 391)
  await page.screenshot({ path: join(output, 'optical-presets-390.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  evidence.runtimeOpticalPresets = { appliedPresets, persistedAcrossReload: true,
    differsFromRecipeStoreProfiles: true,
    manualEditClearsSelection: true, narrow: narrowPreset,
    persistedZonalFieldsAcrossReload: { readingMask: presetReload.zonalReadingMask, sidebarTrans: presetReload.zonalSidebarTrans },
    note: 'dimOverlay and the two zonal fields are saved from the original runtime tuple. Pinned beta.10 has no vars-applier consumer for the persisted zonal fields; the native V2 reading veil remains solver-derived.' }
  await page.screenshot({ path: join(output, 'optical-presets-desktop.png') })
  checks.push('original beta.10 focus/balanced/airy runtime presets apply their optical tuples atomically through Host and survive reload')
  await page.screenshot({ path: join(output, 'brand-resonance-desktop.png') })
  checks.push('independent brand resonance persists through native settings, HUD and reload; all five original tokens drive actual CSS while adaptive spectrum stays independent, and mascot resonance retains its upstream rim attribute without a fabricated render effect')
  }
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(sanitize(error.message))
  const failurePage = fallbackPage && !fallbackPage.isClosed() ? fallbackPage : page
  if (failurePage && !failurePage.isClosed()) {
    evidence.failureMedia = await failurePage.locator('#ag-prism-wallpaper-root img').evaluate(image => {
      const computed = getComputedStyle(image)
      return {
        className: image.className,
        style: image.getAttribute('style'),
        opacity: computed.opacity,
        filter: computed.filter,
        mediaOpacity: computed.getPropertyValue('--ag-prism-wp-media-opacity'),
        exposure: computed.getPropertyValue('--ag-wp-opacity'),
        htmlAttributes: Object.fromEntries([...document.documentElement.attributes].filter(attribute => /^data-(ag|prism)-/.test(attribute.name)).map(attribute => [attribute.name, attribute.value])),
        rootGeometry: document.querySelector('#ag-prism-wallpaper-root')?.getBoundingClientRect().toJSON(),
        rootZIndex: getComputedStyle(document.querySelector('#ag-prism-wallpaper-root')).zIndex,
      }
    }, { timeout: 1000 }).catch(() => ({}))
  }
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
    evidence.failureDom = await page.evaluate(() => ({
      native: document.documentElement.getAttribute('data-ag-prism-native'),
      wallpaper: document.querySelector('#ag-prism-wallpaper-root')?.outerHTML.slice(0, 2500),
      living: document.querySelector('#ag-prism-wallpaper-root')?.getAttribute('data-prism-wallpaper-living'),
      video: {
        events: window.__prismVideoEvents, visibility: document.visibilityState,
        paused: document.querySelector('#ag-prism-wallpaper-root')?.dataset.paused,
        fallback: document.querySelector('#ag-prism-wallpaper-root')?.dataset.prismWallpaperMediaFallback,
        html: Object.fromEntries(['data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-prism-motion-occluded', 'data-prism-theme-transition', 'data-ag-prism-wallpaper-hole'].map(key => [key, document.documentElement.getAttribute(key)])),
      },
      rows: document.querySelectorAll('[data-row-key^="session:"]').length,
      projects: document.querySelectorAll('[data-sidebar-workspaces]').length,
      slots: [...document.querySelectorAll('[data-slot]')].map(element => element.getAttribute('data-slot')).slice(0, 80),
      resources: performance.getEntriesByType('resource').map(entry => new URL(entry.name).pathname).filter(path => /prism|dsh-obsidian-prism|client\.js/.test(path)),
    })).catch(() => ({}))
  }
  if (peer && !peer.isClosed()) evidence.peerFailure = await peer.evaluate(() => ({
    url: location.pathname,
    title: document.title,
    rows: document.querySelectorAll('[data-row-key^="session:"]').length,
    wallpaper: document.querySelector('#ag-prism-wallpaper-root')?.outerHTML.slice(0, 900),
    html: Object.fromEntries(['data-ag-prism-native', 'data-ag-prism-wallpaper', 'data-prism-wallpaper',
      'data-prism-wallpaper-enabled', 'data-ag-prism-wp-stage', 'data-ag-prism-wp-scene']
      .map(key => [key, document.documentElement.getAttribute(key)])),
    resources: performance.getEntriesByType('resource').map(entry => new URL(entry.name).pathname)
      .filter(path => /prism|dsh-obsidian-prism|client.js/.test(path)).slice(-30),
  })).catch(() => ({}))
  throw error
} finally {
  if (page && !page.isClosed() && initialThemePreference) {
    if (initialThemePreference === 'system') await page.locator('[data-prism-theme-toggle]').click({ button: 'right' }).catch(() => {})
    else if (await page.locator('[data-prism-theme-toggle]').getAttribute('data-preference').catch(() => undefined) !== initialThemePreference) {
      await page.locator('[data-prism-theme-toggle]').click().catch(() => {})
    }
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-prism-theme-transition')).catch(() => {})
  }
  await fallbackPage?.close().catch(() => {}); await peer?.close().catch(() => {}); await browser?.close().catch(() => {})
  clearTimeout(timer)
  if (host && host.exitCode === null) { const exited = once(host, 'exit'); host.kill(); await exited }
  if (original) await writeFile(configPath, original)
  else if (existsSync(configPath)) await unlink(configPath)
  await writeFile(join(output, 'host.log'), sanitize(logs))
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
}
console.log(JSON.stringify({ checks, errors, evidence }, null, 2))
