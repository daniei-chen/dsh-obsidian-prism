import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-typography'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
await page.route('**/api/session/prompt', route => route.abort())
// Observe only the latest idle conversation draw. No scene, phase or theme is injected.
await page.addInitScript(() => {
  const post = Worker.prototype.postMessage
  Worker.prototype.postMessage = function(data, ...args) {
    const result = post.call(this, data, ...args)
    if (data?.type === 'draw' && data.hu?.pre1?.[0] === 8 && data.speed === .72) {
      const { dark, spec, prism, presence, reach } = data
      window.__prismIdleAura = { dark, spec, prism, presence, reach, color: data.hu.baseA }
    }
    return result
  }
})
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const checks = [], errors = [], evidence = {}
let original, initialTheme
page.on('pageerror', error => errors.push(error.message))
async function settings(tab = 'workspace') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
}
async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
async function saved(action, key) {
  const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(`"${key}"`))
  await action()
  assert.equal((await receipt).status(), 200)
}
async function expectMutationCount(expected, action) {
  let count = 0
  const sent = request => {
    if (new URL(request.url()).pathname === '/api/settings/mutate') count++
  }
  page.on('request', sent)
  try {
    await action()
    assert.equal(count, expected, 'unexpected number of Harness settings mutations')
  } finally { page.off('request', sent) }
}
async function backup() {
  await settings('config')
  await dialog.locator('[data-prism-export]').click()
  const payload = JSON.parse(await dialog.locator('textarea').inputValue())
  delete payload.thought
  return payload
}
async function restore(payload) {
  await settings('config')
  await dialog.locator('textarea').fill(JSON.stringify(payload))
  const writes = []
  const sent = response => {
    if (new URL(response.url()).pathname === '/api/settings/mutate') writes.push(response.status())
  }
  page.on('response', sent)
  try {
    await dialog.locator('[data-prism-import]').click()
    const status = dialog.locator('[data-prism-config-status]')
    await status.waitFor({ state:'visible' })
    const message = await status.innerText()
    assert.match(message, /配置已安全校验并导入|safely validated and imported/i, `Import returned ${message} (mutations: ${writes.join(', ')})`)
    assert.ok(writes.every(code => code === 200))
  } finally { page.off('response', sent) }
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]:visible, [data-prism-org-session]:visible').filter({ hasText: /RC8/ }).first().click()
  original = await backup()
  await restore({ settings: { chatFont: 'default', codeFont: 'default', language: 'auto',
    ambientIntensity:'100', darkAuraStyle:'prism', palette:'host', accentTone:'follow', motionLevel:'standard', performanceMode:'quality', userBubbleStyle:'aura', permissionIconTone:'duotone', customCss:'off' },
    nativeAppearance: { fontFamilies: { text: '', terminal: '' }, fontSizes: { text: 14 } } })
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-content-font-size').trim() === '14px'
    && getComputedStyle(document.body).getPropertyValue('--dsh-font-family-text').trim() === '')
  await settings('appearance')
  const changeTheme = async preference => {
    const button = dialog.locator('[data-prism-host-theme-opt="' + preference + '"]')
    if (await button.getAttribute('aria-pressed') !== 'true') await saved(() => button.click(), 'preference')
    await dialog.locator('[data-prism-host-theme-opt="' + preference + '"][aria-pressed="true"]').waitFor()
    if (preference !== 'system') await page.waitForFunction(expected => document.documentElement.getAttribute('data-ag-cs-theme') === expected, preference)
  }
  initialTheme = await dialog.locator('[data-prism-host-theme-opt][aria-pressed="true"]').getAttribute('data-prism-host-theme-opt')
  await changeTheme('dark')
  const levels = []
  const samples = evidence.idleConversation = []
  const observeIdle = async (tier, prism, strength, reach, spec) => {
    await page.waitForFunction(({ prism, spec }) => {
      const f = window.__prismIdleAura
      return f?.dark && f.prism === prism && f.spec === spec
    }, { prism, spec }, { timeout: 12000 }).catch(async error => {
      evidence.unexpectedIdle = await page.evaluate(() => window.__prismIdleAura ?? null)
      throw error
    })
    const frame = await page.evaluate(() => window.__prismIdleAura)
    const amplitude = frame.presence ** (1 / .78)
    // The upstream idle wave varies by up to 4.8% and 0.008 of pane height.
    assert.ok(Math.abs(amplitude - strength) <= strength * .048 + .0001, JSON.stringify(frame))
    assert.ok(Math.abs(frame.reach * .32 - reach) <= .0081, JSON.stringify(frame))
    samples.push({ tier, ...frame })
  }
  const readAlpha = async () => {
    const shadow = await dialog.locator('[data-prism-live-preview]').evaluate(el => getComputedStyle(el).boxShadow)
    const alpha = Number(shadow.match(/rgba\([^)]*,\s*([0-9.]+)\)/)?.[1] ?? shadow.match(/\/\s*([0-9.]+)\)/)?.[1])
    assert.ok(alpha > 0, shadow)
    return alpha
  }
  for (const [tier, prism, strength, reach] of [['subtle', .76, .34, .195], ['balanced', .86, .52, .23], ['vivid', .92, .70, .265]]) {
    const button = dialog.locator('[data-prism-setting="darkAura"][data-prism-setting-value="' + tier + '"]')
    if (await button.getAttribute('aria-pressed') !== 'true') await saved(() => button.click(), 'darkAura')
    await dialog.locator('[data-prism-setting="darkAura"][data-prism-setting-value="' + tier + '"][aria-pressed="true"]').waitFor()
    levels.push(await readAlpha())
    await observeIdle(tier, prism, strength, reach, 0)
  }
  assert.deepEqual(levels, [.15, .23, .31])
  evidence.auraAlpha = levels
  checks.push('Dark preview shadow opacity and live idle Worker amplitude, prism and reach match all three beta.10 tiers.')
  const paletteButton = name => dialog.locator('[data-prism-setting="palette"][data-prism-setting-value="' + name + '"]')
  await saved(() => paletteButton('warm').click(), 'palette')
  await observeIdle('warm-vivid', .92, .70 * .9, .265 * .93, 1)
  evidence.warmAlpha = await readAlpha()
  assert.equal(evidence.warmAlpha, .28)
  assert.notDeepEqual(samples[3].color, samples[2].color)
  await saved(() => paletteButton('host').click(), 'palette')
  await observeIdle('restored-vivid', .92, .70, .265, 0)
  assert.deepEqual(samples[4].color, samples[2].color)
  checks.push('Warm palette attenuates idle light and changes Worker color; Host restores the original color on the same conversation.')
  await changeTheme(initialTheme)
  initialTheme = undefined
  const accents = dialog.locator('[data-appearance-target="visualAccents"]')
  const visual = async (enabled, bubble, tone) => {
    assert.equal(await accents.getAttribute('aria-checked'), String(!enabled))
    const [receipt] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('userBubbleStyle')),
      accents.click(),
    ])
    assert.equal(receipt.status(),200)
    assert.ok(receipt.request().postData().includes('permissionIconTone'))
    await page.waitForFunction(([bubble, tone]) => document.documentElement.getAttribute('data-ag-prism-bubble-style') === bubble
      && document.documentElement.getAttribute('data-ag-prism-perm-tone') === tone, [bubble,tone])
    await dialog.locator(`[data-appearance-target="visualAccents"][aria-checked="${enabled}"]:enabled`).waitFor()
  }
  const bubbleFill = () => dialog.locator('[data-prism-preview-bubble]').evaluate(el => getComputedStyle(el).backgroundImage)
  const auraFill = await bubbleFill()
  assert.match(auraFill, /radial-gradient/)
  await visual(false,'classic','off')
  assert.equal(await bubbleFill(), 'none')
  assert.equal(await dialog.locator('[data-prism-setting="userBubbleStyle"]').first().isVisible(),false)
  const search = dialog.locator('input[id$="-settings-search"]')
  await search.fill('userBubbleStyle')
  await dialog.locator('[data-prism-setting="userBubbleStyle"]').first().waitFor()
  await search.fill('')
  await dialog.locator('[data-prism-tab="appearance"]').click()
  await visual(true,'aura','duotone')
  assert.equal(await bubbleFill(), auraFill)
  checks.push('The settings preview paints the same Aura gradients again after switching to Classic and restoring the group.')
  checks.push('The visual group changes both actual root attributes in one mutation, reveals a collapsed choice during search and restores Aura with duotone.')
  await settings()
  const ui = dialog.locator('[data-prism-native-font="text"]')
  await saved(() => ui.selectOption('inter'), 'textFontFamily')
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-font-family-text').includes('Inter'))
  evidence.ui = await page.locator('[data-sidebar-root]').evaluate(element => getComputedStyle(element).fontFamily)
  assert.ok(evidence.ui.includes('Inter'), 'native UI font must reach the themed sidebar')
  await settings()
  await saved(() => dialog.locator('[data-prism-native-font-size="text"]').selectOption('16'), 'fontSize')
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-content-font-size').trim() === '16px')
  checks.push('native UI font and content size write real Harness preferences and alter actual rendered typography')
  await settings()
  const chat = dialog.getByRole('combobox', { name: '对话正文字体', exact: true })
  await saved(() => chat.selectOption('harmony'), 'chatFont')
  await close()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-input]')).fontFamily.includes('HarmonyOS'))
  assert.ok((await page.locator('[data-sidebar-root]').evaluate(element => getComputedStyle(element).fontFamily)).includes('Inter'))
  checks.push('conversation typography overrides UI prose locally while the sidebar retains its independent interface font')
  await settings()
  await dialog.locator('[data-prism-native-font="terminal"]').selectOption('custom')
  const custom = dialog.locator('[data-prism-native-font-custom="terminal"]')
  await custom.fill('Courier New')
  await saved(() => custom.press('Enter'), 'terminalFontFamily')
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-font-family-terminal').includes('Courier New'))
  const expand = page.locator('[data-sidebar-right-expand]')
  if (await expand.isVisible()) await expand.click()
  const guide = page.locator('[data-prism-native-guide]')
  if (!await guide.isVisible()) await page.getByRole('button', { name: '新标签页', exact: true }).click()
  await guide.locator('[data-prism-guide-entry="terminal"]').click()
  await page.locator('.xterm').waitFor()
  await page.waitForFunction(() => [...document.querySelectorAll('.xterm-char-measure-element,.xterm-rows')].some(element => getComputedStyle(element).fontFamily.includes('Courier New')))
  evidence.terminal = await page.locator('.xterm').first().evaluate(element => ({
    measure: [...element.querySelectorAll('.xterm-char-measure-element,.xterm-rows')].map(node => getComputedStyle(node).fontFamily),
    canvases: element.querySelectorAll('canvas').length,
  }))
  await page.screenshot({ path: join(output, 'native-fonts-and-terminal.png') })
  checks.push('a real native terminal opens with the chosen xterm measurement/row font')
  const liveTerminal = await page.locator('.xterm').first().elementHandle()
  await settings()
  const preset = dialog.locator('[data-prism-native-font="terminal"]')
  await saved(() => preset.selectOption('sfmono'), 'terminalFontFamily')
  await close()
  await page.waitForFunction(() => [...document.querySelectorAll('.xterm-rows')].some(node => getComputedStyle(node).fontFamily.includes('SF Mono')))
  evidence.terminal.switch = await liveTerminal.evaluate(element => {
    const rows = element.querySelector('.xterm-rows')
    const sample = document.createElement('span')
    sample.style.letterSpacing = '-0.5px'
    rows.append(sample)
    try {
      const negative = getComputedStyle(sample).zIndex
      sample.style.letterSpacing = '0px'
      return { sameTerminal: element.isConnected, scoped: !!element.closest('[data-sidebar-terminal]'),
        family: getComputedStyle(rows).fontFamily, negative, normal: getComputedStyle(sample).zIndex }
    } finally { sample.remove() }
  })
  assert.equal(evidence.terminal.switch.sameTerminal, true)
  assert.equal(evidence.terminal.switch.negative, '1')
  assert.notEqual(evidence.terminal.switch.normal, '1')
  await settings()
  assert.equal(await preset.inputValue(), 'sfmono')
  await saved(() => preset.selectOption('default'), 'terminalFontFamily')
  await page.locator('style[data-prism-terminal-font]').waitFor({ state: 'detached' })
  await preset.selectOption('custom')
  await custom.fill('Courier New')
  await saved(() => custom.press('Enter'), 'terminalFontFamily')
  await close()
  await page.waitForFunction(() => [...document.querySelectorAll('.xterm-rows')].some(node => getComputedStyle(node).fontFamily.includes('Courier New')))
  assert.ok(await liveTerminal.evaluate(node => node.isConnected))
  checks.push('SF Mono, default and custom switch on the same terminal; only a controlled negative-spacing glyph gets the stacking correction')
  await settings()
  const assets = dialog.locator('[data-appearance-target="customAssets"]')
  const cssInput = dialog.locator('[data-prism-custom-css-enabled]')
  assert.equal(await cssInput.isChecked(),false)
  const familyToggle = async on => {
    const receipts = ['textFontFamily','terminalFontFamily'].map(key => page.waitForResponse(response =>
      response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes(`"${key}"`)))
    await assets.click()
    for (const response of await Promise.all(receipts)) assert.equal(response.status(),200)
    await dialog.locator(`[data-appearance-target="customAssets"][aria-checked="${on}"]:enabled`).waitFor()
    await page.waitForFunction(enabled => {
      const styles=getComputedStyle(document.body)
      const text=styles.getPropertyValue('--dsh-font-family-text').trim()
      const terminal=styles.getPropertyValue('--dsh-font-family-terminal').trim()
      return enabled ? text.includes('Inter') && terminal.includes('Courier New') : !text && !terminal.includes('Courier New')
    }, on)
    assert.equal(await cssInput.isChecked(),false)
    assert.equal(await dialog.locator('[data-prism-native-font-size="text"]').inputValue(),'16')
    assert.ok(await liveTerminal.evaluate(node => node.isConnected))
  }
  const workspace = dialog.locator('[data-prism-tab="workspace"]')
  const focusResult = async (target, control) => {
    await search.fill(target)
    await dialog.locator(`[data-prism-search-target="${target}"]`).click()
    assert.equal(await control.evaluate(node => node === node.ownerDocument.activeElement), true, `${target} must focus its control`)
  }
  await familyToggle(false)
  await expectMutationCount(0, async () => {
    await focusResult('terminalFont', preset)
    assert.equal(await preset.inputValue(), 'default')
    assert.equal(await custom.count(), 0)
    assert.equal(await dialog.locator('[data-prism-search-target="terminalFontCustom"]').count(), 0)
    await search.fill('')
    await workspace.click()
  })
  await familyToggle(true)
  assert.equal(await chat.inputValue(), 'harmony')
  checks.push('Custom Fonts & Styles restores Inter and Courier New on the same terminal, preserving the 16px size, Harmony chat font and CSS opt-out. Search focuses the collapsed terminal selector.')
  const fontState = dialog.locator('[data-prism-native-font-custom="terminal"] ~ [data-prism-font-save]')
  const invalid = '  Consolas, Invalid;  '
  await expectMutationCount(0, async () => {
    const content = dialog.locator('[data-prism-native-font-size="text"]')
    const panel = dialog.locator('[data-prism-panel-font-size]')
    await focusResult('nativeContentSize', content)
    assert.equal(await content.inputValue(), '16')
    assert.equal(await panel.isVisible(), false)
    await search.fill('uiFontSize')
    await dialog.locator('button code').filter({ hasText: /^uiFontSize$/ }).click()
    assert.equal(await panel.evaluate(node => node === document.activeElement), true)
    assert.equal(await content.isVisible(), false)
    await focusResult('themeOverride', dialog.locator('[data-prism-host-theme-opt][aria-pressed="true"]'))
    const activeScene = dialog.locator('[data-prism-scene-preset][aria-pressed="true"]')
    await focusResult('scenePreset', await activeScene.count() ? activeScene : dialog.locator('[data-prism-scene-preset="ultra"]'))
    await focusResult('terminalFontCustom', custom)
    assert.equal((await custom.inputValue()).replaceAll('"', ''), 'Courier New')
    await search.fill('')
    await workspace.click()
    await custom.fill(invalid)
    await custom.press('Enter')
    await fontState.getByRole('alert').waitFor()
    assert.equal(await fontState.getAttribute('data-prism-font-save'), 'invalid')
    assert.equal(await custom.getAttribute('aria-invalid'), 'true')
    assert.equal(await custom.inputValue(), invalid)
    await dialog.locator('[data-prism-tab="appearance"]').click()
    await custom.waitFor({ state: 'detached' })
    await workspace.click()
    assert.equal(await custom.inputValue(), invalid)
    assert.equal(await custom.getAttribute('aria-invalid'), 'true')
  })
  checks.push('Appearance search focuses the active theme, scene and mounted custom terminal input without writing. An invalid draft survives validation and a Workspace tab remount.')

  // Change the live family through Config while the draft's editor is unmounted.
  const waitForTerminalFont = family => page.waitForFunction(({ node, family }) => {
    const rows = node.querySelector('.xterm-rows')
    return node.isConnected && rows && getComputedStyle(rows).fontFamily.includes(family)
      && getComputedStyle(document.body).getPropertyValue('--dsh-font-family-terminal').includes(family)
  }, { node: liveTerminal, family })
  await saved(() => restore({ nativeAppearance: { fontFamilies: { terminal: 'Lucida Console' } } }), 'terminalFontFamily')
  await waitForTerminalFont('Lucida Console')
  await expectMutationCount(0, async () => {
    await workspace.click()
    await fontState.getByRole('alert').waitFor()
    assert.equal(await fontState.getAttribute('data-prism-font-save'), 'conflict')
    assert.equal(await custom.inputValue(), invalid)
    await custom.fill('Consolas')
    await custom.press('Enter')
    await custom.press('Control+s')
    await focusResult('terminalFontCustom', custom)
    assert.equal(await custom.inputValue(), 'Consolas')
    assert.equal(await fontState.getAttribute('data-prism-font-save'), 'conflict')
    await fontState.getByRole('button', { name: /使用最新值|Use latest/ }).click()
    await fontState.waitFor({ state: 'detached' })
    assert.equal((await custom.inputValue()).replaceAll('"', ''), 'Lucida Console')
    await search.fill('')
    await workspace.click()
    await custom.fill('Courier New')
    assert.equal(await fontState.getAttribute('data-prism-font-save'), 'dirty')
  })
  checks.push('A competing native import preserves the draft. Enter, Ctrl+S and search blur cannot overwrite it; Use latest accepts the imported family without writing.')
  await expectMutationCount(1, async () => {
    await saved(() => custom.press('Control+s'), 'terminalFontFamily')
    await fontState.waitFor({ state: 'detached' })
    await search.focus()
    await waitForTerminalFont('Courier New')
  })
  checks.push('Ctrl+S commits Courier New to the same terminal in one native mutation, with no duplicate write on blur.')
  const exported = await backup()
  assert.ok(exported.nativeAppearance.fontFamilies.text.includes('Inter'))
  assert.equal(exported.nativeAppearance.fontFamilies.terminal, 'Courier New')
  assert.equal(exported.nativeAppearance.fontSizes.text, 16)
  await close()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  await settings()
  assert.equal(await dialog.locator('[data-prism-native-font="text"]').inputValue(), 'inter')
  assert.equal(await dialog.locator('[data-prism-native-font="terminal"]').inputValue(), 'custom')
  assert.equal((await dialog.locator('[data-prism-native-font-custom="terminal"]').inputValue()).replaceAll('"', ''), 'Courier New')
  assert.equal(await dialog.locator('[data-prism-native-font-size="text"]').inputValue(), '16')
  await saved(() => dialog.locator('[data-prism-panel-font-size]').selectOption('16px'), 'uiFontSize')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-ui-font-size') === '16px')
  const enlarged = await dialog.getByText('Prism 面板字号', { exact: true }).evaluate(element => getComputedStyle(element).fontSize)
  await saved(() => dialog.locator('[data-prism-panel-font-size]').selectOption('12px'), 'uiFontSize')
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-ui-font-size') === '12px')
  assert.equal(await dialog.getByText('Prism 面板字号', { exact: true }).evaluate(element => getComputedStyle(element).fontSize), '12px')
  assert.equal(enlarged, '16px')
  assert.equal(await dialog.locator('[data-prism-native-font-size="text"]').inputValue(), '16')
  checks.push('upstream panel size changes the actual Prism controls independently of native content size')
  checks.push('native UI/terminal families and content size survive reload and are present in the sanitized backup')
  await restore({ uiFont: 'system-sans', terminalFont: 'cascadia', uiFontSize: '14px' })
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-font-family-terminal').includes('Cascadia'))
  await restore(exported)
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-font-family-terminal').includes('Courier New'))
  checks.push('original upstream font-only configuration imports through the native API and a backup restores exact native appearance')
  const beforeDock = await backup()
  await close()
  assert.equal(beforeDock.settings.palette, 'host')
  const checkPaletteImport = async (payload, expected) => {
    await saved(() => restore(payload), 'palette')
    await close()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForNativeSettingsBoot(page)
    await page.waitForFunction(value => document.documentElement.getAttribute('data-ag-cs-palette') === value, expected)
    await settings('appearance')
    await dialog.locator(`[data-prism-palette-opt="${expected}"][aria-pressed="true"]`).waitFor()
    const current = await backup()
    await close()
    assert.deepEqual(current.nativeAppearance, beforeDock.nativeAppearance)
    assert.deepEqual(current.settings, { ...beforeDock.settings, palette: expected })
  }
  // beta.10 test/prism-dock-export-config.test.mjs clipboard payload.
  await checkPaletteImport({ version: 1, exportedAt: '2026-12-06T09:00:00.000Z', config: { palette: 'warm' } }, 'warm')
  await checkPaletteImport({ settings: { palette: beforeDock.settings.palette } }, beforeDock.settings.palette)
  checks.push('Dock beta.10 import switches Host to Warm and a palette-only restore returns to Host across reloads, preserving native appearance and all other Prism preferences.')
  await restore(original)
  await close()
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-typography.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  console.error(JSON.stringify({ checks, evidence, errors, message: error.message }, null, 2))
  throw error
} finally {
  if (initialTheme && !page.isClosed()) {
    await settings('appearance').catch(() => {})
    await dialog.locator('[data-prism-host-theme-opt="' + initialTheme + '"]').click({timeout:3000}).catch(() => {})
  }
  if (original && !page.isClosed()) await restore(original).catch(() => {})
  await browser.close()
}
