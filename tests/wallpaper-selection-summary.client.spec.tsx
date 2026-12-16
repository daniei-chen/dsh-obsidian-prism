// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { WallpaperSelectionSummary } from '../src/theme/client/ui/WallpaperSelectionSummary.tsx'
import { WALLPAPER_CARD_COPY, wallpaperCardError } from '../src/theme/client/ui/wallpaper-card-copy.ts'
import { translatePrism, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'

afterEach(cleanup)

it.each(Object.keys(WALLPAPER_CARD_COPY) as PrismLocaleCode[])('localizes saved selection, empty/loading state and validation feedback in %s', locale => {
  const copy = WALLPAPER_CARD_COPY[locale]
  const view = render(<WallpaperSelectionSummary locale={locale} actions={<button>Choose</button>} />)
  expect(screen.getByText(copy.loading)).toBeTruthy()
  view.rerender(<WallpaperSelectionSummary locale={locale} selection={{ source:'builtin', builtinId:'liquid-mica', enabled:false }} actions={null} />)
  expect(screen.getByText(copy.worldMica)).toBeTruthy()
  expect(screen.getByText(copy.selection)).toBeTruthy()
  expect(screen.getByText(translatePrism(locale, 'offLabel'))).toBeTruthy()
  view.rerender(<WallpaperSelectionSummary locale={locale} selection={{ source:'none', enabled:false }} actions={null} />)
  expect(screen.getByText(copy.noSource)).toBeTruthy()
  expect(wallpaperCardError(locale,'invalid-magic-bytes')).toBe(copy.errInvalidMagic)
  expect(wallpaperCardError(locale,'unrecognized')).toBeUndefined()
})

it('displays only a local basename and gives confirmed Workshop identity precedence over the cover filename', () => {
  const view=render(<WallpaperSelectionSummary locale="en" selection={{mediaPath:'D:\\private\\gallery\\lake.webm', enabled:true}} actions={null} />)
  expect(screen.getByText('lake.webm')).toBeTruthy()
  expect(view.container.textContent).not.toContain('private')
  view.rerender(<WallpaperSelectionSummary locale="en" selection={{source:'local', mediaPath:'D:/Workshop/42/preview.png', steamSceneId:'42', enabled:true}} actions={null} />)
  expect(screen.getByText('Steam #42')).toBeTruthy()
  expect(view.container.textContent).not.toContain('preview.png')
})
