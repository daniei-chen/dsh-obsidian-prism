/** Local, explicitly configured beta.10 scene companion, with native ownership of the preview lifetime. */
import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { canonicalRealpathSync, hasBlockedUncOrDevicePath, hasSymlinkInChain, isSensitivePath } from './path-guard.ts'
import { closeSceneWindow, recordSceneWindow, recoverSceneWindows } from './wallpaper-scene-ledger.ts'
import { captureSceneWindow } from './wallpaper-window-recorder.ts'
import { readWallpaperLiveScene, type WallpaperLiveScene } from '../shared/wallpaper-live-scene.ts'
import type { ScenePropertyValues } from '../shared/wallpaper-scene-properties.mjs'

type SceneProcess = {
  title: string
  request: AbortController
  bridge?: ChildProcess
  descriptor?: WallpaperLiveScene
  engine: string
  previewRecord?: string
  viewers: Map<string, { fps: number; expiresAt: number }>
  fps: number
  leaseTimer?: ReturnType<typeof setInterval>
  properties: Promise<boolean>
  switching?: { seq: number; acknowledge(ok: boolean): void }
  controlToken: string
  baking: boolean
  bakeAvailable: boolean
}

const SCENE_FPS = 12
const VIEWER_LEASE_MS = 15000

function regularExecutable(input: string, allowedName: RegExp, maxBytes = 64 * 1024 * 1024): string | undefined {
  if (!path.isAbsolute(input) || hasBlockedUncOrDevicePath(input) || hasSymlinkInChain(input)) return
  try {
    const file = canonicalRealpathSync(input)
    const stat = lstatSync(file)
    if (stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= maxBytes
      && allowedName.test(path.basename(file))) return file
  } catch {}
}

function openPreview(engine: string, file: string, title: string, x = '639', y = '359') {
  return spawn(engine, ['-control', 'openWallpaper', '-file', file, '-playInWindow', title,
    '-width', '640', '-height', '360', '-borderless', 'true', '-x', x, '-y', y], {
    cwd: path.dirname(engine), windowsHide: true, stdio: 'ignore',
  })
}

function applyPreviewProperties(engine: string, title: string, values: ScenePropertyValues, signal: AbortSignal): Promise<boolean> {
  // Keep the raw-property sentinel outside user-supplied JSON string values.
  let json = ''
  try {
    json = JSON.stringify(values).replaceAll('~', '\\u007e')
  } catch {
    return Promise.resolve(false)
  }
  if (json.length > 12000 || signal.aborted) return Promise.resolve(false)
  return new Promise<boolean>(resolve => {
    execFile(engine, ['-control', 'applyProperties', '-location', title, '-properties', 'RAW~(' + json + ')~END'],
      { cwd: path.dirname(engine), windowsHide: true, windowsVerbatimArguments: true, timeout: 10000, signal },
      error => resolve(!error))
  }).catch(() => false)
}

export class WallpaperLiveSceneHost {
  private scene: SceneProcess | undefined
  private readonly bridgePath = process.env.PRISM_WALLPAPER_SCENE_BRIDGE?.trim() ?? ''
  private readonly bridgeSha256 = process.env.PRISM_WALLPAPER_SCENE_BRIDGE_SHA256?.trim().toLowerCase() ?? ''
  private readonly enginePath = process.env.PRISM_WALLPAPER_ENGINE?.trim() ?? ''
  private readonly ffmpegPath = process.env.PRISM_WALLPAPER_FFMPEG?.trim() ?? ''
  private bakeDir: string | undefined
  private closing: Promise<boolean> | undefined

  configureBake(directory: string): void { this.bakeDir = directory }
  get canBake(): boolean { return Boolean(this.scene?.descriptor && this.scene.bakeAvailable) }
  get canRender(): boolean {
    return process.platform === 'win32' && Boolean(this.bakeDir && this.enginePath && this.ffmpegPath)
  }
  get bridgePid(): number | undefined { return this.scene?.bridge?.pid }
  get nativePreferencesPath(): string | undefined {
    const engine = this.scene?.engine
    return engine && path.join(path.dirname(engine), 'config.json')
  }

  get configured(): boolean {
    return process.platform === 'win32' && process.arch === 'x64'
      && Boolean(this.bridgePath && this.enginePath && /^[0-9a-f]{64}$/.test(this.bridgeSha256))
  }

  get descriptor(): WallpaperLiveScene | null { return this.scene?.descriptor ?? null }

  async start(file: string, signal?: AbortSignal, values?: ScenePropertyValues): Promise<boolean> {
    const directory = this.bakeDir && path.join(path.dirname(this.bakeDir), 'scene-windows')
    if (!directory || !this.configured || signal?.aborted) return false
    this.stop()
    const engine = regularExecutable(this.enginePath, /^wallpaper(?:32|64)\.exe$/i)
    const bridge = regularExecutable(this.bridgePath, /^obsidian-prism-wgc-bridge\.exe$/i)
    if (!engine || !bridge || isSensitivePath(bridge)) return false
    try {
      if (createHash('sha256').update(readFileSync(bridge)).digest('hex') !== this.bridgeSha256) return false
    } catch { return false }
    const request = new AbortController()
    const lifetime = signal ? AbortSignal.any([request.signal, signal]) : request.signal
    const id = randomUUID().replaceAll('-', '')
    const title = 'PrismScene_' + id
    const scene: SceneProcess = { engine, title, request, viewers: new Map(), fps: SCENE_FPS, properties: Promise.resolve(true),
      controlToken: randomBytes(24).toString('hex'), baking: false, bakeAvailable: false }
    const token = randomBytes(24).toString('hex')
    this.scene = scene
    try {
      await this.closing
      lifetime.throwIfAborted()
      await recoverSceneWindows(directory, engine, lifetime)
      lifetime.throwIfAborted()
      scene.previewRecord = recordSceneWindow(directory, engine, title)
      const warm = openPreview(engine, file, title)
      warm.once('error', () => request.abort())
      // The pinned bridge can bind to the early Wallpaper Engine loading
      // window. Allow the preview to initialize before asking the bridge to bind.
      await delay(3400, undefined, { signal: lifetime })
      lifetime.throwIfAborted()
      if (values && Object.keys(values).length) await this.applyProperties(values)
      lifetime.throwIfAborted()
      const ffmpeg = this.bakeDir && regularExecutable(this.ffmpegPath, /^ffmpeg\.exe$/i, 256 * 1024 * 1024)
      scene.bakeAvailable = Boolean(ffmpeg)
      const child = spawn(bridge, ['--window-title', title, '--port', '0', '--token', token, '--control-token', scene.controlToken,
        '--capture', 'auto', '--width', '640', '--height', '360', '--fps', String(SCENE_FPS),
        '--parent-pid', String(process.pid), '--host-process', path.basename(process.execPath, '.exe'), '--wait-ms', '17000',
        ...(ffmpeg ? ['--ffmpeg', ffmpeg, '--bake-dir', this.bakeDir!] : [])], {
        cwd: path.dirname(bridge), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
      })
      scene.bridge = child
      child.stdin.on('error', () => { if (this.scene === scene) this.stop() })
      const descriptor = await new Promise<WallpaperLiveScene>((resolve, reject) => {
        let buffer = ''
        const finish = () => { clearTimeout(timer); lifetime.removeEventListener('abort', abort) }
        const abort = () => { finish(); reject(new Error('Scene setup cancelled')) }
        const timer = setTimeout(abort, 22000)
        lifetime.addEventListener('abort', abort, { once: true })
        child.once('error', abort)
        child.once('close', () => {
          abort()
          if (this.scene === scene) this.stop()
        })
        child.stdout.setEncoding('utf8')
        child.stdout.on('data', (chunk: string) => {
          buffer += chunk
          if (buffer.length > 65536) { abort(); return }
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            try {
              const data = JSON.parse(line)
              if (data.event === 'scene_switched' && scene.switching && data.switchSeq === scene.switching.seq) {
                scene.switching.acknowledge(data.ok === true)
              }
              if (data.event === 'error') { abort(); return }
              if (data.event !== 'ready') continue
              const stream = readWallpaperLiveScene({ id, port: data.port, fps: data.fps, token })
              if (!stream) { abort(); return }
              finish()
              resolve(stream)
            } catch { /* The child may emit non-JSON diagnostics. */ }
          }
        })
      })
      lifetime.throwIfAborted()
      if (this.scene !== scene) return false
      scene.descriptor = descriptor
      scene.leaseTimer = setInterval(() => this.syncViewers(scene), 5000)
      scene.leaseTimer.unref()
      return true
    } catch {
      if (this.scene === scene) this.stop()
      return false
    }
  }

  async switchScene(file: string, workshopId: string, signal: AbortSignal, values?: ScenePropertyValues): Promise<boolean> {
    const scene = this.scene
    const descriptor = scene?.descriptor
    const input = scene?.bridge?.stdin
    if (!scene || !descriptor || !input?.writable || scene.switching || scene.baking || signal.aborted
      || !/^\d{1,16}$/.test(workshopId)) return false
    const seq = (descriptor.switchSeq ?? 0) + 1
    const lifetime = AbortSignal.any([scene.request.signal, signal, AbortSignal.timeout(18000)])
    const command = { switchSeq: seq, workshopId, windowTitle: scene.title }
    let acknowledge!: (ok: boolean) => void
    const ready = new Promise<boolean>(resolve => { acknowledge = resolve })
    const abort = () => acknowledge(false)
    lifetime.addEventListener('abort', abort, { once: true })
    scene.switching = { seq, acknowledge }
    try {
      input.write(JSON.stringify({ ...command, type: 'prepare_switch' }) + '\n')
      await delay(120, undefined, { signal: lifetime })
      const preview = openPreview(scene.engine, file, scene.title)
      preview.once('error', abort)
      await delay(3400, undefined, { signal: lifetime })
      if (values && Object.keys(values).length) await this.applyProperties(values)
      lifetime.throwIfAborted()
      input.write(JSON.stringify({ ...command, type: 'rebind' }) + '\n')
      if (!await ready || lifetime.aborted || this.scene !== scene) return false
      scene.descriptor = { ...descriptor, switchSeq: seq, workshopId }
      // Rebind restores capture even if every viewer was previously paused.
      scene.fps = -1
      return true
    } catch { return false }
    finally {
      lifetime.removeEventListener('abort', abort)
      scene.switching = undefined
      if (this.scene === scene && scene.descriptor?.switchSeq === seq) this.syncViewers(scene)
      else if (this.scene === scene) this.stop()
    }
  }

  async bake(outputPath: string, seconds: number, signal: AbortSignal, onProgress: (progress: number) => void): Promise<boolean> {
    const scene = this.scene
    const descriptor = scene?.descriptor
    if (!scene || !descriptor || !this.canBake || scene.baking || scene.switching || signal.aborted) return false
    const requestId = randomUUID()
    const lifetime = AbortSignal.any([signal, scene.request.signal, AbortSignal.timeout((seconds + 15) * 1000)])
    scene.baking = true
    const input = scene.bridge?.stdin
    const resume = () => {
      if (input?.writable) input.write(JSON.stringify({ type: 'resume', switchSeq: descriptor.switchSeq, workshopId: descriptor.workshopId }) + '\n')
    }
    try {
      const propertiesApplied = await scene.properties
      if (!propertiesApplied || lifetime.aborted || this.scene !== scene) return false
      const paused = scene.fps === 0
      this.syncViewers(scene)
      if (!paused) resume()
      return await new Promise<boolean>(resolve => {
        const url = new URL('/control', 'ws://127.0.0.1:' + descriptor.port)
        url.searchParams.set('token', scene.controlToken)
        const socket = new WebSocket(url)
        let settled = false
        let readyRetry: ReturnType<typeof setTimeout> | undefined
        let retried = false
        const requestBake = () => {
          if (!settled && !lifetime.aborted && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'bake', requestId, outputPath, durationSec: seconds }))
          }
        }
        const finish = (ok: boolean) => {
          if (settled) return
          settled = true
          clearTimeout(readyRetry)
          lifetime.removeEventListener('abort', abort)
          const input = scene.bridge?.stdin
          if (!ok && input?.writable) input.write(JSON.stringify({ type: 'cancel_bake', requestId }) + '\n')
          socket.close()
          resolve(ok)
        }
        const abort = () => finish(false)
        lifetime.addEventListener('abort', abort, { once: true })
        socket.addEventListener('open', requestBake, { once: true })
        socket.addEventListener('message', event => {
          if (typeof event.data !== 'string') return
          try {
            const reply = JSON.parse(event.data)
            if (reply.type === 'bake_progress' && reply.requestId === requestId && Number.isFinite(reply.pct)) {
              onProgress(Math.max(0, Math.min(100, Math.round(reply.pct))))
            }
            if (reply.type !== 'bake_done' || reply.requestId !== requestId) return
            if (!retried && reply.ok === false && reply.error === 'wgc_capturer_not_ready') {
              retried = true
              resume()
              readyRetry = setTimeout(requestBake, 750)
            } else finish(reply.ok === true)
          } catch { /* Ignore unrelated bridge messages. */ }
        })
        socket.addEventListener('error', () => finish(false), { once: true })
        socket.addEventListener('close', () => finish(false), { once: true })
      })
    } catch { return false }
    finally {
      scene.baking = false
      if (this.scene === scene) this.syncViewers(scene)
    }
  }

  async render(file: string, output: string, seconds: number, values: ScenePropertyValues,
    signal: AbortSignal, onProgress: (progress: number) => void,
  ): Promise<boolean> {
    if (!this.canRender || signal.aborted || !this.bakeDir) return false
    const directory = path.join(path.dirname(this.bakeDir), 'scene-windows')
    const engine = regularExecutable(this.enginePath, /^wallpaper(?:32|64)\.exe$/i)
    const ffmpeg = regularExecutable(this.ffmpegPath, /^ffmpeg\.exe$/i, 256 * 1024 * 1024)
    if (!engine || !ffmpeg) return false
    const title = 'PrismScene_' + randomUUID().replaceAll('-', '')
    const opening = new AbortController()
    const lifetime = AbortSignal.any([signal, opening.signal])
    let record: string | undefined
    try {
      await this.closing
      await recoverSceneWindows(directory, engine, lifetime)
      lifetime.throwIfAborted()
      record = recordSceneWindow(directory, engine, title)
      const preview = openPreview(engine, file, title, '-32000', '-32000')
      preview.once('error', () => opening.abort())
      await delay(3400, undefined, { signal: lifetime })
      if (!await applyPreviewProperties(engine, title, { ...values, volume: 0 }, lifetime)) return false
      return await captureSceneWindow(ffmpeg, title, output, seconds, lifetime, onProgress)
    } catch {
      return false
    } finally {
      if (record) await closeSceneWindow(engine, title, record)
    }
  }

  applyProperties(values: ScenePropertyValues): Promise<boolean> {
    const scene = this.scene
    if (!scene) return Promise.resolve(false)
    const apply = scene.properties.then(() => {
      if (this.scene !== scene || scene.request.signal.aborted) return false
      return applyPreviewProperties(scene.engine, scene.title, values, scene.request.signal)
    })
    scene.properties = apply
    return apply
  }

  control(id: unknown, viewer: unknown, fps: unknown): boolean {
    const scene = this.scene
    if (!scene?.descriptor || scene.descriptor.id !== id || typeof viewer !== 'string' || !/^wpv_[a-z0-9_]{3,80}$/i.test(viewer)
      || fps !== null && (typeof fps !== 'number' || !Number.isInteger(fps) || fps < 0 || fps > scene.descriptor.fps)) return false
    if (fps === null) scene.viewers.delete(viewer)
    else if (scene.viewers.size < 32 || scene.viewers.has(viewer)) scene.viewers.set(viewer, { fps, expiresAt: Date.now() + VIEWER_LEASE_MS })
    else return false
    this.syncViewers(scene)
    return true
  }

  private syncViewers(scene: SceneProcess): void {
    if (scene.switching) return
    const now = Date.now()
    let fps = scene.baking ? SCENE_FPS : 0
    for (const [id, viewer] of scene.viewers) {
      if (viewer.expiresAt <= now) scene.viewers.delete(id)
      else fps = Math.max(fps, viewer.fps)
    }
    if (scene.fps === fps) return
    const input = scene.bridge?.stdin
    if (!input?.writable) return
    const resumed = scene.fps === 0 && fps > 0
    scene.fps = fps
    input.write(JSON.stringify({ type: 'throttle', fps }) + '\n')
    // In particular a PrintWindow target can stay paused after its frame rate
    // changes. Restore the target explicitly when its first viewer returns.
    if (resumed) input.write(JSON.stringify({ type: 'resume',
      switchSeq: scene.descriptor?.switchSeq, workshopId: scene.descriptor?.workshopId }) + '\n')
  }

  stop(): void {
    const scene = this.scene
    if (!scene) return
    this.scene = undefined
    scene.request.abort()
    clearInterval(scene.leaseTimer)
    const bridge = scene.bridge
    if (bridge && bridge.exitCode === null) {
      bridge.stdin?.end('{"type":"shutdown"}\n')
      const timer = setTimeout(() => { if (bridge.exitCode === null) bridge.kill() }, 500)
      timer.unref()
      bridge.once('close', () => clearTimeout(timer))
    }
    if (scene.previewRecord) {
      const closing = closeSceneWindow(scene.engine, scene.title, scene.previewRecord)
      this.closing = closing
      void closing.then(() => { if (this.closing === closing) this.closing = undefined })
    }
  }
}
