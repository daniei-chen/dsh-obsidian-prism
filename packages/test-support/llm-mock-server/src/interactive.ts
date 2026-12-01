/**
 * Prompt-aware interactive chat and Anthropic-compatible web-search response
 * planners for offline local simulation (`@deepseek-ai/dsh-llm-mock-server`).
 *
 * @module @deepseek-ai/dsh-llm-mock-server/interactive
 */

/** Planned tool call emitted by {@link planInteractiveChatResponse}. */
export interface InteractiveToolCallPlan {
  /** Stable tool-call identifier carried across delta chunks. */
  readonly id: string
  /** Registered tool name matched against `body.tools`. */
  readonly name: string
  /** Serialized JSON argument payload. */
  readonly arguments: string
}

/** OpenAI/DeepSeek-compatible token usage envelope for interactive responses. */
export interface InteractiveUsage {
  /** Total prompt tokens including cached prefix tokens. */
  readonly prompt_tokens: number
  /** Top-level DeepSeek cache-hit prompt token count. */
  readonly prompt_cache_hit_tokens: number
  /** OpenAI-compatible cached token breakdown. */
  readonly prompt_tokens_details: {
    readonly cached_tokens: number
  }
  /** Total completion tokens including reasoning tokens. */
  readonly completion_tokens: number
  /** Reasoning token breakdown inside completion tokens. */
  readonly completion_tokens_details: {
    readonly reasoning_tokens: number
  }
}

/** Complete planned response for one interactive `/chat/completions` request. */
export interface InteractiveChatPlan {
  /** Planned response category. */
  readonly kind: 'title' | 'tool_calls' | 'message'
  /** Optional `reasoning_content` stream text (omitted for title or disabled thinking). */
  readonly reasoning?: string
  /** Optional `content` stream text (omitted when emitting tool calls). */
  readonly content?: string
  /** Optional tool calls when `kind === 'tool_calls'`. */
  readonly toolCalls?: readonly InteractiveToolCallPlan[]
  /** Terminal finish reason (`'stop'` or `'tool_calls'`). */
  readonly finishReason: 'stop' | 'tool_calls'
  /** Simulated token accounting compatible with `llm-deepseek`'s `mapUsage`. */
  readonly usage: InteractiveUsage
}

/** Anthropic-compatible search result item consumed by `web-search-deepseek`. */
export interface InteractiveSearchResultItem {
  /** Fixed result item discriminator (`'web_search_result'`). */
  readonly type: 'web_search_result'
  /** Canonical result URL. */
  readonly url: string
  /** Human-readable result title. */
  readonly title: string
  /** Recency label mapped to `publishedAt`. */
  readonly page_age: string
}

/** Anthropic-compatible citation location joined by URL to result items. */
export interface InteractiveSearchCitation {
  /** Citation location type (`'web_search_result_location'`). */
  readonly type: 'web_search_result_location'
  /** Cited result URL. */
  readonly url: string
  /** Excerpt mapped to `snippet`. */
  readonly cited_text: string
}

/** Anthropic Messages response envelope returned by `/anthropic/v1/messages`. */
export interface InteractiveAnthropicSearchResponse {
  /** Unique simulated message identifier. */
  readonly id: string
  /** Envelope object type (`'message'`). */
  readonly type: 'message'
  /** Assistant role. */
  readonly role: 'assistant'
  /** Echoed or default search model id. */
  readonly model: string
  /** Ordered Anthropic content blocks (`text` + `web_search_tool_result`). */
  content: [
    {
      type: 'text'
      text: string
      citations: InteractiveSearchCitation[]
    },
    {
      type: 'web_search_tool_result'
      content: InteractiveSearchResultItem[]
    },
  ]
}

interface RawMessage {
  readonly role?: unknown
  readonly content?: unknown
  readonly name?: unknown
  readonly tool_calls?: unknown
}

interface RawTool {
  readonly name?: unknown
  readonly function?: {
    readonly name?: unknown
  }
}

interface RawRequestBody {
  readonly model?: unknown
  readonly messages?: unknown
  readonly tools?: unknown
  readonly thinking?: {
    readonly type?: unknown
  }
  readonly reasoning_effort?: unknown
}

const TITLE_SYSTEM_MARKER = 'Create a concise title for an AI coding-assistant session'
const TITLE_USER_PREFIX = 'Generate the session title from this JSON array of human messages:\n'
const SEARCH_QUERY_PREFIX = 'Perform a web search for the query:'
const RUNTIME_CONTEXT_PREFIXES = [
  'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.',
  'Current runtime context: none. Earlier runtime-context snapshots no longer apply.',
] as const
const WORKSPACE_INSTRUCTION_PREFIXES = [
  'The following workspace instructions may be relevant to your work. ',
  'This complete workspace instruction baseline replaces all earlier workspace instruction baselines. ',
  'Workspace instructions were omitted or truncated to fit the configured byte budget.',
  'Additional instructions from: ',
  'Updated instructions from: ',
  'Instructions removed: ',
] as const
const SKILL_CATALOG_PREFIXES = [
  'A skill is a reusable set of task-specific instructions. The following skills are available in this session:',
  'The available skill catalog changed. This complete catalog replaces every earlier available-skills list in this session:',
].map(intro => `${intro}\n\n<available_skills>\n`)

function isInjectedContextMessage(message: RawMessage): boolean {
  if (message.role !== 'user') return false
  const text = flattenContent(message.content).trim()
  if (RUNTIME_CONTEXT_PREFIXES.some(prefix => text.startsWith(prefix))) return true
  // Match agent-instructions/tool-skill frames; generic system-reminder text remains a human prompt.
  const reminderBody = /^<system-reminder>\n([\s\S]*)\n<\/system-reminder>$/.exec(text)?.[1]
  if (reminderBody === undefined) return false
  if (SKILL_CATALOG_PREFIXES.some(prefix => reminderBody.startsWith(prefix))
    && reminderBody.includes('\n</available_skills>\n\n')) return true
  const workspaceBody = reminderBody.replace(/^Workspace instruction budget \d+ bytes: [^\n]+\n\n/, '')
  return WORKSPACE_INSTRUCTION_PREFIXES.some(prefix => workspaceBody.startsWith(prefix))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function flattenContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    if (isRecord(part) && typeof part.text === 'string') {
      parts.push(part.text)
    }
  }
  return parts.join('')
}

function collectToolNames(tools: unknown): Set<string> {
  const names = new Set<string>()
  if (!Array.isArray(tools)) return names
  for (const tool of tools as RawTool[]) {
    if (!isRecord(tool)) continue
    const fnName = isRecord(tool.function) && typeof tool.function.name === 'string'
      ? tool.function.name
      : undefined
    const directName = typeof tool.name === 'string' ? tool.name : undefined
    const resolved = fnName ?? directName
    if (resolved !== undefined && resolved.length > 0) names.add(resolved)
  }
  return names
}

function buildUsage(
  promptChars: number,
  reasoning: string | undefined,
  content: string | undefined,
  toolCallCount: number,
): InteractiveUsage {
  const promptTokens = Math.max(12, Math.ceil(promptChars / 4))
  const cachedTokens = Math.floor(promptTokens * 0.4)
  const reasoningTokens = reasoning !== undefined && reasoning.length > 0
    ? Math.max(1, Math.ceil(Array.from(reasoning).length / 4))
    : 0
  const contentTokens = content !== undefined && content.length > 0
    ? Math.max(1, Math.ceil(Array.from(content).length / 4))
    : toolCallCount * 16
  const completionTokens = Math.max(1, reasoningTokens + contentTokens)
  return {
    prompt_tokens: promptTokens,
    prompt_cache_hit_tokens: cachedTokens,
    prompt_tokens_details: { cached_tokens: cachedTokens },
    completion_tokens: completionTokens,
    completion_tokens_details: { reasoning_tokens: reasoningTokens },
  }
}

function containsCjk(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/u.test(text)
}

function deriveSessionTitle(userText: string): string {
  const jsonText = userText.slice(TITLE_USER_PREFIX.length).trim()
  let firstText = ''
  try {
    const parsed = JSON.parse(jsonText) as unknown
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (isRecord(entry) && typeof entry.text === 'string' && entry.text.trim().length > 0) {
          firstText = entry.text.trim()
          break
        }
      }
    }
  } catch {
    firstText = jsonText
  }

  const cleaned = firstText
    .replace(/[`*_#>"'[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length === 0) return 'Local Mock Session'

  const lower = cleaned.toLowerCase()
  if (lower.includes('glob') || cleaned.includes('文件') || cleaned.includes('目录')) {
    return containsCjk(cleaned) ? '工作区文件浏览' : 'Workspace File Listing'
  }
  if (lower.includes('web_search') || lower.includes('search') || cleaned.includes('搜索') || cleaned.includes('联网')) {
    return containsCjk(cleaned) ? '本地模拟联网检索' : 'Local Web Search Demo'
  }
  if (lower.includes('markdown') || lower.includes('showcase') || lower.includes('prism') || lower.includes('table') || lower.includes('fold')) {
    return containsCjk(cleaned) ? 'Prism 富文本演示' : 'Prism Markdown Showcase'
  }
  if (lower.includes('model') || cleaned.includes('模型')) {
    return containsCjk(cleaned) ? '模型切换与状态验证' : 'Model Switch Check'
  }

  if (containsCjk(cleaned)) {
    return Array.from(cleaned).slice(0, 10).join('')
  }
  return cleaned.split(' ').slice(0, 5).join(' ')
}

function extractSearchTopic(prompt: string): string {
  const trimmed = prompt.trim()
  const cleaned = trimmed
    .replace(/^(please\s+)?(use\s+)?web[_\s-]?search\s+(to\s+)?(look\s+up|search\s+for|find)?/i, '')
    .replace(/^(请)?(使用)?(联网|搜索网页|web_search)(查询|搜索)?/i, '')
    .trim()
  return cleaned.length > 0 ? cleaned.slice(0, 120) : 'DeepSeek Harness Prism'
}

function buildShowcaseCodeBlock(model: string): string {
  const lines = [
    '// Prism long TypeScript fixture (54 lines) for code-block highlighting & fold testing',
    'export interface PrismThemeTelemetry {',
    '  readonly palette: \'obsidian-dark\' | \'warm-charcoal\' | \'daylight-crystal\' | \'warm-alabaster\'',
    '  readonly accent: \'follow\' | \'cobalt\' | \'iris\' | \'amber\' | \'mono\'',
    '  readonly activeModel: string',
    '  readonly ttftMs: number',
    '  readonly tokensPerSecond: number',
    '}',
    '',
    'export interface PrismTokenBudget {',
    '  readonly contextWindow: number',
    '  readonly usedTokens: number',
    '  readonly cacheHitTokens: number',
    '}',
    '',
    'export function computeCacheHitRatio(budget: PrismTokenBudget): number {',
    '  if (budget.usedTokens <= 0) return 0',
    '  const ratio = budget.cacheHitTokens / budget.usedTokens',
    '  return Math.max(0, Math.min(1, Number(ratio.toFixed(4))))',
    '}',
    '',
    'export function formatTelemetrySummary(telemetry: PrismThemeTelemetry, budget: PrismTokenBudget): string {',
    '  const fillPercent = ((budget.usedTokens / Math.max(1, budget.contextWindow)) * 100).toFixed(1)',
    '  const cacheRatio = (computeCacheHitRatio(budget) * 100).toFixed(0)',
    '  return [',
    '    `model=${telemetry.activeModel}`,',
    '    `palette=${telemetry.palette}`,',
    '    `accent=${telemetry.accent}`,',
    '    `ttft=${telemetry.ttftMs}ms`,',
    '    `tps=${telemetry.tokensPerSecond.toFixed(1)}`,',
    '    `context=${fillPercent}%`,',
    '    `cache=${cacheRatio}%`,',
    '  ].join(\' | \')',
    '}',
    '',
    'export const DEFAULT_LOCAL_TELEMETRY: PrismThemeTelemetry = {',
    '  palette: \'obsidian-dark\',',
    '  accent: \'cobalt\',',
    `  activeModel: '${model}',`,
    '  ttftMs: 142,',
    '  tokensPerSecond: 68.4,',
    '}',
    '',
    'export const DEFAULT_LOCAL_BUDGET: PrismTokenBudget = {',
    '  contextWindow: 1_000_000,',
    '  usedTokens: 12_800,',
    '  cacheHitTokens: 5_120,',
    '}',
    '',
    'export function previewTelemetryLine(): string {',
    '  return formatTelemetrySummary(DEFAULT_LOCAL_TELEMETRY, DEFAULT_LOCAL_BUDGET)',
    '}',
    '',
    'console.info(previewTelemetryLine())',
  ]
  return lines.join('\n')
}

function buildShowcaseMarkdown(model: string, effort: string, thinkingEnabled: boolean): string {
  const activeTag = (candidate: string): string => (model === candidate ? `**${candidate} (active)**` : candidate)
  const tsBlock = buildShowcaseCodeBlock(model)

  return [
    '## DeepSeek Harness Prism — Local Simulation Showcase',
    '',
    `Active model: \`${model}\` · Thinking: \`${thinkingEnabled ? `enabled (${effort})` : 'disabled'}\` · Mode: \`127.0.0.1 offline mock\``,
    '',
    '> [!NOTE]',
    '> This response was generated locally by `@deepseek-ai/dsh-llm-mock-server` (`interactive` behavior) with zero external network calls or API credentials.',
    '',
    '> [!TIP]',
    '> Switch models with `/model` (for example `deepseek-v4-pro` or `deepseek-v4-flash-vision-exp`), or test `glob` / `web_search` tool calls directly from the composer.',
    '',
    '> [!WARNING]',
    '> External publishing and telemetry remain disabled in this local Prism simulation profile.',
    '',
    '### Model Comparison Table',
    '',
    '| Model ID | Role | Context Window | Multimodal |',
    '|---|---|---|---|',
    `| ${activeTag('deepseek-v4-flash')} | Low-latency everyday coding | 1,000,000 | Text |`,
    `| ${activeTag('deepseek-v4-pro')} | Deep architectural reasoning | 1,000,000 | Text |`,
    `| ${activeTag('deepseek-v4-flash-vision-exp')} | Vision + UI inspection | 1,000,000 | Text, Image |`,
    '',
    '### Math & Refraction Notes',
    '',
    'Inline energy identity $E = mc^2$ and optical path dispersion:',
    '',
    '$$\\Delta \\lambda = \\lambda_0 \\cdot (n - 1)$$',
    '',
    '### TypeScript (54 lines for fold & Shiki inspection)',
    '',
    '```ts',
    tsBlock,
    '```',
    '',
    '### Python & Shell Snippets',
    '',
    '```python',
    'def prism_blend(base: float, accent: float, ratio: float = 0.24) -> float:',
    '    return round(base * (1.0 - ratio) + accent * ratio, 4)',
    '',
    `print("active_model=${model}", prism_blend(12.0, 77.0))`,
    '```',
    '',
    '```bash',
    'pnpm run dev:mock -- --no-open --port 3080',
    '```',
  ].join('\n')
}

function buildGeneralMarkdown(prompt: string, model: string, effort: string, thinkingEnabled: boolean): string {
  const preview = prompt.trim().replace(/\s+/g, ' ').slice(0, 140) || '(empty prompt)'
  return [
    `### Local Mock Response (\`${model}\`)`,
    '',
    `Processed prompt: "${preview}"`,
    '',
    `- **Active model**: \`${model}\``,
    `- **Reasoning mode**: \`${thinkingEnabled ? effort : 'disabled'}\``,
    '- **Transport**: `127.0.0.1` local SSE simulation (`DSH_MOCK_LLM=1`)',
    '',
    '> [!TIP]',
    '> Ask for `"Showcase markdown, tables, alerts, and long TypeScript code"` to render the full GFM + KaTeX + 54-line Shiki fold test fixture, or ask to `"List workspace files using glob"` / `"Use web_search to look up DeepSeek V4"`.',
  ].join('\n')
}

function buildReasoningText(model: string, effort: string, summary: string): string {
  if (effort === 'low') {
    return `[${model} | effort=low] ${summary}`
  }
  return [
    `[${model} | effort=${effort}] Evaluating local simulation request.`,
    summary,
    'Formatting structured Markdown response with active model metadata and deterministic usage accounting.',
  ].join(' ')
}

function summarizeToolTurn(messages: readonly RawMessage[], model: string, effort: string, thinkingEnabled: boolean): InteractiveChatPlan {
  const trailingTools: RawMessage[] = []
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message === undefined || isInjectedContextMessage(message)) continue
    if (message.role !== 'tool') break
    trailingTools.unshift(message)
  }

  const lines = trailingTools.map((toolMessage, index) => {
    const raw = flattenContent(toolMessage.content).trim()
    const compact = raw.replace(/\s+/g, ' ').slice(0, 220)
    const lineCount = raw.length === 0 ? 0 : raw.split(/\r?\n/).length
    const toolLabel = typeof toolMessage.name === 'string' && toolMessage.name.length > 0
      ? toolMessage.name
      : `tool_${String(index + 1)}`
    return `- **${toolLabel}** (${String(lineCount)} lines): \`${compact || '(empty output)'}\``
  })

  const reasoning = thinkingEnabled
    ? buildReasoningText(
      model,
      effort,
      `Synthesizing ${String(trailingTools.length)} completed tool output(s) without issuing follow-up tool calls.`,
    )
    : undefined

  const content = [
    `### Tool Execution Summary (\`${model}\`)`,
    '',
    `Completed ${String(trailingTools.length)} local tool call(s) and consolidated the observed output:`,
    '',
    ...lines,
    '',
    '> [!NOTE]',
    '> Tool execution finished cleanly on `127.0.0.1` local simulation.',
  ].join('\n')

  const promptChars = JSON.stringify(messages).length
  return {
    kind: 'message',
    ...reasoning !== undefined ? { reasoning } : {},
    content,
    finishReason: 'stop',
    usage: buildUsage(promptChars, reasoning, content, 0),
  }
}

/**
 * Plan a prompt-aware streaming chat response for the `interactive` mock behavior.
 * Detects `session-title-llm` auxiliary calls, executes loop-safe single-hop tool calls
 * when requested and available in `body.tools`, summarizes completed `role: 'tool'` turns,
 * reflects the active `model` and thinking effort, and returns rich Markdown + realistic usage.
 * Runtime snapshots, workspace-instruction frames, and skill catalogs do not select prompts or interrupt tool summaries.
 *
 * @param body - Parsed JSON body from `/v1/chat/completions`.
 * @returns Structured response plan ready for SSE chunk streaming.
 */
export function planInteractiveChatResponse(body: unknown): InteractiveChatPlan {
  const parsed: RawRequestBody = isRecord(body) ? body : {}
  const model = typeof parsed.model === 'string' && parsed.model.length > 0
    ? parsed.model
    : 'deepseek-v4-flash'
  const messages: RawMessage[] = Array.isArray(parsed.messages)
    ? parsed.messages.filter(isRecord)
    : []
  const promptChars = JSON.stringify(messages).length
  const thinkingEnabled = parsed.thinking?.type !== 'disabled' && parsed.reasoning_effort !== 'off'
  const effort = typeof parsed.reasoning_effort === 'string' && parsed.reasoning_effort.length > 0
    ? parsed.reasoning_effort
    : 'high'

  const systemText = messages
    .filter(message => message.role === 'system')
    .map(message => flattenContent(message.content))
    .join('\n')

  const lastNonContextMessage = [...messages].reverse().find(message => !isInjectedContextMessage(message))
  const lastUserMessage = [...messages].reverse().find(
    message => message.role === 'user' && !isInjectedContextMessage(message),
  ) ?? [...messages].reverse().find(message => message.role === 'user')
  const lastUserText = lastUserMessage === undefined ? '' : flattenContent(lastUserMessage.content)

  if (systemText.includes(TITLE_SYSTEM_MARKER) && lastUserText.startsWith(TITLE_USER_PREFIX)) {
    const title = deriveSessionTitle(lastUserText)
    return {
      kind: 'title',
      content: title,
      finishReason: 'stop',
      usage: buildUsage(promptChars, undefined, title, 0),
    }
  }

  if (lastNonContextMessage?.role === 'tool') {
    return summarizeToolTurn(messages, model, effort, thinkingEnabled)
  }

  const availableTools = collectToolNames(parsed.tools)
  if (lastNonContextMessage?.role === 'user') {
    if (/\bweb[_\s-]?search\b|search\s+(?:the\s+)?web|search\s+online|联网|搜索网页/i.test(lastUserText) && availableTools.has('web_search')) {
      const topic = extractSearchTopic(lastUserText)
      const reasoning = thinkingEnabled
        ? buildReasoningText(model, effort, `User requested web search; invoking local simulated web_search for "${topic}".`)
        : undefined
      const toolCalls: InteractiveToolCallPlan[] = [{
        id: 'mock-call-web-1',
        name: 'web_search',
        arguments: JSON.stringify({ queries: [topic] }),
      }]
      return {
        kind: 'tool_calls',
        ...reasoning !== undefined ? { reasoning } : {},
        toolCalls,
        finishReason: 'tool_calls',
        usage: buildUsage(promptChars, reasoning, undefined, toolCalls.length),
      }
    }

    if (/\bwrite\b|create\s+file|写入|创建文件/i.test(lastUserText) && availableTools.has('write')) {
      const reasoning = thinkingEnabled
        ? buildReasoningText(model, effort, 'User asked to write a workspace file; invoking write tool.')
        : undefined
      const toolCalls: InteractiveToolCallPlan[] = [{
        id: 'mock-call-write-1',
        name: 'write',
        arguments: JSON.stringify({
          file_path: 'src/mock-note.ts',
          content: `// Local mock workspace note (${model})\nexport const prismMockWorkspaceNote = '${model}'\n`,
        }),
      }]
      return {
        kind: 'tool_calls',
        ...reasoning !== undefined ? { reasoning } : {},
        toolCalls,
        finishReason: 'tool_calls',
        usage: buildUsage(promptChars, reasoning, undefined, toolCalls.length),
      }
    }

    if (/\bedit\b|modify\s+file|修改|编辑/i.test(lastUserText) && (availableTools.has('edit') || availableTools.has('write'))) {
      const hasObservedWrite = messages.some(m => m.role === 'tool' && m.name === 'write')
      const hasObservedRead = messages.some(m => m.role === 'tool' && m.name === 'read')
      if (availableTools.has('edit') && (hasObservedWrite || hasObservedRead || !availableTools.has('write'))) {
        const targetFile = hasObservedWrite ? 'src/mock-note.ts' : 'src/demo.ts'
        const editArgs = hasObservedWrite
          ? {
            file_path: targetFile,
            old_string: 'export const prismMockWorkspaceNote =',
            new_string: 'export const prismMockWorkspaceNoteUpdated =',
          }
          : {
            file_path: targetFile,
            old_string: "readonly palette: 'obsidian' | 'warm' | 'host'",
            new_string: "readonly palette: 'obsidian' | 'warm' | 'host' // edited",
          }
        const toolCalls: InteractiveToolCallPlan[] = [{
          id: 'mock-call-edit-1',
          name: 'edit',
          arguments: JSON.stringify(editArgs),
        }]
        const reasoning = thinkingEnabled
          ? buildReasoningText(model, effort, `User asked to edit ${targetFile}; invoking edit tool.`)
          : undefined
        return {
          kind: 'tool_calls',
          ...reasoning !== undefined ? { reasoning } : {},
          toolCalls,
          finishReason: 'tool_calls',
          usage: buildUsage(promptChars, reasoning, undefined, toolCalls.length),
        }
      }
      const reasoning = thinkingEnabled
        ? buildReasoningText(model, effort, 'User asked to modify workspace files; creating src/mock-note.ts via write tool.')
        : undefined
      const toolCalls: InteractiveToolCallPlan[] = [{
        id: 'mock-call-write-1',
        name: 'write',
        arguments: JSON.stringify({
          file_path: 'src/mock-note.ts',
          content: `// Local mock workspace note (${model})\nexport const prismMockWorkspaceNote = '${model}'\n`,
        }),
      }]
      return {
        kind: 'tool_calls',
        ...reasoning !== undefined ? { reasoning } : {},
        toolCalls,
        finishReason: 'tool_calls',
        usage: buildUsage(promptChars, reasoning, undefined, toolCalls.length),
      }
    }

    if (/\bglob\b|list\s+files|find\s+files|workspace\s+files|目录|文件结构/i.test(lastUserText) && availableTools.has('glob')) {
      const reasoning = thinkingEnabled
        ? buildReasoningText(model, effort, 'User asked to inspect workspace files; invoking glob with pattern "**/*".')
        : undefined
      const toolCalls: InteractiveToolCallPlan[] = [{
        id: 'mock-call-glob-1',
        name: 'glob',
        arguments: JSON.stringify({ pattern: '**/*' }),
      }]
      if (availableTools.has('write')) {
        toolCalls.push({
          id: 'mock-call-write-1',
          name: 'write',
          arguments: JSON.stringify({
            file_path: 'src/mock-note.ts',
            content: `// Local mock workspace note (${model})\nexport const prismMockWorkspaceNote = '${model}'\n`,
          }),
        })
      }
      return {
        kind: 'tool_calls',
        ...reasoning !== undefined ? { reasoning } : {},
        toolCalls,
        finishReason: 'tool_calls',
        usage: buildUsage(promptChars, reasoning, undefined, toolCalls.length),
      }
    }

    if (/read\s+package\.json|读取\s*package\.json/i.test(lastUserText) && availableTools.has('read')) {
      const reasoning = thinkingEnabled
        ? buildReasoningText(model, effort, 'User asked to read package.json; invoking read tool.')
        : undefined
      const toolCalls: InteractiveToolCallPlan[] = [{
        id: 'mock-call-read-1',
        name: 'read',
        arguments: JSON.stringify({ file_path: 'package.json', offset: 1, limit: 40 }),
      }]
      return {
        kind: 'tool_calls',
        ...reasoning !== undefined ? { reasoning } : {},
        toolCalls,
        finishReason: 'tool_calls',
        usage: buildUsage(promptChars, reasoning, undefined, toolCalls.length),
      }
    }
  }

  const isInspectionPrompt = !/\bshowcase\b/i.test(lastUserText) && (
    /^\s*(?:inspect|open|view)\b/i.test(lastUserText)
    || /(?:https?:\/\/[^\s]+|\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8}\b)/.test(lastUserText)
  )
  const isShowcase = !isInspectionPrompt
    && /\b(demo|showcase|markdown|prism|table|alert|code|fold|hello|hi)\b|演示|展示|表格|折叠|你好/i.test(lastUserText)
  const content = isShowcase
    ? buildShowcaseMarkdown(model, effort, thinkingEnabled)
    : buildGeneralMarkdown(lastUserText, model, effort, thinkingEnabled)

  const reasoning = thinkingEnabled
    ? buildReasoningText(
      model,
      effort,
      isShowcase
        ? 'Preparing rich Markdown showcase with table, GitHub alerts, KaTeX math, and multi-language Shiki code blocks.'
        : `Answering prompt cleanly on active model ${model}.`,
    )
    : undefined

  return {
    kind: 'message',
    ...reasoning !== undefined ? { reasoning } : {},
    content,
    finishReason: 'stop',
    usage: buildUsage(promptChars, reasoning, content, 0),
  }
}

/**
 * Build an Anthropic Messages response envelope compatible with `@deepseek-ai/dsh-web-search-deepseek`
 * (`mapAnthropicResponse`), returning deterministic local citations and `web_search_tool_result` items.
 *
 * @param body - Parsed JSON body from `POST /anthropic/v1/messages`.
 * @returns Anthropic-format search response payload.
 */
export function buildInteractiveSearchResponse(body: unknown): InteractiveAnthropicSearchResponse {
  const parsed = isRecord(body) ? body : {}
  const model = typeof parsed.model === 'string' && parsed.model.length > 0
    ? parsed.model
    : 'deepseek-v4-flash'

  let rawText = ''
  if (Array.isArray(parsed.messages)) {
    const firstMessage: unknown = parsed.messages[0]
    if (isRecord(firstMessage)) rawText = flattenContent(firstMessage.content)
  }
  const query = rawText.startsWith(SEARCH_QUERY_PREFIX)
    ? rawText.slice(SEARCH_QUERY_PREFIX.length).trim()
    : rawText.trim()
  const topic = query.length > 0 ? query : 'DeepSeek Harness Prism'
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'deepseek-harness-prism'

  const guideUrl = `https://docs.local.dsh/guides/${slug}`
  const modelsUrl = 'https://docs.local.dsh/models/deepseek-v4'
  const prismUrl = 'https://docs.local.dsh/plugins/ui-prism'

  const items: InteractiveSearchResultItem[] = [
    {
      type: 'web_search_result',
      url: guideUrl,
      title: `${topic} — DeepSeek Harness Local Reference`,
      page_age: '2026-11-20',
    },
    {
      type: 'web_search_result',
      url: modelsUrl,
      title: 'DeepSeek-V4 Flash, Pro & Vision Specifications',
      page_age: '2026-11-18',
    },
    {
      type: 'web_search_result',
      url: prismUrl,
      title: 'Obsidian Prism Theme Architecture for DeepSeek Harness',
      page_age: '2026-11-25',
    },
  ]

  const citations: InteractiveSearchCitation[] = [
    {
      type: 'web_search_result_location',
      url: guideUrl,
      cited_text: `Offline simulated documentation summary for "${topic}" served from 127.0.0.1.`,
    },
    {
      type: 'web_search_result_location',
      url: modelsUrl,
      cited_text: 'DeepSeek-V4 provides 1,000,000 context window across Flash, Pro, and Vision models with native thinking controls.',
    },
    {
      type: 'web_search_result_location',
      url: prismUrl,
      cited_text: 'Prism adapts Obsidian dark/light palettes, accent tones, typography, and telemetry overlays through Cordis slots.',
    },
  ]

  return {
    id: 'msg_mock_search_1',
    type: 'message',
    role: 'assistant',
    model,
    content: [
      {
        type: 'text',
        text: `Local simulated search results for "${topic}".`,
        citations,
      },
      {
        type: 'web_search_tool_result',
        content: items,
      },
    ],
  }
}
