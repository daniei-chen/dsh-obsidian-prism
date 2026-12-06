import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile, mkdtemp, readdir, readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join, resolve, relative } from 'node:path'
import { spawn } from 'node:child_process'
import { _electron } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

assert.equal(process.platform, 'win32')
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-desktop-attachments')
const home = resolve(process.env.PRISM_DESKTOP_TEST_HOME ?? '.artifacts/audit-v006/desktop-drop-home')
const boundary = resolve('.artifacts')
for (const target of [output, home]) assert.ok(relative(boundary, target) && !relative(boundary, target).startsWith('..'))
assert.ok(existsSync(join(home, 'profiles/desktop/package.json')), 'Use a populated, isolated native desktop profile')
await mkdir(output, { recursive: true })
const scratch = await mkdtemp(resolve('../.dsh-prism-test-temp/desktop-ole-'))
const launchOptions = {
  executablePath: process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe',
  args: [`--user-data-dir=${join(output, 'user-data')}`],
  env: { ...process.env, DSH_HOME: home, DSH_DESKTOP_DIAGNOSTIC_FILE: join(output, 'startup-diagnostic.txt') },
  timeout: 45000,
}
let desktop = await _electron.launch(launchOptions)
const errors = [], checks = [], receipts = [], evidence = []
let page, lastHelper, originalFocus
async function focusSettings(value) {
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="workspace"]').click()
  const selected = dialog.locator('[data-prism-setting="strictInputFocus"][aria-pressed="true"]')
  originalFocus ??= await selected.getAttribute('data-prism-setting-value')
  const control = dialog.locator(`[data-prism-setting="strictInputFocus"][data-prism-setting-value="${value}"]`)
  if (await control.getAttribute('aria-pressed') !== 'true') {
    // Desktop settings use the native IPC transport rather than a web HTTP receipt.
    await control.click()
    await page.waitForFunction(value => document.querySelector(`[data-prism-setting="strictInputFocus"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', value)
  }
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
async function storedObjects() {
  const root = join(home, 'attachments/v1/objects')
  if (!existsSync(root)) return []
  return (await readdir(root, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
}
try {
  page = await desktop.firstWindow({ timeout: 45000 })
  page.setDefaultTimeout(20000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (/\/api\/session\/upload.*Binary$/.test(new URL(response.url()).pathname)) receipts.push({ status: response.status() }) })
  await page.route('**/api/session/prompt', route => route.abort())
  await page.locator('[data-sidebar-root]').waitFor({ timeout: 45000 })
  await focusSettings('on')
  const nativeWindow = await desktop.evaluate(({ BrowserWindow, screen }) => {
    const bounds = screen.getPrimaryDisplay().workArea
    const target = BrowserWindow.getAllWindows()[0]
    target.setBounds({ x: Math.round(bounds.width * .4), y: 70, width: Math.round(bounds.width * .58), height: Math.min(900, bounds.height - 90) })
    target.setAlwaysOnTop(true)
    return target.getNativeWindowHandle().readBigUInt64LE().toString()
  })
  await page.evaluate(() => {
    window.__prismOleDrops = []
    document.addEventListener('drop', event => window.__prismOleDrops.push({ trusted: event.isTrusted,
      files: [...event.dataTransfer.files].map(file => ({ name: file.name, native: Boolean(window.__DSH_HOST_PATHS__?.pathFor(file)) })) }), true)
    window.__prismOleEnters = []
    document.addEventListener('dragenter', event => window.__prismOleEnters.push({ trusted: event.isTrusted, types: [...event.dataTransfer.types] }), true)
  })
  const makePng = color => page.evaluate(color => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8
    const context = canvas.getContext('2d'); context.fillStyle = color; context.fillRect(0, 0, 8, 8)
    return canvas.toDataURL('image/png').split(',')[1]
  }, color)
  for (const phase of ['conversation', 'home']) {
    if (phase === 'home') await page.locator('[data-sidebar-root]').getByText('新会话', { exact: true }).first().click()
    else {
      await revealDemonstrationChats(page)
      await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
    }
    const editor = page.locator('[data-composer-input][contenteditable="true"]')
    await editor.waitFor(); await editor.fill('')
    for (const seat of ['composer', 'conversation']) for (const kind of ['txt', 'png']) {
      const name = `prism-ole-${phase}-${seat}.${kind}`
      const file = join(scratch, name)
      await writeFile(file, kind === 'png' ? Buffer.from(await makePng(`#${randomBytes(3).toString('hex')}`), 'base64') : `Synthetic Windows Explorer acceptance: ${phase}/${seat}.`)
      const area = await page.locator(seat === 'composer' ? '[data-composer-input]' : '[data-conversation-content]').boundingBox()
      assert.ok(area && area.width > 100 && area.height > 15)
      const coordinates = await desktop.evaluate(({ BrowserWindow, screen }, point) => {
        const bounds = BrowserWindow.getAllWindows()[0].getContentBounds()
        return screen.dipToScreenPoint({ x: bounds.x + Math.round(point.x), y: bounds.y + Math.round(point.y) })
      }, { x: area.x + area.width * .45, y: area.y + Math.min(120, area.height * .4) })
      const instructions = join(output, 'drag-instructions.json')
      await writeFile(instructions, JSON.stringify({ file, window: nativeWindow, ...coordinates }))
      const before = receipts.length
      const objectsBefore = new Set(await storedObjects())
      let stored = []
      const result = await new Promise((accept, reject) => {
        const helper = spawn('powershell.exe', ['-NoProfile', '-STA', '-File', resolve('tests/windows-ole-drag.ps1'), '-Instructions', instructions],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        let stdout = '', stderr = ''
        helper.stdout.on('data', data => { stdout += data.toString() }); helper.stderr.on('data', data => { stderr += data.toString() })
        helper.on('error', reject)
        helper.on('exit', code => code === 0 ? accept(JSON.parse(stdout)) : reject(new Error(`Explorer OLE fixture failed (${code}): ${stderr}`)))
      })
      lastHelper = result
      await page.waitForFunction(name => window.__prismOleDrops.some(drop => drop.files.some(file => file.name === name)), name)
      if (kind === 'txt') {
        await page.waitForFunction(name => document.querySelector('[data-composer-input]')?.textContent.includes(name), name)
        await page.waitForFunction(name => Object.keys(localStorage).filter(key => key.startsWith('dsh.conversation.'))
          .map(key => JSON.parse(localStorage.getItem(key)).draft).some(draft => draft?.references?.some(reference => reference.label === name)), name)
        assert.equal(receipts.length, before, 'native text references must not be uploaded as duplicate attachments')
        if (!(phase === 'conversation' && seat === 'conversation')) await editor.fill('')
      } else {
        const remove = page.getByRole('button', { name: new RegExp(`^移除图片 ${name.replaceAll('.', '\\.')}$`) })
        await remove.waitFor()
        await page.waitForFunction(name => [...document.querySelectorAll('[data-composer-card] img')].some(image => image.alt === name && image.complete && image.naturalWidth > 0), name)
        for (let attempt = 0; attempt < 60 && stored.length === 0; attempt++) {
          stored = (await storedObjects()).filter(path => !objectsBefore.has(path))
          if (stored.length === 0) await new Promise(resolve => setTimeout(resolve, 250))
        }
        assert.equal(stored.length, 1, 'the isolated Host must persist one new normalized image object after the real OLE drop')
        assert.ok((await readFile(stored[0])).length > 20)
        await page.screenshot({ path: join(output, `${phase}-${seat}-image.png`) })
        await remove.click(); await remove.waitFor({ state: 'detached' })
      }
      checks.push(`${phase}/${seat}: Windows Explorer ${kind} accepted and removed through native input ownership`)
      evidence.push({ phase, seat, kind, result, stored: stored.map(path => relative(home, path)) })
      console.error(`native-desktop-attachments: ${phase}/${seat}/${kind}`)
    }
  }
  const drops = await page.evaluate(() => window.__prismOleDrops)
  assert.equal(drops.length, 8)
  assert.ok(drops.every(drop => drop.trusted && drop.files.length === 1 && drop.files[0].native))
  assert.ok(receipts.every(receipt => receipt.status === 200))
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  const referenceName = 'prism-ole-conversation-conversation.txt'
  await page.waitForFunction(name => document.querySelector('[data-composer-input]')?.textContent.includes(name), referenceName)
  checks.push('a native semantic file reference survives leaving and returning to the conversation')
  await desktop.close()
  desktop = await _electron.launch(launchOptions)
  page = await desktop.firstWindow({ timeout: 45000 })
  page.on('pageerror', error => errors.push(error.message))
  await page.locator('[data-sidebar-root]').waitFor({ timeout: 45000 })
  await revealDemonstrationChats(page)
  await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
  await page.waitForFunction(name => document.querySelector('[data-composer-input]')?.textContent.includes(name), referenceName)
  await page.locator('[data-composer-input][contenteditable="true"]').fill('')
  checks.push('the native reference-bearing draft survives a complete isolated Electron application restart without duplicate Prism storage')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'native-desktop-attachments.json'), JSON.stringify({ checks, receipts, drops, strictInputFocus: 'on', evidence, errors }, null, 2))
  console.log(JSON.stringify({ checks, receipts, errors }, null, 2))
} catch (error) {
  if (page) {
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
    const state = await page.evaluate(() => ({ drops: window.__prismOleDrops, enters: window.__prismOleEnters,
      text: document.querySelector('[data-composer-card]')?.innerText, geometry: document.querySelector('[data-composer-input]')?.getBoundingClientRect().toJSON() })).catch(() => null)
    await writeFile(join(output, 'failure.json'), JSON.stringify({ state, lastHelper, checks, errors, message: error.message }, null, 2))
  }
  throw error
} finally {
  if (originalFocus && page && !page.isClosed()) await focusSettings(originalFocus).catch(() => {})
  await desktop.close()
}
