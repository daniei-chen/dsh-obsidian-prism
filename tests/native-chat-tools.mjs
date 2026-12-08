/** Actual native declarations, guarded tool bodies, frozen policies and workspace-rule admission. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const boundary = await realpath(resolve('.artifacts'))
function confined(value) {
  const path = resolve(value), suffix = relative(boundary, path)
  assert.ok(suffix && !isAbsolute(suffix) && !suffix.startsWith('..'), 'Use an isolated profile/output inside .artifacts')
  return path
}
assert.ok(process.env.PRISM_STUDIO_TEST_HOME, 'Supply a synthetic profile; never the daily application')
const home = await realpath(confined(process.env.PRISM_STUDIO_TEST_HOME)); confined(home)
const output = confined(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-chat-tools')
await mkdir(output, { recursive: true }); confined(await realpath(output))
await writeFile(join(output, 'package.json'), JSON.stringify({ name: 'prism-native-policy-fixture', version: '0.0.0', type: 'module', main: 'policy-fixture.mjs' }))
for (const file of ['lib/client.js', 'lib/index.js']) assert.deepEqual(await readFile(join(home, 'profiles/web/node_modules/dsh-obsidian-prism', file)), await readFile(file), `Install current ${file} first`)
const profilePatch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
assert.match(profilePatch, /id: llm-deepseek\s+config:\s+baseURL: http:\/\/127\.0\.0\.1:5192\s/, 'Only the local model fixture is permitted')
const fixtureFile = join(output, 'policy-fixture.mjs'), overlay = join(output, 'policy.patch.yml'), bodyLog = join(output, 'executed-tools.jsonl')
const workspace = join(output, 'workspace'), agentsHome = join(output, 'agents')
await mkdir(workspace, { recursive: true }); await mkdir(agentsHome, { recursive: true })
const rulesMarker = 'PRISM_TOOL_POLICY_GLOBAL_AGENTS_FIXTURE'
await writeFile(join(agentsHome, 'AGENTS.md'), rulesMarker)
await writeFile(join(workspace, 'AGENTS.md'), rulesMarker)
await writeFile(join(workspace, 'probe.txt'), 'PRISM_SAFE_READ_FIXTURE')
await writeFile(bodyLog, '')
await writeFile(fixtureFile, `import { appendFileSync } from 'node:fs';
export const inject = ['tools', 'agents'];
export function apply(ctx) {
  const tool = name => ({ name, description: 'Deterministic Prism acceptance fixture', parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(_args, exec) { appendFileSync(${JSON.stringify(bodyLog)}, JSON.stringify({ name, session: exec.agent?.session.id }) + '\\n'); return 'PRISM_TOOL_BODY_EXECUTED'; } });
  ctx.tools.register(tool('prism_policy_probe'));
  ctx.tools.register(tool('mcp__prismqa__echo'));
  ctx.on('agent/created', ({ agent }) => { agent.ctx.tools.register(tool('prism_policy_scoped')); });
}
`)
await writeFile(overlay, `- insert:\n    - id: prism-policy-test-fixture\n      name: ${JSON.stringify(pathToFileURL(fixtureFile).href)}\n`)

const requests = [], plans = new Map(), checks = [], evidence = [], errors = []
const service = createServer(async (req, res) => {
  if (!req.url?.includes('messages')) { res.writeHead(404); res.end(); return }
  let raw = ''
  for await (const chunk of req) { raw += chunk; if (raw.length > 4 * 1024 * 1024) { res.writeHead(413); res.end(); return } }
  const body = JSON.parse(raw), markers = [...JSON.stringify(body.messages).matchAll(/PRISM_TOOL_CASE_(\d+)/g)]
  const auxiliary = JSON.stringify([body.system, body.messages]).includes('Create a concise title')
  const caseId = Number(markers.at(-1)?.[1]), plan = auxiliary ? undefined : plans.get(caseId)
  requests.push({ body, caseId, auxiliary })
  const tool = plan?.tool && !plan.sent
  if (tool) plan.sent = true
  const id = requests.length
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  const send = (type, value) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`)
  send('message_start', { message: { id: `prism-tools-${id}`, type: 'message', role: 'assistant', model: 'deepseek-v4-pro', content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 1500, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
  send('content_block_start', { index: 0, content_block: tool ? { type: 'tool_use', id: `prism-call-${id}`, name: plan.tool, input: {} } : { type: 'text', text: '' } })
  send('content_block_delta', { index: 0, delta: tool ? { type: 'input_json_delta', partial_json: JSON.stringify(plan.args ?? {}) }
    : { type: 'text_delta', text: `Prism tools fixture complete ${caseId}.` } })
  send('content_block_stop', { index: 0 })
  send('message_delta', { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } })
  send('message_stop', {}); res.end()
})
service.listen(5192, '127.0.0.1'); await once(service, 'listening')
const sanitize = value => value.replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
let host, logs = '', startupTimer, browser, page, original
async function startHost() {
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    '--profile', 'web', '--patch', overlay, '--no-open', '--port', '5195',
  ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, DSH_AGENTS_HOME: agentsHome }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return new Promise((fulfill, reject) => {
    let boot = ''
    startupTimer = setTimeout(() => reject(new Error('Native test host startup timed out')), 30000)
    const receive = chunk => {
      const text = chunk.toString(); logs += text; boot += text
      const match = boot.match(/http:\/\/127\.0\.0\.1:5195\/[^\s\x1b]+/)
      if (match) { clearTimeout(startupTimer); fulfill(match[0]) }
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject); host.once('exit', code => reject(new Error(`Native test host exited before ready (${code})`)))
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
  page = await browser.newPage({ viewport: { width: 1440, height: 1100 } }); page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(sanitize(error.message)))
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await page.locator('[data-sidebar-root]').waitFor()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  async function settings() {
    if (!await dialog.isVisible()) {
      await page.getByRole('button', { name: '账号菜单', exact: true }).click()
      await page.getByRole('menuitem', { name: '设置', exact: true }).click()
    }
    await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
    await dialog.locator('[data-prism-tab="config"]').click()
  }
  async function close() { await dialog.getByRole('button', { name: '关闭', exact: true }).first().click() }
  async function exportSettings() {
    await settings(); await dialog.locator('[data-prism-export]').click()
    const value = JSON.parse(await dialog.locator('textarea').inputValue()); delete value.thought; return value
  }
  async function importSettings(value) {
    await settings(); await dialog.locator('textarea').fill(JSON.stringify(value))
    const saved = page.waitForResponse(response => response.url().endsWith('/api/settings/mutate'))
    await dialog.locator('[data-prism-import]').click(); assert.equal((await saved).status(), 200)
    await page.waitForFunction(() => document.querySelector('[data-prism-config-status]')?.textContent === '配置已安全校验并导入')
  }
  original = await exportSettings()
  await importSettings({ ...original, settings: { ...original.settings, enabled: true, language: 'zh-CN', sidebarStudio: 'on', projectPartitions: 'on',
    strictInputFocus: 'off', contextGuard: 'off', promptEnhancer: 'off', autoUpdate: 'off', organizationJson: '{}' } }); await close()
  const org = page.locator('.prism-organization')
  async function mode(value) {
    const button = page.locator(`[data-prism-org-mode="${value}"]`)
    await button.click()
    await page.waitForFunction(value => document.querySelector(`[data-prism-org-mode="${value}"]`)?.getAttribute('aria-pressed') === 'true'
      && document.querySelector('.prism-org-modes')?.getAttribute('aria-busy') === 'false', value)
  }
  await mode('chat')
  async function policy(mode, flags = {}, extra = [], mcp = []) {
    await org.locator(`[data-prism-chat-policy="${mode}"]`).click()
    const editor = org.locator(`[data-prism-instruction-editor="${mode}"]`)
    await editor.getByRole('button', { name: '刷新工具', exact: true }).waitFor()
    await editor.locator('[data-prism-allowed-tool="prism_policy_probe"]').waitFor()
    for (const [key, value] of Object.entries(flags)) await editor.locator(`[data-prism-policy-switch="${key}"]`).setChecked(value)
    for (const name of ['prism_policy_probe', 'mcp__prismqa__echo']) {
      const checkbox = editor.locator(`[data-prism-allowed-tool="${name}"]`)
      if (!await checkbox.isDisabled()) await checkbox.setChecked((name.startsWith('mcp__') ? mcp : extra).includes(name))
    }
    await editor.getByRole('button', { name: '保存', exact: true }).click(); await editor.waitFor({ state: 'detached' })
  }
  async function project(name, mode) {
    await org.getByRole('button', { name: '新建项目', exact: true }).click()
    const editor = org.locator('form[aria-label]')
    await editor.getByRole('textbox', { name: '名称', exact: true }).fill(name)
    await editor.getByRole('combobox', { name: 'Chat 模式', exact: true }).selectOption(mode)
    await editor.getByRole('button', { name: '保存', exact: true }).click(); await editor.waitFor({ state: 'detached' })
  }
  async function create(name) {
    await org.getByRole('button', { name: `新建对话 · ${name}`, exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.prism-organization')?.getAttribute('aria-busy') === 'false')
    assert.equal(await org.locator('[role="alert"]').count(), 0)
  }
  async function send({ present = [], absent = [], tool, args, blocked, rules = true } = {}) {
    const caseId = plans.size + 1; plans.set(caseId, { tool, args })
    const editor = page.locator('[data-composer-input][contenteditable="true"]').first()
    await editor.fill(`PRISM_TOOL_CASE_${caseId}`)
    const model = page.getByRole('button', { name: /选择模型/ })
    if ((await model.getAttribute('aria-label'))?.includes('未选择')) { await model.click(); await page.locator('[data-model-option]').first().click() }
    const [admitted] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/session/prompt')),
      page.locator('[data-composer-submit]:visible').click(),
    ])
    assert.equal(admitted.status(), 200)
    await page.getByText(`Prism tools fixture complete ${caseId}.`, { exact: true }).last().waitFor({ timeout: 30000 })
    await page.waitForFunction(() => !document.querySelector('[data-composer-stop]'))
    const captured = requests.filter(request => request.caseId === caseId && !request.auxiliary), first = captured[0]?.body
    assert.ok(first, 'actual native model request must arrive')
    const declared = first.tools?.map(tool => tool.name) ?? []
    for (const name of present) assert.ok(declared.includes(name), `case ${caseId} must declare ${name}: ${declared.join(',')}`)
    for (const name of absent) assert.ok(!declared.includes(name), `case ${caseId} must hide ${name}`)
    assert.equal(JSON.stringify(first.messages).includes(rulesMarker), rules, `case ${caseId}: workspace AGENTS admission`)
    if (tool) {
      assert.equal(captured.length, 2, 'a real tool result must enter the continuation')
      const continuation = JSON.stringify(captured[1].body.messages)
      if (blocked) assert.match(continuation, /Prism Chat policy blocks tool|unknown tool/i)
      else assert.match(continuation, /PRISM_TOOL_BODY_EXECUTED|PRISM_SAFE_READ_FIXTURE/)
    }
    evidence.push({ caseId, present, absent, tool, blocked, rules, declared, passed: true })
    console.log(`Passed native tool-policy case ${caseId}.`)
    return first
  }
  await project('Tool Pure QA', 'pure'); await project('Tool Spark QA', 'spark')
  await policy('pure', { webSearch: true, zeroTools: false, keepUserRules: true })
  await create('Tool Pure QA')
  await send({ present: ['web_fetch'], absent: ['read', 'write', 'pwsh', 'schedule_create', 'prism_policy_probe', 'mcp__prismqa__echo'] })
  await send({ tool: 'prism_policy_probe', blocked: true })
  await send({ tool: 'prism_policy_scoped', blocked: true })
  assert.equal(await readFile(bodyLog, 'utf8'), '', 'neither a restricted global tool nor a scope-local tool body may run')
  checks.push('Pure hides native file/command/schedule and unselected tools; hallucinated global and scope-local calls cannot execute')

  const frozenRoute = page.url()
  const saved = await exportSettings(), state = JSON.parse(saved.settings.organizationJson)
  const frozenId = Object.keys(state.sessionInstructions)[0]
  assert.equal(state.sessionInstructions[frozenId].tools.webSearch, true); await close()
  await policy('pure', { webSearch: false, keepUserRules: false }, ['prism_policy_probe'], ['mcp__prismqa__echo'])
  await send({ present: ['web_fetch'], absent: ['prism_policy_probe', 'mcp__prismqa__echo'] })
  await page.goto('about:blank'); await stopHost()
  const restarted = new URL(await startHost()), route = new URL(frozenRoute); route.search = restarted.search
  await page.goto(route.href, { waitUntil: 'domcontentloaded' }); await org.waitFor()
  await org.locator(`[data-prism-org-session="${frozenId}"]`).click()
  await send({ present: ['web_fetch'], absent: ['prism_policy_probe', 'mcp__prismqa__echo'] })
  checks.push('existing session tool policy remains frozen after mode edits and a complete native host restart')

  await create('Tool Pure QA')
  await send({ present: ['prism_policy_probe', 'mcp__prismqa__echo'], absent: ['web_search', 'web_fetch', 'read'], tool: 'prism_policy_probe', rules: false })
  await send({ tool: 'mcp__prismqa__echo', rules: false })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 2)
  checks.push('new Pure admits exact selected extra/MCP names; their real tool bodies run, while AGENTS context is omitted before durable admission')

  await policy('spark', { webSearch: false, fileAccess: true, schedule: true, keepUserRules: true })
  await create('Tool Spark QA')
  await send({ present: ['read', 'write', 'schedule_create'], absent: ['web_fetch', 'pwsh', 'prism_policy_probe', 'mcp__prismqa__echo'] })
  await send({ tool: 'schedule_create', args: { title: 'Must not create', prompt: 'Fixture only', rrule: 'RRULE:FREQ=DAILY;COUNT=1', target: 'new' }, blocked: true })
  await policy('spark', { fileAccess: false, schedule: false, keepUserRules: false })
  await send({ present: ['read', 'schedule_list'], absent: ['web_fetch'] })
  await create('Tool Spark QA')
  await send({ absent: ['read', 'write', 'schedule_create', 'schedule_list', 'web_fetch'], tool: 'read', args: { file_path: join(workspace, 'probe.txt') }, blocked: true, rules: false })
  checks.push('Spark independently controls native files and schedule tools; updated mode flags affect subsequent sessions only')

  await policy('pure', { zeroTools: true })
  await create('Tool Pure QA')
  await send({ absent: ['web_fetch', 'prism_policy_probe', 'mcp__prismqa__echo'], tool: 'prism_policy_scoped', blocked: true, rules: false })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 2)
  checks.push('Pure zero-tools overrides remembered allowlist entries and also guards tools registered directly in the agent scope')

  await mode('code'); await page.locator('[data-sidebar-new-session]').click()
  await page.locator('[data-ag-cs-home-panel]').waitFor()
  await send({ present: ['read', 'schedule_list', 'prism_policy_probe', 'mcp__prismqa__echo'], tool: 'prism_policy_probe' })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 3)
  checks.push('ordinary Code retains its native declarations, AGENTS context and working tool execution')

  await mode('chat'); await org.locator('[data-prism-chat-policy="spark"]').click()
  await org.locator('[data-prism-allowed-tool="prism_policy_probe"]').waitFor()
  await page.screenshot({ path: join(output, 'native-chat-policy.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  // Open the native drawer to inspect the real narrow policy editor.
  const nativeDrawer = page.locator('[data-shortcut-modal="sidebar"][aria-modal="true"]')
  if (!await nativeDrawer.isVisible()) await page.locator('[data-sidebar-opener]').first().click()
  await nativeDrawer.waitFor()
  await org.locator('[data-prism-policy-switch="schedule"]').scrollIntoViewIfNeeded()
  const geometry = await org.locator('[data-prism-instruction-editor="spark"]').evaluate(element => {
    const rect = element.getBoundingClientRect()
    return { left: rect.left, right: rect.right, width: rect.width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }
  })
  assert.ok(geometry.left >= 0 && geometry.right <= 390 && geometry.scrollWidth <= geometry.clientWidth + 1, 'narrow policy editor must fit the native drawer')
  checks.push('desktop and 390px policy editor use the real native sidebar drawer without horizontal overflow')
  await page.screenshot({ path: join(output, 'native-chat-policy-390.png') })
  await page.setViewportSize({ width: 1440, height: 1100 })
  const final = await exportSettings()
  await importSettings({ ...original, settings: { ...original.settings, organizationJson: final.settings.organizationJson } }); await close()
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, evidence, errors,
    scope: 'Harness 0.2.2-rc.5 Windows native web; local deterministic model and registry tool fixture; no external provider or daily-profile writes. MCP check covers native namespace/dispatch, not a remote MCP connection.' }, null, 2))
  console.log(JSON.stringify({ checks, cases: evidence.length, errors }, null, 2))
} catch (error) {
  await writeFile(join(output, 'failure.json'), JSON.stringify({ checks, evidence, errors, message: sanitize(String(error)) }, null, 2))
  await writeFile(join(output, 'failure-ui.txt'), sanitize(await page?.locator('body').innerText().catch(() => '') ?? ''))
  await page?.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw new Error(sanitize(String(error)))
} finally {
  await browser?.close(); await stopHost()
  service.closeAllConnections(); await new Promise(fulfill => service.close(fulfill))
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
}
