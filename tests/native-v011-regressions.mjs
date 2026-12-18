/** Installed Host-localization boundaries and cross-owner settings conflict behavior. */
import assert from 'node:assert/strict'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { clickNativePrismSettings, waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-v011-regressions')
const home = process.env.PRISM_BROWSER_TEST_HOME
assert.ok(home, 'The isolated test home is required')
const wallpaperPath = join(home, 'ui-prism-wallpaper.json')
await mkdir(output, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 980 } })
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const checks = []
const errors = []
const evidence = {}
let originalHostLocalization
let originalWallpaperBytes
let wallpaperExisted = false

async function openPrism(tab = 'appearance') {
  if (!await dialog.isVisible()) {
    await page.getByRole('button', { name: '账号菜单', exact: true }).click()
    await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  }
  await clickNativePrismSettings(page, dialog)
  await dialog.locator(`[data-prism-tab="${tab}"]`).click()
  await dialog.locator('[data-prism-settings-section]').waitFor({ state: 'visible' })
}

async function closeSettings() {
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}

async function chooseHostLocalization(value) {
  const control = dialog.locator(`[data-prism-setting="hostLocalization"][data-prism-setting-value="${value}"]`)
  if (await control.getAttribute('aria-pressed') === 'true') return
  const receipt = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate')
    && response.request().postData()?.includes('"hostLocalization"'))
  await control.click()
  assert.equal((await receipt).status(), 200)
  await page.waitForFunction(value => document.querySelector(
    `[data-prism-setting="hostLocalization"][data-prism-setting-value="${value}"]`,
  )?.getAttribute('aria-pressed') === 'true', value)
}

async function wallpaperRpc(action, params = {}) {
  return page.evaluate(async ({ action, params }) => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]')?.content
    const response = await fetch('/prism-api/wallpaper/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-prism-token': token ?? '' },
      body: JSON.stringify({ action, params }),
    })
    return response.json()
  }, { action, params })
}

try {
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/session/prompt', route => route.abort())
  page.setDefaultTimeout(15_000)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)

  await openPrism()
  originalHostLocalization = await dialog.locator('[data-prism-setting="hostLocalization"][aria-pressed="true"]')
    .getAttribute('data-prism-setting-value')
  await chooseHostLocalization('on')
  await closeSettings()

  await page.evaluate(() => {
    const fixture = document.createElement('div')
    fixture.id = 'v011-i18n-fixture'
    fixture.innerHTML = `
      <div data-row-key="session:v011-fixture">
        <span id="v011-session-name">New Session</span>
        <button id="v011-session-copy" aria-label="Copy"></button>
      </div>
      <div data-row-key="workspace:v011-fixture">
        <span id="v011-workspace-name">New Session</span>
      </div>
      <div data-step-process-body="">
        <span id="v011-step-body">New Session</span>
        <span id="v011-step-thinking">Thinking…</span>
        <button id="v011-step-copy" aria-label="Copy"></button>
      </div>
      <div>
        <span id="v011-chrome-label">New Session</span>
        <span id="v011-step-pattern">Step 2 of 3</span>
      </div>
      <div data-file-path="" id="v011-file-path">New Session</div>
      <div data-resource-name="" id="v011-resource">New Session</div>
      <div data-uri="" id="v011-uri">New Session</div>
      <div data-model-id="fixture-model"><span id="v011-model">New Session</span></div>
      <div data-provider-id="fixture-provider"><span id="v011-provider">New Session</span></div>
      <div data-testid="model-selector-effort-option"><span id="v011-effort">High</span></div>
      <div data-file-uri="fixture://workspace/New Session"><span id="v011-file-uri">New Session</span></div>`
    document.body.append(fixture)
  })

  await page.waitForFunction(() =>
    document.querySelector('#v011-chrome-label')?.textContent === '新建会话'
    && document.querySelector('#v011-step-pattern')?.textContent === '第 2 步（共 3 步）'
    && document.querySelector('#v011-session-copy')?.getAttribute('aria-label') === '复制'
    && document.querySelector('#v011-step-copy')?.getAttribute('aria-label') === '复制')
  evidence.hostI18n = await page.evaluate(() => ({
    sessionName: document.querySelector('#v011-session-name')?.textContent,
    workspaceName: document.querySelector('#v011-workspace-name')?.textContent,
    sessionCopy: document.querySelector('#v011-session-copy')?.getAttribute('aria-label'),
    stepBody: document.querySelector('#v011-step-body')?.textContent,
    stepThinking: document.querySelector('#v011-step-thinking')?.textContent,
    stepCopy: document.querySelector('#v011-step-copy')?.getAttribute('aria-label'),
    chromeLabel: document.querySelector('#v011-chrome-label')?.textContent,
    stepPattern: document.querySelector('#v011-step-pattern')?.textContent,
    filePath: document.querySelector('#v011-file-path')?.textContent,
    resource: document.querySelector('#v011-resource')?.textContent,
    uri: document.querySelector('#v011-uri')?.textContent,
    model: document.querySelector('#v011-model')?.textContent,
    provider: document.querySelector('#v011-provider')?.textContent,
    effort: document.querySelector('#v011-effort')?.textContent,
    fileUri: document.querySelector('#v011-file-uri')?.textContent,
  }))
  assert.deepEqual(evidence.hostI18n, {
    sessionName: 'New Session',
    workspaceName: 'New Session',
    sessionCopy: '复制',
    stepBody: 'New Session',
    stepThinking: 'Thinking…',
    stepCopy: '复制',
    chromeLabel: '新建会话',
    stepPattern: '第 2 步（共 3 步）',
    filePath: 'New Session',
    resource: 'New Session',
    uri: 'New Session',
    model: 'New Session',
    provider: 'New Session',
    effort: 'High',
    fileUri: 'New Session',
  })
  checks.push('Installed Host localization translates chrome and step controls while preserving session, workspace, step-body, path, resource, URI, model, provider and effort identities.')

  await page.evaluate(() => document.querySelector('#v011-i18n-fixture')?.remove())
  await openPrism()
  await chooseHostLocalization(originalHostLocalization)
  await closeSettings()

  try {
    originalWallpaperBytes = await readFile(wallpaperPath)
    wallpaperExisted = true
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  let initial = await wallpaperRpc('get-config')
  assert.ok(initial && typeof initial.revision === 'string')
  if (!wallpaperExisted) {
    const created = await wallpaperRpc('set-config', {
      expectedRevision: initial.revision,
      opacity: typeof initial.opacity === 'number' ? initial.opacity : 0.55,
    })
    assert.ok(created && typeof created.revision === 'string')
    initial = created
    originalWallpaperBytes = await readFile(wallpaperPath)
  }
  const originalOpacity = typeof initial.opacity === 'number' ? initial.opacity : 0.55
  const externalOpacity = Math.abs(originalOpacity - 0.37) < 0.02 ? 0.41 : 0.37
  const current = JSON.parse(originalWallpaperBytes.toString('utf8'))
  const externalText = JSON.stringify({ ...current, opacity: externalOpacity }, null, 2)
  await writeFile(wallpaperPath, externalText, { encoding: 'utf8' })
  const rejected = await wallpaperRpc('set-config', { expectedRevision: initial.revision, opacity: originalOpacity })
  assert.equal(rejected.code, 'settings-conflict')
  assert.equal(await readFile(wallpaperPath, 'utf8'), externalText)
  const stillOriginal = await wallpaperRpc('get-config')
  assert.equal(stillOriginal.revision, initial.revision)
  assert.equal(stillOriginal.opacity, originalOpacity)
  evidence.settingsConflict = {
    code: rejected.code,
    diskPreserved: true,
    inMemoryRevisionPreserved: true,
    externalOpacity,
  }
  checks.push('A stale installed wallpaper write is rejected with settings-conflict and leaves the externally changed file and live revision untouched.')
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await closeSettings().catch(() => {})
  if (originalHostLocalization) {
    try {
      await openPrism()
      await chooseHostLocalization(originalHostLocalization)
      await closeSettings()
    } catch (error) {
      errors.push(`Host localization restore: ${error.message}`)
      process.exitCode = 1
    }
  }
  if (originalWallpaperBytes !== undefined) {
    try {
      if (wallpaperExisted) await writeFile(wallpaperPath, originalWallpaperBytes)
      else await unlink(wallpaperPath).catch(error => { if (error?.code !== 'ENOENT') throw error })
      originalWallpaperBytes = undefined
    } catch (error) {
      errors.push(`Wallpaper config restore: ${error.message}`)
      process.exitCode = 1
    }
  }
  await browser.close()
  await writeFile(join(output, 'v011-regressions.json'), JSON.stringify({ checks, errors, evidence }, null, 2) + '\n')
}
console.log({ checks, errors, evidence })
