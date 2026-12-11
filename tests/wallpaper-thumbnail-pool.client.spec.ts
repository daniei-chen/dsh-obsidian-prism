// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWallpaperThumbnailPool } from '../src/theme/client/runtime/wallpaper-thumbnail-pool.ts'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('upstream wallpaper thumbnail scheduling', () => {
  it('limits active image requests to four, frees failed/timed-out slots and cancels on unmount', () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const images = Array.from({ length: 7 }, () => document.createElement('img'))
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    expect(images.map(image => image.hasAttribute('src'))).toEqual([true, true, true, true, false, false, false])
    images[0].dispatchEvent(new Event('load'))
    expect(images[4].getAttribute('src')).toBe('/media/4')
    images[1].dispatchEvent(new Event('error'))
    expect(images[1].hasAttribute('src')).toBe(false)
    expect(images[5].getAttribute('src')).toBe('/media/5')
    vi.advanceTimersByTime(8_000)
    expect(images[6].getAttribute('src')).toBe('/media/6')
    for (const cancel of remove) cancel()
    expect(images.every(image => !image.hasAttribute('src'))).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('requests only intersecting cards and releases the observer when the gallery closes', () => {
    let changed: IntersectionObserverCallback
    const disconnect = vi.fn(), unobserve = vi.fn(), observed: Element[] = []
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { changed = callback }
      observe(element: Element) { observed.push(element) }
      unobserve = unobserve
      disconnect = disconnect
    })
    const pool = createWallpaperThumbnailPool()
    const images = [document.createElement('img'), document.createElement('img')]
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    expect(observed).toEqual(images)
    expect(images.every(image => !image.hasAttribute('src'))).toBe(true)
    changed!([{ target: images[1], isIntersecting: true }] as IntersectionObserverEntry[], {} as IntersectionObserver)
    expect(images[0].hasAttribute('src')).toBe(false)
    expect(images[1].getAttribute('src')).toBe('/media/1')
    remove.forEach(cancel => cancel())
    expect(disconnect).toHaveBeenCalledOnce()
    expect(unobserve).toHaveBeenCalledWith(images[1])
  })
})
