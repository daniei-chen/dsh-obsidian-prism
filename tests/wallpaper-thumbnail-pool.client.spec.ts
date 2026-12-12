// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWallpaperThumbnailPool } from '../src/theme/client/runtime/wallpaper-thumbnail-pool.ts'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function observeThumbnails() {
  const instances: Observer[] = []
  class Observer {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
    constructor(readonly changed: IntersectionObserverCallback, readonly options: IntersectionObserverInit) { instances.push(this) }
    emit(...entries: Array<[HTMLImageElement, boolean]>) {
      this.changed(entries.map(([target, isIntersecting]) => ({ target, isIntersecting })) as unknown as IntersectionObserverEntry[], this as unknown as IntersectionObserver)
    }
  }
  vi.stubGlobal('IntersectionObserver', Observer)
  return instances
}

function deferredDecode(image: HTMLImageElement) {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  const decode = vi.fn(() => promise)
  Object.defineProperty(image, 'decode', { configurable: true, value: decode })
  return { decode, resolve, reject }
}

describe('wallpaper thumbnail pool lifecycle', () => {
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
    vi.useFakeTimers()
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
    changed!([{ target: images[1], isIntersecting: true }] as unknown as IntersectionObserverEntry[], {} as IntersectionObserver)
    expect(images[0].hasAttribute('src')).toBe(false)
    expect(images[1].getAttribute('src')).toBe('/media/1')
    remove.forEach(cancel => cancel())
    expect(disconnect).toHaveBeenCalledOnce()
    expect(unobserve).toHaveBeenCalledWith(images[1])
  })

  it('keeps the four slots occupied through asynchronous decode and ignores duplicate load events', async () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const images = Array.from({ length: 6 }, () => document.createElement('img'))
    const decodes = images.map(deferredDecode)
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    for (const image of images.slice(0, 4)) image.dispatchEvent(new Event('load'))
    images[0].dispatchEvent(new Event('load'))
    expect(decodes.slice(0, 4).map(item => item.decode.mock.calls.length)).toEqual([1, 1, 1, 1])
    expect(images.slice(4).every(image => !image.hasAttribute('src'))).toBe(true)
    expect(vi.getTimerCount()).toBe(4)
    decodes[0].resolve()
    await Promise.resolve()
    expect(images[4].getAttribute('src')).toBe('/media/4')
    expect(images[5].hasAttribute('src')).toBe(false)
    remove.forEach(cancel => cancel())
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases failed decodes and detaches their listeners before admitting another image', async () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const images = Array.from({ length: 5 }, () => document.createElement('img'))
    const decoded = deferredDecode(images[0])
    const listeners = vi.spyOn(images[0], 'addEventListener')
    const detached = vi.spyOn(images[0], 'removeEventListener')
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    images[0].dispatchEvent(new Event('load'))
    decoded.reject(new Error('decode failed'))
    await Promise.resolve()
    expect(images[0].hasAttribute('src')).toBe(false)
    expect(images[0].dataset.prismThumbnailFailed).toBe('true')
    expect(images[4].getAttribute('src')).toBe('/media/4')
    for (const [type, listener] of listeners.mock.calls) expect(detached).toHaveBeenCalledWith(type, listener)
    remove.forEach(cancel => cancel())
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels offscreen loads before pumping the remaining visible queue, then reloads on reentry', () => {
    vi.useFakeTimers()
    const observers = observeThumbnails()
    const pool = createWallpaperThumbnailPool()
    const images = Array.from({ length: 6 }, () => document.createElement('img'))
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    const observer = observers[0]
    expect(observer.options).toEqual({ rootMargin: '120px 0px', threshold: 0.01 })
    observer.emit(...images.map(image => [image, true] as [HTMLImageElement, boolean]))
    observer.emit([images[0], false], [images[4], false])
    expect(images[0].hasAttribute('src')).toBe(false)
    expect(images[0].dataset.prismThumbnailFailed).toBeUndefined()
    expect(images[4].hasAttribute('src')).toBe(false)
    expect(images[5].getAttribute('src')).toBe('/media/5')
    expect(vi.getTimerCount()).toBe(4)
    observer.emit([images[0], true])
    expect(images[0].hasAttribute('src')).toBe(false)
    images[1].dispatchEvent(new Event('load'))
    expect(images[0].getAttribute('src')).toBe('/media/0')
    remove.forEach(cancel => cancel())
    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('detaches completed listeners and releases a loaded offscreen source without losing its registration', () => {
    vi.useFakeTimers()
    const observers = observeThumbnails()
    const pool = createWallpaperThumbnailPool()
    const image = document.createElement('img')
    const listeners = vi.spyOn(image, 'addEventListener')
    const detached = vi.spyOn(image, 'removeEventListener')
    const remove = pool.add(image, '/media/loaded')
    const observer = observers[0]
    observer.emit([image, true])
    image.dispatchEvent(new Event('load'))
    expect(image.getAttribute('src')).toBe('/media/loaded')
    expect(vi.getTimerCount()).toBe(0)
    for (const [type, listener] of listeners.mock.calls) expect(detached).toHaveBeenCalledWith(type, listener)
    observer.emit([image, false])
    expect(image.hasAttribute('src')).toBe(false)
    expect(observer.unobserve).not.toHaveBeenCalled()
    observer.emit([image, true])
    expect(image.getAttribute('src')).toBe('/media/loaded')
    expect(vi.getTimerCount()).toBe(1)
    remove()
    expect(observer.unobserve).toHaveBeenCalledWith(image)
    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores a cancelled decode rejection after the same image reenters and finishes a new attempt', async () => {
    vi.useFakeTimers()
    const observers = observeThumbnails()
    const pool = createWallpaperThumbnailPool()
    const image = document.createElement('img')
    const previous = deferredDecode(image)
    const remove = pool.add(image, '/media/reenter')
    const observer = observers[0]
    observer.emit([image, true])
    image.dispatchEvent(new Event('load'))
    observer.emit([image, false])
    expect(image.hasAttribute('src')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    const current = deferredDecode(image)
    observer.emit([image, true])
    image.dispatchEvent(new Event('load'))
    previous.reject(new Error('cancelled decode'))
    await Promise.resolve()
    expect(image.getAttribute('src')).toBe('/media/reenter')
    expect(image.dataset.prismThumbnailFailed).toBeUndefined()
    expect(vi.getTimerCount()).toBe(1)
    current.resolve()
    await Promise.resolve()
    expect(vi.getTimerCount()).toBe(0)
    remove()
  })

  it('replaces ownership of the same element and makes an older cleanup harmless', async () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const image = document.createElement('img')
    const previous = deferredDecode(image)
    const oldRemove = pool.add(image, '/media/old')
    image.dispatchEvent(new Event('load'))
    vi.advanceTimersByTime(1_000)
    const current = deferredDecode(image)
    const remove = pool.add(image, '/media/new')
    oldRemove(); oldRemove()
    previous.resolve()
    await Promise.resolve()
    expect(image.getAttribute('src')).toBe('/media/new')
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(7_000)
    expect(image.getAttribute('src')).toBe('/media/new')
    image.dispatchEvent(new Event('load'))
    current.resolve()
    await Promise.resolve()
    expect(vi.getTimerCount()).toBe(0)
    remove(); remove()
    expect(image.hasAttribute('src')).toBe(false)
  })

  it('times out stalled decode, admits the next card and ignores late decode failure after unmount', async () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const images = Array.from({ length: 5 }, () => document.createElement('img'))
    const decoded = deferredDecode(images[0])
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    images[0].dispatchEvent(new Event('load'))
    expect(images[4].hasAttribute('src')).toBe(false)
    vi.advanceTimersByTime(8_000)
    expect(images[0].dataset.prismThumbnailFailed).toBe('true')
    expect(images[0].hasAttribute('src')).toBe(false)
    expect(images[4].getAttribute('src')).toBe('/media/4')
    remove.forEach(cancel => cancel())
    decoded.reject(new Error('late failure'))
    await Promise.resolve()
    expect(images.every(image => !image.hasAttribute('src'))).toBe(true)
    expect(images[4].dataset.prismThumbnailFailed).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not let events on a queued or cancelled card finish work before it starts', () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const images = Array.from({ length: 6 }, () => document.createElement('img'))
    const remove = images.map((image, index) => pool.add(image, `/media/${index}`))
    images[4].dispatchEvent(new Event('load'))
    remove[5]()
    images[0].dispatchEvent(new Event('load'))
    expect(images[4].getAttribute('src')).toBe('/media/4')
    images[5].dispatchEvent(new Event('error'))
    expect(images[5].dataset.prismThumbnailFailed).toBeUndefined()
    remove.forEach(cancel => cancel())
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores a disconnected observer callback after reopening the pool', () => {
    vi.useFakeTimers()
    const observers = observeThumbnails()
    const pool = createWallpaperThumbnailPool()
    const image = document.createElement('img')
    const oldRemove = pool.add(image, '/media/old')
    oldRemove()
    const remove = pool.add(image, '/media/new')
    observers[0].emit([image, true])
    expect(image.hasAttribute('src')).toBe(false)
    observers[1].emit([image, true])
    oldRemove()
    expect(image.getAttribute('src')).toBe('/media/new')
    remove()
    expect(observers[1].disconnect).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears a previous failure on explicit re-registration and handles synchronous decode errors', () => {
    vi.useFakeTimers(); vi.stubGlobal('IntersectionObserver', undefined)
    const pool = createWallpaperThumbnailPool()
    const image = document.createElement('img')
    Object.defineProperty(image, 'decode', { configurable: true, value: () => { throw new Error('decoder unavailable') } })
    const oldRemove = pool.add(image, '/media/old')
    image.dispatchEvent(new Event('load'))
    expect(image.dataset.prismThumbnailFailed).toBe('true')
    const remove = pool.add(image, '/media/new')
    expect(image.dataset.prismThumbnailFailed).toBeUndefined()
    oldRemove()
    expect(image.getAttribute('src')).toBe('/media/new')
    remove()
    expect(vi.getTimerCount()).toBe(0)
  })
})
