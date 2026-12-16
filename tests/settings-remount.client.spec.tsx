// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { translatePrism } from '../src/theme/shared/i18n.ts'

type Area = 'thought' | 'suggester' | 'wallpaper'
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const mutationIdMatcher: unknown = expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i)

const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []
const profile = { id: 'a', name: 'A', baseUrl: 'https://a.example/v1', model: 'model-a', hasApiKey: true, maskedApiKey: '***a' }
const t = (key: Parameters<typeof translatePrism>[1]) => translatePrism('en', key)
const pathInput = () => screen.getByPlaceholderText<HTMLInputElement>(t('wallpaperPathTitle'))
const opacityInput = () => screen.getByRole<HTMLInputElement>('slider', { name: name => name.startsWith(t('wallpaperOpacityTitle')) })

function plugin(withRevisions = false) {
  const lane = createPrismSettingsMutationLane()
  lanes.push(lane)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment('en', 'dark')
  const host: Record<Area, Record<string, unknown>> = {
    thought: { ok: true, profiles: [profile], activeProfileId: 'a', translateTitles: false, translateToolSummaries: false },
    suggester: { ok: true, profiles: [profile], enabled: false, ttlMinutes: 15, activeProfileId: 'a', modelsByProfile: { a: 'model-a' } },
    wallpaper: { ok: true, enabled: false, mediaPath: 'D:/saved.png', mediaType: 'image', opacity: 0.3, blurPx: 4, dimOverlay: 0.45, fit: 'cover', pauseOnBlur: true },
  }
  if (withRevisions) for (const area of ['thought', 'suggester', 'wallpaper'] as const) host[area].revision = `${area}-initial`
  let commits = 0
  const requests: Array<{
    area: Area
    action: string
    params: Record<string, unknown>
    response: ReturnType<typeof deferred<Response>>
    signal: AbortSignal | null | undefined
  }> = []
  const transport = { holdReads: false }
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    const area: Area = path.includes('/wallpaper/') ? 'wallpaper' : path.includes('/suggester/') ? 'suggester' : 'thought'
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { action: string; params?: Record<string, unknown> }
    const response = deferred<Response>()
    requests.push({ area, action: body.action, params: body.params ?? {}, response, signal: init?.signal })
    if (body.action === 'get-config' && !transport.holdReads) return new Response(JSON.stringify(host[area]))
    return response.promise
  }))
  const props = {
    useStore: (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) => select(instance.store.getSnapshot())) as never,
    actions: instance.actions as never,
    useSessions: (() => undefined) as never,
    useWorkspaces: (() => undefined) as never,
    close: vi.fn(), setField: vi.fn(), applyPreset: vi.fn(), exportConfig: () => '{}',
    importConfig: async () => ({ ok: true as const, settings: {} }),
    resetDefaults: async () => {}, loadLocalFonts: async () => [], runSettingsOperation: lane.run,
    ...lane.revisions,
  }
  const mount = () => {
    const view = render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: t('tabBeta') }))
    return view
  }
  const mutations = () => requests.filter(request => request.action !== 'get-config')
  const commit = (request: (typeof requests)[number]): Record<string, unknown> => {
    if (withRevisions && request.params.expectedRevision !== host[request.area].revision) {
      return { ...host[request.area], ok: false, code: 'settings-conflict' }
    }
    host[request.area] = { ...host[request.area], ...request.params }
    if (withRevisions) Object.assign(host[request.area], { revision: `${request.area}-${++commits}`, lastMutationId: request.params.mutationId })
    return { ...host[request.area] }
  }
  const answer = async (request: (typeof requests)[number], body = commit(request)) => {
    await act(async () => { request.response.resolve(new Response(JSON.stringify(body))) })
  }
  const hydrated = () => waitFor(() => {
    const fold = document.querySelector<HTMLDetailsElement>('[data-prism-wallpaper-quick-tune]')
    if (fold) fold.open = true
    expect(pathInput().value).toBe(host.wallpaper.mediaPath)
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterTtlTitle')).value).toBe(String(host.suggester.ttlMinutes))
  })
  return { lane, host, requests, transport, mount, mutations, commit, answer, hydrated }
}

afterEach(() => {
  cleanup()
  for (const lane of lanes.splice(0)) lane.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('settings writes across actual component remounts', () => {
  it.each(['wallpaper', 'suggester'] as const)('uses an owned %s receipt to advance an edit queued from a reopened panel', async (area) => {
    const f = plugin(true)
    const first = f.mount()
    await f.hydrated()
    const edit = (value: string) => fireEvent.change(area === 'wallpaper' ? opacityInput() : screen.getByLabelText(t('suggesterTtlTitle')), { target: { value } })
    edit(area === 'wallpaper' ? '0.4' : '30')
    await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
    const committed = f.commit(f.mutations()[0]!)
    first.unmount()
    f.mount()
    edit(area === 'wallpaper' ? '0.8' : '45')
    await act(async () => { f.mutations()[0]!.response.reject(new Error('Committed response lost')) })
    await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
    expect(f.mutations()[1]!.params.expectedRevision).toBe(committed.revision)
    await f.answer(f.mutations()[1]!)
    expect(f.host[area][area === 'wallpaper' ? 'opacity' : 'ttlMinutes']).toBe(area === 'wallpaper' ? 0.8 : 45)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each(['wallpaper', 'suggester'] as const)('does not attribute a peer %s receipt to an uncertain local save after remount', async (area) => {
    const f = plugin(true)
    const first = f.mount()
    await f.hydrated()
    const field = area === 'wallpaper' ? 'opacity' : 'ttlMinutes'
    const edit = (value: string) => fireEvent.change(area === 'wallpaper' ? opacityInput() : screen.getByLabelText(t('suggesterTtlTitle')), { target: { value } })
    edit(area === 'wallpaper' ? '0.4' : '30')
    await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
    f.commit(f.mutations()[0]!)
    first.unmount()
    f.mount()
    edit(area === 'wallpaper' ? '0.8' : '45')
    Object.assign(f.host[area], { [field]: area === 'wallpaper' ? 0.6 : 40, revision: 'peer-revision', lastMutationId: 'peer-receipt' })
    await act(async () => { f.mutations()[0]!.response.reject(new Error('Uncertain response')) })
    await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
    expect(f.mutations()[1]!.params.expectedRevision).toBe(`${area}-initial`)
    await f.answer(f.mutations()[1]!)
    expect(f.host[area][field]).toBe(area === 'wallpaper' ? 0.6 : 40)
    expect(screen.getByRole('alert').textContent).toBe(t('settingsConflict'))
    edit(area === 'wallpaper' ? '0.75' : '50')
    await waitFor(() => { expect(f.mutations()).toHaveLength(3) })
    expect(f.mutations()[2]!.params.expectedRevision).toBe('peer-revision')
    await f.answer(f.mutations()[2]!)
    expect(f.host[area][field]).toBe(area === 'wallpaper' ? 0.75 : 50)
  })

  it('starts explicit edits while initial host reads are pending and ignores their older snapshots', async () => {
    const f = plugin()
    f.transport.holdReads = true
    f.mount()
    await waitFor(() => { expect(f.requests.filter(request => request.action === 'get-config')).toHaveLength(3) })
    const oldReads = f.requests.filter(request => request.action === 'get-config')
    const oldWallpaper = { ...f.host.wallpaper }
    fireEvent.click(document.querySelector('[data-prism-wallpaper-opt="true"]')!)
    await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
    await f.answer(f.mutations()[0]!)
    for (const request of oldReads) await f.answer(request, request.area === 'wallpaper' ? oldWallpaper : f.host[request.area])
    expect(document.querySelector('[data-prism-wallpaper-opt="true"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(f.host.wallpaper.enabled).toBe(true)
  })

  it('aborts active HTTP on plugin disposal and rejects late publication and unstarted writes', async () => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    const changed = vi.fn<(event: Event) => void>()
    window.addEventListener('dsh:prism:wallpaper-config', changed)
    try {
      fireEvent.click(document.querySelector('[data-prism-wallpaper-opt="true"]')!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      fireEvent.click(document.querySelector('[data-prism-wallpaper-opt="false"]')!)
      f.lane.dispose()
      expect(f.mutations()[0]!.signal?.aborted).toBe(true)
      await f.answer(f.mutations()[0]!)
      await act(async () => { await Promise.resolve() })
      expect(f.mutations()).toHaveLength(1)
      expect(changed).not.toHaveBeenCalled()
    } finally { window.removeEventListener('dsh:prism:wallpaper-config', changed) }
  })

  it.each([false, true])('keeps old accepted writes before reopened hydration and new edits (new edit: %s)', async (newEdit) => {
    const f = plugin()
    const first = f.mount()
    await f.hydrated()
    const events: number[] = []
    const changed = (event: Event) => { events.push((event as CustomEvent<{ opacity: number }>).detail.opacity) }
    window.addEventListener('dsh:prism:wallpaper-config', changed)
    try {
      fireEvent.change(opacityInput(), { target: { value: '0.4' } })
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      const committed = f.commit(f.mutations()[0]!)
      fireEvent.change(opacityInput(), { target: { value: '0.6' } })
      const readsBeforeClose = f.requests.filter(request => request.action === 'get-config').length
      first.unmount()
      expect(f.mutations()[0]!.signal?.aborted).toBe(false)
      f.mount()
      if (newEdit) fireEvent.change(opacityInput(), { target: { value: '0.8' } })
      await act(async () => { await Promise.resolve() })
      expect(f.mutations()).toHaveLength(1)
      expect(f.requests.filter(request => request.action === 'get-config')).toHaveLength(readsBeforeClose)
      await f.answer(f.mutations()[0]!, committed)
      await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
      expect(f.mutations()[1]!.params).toEqual({ opacity: 0.6, expectedRevision: '', mutationId: mutationIdMatcher })
      await f.answer(f.mutations()[1]!)
      if (newEdit) {
        await waitFor(() => { expect(f.mutations()).toHaveLength(3) })
        expect(f.mutations()[2]!.params).toEqual({ opacity: 0.8, expectedRevision: '', mutationId: mutationIdMatcher })
        expect(opacityInput().value).toBe('0.8')
        await f.answer(f.mutations()[2]!)
      }
      await waitFor(() => { expect(opacityInput().value).toBe(newEdit ? '0.8' : '0.6') })
      expect(f.host.wallpaper.opacity).toBe(newEdit ? 0.8 : 0.6)
      expect(events).toEqual(newEdit ? [0.4, 0.6, 0.8] : [0.4, 0.6])
    } finally { window.removeEventListener('dsh:prism:wallpaper-config', changed) }
  })

  it.each(['wallpaper', 'suggester'] as const)('sends an enabled-only %s patch and preserves independently saved fields', async (area) => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    Object.assign(f.host.wallpaper, { mediaPath: 'D:/independent.png', opacity: 0.7, blurPx: 12 })
    Object.assign(f.host.suggester, { ttlMinutes: 45, activeProfileId: 'other', modelsByProfile: { other: 'independent-model' } })
    fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
    await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
    expect(f.mutations()[0]!.params).toEqual({ enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
    await f.answer(f.mutations()[0]!)
    expect(f.host[area].enabled).toBe(true)
    expect(f.host.wallpaper).toMatchObject({ mediaPath: 'D:/independent.png', opacity: 0.7, blurPx: 12 })
    expect(f.host.suggester).toMatchObject({ ttlMinutes: 45, activeProfileId: 'other', modelsByProfile: { other: 'independent-model' } })
  })
})

describe('uncertain Beta mutation outcomes', () => {
  it.each(['wallpaper', 'suggester'] as const)('corrects an uncertain %s enablement from a later unrelated successful snapshot', async (area) => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    const changed = vi.fn<(event: Event) => void>()
    window.addEventListener(`dsh:prism:${area}-config`, changed)
    try {
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      f.transport.holdReads = true
      const before = f.requests.length
      await act(async () => { f.mutations()[0]!.response.reject(new Error('enable outcome unknown')) })
      await waitFor(() => { expect(f.requests.length).toBeGreaterThan(before) })
      await act(async () => { f.requests.at(-1)!.response.reject(new Error('confirming read offline')) })
      expect(screen.getByText(t('operationError'))).toBeTruthy()
      if (area === 'wallpaper') fireEvent.change(opacityInput(), { target: { value: '0.4' } })
      else fireEvent.change(screen.getByLabelText(t('suggesterTtlTitle')), { target: { value: '30' } })
      await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
      expect(f.mutations()[1]!.params).toEqual({ ...(area === 'wallpaper' ? { opacity: 0.4 } : { ttlMinutes: 30 }), expectedRevision: '', mutationId: mutationIdMatcher })
      await f.answer(f.mutations()[1]!)
      expect(f.host[area].enabled).toBe(false)
      expect(document.querySelector(`[data-prism-${area}-opt="false"]`)!.getAttribute('aria-pressed')).toBe('true')
      expect(screen.queryByText(t('operationError'))).toBeNull()
      expect(changed).toHaveBeenCalledOnce()
      expect((changed.mock.calls[0]![0] as CustomEvent<{ enabled: boolean }>).detail.enabled).toBe(false)
    } finally { window.removeEventListener(`dsh:prism:${area}-config`, changed) }
  })

  it.each(['wallpaper', 'suggester'] as const)('does not retire a newer %s enable request while confirming an older failure', async (area) => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
    await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
    f.transport.holdReads = true
    const before = f.requests.length
    await act(async () => { f.mutations()[0]!.response.reject(new Error('first enable failed')) })
    await waitFor(() => { expect(f.requests.length).toBeGreaterThan(before) })
    const recovery = f.requests.at(-1)!
    fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
    await f.answer(recovery, f.host[area])
    await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
    expect(document.querySelector(`[data-prism-${area}-opt="true"]`)!.getAttribute('aria-pressed')).toBe('true')
    await f.answer(f.mutations()[1]!)
    expect(f.host[area].enabled).toBe(true)
    expect(document.querySelector(`[data-prism-${area}-opt="true"]`)!.getAttribute('aria-pressed')).toBe('true')
  })

  it.each(['wallpaper', 'suggester'] as const)('finishes %s reconciliation after panel closure before hydrating the reopened panel', async (area) => {
    const f = plugin()
    const first = f.mount()
    await f.hydrated()
    const changed = vi.fn<(event: Event) => void>()
    window.addEventListener(`dsh:prism:${area}-config`, changed)
    try {
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      f.commit(f.mutations()[0]!)
      first.unmount()
      f.mount()
      f.transport.holdReads = true
      const before = f.requests.length
      await act(async () => { f.mutations()[0]!.response.reject(new Error('closed panel lost acknowledgement')) })
      await waitFor(() => { expect(f.requests.length).toBeGreaterThan(before) })
      const recovery = f.requests.at(-1)!
      expect(recovery.action).toBe('get-config')
      expect(recovery.area).toBe(area)
      f.transport.holdReads = false
      await f.answer(recovery, f.host[area])
      await waitFor(() => {
        expect(document.querySelector(`[data-prism-${area}-opt="true"]`)!.getAttribute('aria-pressed')).toBe('true')
      })
      expect(changed).toHaveBeenCalledOnce()
      expect((changed.mock.calls[0]![0] as CustomEvent<{ enabled: boolean }>).detail.enabled).toBe(true)
      expect(f.mutations()).toHaveLength(1)
      expect(screen.queryByText(t('operationError'))).toBeNull()
    } finally { window.removeEventListener(`dsh:prism:${area}-config`, changed) }
  })

  it.each(['wallpaper', 'suggester'] as const)('publishes confirmed %s state after a lost response while retaining the error and unsaved draft', async (area) => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    const changed = vi.fn<(event: Event) => void>()
    window.addEventListener(`dsh:prism:${area}-config`, changed)
    try {
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      f.commit(f.mutations()[0]!)
      fireEvent.change(pathInput(), { target: { value: 'D:/draft-after-submit.png' } })
      await act(async () => { f.mutations()[0]!.response.reject(new Error('response lost after host commit')) })
      await waitFor(() => { expect(changed).toHaveBeenCalledOnce() })
      expect((changed.mock.calls[0]![0] as CustomEvent<{ enabled: boolean }>).detail.enabled).toBe(true)
      expect(screen.getByText('response lost after host commit')).toBeTruthy()
      expect(screen.getByText(t('operationError'))).toBeTruthy()
      expect(pathInput().value).toBe('D:/draft-after-submit.png')
      expect(screen.queryByText('Wallpaper applied')).toBeNull()
      expect(f.mutations()).toHaveLength(1)
    } finally { window.removeEventListener(`dsh:prism:${area}-config`, changed) }
  })

  it.each(['wallpaper', 'suggester'] as const)('confirms a committed %s write before a newer queued write and preserves the draft', async (area) => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    const states: boolean[] = []
    const changed = (event: Event) => { states.push((event as CustomEvent<{ enabled: boolean }>).detail.enabled) }
    window.addEventListener(`dsh:prism:${area}-config`, changed)
    try {
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      f.commit(f.mutations()[0]!)
      f.transport.holdReads = true
      const before = f.requests.length
      await act(async () => { f.mutations()[0]!.response.reject(new Error('acknowledgement lost after commit')) })
      await waitFor(() => { expect(f.requests.length).toBeGreaterThan(before) })
      const recovery = f.requests.at(-1)!
      expect(recovery.action).toBe('get-config')
      expect(recovery.area).toBe(area)
      expect(states).toEqual([])
      expect(screen.getByText(t('operationError'))).toBeTruthy()
      fireEvent.change(pathInput(), { target: { value: 'D:/unsaved-draft.png' } })
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="false"]`)!)
      expect(f.mutations()).toHaveLength(1)
      await f.answer(recovery, f.host[area])
      await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
      expect(states).toEqual([true])
      expect(pathInput().value).toBe('D:/unsaved-draft.png')
      await f.answer(f.mutations()[1]!)
      expect(states).toEqual([true, false])
      expect(f.host[area].enabled).toBe(false)
      expect(pathInput().value).toBe('D:/unsaved-draft.png')
    } finally { window.removeEventListener(`dsh:prism:${area}-config`, changed) }
  })

  it.each(['wallpaper', 'suggester'] as const)('retains the %s operation error if the confirming read is unavailable and keeps the lane usable', async (area) => {
    const f = plugin()
    f.mount()
    await f.hydrated()
    const changed = vi.fn<(event: Event) => void>()
    window.addEventListener(`dsh:prism:${area}-config`, changed)
    try {
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="true"]`)!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(1) })
      f.transport.holdReads = true
      const before = f.requests.length
      await act(async () => { f.mutations()[0]!.response.reject(new Error('save outcome unknown')) })
      await waitFor(() => { expect(f.requests.length).toBeGreaterThan(before) })
      await act(async () => { f.requests.at(-1)!.response.reject(new Error('confirming read offline')) })
      expect(screen.getByText('save outcome unknown')).toBeTruthy()
      expect(screen.queryByText('Wallpaper applied')).toBeNull()
      expect(changed).not.toHaveBeenCalled()
      fireEvent.click(document.querySelector(`[data-prism-${area}-opt="false"]`)!)
      await waitFor(() => { expect(f.mutations()).toHaveLength(2) })
      await f.answer(f.mutations()[1]!)
      expect(changed).toHaveBeenCalledOnce()
      expect(screen.queryByText(t('operationError'))).toBeNull()
    } finally { window.removeEventListener(`dsh:prism:${area}-config`, changed) }
  })
})
