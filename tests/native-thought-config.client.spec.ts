// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { apply } from '../src/client.tsx'
import * as thoughtFactory from '../src/theme/client/deferred/thought.ts'

// Substitute only the installed chunk loader. Exercise the real window listener,
// optional engine configuration and translator, without registering any native UI.
vi.mock('../src/deferred.ts', () => ({
  loadDeferredFactory: async (id: string) => {
    if (id.endsWith('/thought')) return thoughtFactory
    throw new Error(`Unexpected module: ${id}`)
  },
}))

const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0).reverse()) cleanup()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mountClient() {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const noop = () => {}
  const subscribe = () => noop
  const value = { thoughtTranslate: 'ai', language: 'zh-CN', motionLevel: 'off', contextMenu: false,
    inlineDiff: 'off', omniModule: 'off', effortSliderModule: 'off' }
  const errors: unknown[] = []
  apply({
    effect(start: () => () => void, label: string) {
      if (label === 'prism: native application lifetime' || label === 'Prism startup ownership') dispose.push(start())
    },
    on: subscribe, inject: noop, slots: { inject: noop, entries: () => [] },
    logger: { error: (error: unknown) => errors.push(error) },
    configForms: {
      get: () => ({ getSnapshot: () => ({ status: 'ready', value, writable: true }), subscribe }),
      describe: () => ({ getSnapshot: () => ({ status: 'ready', error: null,
        view: { namespaces: [{ ns: 'ui-prism', value }] } }), subscribe, ensure: async () => {} }),
    },
    theme: { getTheme: () => ({ active: { colorScheme: 'dark' } }), overrideTokens: subscribe },
    locale: { getSnapshot: () => ({ active: 'zh-CN' }), subscribe },
    remote: { $on: subscribe }, sessions: { list: { getSnapshot: () => ({ byId: {} }), subscribe } },
    uiSession: { adapter: { current: { getSnapshot: () => ({}), subscribe } } },
  } as unknown as Parameters<typeof apply>[0])
  expect(errors).toEqual([])
}

function publish(detail: Record<string, unknown>) {
  window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', { detail }))
}

const settle = () => vi.advanceTimersByTimeAsync(250)
const rendered = () => ['.ag-prism-thought-text', '[data-testid="session-title"]', '[data-testid="tool-summary"]']
  .map(selector => document.querySelector(selector)?.textContent)

async function translatedPage() {
  const requests: { body: Record<string, unknown>; signal: AbortSignal; finish: (text: string) => void }[] = []
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (body.action === 'get-config') return Response.json({ ok: true, revision: 'a', translateTitles: true, translateToolSummaries: true })
    // Ignore cancellation to verify that late results cannot overwrite live translations.
    return new Promise<Response>(resolve => requests.push({ body, signal: init.signal!,
      finish: translatedText => resolve(Response.json({ ok: true, translatedText })) }))
  })
  mountClient()
  await settle()
  document.body.innerHTML = `<div data-variant="think" data-state="ok"><div data-reasoning-content>Reason</div></div>
    <div data-session-row><span data-testid="session-title">Title</span></div>
    <div data-variant="read"><span data-testid="tool-summary">Summary</span></div>`
  await settle()
  expect(requests).toHaveLength(3)
  for (const request of requests) request.finish(`a ${request.body.text}`)
  await settle()
  expect(rendered()).toEqual(['a Reason', 'a Title', 'a Summary'])
  return requests
}

it('clears warm peer translations independently of settings revision, without echoing the clear', async () => {
  const sent = vi.fn()
  let channel!: EventTarget
  vi.stubGlobal('BroadcastChannel', class extends EventTarget {
    constructor() { super(); channel = this }
    postMessage = sent
    close() {}
  })
  const requests = await translatedPage()
  channel.dispatchEvent(new MessageEvent('message', {data:['suggester-cache']}))
  await settle()
  expect(requests).toHaveLength(3)
  channel.dispatchEvent(new MessageEvent('message', {data:['thought-cache','thought-cache']}))
  await settle()
  expect(sent).not.toHaveBeenCalled()
  expect(requests).toHaveLength(6)
  for (const request of requests.slice(3)) request.finish(`peer ${request.body.text}`)
  await settle()
  expect(rendered()).toEqual(['peer Reason', 'peer Title', 'peer Summary'])
  publish({ clearCache:true })
  expect(sent).toHaveBeenCalledExactlyOnceWith(['thought-cache'])
  publish({ clearCache:true, revision:'b' })
  expect(sent).toHaveBeenCalledOnce()
})

it('refreshes each automatic translation once on a model save without pinning the profile or model', async () => {
  const requests = await translatedPage()
  publish({ clearCache: true, revision: 'b' })
  await settle()
  expect(rendered()).toEqual(['a Reason', 'a Title', 'a Summary'])
  expect(requests).toHaveLength(6)
  for (const request of requests.slice(3)) request.finish(`b ${request.body.text}`)
  await settle()
  publish({ revision: 'b' })
  await settle()
  expect(rendered()).toEqual(['b Reason', 'b Title', 'b Summary'])
  expect(requests).toHaveLength(6)
  for (const { body } of requests) {
    expect(body).toMatchObject({ action: 'translate', mode: 'ai', targetLang: 'zh-CN' })
    expect(body).not.toHaveProperty('model')
    expect(body).not.toHaveProperty('profileId')
    expect(body).not.toHaveProperty('noCache')
  }
})

it('refreshes A after switching A → B → A even when the stale B translation has not arrived', async () => {
  const requests = await translatedPage()
  publish({ revision: 'b' })
  await settle()
  const pending = requests.slice(3)
  expect(pending).toHaveLength(3)
  publish({ revision: 'a' })
  await settle()
  expect(pending.every(request => request.signal.aborted)).toBe(true)
  expect(requests).toHaveLength(9)
  for (const request of requests.slice(6)) request.finish(`fresh ${request.body.text}`)
  await settle()
  for (const request of pending) request.finish('stale')
  await settle()
  expect(rendered()).toEqual(['fresh Reason', 'fresh Title', 'fresh Summary'])
  expect(requests).toHaveLength(9)
})

it('applies flags on save and still honors same-revision and standalone clear requests', async () => {
  const requests = await translatedPage()
  publish({ clearCache: true, revision: 'd', translateTitles: false, translateToolSummaries: false })
  await settle()
  expect(requests).toHaveLength(4)
  requests[3]!.finish('d Reason')
  await settle()
  expect(rendered()).toEqual(['d Reason', 'Title', 'Summary'])
  publish({ revision: 'd', clearCache: true })
  await settle()
  expect(requests).toHaveLength(5)
  requests[4]!.finish('refreshed')
  await settle()
  expect(rendered()).toEqual(['refreshed', 'Title', 'Summary'])
  publish({ clearCache: true })
  await settle()
  expect(requests).toHaveLength(6)
  requests[5]!.finish('cleared')
  await settle()
  expect(rendered()).toEqual(['cleared', 'Title', 'Summary'])
})
