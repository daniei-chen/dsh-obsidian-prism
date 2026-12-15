/** Exercise a tarball installed into an isolated, Chinese-language Harness 0.2.2 web profile. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const url = process.env.PRISM_PROBE_URL
assert.ok(url, 'PRISM_PROBE_URL must point at an isolated Harness profile with the plugin installed')
assert.equal(new URL(url).hostname, '127.0.0.1')
assert.ok(['5189', '5193'].includes(new URL(url).port), 'Only isolated QA ports 5189/5193 are accepted')
const output = process.env.PRISM_PROBE_OUTPUT ?? fileURLToPath(new URL(`../.artifacts/native/v${version}/`, import.meta.url))
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference' })
// Keep the visual seasonal acceptance reproducible after the official holiday expires.
await page.clock.setFixedTime(new Date('2026-12-04T12:00:00+08:00'))
page.setDefaultTimeout(15000)
const errors = []
const checks = []
const evidence = {}
const recordCheck = message => {
  checks.push(message)
  console.error(`native-smoke: ${message}`)
}
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (message.type() === 'error' || (message.type() === 'warning' && /did not activate/.test(message.text()))) errors.push(message.text())
})

async function dismissWelcome() {
  const proceed = page.getByRole('button', { name: '继续', exact: true })
  await proceed.waitFor({ timeout: 5000 }).catch(() => {})
  if (await proceed.isVisible()) await proceed.click()
  const title = page.getByText('开始使用', { exact: true })
  await title.waitFor({ timeout: 5000 }).catch(() => {})
  if (await title.isVisible()) await page.getByRole('button', { name: '关闭', exact: true }).click()
}

async function ensurePluginEnabled() {
  const close = page.getByRole('button', { name: '关闭', exact: true })
  if (await close.isVisible().catch(() => false)) await close.click({ force: true })
  await page.keyboard.press('Escape').catch(() => {})
  await page.getByRole('button', { name: '插件', exact: true }).first().click({ force: true })
  await page.getByRole('button', { name: '查看 Prism 主题', exact: true }).click()
  const switches = page.getByRole('switch')
  const enabled = switches.first()
  await enabled.waitFor()
  let activated = false
  if (await enabled.getAttribute('aria-checked') !== 'true') {
    await enabled.click()
    await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')
    activated = true
  }
  if (activated) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await dismissWelcome()
  }
  await page.waitForFunction(() => window.__DSH_BOOT__?.entries?.some(entry => entry.id === 'dsh-obsidian-prism'))
  recordCheck('native plugin manager enables an installed package')
}

async function openSettings() {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await page.getByRole('dialog', { name: '设置', exact: true }).locator('[data-prism-release]').waitFor()
  assert.equal(await page.getByRole('dialog', { name: '设置', exact: true }).locator('[data-prism-release]').innerText(), `v${version}`)
}

async function pressSetting(button, field) {
  if (await button.getAttribute('aria-pressed') === 'true') return
  const accepted = page.waitForResponse(response =>
    response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(field))
  await button.click()
  const response = await accepted
  assert.equal(response.status(), 200, `${field} must persist through native settings`)
  await response.finished()
}

async function configureOpticalChecks() {
  await page.locator('[data-prism-tab="appearance"]').click()
  await pressSetting(page.locator('[data-prism-accent-opt="follow"]'), 'accentTone')
  await pressSetting(page.getByText('环境光强度', { exact: true }).locator('..').locator('..').getByRole('button', { name: '100%', exact: true }), 'ambientIntensity')
  await pressSetting(page.getByText('性能模式', { exact: true }).locator('..').locator('..').getByRole('button', { name: '画质优先', exact: true }), 'performanceMode')
  await pressSetting(page.getByText('动效层级', { exact: true }).locator('..').locator('..').getByRole('button', { name: '标准', exact: true }), 'motionLevel')
  await page.locator('[data-prism-tab="workspace"]').click()
  await pressSetting(page.getByText('侧边栏棱镜美化', { exact: true }).locator('..').locator('button').first(), 'sidebarRestyle')
  await pressSetting(page.getByText('输入框棱镜卡片化', { exact: true }).locator('..').locator('button').first(), 'composerRestyle')
  await page.waitForFunction(() => {
    const root = document.documentElement
    return root.getAttribute('data-ag-cs-motion') === 'standard'
      && root.getAttribute('data-ag-cs-perf-mode') === 'quality'
      && root.getAttribute('data-ag-cs-accent') === 'follow'
      && Number(root.getAttribute('data-ag-cs-ambient')) === 1
      && root.getAttribute('data-ag-cs-sidebar') === 'on'
      && root.getAttribute('data-ag-cs-composer') === 'on'
  })
  recordCheck('native controls enable standard motion, full ambient light and composer/sidebar styling')
}

async function checkNativeSidebar() {
  await revealDemonstrationChats(page, 4)
  const workspace = page.locator('[data-slot="sidebar"] > [data-sidebar-root] [data-slot="sidebar.workspaces"] > [data-sidebar-workspaces]')
  await workspace.waitFor({ state: 'visible' })
  const rows = workspace.locator('[role="treeitem"][data-row-key^="session:"]:not([aria-description]):visible')
  await rows.first().waitFor({ state: 'visible' })
  const selected = workspace.locator('[role="treeitem"][data-row-key^="session:"][aria-selected="true"]:not([aria-description]):visible')
  const populated = rows.filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  const row = await populated.count() > 0 ? populated.first() : await selected.count() > 0 ? selected.first() : rows.first()
  await row.click()
  await page.waitForFunction(() => document.querySelector('[data-sidebar-workspaces] [role="treeitem"][data-row-key^="session:"][aria-selected="true"]') !== null)
  // The temporary glide lasts 260ms. Inspect the persistent selected-row paint.
  await page.waitForTimeout(300)
  const sidebar = await row.evaluate(element => {
    const root = element.closest('[data-sidebar-root]')
    if (!(root instanceof HTMLElement)) throw new Error('Native session row has no adapted sidebar root')
    const scrollport = root.querySelector('[data-sidebar-scrollport]')
    // SidebarRoot.tsx renders its native scrollFade immediately after this viewport.
    const fade = scrollport?.nextElementSibling
    if (!(fade instanceof HTMLElement) || fade.tagName !== 'SPAN' || fade.getAttribute('aria-hidden') !== 'true') {
      throw new Error('Expected the rc.5 native sidebar scrollFade sibling')
    }
    const rootStyle = getComputedStyle(root)
    const rowStyle = getComputedStyle(element)
    const accent = getComputedStyle(element, '::after')
    const fadeStyle = getComputedStyle(fade)
    const fill = fadeStyle.getPropertyValue('--dsw-specific-sidebar-fill').trim()
    if (!CSS.supports('color', fill)) throw new Error(`Native sidebar fill is not a resolved color: ${fill}`)
    // Detached pixel normalization compares equivalent CSS color syntaxes without
    // inserting a test element into the host's tree or affecting its observers.
    const context = new OffscreenCanvas(1, 1).getContext('2d')
    if (context === null) throw new Error('Could not normalize native sidebar colors')
    const color = value => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data]
    }
    return {
      key: element.getAttribute('data-row-key'),
      role: element.getAttribute('role'),
      ariaSelected: element.getAttribute('aria-selected'),
      leadingDisplay: getComputedStyle(element.querySelector('[data-prism-session-leading]')).display,
      background: rootStyle.backgroundColor,
      backgroundRgba: color(rootStyle.backgroundColor),
      nativeFill: fill,
      nativeFillRgba: color(fill),
      fadeImage: fadeStyle.backgroundImage,
      fadeHeight: fadeStyle.height,
      selectedImage: rowStyle.backgroundImage,
      selectedShadow: rowStyle.boxShadow,
      accent: {
        content: accent.content,
        width: accent.width,
        left: accent.left,
        top: accent.top,
        bottom: accent.bottom,
        image: accent.backgroundImage,
        shadow: accent.boxShadow,
      },
    }
  })
  evidence.sidebar = sidebar
  assert.equal(sidebar.role, 'treeitem')
  assert.match(sidebar.key, /^session:/)
  assert.equal(sidebar.ariaSelected, 'true')
  assert.equal(sidebar.leadingDisplay, 'none', 'the native leading spinner seat must not reserve title space')
  assert.equal(sidebar.selectedImage, 'none')
  assert.notEqual(sidebar.selectedShadow, 'none')
  assert.equal(sidebar.accent.content, '""')
  assert.equal(sidebar.accent.width, '2.5px')
  assert.equal(sidebar.accent.left, '4px')
  assert.equal(sidebar.accent.top, '6px')
  assert.equal(sidebar.accent.bottom, '6px')
  assert.match(sidebar.accent.image, /linear-gradient/)
  assert.notEqual(sidebar.accent.shadow, 'none')
  assert.equal(sidebar.fadeHeight, '24px')
  assert.match(sidebar.fadeImage, /^linear-gradient\(/)
  assert.ok(sidebar.fadeImage.endsWith(`${sidebar.background})`), 'native fade must end at the rendered sidebar background color')
  assert.deepEqual(sidebar.nativeFillRgba, sidebar.backgroundRgba, 'native scrollFade variable must match the rendered sidebar background')
  assert.equal(sidebar.backgroundRgba[3], 255, 'sidebar surface must be opaque')
  recordCheck('existing rc.5 treeitem/aria-selected has the upstream accent and a matching native sidebar fade')
}

async function checkPointerRim() {
  const card = page.locator('[data-composer-card]:visible').filter({ has: page.locator('[data-composer-input][role="textbox"][contenteditable="true"]') }).first()
  const input = card.locator('[data-composer-input][role="textbox"][contenteditable="true"]')
  await input.waitFor({ state: 'visible' })
  await input.scrollIntoViewIfNeeded()
  await page.mouse.move(20, 20)
  await page.waitForTimeout(1900)
  const inputBox = await input.boundingBox()
  assert.ok(inputBox && inputBox.width > 0 && inputBox.height > 0, 'native Lexical composer must be visible')
  const target = {
    x: inputBox.x + Math.min(40, inputBox.width / 2),
    y: inputBox.y + Math.min(4, inputBox.height / 2),
  }
  const cardHandle = await card.elementHandle()
  assert.ok(cardHandle, 'native composer must remain mounted for the pointer probe')
  // Real browser input must reach the delegated pointer listener and activate
  // the canvas. No runtime method, custom event or DOM marker is written here.
  await page.mouse.move(target.x, target.y, { steps: 16 })
  const pixels = await page.waitForFunction(card => {
    const canvas = card.querySelector('canvas.ag-cs-prism-rim-cv')
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0 || canvas.height === 0) return false
    const style = getComputedStyle(canvas)
    const rect = canvas.getBoundingClientRect()
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0 || rect.width === 0 || rect.height === 0) return false
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('Prism rim canvas has no readable 2D backing')
    const image = context.getImageData(0, 0, canvas.width, canvas.height).data
    let paintedPixels = 0
    let coloredPixels = 0
    for (let index = 0; index < image.length; index += 4) {
      if (image[index + 3] === 0) continue
      paintedPixels += 1
      const chroma = Math.max(image[index], image[index + 1], image[index + 2]) - Math.min(image[index], image[index + 1], image[index + 2])
      if (chroma > 8) coloredPixels += 1
    }
    if (coloredPixels === 0) return false
    return { width: canvas.width, height: canvas.height, cssWidth: rect.width, cssHeight: rect.height, paintedPixels, coloredPixels }
  }, cardHandle, { polling: 'raf', timeout: 5000 })
  evidence.rim = { pointer: target, ...await pixels.jsonValue() }
  await pixels.dispose()
  await cardHandle.dispose()
  assert.ok(evidence.rim.width > 0 && evidence.rim.height > 0, 'pointer movement must allocate a nonzero rim backing')
  assert.ok(evidence.rim.coloredPixels > 0, 'pointer movement must paint nontransparent, chromatic rim pixels')
  await card.screenshot({ path: join(output, 'native-composer-rim.png'), animations: 'disabled' })
  recordCheck('real mouse movement near the native input paints colored pixels on a visible nonzero prism rim canvas')
}

async function checkSeasonalAndBlur() {
  const snow = page.locator('[data-prism-seasonal-snow] canvas')
  await snow.waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')
    if (!canvas || canvas.width <= 0) return false
    return canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0)
  })
  const geometry = await snow.evaluate(canvas => ({ height: canvas.style.height, top: getComputedStyle(canvas).top, left: getComputedStyle(canvas).left,
    pointerEvents: getComputedStyle(canvas.parentElement).pointerEvents, width: canvas.style.width,
    overlayWidth: canvas.parentElement.clientWidth,
    cardWidth: canvas.closest('[data-composer-card]').getBoundingClientRect().width }))
  assert.equal(geometry.height, '124px')
  assert.equal(geometry.top, '-101px')
  assert.equal(geometry.left, '-16px')
  assert.equal(geometry.pointerEvents, 'none')
  assert.equal(parseFloat(geometry.width), geometry.overlayWidth + 32)
  await page.evaluate(() => {
    globalThis.__prismVisiblePets = [...document.querySelectorAll('[data-mascot-id] canvas, canvas[data-mini-crab]')]
    window.dispatchEvent(new Event('blur'))
  })
  await page.waitForTimeout(350)
  assert.equal(await page.evaluate(() => globalThis.__prismVisiblePets.length === 7 && globalThis.__prismVisiblePets.every(canvas => {
    if (!canvas.isConnected || canvas.width <= 0 || canvas.height <= 0) return false
    return canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0)
  })), true, 'visible unfocused window must retain all seven painted companion canvases')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.screenshot({ path: join(output, 'native-seasonal-conversation.png'), animations: 'disabled' })
  evidence.seasonal = { ...geometry, originalRenderer: true, visiblePetsAfterBlur: 7 }
  recordCheck('original Antigravity snow geometry and painted companions persist when the visible window loses focus')
}

async function checkProviderPreview() {
  let unintendedSelections = 0
  const inspect = request => {
    if (request.url().includes('/api/session/') && !request.url().endsWith('/modelCatalog') && request.postData()?.includes('prism-preview-fixture')) unintendedSelections++
  }
  page.on('request', inspect)
  const catalogRoute = async route => {
    const response = await route.fetch()
    const body = await response.json()
    assert.equal(body.result.ok, true)
    const value = body.result.value
    value.routableProviders.push('prism-preview-fixture')
    value.groups.push({ id: 'prism-preview-fixture', name: 'Preview provider', models: [
      { id: 'plain', name: 'Plain model' },
      { id: 'reasoner', name: 'Reasoning model', reasoning: { defaultEffort: 'low', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }] } },
    ] })
    await route.fulfill({ response, json: body })
  }
  await page.route('**/api/session/modelCatalog', catalogRoute)
  await page.reload({ waitUntil: 'domcontentloaded' })
  const trigger = page.getByRole('button', { name: /选择模型，当前/ })
  await trigger.waitFor()
  const original = await trigger.innerText()
  await trigger.click()
  await page.keyboard.press('Escape')
  await trigger.focus()
  const focus = await trigger.evaluate(element => {
    const style = getComputedStyle(element)
    return { shadow: style.boxShadow, outline: style.outlineColor }
  })
  assert.equal(focus.shadow, 'none', 'returning focus to the native model trigger must not restore its blue halo')
  await trigger.screenshot({ path: join(output, 'native-model-focus.png') })
  recordCheck('model trigger keeps a quiet keyboard cue without a blue focus shadow')
  await trigger.click()
  await page.locator('.prism-model-provider').click()
  await page.getByRole('menuitemradio', { name: /Preview provider/ }).click()
  const slider = page.getByRole('slider', { name: '推理等级', exact: true })
  await slider.waitFor({ state: 'visible' })
  assert.equal(await slider.getAttribute('aria-disabled'), 'true')
  assert.equal(await slider.getAttribute('aria-valuetext'), 'Low')
  await slider.focus(); await slider.press('End')
  assert.equal(await slider.getAttribute('aria-valuetext'), 'Low')
  assert.equal(unintendedSelections, 0)
  assert.equal(await trigger.innerText(), original)
  await page.screenshot({ path: join(output, 'native-provider-preview.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.unroute('**/api/session/modelCatalog', catalogRoute)
  page.off('request', inspect)
  recordCheck('browsing a second provider shows its real reasoning ladder without selecting a model or changing effort')
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await dismissWelcome()
  await ensurePluginEnabled()
  await page.locator('[data-prism-native-release]').waitFor()
  const detail = await page.locator('[data-prism-release-sections]').evaluate(sections => {
    const release = sections.querySelector('[data-prism-release-first]')
    const readme = [...sections.children].find(section => section !== release)
    return {
      releaseBottom: release.getBoundingClientRect().bottom,
      readmeTop: readme.getBoundingClientRect().top,
      emblem: release.querySelector('[data-ag-prism-whale-emblem]') !== null,
    }
  })
  assert.ok(detail.releaseBottom <= detail.readmeTop, 'the update card must precede the introduction visually')
  assert.ok(detail.emblem, 'the update card must use the shared whale mark')
  const icon = page.locator('[data-plugin-detail="dsh-obsidian-prism"] img').first()
  const iconUrl = await icon.getAttribute('src')
  const iconResponse = iconUrl.startsWith('data:') ? null : await page.request.get(new URL(iconUrl, url).href)
  if (iconResponse) assert.equal(iconResponse.status(), 200)
  const iconText = iconResponse ? await iconResponse.text() : iconUrl.slice(0, iconUrl.indexOf(',')).endsWith(';base64')
    ? Buffer.from(iconUrl.slice(iconUrl.indexOf(',') + 1), 'base64').toString('utf8')
    : decodeURIComponent(iconUrl.slice(iconUrl.indexOf(',') + 1))
  assert.equal(iconText, await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8'))
  await page.screenshot({ path: join(output, 'native-plugin-details.png'), fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: '收起侧边栏', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  // Native sidebar collapse and Chromium viewport resize settle independently.
  // Measure the resulting narrow layout after both have reached the requested size.
  await page.waitForFunction(() => {
    const box = document.querySelector('[data-prism-native-release]')?.getBoundingClientRect()
    return innerWidth === 390 && box && box.width >= 260 && box.x >= 0 && box.right <= 391
  })
  const detailCard = await page.locator('[data-prism-native-release]').boundingBox()
  assert.ok(detailCard && detailCard.width >= 260 && detailCard.x >= 0 && detailCard.x + detailCard.width <= 391, 'with the native sidebar collapsed, narrow details must retain a readable card width')
  const releaseButton = page.locator('[data-prism-native-release]').getByRole('button', { name: '检查更新', exact: true })
  await releaseButton.waitFor()
  assert.equal(await releaseButton.evaluate(element => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) }), true)
  await page.screenshot({ path: join(output, 'native-plugin-details-390.png'), fullPage: true, animations: 'disabled' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  if (await page.getByRole('button', { name: '展开侧边栏', exact: true }).isVisible()) await page.getByRole('button', { name: '展开侧边栏', exact: true }).click()
  recordCheck('native details shows the shared transparent whale icon and puts updates above the introduction')
  await openSettings()
  recordCheck('native settings section and package version')

  const before = await page.locator('html').getAttribute('data-ag-cs-palette')
  const expected = before === 'warm' ? 'obsidian' : 'warm'
  const accepted = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('palette'))
  await page.getByRole('button', { name: expected === 'warm' ? '暖炭 / 暖雪花石' : '黑曜暗 / 日光晶', exact: true }).click()
  const response = await accepted
  assert.equal(response.status(), 200)
  await response.finished()
  await page.waitForFunction(value => document.documentElement.getAttribute('data-ag-cs-palette') === value, expected)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await dismissWelcome()
  await openSettings()
  assert.equal(await page.locator('html').getAttribute('data-ag-cs-palette'), expected)
  recordCheck('native settings mutation and persistence after reload')
  await page.screenshot({ path: join(output, 'native-settings.png'), fullPage: true, animations: 'disabled' })

  await page.setViewportSize({ width: 390, height: 844 })
  const card = await page.getByRole('dialog', { name: '设置', exact: true }).locator('[data-prism-plugin-card]').boundingBox()
  assert.ok(card && card.x >= 0 && card.x + card.width <= 391, 'plugin card must fit the narrow settings panel')
  await page.screenshot({ path: join(output, 'native-settings-390.png'), fullPage: true, animations: 'disabled' })
  recordCheck('390px settings card fit')
  await page.setViewportSize({ width: 1440, height: 1000 })

  await page.getByRole('dialog', { name: '设置', exact: true }).getByRole('button', { name: '检查更新', exact: true }).click()
  await page.getByRole('dialog', { name: '设置', exact: true }).getByText('已是当前渠道的最新版。', { exact: true }).waitFor()
  assert.equal(await page.getByRole('dialog', { name: '设置', exact: true }).locator('[data-prism-release]').innerText(), `v${version}`)
  recordCheck('settings release card checks GitHub updates in place')

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '内置插件', exact: true }).click()
  await page.getByRole('tab', { name: 'Prism 主题', exact: true }).click()
  await page.getByRole('dialog', { name: '设置', exact: true }).locator('[data-prism-release]').waitFor()
  recordCheck('Prism contributes a tab under Settings > Plugins')

  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await configureOpticalChecks()
  await page.locator('[data-prism-tab="appearance"]').click()
  const seasonalSwitch = page.getByRole('switch', { name: '季节特效', exact: true })
  if (await seasonalSwitch.getAttribute('aria-checked') !== 'true') await seasonalSwitch.click()
  await page.locator('[data-prism-tab="workspace"]').click()
  const mascotSelect = page.locator('[data-prism-mascot-select]')
  assert.deepEqual(
    await mascotSelect.locator('option').evaluateAll(options => options.map(option => option.value).filter(value => !value.startsWith('r:'))),
    ['whale', 'clawd', 'cat', 'dragon', 'crew', 'crab', 'minis', 'quad', 'quad-minis', 'off'],
  )
  if (await mascotSelect.inputValue() !== 'quad-minis') {
    const mascotAccepted = page.waitForResponse(response =>
      response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('mascot'))
    await mascotSelect.selectOption('quad-minis')
    const mascotResponse = await mascotAccepted
    assert.equal(mascotResponse.status(), 200)
    await mascotResponse.finished()
  }
  await page.locator('[data-prism-mascot-count]').filter({ hasText: '主宠 4/4' }).waitFor()
  assert.equal(await page.locator('[data-prism-mascot-stage-open]').isVisible(), true, 'native roster settings must expose the casting-stage control')
  await page.keyboard.press('Escape')
  await checkNativeSidebar()
  await checkPointerRim()
  const stage = page.locator('[data-composer-card] [data-mascot-stage="true"]')
  await stage.waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const stage = document.querySelector('[data-composer-card] [data-mascot-stage="true"]')
    if (stage === null || stage.querySelectorAll('[data-mascot-id]').length !== 4 || stage.querySelectorAll('canvas[data-mini-crab]').length !== 3) return false
    const canvases = [...stage.querySelectorAll('[data-mascot-id] canvas, canvas[data-mini-crab]')]
    return canvases.length === 7 && canvases.every(canvas => {
      if (canvas.width === 0 || canvas.height === 0) return false
      const context = canvas.getContext('2d')
      return context !== null && context.getImageData(0, 0, canvas.width, canvas.height).data.some((channel, index) => index % 4 === 3 && channel > 0)
    })
  })

  const actors = await stage.locator('[data-mascot-id]').evaluateAll(items =>
    items.map(item => ({ id: item.getAttribute('data-mascot-id'), tabIndex: item.tabIndex })))
  const miniIds = await stage.locator('canvas[data-mini-crab]').evaluateAll(canvases => canvases.map(canvas => canvas.getAttribute('data-mini-crab')).sort())
  assert.deepEqual(actors.map(actor => actor.id).sort(), ['cat', 'clawd', 'dragon', 'whale'])
  assert.deepEqual(miniIds, ['cowboy', 'shades', 'wizard'])
  assert.ok(actors.every(actor => actor.tabIndex === 0))
  evidence.mascot = { mode: 'quad-minis', actors, miniIds, paintedCanvases: 7 }
  recordCheck('quad-minis settings mount all four upstream main companions and three painted miniature crabs on the native composer')

  const whale = stage.locator('[data-mascot-id="whale"]')
  const whaleCanvas = whale.locator('canvas')
  const beforePoke = createHash('sha256').update(await whaleCanvas.evaluate(canvas => canvas.toDataURL())).digest('hex')
  await whale.focus()
  await whale.press('Enter')
  await page.waitForTimeout(220)
  const afterPoke = createHash('sha256').update(await whaleCanvas.evaluate(canvas => canvas.toDataURL())).digest('hex')
  assert.notEqual(afterPoke, beforePoke, 'keyboard activation must animate the upstream whale')

  const dispatchedDrag = await page.evaluate(() => {
    const stage = document.querySelector('[data-composer-card] [data-mascot-stage="true"]')
    const whaleEl = stage?.querySelector('[data-mascot-id="whale"]')
    const catEl = stage?.querySelector('[data-mascot-id="cat"]')
    if (!(whaleEl instanceof HTMLElement) || !(catEl instanceof HTMLElement)) return false
    const readX = element => Number(element.style.transform.match(/translate3d\(([-\d.]+)px/u)?.[1])
    const readY = element => Number(element.style.transform.match(/translate3d\([-\d.]+px, ([-\d.]+)px/u)?.[1] ?? 0)
    const stageRect = whaleEl.parentElement?.getBoundingClientRect()
    const whaleX = readX(whaleEl)
    const whaleY = readY(whaleEl)
    const catX = readX(catEl)
    if (stageRect === undefined || !Number.isFinite(whaleX) || !Number.isFinite(catX)) return false
    globalThis.__prismStackObserved = false
    const observeStack = () => {
      if (Math.abs(readX(whaleEl) - catX) < 1.5 && readY(whaleEl) < 0) {
        globalThis.__prismStackObserved = true
      }
    }
    const observer = new MutationObserver(observeStack)
    observer.observe(whaleEl, { attributes: true, attributeFilter: ['style'] })
    globalThis.setTimeout(() => observer.disconnect(), 1500)
    const send = (type, x, y, buttons) => whaleEl.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
      buttons,
      isPrimary: true,
    }))
    send('pointerdown', stageRect.left + whaleX + 48, stageRect.top + whaleY + 42, 1)
    send('pointermove', stageRect.left + catX + 48, stageRect.top + whaleY + 20, 1)
    send('pointermove', stageRect.left + catX + 48, stageRect.top + whaleY + 20, 1)
    send('pointerup', stageRect.left + catX + 48, stageRect.top + whaleY + 20, 0)
    observeStack()
    return true
  })
  assert.equal(dispatchedDrag, true, 'the upstream actors must accept pointer drag events')
  await page.waitForFunction(() => globalThis.__prismStackObserved === true)
  assert.equal(await whale.evaluate(() => globalThis.__prismStackObserved), true)
  recordCheck('upstream keyboard activation, pointer drag and stacking')
  await page.waitForTimeout(1500)

  await page.waitForFunction(() => document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-sleep') === '1')
  const continuity = await page.evaluate(() => {
    const host = document.querySelector('.ag-cs-conv-aura-host')
    const stage = document.querySelector('[data-mascot-stage]')
    globalThis.__prismContinuity = { host, stage, canvas: host?.querySelector('canvas'), actors: [...stage.querySelectorAll('[data-mascot-id]')] }
    return { backing: [...host.querySelectorAll('canvas')].map(c => [c.width, c.height]), phase: host.getAttribute('data-aura-phase') }
  })
  assert.ok(continuity.backing.length === 1 && continuity.backing[0].every(n => n > 0), 'retain the painted horizon backing')
  const sessionRows = page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  for (const index of [1, 2, 0, 3, 1, 0]) {
    const destination = sessionRows.nth(index)
    const key = await destination.getAttribute('data-row-key')
    await destination.click()
    await page.waitForFunction(key => document.querySelector(`[data-row-key="${key}"]`)?.getAttribute('aria-selected') === 'true', key)
    await page.waitForFunction(key => document.querySelector(`[data-conversation-session="${key.slice(8)}"]`) !== null, key)
    const after = await page.evaluate(() => {
      const { host, stage, canvas, actors } = globalThis.__prismContinuity
      return {
        hostConnected: host.isConnected, sameCanvas: host.querySelector('canvas') === canvas,
        stageConnected: stage.isConnected, sameActors: actors.every(actor => stage.contains(actor)),
        backing: [...host.querySelectorAll('canvas')].map(c => [c.width, c.height]),
        phase: host.getAttribute('data-aura-phase'), veil: document.querySelectorAll('.ag-cs-liftoff-veil').length,
      }
    })
    assert.deepEqual(after, { hostConnected: true, sameCanvas: true, stageConnected: true, sameActors: true, ...continuity, veil: 0 })
  }
  evidence.continuity = { switches: 6, sameCanvas: true, sameBackingSize: true, sameActors: true, entranceVeils: 0 }
  recordCheck('existing sessions retain the same horizon backing size, canvas and companion nodes across six switches')
  await checkSeasonalAndBlur()

  await page.getByRole('button', { name: /选择模型，当前/ }).click()
  await page.getByRole('slider', { name: '推理等级', exact: true }).waitFor({ state: 'visible' })
  assert.ok(await page.locator('.prism-model-list [role="menuitemradio"]').count() >= 2)
  const effortStyle = await page.locator('.ces-ag-effort-head').evaluate(element => {
    const title = getComputedStyle(element.querySelector('.ces-ag-effort-title'))
    const value = getComputedStyle(element.querySelector('.ces-ag-effort-value'))
    const caption = document.querySelector('[data-slot="conversation.input.model"] [data-prism-effort-color]')
    return { captionColor: caption && getComputedStyle(caption).color, valueColor: value.color, titleSize: title.fontSize, valueSize: value.fontSize }
  })
  assert.equal(effortStyle.captionColor, effortStyle.valueColor)
  assert.equal(effortStyle.titleSize, effortStyle.valueSize)
  await page.getByRole('button', { name: /选择模型，当前/ }).click()
  recordCheck('model menu initially shows current-provider models and reasoning slider with matching effort typography')

  for (const [label, expected] of [['生成吞吐', 'tok/s'], ['缓存命中率', '42%'], ['上下文窗口', '上下文']]) {
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).click()
    const popup = page.locator('[data-prism-metrics-only][role="dialog"]')
    await popup.waitFor({ state: 'visible' })
    assert.ok((await popup.innerText()).includes(expected))
    const bounds = await popup.boundingBox()
    const bottleCard = label === '上下文窗口'
    assert.ok(bounds && bounds.width <= (bottleCard ? 286 : 234) && bounds.height <= (bottleCard ? 218 : 186), `${label} must remain a compact, readable card`)
    if (bottleCard) {
      assert.equal(await popup.locator('[data-prism-upstream-water]').count(), 1, 'context uses the retained upstream physical renderer')
      await popup.locator('[data-prism-upstream-water][data-renderer]').waitFor()
    }
    assert.equal(await popup.getByRole('navigation').count(), 0, 'native cards have one heading without repeated tab navigation')
    const composerTop = await page.locator('[data-composer-card]:visible').last().evaluate(card => {
      return card.getBoundingClientRect().top
    })
    assert.ok(Math.abs(bounds.y + bounds.height - (composerTop - 8)) < 2, `${label} must sit 8px above the input without pet avoidance`)
    await popup.screenshot({ path: join(output, `native-metric-${label}-card.png`), animations: 'disabled' })
    await page.screenshot({ path: join(output, `native-metric-${label}.png`), animations: 'disabled' })
    await page.keyboard.press('Escape')
  }
  recordCheck('speed, cache and context cards expose readable native session data')

  console.error('native-smoke: checking page responsiveness after drag')
  await page.evaluate(() => 1)
  console.error('native-smoke: page responsive after drag')

  const row = await page.evaluate(() => window.__DSH_BOOT__.entries.find(entry => entry.id === 'dsh-obsidian-prism'))
  for (const name of ['context-menu', 'inline-diff', 'omni', 'thought', 'suggester', 'wallpaper', 'omni-pane']) {
    const chunk = await page.request.get(new URL(`/plugins/dsh-obsidian-prism/client.${name}.js?rev=${row.rev}`, url).href)
    assert.equal(chunk.status(), 200, `${name} must use the native chunk route`)
    assert.ok((await chunk.text()).includes(`chunk:"client.${name}.js"`), `${name} must register as a package-local chunk`)
  }
  recordCheck('all seven native optional chunk routes')
  await checkProviderPreview()
  assert.deepEqual(errors, [])
  const result = { harness: '0.2.2-rc.5', plugin: version, checks, evidence, errors }
  await writeFile(join(output, 'native-smoke.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(JSON.stringify({ errors, completed: checks, evidence, body: (await page.locator('body').innerText()).slice(-5000) }, null, 2))
  await page.screenshot({ path: join(output, 'native-smoke-failure.png'), fullPage: true, animations: 'disabled' })
  throw error
} finally {
  await browser.close()
}
