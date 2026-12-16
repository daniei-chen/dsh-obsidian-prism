// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { translatePrism } from '../src/theme/shared/i18n.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { WALLPAPER_RUNTIME_STATUS_EVENT } from '../src/theme/shared/wallpaper-runtime-status.ts'

const mutationIdMatcher: unknown = expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i)

const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const profileA = { id: 'a', name: 'Profile A', baseUrl: 'https://a.example/v1', model: 'model-a', hasApiKey: true, maskedApiKey: '***a' }
const profileB = { id: 'b', name: 'Profile B', baseUrl: 'https://b.example/v1', model: 'model-b', hasApiKey: true, maskedApiKey: '***b' }
const saved = { ok: true, profiles: [profileA, profileB], activeProfileId: 'a', translateTitles: false, translateToolSummaries: false }
const savedSuggester = { ok: true, profiles: [profileA, profileB], activeProfileId: 'a', enabled: false, ttlMinutes: 15, modelsByProfile: { a: 'model-a', b: 'model-b' } }
const savedWallpaper = { ok: true, enabled: false, mediaPath: 'D:/saved.png', mediaType: 'image', opacity: 0.28, blurPx: 4, dimOverlay: 0.45, fit: 'cover', pauseOnBlur: true }
const t = (key: Parameters<typeof translatePrism>[1]): string => translatePrism('en', key)

function mountSettings(manualHydration = false, withImport = false, telemetryModule: 'auto' | 'on' | 'off' = 'auto', nativeHost = false, thoughtTranslate: 'ai'|'machine'|'off' = 'off') {
  const lane = createPrismSettingsMutationLane()
  lanes.push(lane)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment('en', 'dark')
  instance.actions.syncSettings({ ...instance.store.getSnapshot().settings, telemetryModule, thoughtTranslate }, 'memory', 0)
  const requests: Array<{
    route: string
    action: string
    params: Record<string, unknown>
    signal?: AbortSignal | null
    response: ReturnType<typeof deferred<Response>>
  }> = []
  const fetchMock = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
    const route = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    const body = JSON.parse(typeof options?.body === 'string' ? options.body : '{}') as { action: string; params?: Record<string, unknown> }
    const response = deferred<Response>()
    requests.push({ route, action: body.action, params: body.params ?? {}, signal: options?.signal, response })
    if (body.action === 'get-config' && !manualHydration) {
      return new Response(JSON.stringify(route.includes('/thought/') ? saved : route.includes('/suggester/') ? savedSuggester : savedWallpaper))
    }
    return response.promise
  })
  vi.stubGlobal('fetch', fetchMock)
  const resetDefaults = vi.fn(async () => {})
  const props = {
    nativeHost,
    previewWallpaperVisual: vi.fn((_field: string, _value: number) => vi.fn()),
    runSettingsOperation: lane.run,
    ...lane.revisions,
    useStore: (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) => select(instance.store.getSnapshot())) as never,
    useSessions: (() => undefined) as never,
    useWorkspaces: (() => undefined) as never,
    actions: instance.actions as never,
    close: vi.fn(),
    setField: vi.fn(),
    applyPreset: vi.fn(),
    exportConfig: vi.fn(() => '{}'),
    importConfig: vi.fn(async () => ({ ok: true as const, settings: {}, ...(withImport ? { thought: { profiles: [{ name: 'Imported', baseUrl: 'https://import.example/v1', model: 'imported' }] } } : {}) })),
    resetDefaults,
    loadLocalFonts: vi.fn(async () => []),
  }
  const view = render(<PrismSettingsSection {...props} />)
  return { ...view, requests, props, fetchMock, invalidateServices: instance.actions.invalidateServices,
    mutations: () => requests.filter(request => request.action !== 'get-config') }
}

function thoughtTab(): void { fireEvent.click(screen.getByRole('tab', { name: t('tabThought') })) }
function configTab(): void { fireEvent.click(screen.getByRole('tab', { name: t('tabConfig') })) }
function betaTab(): void {
  fireEvent.click(screen.getByRole('tab', { name: t('tabBeta') }))
  const fold = document.querySelector<HTMLDetailsElement>('[data-prism-wallpaper-quick-tune]')
  if (fold) fold.open = true
}
function input(name: string): HTMLInputElement { return screen.getByPlaceholderText(name) }
function keyInput(): HTMLInputElement { return screen.getByPlaceholderText(/^API Key/) }
function wallpaperPath(): HTMLInputElement { return input(t('wallpaperPathTitle')) }
function wallpaperRange(key: 'wallpaperOpacityTitle' | 'wallpaperBlurTitle' | 'wallpaperDimTitle'): HTMLInputElement {
  return screen.getByRole('slider', { name: name => name.startsWith(t(key)) })
}
function applyWallpaper(): void { fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!) }
async function hydrateBeta(): Promise<void> {
  betaTab()
  await waitFor(() => {
    expect(wallpaperPath().value).toBe(savedWallpaper.mediaPath)
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('model-a')
  })
}
async function settle(request: ReturnType<typeof mountSettings>['requests'][number], body: Record<string, unknown>): Promise<void> {
  await act(async () => { request.response.resolve(new Response(JSON.stringify(body))) })
}

afterEach(() => {
  cleanup()
  for (const lane of lanes.splice(0)) lane.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Prism settings response ordering', () => {
  it('offers live playback for a saved scene recording without loading or scanning Steam', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true))
    const sceneId = '123456'
    const wholeState = { ...savedWallpaper, enabled: true, mediaPath: 'D:/rendered.mp4', mediaType: 'video',
      steamRoot: 'D:/Workshop', steamSceneId: sceneId, revision: 'wall-video' }
    await settle(fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!, wholeState)
    expect(wallpaperPath().value).toBe(wholeState.mediaPath)
    expect(document.querySelector('[data-prism-scene-properties]')?.textContent).toBe('Scene properties')
    fireEvent.click(await screen.findByRole('button', { name: 'Scene properties' }))
    await settle(fixture.requests.find(request => request.action === 'get-scene-properties')!, {
      ok: true, properties: [], liveAvailable: true, bakeAvailable: false, revision: 'wall-video',
    })
    const resume = screen.getByRole('button', { name: 'Switch back to live scene' })
    fireEvent.click(resume)
    expect((resume.closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
    await waitFor(() => expect(fixture.requests.find(request => request.action === 'switch-scene-mode')?.params)
      .toMatchObject({ id: sceneId, mode: 'live-wgc', expectedRevision: 'wall-video' }))
    await settle(fixture.requests.find(request => request.action === 'switch-scene-mode')!, {
      ...wholeState, mediaPath: 'D:/cover.png', mediaType: 'image', revision: 'wall-live',
    })
    await waitFor(() => expect(fixture.requests.filter(request => request.action === 'get-scene-properties')).toHaveLength(2))
    await settle(fixture.requests.filter(request => request.action === 'get-scene-properties').at(-1)!, {
      ok: true, properties: [], liveAvailable: false, bakeAvailable: true, revision: 'wall-live',
    })
    expect(screen.getByRole('button', { name: 'Record 15 seconds and set as wallpaper' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Switch back to live scene' })).toBeNull()
    expect(fixture.requests.some(request => request.action === 'scan-steam')).toBe(false)
  })

  it('applies a matching scene recording through the settings lane without starting a recorder', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true))
    const sceneId = '123456'
    const cover = { ...savedWallpaper, enabled: true, mediaPath: 'D:/Workshop/cover.png', steamRoot: 'D:/Workshop',
      steamSceneId: sceneId, revision: 'wall-cover' }
    await settle(fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!, cover)
    fireEvent.click(await screen.findByRole('button', { name: 'Scene properties' }))
    await settle(fixture.requests.find(request => request.action === 'get-scene-properties')!, {
      ok: true, properties: [], cachedRecording: true, bakeAvailable: false, revision: 'wall-cover',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Use existing recording' }))
    await waitFor(() => expect(fixture.requests.find(request => request.action === 'apply-baked-scene')?.params)
      .toMatchObject({ id: sceneId, expectedRevision: 'wall-cover' }))
    await settle(fixture.requests.find(request => request.action === 'apply-baked-scene')!, {
      ...cover, mediaPath: 'D:/rendered.mp4', mediaType: 'video', revision: 'wall-recording',
    })
    expect(wallpaperPath().value).toBe('D:/rendered.mp4')
    expect(fixture.requests.some(request => request.action === 'bake-scene')).toBe(false)
  })

  it('retains recent-wallpaper undo when another beta operation is queued before the delete response', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true))
    const entry = { id: 'recent-0123456789abcdef01234567', path: 'D:/saved.png', kind: 'image', name: 'Saved image', addedAt: 1 }
    await settle(fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!, {
      ...savedWallpaper, revision: 'wall-a', library: { recent: [entry], favorites: [] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Remove from Recent' }))
    const builtin = document.querySelector('[data-prism-wallpaper-gallery-card="builtin-liquid-mica"]')!.parentElement!
    fireEvent.click(builtin.querySelector('[aria-label="Favorite"]')!)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    await settle(fixture.mutations()[0], { ...savedWallpaper, revision: 'wall-b', library: { recent: [], favorites: [] },
      removed: true, undoToken: 'recent-undo', expiresAt: Date.now() + 20_000 })
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    await settle(fixture.mutations()[1], { ...savedWallpaper, revision: 'wall-c', library: { recent: [], favorites: ['builtin:liquid-mica'] } })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(3))
    expect(fixture.mutations()[2]).toMatchObject({ action: 'restore-recent', params: { undoToken: 'recent-undo', expectedRevision: 'wall-c' } })
    await settle(fixture.mutations()[2], { ...savedWallpaper, revision: 'wall-d', restored: true,
      library: { recent: [entry], favorites: ['builtin:liquid-mica'] } })
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(document.querySelector(`[data-prism-wallpaper-gallery-card="recent-${entry.id}"]`)).not.toBeNull()
  })

  it('reads the native revision before an immediate wallpaper save when initial settings hydration is still pending', async () => {
    const fixture = mountSettings(true, false, 'auto', true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true) })
    const before = fixture.requests.filter(request => request.route.includes('/wallpaper/')).length
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/new-native.png' } })
    applyWallpaper()
    await waitFor(() => { expect(fixture.requests.filter(request => request.route.includes('/wallpaper/'))).toHaveLength(before + 1) })
    const fresh = fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!
    expect(fresh.action).toBe('get-config')
    expect(fixture.mutations()).toHaveLength(0)
    await settle(fresh, { ...savedWallpaper, revision: 'native-first' })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    expect(fixture.mutations()[0]!.params.expectedRevision).toBe('native-first')
    expect(fixture.mutations()[0]!.params.mediaPath).toBe('D:/new-native.png')
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, mediaPath: 'D:/new-native.png', revision: 'native-saved' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('rejects a stale translation draft after peer hydration, preserves it and retries only on a new Save', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true) })
    await settle(fixture.requests.filter(request => request.route.includes('/thought/')).at(-1)!, { ...saved, revision: 'thought-a' })
    fireEvent.change(input('Profile Name'), { target: { value: 'My unsaved profile' } })
    configTab()
    thoughtTab()
    await act(async () => {})
    const peer = { ...saved, revision: 'thought-b', profiles: [{ ...profileA, name: 'Peer profile' }, profileB] }
    await settle(fixture.requests.filter(request => request.route.includes('/thought/')).at(-1)!, peer)
    expect(input('Profile Name').value).toBe('My unsaved profile')
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    expect(fixture.mutations()[0]!.params.expectedRevision).toBe('thought-a')
    await settle(fixture.mutations()[0]!, { ...peer, ok: false, code: 'settings-conflict', error: 'Review your draft' })
    expect(input('Profile Name').value).toBe('My unsaved profile')
    expect(screen.getByRole('alert').textContent).toBe(t('settingsConflict'))
    expect(fixture.mutations()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params.expectedRevision).toBe('thought-b')
    await settle(fixture.mutations()[1]!, { ...saved, revision: 'thought-c' })
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('advances queued TTL edits through acknowledged local revisions', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/suggester/'))).toBe(true) })
    await settle(fixture.requests.filter(request => request.route.includes('/suggester/')).at(-1)!, { ...savedSuggester, revision: 'suggest-a' })
    fireEvent.change(screen.getByLabelText(t('suggesterTtlTitle')), { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText(t('suggesterTtlTitle')), { target: { value: '30' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    expect(fixture.mutations()[0]!.params.expectedRevision).toBe('suggest-a')
    await settle(fixture.mutations()[0]!, { ...savedSuggester, ttlMinutes: 20, revision: 'suggest-b' })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params).toEqual({ ttlMinutes: 30, expectedRevision: 'suggest-b', mutationId: mutationIdMatcher })
    await settle(fixture.mutations()[1]!, { ...savedSuggester, ttlMinutes: 30, revision: 'suggest-c' })
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterTtlTitle')).value).toBe('30')
  })

  it('preserves a dirty wallpaper path baseline through peer refresh and an explicit conflict', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true) })
    await settle(fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!, { ...savedWallpaper, revision: 'wall-a' })
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/my-draft.png' } })
    configTab()
    betaTab()
    await act(async () => {})
    const peer = { ...savedWallpaper, revision: 'wall-b', mediaPath: 'D:/peer.png' }
    await settle(fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!, peer)
    expect(wallpaperPath().value).toBe('D:/my-draft.png')
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    expect(fixture.mutations()[0]!.params.expectedRevision).toBe('wall-a')
    await settle(fixture.mutations()[0]!, { ...peer, ok: false, code: 'settings-conflict', error: 'Wallpaper changed' })
    expect(wallpaperPath().value).toBe('D:/my-draft.png')
    expect(screen.getByRole('alert').textContent).toBe(t('settingsConflict'))
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params.expectedRevision).toBe('wall-b')
    await settle(fixture.mutations()[1]!, { ...savedWallpaper, mediaPath: 'D:/my-draft.png', revision: 'wall-c' })
    expect(wallpaperPath().value).toBe('D:/my-draft.png')
  })

  it.each(['off','ai','machine'] as const)('diagnoses only %s without echoing a proxy draft or reporting an unrelated success', async mode => {
    const fixture = mountSettings(false, false, 'auto', true, mode)
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    fireEvent.change(screen.getByLabelText(t('thoughtProxyModeTitle')), {target:{value:'custom'}})
    fireEvent.change(input(t('thoughtProxyUrlTitle')), {target:{value:'http://example:fixture-pass@proxy.invalid'}})
    fireEvent.click(screen.getByRole('button',{name:t('thoughtDiagnoseBtn')}))
    if (mode === 'off') { expect(fixture.mutations()).toHaveLength(0); return }
    const query=fixture.mutations()[0]!
    expect(query.params).toEqual(mode==='ai'?{mode,profileId:'a'}:{mode})
    await settle(query,{ok:true,machine:{ok:true},ai:{ok:false},latencyMs:12,proxyMode:'direct'})
    const grid = () => document.querySelector('[data-prism-thought-diagnose-grid]')
    expect(grid()?.textContent).toContain(mode==='ai'?t('operationError'):'OK')
    expect(grid()?.textContent).toContain('12 ms')
    expect(grid()?.textContent).toContain(t('thoughtProxyDirect'))
    expect(grid()?.textContent).not.toContain('fixture-pass')
    fireEvent.change(input('Model Name'), {target:{value:'another-model'}})
    expect(grid()).toBeNull()
  })

  it('distinguishes catalog results from translation and hides provider diagnostics', async () => {
    const fixture = mountSettings(false, false, 'auto', true, 'ai')
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const button = screen.getByRole<HTMLButtonElement>('button', { name: t('thoughtDiagnoseBtn') })
    for (const [branch, expected] of [
      [{ ok: true, status: 200, catalog: 'listed' }, 'thoughtDiagListed'],
      [{ ok: true, status: 200, catalog: 'unlisted' }, 'thoughtDiagUnlisted'],
      [{ ok: true, status: 200, catalog: 'empty' }, 'thoughtDiagEmpty'],
      [{ ok: true, status: 200 }, 'thoughtDiagUnknown'],
      [{ ok: false, status: 403 }, 'thoughtDiagAuth'],
      [{ ok: false, status: 429 }, 'thoughtDiagRetry'],
      [{ ok: false, status: 200 }, 'thoughtDiagEndpoint'],
      [{ ok: false, status: 0, skipped: true, reason: 'missing-model' }, 'thoughtDiagSetup'],
    ] as const) {
      const previous = fixture.mutations().length
      fireEvent.click(button)
      expect(button.disabled).toBe(true)
      fireEvent.click(button)
      expect(fixture.mutations()).toHaveLength(previous + 1)
      await settle(fixture.mutations()[previous]!, { ok: branch.ok, ai: { ...branch, error: 'private-response', model: 'private-model' } })
      const grid = document.querySelector('[data-prism-thought-diagnose-grid]')!
      expect(grid.textContent).toContain(t(expected))
      if (branch.status) expect(grid.textContent).toContain('HTTP ' + branch.status)
      else expect(grid.textContent).not.toContain('HTTP 0')
      if (branch.ok) expect(grid.textContent).toContain(t('thoughtDiagTestHint'))
      expect(grid.textContent).not.toMatch(/private-|\bOK\b/)
      expect(button.disabled).toBe(false)
    }
  })

  it('releases a superseded diagnostic immediately and ignores its late reply', async () => {
    const fixture = mountSettings(false, false, 'auto', true, 'ai')
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const button = screen.getByRole<HTMLButtonElement>('button', { name: t('thoughtDiagnoseBtn') })
    fireEvent.click(button)
    fireEvent.change(input('Model Name'), { target: { value: 'edited' } })
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    await settle(fixture.mutations()[0]!, { ok: true, ai: { ok: true, catalog: 'listed' } })
    expect(button.disabled).toBe(true)
    expect(document.querySelector('[data-prism-thought-diagnose-grid]')).toBeNull()
    await settle(fixture.mutations()[1]!, { ok: false, ai: { ok: false, status: 401 } })
    expect(screen.getByText(t('thoughtDiagAuth'))).toBeTruthy()
  })

  it('saves multiline translation instructions independently and guards composition, repeats and stale replies', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true))
    const state = { ...saved, revision:'v1', stylePreset:'custom',customPrompt:'old' }
    await settle(fixture.requests.find(request => request.route.includes('/thought/'))!,state)
    const prompt = screen.getByRole<HTMLTextAreaElement>('textbox',{name:t('thoughtCustomPromptTitle')})
    const save = document.querySelector<HTMLButtonElement>('[data-prism-thought-prompt-save]')!
    const policy = 'Keep this line\n\n    Preserve this indentation.\n' + '注'.repeat(2010)
    fireEvent.change(input('Model Name'),{target:{value:'unsaved-default'}})
    fireEvent.change(keyInput(),{target:{value:'unsaved-credential'}})
    fireEvent.change(prompt,{target:{value:`  ${policy}  `}})
    fireEvent.compositionStart(prompt)
    fireEvent.keyDown(prompt,{key:'s', ctrlKey:true})
    fireEvent.compositionEnd(prompt)
    fireEvent.keyDown(prompt,{key:'s', ctrlKey:true, keyCode:229})
    fireEvent.keyDown(prompt,{key:'s', ctrlKey:true, isComposing:true})
    fireEvent.keyDown(prompt,{key:'s', metaKey:true, repeat:true})
    await act(async () => {})
    expect(fixture.mutations()).toHaveLength(0)
    expect(fireEvent.keyDown(prompt,{key:'S',metaKey:true})).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0].params).toEqual({stylePreset:'custom',customPrompt:policy,expectedRevision:'v1',mutationId:mutationIdMatcher})
    fireEvent.change(prompt,{target:{value:'newer draft'}})
    await settle(fixture.mutations()[0],{...state,revision:'v2',customPrompt:policy})
    expect(prompt.value).toBe('newer draft')
    expect(input('Model Name').value).toBe('unsaved-default')
    expect(keyInput().value).toBe('unsaved-credential')
    fireEvent.click(save)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    expect(fixture.mutations()[1].params.expectedRevision).toBe('v2')
    await settle(fixture.mutations()[1],{...state,ok:false,code:'settings-conflict',revision:'peer',customPrompt:'peer text'})
    expect(prompt.value).toBe('newer draft')
    expect(await screen.findByText(t('settingsConflict'))).toBeTruthy()
    fireEvent.keyDown(prompt,{key:'s',ctrlKey:true})
    await waitFor(() => expect(fixture.mutations()).toHaveLength(3))
    expect(fixture.mutations()[2].params).toEqual({stylePreset:'custom',customPrompt:'newer draft',expectedRevision:'peer',mutationId:mutationIdMatcher})
    await settle(fixture.mutations()[2],{...state,revision:'v3',customPrompt:'newer draft'})
  })

  it('rolls back only a rejected translation style while preserving unrelated endpoint and prompt drafts', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true))
    const state = { ...saved, revision:'style-a', stylePreset:'custom', customPrompt:'confirmed' }
    await settle(fixture.requests.find(request => request.route.includes('/thought/'))!,state)
    const style = screen.getByLabelText<HTMLSelectElement>(t('thoughtStylePresetTitle'))
    const prompt = () => screen.getByRole<HTMLTextAreaElement>('textbox',{name:t('thoughtCustomPromptTitle')})
    fireEvent.change(prompt(), {target:{value:'local\npolicy'}})
    fireEvent.change(input('Model Name'), {target:{value:'unsaved-model'}})
    fireEvent.change(keyInput(), {target:{value:'unsaved-key'}})
    fireEvent.change(style, {target:{value:'concise'}})
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    await settle(fixture.mutations()[0], {ok:false, error:'style denied'})
    expect(style.value).toBe('custom')
    expect(prompt().value).toBe('local\npolicy')
    expect(input('Model Name').value).toBe('unsaved-model')
    expect(keyInput().value).toBe('unsaved-key')
    expect(screen.getByRole('alert').textContent).toContain('style denied')
  })

  it('preserves an unsaved custom prompt across preset changes and does not save it with endpoint settings', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true))
    const state = { ...saved, revision:'r1', stylePreset:'custom', customPrompt:'saved prompt', cacheSize:7 }
    await settle(fixture.requests.find(request => request.route.includes('/thought/'))!,state)
    const prompt = () => screen.queryByRole<HTMLTextAreaElement>('textbox',{name:t('thoughtCustomPromptTitle')})
    const style = screen.getByLabelText(t('thoughtStylePresetTitle'))
    const count = () => document.querySelector('[data-prism-thought-cache]')?.getAttribute('data-count')
    expect(count()).toBe('7')
    fireEvent.change(prompt()!,{target:{value:'draft\nline 2'}})
    fireEvent.click(screen.getByRole('button',{name:t('thoughtSaveBtn')}))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0].params).not.toHaveProperty('customPrompt')
    expect(fixture.mutations()[0].params).not.toHaveProperty('stylePreset')
    await settle(fixture.mutations()[0],{...state,revision:'r2'})
    expect(prompt()?.value).toBe('draft\nline 2')
    fireEvent.change(style,{target:{value:'concise'}})
    expect(prompt()).toBeNull()
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    expect(fixture.mutations()[1].params).toEqual({stylePreset:'concise',expectedRevision:'r2',mutationId:mutationIdMatcher})
    await settle(fixture.mutations()[1],{...state,revision:'r3',stylePreset:'concise',cacheSize:0})
    expect(count()).toBe('0')
    fireEvent.change(style,{target:{value:'custom'}})
    await waitFor(() => expect(fixture.mutations()).toHaveLength(3))
    await settle(fixture.mutations()[2],{...state,revision:'r4'})
    expect(prompt()?.value).toBe('draft\nline 2')
  })

  it('saves only the translation binding, retains a newer edit and restores the shared model on clear', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true))
    await settle(fixture.requests.find(request => request.route.includes('/thought/'))!, { ...saved, revision:'rev-a', translationModels:{} })
    const field = screen.getByRole<HTMLInputElement>('textbox', {name:'Translation-only model'})
    const save = document.querySelector<HTMLButtonElement>('[data-prism-thought-translation-save]')!
    const effective = () => document.querySelector('[data-prism-thought-translation-effective]')?.textContent
    expect(effective()).toContain('model-a')
    fireEvent.change(input('Model Name'), {target:{ value:'other-unsaved-model' }})
    fireEvent.change(keyInput(), {target:{ value:'other-unsaved-key' }})
    fireEvent.change(field, {target:{ value:'translation-a' }})
    fireEvent.click(save)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0].params).toEqual({translationProfileId:'a', translationModel:'translation-a', expectedRevision:'rev-a',mutationId:mutationIdMatcher})
    fireEvent.change(field, {target:{value:'new-edit'}})
    await settle(fixture.mutations()[0],{...saved, revision:'rev-b',translationModels:{a:'translation-a'}})
    expect(effective()).toContain('translation-a')
    expect(field.value).toBe('new-edit')
    expect(input('Model Name').value).toBe('other-unsaved-model')
    expect(keyInput().value).toBe('other-unsaved-key')
    fireEvent.change(field, {target:{value:''}})
    fireEvent.click(save)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    expect(fixture.mutations()[1].params).toEqual({translationProfileId:'a',translationModel:'',expectedRevision:'rev-b',mutationId:mutationIdMatcher})
    await settle(fixture.mutations()[1],{...saved, revision:'rev-c',translationModels:{}})
    expect(effective()).toContain('model-a')
    expect(save.disabled).toBe(true)
  })

  it('preserves a new profile, endpoint, model and typed key when initial hydration arrives late', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtProfileNewBtn') }))
    fireEvent.change(input('Profile Name'), { target: { value: 'Unsaved' } })
    fireEvent.change(input('API Base URL'), { target: { value: 'https://draft.example/v1' } })
    fireEvent.change(input('Model Name'), { target: { value: 'draft-model' } })
    fireEvent.change(keyInput(), { target: { value: 'synthetic-draft-key' } })
    const hydration = fixture.requests.filter(request => request.route.includes('/thought/')).at(-1)!
    await settle(hydration, saved)
    expect(input('Profile Name').value).toBe('Unsaved')
    expect(input('API Base URL').value).toBe('https://draft.example/v1')
    expect(input('Model Name').value).toBe('draft-model')
    expect(keyInput().value).toBe('synthetic-draft-key')
  })

  it('keeps the confirmed fallback when an old suggester read arrives after a profile change', async () => {
    const f = mountSettings(true, false, 'auto', true, 'ai')
    thoughtTab()
    await waitFor(() => expect(f.requests.some(r => r.route.includes('/thought/'))).toBe(true))
    const earlier = f.requests.filter(r => r.route.includes('/suggester/')).at(-1)!
    const profiles = [profileA, { ...profileB, name: profileA.name }]
    const state = { ...saved, revision:'before-disable', profiles, profileBindings:{thought:'a',suggester:'a',promptEnhancer:'a'} }
    await settle(f.requests.filter(r => r.route.includes('/thought/')).at(-1)!, state)
    const binding = (feature:string) => document.querySelector('[data-prism-service-binding="' + feature + '"]')!
    const selected = (feature:string) => binding(feature).querySelector('bdi')?.textContent
    expect(selected('thought')).toBe('Profile A · #1')
    fireEvent.click(document.querySelector('[data-prism-thought-disable-profile]')!)
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    const fallback = { ...state, revision:'after-disable', profiles:[{...profileA,enabled:false},profiles[1]], activeProfileId:'b', undoToken:'fixture',
      profileBindings:{thought:'b',suggester:'b',promptEnhancer:'a'} }
    await settle(f.mutations()[0]!, fallback)
    expect(selected('thought')).toBe('Profile A · #2')
    expect(selected('suggester')).toBe('Profile A · #2')
    expect(selected('promptEnhancer')).toBe('Profile A · #1')
    expect(binding('promptEnhancer').hasAttribute('data-unavailable')).toBe(true)
    await settle(earlier, savedSuggester)
    expect(selected('suggester')).toBe('Profile A · #2')
    fireEvent.click(document.querySelector('[data-prism-thought-undo-profile]')!)
    await waitFor(() => expect(f.mutations()).toHaveLength(2))
    await settle(f.mutations()[1]!, {...state,restored:true})
    expect(selected('suggester')).toBe('Profile A · #1')
    expect(binding('promptEnhancer').hasAttribute('data-unavailable')).toBe(false)
    fireEvent.change(input('Profile Name'), {target:{value:'unsubmitted'}})
    expect(selected('thought')).toBe('Profile A · #1')
    expect(document.querySelector('[data-prism-profile-bindings]')?.textContent).not.toContain('***')
  })

  it('keeps an edited service until the user chooses to stay, discard or save before leaving', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const selection = screen.getByLabelText<HTMLSelectElement>(t('thoughtProfileSelectLabel'))
    const attempt = () => fireEvent.change(selection, { target: { value: 'b' } })
    fireEvent.change(input('Model Name'), { target: { value: 'my-model' } })
    fireEvent.change(keyInput(), { target: { value: 'unsaved-local-key' } })
    attempt()
    expect(selection.value).toBe('a')
    expect(f.mutations()).toHaveLength(0)
    expect(document.querySelector('[data-prism-profile-guard]')?.textContent).not.toContain('unsaved-local-key')
    fireEvent.click(document.querySelector('[data-prism-profile-stay]')!)
    expect(input('Model Name').value).toBe('my-model')
    expect(keyInput().value).toBe('unsaved-local-key')
    attempt()
    fireEvent.click(document.querySelector('[data-prism-profile-discard]')!)
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    expect(f.mutations()[0]!.params).toEqual({ activeProfileId: 'b', expectedRevision: '', mutationId: mutationIdMatcher })
    expect(keyInput().value).toBe('')
    await settle(f.mutations()[0]!, { ...saved, activeProfileId:'b' })
    expect(input('Model Name').value).toBe('model-b')
  })

  it('only switches profiles after an acknowledged save and uses the revision of that save', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const selection = screen.getByLabelText<HTMLSelectElement>(t('thoughtProfileSelectLabel'))
    fireEvent.change(input('Model Name'), { target: { value: 'edited-a' } })
    fireEvent.change(selection, { target: { value: 'b' } })
    const saveLeave = document.querySelector<HTMLButtonElement>('[data-prism-profile-save-leave]')!
    fireEvent.click(saveLeave)
    fireEvent.click(saveLeave)
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    expect(f.mutations()[0]!.params.upsertProfile).toMatchObject({ id:'a', model:'edited-a' })
    expect(selection.value).toBe('a')
    await settle(f.mutations()[0]!, { ok:false, error:'save refused' })
    expect(input('Model Name').value).toBe('edited-a')
    expect(selection.value).toBe('a')
    expect(f.mutations()).toHaveLength(1)
    fireEvent.click(document.querySelector('[data-prism-profile-save-leave]')!)
    await waitFor(() => expect(f.mutations()).toHaveLength(2))
    const confirmed = { ...saved, profiles:[{ ...profileA,model:'edited-a' },profileB], revision:'saved-a' }
    await settle(f.mutations()[1]!, confirmed)
    await waitFor(() => expect(f.mutations()).toHaveLength(3))
    expect(f.mutations()[2]!.params).toEqual({ activeProfileId:'b', expectedRevision:'saved-a', mutationId:mutationIdMatcher })
    await settle(f.mutations()[2]!, { ...confirmed, activeProfileId:'b', revision:'selected-b' })
    expect(selection.value).toBe('b')
    expect(input('Model Name').value).toBe('model-b')
  })

  it('does not navigate after a newer edit or an incomplete profile save', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const select = screen.getByLabelText<HTMLSelectElement>(t('thoughtProfileSelectLabel'))
    fireEvent.change(input('API Base URL'), {target:{value:''}})
    fireEvent.change(select, {target:{value:'b'}})
    fireEvent.click(document.querySelector('[data-prism-profile-save-leave]')!)
    expect(f.mutations()).toHaveLength(0)
    expect(select.value).toBe('a')
    fireEvent.change(input('API Base URL'), {target:{value:profileA.baseUrl}})
    fireEvent.change(input('Model Name'), {target:{value:'first'}})
    fireEvent.change(select, {target:{value:'b'}})
    fireEvent.click(document.querySelector('[data-prism-profile-save-leave]')!)
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    fireEvent.change(input('Model Name'), {target:{value:'newer'}})
    await settle(f.mutations()[0]!, { ...saved, profiles:[{ ...profileA, model:'first' },profileB] })
    expect(f.mutations()).toHaveLength(1)
    expect(input('Model Name').value).toBe('newer')
    expect(select.value).toBe('a')
    expect(document.querySelector('[data-prism-profile-guard]')).toBeNull()
  })

  it('filters the catalog locally without selecting a hidden entry or marking the profile dirty', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    fireEvent.click(screen.getByRole('button', { name:t('thoughtFetchModelsBtn') }))
    await settle(f.mutations()[0]!, { ok:true,models:['model-a', 'Vendor/Model-B', 'model-a'] })
    const filter = document.querySelector<HTMLInputElement>('[data-prism-thought-filter]')!
    const picker = document.querySelector<HTMLSelectElement>('[data-prism-thought-catalog]')!
    fireEvent.change(filter, { target:{value:'  vENdor/  '} })
    expect(Array.from(picker.options).filter(o=>o.value).map(o=>o.value)).toEqual(['Vendor/Model-B'])
    expect(picker.value).toBe('')
    fireEvent.change(filter, { target:{value:'missing'} })
    expect(picker.disabled).toBe(true)
    expect(input('Model Name').value).toBe('model-a')
    fireEvent.change(filter, { target:{value:''} })
    expect(picker.value).toBe('model-a')
    expect(f.mutations()).toHaveLength(1)
    fireEvent.change(screen.getByLabelText(t('thoughtProfileSelectLabel')), {target:{value:'b'}})
    expect(document.querySelector('[data-prism-profile-guard]')).toBeNull()
    expect(document.querySelector('[data-prism-thought-filter]')).toBeNull()
    await waitFor(() => expect(f.mutations()).toHaveLength(2))
  })

  it('clears only the saved service key without committing or discarding the open draft', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    fireEvent.change(input('API Base URL'), { target:{value:'https://draft.example/v1'} })
    fireEvent.change(keyInput(), { target:{value:'unsaved-only'} })
    fireEvent.click(screen.getByRole('button',{name:t('thoughtClearKeyBtn')}))
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    expect(f.mutations()[0]!.params.upsertProfile).toEqual({id:'a',clearApiKey:true})
    await settle(f.mutations()[0]!,{ ...saved,profiles:[{...profileA,hasApiKey:false,maskedApiKey:''},profileB] })
    expect(input('API Base URL').value).toBe('https://draft.example/v1')
    expect(keyInput().value).toBe('unsaved-only')
    expect(keyInput().placeholder).not.toContain(profileA.maskedApiKey)
    expect(document.querySelector('[data-prism-thought-clear-key]')).toBeNull()
  })

  it('keeps a pending deletion separate from saving edits, including Escape and duplicate names', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    fireEvent.change(input('Profile Name'),{target:{ value:profileB.name }})
    const remove = screen.getByRole('button',{name:t('thoughtProfileDeleteBtn')})
    fireEvent.click(remove)
    const stay = screen.getByRole('button',{name:t('thoughtStay')})
    expect(document.activeElement).toBe(stay)
    fireEvent.keyDown(stay,{key:'Escape'})
    expect(f.mutations()).toHaveLength(0)
    expect(input('Profile Name').value).toBe(profileB.name)
    fireEvent.click(remove)
    expect(document.querySelector('[data-prism-profile-save-leave]')).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:t('thoughtDiscard')}))
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    expect(f.mutations()[0]!.params).toEqual({ deleteProfileId:'a',expectedRevision:'',mutationId:mutationIdMatcher })
  })

  it('restricts reveal and copy to a new key, ignores stale clipboard replies and reports denial', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const pending = deferred<void>()
    const writeText = vi.fn().mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(document.querySelector('[data-prism-profile-copy-key]')).toBeNull()
    expect(document.querySelector('[data-prism-profile-reveal]')).toBeNull()
    const field = keyInput()
    expect(field.type).toBe('password')
    fireEvent.change(field,{target:{value:'  first-\u200Bfixture  '}})
    const copyKey = screen.getByRole('button', { name: t('thoughtCopyKey') })
    fireEvent.click(screen.getByRole('button',{name:t('thoughtShowKey')}))
    expect(field.type).toBe('text')
    fireEvent.keyDown(field,{key:'Escape'})
    expect(field.type).toBe('password')
    fireEvent.click(copyKey)
    expect(writeText).toHaveBeenCalledWith('first-fixture')
    fireEvent.change(field,{target:{value:'second-fixture'}})
    await act(async () => pending.resolve())
    expect(copyKey.textContent).toBe(t('thoughtCopyKey'))
    fireEvent.click(copyKey)
    await screen.findByText(t('thoughtCopyFailed'))
    expect(copyKey.textContent).toBe(t('thoughtCopyKey'))
    fireEvent.click(copyKey)
    await screen.findByText(t('thoughtCopiedKey'))
    expect(writeText).toHaveBeenLastCalledWith('second-fixture')
    expect(f.mutations()).toHaveLength(0)
  })

  it('scopes the profile save shortcut to the current service and focuses a missing key', async () => {
    const f = mountSettings()
    thoughtTab()
    await waitFor(() => expect(input('Model Name').value).toBe('model-a'))
    const model = input('Model Name')
    fireEvent.change(model,{target:{value:'   shared-\uFEFFchoice  '}})
    fireEvent.change(input('API Base URL'), { target:{value:'https://other.example/v1'} })
    fireEvent.keyDown(model, {key:'s',ctrlKey:true,isComposing:true})
    fireEvent.keyDown(model, {key:'s',ctrlKey:true,keyCode:229})
    fireEvent.keyDown(model, {key:'s',ctrlKey:true,repeat:true})
    expect(f.mutations()).toHaveLength(0)
    fireEvent.keyDown(model, {key:'s',metaKey:true})
    fireEvent.keyDown(model, {key:'s',ctrlKey:true})
    await waitFor(() => expect(f.mutations()).toHaveLength(1))
    const request = f.mutations()[0]!
    expect(request.params.upsertProfile).toMatchObject({ id:'a',model:'shared-choice',baseUrl:'https://other.example/v1' })
    expect(request.params.upsertProfile).not.toHaveProperty('apiKey')
    expect(request.params).not.toHaveProperty('customPrompt')
    await settle(request,{ok:false,error:'API key is required for non-local endpoints'})
    expect(f.mutations()).toHaveLength(1)
    expect(document.activeElement).toBe(keyInput())
    expect(keyInput().getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(keyInput(), {target:{value:'typed-only'}})
    expect(keyInput().hasAttribute('aria-invalid')).toBe(false)
  })

  it('uses the chosen protocol immediately and copies a separate draft without the stored or typed key', async () => {
    const fixture = mountSettings(true)
    thoughtTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/thought/'))).toBe(true))
    const profiles = [profileA, { ...profileB, protocol: 'anthropic' }]
    await settle(fixture.requests.filter(request => request.route.includes('/thought/')).at(-1)!, { ...saved, profiles })
    const selection = screen.getByLabelText<HTMLSelectElement>(t('thoughtProfileSelectLabel'))
    const protocol = screen.getByLabelText<HTMLSelectElement>('Auxiliary provider protocol')
    fireEvent.change(selection, { target: { value: 'b' } })
    expect(protocol.value).toBe('anthropic')
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    await settle(fixture.mutations()[0]!, { ...saved, profiles, activeProfileId: 'b' })
    fireEvent.change(keyInput(), { target: { value: 'draft-credential' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtFetchModelsBtn') }))
    const query = fixture.mutations()[1]!
    fireEvent.click(screen.getByRole('button', { name: t('thoughtProfileCopyBtn') }))
    expect(keyInput().value).toBe('draft-credential')
    fireEvent.click(document.querySelector('[data-prism-profile-discard]')!)
    expect(query.signal?.aborted).toBe(true)
    await settle(query, { ok: true, models: ['from-old-configuration'] })
    expect(selection.value).toBe('')
    expect(keyInput().value).toBe('')
    expect(keyInput().placeholder).not.toContain(profileB.maskedApiKey)
    expect(document.querySelector('[data-prism-thought-catalog]')).toBeNull()
    expect(input('Model Name').value).toBe(profileB.model)
    expect(input('API Base URL').value).toBe(profileB.baseUrl)
    expect(protocol.value).toBe('anthropic')
    expect(fixture.mutations()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(3))
    const upsert = fixture.mutations()[2]!.params.upsertProfile as Record<string, unknown>
    expect(upsert).toMatchObject({ baseUrl: profileB.baseUrl, model: profileB.model, protocol: 'anthropic' })
    expect(upsert).not.toHaveProperty('apiKey')
    expect(upsert.id).not.toBe('b')
  })

  it('keeps unsaved fields across tab rehydration and a delayed save acknowledgement', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.change(input('API Base URL'), { target: { value: 'https://new-draft.example/v1' } })
    fireEvent.change(input('Model Name'), { target: { value: 'new-draft-model' } })
    fireEvent.change(keyInput(), { target: { value: 'new-draft-key' } })
    configTab()
    thoughtTab()
    await settle(fixture.mutations()[0]!, saved)
    expect(input('API Base URL').value).toBe('https://new-draft.example/v1')
    expect(input('Model Name').value).toBe('new-draft-model')
    expect(keyInput().value).toBe('new-draft-key')
    expect(screen.queryByText('Saved')).toBeNull()
  })

  it('serializes saves and lets the newest failure own the status without losing its draft', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.change(input('Model Name'), { target: { value: 'second-edit' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    expect(fixture.mutations()).toHaveLength(1)
    await settle(fixture.mutations()[0]!, saved)
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(input('Model Name').value).toBe('second-edit')
    expect(screen.queryByText('Saved')).toBeNull()
    await settle(fixture.mutations()[1]!, { ok: false, error: 'cannot persist' })
    expect(screen.getByText(t('operationError'))).toBeTruthy()
    expect(input('Model Name').value).toBe('second-edit')
    expect(screen.queryByText('Saved')).toBeNull()
  })

  it.each(['reject', 'validation'] as const)('publishes thought toggles only after a successful host save (%s)', async (failure) => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    const changed = vi.fn()
    window.addEventListener('dsh:prism:thought-config', changed)
    try {
      const titleOn = document.querySelector<HTMLButtonElement>('[data-prism-thought-titles-opt="true"]')!
      fireEvent.click(titleOn)
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
      expect(changed).not.toHaveBeenCalled()
      expect(titleOn.getAttribute('aria-pressed')).toBe('false')
      if (failure === 'reject') await act(async () => { fixture.mutations()[0]!.response.reject(new Error('offline')) })
      else await settle(fixture.mutations()[0]!, { ok: false })
      expect(screen.getByText(t('operationError'))).toBeTruthy()
      expect(changed).not.toHaveBeenCalled()
      fireEvent.click(titleOn)
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
      await settle(fixture.mutations()[1]!, { ...saved, translateTitles: true })
      expect(titleOn.getAttribute('aria-pressed')).toBe('true')
      expect(changed).toHaveBeenCalledOnce()
      expect((changed.mock.calls[0]![0] as CustomEvent<{ translateTitles: boolean }>).detail.translateTitles).toBe(true)
    } finally { window.removeEventListener('dsh:prism:thought-config', changed) }
  })

  it('recovers the confirmed profile after selection fails', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.change(screen.getByLabelText('Active AI Profile'), { target: { value: 'b' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    await settle(fixture.mutations()[0]!, { ok: false })
    expect(screen.getByLabelText<HTMLSelectElement>('Active AI Profile').value).toBe('a')
    expect(input('API Base URL').value).toBe(profileA.baseUrl)
    expect(screen.getByText(t('operationError'))).toBeTruthy()
  })

  it('retains a selected profile draft and reports failure if it was edited before selection failed', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.change(screen.getByLabelText('Active AI Profile'), { target: { value: 'b' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.change(keyInput(), { target: { value: 'synthetic-key-for-b' } })
    await settle(fixture.mutations()[0]!, { ok: false })
    expect(input('API Base URL').value).toBe(profileB.baseUrl)
    expect(keyInput().value).toBe('synthetic-key-for-b')
    expect(screen.getByText(t('operationError'))).toBeTruthy()
  })

  it('keeps confirmed toggles when a profile save was queued before their acknowledgement', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(document.querySelector('[data-prism-thought-titles-opt="true"]')!)
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await settle(fixture.mutations()[0]!, { ...saved, translateTitles: true })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params).not.toHaveProperty('translateTitles')
    await settle(fixture.mutations()[1]!, { ...saved, translateTitles: true })
    expect(document.querySelector('[data-prism-thought-titles-opt="true"]')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('reconciles a transport failure with the host instead of assuming the selection rolled back', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.change(screen.getByLabelText('Active AI Profile'), { target: { value: 'b' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fixture.fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ ...saved, activeProfileId: 'b' })))
    await act(async () => { fixture.mutations()[0]!.response.reject(new Error('response lost after commit')) })
    expect(screen.getByLabelText<HTMLSelectElement>('Active AI Profile').value).toBe('b')
    expect(input('API Base URL').value).toBe(profileB.baseUrl)
    expect(screen.getByText(t('operationError'))).toBeTruthy()
    expect(screen.getByText('response lost after commit')).toBeTruthy()
  })

  it('holds the mutation lane until failure reconciliation finishes', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.change(input('Model Name'), { target: { value: 'queued-model' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    const recovery = deferred<Response>()
    const read = vi.fn(() => recovery.promise)
    fixture.fetchMock.mockImplementationOnce(read)
    await act(async () => { fixture.mutations()[0]!.response.reject(new Error('connection dropped')) })
    await waitFor(() => { expect(read).toHaveBeenCalledOnce() })
    expect(fixture.mutations()).toHaveLength(1)
    expect(input('Model Name').value).toBe('queued-model')
    await act(async () => { recovery.resolve(new Response(JSON.stringify(saved))) })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    await settle(fixture.mutations()[1]!, { ...saved, profiles: [{ ...profileA, model: 'queued-model' }], activeProfileId: 'a' })
    expect(input('Model Name').value).toBe('queued-model')
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('updates one newly created profile when two saves are queued before its ID is returned', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtProfileNewBtn') }))
    fireEvent.change(input('API Base URL'), { target: { value: 'http://127.0.0.1:11434/v1' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.change(input('Model Name'), { target: { value: 'second-edit' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    const created = { ...profileA, id: 'new-host-id', baseUrl: 'http://127.0.0.1:11434/v1' }
    await settle(fixture.mutations()[0]!, { ...saved, profiles: [created], activeProfileId: created.id })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params.upsertProfile).toMatchObject({ id: 'new-host-id', model: 'second-edit' })
    await settle(fixture.mutations()[1]!, { ...saved, profiles: [{ ...created, model: 'second-edit' }], activeProfileId: created.id })
    expect(input('Model Name').value).toBe('second-edit')
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it.each([false, true])('reuses a new draft UUID after a lost acknowledgement with failed recovery=%s', async (failedRecovery) => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtProfileNewBtn') }))
    fireEvent.change(input('API Base URL'), { target: { value: 'http://127.0.0.1:11434/v1' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    const first = fixture.mutations()[0]!.params.upsertProfile as { id: string; baseUrl: string }
    expect(first.id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i)
    fireEvent.change(input('Model Name'), { target: { value: 'queued-after-create' } })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    const created = { ...profileA, id: first.id, baseUrl: first.baseUrl }
    fixture.fetchMock.mockImplementationOnce(async () => {
      if (failedRecovery) throw new Error('confirming read unavailable')
      return new Response(JSON.stringify({ ...saved, profiles: [created], activeProfileId: first.id }))
    })
    await act(async () => { fixture.mutations()[0]!.response.reject(new Error('acknowledgement lost after commit')) })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params.upsertProfile).toMatchObject({ id: first.id, model: 'queued-after-create' })
    await settle(fixture.mutations()[1]!, { ...saved, profiles: [{ ...created, model: 'queued-after-create' }], activeProfileId: first.id })
    expect(input('Model Name').value).toBe('queued-after-create')
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('ignores an older model query after a newer save has failed and lets the lane recover', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtFetchModelsBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    await act(async () => { fixture.mutations()[1]!.response.reject(new Error('offline')) })
    expect(screen.getByText(t('operationError'))).toBeTruthy()
    await settle(fixture.mutations()[0]!, { ok: true, models: ['stale-query-model'] })
    expect(screen.getByText(t('operationError'))).toBeTruthy()
    expect(input('Model Name').value).toBe('model-a')
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(3) })
    await settle(fixture.mutations()[2]!, saved)
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('does not publish an old save failure into a newly opened profile draft', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => { expect(input('API Base URL').value).toBe(profileA.baseUrl) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtProfileNewBtn') }))
    fireEvent.change(keyInput(), { target: { value: 'synthetic-new-draft-key' } })
    await act(async () => { fixture.mutations()[0]!.response.reject(new Error('old profile failed')) })
    expect(keyInput().value).toBe('synthetic-new-draft-key')
    expect(screen.queryByText(t('operationError'))).toBeNull()
    expect(screen.queryByText('old profile failed')).toBeNull()
  })

  it('preserves edits made while an import is pending and does not replace a newer export status', async () => {
    const fixture = mountSettings(false, true)
    configTab()
    fireEvent.click(screen.getByRole('button', { name: t('importApplyBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('exportConfigBtn') }))
    thoughtTab()
    fireEvent.click(screen.getByRole('button', { name: t('thoughtProfileNewBtn') }))
    fireEvent.change(input('API Base URL'), { target: { value: 'https://typed-after-import.example/v1' } })
    fireEvent.change(input('Model Name'), { target: { value: 'typed-after-import' } })
    fireEvent.change(keyInput(), { target: { value: 'synthetic-new-key' } })
    await settle(fixture.mutations()[0]!, saved)
    expect(input('API Base URL').value).toBe('https://typed-after-import.example/v1')
    expect(input('Model Name').value).toBe('typed-after-import')
    expect(keyInput().value).toBe('synthetic-new-key')
    configTab()
    expect(screen.getByRole('status').textContent).toBe(t('exportSuccess'))
  })

  it('orders reset after an in-flight profile import and keeps its final status', async () => {
    const fixture = mountSettings(false, true)
    configTab()
    fireEvent.click(screen.getByRole('button', { name: t('importApplyBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('resetConfigBtn') }))
    expect(fixture.props.resetDefaults).not.toHaveBeenCalled()
    await settle(fixture.mutations()[0]!, saved)
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(t('resetSuccess')) })
    expect(fixture.props.resetDefaults).toHaveBeenCalledOnce()
  })

  it('orders reset after a deferred file read and recovers the lane if reading fails', async () => {
    const fixture = mountSettings()
    const fileText = deferred<string>()
    const text = vi.fn(() => fileText.promise)
    configTab()
    fireEvent.change(screen.getByLabelText(t('importFileBtn')), { target: { files: [{ size: 2, text }] } })
    await waitFor(() => { expect(text).toHaveBeenCalledOnce() })
    fireEvent.click(screen.getByRole('button', { name: t('resetConfigBtn') }))
    expect(fixture.props.resetDefaults).not.toHaveBeenCalled()
    await act(async () => { fileText.reject(new Error('unreadable')) })
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(t('resetSuccess')) })
    expect(fixture.props.importConfig).not.toHaveBeenCalled()
    expect(fixture.props.resetDefaults).toHaveBeenCalledOnce()
  })

  it('does not replace a typed wallpaper path with delayed Beta hydration', async () => {
    const fixture = mountSettings(true)
    fireEvent.click(screen.getByRole('tab', { name: t('tabBeta') }))
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true) })
    fireEvent.change(input('Local Image or Video Path'), { target: { value: 'D:/draft-wallpaper.png' } })
    const hydration = fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!
    await settle(hydration, { ok: true, mediaPath: 'D:/old-wallpaper.png', enabled: false })
    expect(input('Local Image or Video Path').value).toBe('D:/draft-wallpaper.png')
  })

  it('does not replace a changed suggester model with an older tab hydration', async () => {
    const fixture = mountSettings(true)
    fireEvent.click(screen.getByRole('tab', { name: t('tabBeta') }))
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/suggester/'))).toBe(true) })
    const initial = fixture.requests.filter(request => request.route.includes('/suggester/')).at(-1)!
    const state = { ok: true, profiles: [profileA], activeProfileId: 'a', modelsByProfile: { a: 'saved-model' } }
    await settle(initial, state)
    configTab()
    fireEvent.click(screen.getByRole('tab', { name: t('tabBeta') }))
    await waitFor(() => { expect(fixture.requests.filter(request => request.route.includes('/suggester/')).length).toBeGreaterThan(1) })
    const hydration = fixture.requests.filter(request => request.route.includes('/suggester/') && request.action === 'get-config').at(-1)!
    fireEvent.change(screen.getByLabelText(t('suggesterModelTitle')), { target: { value: 'edited-model' } })
    await settle(hydration, state)
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('edited-model')
  })
})

describe('Prism Beta write ordering', () => {
  it('merges untouched wallpaper fields from delayed hydration and applies only the edited path', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true) })
    const hydration = fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/edited-before-hydration.png' } })
    await settle(hydration, { ...savedWallpaper, opacity: 0.7, blurPx: 12, fit: 'contain', pauseOnBlur: false })
    expect(wallpaperPath().value).toBe('D:/edited-before-hydration.png')
    expect(wallpaperRange('wallpaperOpacityTitle').value).toBe('0.7')
    expect(wallpaperRange('wallpaperBlurTitle').value).toBe('12')
    expect(screen.getByLabelText<HTMLSelectElement>(t('wallpaperFitTitle')).value).toBe('contain')
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    expect(fixture.mutations()[0]!.params).toEqual({ mediaPath: 'D:/edited-before-hydration.png', enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, enabled: true, mediaPath: 'D:/edited-before-hydration.png', opacity: 0.7, blurPx: 12, fit: 'contain' })
    applyWallpaper()
    await act(async () => {})
    expect(fixture.mutations()).toHaveLength(1)
  })

  it('hydrates untouched suggester fields while preserving a pending model edit', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/suggester/'))).toBe(true) })
    const initial = fixture.requests.filter(request => request.route.includes('/suggester/')).at(-1)!
    await settle(initial, savedSuggester)
    configTab()
    betaTab()
    await waitFor(() => { expect(fixture.requests.filter(request => request.route.includes('/suggester/')).length).toBeGreaterThan(1) })
    const hydration = fixture.requests.filter(request => request.route.includes('/suggester/') && request.action === 'get-config').at(-1)!
    fireEvent.change(screen.getByLabelText(t('suggesterModelTitle')), { target: { value: 'pending-model' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    await settle(hydration, { ...savedSuggester, ttlMinutes: 45, enabled: true })
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('pending-model')
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterTtlTitle')).value).toBe('45')
    expect(document.querySelector('[data-prism-suggester-opt="true"]')!.getAttribute('aria-pressed')).toBe('true')
    await settle(fixture.mutations()[0]!, { ...savedSuggester, ttlMinutes: 45, enabled: true, modelsByProfile: { a: 'canonical-model' } })
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('canonical-model')
  })

  it('submits an early path edit without default fields and rejects the initial read after its save', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/wallpaper/'))).toBe(true) })
    const hydration = fixture.requests.filter(request => request.route.includes('/wallpaper/')).at(-1)!
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/early-path.png' } })
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    expect(fixture.mutations()[0]!.params).toEqual({ mediaPath: 'D:/early-path.png', enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
    const current = { ...savedWallpaper, enabled: true, mediaPath: 'D:/early-path.png', opacity: 0.7, fit: 'contain' }
    await settle(fixture.mutations()[0]!, current)
    await settle(hydration, savedWallpaper)
    expect(wallpaperPath().value).toBe('D:/early-path.png')
    expect(wallpaperRange('wallpaperOpacityTitle').value).toBe('0.7')
    expect(screen.getByLabelText<HTMLSelectElement>(t('wallpaperFitTitle')).value).toBe('contain')
    expect(document.querySelector('[data-prism-wallpaper-opt="true"]')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('applies the wallpaper path on Enter but ignores IME confirmation and repeated keys', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const path = wallpaperPath()
    const mediaPath = 'D:/draft.png'
    fireEvent.change(path, { target: { value: mediaPath } })
    fireEvent.compositionStart(path)
    fireEvent.keyDown(path, { key: 'Enter', isComposing: true })
    fireEvent.compositionEnd(path)
    fireEvent.keyDown(path, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(path, { key: 'Enter', repeat: true })
    await act(async () => {})
    expect(fixture.mutations()).toHaveLength(0)

    fireEvent.keyDown(path, { key: 'Enter' })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    const request = fixture.mutations()[0]!
    expect(request.route).toContain('/wallpaper/')
    expect(request.action).toBe('set-config')
    expect(request.params).toEqual({ mediaPath, enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
    await settle(request, { ...savedWallpaper, enabled: true, mediaPath, revision: 'applied' })
    expect(screen.getByRole('status').textContent).toBe('Wallpaper applied')
    applyWallpaper()
    await act(async () => {})
    expect(fixture.mutations()).toHaveLength(1)
  })

  it('saves wallpaper blur once on key release and keeps the gesture revision through a peer edit', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = document.querySelector<HTMLInputElement>('[data-prism-wallpaper-blur]')!
    fixture.props.commitServiceWrite('wallpaper', 'before-keys')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    fireEvent.input(slider, { target: { value: '5' } })
    expect(fixture.props.acceptServiceRead('wallpaper', fixture.props.beginServiceRead('wallpaper'), 'peer')).toBe(true)
    for (const value of ['6', '7', '8']) {
      fireEvent.keyDown(slider, { key: 'ArrowRight', repeat: true })
      fireEvent.input(slider, { target: { value } })
    }
    await act(async () => {})
    expect(slider.value).toBe('8')
    expect(fixture.mutations()).toHaveLength(0)

    fireEvent.keyUp(slider, { key: 'ArrowRight' })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    const request = fixture.mutations()[0]!
    expect(request.route).toContain('/wallpaper/')
    expect(request.action).toBe('set-config')
    expect(request.params).toEqual({ blurPx: 8, expectedRevision: 'before-keys', mutationId: mutationIdMatcher })
    fireEvent.blur(slider)
    await settle(request, { ...savedWallpaper, ok: false, code: 'settings-conflict', blurPx: 12, revision: 'conflict' })
    expect(slider.value).toBe('8')
    expect(fixture.mutations()).toHaveLength(1)

    applyWallpaper()
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    const retry = fixture.mutations()[1]!
    expect(retry.params).toEqual({ blurPx: 8, expectedRevision: 'conflict', mutationId: mutationIdMatcher })
    await settle(retry, { ...savedWallpaper, blurPx: 8, revision: 'saved' })
    expect(fixture.mutations()).toHaveLength(2)
  })

  it('previews 30 changes locally and submits once across pointer release, blur and Apply', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    const preview = fixture.props.previewWallpaperVisual
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    for (let i = 30; i < 60; i++) fireEvent.input(slider, { target: { value: String(i / 100) } })
    await act(async () => {})
    expect(preview).toHaveBeenLastCalledWith('opacity', 0.59)
    expect(fixture.mutations()).toHaveLength(0)
    expect(document.querySelector('[data-prism-settings-section]')!.getAttribute('data-prism-wallpaper-gesture')).toBe('opacity')
    expect(slider.closest('[data-prism-ghost-anchor]')).not.toBeNull()
    expect(wallpaperRange('wallpaperBlurTitle').closest('[data-prism-ghost-anchor]')).toBeNull()
    fireEvent.pointerUp(slider)
    expect(document.querySelector('[data-prism-settings-section]')!.hasAttribute('data-prism-wallpaper-gesture')).toBe(false)
    expect(document.querySelector('[data-prism-ghost-anchor]')).toBeNull()
    fireEvent.blur(slider)
    applyWallpaper()
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    const restore = preview.mock.results.at(-1)!.value
    expect(restore).not.toHaveBeenCalled()
    expect(fixture.mutations()[0]!.params).toMatchObject({ opacity: 0.59 })
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, opacity: 0.59 })
    expect(restore).toHaveBeenCalledOnce()
    expect(fixture.mutations()).toHaveLength(1)
  })

  it('discards a round trip or unmounted drag without clearing a previous failed draft', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    fireEvent.change(slider, { target: { value: '0.51' } })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    await settle(fixture.mutations()[0]!, { ok: false, error: 'offline' })
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    fireEvent.input(slider, { target: { value: '0.32' } })
    fireEvent.input(slider, { target: { value: '0.51' } })
    fireEvent.pointerCancel(slider)
    expect(fixture.props.previewWallpaperVisual.mock.results.at(-1)!.value).toHaveBeenCalledOnce()
    expect(fixture.mutations()).toHaveLength(1)
    applyWallpaper()
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    expect(fixture.mutations()[1]!.params).toMatchObject({ opacity: 0.51 })
    await settle(fixture.mutations()[1]!, { ...savedWallpaper, opacity: 0.51 })
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    fireEvent.input(slider, { target: { value: '0.43' } })
    fixture.unmount()
    expect(fixture.props.previewWallpaperVisual.mock.results.at(-1)!.value).toHaveBeenCalledOnce()
    expect(fixture.mutations()).toHaveLength(2)
  })

  it('keeps the gesture baseline if another window saves and preserves the conflicted draft', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    fixture.props.commitServiceWrite('wallpaper', 'before-drag')
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    fireEvent.input(slider, { target: { value: '0.32' } })
    fixture.props.acceptServiceRead('wallpaper', fixture.props.beginServiceRead('wallpaper'), 'peer')
    fireEvent.pointerUp(slider)
    fireEvent.blur(slider)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0]!.params).toMatchObject({ opacity: 0.32, expectedRevision: 'before-drag' })
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, ok: false, code: 'settings-conflict', revision: 'peer' })
    expect(slider.value).toBe('0.32')
    expect(fixture.props.previewWallpaperVisual.mock.results.at(-1)!.value).toHaveBeenCalledOnce()
    expect(fixture.mutations()).toHaveLength(1)
  })

  it('does not rebase an overlapping drag onto a peer conflict from the previous save', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    fixture.props.commitServiceWrite('wallpaper', 'local')
    fireEvent.change(slider, { target: { value: '0.4' } })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    fireEvent.input(slider, { target: { value: '0.63' } })
    const conflict = { ...savedWallpaper, ok: false, code: 'settings-conflict', revision: 'foreign' }
    await settle(fixture.mutations()[0]!, conflict)
    fireEvent.pointerUp(slider)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    expect(fixture.mutations()[1]!.params).toMatchObject({ opacity: 0.63, expectedRevision: 'local' })
    await settle(fixture.mutations()[1]!, conflict)
    expect(slider.value).toBe('0.63')
  })

  it('drops an interrupted opacity preview without submitting its intermediate value', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    for (const interrupt of [fireEvent.pointerCancel, fireEvent.lostPointerCapture]) {
      fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
      fireEvent.input(slider, { target: { value: '0.63' } })
      interrupt(slider)
      fireEvent.blur(slider)
      await act(async () => {})
      expect(fixture.props.previewWallpaperVisual.mock.results.at(-1)!.value).toHaveBeenCalledOnce()
      expect(slider.value).toBe('0.28')
      expect(fixture.mutations()).toHaveLength(0)
    }
  })

  it('cancels an opacity drag if the settings control blurs before pointer release', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    fireEvent.input(slider, { target: { value: '0.63' } })
    fireEvent.blur(slider)
    fireEvent.pointerUp(slider)
    await act(async () => {})
    expect(slider.value).toBe('0.28')
    expect(fixture.props.previewWallpaperVisual.mock.results.at(-1)!.value).toHaveBeenCalledOnce()
    expect(fixture.mutations()).toHaveLength(0)
  })

  it('cancels and rolls back an active opacity gesture when the settings mirror becomes read-only', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const slider = wallpaperRange('wallpaperOpacityTitle')
    fireEvent.pointerDown(slider, { isPrimary: true, button: 0 })
    fireEvent.input(slider, { target: { value: '0.63' } })
    const restore = fixture.props.previewWallpaperVisual.mock.results.at(-1)!.value
    expect(slider.value).toBe('0.63')

    act(() => fixture.props.actions.syncSettingsStatus('error', false, true, true))
    fixture.rerender(<PrismSettingsSection {...fixture.props} />)
    await act(async () => {})
    expect(slider.value).toBe('0.28')
    expect(restore).toHaveBeenCalledOnce()
    expect(fixture.mutations()).toHaveLength(0)

    fireEvent.pointerUp(slider)
    fireEvent.blur(slider)
    act(() => fixture.props.actions.syncSettingsStatus('ready', true, true, false))
    fixture.rerender(<PrismSettingsSection {...fixture.props} />)
    applyWallpaper()
    await act(async () => {})
    expect(fixture.mutations()).toHaveLength(0)
  })

  it('ignores trailing opacity inputs after blur without overwriting a peer refresh', async () => {
    const fixture = mountSettings(true, false, 'auto', true)
    betaTab()
    const reads = () => fixture.requests.filter(request => request.route.includes('/wallpaper/') && request.action === 'get-config')
    await waitFor(() => expect(reads().length).toBeGreaterThan(0))
    await settle(reads().at(-1)!, { ...savedWallpaper, enabled: true, revision: 'before-drag' })
    const slider = wallpaperRange('wallpaperOpacityTitle')
    const pointer = { pointerId: 17, isPrimary: true, button: 0 }
    fireEvent.pointerDown(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.40' } })

    const before = reads().length
    fixture.invalidateServices()
    fixture.rerender(<PrismSettingsSection {...fixture.props} />)
    await waitFor(() => expect(reads().length).toBeGreaterThan(before))
    await settle(reads().at(-1)!, { ...savedWallpaper, enabled: true, opacity: 0.72, revision: 'peer' })
    expect(slider.value).toBe('0.4')
    fireEvent.blur(slider)
    expect(slider.value).toBe('0.72')
    fireEvent.input(slider, { target: { value: '0.46' } })
    fireEvent.pointerMove(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.50' } })
    fireEvent.pointerMove(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.55' } })
    fireEvent.pointerUp(slider, pointer)
    applyWallpaper()
    await act(async () => {})
    expect(fixture.mutations()).toHaveLength(0)
    expect(slider.value).toBe('0.72')
    expect(fixture.props.previewWallpaperVisual.mock.results[0]!.value).toHaveBeenCalledOnce()

    fireEvent.change(slider, { target: { value: '0.73' } })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0]!.params).toMatchObject({ opacity: 0.73, expectedRevision: 'peer' })
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, opacity: 0.73, revision: 'saved' })
  })

  it('omits already acknowledged slider edits from a later path Apply', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    fireEvent.change(wallpaperRange('wallpaperOpacityTitle'), { target: { value: '0.4' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, opacity: 0.4 })
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/path-only.png' } })
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params).toEqual({ mediaPath: 'D:/path-only.png', enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
    await settle(fixture.mutations()[1]!, { ...savedWallpaper, enabled: true, mediaPath: 'D:/path-only.png', opacity: 0.4 })
    expect(wallpaperRange('wallpaperOpacityTitle').value).toBe('0.4')
  })

  it('publishes the confirmed wallpaper while preserving later path and slider drafts', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const changed = vi.fn()
    window.addEventListener('dsh:prism:wallpaper-config', changed)
    try {
      fireEvent.change(wallpaperPath(), { target: { value: 'D:/submitted.mp4' } })
      applyWallpaper()
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
      fireEvent.change(wallpaperPath(), { target: { value: 'D:/later-draft.png' } })
      fireEvent.change(wallpaperRange('wallpaperOpacityTitle'), { target: { value: '0.6' } })
      expect(changed).not.toHaveBeenCalled()
      expect(fixture.mutations()).toHaveLength(1)
      expect(screen.queryByText('Wallpaper applied')).toBeNull()
      const confirmed = { ...savedWallpaper, enabled: true, mediaPath: 'D:/canonical.mp4', mediaType: 'video', opacity: 0.3 }
      await settle(fixture.mutations()[0]!, confirmed)
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
      expect(fixture.mutations()[0]!.params).toEqual({ mediaPath: 'D:/submitted.mp4', enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
      expect(fixture.mutations()[1]!.params).toEqual({ opacity: 0.6, expectedRevision: '', mutationId: mutationIdMatcher })
      expect(wallpaperPath().value).toBe('D:/later-draft.png')
      expect(wallpaperRange('wallpaperOpacityTitle').value).toBe('0.6')
      expect(screen.queryByText('Wallpaper applied')).toBeNull()
      expect(changed).toHaveBeenCalledOnce()
      expect((changed.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ mediaPath: 'D:/canonical.mp4', mediaKind: 'video', opacity: 0.3, dimOpacity: 0.45 })
      await settle(fixture.mutations()[1]!, { ...confirmed, opacity: 0.6 })
      expect(wallpaperPath().value).toBe('D:/later-draft.png')
      expect(wallpaperRange('wallpaperOpacityTitle').value).toBe('0.6')
      expect(changed).toHaveBeenCalledTimes(2)
      configTab()
      betaTab()
      await act(async () => {})
      expect(wallpaperPath().value).toBe('D:/later-draft.png')
    } finally { window.removeEventListener('dsh:prism:wallpaper-config', changed) }
  })

  it('shows the coverage policy without an obsolete blur toggle or mutation', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const policy = document.querySelector('[data-prism-motion-policy="coverage-80"]')
    expect(policy?.textContent).toContain('80%')
    expect(document.querySelector('[data-prism-wallpaper-pause-opt]')).toBeNull()
    expect(fixture.mutations()).toHaveLength(0)
  })

  const wallpaperControls = [
    { name: 'enable', selector: '[data-prism-wallpaper-opt="true"]', patch: { enabled: true } },
    { name: 'disable', selector: '[data-prism-wallpaper-opt="false"]', patch: { enabled: false } },
    { name: 'opacity', range: 'wallpaperOpacityTitle', value: '0.4', patch: { opacity: 0.4 } },
    { name: 'blur', range: 'wallpaperBlurTitle', value: '8', patch: { blurPx: 8 } },
    { name: 'dim', range: 'wallpaperDimTitle', value: '0.6', patch: { dimOverlay: 0.6 } },
    { name: 'fit', value: 'contain', patch: { fit: 'contain' } },
    { name: 'clear', patch: { enabled: false, mediaPath: '' } },
  ] as const

  it.each(wallpaperControls)('waits for host acknowledgement before applying wallpaper $name', async (control) => {
    const fixture = mountSettings()
    await hydrateBeta()
    const changed = vi.fn()
    window.addEventListener('dsh:prism:wallpaper-config', changed)
    try {
      if ('selector' in control) fireEvent.click(document.querySelector(control.selector)!)
      else if ('range' in control) fireEvent.change(wallpaperRange(control.range), { target: { value: control.value } })
      else if (control.name === 'fit') fireEvent.change(screen.getByLabelText(t('wallpaperFitTitle')), { target: { value: control.value } })
      else fireEvent.click(screen.getByRole('button', { name: t('wallpaperClearBtn') }))
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
      expect(changed).not.toHaveBeenCalled()
      const request = fixture.mutations()[0]!
      expect(request.route).toContain('/wallpaper/')
      expect(request.action).toBe(control.name === 'clear' ? 'clear-media' : 'set-config')
      if (control.name !== 'clear') expect(request.params).toMatchObject(control.patch)
      await settle(request, { ...savedWallpaper, ...control.patch })
      expect(changed).toHaveBeenCalledOnce()
      const detail = (changed.mock.calls[0]![0] as CustomEvent).detail as Record<string, unknown>
      const { dimOverlay, ...rest } = control.patch as Record<string, unknown>
      expect(detail).toMatchObject({ ...rest, ...(dimOverlay !== undefined ? { dimOpacity: dimOverlay } : {}) })
    } finally { window.removeEventListener('dsh:prism:wallpaper-config', changed) }
  })

  it.each(['wallpaper', 'suggester'] as const)('preserves %s drafts and withholds engine events after failed writes', async (area) => {
    const fixture = mountSettings()
    await hydrateBeta()
    const changed = vi.fn()
    const event = `dsh:prism:${area}-config`
    window.addEventListener(event, changed)
    try {
      for (const failure of ['validation', 'transport', 'http', 'missing-ok'] as const) {
        if (area === 'wallpaper') {
          fireEvent.change(wallpaperPath(), { target: { value: `D:/${failure}-draft.png` } })
          applyWallpaper()
        } else {
          fireEvent.change(screen.getByLabelText(t('suggesterModelTitle')), { target: { value: `${failure}-draft` } })
        }
        const count = fixture.mutations().length
        await waitFor(() => { expect(fixture.mutations().length).toBeGreaterThan(count) })
        const request = fixture.mutations().at(-1)!
        const error = `${failure} write failed`
        if (failure === 'transport') await act(async () => { request.response.reject(new Error(error)) })
        else if (failure === 'http') await act(async () => { request.response.resolve(new Response(JSON.stringify({ error }), { status: 503 })) })
        else await settle(request, failure === 'validation' ? { ok: false, error } : {})
        expect(screen.getByText(t('operationError'))).toBeTruthy()
        if (failure !== 'missing-ok') expect(screen.getByText(error)).toBeTruthy()
        expect(area === 'wallpaper' ? wallpaperPath().value : screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value)
          .toBe(area === 'wallpaper' ? `D:/${failure}-draft.png` : `${failure}-draft`)
        expect(changed).not.toHaveBeenCalled()
        expect(screen.queryByText('Wallpaper applied')).toBeNull()
      }
      if (area === 'wallpaper') applyWallpaper()
      else fireEvent.change(screen.getByLabelText(t('suggesterModelTitle')), { target: { value: 'recovered' } })
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(5) })
      await settle(fixture.mutations()[4]!, area === 'wallpaper'
        ? { ...savedWallpaper, mediaPath: 'D:/missing-ok-draft.png' }
        : { ...savedSuggester, modelsByProfile: { a: 'recovered' } })
      expect(changed).toHaveBeenCalledOnce()
      expect(screen.queryByText(t('operationError'))).toBeNull()
    } finally { window.removeEventListener(event, changed) }
  })

  it('retains a failed model draft when a later TTL patch returns the full host snapshot', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    fireEvent.change(screen.getByLabelText(t('suggesterModelTitle')), { target: { value: 'unsaved-model' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    await settle(fixture.mutations()[0]!, { ok: false, error: 'model could not be saved' })
    fireEvent.change(screen.getByLabelText(t('suggesterTtlTitle')), { target: { value: '30' } })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.params).toEqual({ ttlMinutes: 30, expectedRevision: '', mutationId: mutationIdMatcher })
    await settle(fixture.mutations()[1]!, { ...savedSuggester, ttlMinutes: 30 })
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('unsaved-model')
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterTtlTitle')).value).toBe('30')
  })

  it('serializes suggester enablement, TTL, profile and model saves without publishing unsaved drafts', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const changed = vi.fn()
    window.addEventListener('dsh:prism:suggester-config', changed)
    try {
      fireEvent.click(document.querySelector('[data-prism-suggester-opt="true"]')!)
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
      fireEvent.change(screen.getByLabelText(t('suggesterTtlTitle')), { target: { value: '45' } })
      fireEvent.change(screen.getByLabelText(t('suggesterProfileTitle')), { target: { value: 'b' } })
      fireEvent.change(screen.getByLabelText(t('suggesterModelTitle')), { target: { value: 'draft-b' } })
      expect(fixture.mutations()).toHaveLength(1)
      expect(changed).not.toHaveBeenCalled()
      await settle(fixture.mutations()[0]!, { ...savedSuggester, enabled: true })
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
      expect(fixture.mutations()[0]!.params).toEqual({ enabled: true, expectedRevision: '', mutationId: mutationIdMatcher })
      expect(fixture.mutations()[1]!.params).toEqual({ ttlMinutes: 45, expectedRevision: '', mutationId: mutationIdMatcher })
      expect((changed.mock.calls[0]![0] as CustomEvent).detail).toEqual({ enabled: true, ttlMinutes: 15 })
      expect(screen.getByLabelText<HTMLInputElement>(t('suggesterTtlTitle')).value).toBe('45')
      expect(screen.getByLabelText<HTMLSelectElement>(t('suggesterProfileTitle')).value).toBe('b')
      expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('draft-b')
      await settle(fixture.mutations()[1]!, { ...savedSuggester, enabled: true, ttlMinutes: 45 })
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(3) })
      expect(fixture.mutations()[2]!.params).toEqual({ activeProfileId: 'b', expectedRevision: '', mutationId: mutationIdMatcher })
      await settle(fixture.mutations()[2]!, { ...savedSuggester, enabled: true, ttlMinutes: 45, activeProfileId: 'b' })
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(4) })
      expect(fixture.mutations()[3]!.params).toEqual({ profileId: 'b', model: 'draft-b', expectedRevision: '', mutationId: mutationIdMatcher })
      await settle(fixture.mutations()[3]!, { ...savedSuggester, enabled: true, ttlMinutes: 45, activeProfileId: 'b', modelsByProfile: { a: 'model-a', b: 'canonical-b' } })
      expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('canonical-b')
      expect(changed).toHaveBeenCalledTimes(4)
    } finally { window.removeEventListener('dsh:prism:suggester-config', changed) }
  })

  it('keeps wallpaper, suggester, thought, import and reset writes in the same lane', async () => {
    const fixture = mountSettings(false, true)
    const reset = deferred<undefined>()
    fixture.props.resetDefaults.mockImplementation(() => reset.promise)
    thoughtTab()
    await waitFor(() => { expect(input('Model Name').value).toBe('model-a') })
    fireEvent.click(screen.getByRole('button', { name: t('thoughtSaveBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    await hydrateBeta()
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/queued.png' } })
    applyWallpaper()
    fireEvent.change(screen.getByLabelText(t('suggesterTtlTitle')), { target: { value: '60' } })
    configTab()
    fireEvent.click(screen.getByRole('button', { name: t('importApplyBtn') }))
    fireEvent.click(screen.getByRole('button', { name: t('resetConfigBtn') }))
    expect(fixture.mutations()).toHaveLength(1)
    expect(fixture.props.importConfig).not.toHaveBeenCalled()
    expect(fixture.props.resetDefaults).not.toHaveBeenCalled()
    await settle(fixture.mutations()[0]!, saved)
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.route).toContain('/wallpaper/')
    await settle(fixture.mutations()[1]!, { ...savedWallpaper, mediaPath: 'D:/queued.png' })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(3) })
    expect(fixture.mutations()[2]!.route).toContain('/suggester/')
    await settle(fixture.mutations()[2]!, { ...savedSuggester, ttlMinutes: 60 })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(4) })
    expect(fixture.props.importConfig).toHaveBeenCalledOnce()
    expect(fixture.mutations()[3]!.action).toBe('import-config')
    expect(fixture.props.resetDefaults).not.toHaveBeenCalled()
    await settle(fixture.mutations()[3]!, saved)
    await waitFor(() => { expect(fixture.props.resetDefaults).toHaveBeenCalledOnce() })
    expect(screen.queryByText(t('resetSuccess'))).toBeNull()
    await act(async () => { reset.resolve(undefined) })
    expect(screen.getByRole('status').textContent).toBe(t('resetSuccess'))
    expect(screen.getByText(t('configLifecycleHint'))).toBeTruthy()
  })

  it('waits for import and reset before starting subsequently requested Beta writes', async () => {
    const fixture = mountSettings(false, true)
    const reset = deferred<undefined>()
    fixture.props.resetDefaults.mockImplementation(() => reset.promise)
    configTab()
    fireEvent.click(screen.getByRole('button', { name: t('importApplyBtn') }))
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('resetConfigBtn') }))
    await hydrateBeta()
    fireEvent.click(document.querySelector('[data-prism-suggester-opt="true"]')!)
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/after-reset.png' } })
    applyWallpaper()
    await settle(fixture.mutations()[0]!, saved)
    await waitFor(() => { expect(fixture.props.resetDefaults).toHaveBeenCalledOnce() })
    expect(fixture.mutations()).toHaveLength(1)
    await act(async () => { reset.resolve(undefined) })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    expect(fixture.mutations()[1]!.route).toContain('/suggester/')
    await settle(fixture.mutations()[1]!, { ...savedSuggester, enabled: true })
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(3) })
    expect(fixture.mutations()[2]!.route).toContain('/wallpaper/')
    await settle(fixture.mutations()[2]!, savedWallpaper)
  })

  it.each(['success', 'failure'] as const)('keeps newer query feedback when an older wallpaper save finishes with %s', async (outcome) => {
    const fixture = mountSettings()
    await hydrateBeta()
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/query-race.png' } })
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    fireEvent.click(screen.getByRole('button', { name: t('suggesterTestBtn') }))
    expect(fixture.mutations()).toHaveLength(2)
    await settle(fixture.mutations()[1]!, { ok: true, suggestion: 'newer diagnostic' })
    expect(screen.getByRole('status').textContent).toBe('newer diagnostic')
    await settle(fixture.mutations()[0]!, outcome === 'success' ? savedWallpaper : { ok: false, error: 'older write failure' })
    expect(screen.getByRole('status').textContent).toBe('newer diagnostic')
    expect(screen.queryByText('Wallpaper applied')).toBeNull()
    expect(screen.queryByText('older write failure')).toBeNull()
  })

  it.each(['success', 'failure'] as const)('ignores an older model query %s after a newer wallpaper failure', async (outcome) => {
    const fixture = mountSettings()
    await hydrateBeta()
    fireEvent.click(screen.getByRole('button', { name: t('suggesterFetchModelsBtn') }))
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/newer-failure.png' } })
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
    await settle(fixture.mutations()[1]!, { ok: false, error: 'newer save failure' })
    await settle(fixture.mutations()[0]!, outcome === 'success' ? { ok: true, models: ['stale-model'] } : { ok: false, error: 'older query failure' })
    expect(screen.getByText('newer save failure')).toBeTruthy()
    expect(screen.queryByText('older query failure')).toBeNull()
    expect(screen.queryByLabelText(t('suggesterCatalogTitle'))).toBeNull()
  })

  it('keeps manual overrides, cancels a stale catalog and saves only the chosen profile model', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const fetchButton = screen.getByRole<HTMLButtonElement>('button', { name: t('suggesterFetchModelsBtn') })
    const catalog = () => screen.queryByLabelText<HTMLSelectElement>(t('suggesterCatalogTitle'))
    fireEvent.click(fetchButton)
    expect(fetchButton.disabled).toBe(true)
    fireEvent.click(fetchButton)
    expect(fixture.mutations()).toHaveLength(1)
    const first = fixture.mutations()[0]!
    expect(first.signal?.aborted).toBe(false)
    fireEvent.change(screen.getByLabelText(t('suggesterProfileTitle')), { target: { value: 'b' } })
    expect(first.signal?.aborted).toBe(true)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    await settle(fixture.mutations()[1]!, { ...savedSuggester, activeProfileId: 'b' })
    fireEvent.click(fetchButton)
    await settle(fixture.mutations()[2]!, { ok: true, models: ['b-only', 'b-only', ''], latencyMs: 11 })
    await settle(first, { ok: true, models: ['a-only'] })
    expect(screen.getByRole('status').textContent).toContain('11 ms')
    expect(catalog()?.value).toBe('')
    expect(Array.from(catalog()!.options, o => o.value)).toEqual(['', 'b-only'])
    expect(screen.getByLabelText<HTMLInputElement>(t('suggesterModelTitle')).value).toBe('model-b')
    expect(fixture.mutations()).toHaveLength(3)
    fireEvent.change(catalog()!, { target: { value: 'b-only' } })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(4))
    expect(fixture.mutations()[3]).toMatchObject({ action: 'save-config', params: { profileId: 'b', model: 'b-only' } })
  })

  it('cancels diagnostics on tab exit and unmount, even if the response ignores abort', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    fireEvent.click(screen.getByRole('button', { name: t('suggesterTestBtn') }))
    const first = fixture.mutations()[0]!
    configTab()
    expect(first.signal?.aborted).toBe(true)
    await hydrateBeta()
    await settle(first, { ok: true, suggestion: 'stale response' })
    expect(screen.queryByText('stale response')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: t('suggesterFetchModelsBtn') }))
    fixture.unmount()
    expect(fixture.mutations()[1]!.signal?.aborted).toBe(true)
  })

  it('shows the resolved model and latency, and retains the current count until a successful clear', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/suggester/'))).toBe(true))
    await settle(fixture.requests.filter(request => request.route.includes('/suggester/')).at(-1)!, { ...savedSuggester, cacheSize: 3 })
    const count = () => document.querySelector('[data-prism-suggester-cache]')?.getAttribute('data-count')
    expect(count()).toBe('3')
    fireEvent.click(screen.getByRole('button', { name: t('suggesterTestBtn') }))
    await settle(fixture.mutations()[0]!, { ok: true, model: 'resolved', latencyMs: 12, suggestion: 'ready', cacheSize: 4 })
    expect(screen.getByRole('status').textContent).toBe('resolved · 12 ms · ready')
    expect(count()).toBe('4')
    configTab()
    betaTab()
    expect(screen.queryByText(/resolved ·/)).toBeNull()
    const hydration = fixture.requests.filter(request => request.action === 'get-config' && request.route.includes('/suggester/')).at(-1)!
    const clear = screen.getByRole('button', { name: t('suggesterClearCacheBtn') })
    fireEvent.click(clear)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    await settle(fixture.mutations()[1]!, { ok: false, error: 'failed' })
    expect(count()).toBe('4')
    fireEvent.click(clear)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(3))
    await settle(fixture.mutations()[2]!, { ok: true })
    await settle(hydration, { ...savedSuggester, cacheSize: 4 })
    expect(count()).toBe('0')
  })

  it('links an unconfigured suggester to the shared editor without sending a query', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => expect(fixture.requests.some(request => request.route.includes('/suggester/'))).toBe(true))
    await settle(fixture.requests.filter(request => request.route.includes('/suggester/')).at(-1)!, { ok: true, profiles: [] })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('suggesterTestBtn') }).disabled).toBe(true)
    fireEvent.click(document.querySelector('[data-prism-suggester-setup]')!)
    expect(screen.getByRole('tab', { name: t('tabThought') }).getAttribute('aria-selected')).toBe('true')
    expect(fixture.mutations()).toHaveLength(0)
  })

  it('ignores a late hydration error from the other Beta card after a confirmed save', async () => {
    const fixture = mountSettings(true)
    betaTab()
    await waitFor(() => { expect(fixture.requests.some(request => request.route.includes('/suggester/'))).toBe(true) })
    const hydration = fixture.requests.filter(request => request.route.includes('/suggester/')).at(-1)!
    fireEvent.change(wallpaperPath(), { target: { value: 'D:/new.png' } })
    applyWallpaper()
    await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
    await settle(fixture.mutations()[0]!, { ...savedWallpaper, enabled: true, mediaPath: 'D:/new.png' })
    await settle(hydration, { ok: false, error: 'old hydration failed' })
    expect(screen.getByRole('status').textContent).toBe('Wallpaper applied')
  })

  it('guards picker responses against later typing and treats cancellation as no save', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const changed = vi.fn()
    window.addEventListener('dsh:prism:wallpaper-config', changed)
    try {
      const picker = screen.getByRole<HTMLButtonElement>('button', { name: t('wallpaperPickBtn') })
      fireEvent.click(picker)
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
      expect(picker.disabled).toBe(true)
      expect(document.querySelector('[data-prism-wallpaper-summary]')?.getAttribute('aria-busy')).toBe('true')
      fireEvent.click(picker)
      expect(fixture.mutations()).toHaveLength(1)
      fireEvent.change(wallpaperPath(), { target: { value: 'D:/typed-during-picker.png' } })
      await settle(fixture.mutations()[0]!, { ...savedWallpaper, enabled: true, mediaPath: 'D:/picked.png' })
      await waitFor(() => expect(picker.disabled).toBe(false))
      expect(wallpaperPath().value).toBe('D:/typed-during-picker.png')
      expect((changed.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ enabled: true, mediaPath: 'D:/picked.png' })
      fireEvent.click(screen.getByRole('button', { name: t('wallpaperPickBtn') }))
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
      await settle(fixture.mutations()[1]!, { ok: false, cancelled: true })
      expect(wallpaperPath().value).toBe('D:/typed-during-picker.png')
      expect(screen.queryByText(t('operationError'))).toBeNull()
      expect(changed).toHaveBeenCalledOnce()
    } finally { window.removeEventListener('dsh:prism:wallpaper-config', changed) }
  })

  it('reports failed cache clears and only clears the client cache after host success', async () => {
    const fixture = mountSettings()
    await hydrateBeta()
    const changed = vi.fn()
    window.addEventListener('dsh:prism:suggester-config', changed)
    try {
      fireEvent.click(screen.getByRole('button', { name: t('suggesterClearCacheBtn') }))
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(1) })
      expect(changed).not.toHaveBeenCalled()
      expect(screen.queryByText('Suggester cache cleared')).toBeNull()
      await settle(fixture.mutations()[0]!, { ok: false, error: 'cache could not be cleared' })
      expect(screen.getByText('cache could not be cleared')).toBeTruthy()
      expect(changed).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: t('suggesterClearCacheBtn') }))
      await waitFor(() => { expect(fixture.mutations()).toHaveLength(2) })
      await settle(fixture.mutations()[1]!, { ok: true })
      expect(screen.getByRole('status').textContent).toBe('Suggester cache cleared')
      expect(changed).toHaveBeenCalledOnce()
      expect((changed.mock.calls[0]![0] as CustomEvent).detail).toEqual({ clearCache: true })
    } finally { window.removeEventListener('dsh:prism:suggester-config', changed) }
  })
})

describe('Prism telemetry module controls', () => {
  it.each(['auto', 'on', 'off'] as const)('shows two truthful controls for persisted %s without changing effort modes', (mode) => {
    const fixture = mountSettings(false, false, mode)
    fireEvent.click(screen.getByRole('tab', { name: t('tabModules') }))
    const controls = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-prism-telemetry-opt]'))
    expect(controls).toHaveLength(2)
    expect(controls.map(button => button.textContent)).toEqual([t('onLabel'), t('offLabel')])
    expect(controls[0]!.getAttribute('aria-pressed')).toBe(String(mode !== 'off'))
    expect(controls[1]!.getAttribute('aria-pressed')).toBe(String(mode === 'off'))
    expect(document.querySelector('[data-prism-telemetry-opt="auto"]')).toBeNull()
    expect(document.querySelector('[data-prism-effort-slider-opt="auto"]')).not.toBeNull()
    fireEvent.click(controls[0]!)
    expect(fixture.props.setField).toHaveBeenLastCalledWith('telemetryModule', 'on')
    fireEvent.click(controls[1]!)
    expect(fixture.props.setField).toHaveBeenLastCalledWith('telemetryModule', 'off')
    configTab()
    expect(screen.getByText(t('configLifecycleHint'))).toBeTruthy()
  })
})
describe('beta.10 saved wallpaper summary and Quick Tune', () => {
  it('keeps Quick Tune collapsed without writes, preserves drafts across toggles and changes saved selection only after confirmation', async () => {
    const fixture = mountSettings()
    fireEvent.click(screen.getByRole('tab', { name:t('tabBeta') }))
    const fold = document.querySelector<HTMLDetailsElement>('[data-prism-wallpaper-quick-tune]')!
    expect(fold.open).toBe(false)
    await waitFor(() => expect(document.querySelector('[data-prism-wallpaper-summary-name]')!.textContent).toBe('saved.png'))
    expect(fixture.mutations()).toHaveLength(0)
    fireEvent.click(fold.querySelector('summary')!)
    fold.open = true
    fireEvent.change(wallpaperPath(), {target:{value:'D:/unsaved-mountain.png'}})
    expect(document.querySelector('[data-prism-wallpaper-summary-name]')!.textContent).toBe('saved.png')
    fold.open = false
    fireEvent(fold, new Event('toggle'))
    fold.open = true
    fireEvent(fold, new Event('toggle'))
    expect(wallpaperPath().value).toBe('D:/unsaved-mountain.png')
    expect(fixture.mutations()).toHaveLength(0)
    fireEvent.keyDown(wallpaperPath(), {key:'Enter'})
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(document.querySelector('[data-prism-wallpaper-summary-name]')!.textContent).toBe('saved.png')
    await settle(fixture.mutations()[0]!, {...savedWallpaper, enabled:true, mediaPath:'D:/unsaved-mountain.png'})
    expect(document.querySelector('[data-prism-wallpaper-summary-name]')!.textContent).toBe('unsaved-mountain.png')
    expect(document.querySelector('[data-prism-wallpaper-summary-state]')!.textContent).toBe('Loading wallpaper…')
    act(() => window.dispatchEvent(new CustomEvent(WALLPAPER_RUNTIME_STATUS_EVENT, {detail:{
      enabled:true, renderMode:'http', mediaKind:'image', mediaReady:true, lastError:'', mediaFallback:'',
    }})))
    expect(document.querySelector('[data-prism-wallpaper-summary-state]')!.textContent).toBe('Image wallpaper is active')
    act(() => window.dispatchEvent(new CustomEvent(WALLPAPER_RUNTIME_STATUS_EVENT, {detail:{
      enabled:false, renderMode:'idle', mediaKind:'image', mediaReady:false, lastError:'', mediaFallback:'',
    }})))
    expect(document.querySelector('[data-prism-wallpaper-summary-state]')!.textContent).toBe('Wallpaper is off')
  })

  it('keeps the saved artwork and path draft after validation failure and presents the localized cause', async () => {
    const fixture=mountSettings()
    await hydrateBeta()
    fireEvent.change(wallpaperPath(), {target:{value:'D:/wrong-header.png'}})
    fireEvent.keyDown(wallpaperPath(), {key:'Enter'})
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    await settle(fixture.mutations()[0]!, {ok:false, code:'invalid-magic-bytes', error:'invalid-magic-bytes'})
    expect(document.querySelector('[data-prism-wallpaper-summary-name]')!.textContent).toBe('saved.png')
    expect(wallpaperPath().value).toBe('D:/wrong-header.png')
    expect(screen.getByRole('status').textContent).toContain('File header does not match extension.')
    expect(screen.getByRole('status').textContent).not.toContain('invalid-magic-bytes')
  })
})
