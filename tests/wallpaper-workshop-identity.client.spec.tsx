// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { translatePrism } from '../src/theme/shared/i18n.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it.for(['video', 'scene'] as const)('keeps the path draft but does not carry %s 11 across confirmed Workshop folders', async (kind, { onTestFinished }) => {
  const rootA = 'D:/WorkshopA', rootB = 'D:/WorkshopB'
  const scene = kind === 'scene'
  const item = { id: '11', kind, title: 'Lake A', mediaId: scene ? 'preview-a' : 'clip-a', tags: [], hasPreview: false }
  const identity = { steamArtworkId: scene ? '' : item.id, steamSceneId: scene ? item.id : '' }
  const selected = { ok: true, revision: 'a', enabled: true, source: 'local', mediaType: scene ? 'image' : 'video',
    mediaPath: `${rootA}/11/${scene ? 'preview.png' : 'loop.webm'}`, steamRoot: rootA, ...identity, activeRecentId: item.mediaId }
  const connected = { ...selected, revision: 'b', steamRoot: rootB, steamArtworkId: '', steamSceneId: '' }
  const cover = { ...connected, revision: 'c', mediaType: 'image', mediaPath: `${rootB}/11/preview.png`,
    ...identity, activeRecentId: 'preview-b' }
  const authorization = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.includes('/wallpaper/')) return Response.json({ ok: true, profiles: [] })
    const { action, params } = JSON.parse(String(init.body))
    if (action === 'get-config') return Response.json(selected)
    if (action === 'authorize-steam' && params.path === rootB) return authorization.promise
    if (action === 'get-steam') return Response.json({ ok: true, root: params.root, version: 1,
      items: params.root === rootA ? [item] : [] })
    if (action === 'scan-steam' && params.root === rootB) return Response.json({ ok: true, root: rootB, version: 2,
      items: [{ ...item, title: 'Lake B', mediaId: scene ? 'preview-b' : 'clip-b' }] })
    if (action === 'select-steam' && params.root === rootB && params.id === item.id) return Response.json(cover)
    throw new Error(`Unexpected wallpaper action: ${action}`)
  })
  const lane = createPrismSettingsMutationLane()
  onTestFinished(lane.dispose)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment('en', 'dark')
  render(<PrismSettingsSection {...lane.revisions} runSettingsOperation={lane.run}
    useStore={((select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) => select(instance.store.getSnapshot())) as never}
    actions={instance.actions as never} useSessions={(() => undefined) as never} useWorkspaces={(() => undefined) as never}
    close={vi.fn()} setField={vi.fn()} applyPreset={vi.fn()} exportConfig={() => '{}'}
    importConfig={async () => ({ ok: true, settings: {} })} resetDefaults={async () => {}} loadLocalFonts={async () => []} />)
  fireEvent.click(screen.getByRole('tab', { name: translatePrism('en', 'tabBeta') }))
  fireEvent.click(document.querySelector('[data-prism-wallpaper-gallery-filter="steam"]')!)
  const button = (name: string) => screen.getByRole('button', { name })
  await screen.findByText('Lake A')
  expect(button('Lake A').getAttribute('aria-pressed')).toBe('true')
  const path = screen.getByPlaceholderText<HTMLInputElement>(translatePrism('en', 'wallpaperPathTitle'))
  expect(path.value).toBe(selected.mediaPath)
  const draft = `${rootB}/11/loop.webm`
  fireEvent.change(path, { target: { value: draft } })
  fireEvent.change(screen.getByLabelText('Steam Workshop folder'), { target: { value: rootB } })
  await act(async () => { fireEvent.click(button('Connect folder')) })
  expect(button('Lake A').getAttribute('aria-pressed')).toBe('true')
  if (scene) expect(button('Scene properties')).toBeTruthy()

  // Authorization keeps A's active local media but clears its Workshop identity.
  await act(async () => { authorization.resolve(Response.json(connected)) })
  expect(screen.queryByText('Lake A')).toBeNull()
  fireEvent.click(button('Scan wallpapers'))
  await screen.findByText('Lake B')
  expect(path.value).toBe(draft)
  expect(button('Lake B').getAttribute('aria-pressed')).toBe('false')
  expect(button('Lake B').textContent).not.toContain('✓')
  expect(screen.queryByRole('button', { name: 'Scene properties' })).toBeNull()

  // Explicit selection restores B's identity, including a video that fell back to its cover.
  await act(async () => { fireEvent.click(button('Lake B')) })
  expect(path.value).toBe(cover.mediaPath)
  expect(button('Lake B').getAttribute('aria-pressed')).toBe('true')
  expect(button('Lake B').textContent).toContain('✓')
  if (scene) expect(button('Scene properties')).toBeTruthy()
})
