/** Same-Host acceptance helper. Connect only to the caller's isolated 5193 Host; never launch/build it. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { clickNativePrismSettings, waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = new URL(process.env.PRISM_PROBE_URL ?? '')
assert.equal(url.origin, 'http://127.0.0.1:5193', 'PRISM_PROBE_URL must target the existing isolated 5193 Host')
assert.ok(process.env.PRISM_PROBE_OUTPUT, 'PRISM_PROBE_OUTPUT must name the orchestrator output directory')
const output = resolve(process.env.PRISM_PROBE_OUTPUT)
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, reducedMotion: 'no-preference' })
page.setDefaultTimeout(15000)
const checks = [], errors = [], evidence = { widthGestures: [], settingsClicks: [] }
let failure, originalSettings, originalNative, originalWidth, widthSaved = false, promptRequests = 0
let originalDraft, draftMayBeChanged = false
let stage = 'initial navigation'
page.on('pageerror', error => errors.push(error.message))
await page.route('**/api/session/prompt', route => { promptRequests++; return route.abort('blockedbyclient') })
const dialog = page.getByRole('dialog', { name: /^(设置|Settings)$/ })
const editor = page.locator('[data-conversation-content][data-content-phase="active"] [data-composer-input]').first()
const widthKey = 'dsh.conversation.contentWidth'

async function selectSavedConversation() {
  const rows = page.locator('[data-sidebar-workspaces] [data-row-key^="session:"]:visible')
  await rows.first().waitFor({ state: 'visible' })
  // WorkspaceBrowser always retains its blank Session row. It has the same
  // session: key contract as saved chats, so rows.first() can reopen home.
  const candidates = await rows.evaluateAll(nodes => nodes.map(node => ({
    key: node.getAttribute('data-row-key'),
    preferred: /RC8|PRISM-CONTENT-ACCEPTANCE|Prism local content acceptance|Prism · 原生对话与工作区/i.test(node.textContent ?? ''),
  })))
  candidates.sort((a, b) => Number(b.preferred) - Number(a.preferred))
  evidence.navigation = { attempts: [] }
  for (const candidate of candidates) {
    const row = await page.evaluateHandle(key => [...document.querySelectorAll('[data-sidebar-workspaces] [data-row-key]')]
      .find(node => node.getAttribute('data-row-key') === key && node.getClientRects().length) ?? null, candidate.key)
    try {
      const element = row.asElement()
      if (!element) continue
      await element.click()
      const session = candidate.key.slice('session:'.length)
      try {
        await page.waitForFunction(session => [...document.querySelectorAll('[data-conversation-content]')].some(node =>
          node.getAttribute('data-conversation-session') === session
          && node.getAttribute('data-content-phase') === 'active'
          && !node.closest('[hidden], [inert], [data-global-panel="true"]')
          && [...node.querySelectorAll('[data-chat-flow]')].some(flow => flow.getBoundingClientRect().height > 0)
          && [...node.querySelectorAll('[data-composer-seat] [data-composer-input]')].some(input => input.getClientRects().length)),
        session, { timeout: 5000 })
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error
        const phases = await page.locator('[data-conversation-content]').evaluateAll(nodes => nodes.map(node => ({
          session: node.getAttribute('data-conversation-session'), phase: node.getAttribute('data-content-phase'),
        })))
        evidence.navigation.attempts.push({ key: candidate.key, phases })
        continue
      }
      assert.equal(await page.locator('[data-conversation-content][data-content-phase="active"]').count(), 1,
        'FLIP requires exactly one actual active native conversation')
      assert.equal(await editor.getAttribute('contenteditable'), 'true', 'Use the actual editable native composer')
      evidence.navigation.sessionKey = candidate.key
      return
    } finally { await row.dispose() }
  }
  assert.fail('The existing isolated profile must expose a saved active native chat with real transcript and editor; blank Session rows are insufficient')
}

async function settings() {
  if (!await dialog.isVisible()) {
    const account = page.getByRole('button', { name: /^(账号菜单|Account menu)$/ })
    if (!await account.isVisible()) {
      const reopen = page.locator('[data-sidebar-opener]:visible, button[data-sidebar-toggle]:visible').first()
      await reopen.click()
    }
    await account.click()
    await page.getByRole('menuitem', { name: /^(设置|Settings)$/ }).click()
  }
  const click = await clickNativePrismSettings(page, dialog)
  evidence.settingsClicks.push(click)
  await dialog.locator('[data-prism-tab="config"]').click()
}
async function exported() {
  await settings(); await dialog.locator('[data-prism-export]').click()
  return JSON.parse(await dialog.locator('textarea').inputValue()).settings
}
async function closeSettings() {
  await dialog.getByRole('button', { name: /^(关闭|Close)$/ }).first().click()
  await dialog.waitFor({ state: 'hidden' })
}
async function apply(values) {
  await settings()
  await dialog.locator('textarea').fill(JSON.stringify({ settings: values }))
  // The settings sheet reflows when returning from the 390px drawer. Focus
  // and activate the native button by keyboard so reflow cannot swallow a click.
  const applyButton = dialog.locator('[data-prism-import]')
  await applyButton.focus()
  await applyButton.press('Enter')
  await dialog.locator('[data-prism-config-status]').filter({ hasText: /配置已安全校验并导入|configuration validated and imported|configuration imported/i }).waitFor()
  const saved = await exported()
  for (const [key, value] of Object.entries(values)) assert.deepEqual(saved[key], value, `saved ${key}`)
  await closeSettings()
}
async function nativeState() {
  return page.evaluate(() => {
    let center = document.querySelector('[data-conversation-content][data-content-phase="active"]')
    if (!center) throw new Error('An active native Session is required')
    while (center.parentElement && !center.parentElement.style.gridTemplateColumns) center = center.parentElement
    const frame = center.parentElement
    if (!frame?.querySelector(':scope > [data-rightbar-col]')) throw new Error('Native AppFrame not found')
    return { collapsed: frame.hasAttribute('data-sidebar-collapsed'), rightCollapsed: frame.hasAttribute('data-rightbar-collapsed'),
      drawer: frame.hasAttribute('data-sidebar-drawer'), template: frame.style.gridTemplateColumns,
      animating: frame.hasAttribute('data-animating'), dragging: frame.hasAttribute('data-dragging') }
  })
}
async function settle() {
  await page.waitForFunction(() => {
    const probe = window.__sidebarFlipProbe
    const frame = probe?.frame ?? [...document.querySelectorAll('[style]')].find(node => node.style.gridTemplateColumns && node.querySelector(':scope > [data-rightbar-col]'))
    return frame && !frame.hasAttribute('data-animating') && (!probe || probe.own.every(record => record.animation.playState === 'idle' || record.animation.playState === 'finished'))
  })
}
async function toggle() {
  // Bounding boxes and pointer coordinates come from the live native control, without actionability settling a reversal.
  const button = page.locator('button[data-sidebar-toggle]:visible').first()
  const box = await button.boundingBox()
  assert.ok(box && box.width > 0 && box.height > 0, 'A real visible native sidebar toggle is required')
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.click(point.x, point.y)
  return point
}
async function expanded(value) {
  if ((await nativeState()).collapsed === value) {
    const button = page.locator('button[data-sidebar-toggle]:visible, [data-sidebar-opener]:visible').first()
    await button.click(); await settle()
  }
}
async function collapseRightbar() {
  if (!(await nativeState()).rightCollapsed) {
    await page.locator('[data-sidebar-right-toggle]:visible').first().click()
    await page.waitForFunction(() => [...document.querySelectorAll('[style]')].some(node => node.style.gridTemplateColumns && node.hasAttribute('data-rightbar-collapsed')))
    await settle()
  }
}
async function widthGeometry(duringFlip = false) {
  return page.evaluate(({ key, duringFlip }) => {
    const { conversation, chat } = window.__sidebarFlipProbe
    const seatTop = conversation.querySelector('[data-composer-seat]').getBoundingClientRect().top
    const layer = node => {
      if (!node) return null
      const { position, zIndex, pointerEvents } = getComputedStyle(node)
      return { tag: node.localName, class: node.getAttribute('class'), position, zIndex, pointerEvents }
    }
    const handles = [...conversation.querySelectorAll('[data-width-handle]')].map(handle => {
      const box = handle.getBoundingClientRect()
      const top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom, seatTop)
      // Expansion moves right. An interior point nearer the left edge is
      // reached earlier and stays inside the strip for the rest of the flight.
      const x = Math.round(box.left + box.width * (duringFlip ? .25 : .5))
      // A strip can have a full-height box underneath the transcript. Sample
      // the actual hit surface above the sticky composer, including r2's point.
      const hits = [...[.5, .35, .65, .2, .8, .1, .9].map(f => top + (bottom - top) * f), top + 160]
        .map(Math.round).filter(y => y > top && y < bottom).map(y => {
          const target = document.elementFromPoint(x, y)
          return { x, y, hit: target === handle, target: target?.getAttribute('class') ?? target?.localName }
        })
      return { side: handle.dataset.widthHandle, box: box.toJSON(), layer: layer(handle), hits }
    })
    const port = conversation.querySelector('[data-conversation-scroll]')
    // The 0.3 width property is registered with inherits:false and lives on
    // the conversation body. Read the actual publisher, not its children.
    const widthOwner = chat.closest('[style*="--dsh-conversation-column-width"]') ?? conversation.parentElement
    return { preference: localStorage.getItem(key), userWidth: widthOwner.style.getPropertyValue('--dsh-chat-user-width').trim(),
      endPadding: port ? parseFloat(getComputedStyle(port).paddingInlineEnd) : 0,
      column: conversation.offsetWidth, chat: chat.getBoundingClientRect().width, handles,
      frame: layer(conversation.querySelector('.prism-native-frame')), scroll: layer(conversation.querySelector('[data-conversation-scroll]')) }
  }, { key: widthKey, duringFlip })
}
async function dragColumn({ duringFlip = false } = {}) {
  // Measure with the sidebar expanded. During expansion the 10px strip moves
  // with the grid. Park at its measured destination and wait for a real hit.
  const before = await widthGeometry(duringFlip)
  const gesture = { stage, before }
  evidence.widthGestures.push(gesture)
  const right = before.handles.find(handle => handle.side === 'right')
  const point = right?.hits.find(sample => sample.hit)
  assert.ok(point, 'Native right width handle is not hittable above the composer. See evidence.widthGestures for both strips and covering layers')
  const { x, y } = point
  // Harness 0.3 uses single-pixel travel when the scrollport reserves end
  // padding. Cross the floor on either host before testing a positive drag.
  const dx = duringFlip ? 16 : Math.floor(640 - before.chat) - 24
  gesture.drag = { x, y, dx }
  if (duringFlip) {
    await expanded(false)
    const count = await ownCount()
    await toggle(); await activeAfter(count)
  }
  await page.mouse.move(x, y)
  gesture.ready = await page.evaluate(async ({ x, y, duringFlip }) => {
    const { conversation, own, pointers } = window.__sidebarFlipProbe
    const handle = conversation.querySelector('[data-width-handle="right"]')
    const start = performance.now()
    for (;;) {
      const target = document.elementFromPoint(x, y)
      const active = own.some(r => r.animation.playState === 'paused')
      const hit = !!handle && target === handle
      if (!duringFlip || hit || !active || performance.now() - start > 1000) {
        return { hit, active, pointerIndex: pointers.length, target: target?.getAttribute('class') ?? target?.localName }
      }
      await new Promise(requestAnimationFrame)
    }
  }, { x, y, duringFlip })
  assert.ok(gesture.ready.hit && gesture.ready.active === duringFlip, 'The right width strip must own the pointer in the requested FLIP phase')
  await page.mouse.down()
  try {
    gesture.down = await page.evaluate(index => {
      const probe = window.__sidebarFlipProbe
      return { pointer: probe.pointers[index], dragging: !!probe.conversation.querySelector('[data-width-handle="right"][data-dragging]') }
    }, gesture.ready.pointerIndex)
    const { pointer, dragging } = gesture.down
    assert.ok(dragging && pointer?.widthHandle === 'right' && pointer.trusted && pointer.captured && pointer.activeBefore === duringFlip,
      'Native right width handle must capture this trusted pointerdown before any movement')
    if (duringFlip) {
      assert.ok(pointer.retired, 'FLIP must retire by the end of the trusted pointerdown')
      // Each move samples the current gutter. Keep capture while the native
      // grid finishes its transition, then measure one deterministic delta.
      await settle()
      gesture.capturedGeometry = await widthGeometry()
    }
    await page.mouse.move(x + dx, y, { steps: duringFlip ? 1 : 4 })
  } finally { await page.mouse.up() }
  await settle(); await frames()
  gesture.after = await widthGeometry()
  const scale = (gesture.capturedGeometry ?? before).endPadding > 0 ? 1 : 2
  const expected = duringFlip ? 640 + dx * scale : 640
  assert.equal(gesture.after.preference, String(expected), 'Native pointerup must persist the clamped numeric width without units')
  assert.equal(gesture.after.userWidth, `${expected}px`, 'Harness must publish the dragged width on the conversation root')
  assert.ok(Math.abs(gesture.after.chat - expected) <= 0.5, 'The real outer chat must resize to the saved width')
  return Number(gesture.after.preference)
}
async function installProbe() {
  await page.evaluate(() => {
    window.__sidebarFlipProbe?.dispose()
    const conversation = document.querySelector('[data-conversation-content][data-content-phase="active"]')
    let center = conversation
    while (center.parentElement && !center.parentElement.style.gridTemplateColumns) center = center.parentElement
    const frame = center.parentElement
    const chat = [...conversation.querySelectorAll('[data-chat-flow]')].find(node => !node.parentElement.closest('[data-chat-flow]'))
    const composer = conversation.querySelector('[data-composer-seat] [data-composer-card]')
    const input = composer?.querySelector('[data-composer-input]')
    if (!chat || !composer || !input) throw new Error('Native chat/composer/input contracts are required')
    const originals = { animate: Element.prototype.animate }
    const own = [], calls = [], samples = [], listeners = [], pointers = []
    let raf = 0, serial = 0
    const readRect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height } }
    const rect = () => ({ chat: readRect(chat), composer: readRect(composer), center: readRect(center), frame: readRect(frame) })
    const selection = () => {
      if (input instanceof HTMLTextAreaElement) return { kind: 'textarea', start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection }
      const s = document.getSelection()
      return { kind: 'contenteditable', text: s?.toString() ?? '', anchorInside: !!s?.anchorNode && input.contains(s.anchorNode),
        focusInside: !!s?.focusNode && input.contains(s.focusNode), anchorOffset: s?.anchorOffset, focusOffset: s?.focusOffset }
    }
    const wrapped = function (keyframes, options) {
      // Delegate unchanged. No geometry, native styles, animation methods or timing APIs are mocked.
      const animation = originals.animate.call(this, keyframes, options)
      const name = this === chat ? 'chat' : this === composer ? 'composer' : null
      const record = { id: ++serial, name, node: this, animation, at: performance.now(), options,
        frames: Array.isArray(keyframes) ? keyframes.map(k => ({ translate: k.translate, transform: k.transform })) : null }
      if (name) calls.push(record)
      if (name && options?.duration === 1 && options?.fill === 'both'
        && Array.isArray(keyframes) && keyframes.every(k => k.translate === '0px 0px')) own.push(record)
      return animation
    }
    Element.prototype.animate = wrapped
    // Observe before the product's document capture handler retires its effects,
    // then inspect native pointer capture after the real React handler has run.
    const pointerBefore = new WeakMap()
    const beforePointer = event => {
      const active = own.some(record => record.animation.playState === 'paused')
      pointerBefore.set(event, active)
      if (active && event.isTrusted && event.target.closest('button[data-sidebar-toggle]')) probe.reversal = probe.state()
    }
    window.addEventListener('pointerdown', beforePointer, true)
    for (const name of ['beforeinput', 'input', 'compositionstart', 'keydown', 'pointerdown', 'scroll']) {
      const listen = event => {
        if (name === 'keydown' && event.isTrusted && event.ctrlKey && event.altKey && event.code === 'KeyB') {
          probe.chords.push(own.filter(r => r.animation.playState === 'paused').map(r => r.name))
        }
        if (input.contains(event.target) || event.target === input) listeners.push({ name, consumed: event.defaultPrevented, trusted: event.isTrusted })
        const handle = event.target instanceof Element ? event.target.closest('[data-width-handle], [data-side="sidebar"]') : null
        if (name === 'pointerdown' && handle) pointers.push({ trusted: event.isTrusted, x: event.clientX, y: event.clientY,
          side: handle.getAttribute('data-side'), widthHandle: handle.getAttribute('data-width-handle'),
          activeBefore: pointerBefore.get(event), captured: handle.hasPointerCapture(event.pointerId),
          retired: own.every(r => r.animation.playState === 'idle' || r.animation.playState === 'finished') })
      }
      document.addEventListener(name, listen)
      listeners.push({ name, listen })
    }
    const probe = { frame, center, conversation, chat, composer, input, own, calls, samples, pointers, chords: [],
      session: conversation.getAttribute('data-conversation-session'), canvases: [...document.querySelectorAll('canvas')],
      ports: [...conversation.querySelectorAll('[data-conversation-scroll]')],
      start() {
        if (raf) cancelAnimationFrame(raf)
        samples.length = 0
        const sample = () => {
          samples.push({ at: performance.now(), rect: rect(), target: frame.style.gridTemplateColumns,
            actual: getComputedStyle(frame).gridTemplateColumns, transition: getComputedStyle(frame).transitionProperty,
            nativeAnimating: frame.hasAttribute('data-animating'), dragging: frame.hasAttribute('data-dragging'),
            chatTranslate: getComputedStyle(chat).translate, composerTranslate: getComputedStyle(composer).translate,
            own: own.map(r => ({ id: r.id, name: r.name, state: r.animation.playState, frames: r.animation.effect?.getKeyframes().map(k => ({ translate: k.translate })) })) })
          if (samples.length < 120) raf = requestAnimationFrame(sample)
          else raf = 0
        }
        raf = requestAnimationFrame(sample)
      },
      stop() { if (raf) cancelAnimationFrame(raf); raf = 0 },
      state() {
        return { rect: rect(), session: conversation.getAttribute('data-conversation-session'), selection: selection(),
          draft: input instanceof HTMLTextAreaElement ? input.value : input.textContent,
          scroll: probe.ports.map(node => node.scrollTop),
          identity: { conversation: conversation.isConnected, chat: chat.isConnected, composer: composer.isConnected,
            input: composer.querySelector('[data-composer-input]') === input,
            canvases: probe.canvases.every(node => node.isConnected && [...document.querySelectorAll('canvas')].includes(node)) },
          native: { target: frame.style.gridTemplateColumns, actual: getComputedStyle(frame).gridTemplateColumns,
            transition: getComputedStyle(frame).transitionProperty, dragging: frame.hasAttribute('data-dragging'), animating: frame.hasAttribute('data-animating') },
          own: own.map(r => ({ id: r.id, name: r.name, state: r.animation.playState,
            frames: r.animation.effect?.getKeyframes().map(k => ({ translate: k.translate })), options: r.options })),
          inputEvents: listeners.filter(record => !record.listen), nativePointers: [...pointers] }
      },
      dispose() {
        probe.stop()
        if (Element.prototype.animate === wrapped) Element.prototype.animate = originals.animate
        window.removeEventListener('pointerdown', beforePointer, true)
        for (const record of listeners) if (record.listen) document.removeEventListener(record.name, record.listen)
        delete window.__sidebarFlipProbe
      },
    }
    window.__sidebarFlipProbe = probe
  })
}
async function snapshot() { return page.evaluate(() => window.__sidebarFlipProbe.state()) }
async function ownCount() { return page.evaluate(() => window.__sidebarFlipProbe.own.length) }
async function activeAfter(count) {
  await page.waitForFunction(count => window.__sidebarFlipProbe.own.length >= count + 2
    && window.__sidebarFlipProbe.own.slice(count).some(r => r.animation.playState === 'paused'), count)
}
async function frames(count = 2) { await page.evaluate(count => new Promise(resolve => { const next = () => --count <= 0 ? resolve() : requestAnimationFrame(next); requestAnimationFrame(next) }), count) }
async function assertRetired() {
  await page.waitForFunction(() => window.__sidebarFlipProbe.own.every(r => r.animation.playState === 'idle' || r.animation.playState === 'finished'))
}
function preserved(before, after, { selection = false, scroll = false } = {}) {
  assert.equal(after.session, before.session)
  assert.equal(after.draft, before.draft)
  assert.ok(Object.values(after.identity).every(Boolean), 'Native Session, input and canvas identities must survive')
  if (selection) assert.deepEqual(after.selection, before.selection, 'Native selection must survive passive geometry motion')
  if (scroll) assert.deepEqual(after.scroll, before.scroll, 'Stable-width horizontal FLIP must not rewrite native scroll')
}

try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  originalWidth = await page.evaluate(key => localStorage.getItem(key), widthKey); widthSaved = true
  originalSettings = await exported(); await closeSettings()
  const baseline = { ...originalSettings, enabled: true, motionLevel: 'standard', ignoreReducedMotion: false,
    batterySaver: 'off', strictInputFocus: 'off', autoUpdate: 'off', thoughtTranslate: 'off',
    language: 'zh-CN', lang: 'zh-CN', projectPartitions: 'off', sidebarNavFold: 'off', mascot: 'quad-minis', seasonalTouches: false }
  await apply(baseline)
  stage = 'select saved native conversation'
  await selectSavedConversation()
  await editor.waitFor({ state: 'visible' })
  originalNative = await nativeState()
  await expanded(true); await collapseRightbar(); await settle()
  assert.equal(await page.locator('[data-composer-stop]').count(), 0, 'Use a settled native Session; this script sends no prompt')
  await page.locator('[data-composer-card] canvas').first().waitFor({ state: 'attached' })
  originalDraft = await editor.evaluate(node => node instanceof HTMLTextAreaElement ? node.value : node.textContent)

  // Set a stable 640px column through the real native width handle and its persistence path.
  stage = 'native stable column preconditions'
  await installProbe()
  await dragColumn()
  evidence.preconditions = { viewport: page.viewportSize(), native: await nativeState(), column: await snapshot(),
    widthPreference: await page.evaluate(key => localStorage.getItem(key), widthKey) }
  assert.ok(evidence.preconditions.column.identity.canvases)

  for (const phase of ['collapse', 'expand']) {
    stage = `native ${phase} geometry`
    const before = await snapshot(), count = await ownCount()
    await page.evaluate(() => window.__sidebarFlipProbe.start())
    const point = await toggle(); await activeAfter(count)
    const during = await snapshot()
    await settle(); await frames()
    const after = await snapshot()
    const samples = await page.evaluate(() => { window.__sidebarFlipProbe.stop(); return window.__sidebarFlipProbe.samples })
    evidence[phase] = { point, before, during, after, samples }
    preserved(before, after, { scroll: true })
    // A native toggle may legitimately move focus/selection. The FLIP must preserve the state after that native click.
    preserved(during, after, { selection: true, scroll: true })
    assert.equal(after.own.length, count + 2)
    assert.deepEqual(after.own.slice(count).map(r => r.name), ['chat', 'composer'])
    assert.ok(Math.abs(after.rect.chat.left - before.rect.chat.left) > 1)
    assert.ok(Math.abs(after.rect.chat.width - before.rect.chat.width) <= 0.5)
    assert.ok(samples.some(s => s.nativeAnimating && s.transition.includes('grid-template-columns')), 'Native grid transition must remain active')
    assert.ok(samples.some(s => Math.abs(parseFloat(s.chatTranslate) || 0) > 0.5), 'Actual chat inverse translation must be observed')
    assert.ok(samples.some(s => Math.abs(parseFloat(s.composerTranslate) || 0) > 0.5), 'Actual composer inverse translation must be observed')
  }
  checks.push('real native collapse/expand creates exactly one owned Animation per stable chat/composer with measured inverse translation and retained grid easing')

  stage = 'native shortcut with the editor focused'
  await editor.focus()
  await frames()
  evidence.shortcuts = []
  for (const collapsed of [true, false]) {
    const before = await snapshot(), count = await ownCount()
    await page.evaluate(() => window.__sidebarFlipProbe.start())
    await page.keyboard.press('Control+Alt+b')
    await page.waitForFunction(value => window.__sidebarFlipProbe.frame.hasAttribute('data-sidebar-collapsed') === value, collapsed)
    await activeAfter(count)
    await settle(); await frames()
    const after = await snapshot()
    const offsets = await page.evaluate(() => {
      const probe = window.__sidebarFlipProbe
      probe.stop()
      return ['chatTranslate', 'composerTranslate'].map(key => Math.max(...probe.samples.map(row => Math.abs(parseFloat(row[key]) || 0))))
    })
    assert.deepEqual(after.own.slice(count).map(item => item.name), ['chat', 'composer'])
    assert.ok(offsets.every(value => value > 0.5), 'Both stable columns must move during the native shortcut')
    preserved(before, after, { selection: true, scroll: true })
    assert.ok(await editor.evaluate(input => input.contains(document.activeElement)))
    evidence.shortcuts.push({ collapsed, offsets, effects: after.own.length - count, focusRetained: true })
  }
  checks.push('native sidebar shortcut animates both stable columns once per direction with editor focus, selection, scroll, draft and canvas identity intact')

  stage = 'rapid native shortcut reversal'
  const beforeChord = await snapshot(), countChord = beforeChord.own.length
  // A user reversing quickly holds the modifiers. Avoid six extra protocol
  // round trips releasing and re-pressing them during the measured flight.
  await page.keyboard.down('Control')
  await page.keyboard.down('Alt')
  try {
    await page.keyboard.press('b')
    await page.waitForFunction(({ count, left }) => {
      const { own, chat } = window.__sidebarFlipProbe
      if (own.length < count + 2) return false
      if (own.slice(count).some(r => r.animation.playState !== 'paused')) throw new Error('Shortcut flight settled before reversal')
      return Math.abs(chat.getBoundingClientRect().left - left) > 1
    }, { count: countChord, left: beforeChord.rect.chat.left })
    await page.keyboard.press('b')
  } finally {
    await page.keyboard.up('Alt')
    await page.keyboard.up('Control')
  }
  await settle()
  const afterChord = await snapshot()
  const heldAtKey = await page.evaluate(() => window.__sidebarFlipProbe.chords.slice(-2))
  evidence.shortcutReversal = { heldAtKey, effects: afterChord.own.length - countChord, collapsed: (await nativeState()).collapsed }
  assert.deepEqual(heldAtKey, [[], ['chat', 'composer']], 'The second trusted key must reach the host before the first effects retire')
  assert.deepEqual(afterChord.own.slice(countChord).map(item => item.name), ['chat', 'composer', 'chat', 'composer'])
  assert.equal(evidence.shortcutReversal.collapsed, false)
  preserved(beforeChord, afterChord, { selection: true, scroll: true })
  assert.ok(await editor.evaluate(input => input.contains(document.activeElement)))
  checks.push('two trusted native shortcuts reverse a moving chat and composer without losing focus, selection, scroll position, draft or canvases')

  stage = 'modified native click'
  const modifiedCount = await ownCount()
  await page.keyboard.down('Shift')
  try { await toggle() } finally { await page.keyboard.up('Shift') }
  await settle()
  assert.equal((await nativeState()).collapsed, true)
  assert.equal(await ownCount(), modifiedCount)
  await expanded(true)
  checks.push('Shift-click commits the native sidebar state without starting a second animation through layout observation')

  stage = 'rapid reversal'
  const beforeReverse = await snapshot(), countReverse = await ownCount()
  await toggle()
  // The fading wide button and sliding rail have different hit regions.
  // Resolve the live control without waiting for a settled layout or pointer hover.
  const rail = await page.evaluate(async ({ count, initial }) => {
    const { frame, own, chat } = window.__sidebarFlipProbe
    // The first trusted click can already have advanced the FLIP before
    // Playwright regains control. Compare with the actual pre-click position.
    const start = performance.now()
    let samples = 0, moving = 0, candidates = 0
    while (performance.now() - start < 1200) {
      if (samples++) await new Promise(requestAnimationFrame)
      if (own.length < count + 2) continue
      if (!own.slice(count).every(r => r.animation.playState === 'paused')) break
      if (Math.abs(chat.getBoundingClientRect().left - initial) <= 0.5) continue
      moving++
      for (const button of frame.querySelectorAll('button[data-sidebar-toggle]:enabled')) {
        const rect = button.getBoundingClientRect()
        if (!rect.width || !rect.height) continue
        candidates++
        const y = rect.top + rect.height / 2
        for (const fraction of [.5, .25, .75]) {
          const x = rect.left + rect.width * fraction
          if (document.elementFromPoint(x, y)?.closest('button[data-sidebar-toggle]') === button) return { x, y }
        }
      }
    }
    throw new Error(`No native toggle was hittable during the first FLIP: ${samples} samples, ${moving} moving, ${candidates} candidates, ${own.length - count} effects`)
  }, { count: countReverse, initial: beforeReverse.rect.chat.left })
  await page.mouse.click(rail.x, rail.y)
  const interrupted = await page.evaluate(() => window.__sidebarFlipProbe.reversal)
  assert.equal(interrupted?.own.filter(item => item.state === 'paused').length, 2, 'Trusted reversal must reach the toggle during both effects')
  await activeAfter(countReverse + 2); await settle()
  const reversed = await snapshot()
  preserved(beforeReverse, reversed, { scroll: true })
  assert.equal(reversed.own.length, countReverse + 4)
  assert.ok(reversed.own.every(r => r.state === 'idle' || r.state === 'finished'))
  evidence.reversal = { before: beforeReverse, interrupted, after: reversed }
  checks.push('trusted rapid reversal replaces the two owned effects and settles without retaining obsolete animations or native node replacements')

  // Open from a collapsed state so the native sidebar resize handle is mounted during the flight.
  stage = 'native sidebar pointer policy'
  await expanded(false)
  const countDrag = await ownCount()
  await toggle()
  // Read the hit point on the first active frame. Locator actionability and
  // scrolling can otherwise consume the remaining native animation time.
  const { x, y } = await page.evaluate(async count => {
    const probe = window.__sidebarFlipProbe
    const start = performance.now()
    while (performance.now() - start < 1200) {
      if (probe.own.length >= count + 2) {
        if (!probe.own.slice(count).some(item => item.animation.playState === 'paused')) break
        const handle = probe.frame.querySelector('[data-side="sidebar"]:not([data-width-handle])')
        if (handle) {
          const rect = handle.getBoundingClientRect()
          const x = rect.left + rect.width / 2, y = rect.top + Math.min(200, rect.height / 2)
          if (document.elementFromPoint(x, y) === handle) return { x, y }
        }
      }
      await new Promise(requestAnimationFrame)
    }
    throw new Error('Motion ended before the sidebar handle was hittable')
  }, countDrag)
  await page.mouse.click(x, y)
  await assertRetired()
  await settle()
  evidence.nativeDrag = await snapshot()
  assert.ok(evidence.nativeDrag.nativePointers.some(pointer => pointer.side === 'sidebar' && pointer.trusted && pointer.captured && pointer.activeBefore && pointer.retired),
    'The actual native sidebar handle must receive the trusted pointer during FLIP and retain capture')
  checks.push('native sidebar resize pointer ownership cancels FLIP immediately without intercepting capture or assigning widths')

  stage = 'native conversation width input'
  const persistedWidth = await dragColumn({ duringFlip: true })
  evidence.nativeWidthInput = { preference: persistedWidth, state: await snapshot() }
  preserved(evidence.nativeDrag, evidence.nativeWidthInput.state)
  stage = 'restore native stable column'
  await dragColumn()
  preserved(evidence.nativeWidthInput.state, await snapshot())
  checks.push('real native conversation width input changes its saved preference and immediately retires FLIP; restoring the stable width uses the same native handle')

  // Exercise trusted native editor input while flight effects exist; do not submit anything.
  stage = 'native editor input'
  const countInput = await ownCount()
  await toggle(); await activeAfter(countInput)
  await editor.click()
  await page.keyboard.press('End')
  draftMayBeChanged = true
  await page.keyboard.insertText('x')
  await page.waitForFunction(original => window.__sidebarFlipProbe.state().draft === original + 'x', originalDraft)
  await page.keyboard.press('Backspace')
  await page.waitForFunction(original => window.__sidebarFlipProbe.state().draft === original, originalDraft)
  await assertRetired()
  const afterInput = await snapshot()
  assert.equal(afterInput.draft, originalDraft)
  draftMayBeChanged = false
  // Native Lexical consumes beforeinput when it applies the edit itself.
  assert.ok(afterInput.inputEvents.some(e => (e.name === 'input' || e.name === 'beforeinput') && e.trusted))
  evidence.input = afterInput
  checks.push('trusted native editing retires FLIP, inserts one character and restores the exact draft using Backspace')

  stage = 'native zero-width draft residue'
  assert.equal(originalDraft, '', 'Use a synthetic chat with an empty draft for this check')
  draftMayBeChanged = true
  await page.keyboard.insertText('\u200bx')
  const expectDraft = text => page.waitForFunction(value => window.__sidebarFlipProbe.state().draft === value, text, { timeout: 3200 })
  await expectDraft('\u200bx')
  await page.keyboard.press('Backspace')
  await expectDraft('')
  await page.keyboard.press('Control+z')
  await expectDraft('\u200b')
  await page.keyboard.press('Control+z')
  await expectDraft('\u200bx')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await expectDraft(originalDraft)
  assert.ok(await editor.evaluate(input => input.contains(document.activeElement)))
  draftMayBeChanged = false
  checks.push('trusted Backspace clears invisible draft residue and native Undo restores the cleanup and original deletion separately')

  stage = 'reduced motion policy'
  await settle(); await expanded(true)
  const countPolicy = await ownCount()
  await toggle(); await activeAfter(countPolicy)
  await page.emulateMedia({ reducedMotion: 'reduce' }); await assertRetired(); await settle()
  const reducedCount = await ownCount()
  await toggle(); await settle()
  assert.equal(await ownCount(), reducedCount)
  evidence.reducedMotion = await snapshot()
  checks.push('real prefers-reduced-motion changes cancel active effects and yield subsequent toggles to native layout')
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  stage = 'off, disable and re-enable cleanup'
  await apply({ ...baseline, motionLevel: 'off' })
  const countOff = await ownCount(); await toggle(); await settle()
  assert.equal(await ownCount(), countOff)
  await apply({ ...baseline, enabled: false }); await assertRetired()
  evidence.disabled = await snapshot()
  await apply(baseline); await expanded(true); await settle()
  await page.locator('[data-composer-card] canvas').first().waitFor({ state: 'attached' })
  // Explicit module disable retires its canvases. Check identity within each
  // enabled lifetime, not against canvases intentionally disposed by that action.
  await installProbe()
  const countEnabled = await ownCount(); await toggle(); await activeAfter(countEnabled); await settle()
  assert.equal(await ownCount(), countEnabled + 2, 'Re-enable must acquire only two fresh effects')
  checks.push('explicit off and disable release effects; re-enable creates exactly two fresh owned animations')

  stage = '390px native yield'
  const countNarrow = await ownCount()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => window.__sidebarFlipProbe.frame.hasAttribute('data-sidebar-drawer'))
  await settle()
  const narrowBefore = await nativeState()
  const narrowToggle = page.locator(narrowBefore.collapsed ? '[data-sidebar-opener]:visible' : 'button[data-sidebar-toggle]:visible').first()
  await narrowToggle.click(); await settle()
  assert.equal(await ownCount(), countNarrow)
  evidence.narrow = { viewport: page.viewportSize(), native: await nativeState(), state: await snapshot() }
  assert.notEqual(evidence.narrow.native.collapsed, narrowBefore.collapsed, 'The native drawer must actually toggle')
  assert.ok(Object.values(evidence.narrow.state.identity).every(Boolean))
  await page.screenshot({ path: join(output, 'sidebar-flip-390.png') })
  checks.push('390px native drawer/rail owns its behavior with no sidebar FLIP effects or replaced input/canvases')
  assert.equal(promptRequests, 0)
  assert.deepEqual(errors, [])
} catch (error) {
  failure = error
  errors.push(error.stack ?? error.message)
  evidence.failure = { stage, native: await page.evaluate(() => ({
    prismEnabled: document.documentElement.hasAttribute('data-ag-prism-native'),
    conversations: [...document.querySelectorAll('[data-conversation-content]')].map(node => ({
      session: node.getAttribute('data-conversation-session'), phase: node.getAttribute('data-content-phase'),
      visible: !!node.getClientRects().length, flows: node.querySelectorAll('[data-chat-flow]').length,
      inputs: [...node.querySelectorAll('[data-composer-input]')].map(input => ({
        visible: !!input.getClientRects().length, editable: input.getAttribute('contenteditable'),
      })),
    })),
    probe: window.__sidebarFlipProbe?.state() ?? null,
  })).catch(() => null) }
  await page.screenshot({ path: join(output, 'sidebar-flip-failure.png') }).catch(() => {})
} finally {
  const restoreErrors = []
  async function restoring(name, action) { try { await action() } catch (error) { restoreErrors.push(`${name}: ${error.message}`) } }
  if (!page.isClosed()) {
    await restoring('observer', () => page.evaluate(() => window.__sidebarFlipProbe?.dispose()))
    await restoring('viewport', async () => {
      await page.setViewportSize({ width: 1600, height: 1000 })
      await page.locator('[data-sidebar-drawer]').waitFor({ state: 'detached' })
      await settle()
    })
    await restoring('OS motion', () => page.emulateMedia({ reducedMotion: 'no-preference' }))
    if (draftMayBeChanged && originalDraft !== undefined) await restoring('native draft', () => editor.fill(originalDraft))
    if (widthSaved) await restoring('native width preference', () => page.evaluate(({ key, value }) => {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    }, { key: widthKey, value: originalWidth }))
    if (originalSettings) await restoring('settings', async () => {
      try { await apply(originalSettings); assert.deepEqual(await exported(), originalSettings) }
      finally { if (await dialog.isVisible()) await closeSettings() }
    })
    if (originalNative) await restoring('native panel state', async () => {
      await expanded(!originalNative.collapsed)
      const now = await nativeState()
      if (now.rightCollapsed !== originalNative.rightCollapsed) {
        await page.locator(originalNative.rightCollapsed ? '[data-sidebar-right-toggle]:visible' : '[data-sidebar-right-expand]:visible').first().click()
      }
      await settle()
      const restored = await nativeState()
      assert.equal(restored.collapsed, originalNative.collapsed)
      assert.equal(restored.rightCollapsed, originalNative.rightCollapsed)
    })
    // Native width controls re-read the restored preference through their normal mount path.
    if (widthSaved) await restoring('native width remount', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' })
      assert.equal(await page.evaluate(key => localStorage.getItem(key), widthKey), originalWidth)
    })
  }
  errors.push(...restoreErrors)
  evidence.restoration = { settings: !!originalSettings && !restoreErrors.some(e => e.startsWith('settings:')),
    nativeWidthPreference: widthSaved && !restoreErrors.some(e => e.startsWith('native width')), errors: restoreErrors }
  await writeFile(join(output, 'sidebar-flip.json'), JSON.stringify({ status: failure || errors.length ? 'failed' : 'passed',
    checks, errors, evidence, promptRequests, limits: 'Actual browser geometry and native input on the supplied same Host. No layout/WAAPI timing mocks, Host launch, build or model request. Settings and the native width preference are restored; this run does not prove all widths, side-resource or OS desktop variants.' }, null, 2))
  await browser.close()
}
console.log(JSON.stringify({ status: failure || errors.length ? 'failed' : 'passed', checks, errors, promptRequests }, null, 2))
if (failure) throw failure
assert.deepEqual(errors, [], 'Restoration and native page errors are acceptance failures')
