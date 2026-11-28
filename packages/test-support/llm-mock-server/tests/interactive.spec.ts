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
        messages: [{ role: 'user', content: 'Showcase markdown demo' }],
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
