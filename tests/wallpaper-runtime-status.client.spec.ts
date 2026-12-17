// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { parseWallpaperRuntimeStatus, readWallpaperRuntimeStatus } from '../src/theme/shared/wallpaper-runtime-status.ts'

afterEach(() => { document.body.replaceChildren(); document.documentElement.removeAttribute('data-ag-prism-wallpaper') })

it('uses actual live frames rather than a decoded cover and discards a removed root', () => {
  const root = document.createElement('div')
  root.id = 'ag-prism-wallpaper-root'
  root.setAttribute('data-prism-wallpaper-render-mode', 'live-scene')
  const cover = document.createElement('img')
  Object.defineProperties(cover, { complete:{value:true}, naturalWidth:{value:320} })
  root.append(cover)
  document.body.append(root)
  document.documentElement.setAttribute('data-ag-prism-wallpaper', 'on')
  expect(readWallpaperRuntimeStatus(document)).toMatchObject({enabled:true, mediaReady:false})
  const stage = document.createElement('div')
  stage.setAttribute('data-prism-live-frame', 'worker')
  root.append(stage)
  expect(readWallpaperRuntimeStatus(document)).toMatchObject({enabled:true, mediaReady:true})
  root.remove()
  expect(readWallpaperRuntimeStatus(document)).toBeUndefined()
})

it('requires an explicit boolean owner state and never infers readiness from a truthy value', () => {
  for (const value of [null, 3, {}, {enabled:'true'}]) expect(parseWallpaperRuntimeStatus(value)).toBeUndefined()
  expect(parseWallpaperRuntimeStatus({enabled:true, mediaReady:'true', renderMode:3, lastError:null})).toEqual({
    enabled:true, mediaReady:false, renderMode:'idle', lastError:'', mediaKind:'image', mediaFallback:'',
  })
})

it('exposes only safe sampled surface colors and ignores CSS injection-shaped values', () => {
  const root = document.createElement('div')
  root.id = 'ag-prism-wallpaper-root'
  root.setAttribute('data-prism-wallpaper-render-mode', 'builtin')
  const builtin = document.createElement('div')
  builtin.setAttribute('data-prism-wallpaper-builtin', '')
  root.append(builtin)
  document.body.append(root)
  document.documentElement.setAttribute('data-ag-prism-wallpaper', 'on')
  document.documentElement.style.setProperty('--ag-wp-glow-0', '#123456')
  document.documentElement.style.setProperty('--ag-wp-glow-3', 'rgb(10, 20, 30)')
  expect(readWallpaperRuntimeStatus(document)).toMatchObject({swatchStart:'#123456', swatchEnd:'rgb(10, 20, 30)'})
  document.documentElement.style.setProperty('--ag-wp-glow-0', 'url(javascript:bad)')
  expect(readWallpaperRuntimeStatus(document)).toMatchObject({swatchStart:'rgb(10, 20, 30)', swatchEnd:'rgb(10, 20, 30)'})
})
