// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Upstream behavior: RMvdesi / Obsidian Prism. Pinned source oracle, 2026-12-12.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { curateChatModelList, detectConversationLang, parseSingleSuggestion } from '../src/theme/host/suggester-service.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const paths = ['vendor/prompt-suggester/suggester-client.js', 'vendor/prompt-suggester/suggester-service.mjs']
const hashes = ['73e993de74dff0e4ce700218a3fba39e469680e783cd909491a4b46216b222e7', 'edc4d5a2e3338f2dcee06b8ea6f61a972152b752c08d8083213d7610ab417aba']
const fixturePresent = paths.every(file => existsSync(resolve(fixture, file)))
const requireFixture = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

function pinned(file: string): Buffer {
  return execFileSync('git', ['show', `${PIN}:${file}`], { cwd: fixture, encoding: null })
}

type UpstreamRuntime = {
  applyConfig: (config: { enabled: boolean; ttlMinutes: number }) => void
  triggerSuggest: () => Promise<{ ok: boolean; reason?: string }>
  acceptCurrentGhost: () => boolean
  destroy: () => void
}
let runtime: UpstreamRuntime | undefined
afterEach(() => {
  runtime?.destroy(); runtime = undefined
  vi.restoreAllMocks(); vi.useRealTimers()
  document.body.replaceChildren(); document.head.replaceChildren()
})

async function upstreamClient() {
  vi.useFakeTimers()
  document.body.innerHTML = '<main data-testid="conversation-view" data-cascade-id="A"><div data-testid="planner-response-text">Finished A</div><div class="surface-composer"><textarea></textarea></div></main>'
  const calls: Array<{ action: string; payload: unknown }> = []
  const win = {
    document, Date, MutationObserver, Event, InputEvent,
    __agPrismSuggesterResolve: undefined as undefined | ((id: number, response: unknown) => void),
    __agPrismSuggestCall: (raw: string) => {
      const request = JSON.parse(raw) as { id: number; action: string; payload: unknown }
      calls.push(request)
      win.__agPrismSuggesterResolve!(request.id, request.action === 'get-config'
        ? { ok: true, config: { enabled: false, ttlMinutes: 1 } }
        : { ok: true, suggestion: 'Verify A' })
    },
  }
  const global = { window: win, setTimeout, clearTimeout }
  runInNewContext(pinned(paths[0]!).toString('utf8'), global)
  const factory = (global as unknown as { __agPrismSuggesterFactory: (env: unknown) => UpstreamRuntime }).__agPrismSuggesterFactory
  runtime = factory({ window: win, document })
  await Promise.resolve(); await Promise.resolve()
  runtime.applyConfig({ enabled: true, ttlMinutes: 1 })
  return { runtime, calls }
}

describe('pinned prompt suggester source and bounded behavior oracle', () => {
  it('requires the fixture when requested by the focused review command', () => {
    if (requireFixture) expect(fixturePresent).toBe(true)
  })

  it.skipIf(!fixturePresent)('validates raw git-show bytes and every continuous evidence segment for both complete files', () => {
    const evidence = JSON.parse(readFileSync(resolve('docs/upstream-evidence/prompt-suggester-runtime-review.json'), 'utf8')) as {
      upstreamCommit: string; completeParity: boolean
      sourceFiles: Array<{ file: string; bytes: number; lines: number; sha256: string
        segments: Array<{ id: string; startLine: number; endLine: number; sha256: string; behavior: string; mapping: string; status: string }> }>
    }
    expect(evidence.upstreamCommit).toBe(PIN)
    expect(evidence.completeParity).toBe(false)
    expect(evidence.sourceFiles.map(file => file.file)).toEqual(paths)
    evidence.sourceFiles.forEach((file, index) => {
      const buffer = pinned(file.file)
      expect(buffer.equals(readFileSync(resolve(fixture, file.file)))).toBe(true)
      expect(sha(buffer)).toBe(hashes[index])
      expect(file.sha256).toBe(hashes[index])
      expect(file.bytes).toBe(buffer.length)
      const lines = buffer.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(file.lines).toBe(lines.length)
      let next = 1
      const ids = new Set<string>()
      for (const segment of file.segments) {
        expect(segment.startLine).toBe(next)
        expect(segment.endLine).toBeGreaterThanOrEqual(next)
        expect(ids.has(segment.id)).toBe(false)
        ids.add(segment.id)
        expect(segment.behavior.length).toBeGreaterThan(10)
        expect(segment.mapping.length).toBeGreaterThan(10)
        expect(segment.status).toBeTruthy()
        expect(segment.sha256).toBe(sha(lines.slice(next - 1, segment.endLine).join('\n')))
        next = segment.endLine + 1
      }
      expect(next).toBe(lines.length + 1)
    })
  })

  it.skipIf(!fixturePresent)('compares admitted host parsing, language and model-list behavior against the pinned service', async () => {
    const upstream = await import(/* @vite-ignore */ pathToFileURL(resolve(fixture, paths[1]!)).href) as {
      parseSingleSuggestion: typeof parseSingleSuggestion
      detectConversationLang: typeof detectConversationLang
      curateChatModelList: typeof curateChatModelList
    }
    for (const raw of ['{"suggestion":"Run focused tests"}', '["Run focused tests"]', 'Suggestion:\n1. Run focused tests',
      '<think class="private">Reasoning</think>\nRun focused tests', 'NOTHING', 'N/A', 'silence']) {
      expect(parseSingleSuggestion(raw)).toBe(upstream.parseSingleSuggestion(raw))
    }
    for (const [text, fallback] of [['Run the tests `これは日本語`', 'en'], ['continue please', 'fr'], ['請檢查這個設定', 'zh-TW']]) {
      const turns = [{ role: 'user' as const, text: text! }]
      expect(detectConversationLang(turns, fallback)).toBe(upstream.detectConversationLang(turns, fallback))
    }
    const models = ['embedding-3', 'gpt-4o', 'gpt-4o-mini', 'deepseek-chat', 'gpt-4o']
    expect(curateChatModelList(models)).toEqual(upstream.curateChatModelList(models))
  })

  it.skipIf(!fixturePresent)('proves upstream admission, composer draft guard and stale-session acceptance checks', async () => {
    const { runtime, calls } = await upstreamClient()
    const input = document.querySelector('textarea')!
    input.value = 'Native draft'
    expect(await runtime.triggerSuggest()).toMatchObject({ ok: false, reason: 'composer-not-empty' })
    input.value = ''
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>')
    expect(await runtime.triggerSuggest()).toMatchObject({ ok: false, reason: 'agent-running' })
    document.querySelector('[role="dialog"]')!.remove()
    expect(await runtime.triggerSuggest()).toMatchObject({ ok: true })
    expect(calls.filter(call => call.action === 'suggest')).toHaveLength(1)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).not.toBeNull()
    document.querySelector('main')!.setAttribute('data-cascade-id', 'B')
    expect(runtime.acceptCurrentGhost()).toBe(false)
    expect(input.value).toBe('')
  })

  it.skipIf(!fixturePresent)('proves upstream overlay expiry without a second model request', async () => {
    const { runtime, calls } = await upstreamClient()
    expect(await runtime.triggerSuggest()).toMatchObject({ ok: true })
    await vi.advanceTimersByTimeAsync(60_061)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()
    expect(calls.filter(call => call.action === 'suggest')).toHaveLength(1)
  })
})
