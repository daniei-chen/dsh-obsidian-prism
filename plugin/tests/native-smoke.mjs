/** Exercise a tarball installed into an isolated, Chinese-language Harness 0.2.2 web profile. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('playwright')
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const url = process.env.PRISM_PROBE_URL
assert.ok(url, 'PRISM_PROBE_URL must point at an isolated Harness profile with the plugin installed')
assert.equal(new URL(url).hostname, '127.0.0.1')
const output = process.env.PRISM_PROBE_OUTPUT ?? fileURLToPath(new URL('../../.artifacts/prism-desktop-plugin/rc4', import.meta.url))
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15000)
const errors = []
const checks = []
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

  const sidebar = await page.evaluate(() => {
    const root = document.querySelector('[data-sidebar-root]')
    const workspace = document.querySelector('[data-sidebar-workspaces]')
    if (!(root instanceof HTMLElement) || !(workspace instanceof HTMLElement)) return null
    const row = document.createElement('div')
    row.setAttribute('data-session-row', '')
    row.setAttribute('data-session-selected', 'true')
    workspace.appendChild(row)
    const rootStyle = getComputedStyle(root)
    const rowStyle = getComputedStyle(row)
    const result = {
      surface: rootStyle.getPropertyValue('--ag-cs-sidebar-surface').trim(),
      background: rootStyle.backgroundColor,
      selected: rowStyle.backgroundColor,
      selectedImage: rowStyle.backgroundImage,
      selectedShadow: rowStyle.boxShadow,
    }
    row.remove()
    return result
  })
  assert.ok(sidebar)
  assert.ok(sidebar.surface === '#FFFFFF' || sidebar.surface === '#0B0C0F')
  assert.equal(sidebar.selectedImage.includes('linear-gradient'), true)
  assert.equal(sidebar.selectedShadow.includes('inset'), true)
  recordCheck('neutral sidebar with Antigravity-accent selected row')
}

async function openSettings() {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await page.locator('[data-prism-release]').waitFor()
  assert.equal(await page.locator('[data-prism-release]').innerText(), `v${version}`)
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await dismissWelcome()
  await ensurePluginEnabled()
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
  const card = await page.locator('[data-prism-plugin-card]').boundingBox()
  assert.ok(card && card.x >= 0 && card.x + card.width <= 391, 'plugin card must fit the narrow settings panel')
  await page.screenshot({ path: join(output, 'native-settings-390.png'), fullPage: true, animations: 'disabled' })
  recordCheck('390px settings card fit')
  await page.setViewportSize({ width: 1440, height: 1000 })

  await page.getByRole('button', { name: '检查更新', exact: true }).click()
  await page.getByText('已是当前渠道的最新版。', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-prism-release]').innerText(), `v${version}`)
  recordCheck('settings release card checks GitHub updates in place')

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '内置插件', exact: true }).click()
  await page.getByRole('tab', { name: 'Prism 主题', exact: true }).click()
  await page.locator('[data-prism-release]').waitFor()
  recordCheck('Prism contributes a tab under Settings > Plugins')

  await page.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await page.locator('[data-prism-tab="workspace"]').click()
  const mascotSelect = page.getByLabel('桌宠伙伴')
  assert.deepEqual(
    await mascotSelect.locator('option').evaluateAll(options => options.map(option => option.value)),
    ['whale', 'clawd', 'cat', 'dragon', 'crew', 'off'],
  )
  const mascotAccepted = page.waitForResponse(response =>
    response.url().endsWith('/api/settings/mutate') && response.request().postData()?.includes('mascot'))
  await mascotSelect.selectOption('crew')
  const mascotResponse = await mascotAccepted
  assert.equal(mascotResponse.status(), 200)
  await mascotResponse.finished()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('[data-mascot-id]').length === 3)

  const actors = await page.locator('[data-mascot-id]').evaluateAll(items =>
    items.map(item => ({ id: item.getAttribute('data-mascot-id'), tabIndex: item.tabIndex })))
  assert.deepEqual(actors.map(actor => actor.id).sort(), ['cat', 'clawd', 'whale'])
  assert.ok(actors.every(actor => actor.tabIndex === 0))

  const whale = page.locator('[data-mascot-id="whale"]')
  const whaleCanvas = whale.locator('canvas')
  const beforePoke = createHash('sha256').update(await whaleCanvas.evaluate(canvas => canvas.toDataURL())).digest('hex')
  await whale.focus()
  await whale.press('Enter')
  await page.waitForTimeout(220)
  const afterPoke = createHash('sha256').update(await whaleCanvas.evaluate(canvas => canvas.toDataURL())).digest('hex')
  assert.notEqual(afterPoke, beforePoke, 'keyboard activation must animate the upstream whale')

  const cat = page.locator('[data-mascot-id="cat"]')
  const dispatchedDrag = await page.evaluate(() => {
    const whaleEl = document.querySelector('[data-mascot-id="whale"]')
    const catEl = document.querySelector('[data-mascot-id="cat"]')
    if (!(whaleEl instanceof HTMLElement) || !(catEl instanceof HTMLElement)) return false
    const readX = element => Number(element.style.transform.match(/translate3d\(([-\d.]+)px/u)?.[1])
    const readY = element => Number(element.style.transform.match(/translate3d\([-\d.]+px, ([-\d.]+)px/u)?.[1] ?? 0)
    const stage = whaleEl.parentElement?.getBoundingClientRect()
    const whaleX = readX(whaleEl)
    const whaleY = readY(whaleEl)
    const catX = readX(catEl)
    if (stage === undefined || !Number.isFinite(whaleX) || !Number.isFinite(catX)) return false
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
    send('pointerdown', stage.left + whaleX + 48, stage.top + whaleY + 42, 1)
    send('pointermove', stage.left + catX + 48, stage.top + whaleY + 20, 1)
    send('pointermove', stage.left + catX + 48, stage.top + whaleY + 20, 1)
    send('pointerup', stage.left + catX + 48, stage.top + whaleY + 20, 0)
    observeStack()
    return true
  })
  assert.equal(dispatchedDrag, true, 'the upstream actors must accept pointer drag events')
  await page.waitForFunction(() => globalThis.__prismStackObserved === true)
  assert.equal(await whale.evaluate(() => globalThis.__prismStackObserved), true)
  recordCheck('upstream click animation, keyboard activation, drag and stacking')
  await page.waitForTimeout(1500)

  console.error('native-smoke: checking page responsiveness after drag')
  await page.evaluate(() => 1)
  console.error('native-smoke: page responsive after drag')
  console.error('native-smoke: injecting bounded send probe')
  await page.evaluate(() => {
    const flow = document.querySelector('[data-chat-flow]') ?? document.body
    const message = document.createElement('div')
    message.setAttribute('data-user-message', '')
    const bubble = document.createElement('div')
    bubble.setAttribute('data-user-bubble', '')
    bubble.textContent = 'Prism send effect probe'
    message.append(bubble)
    flow.append(message)
    const submit = document.querySelector('[data-composer-submit]')
    submit?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  console.error('native-smoke: waiting for bounded send attributes')
  await page.waitForFunction(() =>
    document.querySelector('[data-composer-card]')?.getAttribute('data-ag-cs-sent') === '1'
    && [...document.querySelectorAll('[data-user-message]')].at(-1)?.getAttribute('data-ag-cs-sent') === '1')
  console.error('native-smoke: bounded send attributes observed')
  const sendEffect = await page.evaluate(() => {
    const card = document.querySelector('[data-composer-card]')
    const bubble = [...document.querySelectorAll('[data-user-message]')].at(-1)?.querySelector('[data-user-bubble]')
    return {
      cardAnimation: card === null ? '' : getComputedStyle(card).animationName,
      bubbleAnimation: bubble === null || bubble === undefined ? '' : getComputedStyle(bubble).animationName,
    }
  })
  assert.equal(sendEffect.cardAnimation.includes('ag-cs-send-card'), true)
  assert.equal(sendEffect.bubbleAnimation.includes('ag-cs-send-bubble'), true)
  recordCheck('bounded send sheen on the composer and newest user bubble')
  await page.evaluate(() => {
    document.querySelectorAll('[data-user-message]').forEach(message => {
      if (message.textContent === 'Prism send effect probe') message.remove()
    })
  })

  const row = await page.evaluate(() => window.__DSH_BOOT__.entries.find(entry => entry.id === 'dsh-obsidian-prism'))
  for (const name of ['context-menu', 'inline-diff', 'omni', 'thought', 'suggester', 'wallpaper', 'omni-pane']) {
    const chunk = await page.request.get(new URL(`/plugins/dsh-obsidian-prism/client.${name}.js?rev=${row.rev}`, url).href)
    assert.equal(chunk.status(), 200, `${name} must use the native chunk route`)
    assert.ok((await chunk.text()).includes(`chunk:"client.${name}.js"`), `${name} must register as a package-local chunk`)
  }
  recordCheck('all seven native optional chunk routes')
  assert.deepEqual(errors, [])
  const result = { harness: '0.2.2-rc.5', plugin: version, checks, errors }
  await writeFile(join(output, 'native-smoke.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(JSON.stringify({ errors, completed: checks, body: (await page.locator('body').innerText()).slice(-5000) }, null, 2))
  await page.screenshot({ path: join(output, 'native-smoke-failure.png'), fullPage: true, animations: 'disabled' })
  throw error
} finally {
  await browser.close()
}
