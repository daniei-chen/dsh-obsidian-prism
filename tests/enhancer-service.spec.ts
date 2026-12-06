import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'
import { PromptEnhancerService } from '../src/theme/host/enhancer-service.ts'

function setup(body: unknown) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-enhancer-'))
  const fetchImpl = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }))
  const thought = new ThoughtProxyService({ configPath: path.join(root, 'thought.json'), fetchImpl, allowPrivateIp: true })
  thought.saveSettings({ upsertProfile: { id: 'fixture', name: 'Synthetic', baseUrl: 'http://127.0.0.1:5192/v1', model: 'deepseek-chat', apiKey: '' } })
  const file = path.join(root, 'enhancer.json'), service = new PromptEnhancerService(thought, file)
  return { thought, service, file, fetchImpl }
}
describe('original prompt enhancement with guarded native transport', () => {
  it('persists independent profile/model/context choices, rejects stale writes, and sends original prompt instructions only after explicit enhance', async () => {
    const { service, thought, file, fetchImpl } = setup({ choices: [{ message: { content: 'Fix the bug in src/app.ts and add regression coverage.' }, finish_reason: 'stop' }] })
    expect(fetchImpl).not.toHaveBeenCalled()
    const first = service.getPublicState()
    const saved = await service.handleAction('save-config', { expectedRevision: first.revision, profileId: 'fixture', model: 'deepseek-chat', includeRecentContext: true, recentContextCount: 2 })
    expect(saved.ok).toBe(true)
    expect((await service.handleAction('save-config', { expectedRevision: first.revision, model: 'stale' })).code).toBe('settings-conflict')
    expect(new PromptEnhancerService(thought, file).getPublicState().config).toMatchObject({ model: 'deepseek-chat', recentContextCount: 2 })
    const result = await service.handleAction('enhance', { prompt: 'Fix src/app.ts', recentContext: [{ role: 'user', text: 'Synthetic previous request' }] })
    expect(result).toMatchObject({ ok: true, tokensPreserved: true })
    const request = JSON.parse(fetchImpl.mock.calls[0][1]!.body as string)
    expect(request.messages[0].content).toContain('Output ONLY the enhanced prompt')
    expect(request.messages[1].content).toContain('Synthetic previous request')
    expect(request.messages[1].content).toContain('<raw_prompt>')
  })
  it.each(['length', 'content_filter'])('rejects incomplete/blocked %s output without returning a replacement', async finish_reason => {
    const { service } = setup({ choices: [{ message: { content: 'A partial answer' }, finish_reason }] })
    const result = await service.handleAction('enhance', { prompt: 'Fix src/app.ts', profileId: 'fixture' })
    expect(result.ok).toBe(false); expect(result.enhanced).toBeUndefined()
  })
  it('warns before replacing missing identifiers and preserves every original URL', async () => {
    const { service } = setup({ choices: [{ message: { content: 'Fix the problem and verify the result.' }, finish_reason: 'stop' }] })
    const result = await service.handleAction('enhance', { prompt: 'Fix src/app.ts https://example.test/check?a=1', profileId: 'fixture' })
    expect(result).toMatchObject({ ok: true, tokensPreserved: false, warning: 'missing-tokens' })
    expect(result.enhanced).toContain('https://example.test/check?a=1')
  })
  it('bounds requests and handles already-aborted requests without returning generated text', async () => {
    const { service, fetchImpl } = setup({})
    expect((await service.handleAction('enhance', { prompt: 'x'.repeat(10001) })).reason).toBe('invalid-length')
    expect(fetchImpl).not.toHaveBeenCalled()
    const controller = new AbortController(); controller.abort()
    const result = await service.handleAction('enhance', { prompt: 'Fix the bug', profileId: 'fixture' }, controller.signal)
    expect(result).toMatchObject({ ok: false, reason: 'cancelled' })
  })
})
