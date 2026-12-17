// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { WallpaperSelectionSummary } from '../src/theme/client/ui/WallpaperSelectionSummary.tsx'
import { WALLPAPER_CARD_COPY, wallpaperCardError } from '../src/theme/client/ui/wallpaper-card-copy.ts'
import type { PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import type { WallpaperRuntimeStatus } from '../src/theme/shared/wallpaper-runtime-status.ts'

afterEach(cleanup)

it.each(Object.keys(WALLPAPER_CARD_COPY) as PrismLocaleCode[])('localizes saved selection, empty/loading state and validation feedback in %s', locale => {
  const copy = WALLPAPER_CARD_COPY[locale]
  const view = render(<WallpaperSelectionSummary locale={locale} actions={<button>Choose</button>} />)
  expect(screen.getByText(copy.loading)).toBeTruthy()
  view.rerender(<WallpaperSelectionSummary locale={locale} selection={{ source:'builtin', builtinId:'liquid-mica', enabled:false }} actions={null} />)
  expect(screen.getByText(copy.worldMica)).toBeTruthy()
  expect(screen.getByText(copy.selection)).toBeTruthy()
  expect(screen.getByText(copy.runtimeDisabled)).toBeTruthy()
  view.rerender(<WallpaperSelectionSummary locale={locale} selection={{ source:'none', enabled:false }} actions={null} />)
  expect(screen.getByText(copy.noSource)).toBeTruthy()
  expect(wallpaperCardError(locale,'invalid-magic-bytes')).toBe(copy.errInvalidMagic)
  expect(wallpaperCardError(locale,'unrecognized')).toBeUndefined()
})

it.each(Object.keys(WALLPAPER_CARD_COPY) as PrismLocaleCode[])('reports observed rendering rather than saved configuration in %s', locale => {
  const copy = WALLPAPER_CARD_COPY[locale]
  const selection = { source:'local', mediaPath:'/media/saved.webm', enabled:true }
  const view = render(<WallpaperSelectionSummary locale={locale} selection={selection} actions={null} />)
  expect(screen.getByText(copy.runtimeLoading)).toBeTruthy()
  const ready: WallpaperRuntimeStatus = { enabled:true, renderMode:'http', mediaKind:'video', mediaReady:true, lastError:'', mediaFallback:'' }
  const cases = [
    [ready, 'runtimeVideo'],
    [{...ready, mediaKind:'image'}, 'runtimeImage'],
    [{...ready, renderMode:'blob-fallback', mediaKind:'image'}, 'runtimeRecovered'],
    [{...ready, renderMode:'builtin'}, 'runtimeBuiltin'],
    [{...ready, renderMode:'live-scene'}, 'runtimeLive'],
    [{...ready, mediaReady:false}, 'runtimeLoading'],
    [{...ready, enabled:false}, 'runtimeDisabled'],
    [{...ready, lastError:'image-decode-failed', mediaFallback:'image-decode-failed'}, 'runtimeFallback'],
    [{...ready, lastError:'bridge-offline'}, 'runtimeError'],
  ] as const
  for (const [runtime, key] of cases) {
    view.rerender(<WallpaperSelectionSummary locale={locale} selection={selection} runtime={runtime} busy actions={null} />)
    expect(screen.getByText(copy[key])).toBeTruthy()
    expect(view.container.querySelector('[aria-busy="true"]')).toBeTruthy()
  }
  view.rerender(<WallpaperSelectionSummary locale={locale} selection={{...selection, enabled:false}} runtime={{...ready, lastError:'private error'}} actions={null} />)
  expect(screen.getByText(copy.runtimeDisabled)).toBeTruthy()
  expect(view.container.textContent).not.toContain('private error')
})

it('displays only a local basename and gives confirmed Workshop identity precedence over the cover filename', () => {
  const view=render(<WallpaperSelectionSummary locale="en" selection={{mediaPath:'D:\\private\\gallery\\lake.webm', enabled:true}} actions={null} />)
  expect(screen.getByText('lake.webm')).toBeTruthy()
  expect(view.container.textContent).not.toContain('private')
  view.rerender(<WallpaperSelectionSummary locale="en" selection={{source:'local', mediaPath:'D:/Workshop/42/preview.png', steamSceneId:'42', enabled:true}} actions={null} />)
  expect(screen.getByText('Steam #42')).toBeTruthy()
  expect(view.container.textContent).not.toContain('preview.png')
})

it('uses the current sampled palette for the summary swatch and retains the gradient fallback', () => {
  const selection = { source:'builtin', builtinId:'obsidian-caustics', enabled:true }
  const view = render(<WallpaperSelectionSummary locale="en" selection={selection} actions={null} />)
  const swatch = view.container.querySelector('[data-prism-wallpaper-swatch-live]')
  expect(swatch).toBeNull()
  view.rerender(<WallpaperSelectionSummary locale="en" selection={selection} runtime={{
    enabled:true, renderMode:'builtin', mediaKind:'image', mediaReady:true, lastError:'', mediaFallback:'',
    swatchStart:'#102030', swatchEnd:'rgb(40, 50, 60)',
  }} actions={null} />)
  const live = view.container.querySelector('[data-prism-wallpaper-swatch-live]') as HTMLElement
  expect(live).toBeTruthy()
  expect(live.style.backgroundImage).toContain('linear-gradient')
  expect(live.style.backgroundImage).toContain('rgb(16, 32, 48)')
})
