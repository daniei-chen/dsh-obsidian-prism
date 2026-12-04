import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'

const directories: string[] = []
function deferred() {
  let resolve!: (value: string | null) => void
  let reject!: (error: Error) => void
  const promise = new Promise<string | null>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-picker-lifetime-'))
  directories.push(directory)
  const mediaPath = path.join(directory, 'image.png')
  fs.writeFileSync(mediaPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
  const picks: ReturnType<typeof deferred>[] = []
  const pickMediaImpl = vi.fn((_signal?: AbortSignal) => {
    const pick = deferred()
    picks.push(pick)
    return pick.promise
  })
  const configPath = path.join(directory, 'wallpaper.json')
  const service = new WallpaperService({ configPath, pickMediaImpl })
  return { service, mediaPath, configPath, picks, pickMediaImpl }
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('wallpaper picker commit ownership', () => {
  it.each(['clear', 'disable', 'visual-edit'] as const)('cannot undo a later successful %s operation', async (operation) => {
    const f = fixture()
    expect(f.service.setConfig({ mediaPath: f.mediaPath, enabled: true })).toMatchObject({ ok: true })
    const pending = f.service.pickMedia()
    const confirmed = operation === 'clear'
      ? f.service.clearMedia()
      : f.service.setConfig(operation === 'disable' ? { enabled: false } : { opacity: 0.7 })
    const bytes = fs.readFileSync(f.configPath, 'utf8')
    f.picks[0]!.resolve(f.mediaPath)
    expect(await pending).toEqual({ ok: false, cancelled: true, reason: 'superseded' })
    expect(f.service.getConfig()).toEqual(confirmed)
    expect(fs.readFileSync(f.configPath, 'utf8')).toBe(bytes)
    expect(new WallpaperService({ configPath: f.configPath }).getConfig()).toEqual(confirmed)
  })

  it('allows only the latest picker to commit regardless of return order', async () => {
    const f = fixture()
    const first = f.service.pickMedia()
    const second = f.service.pickMedia()
    f.picks[0]!.resolve(f.mediaPath)
    expect(await first).toMatchObject({ ok: false, reason: 'superseded' })
    expect(fs.existsSync(f.configPath)).toBe(false)
    f.picks[1]!.resolve(f.mediaPath)
    expect(await second).toMatchObject({ ok: true, enabled: true, mediaPath: f.mediaPath })
  })

  it('does not open an already aborted request and discards a late selected file', async () => {
    const f = fixture()
    const aborted = new AbortController()
    aborted.abort()
    expect(await f.service.handleAction('pick-media', {}, aborted.signal)).toMatchObject({ reason: 'cancelled' })
    expect(f.pickMediaImpl).not.toHaveBeenCalled()
    const active = new AbortController()
    const pending = f.service.handleAction('pick-media', {}, active.signal)
    const pickerSignal = f.pickMediaImpl.mock.calls[0]![0]!
    expect(pickerSignal.aborted).toBe(false)
    active.abort()
    expect(pickerSignal.aborted).toBe(true)
    f.picks[0]!.resolve(f.mediaPath)
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' })
    expect(fs.existsSync(f.configPath)).toBe(false)
  })

  it('normalizes aborted picker errors while surfacing unrelated picker failures', async () => {
    const f = fixture()
    const abort = new AbortController()
    const cancelled = f.service.pickMedia(abort.signal)
    abort.abort()
    f.picks[0]!.reject(new Error('process aborted'))
    expect(await cancelled).toMatchObject({ ok: false, cancelled: true, reason: 'cancelled' })
    const failure = f.service.pickMedia()
    f.picks[1]!.reject(new Error('picker unavailable'))
    await expect(failure).rejects.toThrow('picker unavailable')
  })

  it('cancels the native-picker operation immediately when a later mutation commits', async () => {
    const f = fixture()
    f.pickMediaImpl.mockImplementationOnce(signal => new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => { reject(new Error('native picker stopped')) }, { once: true })
    }))
    const pending = f.service.pickMedia()
    f.service.clearMedia()
    expect(f.pickMediaImpl.mock.calls[0]![0]!.aborted).toBe(true)
    expect(await pending).toEqual({ ok: false, cancelled: true, reason: 'superseded' })
    expect(f.service.getConfig()).toMatchObject({ enabled: false, mediaPath: '' })
  })
})
