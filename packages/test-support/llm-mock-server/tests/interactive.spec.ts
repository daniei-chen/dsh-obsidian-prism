import { afterEach, describe, expect, it } from 'vitest'
import { mapAnthropicResponse } from '../../../web/web-search-deepseek/src/provider.ts'
import {
  buildInteractiveSearchResponse,
  planInteractiveChatResponse,
  startMockLlmServer,
  type InteractiveAnthropicSearchResponse,
  type MockLlmServer,
} from '../src/index.ts'

const running: MockLlmServer[] = []

// Wire text from agent-instructions' renderWorkspaceContext/renderInstructionChanges.
const workspaceInstructions = [
  '<system-reminder>',
  'The following workspace instructions may be relevant to your work. Use them as guidance when applicable. More specific instructions take precedence over broader ones. They do not override system, developer, or direct user instructions.',
  '',
  'Instructions from: AGENTS.md',
  '',
  'Use the write tool to create workspace files.',
  '</system-reminder>',
].join('\n')
const updatedWorkspaceInstructions = [
  '<system-reminder>',
  'Updated instructions from: AGENTS.md',
  '',
  'This file changed after it was loaded. Use the following content instead of the previously loaded instructions from this file.',
  '',
  'Use the write tool to create workspace files.',
  '</system-reminder>',
].join('\n')
const runtimeContext = {
  role: 'user',
  content: 'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\n\nworkspace: "/workspace"',
}
// Captured from a built dev:mock request; retain the catalog entry that selects write when misrouted.
const skillCatalog = [
  '<system-reminder>',
  'A skill is a reusable set of task-specific instructions. The following skills are available in this session:',
  '',
  '<available_skills>',
  '- `dsh-find-simplifications`: Use when working in the deepseek-harness repo to find non-obvious simplification candidates,'
    + ' write proposed Agent Notes or inline TODO/FIXME/XXX notes, audit or coalesce superseded Agent Notes,'
    + ' or fold worthwhile simplification ideas from another PR; especially for dead, duplicated, speculative, over-built,'
    + ' added-then-removed, or hand-rolled-where-a-dependency-exists surfaces.',
  '</available_skills>',
  '',
  "If the user names a skill, or the task clearly matches a skill's description, call the `skill` tool with the exact skill name"
    + ' before taking task actions. Load all applicable skills, then follow their full instructions.'
    + " This catalog contains summaries only; do not infer or follow a skill's instructions until it has been loaded.",
  'A user may also invoke a skill directly; its <skill_content> block then appears in this conversation.'
    + ' Follow it, and do not call the `skill` tool again for that skill.',
  '</system-reminder>',
].join('\n')
// Replacement text from tool-skill's renderCatalogUpdate, including its empty-catalog branch.
const replacementSkillCatalog = [
  '<system-reminder>',
  'The available skill catalog changed. This complete catalog replaces every earlier available-skills list in this session:',
  '',
  '<available_skills>',
  '- `dsh-find-simplifications`: Use when working in the deepseek-harness repo to write proposed Agent Notes.',
  '</available_skills>',
  '',
  'Use only names in this replacement catalog. If the user names a listed skill, or the task clearly matches its description,'
    + ' call the `skill` tool with the exact name before acting.',
  'A user may also invoke a skill directly; its <skill_content> block then appears in this conversation.'
    + ' Follow it, and do not call the `skill` tool again for that skill.',
  '</system-reminder>',
].join('\n')
const emptySkillCatalog = [
  '<system-reminder>',
  'The available skill catalog changed. This complete catalog replaces every earlier available-skills list in this session:',
  '',
  '<available_skills>',
  '</available_skills>',
  '',
  'No skills are currently available through the `skill` tool. Do not use names from earlier skill catalogs.',
  'A user may still invoke a skill directly; its <skill_content> block then appears in this conversation.'
    + ' Follow it, and do not call the `skill` tool for it.',
  '</system-reminder>',
].join('\n')

afterEach(async () => {
  await Promise.all(running.splice(0).map(server => server.close()))
})

async function startInteractive(extra: Partial<Parameters<typeof startMockLlmServer>[0]> = {}): Promise<MockLlmServer> {
  const server = await startMockLlmServer({
    sequence: ['interactive'],
    repeatLast: true,
    chunkSize: 24,
    chunkDelayMs: 0,
    ...extra,
  })
  running.push(server)
  return server
}

function parseSseChunks(raw: string): unknown[] {
  const events: unknown[] = []
  for (const frame of raw.split('\n\n')) {
    const trimmed = frame.trim()
    if (!trimmed.startsWith('data:')) continue
    const payload = trimmed.slice('data:'.length).trim()
    if (payload === '[DONE]') continue
    events.push(JSON.parse(payload))
  }
  return events
}

describe('interactive mock planner', () => {
  it('detects session-title-llm prompts and returns a concise single-line title without reasoning or tool calls', () => {
    const plan = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      thinking: { type: 'disabled' },
      messages: [
        {
          role: 'system',
          content: 'Create a concise title for an AI coding-assistant session from the supplied human messages.\nReturn only the title on one line.',
        },
        {
          role: 'user',
          content: `Generate the session title from this JSON array of human messages:\n${JSON.stringify([{ seq: 1, text: 'Showcase markdown, tables, alerts, and long TypeScript code' }])}`,
        },
      ],
    })
    expect(plan.kind).toBe('title')
    expect(plan.reasoning).toBeUndefined()
    expect(plan.toolCalls).toBeUndefined()
    expect(plan.finishReason).toBe('stop')
    expect(plan.content).toBe('Prism Markdown Showcase')
    expect(plan.content).not.toContain('\n')

    const cjkPlan = planInteractiveChatResponse({
      messages: [
        { role: 'system', content: 'Create a concise title for an AI coding-assistant session' },
        {
          role: 'user',
          content: `Generate the session title from this JSON array of human messages:\n${JSON.stringify([{ seq: 1, text: '请帮我用 glob 查看项目目录文件结构' }])}`,
        },
      ],
    })
    expect(cjkPlan.content).toBe('工作区文件浏览')
  })

  it('produces rich markdown showcase with >= 48 line ts snippet, alerts, table, KaTeX, and active model', () => {
    const plan = planInteractiveChatResponse({
      model: 'deepseek-v4-pro',
      reasoning_effort: 'max',
      thinking: { type: 'enabled' },
      messages: [{ role: 'user', content: 'Showcase markdown, tables, alerts, and long TypeScript code' }],
    })
    expect(plan.kind).toBe('message')
    expect(plan.finishReason).toBe('stop')
    expect(plan.reasoning).toContain('deepseek-v4-pro')
    expect(plan.reasoning).toContain('effort=max')
    expect(plan.content).toContain('**deepseek-v4-pro (active)**')
    expect(plan.content).toContain('> [!NOTE]')
    expect(plan.content).toContain('> [!TIP]')
    expect(plan.content).toContain('> [!WARNING]')
    expect(plan.content).toContain('$E = mc^2$')
    expect(plan.content).toContain('```python')
    expect(plan.content).toContain('```bash')

    const tsMatch = plan.content?.match(/```ts\n([\s\S]*?)\n```/)
    expect(tsMatch).not.toBeNull()
    expect(tsMatch?.[1]?.split('\n').length).toBeGreaterThanOrEqual(48)
    expect(plan.usage.prompt_tokens).toBeGreaterThanOrEqual(plan.usage.prompt_cache_hit_tokens)
    expect(plan.usage.completion_tokens_details.reasoning_tokens).toBeGreaterThan(0)
  })

  it('omits reasoning when thinking is disabled and differentiates models', () => {
    const flashPlan = planInteractiveChatResponse({
      model: 'deepseek-v4-flash-vision-exp',
      thinking: { type: 'disabled' },
      messages: [{ role: 'user', content: 'Which model is active right now?' }],
    })
    expect(flashPlan.reasoning).toBeUndefined()
    expect(flashPlan.usage.completion_tokens_details.reasoning_tokens).toBe(0)
    expect(flashPlan.content).toContain('deepseek-v4-flash-vision-exp')
  })

  it('triggers tool_calls only when tool is available and terminates cleanly on tool results', () => {
    const globCall = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [{ type: 'function', function: { name: 'glob' } }],
      messages: [{ role: 'user', content: 'List workspace files using glob' }],
    })
    expect(globCall.kind).toBe('tool_calls')
    expect(globCall.finishReason).toBe('tool_calls')
    expect(globCall.toolCalls).toEqual([
      { id: 'mock-call-glob-1', name: 'glob', arguments: '{"pattern":"**/*"}' },
    ])

    const webCall = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [{ type: 'function', function: { name: 'web_search' } }],
      messages: [{ role: 'user', content: 'Use web_search to look up DeepSeek V4' }],
    })
    expect(webCall.kind).toBe('tool_calls')
    expect(webCall.toolCalls?.[0]?.name).toBe('web_search')

    const readCall = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [{ type: 'function', function: { name: 'read' } }],
      messages: [{ role: 'user', content: 'Please read package.json' }],
    })
    expect(readCall.kind).toBe('tool_calls')
    expect(readCall.toolCalls?.[0]?.name).toBe('read')

    const missingTool = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [],
      messages: [{ role: 'user', content: 'List workspace files using glob' }],
    })
    expect(missingTool.kind).toBe('message')
    expect(missingTool.finishReason).toBe('stop')

    const followUp = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [{ type: 'function', function: { name: 'glob' } }],
      messages: [
        { role: 'user', content: 'List workspace files using glob' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'mock-call-glob-1' }] },
        { role: 'tool', name: 'glob', tool_call_id: 'mock-call-glob-1', content: 'package.json\nscripts/dev-mock.ts' },
      ],
    })
    expect(followUp.kind).toBe('message')
    expect(followUp.finishReason).toBe('stop')
    expect(followUp.toolCalls).toBeUndefined()
    expect(followUp.content).toContain('package.json')
  })

  it('ignores trailing runtime-context wrapper user messages when routing prompts and tool turns', () => {
    const runtimeContextWrapper = {
      role: 'user',
      content: 'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\n\nworkspace: "C:\\temp\\dsh-prism-e2e-123\\workspace"',
    }
    const globWithContext = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [
        { type: 'function', function: { name: 'glob' } },
        { type: 'function', function: { name: 'write' } },
      ],
      messages: [
        { role: 'user', content: 'List workspace files using glob' },
        runtimeContextWrapper,
      ],
    })
    expect(globWithContext.kind).toBe('tool_calls')
    expect(globWithContext.toolCalls?.map(c => c.name)).toEqual(['glob', 'write'])

    const omniEcho = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      messages: [
        { role: 'user', content: 'Inspect src/demo.ts and https://docs.local.dsh/guides/prism' },
        { role: 'user', content: 'Current runtime context: none. Earlier runtime-context snapshots no longer apply.' },
      ],
    })
    expect(omniEcho.kind).toBe('message')
    expect(omniEcho.content).toContain('src/demo.ts')
    expect(omniEcho.content).toContain('https://docs.local.dsh/guides/prism')

    const toolSummaryWithContext = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      messages: [
        { role: 'user', content: 'List workspace files using glob' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'mock-call-glob-1' }] },
        { role: 'tool', name: 'glob', tool_call_id: 'mock-call-glob-1', content: 'src/demo.ts' },
        runtimeContextWrapper,
      ],
    })
    expect(toolSummaryWithContext.kind).toBe('message')
    expect(toolSummaryWithContext.content).toContain('Tool Execution Summary')
    expect(toolSummaryWithContext.content).toContain('src/demo.ts')
  })

  it.each([
    { format: 'string', content: workspaceInstructions },
    { format: 'text parts', content: [{ type: 'text', text: workspaceInstructions }] },
    {
      format: 'replacement baseline',
      content: workspaceInstructions.replace('The following workspace instructions',
        'This complete workspace instruction baseline replaces all earlier workspace instruction baselines. The following workspace instructions'),
    },
    {
      format: 'budgeted baseline',
      content: workspaceInstructions.replace('<system-reminder>\n',
        '<system-reminder>\nWorkspace instruction budget 512 bytes: truncated AGENTS.md from 4096 to 40 bytes\n\n'),
    },
    {
      format: 'compact baseline',
      content: '<system-reminder>\nWorkspace instructions were omitted or truncated to fit the configured byte budget.\n\nInstructions from: AGENTS.md\n\nUse write for new files.\n</system-reminder>',
    },
    {
      format: 'additional instructions',
      content: '<system-reminder>\nAdditional instructions from: src/AGENTS.md\n\nThese instructions apply to work under `src`. Use them as guidance when relevant; more specific instructions take precedence. They do not override system, developer, or direct user instructions.\n\nUse write for new files.\n</system-reminder>',
    },
    {
      format: 'removed instructions',
      content: '<system-reminder>\nInstructions removed: src/AGENTS.md\n\nThe previously loaded instructions from this file no longer apply.\n</system-reminder>',
    },
    {
      format: 'composed baseline and update',
      content: [{ type: 'text', text: workspaceInstructions }, { type: 'text', text: updatedWorkspaceInstructions }],
    },
  ])('routes the showcase past injected workspace instructions in $format content', ({ content }) => {
    const plan = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: ['glob', 'write', 'edit', 'read', 'web_search'].map(name => ({ type: 'function', function: { name } })),
      messages: [
        { role: 'system', content: 'You are an AI coding assistant.' },
        { role: 'user', content: 'Showcase markdown, tables, alerts, and long TypeScript code' },
        { role: 'user', content },
        runtimeContext,
      ],
    })

    expect(plan.kind).toBe('message')
    expect(plan.finishReason).toBe('stop')
    expect(plan.toolCalls).toBeUndefined()
    expect(plan.content).toContain('DeepSeek Harness Prism — Local Simulation Showcase')
    expect(plan.content).toContain('pnpm run dev:mock')
  })

  it.each([
    { format: 'string', content: skillCatalog },
    { format: 'text parts', content: [{ type: 'text', text: skillCatalog }] },
  ])('routes the showcase past the captured trailing skill catalog in $format content', ({ content }) => {
    const plan = planInteractiveChatResponse({
      tools: ['glob', 'write', 'edit', 'read', 'web_search', 'skill'].map(name => ({ type: 'function', function: { name } })),
      messages: [
        { role: 'system', content: 'You are an AI coding assistant.' },
        { role: 'user', content: 'Showcase markdown, tables, alerts, and long TypeScript code' },
        { role: 'user', content: workspaceInstructions },
        runtimeContext,
        { role: 'user', content },
      ],
    })

    expect(plan.kind).toBe('message')
    expect(plan.toolCalls).toBeUndefined()
    expect(plan.content).toContain('pnpm run dev:mock')
  })

  it.each([
    { format: 'replacement', content: replacementSkillCatalog },
    { format: 'empty replacement', content: emptySkillCatalog },
  ])('summarizes completed tools through a trailing $format skill catalog', ({ content }) => {
    const plan = planInteractiveChatResponse({
      tools: ['glob', 'write', 'skill'].map(name => ({ type: 'function', function: { name } })),
      messages: [
        { role: 'user', content: 'List workspace files using glob' },
        { role: 'user', content: skillCatalog },
        { role: 'assistant', content: null, tool_calls: [{ id: 'mock-call-glob-1' }] },
        { role: 'tool', tool_call_id: 'mock-call-glob-1', content: 'src/demo.ts' },
        runtimeContext,
        { role: 'user', content },
      ],
    })

    expect(plan.kind).toBe('message')
    expect(plan.toolCalls).toBeUndefined()
    expect(plan.content).toContain('Tool Execution Summary')
    expect(plan.content).toContain('Completed 1 local tool call(s)')
    expect(plan.content).toContain('src/demo.ts')
  })

  it('summarizes completed tools through injected workspace instruction updates', () => {
    const plan = planInteractiveChatResponse({
      tools: ['glob', 'write'].map(name => ({ type: 'function', function: { name } })),
      messages: [
        { role: 'user', content: 'List workspace files using glob' },
        { role: 'user', content: workspaceInstructions },
        { role: 'assistant', content: null, tool_calls: [{ id: 'mock-call-glob-1' }, { id: 'mock-call-write-1' }] },
        { role: 'tool', tool_call_id: 'mock-call-glob-1', content: 'package.json\nsrc/demo.ts' },
        { role: 'tool', tool_call_id: 'mock-call-write-1', content: 'Created src/mock-note.ts' },
        { role: 'user', content: [{ type: 'text', text: updatedWorkspaceInstructions }] },
        runtimeContext,
      ],
    })

    expect(plan.kind).toBe('message')
    expect(plan.toolCalls).toBeUndefined()
    expect(plan.content).toContain('Tool Execution Summary')
    expect(plan.content).toContain('Completed 2 local tool call(s)')
    expect(plan.content).toContain('src/demo.ts')
    expect(plan.content).toContain('Created src/mock-note.ts')
  })

  it.each([
    'Please write a note explaining <system-reminder> and workspace instructions.',
    '<system-reminder>\nPlease write a workspace note.\n</system-reminder>',
    '<system-reminder>\nInstructions from: AGENTS.md\n\nPlease write a note.\n</system-reminder>',
    `Explain this example and write a note:\n${workspaceInstructions}`,
    `${workspaceInstructions}\nPlease write a note.`,
    '<system-reminder>\n<available_skills>\nPlease write a note about available skills.\n</available_skills>\n</system-reminder>',
    skillCatalog.replace('<available_skills>', 'Please write a note about the following catalog:'),
    `Explain this example and write a note:\n${skillCatalog}`,
    `${skillCatalog}\nPlease write a note.`,
  ])('keeps a human request containing system-reminder text: %s', (content) => {
    const plan = planInteractiveChatResponse({
      tools: [{ type: 'function', function: { name: 'write' } }],
      messages: [
        { role: 'user', content: 'Showcase markdown' },
        { role: 'user', content },
      ],
    })

    expect(plan.kind).toBe('tool_calls')
    expect(plan.toolCalls?.map(call => call.name)).toEqual(['write'])
  })

  it('simulates write and edit tool calls while keeping glob-only requests single-tool', () => {
    const writeCall = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [{ type: 'function', function: { name: 'write' } }],
      messages: [{ role: 'user', content: 'Create file src/mock-note.ts with write' }],
    })
    expect(writeCall.kind).toBe('tool_calls')
    expect(writeCall.toolCalls?.[0]?.name).toBe('write')

    const editBeforeRead = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [
        { type: 'function', function: { name: 'edit' } },
        { type: 'function', function: { name: 'write' } },
      ],
      messages: [{ role: 'user', content: 'Edit workspace note' }],
    })
    expect(editBeforeRead.kind).toBe('tool_calls')
    expect(editBeforeRead.toolCalls?.[0]?.name).toBe('write')

    const editAfterRead = planInteractiveChatResponse({
      model: 'deepseek-v4-flash',
      tools: [
        { type: 'function', function: { name: 'edit' } },
        { type: 'function', function: { name: 'write' } },
      ],
      messages: [
        { role: 'user', content: 'Read src/demo.ts' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'mock-call-read-1' }] },
        { role: 'tool', name: 'read', tool_call_id: 'mock-call-read-1', content: 'readonly palette' },
        { role: 'user', content: 'Edit src/demo.ts' },
      ],
    })
    expect(editAfterRead.kind).toBe('tool_calls')
    expect(editAfterRead.toolCalls?.[0]?.name).toBe('edit')
  })

  it('builds Anthropic search responses accepted by web-search-deepseek mapAnthropicResponse', () => {
    const payload = buildInteractiveSearchResponse({
      model: 'deepseek-v4-flash',
      messages: [{
        role: 'user',
        content: [{ type: 'text', text: 'Perform a web search for the query: DeepSeek V4' }],
      }],
    })
    const mapped = mapAnthropicResponse(payload)
    expect(mapped.truncated).toBe(false)
    expect(mapped.sources.length).toBeGreaterThanOrEqual(3)
    expect(mapped.sources[0]?.title).toContain('DeepSeek V4')
    expect(mapped.sources[0]?.snippet).toContain('127.0.0.1')
  })
})

describe('interactive mock HTTP/SSE server', () => {
  it('streams interactive reasoning, content, tool_calls, and serves /anthropic/v1/messages while keeping unknown routes 404', async () => {
    const server = await startInteractive()

    const chatRes = await fetch(`${server.baseURL}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'deepseek-v4-pro',
        thinking: { type: 'enabled' },
        reasoning_effort: 'high',
        tools: [{ type: 'function', function: { name: 'write' } }],
        messages: [
          { role: 'user', content: 'Showcase markdown demo' },
          { role: 'user', content: workspaceInstructions },
          runtimeContext,
          { role: 'user', content: skillCatalog },
        ],
      }),
    })
    expect(chatRes.status).toBe(200)
    const chunks = parseSseChunks(await chatRes.text()) as Array<{
      choices?: Array<{ delta?: { reasoning_content?: string; content?: string }; finish_reason?: string | null }>
      usage?: { prompt_tokens: number; prompt_cache_hit_tokens: number; completion_tokens_details?: { reasoning_tokens: number } }
    }>
    const reasoning = chunks.map(c => c.choices?.[0]?.delta?.reasoning_content ?? '').join('')
    const text = chunks.map(c => c.choices?.[0]?.delta?.content ?? '').join('')
    const terminal = chunks.at(-1)
    expect(reasoning).toContain('deepseek-v4-pro')
    expect(text).toContain('**deepseek-v4-pro (active)**')
    expect(terminal?.choices?.[0]?.finish_reason).toBe('stop')
    expect(terminal?.usage?.completion_tokens_details?.reasoning_tokens).toBeGreaterThan(0)

    const toolRes = await fetch(`${server.baseURL}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'deepseek-v4-flash',
        tools: [{ type: 'function', function: { name: 'glob' } }],
        messages: [{ role: 'user', content: 'List workspace files using glob' }],
      }),
    })
    const toolChunks = parseSseChunks(await toolRes.text()) as Array<{
      choices?: Array<{
        delta?: { tool_calls?: Array<{ function?: { name?: string; arguments?: string } }> }
        finish_reason?: string | null
      }>
    }>
    const calledName = toolChunks
      .flatMap(c => c.choices ?? [])
      .flatMap(ch => ch.delta?.tool_calls ?? [])
      .find(tc => tc.function?.name !== undefined)?.function?.name
    expect(calledName).toBe('glob')
    expect(toolChunks.at(-1)?.choices?.[0]?.finish_reason).toBe('tool_calls')

    const searchRes = await fetch(`${server.baseURL}/anthropic/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': 'sk-mock-local-deepseek-harness' },
      body: JSON.stringify({
        model: 'deepseek-v4-flash',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Perform a web search for the query: Obsidian Prism' }] }],
      }),
    })
    expect(searchRes.status).toBe(200)
    const searchPayload = await searchRes.json() as InteractiveAnthropicSearchResponse
    const mappedSearch = mapAnthropicResponse(searchPayload)
    expect(mappedSearch.sources.length).toBeGreaterThanOrEqual(3)

    const notFound = await fetch(`${server.baseURL}/v1/unknown`, { method: 'POST', body: '{}' })
    expect(notFound.status).toBe(404)
  })

  it('supports enableAnthropicSearch alongside scripted chat behaviors and enforces apiKey when configured', async () => {
    const server = await startMockLlmServer({
      sequence: ['success'],
      apiKey: 'secret-key',
      enableAnthropicSearch: true,
    })
    running.push(server)

    const unauth = await fetch(`${server.baseURL}/anthropic/v1/messages`, {
      method: 'POST',
      body: '{}',
    })
    expect(unauth.status).toBe(401)

    const badJson = await fetch(`${server.baseURL}/anthropic/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': 'secret-key' },
      body: '{bad',
    })
    expect(badJson.status).toBe(400)

    const ok = await fetch(`${server.baseURL}/anthropic/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': 'secret-key', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Prism' }] }),
    })
    expect(ok.status).toBe(200)
  })
})
