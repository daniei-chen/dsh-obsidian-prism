/** Real native Studio settings, session-scoped prompts, expansion and independent module requests. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { chromium } from 'playwright'

const boundary = await realpath(resolve('.artifacts'))
function confined(value) {
  const path = resolve(value), suffix = relative(boundary, path)
  assert.ok(suffix && !isAbsolute(suffix) && !suffix.startsWith('..'), 'Use an isolated profile/output inside .artifacts')
  return path
}
assert.ok(process.env.PRISM_STUDIO_TEST_HOME, 'Supply a synthetic profile; never the daily application')
const home = await realpath(confined(process.env.PRISM_STUDIO_TEST_HOME)); confined(home)
const output = confined(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-studio')
await mkdir(output, { recursive: true }); confined(await realpath(output))
const installed = join(home, 'profiles/web/node_modules/dsh-obsidian-prism')
const features = ['focus', 'performance', 'context', 'prompt']
for (const file of ['lib/client.js', 'lib/client.adaptation.js', 'lib/index.js', ...features.map(name => `lib/client.adaptation-${name}.js`)]) {
  assert.deepEqual(await readFile(join(installed, file)), await readFile(file), `Install the current build first: ${file}`)
}
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
assert.match(patch, /id: llm-deepseek\s+config:\s+baseURL: http:\/\/127\.0\.0\.1:5192\s/, 'Only a deterministic local model is permitted')
const requests = []
const service = createServer(async (req, res) => {
  if (!req.url?.includes('messages')) { res.writeHead(404); res.end(); return }
  let raw = ''
  for await (const chunk of req) { raw += chunk; if (raw.length > 4 * 1024 * 1024) { res.writeHead(413); res.end(); return } }
  requests.push(JSON.parse(raw))
  const id = requests.length
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  const send = (type, value) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`)
  send('message_start', { message: { id: `prism-policy-${id}`, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 1450, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
  send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
  send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: `Prism policy fixture response ${id}.` } })
  send('content_block_stop', { index: 0 })
  send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } })
  send('message_stop', {}); res.end()
})
service.listen(5192, '127.0.0.1'); await once(service, 'listening')

const sanitize = value => value.replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
let host, logs = '', startupTimer, browser, page
const checks = [], errors = [], evidence = { moduleRequests: [], home: {}, instructionChecks: [] }
async function startHost() {
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return new Promise((fulfill, reject) => {
    let boot = ''
    startupTimer = setTimeout(() => reject(new Error('Native test host startup timed out')), 30000)
    const receive = chunk => {
      const text = chunk.toString(); logs += text; boot += text
      const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (match) { clearTimeout(startupTimer); fulfill(match[0]) }
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Native test host exited before ready (${code})`)))
  })
}
async function stopHost() {
  clearTimeout(startupTimer)
  if (!host || host.exitCode !== null) return
  const exited = once(host, 'exit'); host.kill(); await exited
}

try {
  const url = await startHost()
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  page.on('request', request => {
    const chunk = request.url().match(/client\.(adaptation(?:-[a-z]+)?)\.js/)
    if (chunk) evidence.moduleRequests.push(chunk[1])
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  async function settings(tab = 'all') {
    if (!await dialog.isVisible()) {
      await page.getByRole('button', { name: '账号菜单', exact: true }).click()
      await page.getByRole('menuitem', { name: '设置', exact: true }).click()
    }
    await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
    await dialog.locator(`[data-prism-tab="${tab}"]`).click()
  }
  async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
  async function exportSettings() {
    await settings('config'); await dialog.locator('[data-prism-export]').click()
    const value = JSON.parse(await dialog.locator('textarea').inputValue()); delete value.thought
    return value
  }
  async function importSettings(value) {
    await settings('config'); await dialog.locator('textarea').fill(JSON.stringify(value))
    const saved = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate'))
    await dialog.locator('[data-prism-import]').click(); assert.equal((await saved).status(), 200)
    await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
  }
  const original = await exportSettings()
  await importSettings({ ...original, settings: { ...original.settings, enabled: true, language: 'zh-CN', sidebarStudio: 'on', projectPartitions: 'on',
    hostPerf: 'on', strictInputFocus: 'off', contextGuard: 'off', promptEnhancer: 'off', homeLayout: 'studio',
    performanceMode: 'balanced', motionLevel: 'ultra', autoUpdate: 'off', organizationJson: '{}' } })
  await close(); evidence.moduleRequests.length = 0
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.documentElement.getAttribute('data-ag-cs-host-perf') === '1')
  assert.deepEqual([...new Set(evidence.moduleRequests)].sort(), ['adaptation', 'adaptation-performance'])
  checks.push('a cold native load with only hostPerf enabled requests the coordinator and performance chunk, without focus/context/prompt chunks')

  await page.locator('[data-sidebar-new-session]').click()
  const panel = page.locator('[data-ag-cs-home-panel]')
  await panel.waitFor()
  await page.evaluate(() => localStorage.setItem('ag_prism_home_studio_expanded', '0'))
  await page.reload({ waitUntil: 'domcontentloaded' }); await panel.waitFor()
  const compact = await panel.boundingBox()
  await panel.evaluate(node => {
    window.__prismStudioAnimationStates = []
    const observer = new MutationObserver(records => {
      for (const record of records) {
        const value = node.getAttribute('data-ag-hs-anim')
        if (record.attributeName === 'data-ag-hs-anim' && value) window.__prismStudioAnimationStates.push(value)
      }
    })
    observer.observe(node, { attributes: true })
  })
  await panel.locator('[data-prism-home-expand]').click()
  await page.waitForFunction(() => document.querySelector('[data-ag-cs-home-panel]')?.getAttribute('data-expanded') === '1')
  await page.waitForFunction(() => !document.querySelector('[data-ag-cs-home-panel]')?.hasAttribute('data-ag-hs-anim'))
  evidence.home.desktop = await panel.evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth,
    columns: getComputedStyle(node.querySelector('[data-prism-home-body]')).gridTemplateColumns,
    side: Boolean(node.querySelector('[data-prism-home-quota-side]')) }))
  assert.ok(evidence.home.desktop.width > compact.width + 20, 'expansion must increase the actual native panel width')
  assert.equal(evidence.home.desktop.columns.split(' ').length, 2)
  assert.equal(evidence.home.desktop.side, true)
  evidence.home.animationStates = await page.evaluate(() => window.__prismStudioAnimationStates)
  assert.ok(evidence.home.animationStates.includes('expand'), 'the upstream expansion animation must run at balanced/ultra motion')
  const quotaSide = panel.locator('[data-prism-home-quota-side]')
  assert.equal(await quotaSide.locator('[data-ag-hs-sync]').count(), 0)
  assert.equal(await quotaSide.locator('[data-ag-hs-inspect]').count(), 1)
  await quotaSide.locator('[data-ag-hs-inspect]').click()
  const quotasTab = panel.locator('[data-prism-home-tab="quotas"]')
  assert.equal(await quotasTab.getAttribute('aria-selected'), 'true')
  assert.equal(await quotasTab.evaluate(node => node === document.activeElement), true)
  assert.equal(await panel.locator('[data-ag-hs-sync], [role="meter"]').count(), 0)
  await panel.locator('[data-prism-home-tab="overview"]').click()
  await quotaSide.waitFor({ state: 'visible' })
  assert.equal(await page.locator('[data-prism-home-heading]').isVisible(), false, 'the classic greeting must not overlap the live Studio header')
  assert.equal(await panel.locator('[data-prism-home-expand]').evaluate(node => {
    const bounds = node.getBoundingClientRect()
    return node.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2))
  }), true, 'the expand control must retain actual pointer ownership')
  await page.screenshot({ path: join(output, 'native-home-expanded.png') })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('[data-ag-cs-home-panel]')?.getAttribute('data-expanded') === '1')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => {
    const drawer = document.querySelector('[data-shortcut-modal="sidebar"]')
    return drawer && drawer.getBoundingClientRect().right <= 1
  })
  evidence.home.narrow = await panel.evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth,
    columns: getComputedStyle(node.querySelector('[data-prism-home-body]')).gridTemplateColumns,
    window: innerWidth, right: node.getBoundingClientRect().right }))
  assert.equal(evidence.home.narrow.columns.split(' ').length, 1)
  assert.ok(evidence.home.narrow.scroll <= evidence.home.narrow.width + 1)
  assert.ok(evidence.home.narrow.right <= 391)
  await panel.locator('[data-prism-home-quota-side]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(output, 'native-home-quotas-390.png') })
  await panel.evaluate(node => { node.scrollTop = 0 })
  await page.screenshot({ path: join(output, 'native-home-expanded-390.png') })
  await panel.locator('[data-prism-home-expand]').click()
  await page.waitForFunction(() => !document.querySelector('[data-ag-cs-home-panel]')?.hasAttribute('data-expanded'))
  assert.equal(await page.evaluate(() => localStorage.getItem('ag_prism_home_studio_expanded')), '0')
  checks.push('Home Studio expands into actual desktop columns, persists after reload, fits 390px as one column and remembers collapse without fictional quotas')
  await page.setViewportSize({ width: 1440, height: 1000 })

  await page.locator('[data-prism-org-mode="chat"]').click()
  const org = page.locator('.prism-organization')
  async function policy(mode, text, enabled = true) {
    await org.locator(`[data-prism-chat-policy="${mode}"]`).click()
    const editor = org.locator(`[data-prism-instruction-editor="${mode}"]`)
    const instructions = editor.getByRole('textbox', { name: '自定义指令', exact: true })
    await instructions.fill(text)
    await editor.locator('[data-prism-policy-switch="instructionsEnabled"]').setChecked(enabled)
    assert.equal(await instructions.getAttribute('maxlength'), '8000')
    await editor.getByRole('button', { name: '保存', exact: true }).click()
    await editor.waitFor({ state: 'detached' })
  }
  async function project(name, mode) {
    await org.getByRole('button', { name: '新建项目', exact: true }).click()
    const editor = org.locator('form[aria-label]')
    await editor.getByRole('textbox', { name: '名称', exact: true }).fill(name)
    await editor.getByRole('combobox', { name: 'Chat 模式', exact: true }).selectOption(mode)
    await editor.getByRole('button', { name: '保存', exact: true }).click()
    await editor.waitFor({ state: 'detached' })
  }
  async function createChat(name, mode = 'pure') {
    await org.getByRole('button', { name: `新建对话 · ${name}`, exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.prism-organization')?.getAttribute('aria-busy') === 'false')
    assert.deepEqual(await org.locator('[role="alert"]').allTextContents(), [])
    await org.locator('[data-prism-org-session][aria-current="page"]').waitFor()
    await page.locator('[data-slot="conversation.input.permission"] button').filter({ hasText: mode === 'pure'
      ? /仅可读|仅可查看|Read Only/ : /项目内|工作区内修改|Workspace Write/ }).waitFor()
  }
  let turn = 0
  async function send(expected, absent) {
    const text = `Prism native policy probe ${++turn}.`
    const before = requests.length
    const editor = page.locator('[data-composer-input][contenteditable="true"]').first()
    await editor.fill(text)
    const model = page.getByRole('button', { name: /选择模型/ })
    if ((await model.getAttribute('aria-label'))?.includes('未选择')) {
      await model.click(); await page.locator('[data-model-option]').first().click()
    }
    const admitted = page.waitForResponse(response => response.url().endsWith('/api/session/prompt'))
    await page.locator('[data-composer-submit]:visible').click()
    assert.equal((await admitted).status(), 200)
    await page.locator('[data-conversation-content]').getByText(/Prism policy fixture response/).last().waitFor({ timeout: 30000 })
    await page.waitForFunction(() => !document.querySelector('[data-composer-stop]'))
    const captured = requests.slice(before).find(body => JSON.stringify(body.messages).includes(text))
    assert.ok(captured, 'the real native request must reach the local service')
    const systemText = JSON.stringify([captured.system, ...captured.messages.filter(message => message.role === 'system')])
    if (expected) assert.ok(systemText.includes(expected), `native system prompt needs ${expected}`)
    for (const marker of absent) assert.ok(!systemText.includes(marker), `native system prompt cannot leak ${marker}`)
    evidence.instructionChecks.push({ turn, expected, absent, passed: true })
  }
  const pureA = 'PRISM_POLICY_PURE_A {{model}}', pureB = 'PRISM_POLICY_PURE_B', spark = 'PRISM_POLICY_SPARK'
  await policy('pure', pureA); await policy('spark', spark)
  await project('Prism Pure QA', 'pure'); await project('Prism Spark QA', 'spark')
  await createChat('Prism Pure QA'); await send(pureA, [pureB, spark])
  await policy('pure', pureB)
  await send(pureA, [pureB, spark])
  const frozen = await exportSettings(), organization = JSON.parse(frozen.settings.organizationJson)
  assert.equal(Object.keys(organization.sessionInstructions).length, 1)
  const sessionId = Object.keys(organization.sessionInstructions)[0]
  assert.equal(organization.sessionInstructions[sessionId].instructions, pureA)
  await close()
  checks.push('Pure instructions reach the actual native system prompt with literal template braces; editing the mode policy leaves an existing session frozen')

  const savedRoute = page.url()
  await page.goto('about:blank'); await stopHost()
  const restarted = new URL(await startHost()), route = new URL(savedRoute)
  route.search = restarted.search
  await page.goto(route.href, { waitUntil: 'domcontentloaded' }); await org.waitFor()
  await org.locator(`[data-prism-org-session="${sessionId}"]`).click()
  await send(pureA, [pureB, spark])
  checks.push('a complete native host restart preserves the same session instruction snapshot')
  await createChat('Prism Pure QA'); await send(pureB, [pureA, spark])
  await createChat('Prism Spark QA', 'spark'); await send(spark, [pureA, pureB])
  const projectsBeforeMove = JSON.parse((await exportSettings()).settings.organizationJson)
  const sparkProjectId = projectsBeforeMove.chatProjects.find(item => item.name === 'Prism Spark QA')?.id
  assert.ok(sparkProjectId, 'The target Chat project must remain in native organization state')
  await close()
  const placement = org.locator(`[data-prism-chat-session-placement="${sessionId}"] select`)
  await placement.waitFor({ state: 'visible' })
  const placementSaved = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate'))
  await placement.selectOption(sparkProjectId)
  assert.equal((await placementSaved).status(), 200)
  const afterMove = JSON.parse((await exportSettings()).settings.organizationJson)
  assert.equal(afterMove.chatSessions[sessionId], sparkProjectId)
  assert.equal(afterMove.sessionInstructions[sessionId].instructions, pureA)
  assert.deepEqual(afterMove.sessionInstructions[sessionId].permissions, organization.sessionInstructions[sessionId].permissions)
  await close()
  checks.push('an existing Chat session moves between native projects through the placement control while its frozen instructions and permissions remain unchanged')
  await policy('pure', pureB, false)
  await createChat('Prism Pure QA'); await send(null, [pureA, pureB, spark])
  checks.push('new Pure/Spark sessions receive independent current policies, and disabling a policy only affects subsequent sessions')

  await page.locator('[data-prism-org-mode="code"]').click()
  await page.waitForFunction(() => document.querySelector('[data-prism-org-mode="code"]')?.getAttribute('aria-pressed') === 'true'
    && document.querySelector('.prism-org-modes')?.getAttribute('aria-busy') === 'false')
  await page.locator('[data-sidebar-new-session]').click()
  await page.locator('[data-ag-cs-home-panel]').waitFor()
  await send(null, [pureA, pureB, spark])
  checks.push('an ordinary Code session receives no Chat custom instructions')
  await settings('workspace')
  async function switchFeature(field, value) {
    const button = dialog.locator(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)
    if (await button.getAttribute('aria-pressed') !== 'true') await button.click()
    await page.waitForFunction(({ field, value }) => document.querySelector(`[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`)?.getAttribute('aria-pressed') === 'true', { field, value })
  }
  for (const field of ['strictInputFocus', 'contextGuard', 'promptEnhancer']) await switchFeature(field, 'on')
  await close()
  const enhancer = page.locator('[data-testid="prism-prompt-enhancer-btn"]')
  await enhancer.waitFor()
  assert.deepEqual([...new Set(evidence.moduleRequests)].sort(), ['adaptation', ...features.map(name => `adaptation-${name}`)].sort())
  await page.route('**/prism-api/enhancer/rpc', async route => {
    if (route.request().postDataJSON().action !== 'enhance') return route.continue()
    await route.fulfill({ json: { ok: true, enhanced: 'Prism native enhanced draft.', tokensPreserved: true } })
  })
  const input = page.locator('[data-composer-input][contenteditable="true"]').first()
  await input.click(); await input.fill('Prism native original draft.'); await enhancer.click()
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent === 'Prism native enhanced draft.')
  await page.locator('[data-testid="prism-prompt-enhancer-restore"]').click()
  await page.waitForFunction(() => document.querySelector('[data-composer-input]')?.textContent === 'Prism native original draft.')
  await input.click(); await input.fill('')
  assert.equal(await page.locator('.ag-pcg-cd').count(), 0, 'the guard must remain idle at the real low context pressure')
  await settings('workspace')
  for (const field of ['strictInputFocus', 'contextGuard', 'promptEnhancer', 'hostPerf']) await switchFeature(field, 'off')
  await close(); await enhancer.waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ag-cs-host-perf'))
  await page.evaluate(() => document.querySelector('[data-composer-input]').focus())
  assert.equal(await input.evaluate(node => document.activeElement === node), true)
  checks.push('the other three chunks load only after activation; native enhancer/restore, idle context guard and focus/performance cleanup remain functional')
  const finalSettings = await exportSettings()
  await importSettings({ ...original, settings: { ...original.settings, organizationJson: finalSettings.settings.organizationJson } }); await close()
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, evidence, errors,
    scope: 'Windows Harness 0.2.2-rc.5 native web profile; real local model/system requests, no external provider or daily profile' }, null, 2))
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  if (page) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  await writeFile(join(output, 'failure.json'), JSON.stringify({ checks, evidence, errors, message: sanitize(String(error)) }, null, 2))
  throw new Error(sanitize(String(error)))
} finally {
  await browser?.close(); await stopHost()
  service.closeAllConnections(); await new Promise(fulfill => service.close(fulfill))
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
}
