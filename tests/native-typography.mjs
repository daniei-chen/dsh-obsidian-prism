import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-typography'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
await page.route('**/api/session/prompt', route => route.abort())
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const checks = [], errors = [], evidence = {}
let original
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
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  original = await backup()
  await restore({ settings: { ...original.settings, chatFont: 'default', codeFont: 'default', language: 'auto' },
    nativeAppearance: { ...original.nativeAppearance, fontFamilies: { text: '', terminal: '' }, fontSizes: { text: 14 } } })
  await close()
  await page.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--dsh-content-font-size').trim() === '14px'
    && getComputedStyle(document.body).getPropertyValue('--dsh-font-family-text').trim() === '')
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
  const exported = await backup()
  assert.ok(exported.nativeAppearance.fontFamilies.text.includes('Inter'))
  assert.equal(exported.nativeAppearance.fontFamilies.terminal, 'Courier New')
  assert.equal(exported.nativeAppearance.fontSizes.text, 16)
  await close()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settings()
  assert.equal(await dialog.locator('[data-prism-native-font="text"]').inputValue(), 'inter')
  assert.equal(await dialog.locator('[data-prism-native-font="terminal"]').inputValue(), 'custom')
  assert.equal((await dialog.locator('[data-prism-native-font-custom="terminal"]').inputValue()).replaceAll('"', ''), 'Courier New')
  assert.equal(await dialog.locator('[data-prism-native-font-size="text"]').inputValue(), '16')
  await saved(() => dialog.locator('[data-prism-panel-font-size]').selectOption('16px'), 'uiFontSize')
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
  if (original && !page.isClosed()) await restore(original).catch(() => {})
  await browser.close()
}
