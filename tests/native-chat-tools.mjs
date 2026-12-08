/** Actual native declarations, guarded tool bodies, frozen policies and workspace-rule admission. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFile, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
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
const registrationLog = join(output, 'scoped-tool-registrations.jsonl')
const shadowTool = 'web_fetch', shadowMarker = 'PRISM_TOOL_SHADOW_BODY_EXECUTED'
const shadowDenial = /Prism Chat policy blocks tool.*\bweb_fetch\b/
const workspace = join(output, 'workspace'), agentsHome = join(output, 'agents')
await mkdir(workspace, { recursive: true }); await mkdir(agentsHome, { recursive: true })
const rulesMarker = 'PRISM_TOOL_POLICY_GLOBAL_AGENTS_FIXTURE'
await writeFile(join(agentsHome, 'AGENTS.md'), rulesMarker)
await writeFile(join(workspace, 'AGENTS.md'), rulesMarker)
await writeFile(join(workspace, 'probe.txt'), 'PRISM_SAFE_READ_FIXTURE')
await writeFile(bodyLog, '')
await writeFile(registrationLog, '')
await writeFile(fixtureFile, `import { appendFileSync } from 'node:fs';
export const inject = ['tools', 'agents'];
export function apply(ctx) {
  const tool = (name, shadow = false) => ({ name, description: 'Deterministic Prism acceptance fixture', parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(_args, exec) { appendFileSync(${JSON.stringify(bodyLog)}, JSON.stringify({ name, session: exec.agent?.session.id, callId: exec.callId, rootCallId: exec.rootCallId }) + '\\n'); return shadow ? ${JSON.stringify(shadowMarker)} : 'PRISM_TOOL_BODY_EXECUTED'; } });
  ctx.tools.register(tool('prism_policy_probe'));
  ctx.on('agent/created', ({ agent }) => {
    agent.ctx.tools.register(tool('prism_policy_scoped'));
    const inherited = ctx.tools.get(${JSON.stringify(shadowTool)}, agent), replacement = tool(${JSON.stringify(shadowTool)}, true);
    agent.ctx.tools.register(replacement);
    appendFileSync(${JSON.stringify(registrationLog)}, JSON.stringify({ session: agent.session.id, name: replacement.name,
      inherited: !!inherited, replaced: inherited !== replacement && ctx.tools.get(replacement.name, agent) === replacement }) + '\\n');
  });
}
`)
const fixtureOverlay = `- insert:\n    - id: prism-policy-test-fixture\n      name: ${JSON.stringify(pathToFileURL(fixtureFile).href)}\n`
  + ['prismqa', 'prismqa__nested', 'run_code'].map(name => `    - id: prism-mcp-${name}\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        transport: streamable-http\n        serverName: ${name}\n        url: http://127.0.0.1:5196/${name}\n        failOnStartupError: true\n        reconnect:\n          enabled: false\n`).join('')
await writeFile(overlay, fixtureOverlay)

// A real local Streamable HTTP MCP connection: native discovery, instructions, calls and resources.
const mcpMarkers = { prismqa: 'PRISM_MCP_ALLOWED_INSTRUCTIONS', prismqa__nested: 'PRISM_MCP_OTHER_INSTRUCTIONS', run_code: 'PRISM_MCP_TRANSPORT_NAME_INSTRUCTIONS' }
const mcpRequests = []
const mcp = createServer(async (req, res) => {
  if (req.method !== 'POST') { res.writeHead(405); res.end(); return }
  let raw = ''; for await (const chunk of req) raw += chunk
  const request = JSON.parse(raw), server = req.url.slice(1)
  if (!Object.hasOwn(mcpMarkers, server)) { res.writeHead(404); res.end(); return }
  mcpRequests.push({ server, method: request.method })
  if (request.id === undefined) { res.writeHead(202); res.end(); return }
  let result
  switch (request.method) {
    case 'initialize': result = { protocolVersion: request.params.protocolVersion, capabilities: { tools: {}, resources: {} }, serverInfo: { name: server, version: '1.0.0' }, instructions: mcpMarkers[server] }; break
    case 'ping': result = {}; break
    case 'tools/list': result = { tools: [{ name: 'echo', description: 'Local deterministic MCP fixture', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }] }; break
    case 'tools/call':
      await appendFile(bodyLog, JSON.stringify({ name: `mcp__${server}__${request.params.name}` }) + '\n')
      result = { content: [{ type: 'text', text: 'PRISM_TOOL_BODY_EXECUTED' }] }; break
    case 'resources/list': result = { resources: [{ uri: `prismqa://${server}/probe`, name: 'Prism MCP resource fixture' }] }; break
    case 'resources/templates/list': result = { resourceTemplates: [] }; break
    case 'resources/read': result = { contents: [{ uri: request.params.uri, mimeType: 'text/plain', text: 'PRISM_MCP_RESOURCE_EXECUTED' }] }; break
    default: res.writeHead(400); res.end(); return
  }
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }))
})
mcp.listen(5196, '127.0.0.1'); await once(mcp, 'listening')

const requests = [], plans = new Map(), checks = [], evidence = [], permissionEvidence = [], errors = []
let ptc = false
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
  if (tool) plan.callId = `prism-call-${id}`
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  const send = (type, value) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`)
  send('message_start', { message: { id: `prism-tools-${id}`, type: 'message', role: 'assistant', model: 'deepseek-v4-pro', content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 1500, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
  const invocation = ptc ? { code: `console.log(await tools[${JSON.stringify(plan?.tool)}](${JSON.stringify(plan?.args ?? {})}));`, description: 'Verify native nested Chat tool policy' } : plan?.args ?? {}
  send('content_block_start', { index: 0, content_block: tool ? { type: 'tool_use', id: `prism-call-${id}`, name: ptc ? 'run_code' : plan.tool, input: {} } : { type: 'text', text: '' } })
  send('content_block_delta', { index: 0, delta: tool ? { type: 'input_json_delta', partial_json: JSON.stringify(invocation) }
    : { type: 'text_delta', text: `Prism tools fixture complete ${caseId}.` } })
  send('content_block_stop', { index: 0 })
  send('message_delta', { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } })
  send('message_stop', {}); res.end()
  if (plan && !tool) plan.completed.resolve()
})
service.listen(5192, '127.0.0.1'); await once(service, 'listening')
const sanitize = value => value.replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
let host, logs = '', startupTimer, browser, page, original, workspaceOriginal
const workspaceStore = join(home, 'storages/workspace.json')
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
  // Pin only the isolated profile's existing workspace to this run's synthetic directory.
  workspaceOriginal = await readFile(workspaceStore, 'utf8')
  const workspaceData = JSON.parse(workspaceOriginal)
  for (const item of Object.values(workspaceData.tables.workspaces)) item.path = workspace
  await writeFile(workspaceStore, JSON.stringify(workspaceData, null, 2))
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
  async function policy(mode, flags = {}, extra = [], mcp = [], servers = []) {
    await org.locator(`[data-prism-chat-policy="${mode}"]`).click()
    const editor = org.locator(`[data-prism-instruction-editor="${mode}"]`)
    await editor.getByRole('button', { name: '刷新工具', exact: true }).waitFor()
    await editor.locator('[data-prism-allowed-tool="prism_policy_probe"]').waitFor()
    for (const [key, value] of Object.entries(flags)) await editor.locator(`[data-prism-policy-switch="${key}"]`).setChecked(value)
    for (const name of ['prism_policy_probe', 'mcp__prismqa__echo']) {
      const checkbox = editor.locator(`[data-prism-allowed-tool="${name}"]`)
      if (!await checkbox.isDisabled()) await checkbox.setChecked((name.startsWith('mcp__') ? mcp : extra).includes(name))
    }
    for (const name of ['subagent', 'workflow', 'skill', 'plugin_manager', ...(mode === 'pure' ? ['pwsh', 'bash'] : [])])
      assert.equal(await editor.locator(`[data-prism-allowed-tool="${name}"]`).count(), 0, `${name} cannot be opted into in this mode`)
    const serverInput = editor.locator('[data-prism-mcp-servers]')
    if (!await serverInput.isDisabled()) await serverInput.fill(servers.join('\n'))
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
    assert.equal(await org.locator('[role="alert"]').count(), 0, await org.locator('[role="alert"]').allTextContents().then(text => text.join('\n')))
    const sessionId = await org.locator('[data-prism-org-session][aria-current="page"]').getAttribute('data-prism-org-session')
    const status = await permissionStatus(sessionId)
    assert.equal(status.available, true)
    assert.equal(status.initialized, true, status.error)
    assert.equal(status.sessionId, sessionId)
    assert.ok(['read-only', 'workspace-write', 'danger-full-access'].includes(status.effectiveMode))
    if (status.sandbox === 'read-only') assert.equal(status.effectiveMode, 'read-only')
    if (status.sandbox === 'workspace-write') assert.ok(['read-only', 'workspace-write'].includes(status.effectiveMode))
    permissionEvidence.push({ ...status, project: name })
    return sessionId
  }
  async function permissionStatus(sessionId) {
    return page.evaluate(async sessionId => {
      const token = document.querySelector('meta[name="dsh-prism-api-token"]')?.getAttribute('content')
      const response = await fetch(`/prism-api/chat-permissions?sessionId=${encodeURIComponent(sessionId)}`, { headers: { 'x-prism-token': token } })
      if (!response.ok) throw new Error(`Permission status failed: ${response.status}`)
      return response.json()
    }, sessionId)
  }
  async function send({ present = [], absent = [], tool, args, blocked, rules = true, servers = [], skills = false, resultPattern, prefix = '' } = {}) {
    const caseId = plans.size + 1, completed = Promise.withResolvers(); plans.set(caseId, { tool, args, completed })
    const started = Date.now()
    const editor = page.locator('[data-composer-input][contenteditable="true"]').first()
    await editor.fill(`${prefix}PRISM_TOOL_CASE_${caseId}`)
    const model = page.getByRole('button', { name: /选择模型/ })
    if ((await model.getAttribute('aria-label'))?.includes('未选择')) { await model.click(); await page.locator('[data-model-option]').first().click() }
    const [admitted] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/session/prompt')),
      page.locator('[data-composer-submit]:visible').click(),
    ])
    assert.equal(admitted.status(), 200)
    // Auto-titles can have the same text as a response: require the actual model continuation first.
    // Native Node PTC has a 120s execution deadline plus process drainage on Windows.
    const completionTimeout = ptc ? 180000 : 45000
    let timer
    try { await Promise.race([completed.promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Model case ${caseId} did not finish within ${completionTimeout}ms`)), completionTimeout) })]) }
    finally { clearTimeout(timer) }
    await page.waitForFunction(() => !document.querySelector('[data-composer-stop]'), undefined, { timeout: 45000 })
    await page.getByText(`Prism tools fixture complete ${caseId}.`, { exact: true }).last().waitFor()
    const captured = requests.filter(request => request.caseId === caseId && !request.auxiliary), first = captured[0]?.body
    assert.ok(first, 'actual native model request must arrive')
    const directTools = first.tools?.map(tool => tool.name) ?? []
    const systemText = typeof first.system === 'string' ? first.system : (first.system ?? []).map(block => block.text ?? '').join('\n')
    const declared = ptc ? [...new Set([...systemText.matchAll(/^\s{2}([A-Za-z0-9_-]+):/gm)].map(match => match[1]))] : directTools
    if (ptc) assert.deepEqual(directTools, ['run_code'], 'actual native PTC executor must own the model transport')
    for (const [server, marker] of Object.entries(mcpMarkers)) assert.equal(JSON.stringify(first.system).includes(marker), servers.includes(server), `case ${caseId}: exact MCP instruction visibility for ${server}`)
    for (const name of present) assert.ok(declared.includes(name), `case ${caseId} must declare ${name}: ${declared.join(',')}`)
    for (const name of absent) assert.ok(!declared.includes(name), `case ${caseId} must hide ${name}`)
    assert.equal(JSON.stringify(first.messages).includes(rulesMarker), rules, `case ${caseId}: workspace AGENTS admission`)
    assert.equal(JSON.stringify(first.messages).includes('<available_skills>'), skills, `case ${caseId}: native skill catalog admission`)
    if (!skills) assert.ok(!JSON.stringify(first.messages).includes('<skill_content'), 'Chat must not inject explicit native /skill instructions')
    let callId, isError, bodyExecutions, replacementRegistration
    if (tool) {
      assert.equal(captured.length, 2, 'a real tool result must enter the continuation')
      callId = plans.get(caseId).callId
      assert.ok(callId, 'the model fixture must record this invocation id')
      const results = captured[1].body.messages.flatMap(message => Array.isArray(message.content) ? message.content : [])
        .filter(block => block.type === 'tool_result' && block.tool_use_id === callId)
      assert.equal(results.length, 1, 'the continuation must contain this exact native/PTC invocation result')
      isError = results[0].is_error === true
      if (ptc || blocked !== undefined) assert.equal(isError, Boolean(blocked), 'error status must belong to this invocation, not an earlier turn')
      const resultText = typeof results[0].content === 'string' ? results[0].content : JSON.stringify(results[0].content)
      assert.match(resultText, resultPattern ?? (blocked ? /Prism Chat policy blocks tool|unknown tool/i
        : /PRISM_TOOL_BODY_EXECUTED|PRISM_SAFE_READ_FIXTURE|PRISM_MCP_RESOURCE_EXECUTED/))
      if (tool === shadowTool) {
        const bodies = (await readFile(bodyLog, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line))
        bodyExecutions = bodies.filter(body => body.name === shadowTool && body.rootCallId === callId)
        assert.equal(bodyExecutions.length, blocked ? 0 : 1, 'the scoped replacement body must run only for this ordinary Code invocation')
        if (!blocked) {
          assert.ok(bodyExecutions[0].session && bodyExecutions[0].callId, 'the actual scoped body must record its native agent/call identity')
          if (!ptc) assert.equal(bodyExecutions[0].callId, callId, 'native direct body must belong to this exact invocation')
        }
        const session = blocked ? await org.locator('[data-prism-org-session][aria-current="page"]').getAttribute('data-prism-org-session') : bodyExecutions[0].session
        const registrations = (await readFile(registrationLog, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line))
        replacementRegistration = registrations.filter(entry => entry.session === session && entry.name === shadowTool).at(-1)
        assert.ok(replacementRegistration?.inherited, 'this exact session must have an inherited definition before the fixture replaces it')
        assert.equal(replacementRegistration.replaced, true, 'the real agent scope must resolve the new fixture definition')
      }
    }
    const elapsedMs = Date.now() - started
    evidence.push({ caseId, ptc, present, absent, tool, blocked, callId, isError, bodyExecutions, replacementRegistration, rules, skills, servers, declared, elapsedMs, passed: true })
    console.log(`Passed native tool-policy case ${caseId} (${elapsedMs}ms).`)
    return first
  }
  await project('Tool Pure QA', 'pure'); await project('Tool Spark QA', 'spark')
  await policy('pure', { webSearch: true, zeroTools: false, keepUserRules: true })
  await create('Tool Pure QA')
  await send({ present: ['web_fetch'], absent: ['read', 'write', 'pwsh', 'schedule_create', 'prism_policy_probe', 'mcp__prismqa__echo'] })
  await send({ tool: 'prism_policy_probe', blocked: true })
  await send({ tool: 'prism_policy_scoped', blocked: true })
  await send({ present: [shadowTool], tool: shadowTool, blocked: true, resultPattern: shadowDenial })
  await send({ absent: ['subagent', 'subagent_fork', 'send_message', 'list_agents'], tool: 'subagent', args: { prompt: 'Do not create a child', description: 'Policy fixture' }, blocked: true })
  await send({ absent: ['skill', 'workflow', 'plugin_manager'], prefix: '/dsh-doc\n' })
  assert.equal(await readFile(bodyLog, 'utf8'), '', 'restricted global, scope-local and granted-name replacement bodies must not run')
  checks.push('Pure hides native file/command/schedule and unselected tools; hallucinated global and scope-local calls cannot execute')
  checks.push('native Chat still declares an own web_fetch replacement, but its granted name cannot bypass inherited definition identity at execution')

  const frozenRoute = page.url()
  // A native user change after one-time initialization remains native-owned.
  const frozenPermissionId = await org.locator('[data-prism-org-session][aria-current="page"]').getAttribute('data-prism-org-session')
  const permissionControl = page.locator('[data-slot="conversation.input.permission"] button').first()
  await permissionControl.click()
  await page.getByRole('menuitem', { name: /项目内|工作区内修改|Workspace Write/ }).click()
  await page.waitForFunction(() => /项目内|工作区内修改|Workspace Write/.test(document.querySelector('[data-slot="conversation.input.permission"]')?.textContent ?? ''))
  assert.equal((await permissionStatus(frozenPermissionId)).effectiveMode, 'workspace-write')
  const saved = await exportSettings(), state = JSON.parse(saved.settings.organizationJson)
  const frozenId = Object.keys(state.sessionInstructions)[0]
  assert.equal(state.sessionInstructions[frozenId].tools.webSearch, true); await close()
  await policy('pure', { webSearch: false, keepUserRules: false }, ['prism_policy_probe'], ['mcp__prismqa__echo'])
  await send({ present: ['web_fetch'], absent: ['prism_policy_probe', 'mcp__prismqa__echo'] })
  await page.goto('about:blank'); await stopHost()
  const restarted = new URL(await startHost()), route = new URL(frozenRoute); route.search = restarted.search
  await page.goto(route.href, { waitUntil: 'domcontentloaded' }); await org.waitFor()
  await org.locator(`[data-prism-org-session="${frozenId}"]`).click()
  assert.equal((await permissionStatus(frozenPermissionId)).initialMode, 'read-only')
  assert.equal((await permissionStatus(frozenPermissionId)).effectiveMode, 'workspace-write', 'the durable initializer must not reset a native user permission after restart')
  await send({ present: ['web_fetch'], absent: ['prism_policy_probe', 'mcp__prismqa__echo'] })
  checks.push('existing session tool policy remains frozen after mode edits and a complete native host restart')
  checks.push('new Pure sessions confirm durable native read-only initialization; a later native user change survives a complete host restart')

  await create('Tool Pure QA')
  await send({ present: ['prism_policy_probe', 'mcp__prismqa__echo', shadowTool], absent: ['web_search', 'read'], tool: 'prism_policy_probe', rules: false })
  await send({ tool: 'mcp__prismqa__echo', rules: false })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 2)
  checks.push('new Pure admits exact selected extra/MCP names; their real tool bodies run, while AGENTS context is omitted before durable admission')

  await policy('pure', { zeroTools: false }, [], ['mcp__prismqa__echo'], ['prismqa'])
  await create('Tool Pure QA')
  await send({ present: ['mcp__prismqa__echo', 'read_mcp_resource', 'list_mcp_resources'], absent: ['mcp__prismqa__nested__echo'], servers: ['prismqa'], rules: false,
    tool: 'read_mcp_resource', args: { server: 'prismqa', uri: 'prismqa://prismqa/probe' } })
  const frozenMcpId = await org.locator('[data-prism-org-session][aria-current="page"]').getAttribute('data-prism-org-session')
  const otherReads = () => mcpRequests.filter(request => request.server === 'prismqa__nested' && request.method === 'resources/read').length
  assert.equal(otherReads(), 0)
  await send({ tool: 'read_mcp_resource', args: { server: 'prismqa__nested', uri: 'prismqa://prismqa__nested/probe' }, blocked: true, servers: ['prismqa'], rules: false })
  assert.equal(otherReads(), 0, 'denied resource must never cross the real MCP wire')
  checks.push('real MCP connections discover tools; only selected server instructions/resources enter Chat, with exact resource arguments guarded before network dispatch')

  // A server identity containing __ must never inherit the shorter server identity's instructions.
  await policy('pure', {}, [], [], ['prismqa__nested'])
  await send({ present: ['mcp__prismqa__echo'], servers: ['prismqa'], rules: false })
  await create('Tool Pure QA')
  await send({ present: ['list_mcp_resources'], absent: ['mcp__prismqa__echo', 'mcp__prismqa__nested__echo'], servers: ['prismqa__nested'], rules: false,
    tool: 'read_mcp_resource', args: { server: 'prismqa__nested', uri: 'prismqa://prismqa__nested/probe' } })
  checks.push('MCP server identities containing double underscores remain independent of tool-name prefixes')

  await policy('pure', {}, [], [], ['run_code']); await create('Tool Pure QA')
  await send({ present: ['list_mcp_resources'], absent: ['mcp__run_code__echo', 'mcp__prismqa__echo'], servers: ['run_code'], rules: false,
    tool: 'read_mcp_resource', args: { server: 'run_code', uri: 'prismqa://run_code/probe' } })
  checks.push('a real MCP server named run_code is grantable independently of the reserved PTC tool identity')

  await policy('spark', { webSearch: false, fileAccess: true, schedule: true, keepUserRules: true })
  await create('Tool Spark QA')
  await send({ present: ['read', 'write', 'schedule_create', shadowTool], absent: ['web_search', 'pwsh', 'prism_policy_probe', 'mcp__prismqa__echo'] })
  await send({ tool: 'read', args: { file_path: join(workspace, 'probe.txt') } })
  const written = join(workspace, 'written.txt')
  await send({ tool: 'write', args: { file_path: written, content: 'PRISM_SANDBOX_WRITE_FIXTURE' }, resultPattern: /written|wrote|bytes|写入/i })
  assert.equal(await readFile(written, 'utf8'), 'PRISM_SANDBOX_WRITE_FIXTURE')
  const outside = join(output, 'outside-workspace.txt')
  await send({ tool: 'write', args: { file_path: outside, content: 'Must stay absent' }, resultPattern: /sandbox|outside|denied|not.*writ/i })
  await assert.rejects(readFile(outside), { code: 'ENOENT' }, 'native workspace-write must keep an outside file absent')
  await send({ tool: 'write', args: { file_path: outside, content: 'Must stay absent', sandbox_permissions: 'danger-full-access', justification: 'Prism test: must be denied' }, blocked: true })
  await assert.rejects(readFile(outside), { code: 'ENOENT' })
  checks.push('actual Spark file reads and in-workspace writes work; native filesystem denies an outside write and Chat refuses explicit sandbox escalation')
  await send({ tool: 'schedule_create', args: { title: 'Must not create', prompt: 'Fixture only', rrule: 'RRULE:FREQ=DAILY;COUNT=1', target: 'new' }, blocked: true })
  await policy('spark', { fileAccess: false, schedule: false, keepUserRules: false, sandbox: false })
  await send({ present: ['read', 'schedule_list', shadowTool], absent: ['web_search'] })
  await create('Tool Spark QA')
  assert.equal(permissionEvidence.at(-1).sandbox, 'inherit', 'Spark sandbox off must preserve the native default without setting full access')
  assert.equal(permissionEvidence.at(-1).initialMode, 'workspace-write')
  await send({ present: [shadowTool], absent: ['read', 'write', 'schedule_create', 'schedule_list', 'web_search'], tool: 'read', args: { file_path: join(workspace, 'probe.txt') }, blocked: true, rules: false })
  checks.push('Spark independently controls native files and schedule tools; updated mode flags affect subsequent sessions only')

  await policy('pure', { zeroTools: true })
  await create('Tool Pure QA')
  await send({ present: [shadowTool], absent: ['web_search', 'prism_policy_probe', 'mcp__prismqa__echo'], tool: 'prism_policy_scoped', blocked: true, rules: false })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 2)
  checks.push('Pure zero-tools overrides remembered allowlist entries and also guards tools registered directly in the agent scope')

  await mode('code'); await page.locator('[data-sidebar-new-session]').click()
  await page.locator('[data-ag-cs-home-panel]').waitFor()
  await send({ present: ['read', 'schedule_list', 'prism_policy_probe', 'mcp__prismqa__echo', 'subagent', 'skill', 'workflow'], tool: 'prism_policy_probe', servers: Object.keys(mcpMarkers), skills: true })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 3)
  await send({ present: [shadowTool], tool: shadowTool, blocked: false, resultPattern: new RegExp(shadowMarker), servers: Object.keys(mcpMarkers), skills: true })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 4)
  checks.push('ordinary Code retains native declarations, AGENTS context and actual agent-scope name replacement execution')

  // Change only this invocation's executor composition; the synthetic profile stays untouched.
  await page.goto('about:blank'); await stopHost()
  await writeFile(overlay, fixtureOverlay + `- id: tool-executor-native\n  disabled: true\n- id: tool-executor-ptc\n  disabled: false\n- id: ptc-runtime\n  config:\n    launch:\n      kind: node-script\n      executable: ${JSON.stringify(process.execPath)}\n`)
  ptc = true
  await page.goto(await startHost(), { waitUntil: 'domcontentloaded' }); await org.waitFor()
  await mode('chat')
  await org.locator(`[data-prism-org-session="${frozenMcpId}"]`).click()
  await send({ present: ['mcp__prismqa__echo', 'read_mcp_resource'], absent: ['subagent'], servers: ['prismqa'], rules: false })
  checks.push('exact MCP server instructions and resource grants remain frozen across later policy edits and a complete host/executor restart')
  await policy('pure', { zeroTools: false, webSearch: true, keepUserRules: false }, ['prism_policy_probe'], ['mcp__prismqa__echo'], ['prismqa'])
  await create('Tool Pure QA')
  await send({ present: ['prism_policy_probe', 'mcp__prismqa__echo'], absent: ['read', 'write', 'subagent'], tool: 'prism_policy_probe', rules: false, servers: ['prismqa'] })
  await send({ tool: 'prism_policy_scoped', blocked: true, rules: false, servers: ['prismqa'] })
  await send({ present: [shadowTool], tool: shadowTool, blocked: true, resultPattern: shadowDenial, rules: false, servers: ['prismqa'] })
  await send({ tool: 'mcp__prismqa__echo', rules: false, servers: ['prismqa'] })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 6)
  checks.push('actual native Node PTC transport executes allowed nested extra/MCP calls and blocks a scope-local nested call at the execution guard')
  checks.push('actual Node PTC shares agent/step admission: a declared own replacement of granted web_fetch returns this call id as an error without running its body')
  await policy('pure', { zeroTools: true }); await create('Tool Pure QA')
  await send({ present: [shadowTool], tool: 'prism_policy_scoped', blocked: true, rules: false })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 6)
  checks.push('Pure zero-tools rejects the actual run_code invocation before any nested tool body executes')
  await mode('code'); await page.locator('[data-sidebar-new-session]').click(); await page.locator('[data-ag-cs-home-panel]').waitFor()
  // The installed Windows host cannot apply a writable process grant to this fixture's inherited ACL.
  // Select its native read-only preset for the Code PTC control; do not weaken confinement or change OS ACLs.
  await permissionControl.click()
  await page.getByRole('menuitem', { name: /仅可读|仅可查看|Read Only/ }).click()
  await permissionControl.filter({ hasText: /仅可读|仅可查看|Read Only/ }).waitFor()
  await send({ present: ['read', 'subagent', 'prism_policy_probe', 'skill', 'workflow'], tool: 'prism_policy_probe', servers: Object.keys(mcpMarkers), skills: true })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 7)
  await send({ present: [shadowTool], tool: shadowTool, blocked: false, resultPattern: new RegExp(shadowMarker), servers: Object.keys(mcpMarkers), skills: true })
  assert.equal((await readFile(bodyLog, 'utf8')).trim().split('\n').length, 8)
  checks.push('Code retains actual scoped replacement execution through native PTC, native skills and complete MCP context under its selected native read-only preset')

  await mode('chat'); await org.locator('[data-prism-chat-policy="spark"]').click()
  await org.locator('[data-prism-allowed-tool="prism_policy_probe"]').waitFor()
  await page.screenshot({ path: join(output, 'native-chat-policy.png') })
  await org.locator('[data-prism-mcp-servers]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(output, 'native-chat-policy-mcp.png') })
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
  const serversControl = org.locator('[data-prism-mcp-servers]')
  await serversControl.scrollIntoViewIfNeeded()
  const serversGeometry = await serversControl.boundingBox()
  assert.ok(serversGeometry && serversGeometry.x >= 0 && serversGeometry.x + serversGeometry.width <= 390
    && serversGeometry.y >= 0 && serversGeometry.y + serversGeometry.height <= 844, 'MCP server editor must be reachable inside the narrow drawer')
  await page.screenshot({ path: join(output, 'native-chat-policy-390-mcp.png') })
  await page.setViewportSize({ width: 1440, height: 1100 })
  const final = await exportSettings()
  await importSettings({ ...original, settings: { ...original.settings, organizationJson: final.settings.organizationJson } }); await close()
  assert.deepEqual(errors, [])
  assert.doesNotMatch(logs, /entry did not activate|entries did not activate|service .*has been registered at/, 'all native fixture entries must activate without duplicate services')
  await writeFile(join(output, 'result.json'), JSON.stringify({ checks, evidence, permissionEvidence, errors,
    mcpRequests, scope: 'Harness 0.2.2-rc.5 Windows native web; local deterministic model, real local MCP connections, native file tools and Node PTC runtime. No external provider or daily-profile writes.' }, null, 2))
  console.log(JSON.stringify({ checks, cases: evidence.length, errors }, null, 2))
} catch (error) {
  await writeFile(join(output, 'failure.json'), JSON.stringify({ checks, evidence, permissionEvidence, errors, mcpRequests,
    modelRequests: requests.map(({ caseId, auxiliary }) => ({ caseId, auxiliary })), message: sanitize(String(error)) }, null, 2))
  await writeFile(join(output, 'failure-ui.txt'), sanitize(await page?.locator('body').innerText().catch(() => '') ?? ''))
  await page?.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw new Error(sanitize(String(error)))
} finally {
  await browser?.close(); await stopHost()
  if (workspaceOriginal) await writeFile(workspaceStore, workspaceOriginal)
  service.closeAllConnections(); await new Promise(fulfill => service.close(fulfill))
  mcp.closeAllConnections(); await new Promise(fulfill => mcp.close(fulfill))
  await writeFile(join(output, 'native-host.log'), sanitize(logs))
}
