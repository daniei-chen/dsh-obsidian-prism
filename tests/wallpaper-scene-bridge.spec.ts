import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readdirSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { WallpaperLiveSceneHost } from '../src/theme/host/wallpaper-live-scene.ts'

vi.mock('node:child_process', () => ({ spawn: vi.fn(), execFile: vi.fn() }))
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }))

it('resumes a paused bridge, waits for property application and retries capture readiness once', async () => {
  const temp = await fs.realpath(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(temp, 'prism-scene-bridge-'))
  const commands: { type: string; fps?: number }[] = []
  const requests: Record<string, unknown>[] = []
  const properties = Promise.withResolvers<() => void>()
  class ControlSocket extends EventTarget {
    static readonly OPEN = 1
    readyState = 1
    constructor() {
      super()
      queueMicrotask(() => this.dispatchEvent(new Event('open')))
    }
    send(body: string) {
      const request = JSON.parse(body)
      requests.push(request)
      const reply = requests.length === 1
        ? { type: 'bake_done', requestId: request.requestId, ok: false, error: 'wgc_capturer_not_ready' }
        : { type: 'bake_done', requestId: request.requestId, ok: true }
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(reply) })))
    }
    close() {
      this.readyState = 3
      this.dispatchEvent(new Event('close'))
    }
  }
  const host = await (async () => {
    for (const executable of ['wallpaper64.exe', 'obsidian-prism-wgc-bridge.exe', 'ffmpeg.exe']) {
      await fs.writeFile(path.join(directory, executable), 'test fixture')
    }
    vi.stubEnv('PRISM_WALLPAPER_ENGINE', path.join(directory, 'wallpaper64.exe'))
    vi.stubEnv('PRISM_WALLPAPER_SCENE_BRIDGE', path.join(directory, 'obsidian-prism-wgc-bridge.exe'))
    vi.stubEnv('PRISM_WALLPAPER_SCENE_BRIDGE_SHA256', createHash('sha256').update('test fixture').digest('hex'))
    vi.stubEnv('PRISM_WALLPAPER_FFMPEG', path.join(directory, 'ffmpeg.exe'))
    vi.stubGlobal('WebSocket', ControlSocket)
    vi.spyOn(WallpaperLiveSceneHost.prototype, 'configured', 'get').mockReturnValue(true)
    return new WallpaperLiveSceneHost()
  })()
  try {
    const ledger = path.join(directory, 'scene-windows')
    let recorded = ''
    vi.mocked(spawn).mockImplementationOnce((_engine, args) => {
      const title = (args as string[])[5]
      recorded = `${title}.${process.pid}.json`
      expect(readdirSync(ledger)).toContain(recorded)
      return new EventEmitter() as ReturnType<typeof spawn>
    })
    const bridge = Object.assign(new EventEmitter(), {
      pid: 123, exitCode: null, stdin: new PassThrough(), stdout: new PassThrough(),
      kill: vi.fn(),
    })
    bridge.stdin.on('data', chunk => commands.push(JSON.parse(String(chunk))))
    bridge.stdin.once('finish', () => bridge.emit('close'))
    vi.mocked(spawn).mockImplementationOnce(() => {
      queueMicrotask(() => bridge.stdout.write('{"event":"ready","port":12345,"fps":12}\n'))
      return bridge as unknown as ReturnType<typeof spawn>
    })
    vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
      if (Array.isArray(_args) && _args.includes('applyProperties')) {
        properties.resolve(() => callback?.(null, '', ''))
      } else if (Array.isArray(_args) && _args.includes('closeWallpaper')) {
        expect(readdirSync(ledger)).toContain(recorded)
        callback?.(null, '', '')
      }
      return new EventEmitter() as ReturnType<typeof execFile>
    })
    host.configureBake(path.join(directory, 'rendered-cache'))
    expect(await host.start(path.join(directory, 'project.json'))).toBe(true)
    const scene = host.descriptor!
    expect(host.control(scene.id, 'wpv_test', 0)).toBe(true)
    expect(host.control(scene.id, 'wpv_test', 12)).toBe(true)
    expect(commands.splice(0)).toMatchObject([
      { type: 'throttle', fps: 0 }, { type: 'throttle', fps: 12 }, { type: 'resume' },
    ])
    expect(host.control(scene.id, 'wpv_test', 0)).toBe(true)
    commands.length = 0
    const applying = host.applyProperties({ strength: 8 })
    const releaseProperties = await properties.promise
    const recording = host.bake(path.join(directory, 'result.mp4'), 15, new AbortController().signal, () => {})
    await Promise.resolve()
    expect(requests).toEqual([])
    releaseProperties()
    expect(await applying).toBe(true)
    expect(await recording).toBe(true)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual(requests[0])
    expect(commands).toMatchObject([
      { type: 'throttle', fps: 12 }, { type: 'resume' }, { type: 'resume' }, { type: 'throttle', fps: 0 },
    ])
    host.stop()
    expect(await fs.readdir(ledger)).toEqual([])
  } finally {
    host.stop()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    if (path.dirname(await fs.realpath(directory)) !== temp) throw new Error('Unexpected fixture location')
    await fs.rm(directory, { recursive: true })
  }
})
