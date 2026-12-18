import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  detectOmniPreviewKind,
  lookupOmniMimeType,
  OmniHostController,
} from '../src/theme/host/omni-server.ts'

const TOKEN = 'e'.repeat(64)
const tempDirs: string[] = []

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-omni-host-'))
  tempDirs.push(dir)
  return dir
}

function makeReq(opts: {
  method?: string
  url?: string
  headers?: Record<string, string>
} = {}): IncomingMessage {
  const req = new EventEmitter() as unknown as IncomingMessage
  Object.assign(req, {
    method: opts.method ?? 'GET',
    url: opts.url ?? '/',
    headers: { host: '127.0.0.1:4173', ...opts.headers },
    socket: { remoteAddress: '127.0.0.1' },
  })
  return req
}

function makeRes(): {
  res: ServerResponse
  status: () => number
  headers: () => Record<string, string | number | string[]>
  body: () => Buffer
  json: () => Record<string, unknown>
} {
  let code = 200
  let headers: Record<string, string | number | string[]> = {}
  const chunks: Buffer[] = []
  const res = new EventEmitter() as unknown as ServerResponse
  Object.assign(res, {
    headersSent: false,
    destroyed: false,
    writeHead(nextCode: number, nextHeaders: Record<string, string | number | string[]> = {}) {
      code = nextCode
      headers = { ...nextHeaders }
      res.headersSent = true
      return res
    },
    write(chunk: Buffer | string) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      return true
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      res.emit('finish')
      return res
    },
    destroy() {
      res.destroyed = true
      return res
    },
  })
  return {
    res,
    status: () => code,
    headers: () => headers,
    body: () => Buffer.concat(chunks),
    json: () => JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('Omni host portable security and lifecycle', () => {
  it('classifies XHTML as HTML in metadata, viewer output, and range streams', async () => {
    expect(detectOmniPreviewKind('page.xhtml')).toBe('html')
    expect(detectOmniPreviewKind('page.bin', 'application/xhtml+xml')).toBe('html')
    expect(lookupOmniMimeType('page.xhtml')).toBe('application/xhtml+xml; charset=utf-8')

    const dir = makeTmpDir()
    const file = path.join(dir, 'page.xhtml')
    fs.writeFileSync(file, '<!doctype html><html><body>xhtml</body></html>', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })

    const meta = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN } }),
      meta.res,
      '/meta',
      new URL(`http://127.0.0.1/prism-api/omni/meta?path=${encodeURIComponent(file)}`),
    )
    expect(meta.status()).toBe(200)
    expect(meta.json()).toMatchObject({
      ok: true,
      previewKind: 'html',
      mime: 'application/xhtml+xml; charset=utf-8',
      isBinary: false,
      textSlice: '<!doctype html><html><body>xhtml</body></html>',
    })

    const viewer = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN } }),
      viewer.res,
      '/viewer',
      new URL(`http://127.0.0.1/prism-api/omni/viewer?path=${encodeURIComponent(file)}`),
    )
    expect(viewer.status()).toBe(200)
    expect(viewer.body().toString('utf8')).toContain('data-kind="html"')

    const stream = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN, range: 'bytes=0-5' } }),
      stream.res,
      '/stream',
      new URL(`http://127.0.0.1/prism-api/omni/stream?path=${encodeURIComponent(file)}`),
    )
    expect(stream.status()).toBe(206)
    expect(stream.headers()['Content-Range']).toBe(`bytes 0-5/${fs.statSync(file).size}`)
    expect(stream.headers()['Content-Type']).toBe('application/xhtml+xml; charset=utf-8')
    expect(String(stream.headers()['Content-Security-Policy'])).toContain('sandbox')
  })

  it('blocks sandbox network, form and navigation actions while keeping scoped inline assets readable', async () => {
    const dir = makeTmpDir()
    const page = path.join(dir, 'page.html')
    fs.writeFileSync(page, '<!doctype html><link rel="stylesheet" href="local.css"><script src="local.js"></script>', 'utf8')
    fs.writeFileSync(path.join(dir, 'local.css'), 'body{margin:0}', 'utf8')
    fs.writeFileSync(path.join(dir, 'local.js'), 'document.body.dataset.ready="1"', 'utf8')
    fs.writeFileSync(path.join(dir, 'local.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })

    const init = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN } }),
      init.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/prism-api/omni/sandbox-init?path=${encodeURIComponent(page)}`),
    )
    expect(init.status()).toBe(200)
    const sandboxUrl = String(init.json().sandboxUrl)
    const sandboxRoute = sandboxUrl.slice('/prism-api/omni'.length)

    const mounted = makeRes()
    await controller.handleHttpRequest(
      makeReq(),
      mounted.res,
      sandboxRoute,
      new URL(`http://127.0.0.1${sandboxUrl}`),
    )
    expect(mounted.status()).toBe(200)
    expect(mounted.headers()['Content-Security-Policy']).toBe(
      "sandbox allow-scripts allow-forms allow-modals; connect-src 'none'; form-action 'none'; navigate-to 'none'; object-src 'none'; base-uri 'none'",
    )
    expect(String(mounted.headers()['Content-Security-Policy'])).not.toContain("default-src 'none'")

    for (const name of ['local.css', 'local.js', 'local.svg']) {
      const asset = makeRes()
      const finished = new Promise<void>(resolve => { asset.res.once('finish', resolve) })
      const assetRoute = sandboxRoute.replace(/page\.html$/, name)
      await controller.handleHttpRequest(
        makeReq(),
        asset.res,
        assetRoute,
        new URL(`http://127.0.0.1${sandboxUrl.replace(/page\.html$/, name)}`),
      )
      await finished
      expect(asset.status()).toBe(200)
      expect(asset.body()).toEqual(fs.readFileSync(path.join(dir, name)))
    }
  })

  it('returns lineStart and lineEnd from resolvePath for both single and ranged targets', async () => {
    const dir = makeTmpDir()
    const file = path.join(dir, 'sample.ts')
    fs.writeFileSync(file, 'line1\nline2\nline3\nline4\nline5\n', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })

    expect(await controller.handleRpcAction('resolvePath', { path: `${file}:12:4` })).toMatchObject({
      ok: true,
      line: 12,
      endLine: 12,
      col: 4,
      lineStart: 12,
      lineEnd: 12,
    })
    expect(await controller.handleRpcAction('resolvePath', { path: `${file}#L3-L5` })).toMatchObject({
      ok: true,
      line: 3,
      endLine: 5,
      col: null,
      lineStart: 3,
      lineEnd: 5,
    })
    expect(await controller.handleRpcAction('resolvePath', { path: '\\\\unc\\share\\a.ts' })).toMatchObject({
      ok: false,
      exists: false,
      line: null,
      endLine: null,
      col: null,
      lineStart: null,
      lineEnd: null,
    })
  })

  it('retries transient EBUSY and EPERM file opens while still closing on success', async () => {
    const dir = makeTmpDir()
    const file = path.join(dir, 'locked.txt')
    fs.writeFileSync(file, 'unlocked after retries', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })
    const openSpy = vi.spyOn(fs.promises, 'open')
    openSpy
      .mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }))
      .mockRejectedValueOnce(Object.assign(new Error('permission'), { code: 'EPERM' }))

    expect(await controller.handleRpcAction('readTextSlice', { path: file, maxBytes: 64 })).toMatchObject({
      ok: true,
      text: 'unlocked after retries',
      truncated: false,
    })
    expect(openSpy).toHaveBeenCalledTimes(3)
  })

  it('stops retrying after three transient open failures', async () => {
    const dir = makeTmpDir()
    const file = path.join(dir, 'always-busy.txt')
    fs.writeFileSync(file, 'busy', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })
    const openSpy = vi.spyOn(fs.promises, 'open')
      .mockRejectedValue(Object.assign(new Error('busy'), { code: 'EBUSY' }))

    expect(await controller.handleRpcAction('readTextSlice', { path: file })).toMatchObject({
      ok: false,
      status: 400,
    })
    expect(openSpy).toHaveBeenCalledTimes(3)
  })

  it('blocks file URLs and unsafe schemes in openExternal while preserving local file checks', async () => {
    const dir = makeTmpDir()
    const textFile = path.join(dir, 'notes.txt')
    const exeFile = path.join(dir, 'run.exe')
    const envFile = path.join(dir, '.env')
    fs.writeFileSync(textFile, 'notes', 'utf8')
    fs.writeFileSync(exeFile, 'MZ', 'utf8')
    fs.writeFileSync(envFile, 'SECRET=1', 'utf8')
    const openExternal = vi.fn(async () => undefined)
    const controller = new OmniHostController({
      token: TOKEN,
      execHooks: { openExternal },
    })

    for (const target of [
      'file:///workspace/notes.txt',
      'javascript:alert(1)',
      'data:text/html,<p>unsafe</p>',
      'ftp://example.com/file.txt',
    ]) {
      expect(await controller.handleRpcAction('openExternal', { target })).toMatchObject({
        ok: false,
        blocked: true,
      })
    }
    expect(openExternal).not.toHaveBeenCalled()

    expect(await controller.handleRpcAction('openExternal', { target: 'https://example.com/a,b' })).toMatchObject({
      ok: true,
      kind: 'url',
      target: 'https://example.com/a,b',
    })
    expect(await controller.handleRpcAction('openExternal', { target: 'mailto:user@example.com' })).toMatchObject({
      ok: true,
      kind: 'url',
    })
    expect(await controller.handleRpcAction('openExternal', { target: textFile })).toMatchObject({
      ok: true,
      kind: 'file',
    })
    expect(await controller.handleRpcAction('openExternal', { target: exeFile })).toMatchObject({
      ok: false,
      blocked: true,
    })
    expect(await controller.handleRpcAction('openExternal', { target: envFile })).toMatchObject({
      ok: false,
      blocked: true,
    })
    expect(openExternal).toHaveBeenCalledWith('https://example.com/a,b', { kind: 'url' })
    expect(openExternal).toHaveBeenCalledWith(expect.stringContaining('notes.txt'), { kind: 'file' })
  })

  it.each([
    {
      platform: 'win32',
      target: 'https://example.com/a,b',
      expectedCommand: 'explorer.exe',
      expectedArgs: ['https://example.com/a%2Cb'],
      expectedOptions: { detached: true, stdio: 'ignore', windowsHide: true },
    },
    {
      platform: 'darwin',
      target: 'https://example.com/page',
      expectedCommand: 'open',
      expectedArgs: ['--', 'https://example.com/page'],
      expectedOptions: { detached: true, stdio: 'ignore' },
    },
    {
      platform: 'linux',
      target: 'mailto:user@example.com',
      expectedCommand: 'xdg-open',
      expectedArgs: ['mailto:user@example.com'],
      expectedOptions: { detached: true, stdio: 'ignore' },
    },
  ])('launches allowed URLs safely on $platform', async ({
    platform,
    target,
    expectedCommand,
    expectedArgs,
    expectedOptions,
  }) => {
    const child = { on: vi.fn(), unref: vi.fn() }
    const spawnExternal = vi.fn((_command: string, _args: string[], _options: unknown) => child)
    const controller = new OmniHostController({
      token: TOKEN,
      execHooks: { spawnExternal, platform },
    })

    expect(await controller.handleRpcAction('openExternal', { target })).toMatchObject({
      ok: true,
      kind: 'url',
    })
    expect(spawnExternal).toHaveBeenCalledWith(expectedCommand, expectedArgs, expectedOptions)
    expect(child.on).toHaveBeenCalledWith('error', expect.any(Function))
    expect(child.unref).toHaveBeenCalledOnce()
  })

  it('clears sandbox mounts explicitly and on idempotent disposal', async () => {
    const dir = makeTmpDir()
    const file = path.join(dir, 'page.html')
    fs.writeFileSync(file, '<p>hello</p>', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })

    const init = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN } }),
      init.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/prism-api/omni/sandbox-init?path=${encodeURIComponent(file)}`),
    )
    const sandboxUrl = String(init.json().sandboxUrl)
    const sandboxRoute = sandboxUrl.slice('/prism-api/omni'.length)

    controller.clearSandboxMounts()
    const cleared = makeRes()
    await controller.handleHttpRequest(
      makeReq(),
      cleared.res,
      sandboxRoute,
      new URL(`http://127.0.0.1${sandboxUrl}`),
    )
    expect(cleared.status()).toBe(404)

    const reinit = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN } }),
      reinit.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/prism-api/omni/sandbox-init?path=${encodeURIComponent(file)}`),
    )
    expect(reinit.status()).toBe(200)

    controller.dispose()
    controller.dispose()
    const disposed = makeRes()
    await controller.handleHttpRequest(
      makeReq(),
      disposed.res,
      sandboxRoute,
      new URL(`http://127.0.0.1${sandboxUrl}`),
    )
    expect(disposed.status()).toBe(404)
  })

  it('tracks active 206 and 200 streams and destroys only live streams on dispose', async () => {
    const dir = makeTmpDir()
    const file = path.join(dir, 'stream.txt')
    fs.writeFileSync(file, 'stream payload', 'utf8')
    const controller = new OmniHostController({ token: TOKEN })

    const makeFakeStream = (): EventEmitter & {
      destroyed: boolean
      pipe: ReturnType<typeof vi.fn>
      destroy: ReturnType<typeof vi.fn>
    } => {
      const stream = new EventEmitter() as EventEmitter & {
        destroyed: boolean
        pipe: ReturnType<typeof vi.fn>
        destroy: ReturnType<typeof vi.fn>
      }
      stream.destroyed = false
      stream.pipe = vi.fn()
      stream.destroy = vi.fn(() => {
        stream.destroyed = true
        return stream
      })
      return stream
    }
    const ranged = makeFakeStream()
    const plain = makeFakeStream()
    vi.spyOn(fs, 'createReadStream')
      .mockReturnValueOnce(ranged as unknown as fs.ReadStream)
      .mockReturnValueOnce(plain as unknown as fs.ReadStream)

    const rangedRes = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN, range: 'bytes=0-3' } }),
      rangedRes.res,
      '/stream',
      new URL(`http://127.0.0.1/prism-api/omni/stream?path=${encodeURIComponent(file)}`),
    )
    const plainRes = makeRes()
    await controller.handleHttpRequest(
      makeReq({ headers: { 'x-prism-token': TOKEN } }),
      plainRes.res,
      '/stream',
      new URL(`http://127.0.0.1/prism-api/omni/stream?path=${encodeURIComponent(file)}`),
    )

    ranged.destroyed = true
    ranged.emit('close')
    expect(ranged.destroy).not.toHaveBeenCalled()
    expect(plain.destroy).not.toHaveBeenCalled()
    expect(rangedRes.res.destroyed).toBe(false)
    expect(plainRes.res.destroyed).toBe(false)

    controller.dispose()
    expect(ranged.destroy).not.toHaveBeenCalled()
    expect(plain.destroy).toHaveBeenCalledOnce()
    expect(rangedRes.res.destroyed).toBe(false)
    expect(plainRes.res.destroyed).toBe(true)
    controller.dispose()
    expect(plain.destroy).toHaveBeenCalledOnce()
  })
})
