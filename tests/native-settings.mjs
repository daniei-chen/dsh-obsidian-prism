/** Actual native settings persistence and effects; isolated synthetic profiles only. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'
import { translatePrism } from '../src/theme/shared/i18n.ts'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-settings'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
await page.clock.setFixedTime(new Date('2026-12-05T10:00:00+08:00'))
page.setDefaultTimeout(10000)
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const checks = [], settings = [], evidence = {}, errors = []
page.on('pageerror', error => errors.push(error.message))
async function openSettings() {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="all"]').click()
}
async function set(field, value) {
  if (field === 'placeholderStyle') await set('composerRestyle', true)
  if (field === 'sidebarCompact' || field === 'sidebarNavFold') await set('sidebarRestyle', true)
  const toggle = dialog.locator(`[data-prism-setting="${field}"][role="switch"]`)
  if (await toggle.count()) {
    if (await toggle.getAttribute('aria-checked') === String(value)) return
    const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(`"${field}"`))
    await toggle.click(); assert.equal((await receipt).status(), 200)
    await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][role="switch"]`)?.getAttribute('aria-checked') === value, { field, value: String(value) })
    return
  }
  const control = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${String(value)}"]`)
  assert.equal(await control.count(), 1, `one real ${field} control`)
  if (await control.getAttribute('aria-pressed') === 'true') return
  const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(`"${field}"`))
  await control.click()
  assert.equal((await receipt).status(), 200)
  await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { field, value: String(value) })
  const attributes = { palette: 'palette', lightPreset: 'light-preset', accentTone: 'accent', cornerStyle: 'corners', darkAuraStyle: 'dark-aura-style', darkAura: 'dark-aura', performanceMode: 'perf', motionLevel: 'motion', targetFps: 'target-fps', logoInk: 'logo-ink', homeLayout: 'home', telemetryModule: 'telemetry', effortSliderModule: 'effort-slider', effortMemory: 'effort-memory' }
  const binary = { homeRipple: 'home-ripple', sidebarRestyle: 'sidebar', sidebarCompact: 'sidebar-compact', sidebarNavFold: 'sidebar-fold', composerRestyle: 'composer' }
  const attribute = field === 'userBubbleStyle' ? 'data-ag-prism-bubble-style'
    : field === 'permissionIconTone' ? 'data-ag-prism-perm-tone'
    : attributes[field] ? `data-ag-cs-${attributes[field]}`
      : binary[field] ? `data-ag-cs-${binary[field]}` : undefined
  if (attribute) {
    const expected = binary[field] ? (value === true || value === 'true' || value === 'on' ? 'on' : 'off') : String(value)
    await page.waitForFunction(({ attribute, expected }) => document.documentElement.getAttribute(attribute) === expected, { attribute, expected })
  }
}
async function closeSettings() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function dismissWelcome() {
  const proceed = page.getByRole('button', { name: '继续', exact: true })
  await proceed.waitFor({ timeout: 5000 }).catch(() => {})
  if (await proceed.isVisible()) await proceed.click()
  const title = page.getByText('开始使用', { exact: true })
  await title.waitFor({ timeout: 5000 }).catch(() => {})
  if (await title.isVisible()) await page.getByRole('button', { name: '关闭', exact: true }).click()
}
try {
  await page.route('**/api/session/prompt', route => route.abort('blockedbyclient'))
  await page.route('**/prism-api/thought/rpc', async route => {
    const body = route.request().postDataJSON()
    if (body.action !== 'translate') return route.continue()
    await route.fulfill({ json: { ok: true, translatedText: `本地译文：${body.text}`, engine: 'machine' } })
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await dismissWelcome()
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await openSettings()
  // Indexed selects/checkboxes also carry setting metadata; their own suites use
  // selectOption/check. This pass exercises actual segmented buttons and switches.
  const fields = await dialog.locator('button[data-prism-setting]').evaluateAll(elements => [...new Set(elements.map(element => element.getAttribute('data-prism-setting')))])
  for (const field of fields) {
    const controls = dialog.locator(`[data-prism-setting="${field}"]`)
    const isSwitch = await controls.first().getAttribute('role') === 'switch'
    const values = isSwitch ? ['false', 'true'] : await controls.evaluateAll(elements => elements.map(element => element.getAttribute('data-prism-setting-value')))
    const selected = dialog.locator(`[data-prism-setting="${field}"][aria-pressed="true"]`)
    const original = isSwitch ? await controls.getAttribute('aria-checked')
      : await selected.count() ? await selected.getAttribute('data-prism-setting-value') : values[0]
    for (const value of values) await set(field, value)
    await set(field, original)
    settings.push({ field, values })
    console.error(`native-settings: ${field} (${values.length} choices)`)
  }
  checks.push(`${settings.length} segmented settings save through the native form and synchronize their selected state`)

  const bubble = page.locator('[data-user-message] [data-message-bubble]').first()
  await bubble.waitFor({ state: 'visible' })
  const originalBubbleStyle = await page.locator('html').getAttribute('data-ag-prism-bubble-style')
  await set('userBubbleStyle', 'prism')
  await closeSettings()
  evidence.bubblePrism = await bubble.evaluate(element => ({
    backgroundImage: getComputedStyle(element).backgroundImage,
    borderStyle: getComputedStyle(element).borderStyle,
    rootStyle: document.documentElement.getAttribute('data-ag-prism-bubble-style'),
  }))
  assert.match(evidence.bubblePrism.backgroundImage, /linear-gradient/)
  assert.equal(evidence.bubblePrism.rootStyle, 'prism')
  await bubble.hover()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-user-message] [data-message-bubble]'), '::after').opacity === '1')
  await bubble.screenshot({ path: join(output, 'native-bubble-prism.png') })
  await openSettings()
  await set('userBubbleStyle', 'aura')
  await closeSettings()
  evidence.bubbleAura = await bubble.evaluate(element => ({
    glow: getComputedStyle(element).boxShadow,
    background: getComputedStyle(element).backgroundImage,
    tint: getComputedStyle(element, '::after').backgroundImage,
    rootStyle: document.documentElement.getAttribute('data-ag-prism-bubble-style'),
  }))
  assert.equal(evidence.bubbleAura.glow, 'none')
  assert.match(evidence.bubbleAura.background, /radial-gradient/)
  assert.match(evidence.bubbleAura.tint, /radial-gradient/)
  assert.equal(evidence.bubbleAura.rootStyle, 'aura')
  await bubble.hover()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-user-message] [data-message-bubble]'), '::after').opacity === '1')
  await bubble.screenshot({ path: join(output, 'native-bubble-aura.png') })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-prism-bubble-style') === 'aura')
  await openSettings()
  await set('userBubbleStyle', 'classic')
  await closeSettings()
  assert.equal(await bubble.evaluate(element => getComputedStyle(element).backgroundImage), 'none')
  await openSettings()
  await set('userBubbleStyle', originalBubbleStyle ?? 'classic')
  checks.push('upstream classic, prism and aura message finishes style the actual Harness data-message-bubble node and restore the classic default')

  const originalPermissionTone = await page.locator('html').getAttribute('data-ag-prism-perm-tone')
  await set('permissionIconTone', 'duotone'); await closeSettings()
  const permission = page.locator('[data-slot="conversation.input.permission"] button').first()
  await permission.locator('[data-ag-prism-va-icon]').waitFor()
  assert.equal(await permission.locator('[data-ag-prism-va-orig-svg]').count(), 1)
  await permission.click()
  const permissionMenu = page.locator('[role="menu"][data-anchor-side="top"]').filter({ has: page.locator('[data-prism-permission-option]') })
  await permissionMenu.waitFor()
  const decoratedPermissions = await permissionMenu.locator('[data-ag-prism-va-icon]').count()
  assert.ok(decoratedPermissions >= 3, 'all advertised native permission modes retain upstream decorations')
  const fullAccess = permissionMenu.getByRole('menuitem', { name: /完全权限|完全访问|Full access/ })
  await fullAccess.click()
  const risk = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '取消', exact: true }) })
  await risk.waitFor()
  await risk.getByRole('button', { name: '取消', exact: true }).click()
  await page.screenshot({ path: join(output, 'native-permission-duotone.png') })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await permission.locator('[data-ag-prism-va-icon]').waitFor()
  await openSettings(); await set('permissionIconTone', 'off'); await closeSettings()
  await page.waitForFunction(() => !document.querySelector('[data-ag-prism-va-icon], [data-ag-prism-va-orig-svg]'))
  assert.equal(await permission.locator('svg').count(), 2, 'native permission and chevron drawings remain intact')
  await openSettings(); await set('permissionIconTone', originalPermissionTone ?? 'off')
  checks.push('original upstream permission artwork persists after reload; native full-access confirmation remains required and native icons restore when off')

  await set('composerRestyle', false)
  assert.equal(await dialog.locator('[data-prism-setting="placeholderStyle"][data-prism-setting-value="studio"]').isDisabled(), true)
  await set('sidebarRestyle', false)
  assert.equal(await dialog.locator('[data-prism-setting="sidebarCompact"][data-prism-setting-value="true"]').isDisabled(), true)
  assert.equal(await dialog.locator('[data-prism-setting="sidebarNavFold"][data-prism-setting-value="on"]').isDisabled(), true)
  await set('composerRestyle', true); await set('sidebarRestyle', true)
  checks.push('dependent placeholder and sidebar controls are disabled when their parent styling is off, matching upstream')

  await set('palette', 'obsidian'); await set('lightPreset', 'crystal'); await set('motionLevel', 'standard')
  await set('sidebarCompact', true); await closeSettings()
  const compact = await page.locator('[data-row-key^="session:"]').first().evaluate(element => element.getBoundingClientRect().height)
  await openSettings(); await set('sidebarCompact', false); await closeSettings()
  const ordinary = await page.locator('[data-row-key^="session:"]').first().evaluate(element => element.getBoundingClientRect().height)
  assert.ok(compact < ordinary, 'compact choice must alter real native row height')
  evidence.rows = { compact, ordinary }
  checks.push('compact sidebar changes the measured native row height')

  const composer = page.locator('[data-composer-input][contenteditable="true"]')
  await openSettings(); await set('placeholderStyle', 'host'); await closeSettings()
  await page.waitForFunction(() => !document.querySelector('[data-composer-card]')?.hasAttribute('data-ag-cs-placeholder'))
  const hostPlaceholder = await composer.getAttribute('data-placeholder')
  await openSettings(); await set('placeholderStyle', 'studio'); await closeSettings()
  const studio = translatePrism('zh-CN', 'studioPlaceholder')
  await page.waitForFunction(text => document.querySelector('[data-composer-input]')?.getAttribute('data-placeholder') === text, studio)
  assert.equal(await page.locator('[data-composer-placeholder]').innerText(), studio)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(text => document.querySelector('[data-composer-input]')?.getAttribute('data-placeholder') === text, studio)
  await openSettings(); await set('placeholderStyle', 'host'); await closeSettings()
  await page.waitForFunction(text => document.querySelector('[data-composer-input]')?.getAttribute('data-placeholder') === text, hostPlaceholder)
  assert.equal(await composer.getAttribute('data-placeholder'), hostPlaceholder)
  evidence.placeholder = { studio, host: hostPlaceholder }
  checks.push('native Lexical placeholder changes, persists after reload and restores the host placeholder')

  await page.locator('[data-sidebar-new-session]').first().click()
  await openSettings(); await set('homeLayout', 'studio'); await closeSettings()
  await page.locator('[data-ag-cs-home-seat]').waitFor({ state: 'visible' })
  await page.screenshot({ path: join(output, 'home-studio.png') })
  await openSettings(); await set('homeLayout', 'off'); await closeSettings()
  assert.equal(await page.locator('[data-prism-home-heading]').isVisible(), false)
  await openSettings(); await set('homeLayout', 'classic'); await closeSettings()
  assert.equal(await page.locator('[data-prism-home-heading]').isVisible(), true)
  checks.push('Studio, classic and hidden home layouts change the actual native page')

  const whale = page.locator('canvas[data-home-whale]')
  const originalCanvas = await whale.evaluate(canvas => ({ opacity: getComputedStyle(canvas).opacity, filter: getComputedStyle(canvas).filter, width: canvas.width }))
  assert.equal(originalCanvas.opacity, '0.38'); assert.equal(originalCanvas.filter, 'none')
  await page.mouse.click(1120, 240)
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas[data-home-whale]')
    const context = canvas?.getContext('2d')
    if (!context) return false
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let painted = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 30 && pixels[i - 1] > pixels[i - 3] + 30) painted++
    return painted > 100
  })
  const cdp = await page.context().newCDPSession(page)
  const snapshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(output, 'native-colored-whale.png'), Buffer.from(snapshot.data, 'base64'))
  await cdp.detach()
  evidence.whale = originalCanvas
  checks.push('native click-to-play dot-whale paints real blue pixels above the white home surface, without changing its renderer')

  await openSettings(); await set('motionLevel', 'off'); await closeSettings()
  assert.equal(await whale.isVisible(), false)
  await openSettings(); await set('motionLevel', 'standard'); await closeSettings()
  assert.equal(await whale.isVisible(), true)
  checks.push('motion-off also suppresses the native decorative whale animation')

  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await openSettings(); await set('thoughtTranslate', 'machine'); await set('thoughtTrigger', 'expand'); await closeSettings()
  await page.locator('[data-turn-process]').first().click()
  await page.locator('[data-process-activity="thinking"]').first().click()
  await page.locator('[data-variant="think"] [data-disclosure-row]').first().click()
  await page.locator('[data-testid="prism-thought-translated"]').first().waitFor({ state: 'visible' })
  await openSettings(); await set('thoughtTranslate', 'off'); await closeSettings()
  assert.equal(await page.locator('[data-testid="prism-thought-translated"]').count(), 0)
  checks.push('real native reasoning disclosure translates through a deterministic response and restores on disable')

  await openSettings()
  for (const [label, field, values] of [
    ['Prism 界面语言', 'language', ['en', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'zh-CN', 'auto']],
    ['对话正文字体', 'chatFont', ['system-sans', 'noto-sans', 'inter', 'harmony', 'default']],
    ['代码等宽字体', 'codeFont', ['jetbrains', 'cascadia', 'sfmono', 'default']],
  ]) {
    const select = dialog.locator(`select:not([data-prism-native-font]):has(option[value="${field === 'language' ? 'zh-CN' : field === 'chatFont' ? 'system-sans' : 'jetbrains'}"])`)
    // Locale changes rename the label, so retain the native setting's DOM node identity.
    const element = await select.elementHandle()
    for (const value of values) {
      if (await element.evaluate(node => node.value) === value) continue
      const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(`"${field}"`))
      await element.selectOption(value); assert.equal((await receipt).status(), 200)
      if (field === 'language') {
        await page.waitForFunction(text => document.querySelector('[data-prism-tab="all"]')?.textContent === text,
          translatePrism(value === 'auto' ? 'zh-CN' : value, 'tabAll'))
      } else {
        const family = { 'system-sans': 'system-ui', 'noto-sans': 'Noto Sans', inter: 'Inter', harmony: 'HarmonyOS', jetbrains: 'JetBrains', cascadia: 'Cascadia', sfmono: 'SF Mono' }[value]
        if (family) await page.waitForFunction(({ field, family }) => {
          const composer = document.querySelector('[data-composer-input]')
          return (field === 'chatFont'
            ? getComputedStyle(composer).fontFamily
            : getComputedStyle(document.body).getPropertyValue('--ds-font-family-code')).includes(family)
        }, { field, family })
      }
    }
  }
  await closeSettings()
  checks.push('all nine interface languages and native prose/code font presets save without stale settings views')

  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-settings.json'), JSON.stringify({ checks, settings, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, settings, errors, message: error.message }, null, 2))
  throw error
} finally { await browser.close() }
