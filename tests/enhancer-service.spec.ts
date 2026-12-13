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

describe('explicit enhancer request lifecycle', () => {
  it('drops delayed results and pre-disable requests after a quick off/on cycle even when the transport ignores abort', async () => {
    const { thought, file } = setup({})
    let enabled = true
    const service = new PromptEnhancerService(thought, file, () => enabled)
    const pending = Promise.withResolvers<Record<string, unknown>>()
    const chat = vi.spyOn(thought, 'requestChat').mockReturnValue(pending.promise)
    const snapshot = service.getPublicState()
    const activation = service.syncEnablement()
    const old = service.handleAction('enhance', { prompt:'Fix this draft.' })
    service.syncEnablement()
    expect(chat.mock.calls[0][4]?.aborted).toBe(false)
    enabled = false
    service.syncEnablement()
    expect(chat.mock.calls[0][4]?.aborted).toBe(true)
    expect(await service.handleAction('test-connection', { enabled:true })).toMatchObject({ok:false,reason:'disabled'})
    enabled = true
    service.syncEnablement()
    pending.resolve({ok:true,body:{choices:[{message:{content:'Late result.'}}]}})
    expect(await old).toMatchObject({cancelled:true})
    expect(await service.handleAction('enhance',{prompt:'Already uploading'},undefined,activation)).toMatchObject({cancelled:true})
    expect(await service.handleAction('enhance',{prompt:'Old preview',expectedBindingRevision:snapshot.bindingRevision})).toMatchObject({reason:'settings-conflict'})
    expect(await service.handleAction('test-connection',{expectedProfilesRevision:snapshot.profilesRevision})).toMatchObject({code:'settings-conflict'})
    expect(chat).toHaveBeenCalledOnce()
  })
  it('pins diagnostics to the displayed service list and never carries a previous model to a different service', async () => {
    const { thought, service, fetchImpl } = setup({})
    const saved = await service.handleAction('save-config', { profileId:'fixture', model:'only-on-fixture' })
    thought.saveSettings({ upsertProfile: { id:'second',name:'Second',baseUrl:'http://127.0.0.1:5192/new',model:'model' } })
    for (const action of ['test-connection','fetch-models','save-config']) {
      expect(await service.handleAction(action, { profileId:'', expectedRevision:saved.revision, expectedProfilesRevision:saved.profilesRevision }))
        .toMatchObject({ ok:false, code:'settings-conflict', config:{model:'only-on-fixture'} })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(await service.handleAction('save-config', { profileId:'second' })).toMatchObject({ config:{model:''} })
  })
  it('blocks a draft if its active account, endpoint or saved context setting changed since preview', async () => {
    const { thought, service, fetchImpl } = setup({})
    const snapshot = () => {
      const { revision, bindingRevision } = service.getPublicState()
      return { expectedRevision: revision, expectedBindingRevision: bindingRevision, prompt: 'Review this draft.' }
    }
    const stale = {ok:false,reason:'settings-conflict'}
    const original = snapshot()
    thought.saveSettings({ upsertProfile: { id:'new',name:'New',baseUrl:'http://127.0.0.1:5192/new',model:'model' } })
    thought.saveSettings({ activeProfileId: 'new' })
    expect(await service.handleAction('enhance',original)).toMatchObject(stale)
    const beforeEdit = snapshot()
    thought.saveSettings({ upsertProfile: { id:'new',name:'New',baseUrl:'http://127.0.0.1:5192/changed',model:'model' } })
    expect(await service.handleAction('enhance',beforeEdit)).toMatchObject(stale)
    const beforeContext = snapshot()
    await service.handleAction('save-config', { includeRecentContext: true })
    expect(await service.handleAction('enhance',beforeContext)).toMatchObject(stale)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it('aborts requests for a changed account without retiring an independent fixed account', async () => {
    const { thought, service } = setup({})
    thought.saveSettings({ upsertProfile: { id:'new',name:'New',baseUrl:'http://127.0.0.1:5192/new',model:'model' } })
    thought.saveSettings({ activeProfileId: 'fixture' })
    const pending = Promise.withResolvers<Record<string, unknown>>()
    const chat = vi.spyOn(thought, 'requestChat').mockReturnValue(pending.promise)
    const following = service.handleAction('enhance', { prompt: 'Review changes.' })
    const pinned = service.handleAction('enhance', { prompt: 'Review changes.', profileId:'fixture' })
    thought.saveSettings({ activeProfileId: 'new' })
    service.cancelChangedBindings()
    expect(chat.mock.calls.map(args => args[4]?.aborted)).toEqual([true, false])
    pending.resolve({ok:true,body:{choices:[{message:{content:'Review the changes and list potential regressions.'}}]}})
    expect(await following).toMatchObject({ok:false,cancelled:true})
    expect(await pinned).toMatchObject({ok:true,profileId:'fixture'})
  })
  it('isolates explicit missing, malformed and disabled selections from a valid active provider', async () => {
    const { thought, service, fetchImpl, file } = setup({ data:[{id:'ok'}] })
    await service.handleAction('save-config', { profileId: 'fixture' })
    thought.saveSettings({ upsertProfile:{id:'second',name:'Second',baseUrl:'http://127.0.0.1:5192/b',model:'second-model'} })
    thought.saveSettings({ disableProfileId:'fixture' })
    service.reconcileProfileLifecycle({profileId:'fixture',fallbackProfileId:'second',deleted:false})
    expect(new PromptEnhancerService(thought,file).getPublicState()).toMatchObject({config:{profileId:'fixture'},bindingStatus:'PAUSED_NEEDS_PROFILE'})
    for(const action of ['test-connection','enhance','fetch-models']) {
      for(const invalid of [null, 'missing', 'fixture', 1, '__proto__', '  ']) {
        expect(await service.handleAction(action,{profileId:invalid,prompt:'Never redirect my draft'})).toMatchObject({ok:false,reason:'profile-unavailable'})
      }
      expect(await service.handleAction(action,{prompt:'Pinned profile no longer available'})).toMatchObject({ok:false})
    }
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(await service.handleAction('save-config',{profileId:''})).toMatchObject({config:{profileId:''},resolvedProfileId:'second'})
    expect(await service.handleAction('fetch-models')).toMatchObject({ok:true,models:['ok'],profileId:'second'})
    expect(String(fetchImpl.mock.calls[0]![0])).toContain('/b/models')
  })
  it('sends only a fixed diagnostic and never returns credentials from a reply or model IDs', async () => {
    const { service, thought, fetchImpl } = setup({choices:[{message:{content:'OK synthetic-marker-7291'},finish_reason:'stop'}]})
    thought.saveSettings({upsertProfile:{id:'p2',name:'Another',baseUrl:'http://127.0.0.1:5192/other',model:'second',apiKey:'synthetic-marker-7291'}})
    const result = await service.handleAction('test-connection',{profileId:'fixture',model:'deepseek-reasoner',prompt:'original draft',includeRecentContext:true,recentContext:[{role:'user',text:'private history'}]})
    expect(result).toMatchObject({ok:true,profileId:'fixture',model:'deepseek-reasoner',protocol:'openai-compat',latencyMs:expect.any(Number)})
    expect(JSON.stringify(result)).not.toContain('synthetic-marker')
    const request=JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body))
    expect(request.messages).toEqual([{role:'user',content:'Reply with OK.'}])
    expect(request.max_tokens).toBe(512)
    fetchImpl.mockResolvedValueOnce(Response.json({data:[{id:'synthetic-marker-7291'},{id:'safe-model'}]}))
    expect(await service.handleAction('fetch-models',{profileId:'fixture'})).toMatchObject({ok:true,models:['safe-model'],count:1})
  })
  it('replaces only the matching request, rejects a late result, and retains the current cancellation handle', async () => {
    const { service, thought } = setup({})
    const pending: { signal:AbortSignal; complete:()=>void }[] = []
    vi.spyOn(thought,'requestChat').mockImplementation((_profile,_model,_messages,_opts,signal)=> new Promise(resolve => {
      pending.push({signal:signal!,complete:()=>resolve({ok:true,body:{choices:[{message:{content:'Review the changes.'}}]}})})
    }))
    const start = (requestId:string) => service.handleAction('enhance',{prompt:'Review changes',requestId})
    const old=start('same'), peer=start('peer'), current=start('same')
    expect(pending[0]!.signal.aborted).toBe(true)
    for (const params of [{}, {requestId:'  '}, {requestId:12}]) {
      expect(await service.handleAction('cancel',params)).toMatchObject({ok:false,reason:'invalid-request-id'})
    }
    expect(pending[2]!.signal.aborted).toBe(false)
    pending[0]!.complete()
    expect(await old).toMatchObject({ok:false,cancelled:true})
    expect(await service.handleAction('cancel',{requestId:'same'})).toMatchObject({cancelled:true,count:1})
    expect(pending[2]!.signal.aborted).toBe(true)
    expect(pending[1]!.signal.aborted).toBe(false)
    pending[2]!.complete()
    expect(await current).toMatchObject({ok:false,cancelled:true})
    service.dispose()
    expect(pending[1]!.signal.aborted).toBe(true)
    pending[1]!.complete()
    expect(await peer).toMatchObject({ok:false,cancelled:true})
    expect(await start('after-dispose')).toMatchObject({ok:false,cancelled:true})
  })
  it('uses explicit context limits, task type, URL restoration and output redaction together', async () => {
    const {service,thought,fetchImpl}=setup({choices:[{message:{content:'Fix src/app.ts and test with private-marker-18745.'},finish_reason:'stop'}]})
    thought.saveSettings({upsertProfile:{id:'redact',name:'Synthetic',baseUrl:'http://127.0.0.1:5192/redact',model:'test',apiKey:'private-marker-18745'}})
    const res=await service.handleAction('enhance',{prompt:'Fix src/app.ts https://example.test/page',profileId:'fixture',includeRecentContext:true,recentContextCount:1,
      turns:[{role:'user',text:'older'},{role:'assistant',text:'second'},{role:'user',text:'last'}]})
    expect(res).toMatchObject({ok:true,model:'deepseek-chat',taskType:expect.any(String),protocol:'openai-compat'})
    expect(res.enhanced).toContain('https://example.test/page')
    expect(res.enhanced).not.toContain('private-marker')
    const body = JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body))
    expect(body.messages[1].content).not.toContain('older')
    expect(body.messages[1].content).toContain('[assistant]\nsecond\n\n[user]\nlast')
    expect(body.max_tokens).toBe(1024)
  })
})
