// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EnhancerSettings } from '../src/theme/client/ui/EnhancerSettings.tsx'

const profiles = [
  { id: 'a', name: 'Alpha', enabled: true, model: 'alpha-default', protocol: 'openai-compat' },
  { id: 'b', name: 'Beta', enabled: true, model: 'beta-default', protocol: 'gemini' },
  { id: 'off', name: 'Paused', enabled: false, model: 'disabled', protocol: 'anthropic' },
]
const config = { profileId: '', model: 'manual', includeRecentContext: true, recentContextCount: 3 }
const settings = { ok: true, revision: 'rev-1', config, profiles, activeProfileId: 'b', resolvedProfileId: 'b' }
const connected = { ok: true, model: 'resolved', protocol: 'openai', latencyMs: 21, reply: 'pong' }

class PeerChannel extends EventTarget {
  static current: PeerChannel
  constructor() { super(); PeerChannel.current = this }
  postMessage = vi.fn()
  close = vi.fn()
  invalidate(area = 'enhancer') { this.dispatchEvent(new MessageEvent('message', { data: [area] })) }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function load(profileId = '', endpoints = profiles, initialModel = config.model) {
  const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    ...settings, profiles: endpoints, config: { ...config, profileId, model: initialModel },
    resolvedProfileId: profileId ? endpoints.find(p => p.id === profileId && p.enabled)?.id ?? '' : settings.activeProfileId,
  }))
  vi.stubGlobal('fetch', transport)
  const ui = render(<EnhancerSettings locale="en" />)
  expect(transport).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Load enhancer settings' }))
  const model = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Model' })
  const profile = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Endpoint profile' })
  const discover = screen.getByRole<HTMLButtonElement>('button', { name: 'Fetch Models' })
  const test = screen.getByRole<HTMLButtonElement>('button', { name: 'Test connection' })
  const requests = () => transport.mock.calls.map(([url, init]) => {
    expect(url).toBe('/prism-api/enhancer/rpc')
    expect(init?.method).toBe('POST')
    return JSON.parse(String(init?.body))
  })
  expect(requests()).toEqual([{ action: 'get-config' }])
  return { ui, transport, requests, model, profile, discover, test }
}

it('keeps a dormant editor offline and discards out-of-order peer refreshes and model catalogs', async () => {
  vi.stubGlobal('BroadcastChannel', PeerChannel)
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const dormant = render(<EnhancerSettings locale="en" />)
  act(() => PeerChannel.current.invalidate())
  expect(fetcher).not.toHaveBeenCalled()
  dormant.unmount()
  const { model, transport, discover, requests, ui } = await load()
  const pending = Promise.withResolvers<Response>(), stale = Promise.withResolvers<Response>()
  transport.mockReturnValueOnce(pending.promise).mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(Response.json({ ...settings, revision: 'rev-2', config: { ...config, model: 'latest' } }))
  fireEvent.click(discover)
  act(() => PeerChannel.current.invalidate())
  expect(transport.mock.calls[1][1]?.signal?.aborted).toBe(true)
  await act(async () => PeerChannel.current.invalidate('thought'))
  await act(async () => {
    pending.resolve(Response.json({ ok: true, models: ['stale-result'] }))
    stale.resolve(Response.json(settings))
  })
  expect(model.value).toBe('latest')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText('stale-result')).toBeNull()
  expect(requests().slice(-2)).toEqual([{action:'get-config'}, {action:'get-config'}])
  ui.unmount()
  PeerChannel.current.invalidate()
  expect(transport).toHaveBeenCalledTimes(4)
})

it('merges untouched context settings without detaching a typed model from its endpoint and waits for a pending save', async () => {
  vi.stubGlobal('BroadcastChannel', PeerChannel)
  const { model, profile, transport, requests } = await load('a')
  const delayed = Promise.withResolvers<Response>()
  const peer = { ...settings, revision:'rev-peer', config:{ ...config, profileId:'b', model:'remote', includeRecentContext:false } }
  transport.mockReturnValueOnce(delayed.promise)
  act(() => PeerChannel.current.invalidate())
  fireEvent.change(model, {target:{value:'local-unsaved'}})
  await act(async () => delayed.resolve(Response.json(peer)))
  expect(profile.value).toBe('a')
  expect(model.value).toBe('local-unsaved')
  expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(false)
  expect(screen.getByRole('alert').textContent).toContain('another window')
  const saving = Promise.withResolvers<Response>()
  transport.mockReturnValueOnce(saving.promise).mockResolvedValueOnce(Response.json(peer))
  fireEvent.click(screen.getByRole('button', {name:'Save'}))
  act(() => PeerChannel.current.invalidate())
  expect(requests()).toHaveLength(3)
  expect(requests()[2].params).toMatchObject({expectedRevision:'rev-peer', profileId:'a', model:'local-unsaved',includeRecentContext:false})
  await act(async () => saving.resolve(Response.json({...settings,revision:'rev-save',config:requests()[2].params})))
  expect(PeerChannel.current.postMessage).toHaveBeenCalledExactlyOnceWith(['enhancer'])
  expect(requests()[3]).toEqual({action:'get-config'})
  expect(model.value).toBe('remote')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('preserves the draft after another window changes settings and retries only on a new click', async () => {
  const { model, transport, requests } = await load()
  fireEvent.change(model, { target: { value: 'local-unsaved' } })
  const updated = { ...settings, revision: 'rev-2', profilesRevision: 'directory-2', config: { ...config, model: 'other-window' } }
  transport.mockResolvedValueOnce(Response.json({ ...updated, ok: false, code: 'settings-conflict' }))
  const save = screen.getByRole('button', { name: 'Save' })
  fireEvent.click(save)
  expect((await screen.findByRole('alert')).textContent).toContain('another window')
  expect(model.value).toBe('local-unsaved')
  expect(transport).toHaveBeenCalledTimes(2)
  transport.mockResolvedValueOnce(Response.json({ ...updated, config: { ...config, model: 'local-unsaved' } }))
  fireEvent.click(save)
  await screen.findByText('Saved')
  expect(requests()[2].params).toMatchObject({ model:'local-unsaved', expectedRevision:'rev-2', expectedProfilesRevision:'directory-2' })
  expect(screen.queryByRole('alert')).toBeNull()
})

it('uses the unsaved draft for manual discovery and testing, and writes only on Save', async () => {
  const { transport, requests, model, profile, discover, test } = await load()
  expect(profile.value).toBe('')
  fireEvent.change(model, { target: { value: 'typed' } })
  transport.mockResolvedValueOnce(Response.json({ ok: true, models: ['m1', '', 'm2', 'm1', '  '], latencyMs: 0 }))
  fireEvent.click(discover)
  const catalog = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Choose a model' })
  expect(screen.getByRole('status').textContent).toBe('Available models: 2 · 0 ms')
  expect(Array.from(catalog.options, option => option.value)).toEqual(['', 'm1', 'm2'])
  expect(model.value).toBe('typed')
  expect(catalog.value).toBe('')
  expect(screen.getByText('typed (override)')).toBeTruthy()
  fireEvent.change(catalog, { target: { value: 'm2' } })
  expect(model.value).toBe('m2')
  expect(requests()).toEqual([
    { action: 'get-config' }, { action: 'fetch-models', params: { profileId: '', model: 'typed' } },
  ])
  transport.mockResolvedValueOnce(Response.json(connected))
  fireEvent.click(test)
  expect((await screen.findByRole('status')).textContent).toContain('resolved · openai · 21 ms · pong')
  expect(model.value).toBe('m2')
  fireEvent.change(model, { target: { value: 'custom' } })
  expect(catalog.value).toBe('')
  expect(screen.queryByRole('status')).toBeNull()
  expect(requests().slice(2)).toEqual([{ action: 'test-connection', params: { profileId: '', model: 'm2' } }])
  transport.mockResolvedValueOnce(Response.json({ ...settings, config: { ...config, model: 'custom' } }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved')
  expect(requests().slice(3)).toEqual([{ action: 'save-config', params: { ...config, model: 'custom', expectedRevision: 'rev-1' } }])
})

it('aborts the old profile request and ignores late responses even when the transport ignores abort', async () => {
  const { transport, requests, profile, model, discover, test } = await load('a')
  const first = Promise.withResolvers<Response>()
  const second = Promise.withResolvers<Response>()
  transport.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  fireEvent.click(discover)
  const oldSignal = transport.mock.calls[1][1]?.signal
  fireEvent.change(profile, { target: { value: 'b' } })
  expect(oldSignal?.aborted).toBe(true)
  expect(model.value).toBe('')
  expect(model.placeholder).toBe('beta-default')
  fireEvent.click(discover)
  await act(async () => first.resolve(Response.json({ ok: true, models: ['old'], latencyMs: 1 })))
  expect(discover.getAttribute('aria-busy')).toBe('true')
  expect(test.disabled).toBe(true)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByRole('option', { name: 'old' })).toBeNull()
  await act(async () => second.resolve(Response.json({ ok: true, models: ['new'], latencyMs: 2 })))
  expect(screen.getByRole('option', { name: 'new' })).toBeTruthy()
  expect(requests().slice(1)).toEqual([
    { action: 'fetch-models', params: { profileId: 'a', model: 'manual' } },
    { action: 'fetch-models', params: { profileId: 'b', model: '' } },
  ])

  const lateTest = Promise.withResolvers<Response>()
  transport.mockReturnValueOnce(lateTest.promise).mockResolvedValueOnce(Response.json(connected))
  fireEvent.click(test)
  fireEvent.change(profile, { target: { value: '' } })
  expect(transport.mock.calls[3][1]?.signal?.aborted).toBe(true)
  expect(screen.queryByRole('combobox', { name: 'Choose a model' })).toBeNull()
  fireEvent.click(test)
  await screen.findByRole('status')
  await act(async () => lateTest.resolve(Response.json({ ok: false, reason: 'offline', error: 'Old error' })))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('pong')
  fireEvent.change(profile, { target: { value: 'a' } })
  expect(screen.queryByRole('status')).toBeNull()
  expect(requests().slice(3)).toEqual(['b', ''].map(profileId => ({ action: 'test-connection', params: { profileId, model: '' } })))
})

it('resolves a pinned endpoint separately from the active one and saves following without pinning its ID or default model', async () => {
  const { profile, model, transport, requests } = await load('a')
  expect(model.placeholder).toBe('alpha-default')
  expect(screen.getByText(/Alpha · openai-compat/).textContent).toContain('manual (override)')
  fireEvent.change(profile, { target: { value: '' } })
  expect(model.value).toBe('')
  expect(model.placeholder).toBe('beta-default')
  expect(screen.getByText(/Beta · gemini/).textContent).toContain('beta-default (endpoint default)')
  expect(requests()).toHaveLength(1)
  transport.mockResolvedValueOnce(Response.json({ ...settings, config: { ...config, model: '' } }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved')
  expect(requests().slice(1)).toEqual([{ action: 'save-config', params: { ...config, profileId: '', model: '', expectedRevision: 'rev-1' } }])
  fireEvent.change(model, { target: { value: 'another' } })
  fireEvent.change(profile, { target: { value: 'b' } })
  expect(model.value).toBe('')
  expect(screen.getByText('beta-default (endpoint default)')).toBeTruthy()
})

it('distinguishes an endpoint-only probe, reuses its catalog and tests a model only after explicit selection and a second click', async () => {
  const { test, model, transport, requests } = await load('', [{ ...profiles[1], model: '' }], '')
  expect(screen.getByText(/Choose a model or enter a model ID/)).toBeTruthy()
  transport.mockResolvedValueOnce(Response.json({ ok: true, profileId: 'b', protocol: 'gemini', model: '',
    models: ['one', 'two', 'one', ''], latencyMs: 7 }))
  fireEvent.click(test)
  const catalog = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Choose a model' })
  expect(screen.getByRole('status').textContent).toContain('Endpoint reachable. Model generation has not been tested. · gemini · Available models: 2 · 7 ms')
  expect(catalog.value).toBe('')
  expect(model.value).toBe('')
  fireEvent.change(catalog, { target: { value: 'two' } })
  expect(screen.queryByText(/Choose a model or enter a model ID/)).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByText('two (override)')).toBeTruthy()
  expect(requests().slice(1)).toEqual([{ action: 'test-connection', params: { profileId: '', model: '' } }])
  transport.mockResolvedValueOnce(Response.json({ ...connected, protocol: 'gemini' }))
  fireEvent.click(test)
  expect((await screen.findByRole('status')).textContent).toBe('Connection successful · resolved · gemini · 21 ms · pong')
  expect(requests().slice(2)).toEqual([{ action: 'test-connection', params: { profileId: '', model: 'two' } }])
})

it.each(['off', 'missing'])('keeps an unavailable explicit profile (%s) selected until the user changes it', async id => {
  const { profile, discover, test, requests } = await load(id)
  expect(profile.value).toBe(id)
  expect(profile.selectedOptions[0].disabled).toBe(true)
  expect(profile.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
  expect(discover.disabled).toBe(true)
  expect(test.disabled).toBe(true)
  fireEvent.change(profile, { target: { value: '' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(test.disabled).toBe(false)
  expect(requests()).toHaveLength(1)
})

it('keeps manual entry available without an enabled endpoint', async () => {
  const { test, discover, model, requests } = await load('', [profiles[2]])
  expect(screen.getByRole('alert').textContent).toContain('enable a profile')
  expect(test.disabled).toBe(true)
  expect(discover.disabled).toBe(true)
  fireEvent.change(model, { target: { value: 'local-draft' } })
  expect(model.value).toBe('local-draft')
  expect(requests()).toHaveLength(1)
})

it('retains typed text after an empty list or error and cancels tests on edit and unmount', async () => {
  const { ui, model, transport, discover, test } = await load('a')
  transport.mockResolvedValueOnce(Response.json({ ok: true, models: [], latencyMs: 12 }))
    .mockResolvedValueOnce(Response.json({ ok: false, reason: 'missing-key', error: 'Configure the key' }))
  fireEvent.click(discover)
  expect((await screen.findByRole('status')).textContent).toContain('0 · 12 ms')
  expect(screen.queryByRole('combobox', { name: 'Choose a model' })).toBeNull()
  fireEvent.click(test)
  expect((await screen.findByRole('alert')).textContent).toContain('Configure the key')
  expect(model.value).toBe('manual')
  const pending = Promise.withResolvers<Response>()
  transport.mockReturnValue(pending.promise)
  fireEvent.click(test)
  fireEvent.change(model, { target: { value: 'changed' } })
  expect(transport.mock.calls[3][1]?.signal?.aborted).toBe(true)
  fireEvent.click(test)
  ui.unmount()
  expect(transport.mock.calls[4][1]?.signal?.aborted).toBe(true)
  await act(async () => pending.resolve(Response.json(connected)))
})
