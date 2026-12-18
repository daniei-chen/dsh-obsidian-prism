import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Duplex, PassThrough, Readable } from 'node:stream'
import tls from 'node:tls'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismHostGateway } from '../src/theme/host/prism-gateway.ts'
import {
  execGitInlineDiff,
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/theme/host/inline-diff.ts'
import { OmniHostController, parseHttpByteRange, parseRawOmniPathInput } from '../src/theme/host/omni-server.ts'
import {
  AtomicWriteConflictError,
  atomicWriteFileExclusiveSync,
  canonicalRealpathSync,
  constantTimeTokenMatch,
  isTrustedLoopbackRequest,
  normalizeComparablePath,
  readJsonBody,
  validateRawCandidatePath,
} from '../src/theme/host/path-guard.ts'
import {
  detectConversationLang,
  parseSingleSuggestion,
  PromptSuggesterService,
  sanitizeConversationTurns,
} from '../src/theme/host/suggester-service.ts'
import {
  fetchViaProxy,
  isBlockedSsrfHost,
  isPrivateOrReservedIp,
  MachineTranslateClient,
  maskApiKey,
  maskProxyUrl,
  parseIpv6Hextets,
  ThoughtProxyService,
  validateOpenAiBaseUrl,
  validateProxyUrl,
  verifyOutboundUrlSafety,
} from '../src/theme/host/thought-proxy.ts'
import { redactSecrets } from '../src/theme/shared/schema.ts'
import {
  validateWallpaperMediaPath,
  verifyMediaMagicBytes,
  WallpaperService,
} from '../src/theme/host/wallpaper-service.ts'

const dirs: string[] = []

function makeTmp(prefix = 'prism-svc-'): string {
  const root = path.join(process.cwd(), '.artifacts', 'test-tmp')
  fs.mkdirSync(root, { recursive: true })
  const d = fs.mkdtempSync(path.join(root, prefix))
  dirs.push(d)
  return d
}

function mockReq(opts: {
  method?: string
  url?: string
  headers?: Record<string, string>
  body?: string
  remoteAddress?: string
}): IncomingMessage {
  const stream = Readable.from(opts.body !== undefined ? [Buffer.from(opts.body, 'utf8')] : [])
  const req = stream as unknown as IncomingMessage
  const mutableReq = req as unknown as {
    method: string
    url: string
    headers: Record<string, string>
    socket: { remoteAddress: string }
  }
  mutableReq.method = opts.method ?? 'GET'
  mutableReq.url = opts.url ?? '/'
  mutableReq.headers = { host: '127.0.0.1:4173', ...opts.headers }
  mutableReq.socket = { remoteAddress: opts.remoteAddress ?? '127.0.0.1' }
  return req
}

function mockRes(): {
  res: ServerResponse
  done: Promise<void>
  status: () => number
  headers: () => Record<string, string | number | string[]>
  bytes: () => Buffer
  text: () => string
  json: () => Record<string, unknown>
} {
  let code = 200
  let hdrs: Record<string, string | number | string[]> = {}
  const chunks: Buffer[] = []
  let resolveDone!: () => void
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve
  })
  const res = new EventEmitter() as unknown as ServerResponse
  const mutableRes = res as unknown as {
    headersSent: boolean
    destroyed: boolean
    writeHead: (c: number, h?: Record<string, string | number | string[]>) => ServerResponse
    write: (chunk: Buffer | string) => boolean
    end: (chunk?: Buffer | string) => ServerResponse
    destroy: () => ServerResponse
  }
  mutableRes.headersSent = false
  mutableRes.destroyed = false
  mutableRes.writeHead = (c, h = {}) => {
    code = c
    hdrs = { ...h }
    mutableRes.headersSent = true
    return res
  }
  mutableRes.write = (c) => {
    chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
    return true
  }
  mutableRes.end = (c) => {
    if (c !== undefined) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
    res.emit('finish')
    resolveDone()
    return res
  }
  mutableRes.destroy = () => {
    mutableRes.destroyed = true
    resolveDone()
    return res
  }
  return {
    res,
    done,
    status: () => code,
    headers: () => hdrs,
    bytes: () => Buffer.concat(chunks),
    text: () => Buffer.concat(chunks).toString('utf8'),
    json: () => JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  resetInlineDiffCache()
  while (dirs.length > 0) {
    const d = dirs.pop()
    if (d) fs.rmSync(d, { recursive: true, force: true })
  }
})

describe('M3C host deep coverage: PrismHostGateway & path-guard', () => {
  it('routes all /prism-api/* endpoints, OPTIONS preflight, method guards, and auth rejections', async () => {
    const d = makeTmp('prism-gw-')
    const pngPath = path.join(d, 'wall.png')
    fs.writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))
    const repo = makeTmp('prism-gw-repo-')
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' })
    const f = path.join(repo, 'index.ts')
    fs.writeFileSync(f, 'export const a = 1\n', 'utf8')

    const gw = new PrismHostGateway({
      token: 'b'.repeat(64),
      thought: { configPath: path.join(d, 'thought.json') },
      suggesterConfigPath: path.join(d, 'sug.json'),
      wallpaper: { configPath: path.join(d, 'wp.json') },
    })

    // Forbidden origin & OPTIONS preflight
    const badOrigin = mockRes()
    await gw.handleHttpRequest(mockReq({
      url: '/prism-api/thought/rpc',
      headers: { host: 'attacker.com', origin: 'https://attacker.com' },
    }), badOrigin.res)
    expect(badOrigin.status()).toBe(403)

    const optRes = mockRes()
    await gw.handleHttpRequest(mockReq({ method: 'OPTIONS', url: '/prism-api/thought/rpc' }), optRes.res)
    expect(optRes.status()).toBe(204)

    // Missing token
    const unauth = mockRes()
    await gw.handleHttpRequest(mockReq({ method: 'POST', url: '/prism-api/thought/rpc' }), unauth.res)
    expect(unauth.status()).toBe(401)

    // Query token auth + method not allowed + invalid JSON body
    const badMethod = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'GET',
      url: `/prism-api/inline-diff?token=${gw.token}`,
    }), badMethod.res)
    expect(badMethod.status()).toBe(405)

    const badJson = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'POST',
      url: '/prism-api/inline-diff',
      headers: { 'x-prism-token': gw.token },
      body: '{invalid',
    }), badJson.res)
    expect(badJson.status()).toBe(400)

    // Valid inline-diff route
    const diffOk = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'POST',
      url: '/prism-api/inline-diff',
      headers: { 'x-prism-token': gw.token },
      body: JSON.stringify({ uri: f, hints: { additions: 1, deletions: 0 } }),
    }), diffOk.res)
    expect(diffOk.status()).toBe(200)
    expect(diffOk.json().ok).toBe(true)

    // RPC routes: thought, suggester, wallpaper + unknown 404
    for (const route of ['/prism-api/thought/rpc', '/prism-api/suggester/rpc', '/prism-api/wallpaper/rpc']) {
      const get405 = mockRes()
      await gw.handleHttpRequest(mockReq({
        method: 'GET',
        url: route,
        headers: { 'x-prism-token': gw.token },
      }), get405.res)
      expect(get405.status()).toBe(405)

      const postOk = mockRes()
      await gw.handleHttpRequest(mockReq({
        method: 'POST',
        url: route,
        headers: { 'x-prism-token': gw.token },
        body: JSON.stringify({ action: 'get-config' }),
      }), postOk.res)
      expect(postOk.status()).toBe(200)
    }

    // Wallpaper set + media route
    const wpSet = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'POST',
      url: '/prism-api/wallpaper/rpc',
      headers: { 'x-prism-token': gw.token },
      body: JSON.stringify({ action: 'set-config', params: { mediaPath: pngPath, opacity: 0.7 } }),
    }), wpSet.res)
    expect(wpSet.status()).toBe(200)

    const wpMedia = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'GET',
      url: `/prism-api/wallpaper/media?token=${gw.token}`,
    }), wpMedia.res)
    await wpMedia.done
    expect(wpMedia.status()).toBe(200)

    const notFound = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'GET',
      url: '/prism-api/unknown',
      headers: { 'x-prism-token': gw.token },
    }), notFound.res)
    expect(notFound.status()).toBe(404)
  })

  it('exercises path-guard normalization, validation edge cases, and oversized body rejection', async () => {
    const d = makeTmp('prism-pg-')
    const comparable = path.join(d, 'Users', 'Demo')
    expect(normalizeComparablePath(comparable + path.sep)).toBe(process.platform === 'win32' ? comparable.toLowerCase() : comparable)
    expect(canonicalRealpathSync(d)).toBeTruthy()
    expect(validateRawCandidatePath('').ok).toBe(false)
    expect(validateRawCandidatePath('relative/path.ts').ok).toBe(false)
    expect(validateRawCandidatePath('file://evil-host/share').ok).toBe(false)
    expect(validateRawCandidatePath('file:///C:/repo/CON/a.ts').ok).toBe(false)
    expect(validateRawCandidatePath(`${d}${path.sep}..${path.sep}x.ts`).ok).toBe(false)
    expect(validateRawCandidatePath('C:\\repo\\file.txt:stream').ok).toBe(false)
    expect(constantTimeTokenMatch('', 'a')).toBe(false)
    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: '[::1]:3000', 'sec-fetch-site': 'same-origin' } }))).toBe(true)
    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } }))).toBe(true)
    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: 'localhost:3000' }, remoteAddress: '10.0.0.5' }))).toBe(false)

    const huge = await readJsonBody(mockReq({ body: 'x'.repeat(2048) }), 128)
    expect(huge.ok).toBe(false)
    const emptyBody = await readJsonBody(mockReq({ body: '' }))
    expect(emptyBody).toEqual({ ok: true, value: {} })

    atomicWriteFileExclusiveSync(path.join(d, 'cfg.json'), '{"a":1}', 0o600)
    expect(fs.existsSync(path.join(d, 'cfg.json'))).toBe(true)
  })

  it('rejects compare-and-swap conflicts and retries transient Windows rename locks', () => {
    const directory = makeTmp('prism-atomic-')
    const target = path.join(directory, 'cfg.json')
    atomicWriteFileExclusiveSync(target, '{"a":1}', 0o600)
    expect(() => atomicWriteFileExclusiveSync(target, '{"a":2}', 0o600, '{"a":0}'))
      .toThrow(AtomicWriteConflictError)
    expect(fs.readFileSync(target, 'utf8')).toBe('{"a":1}')

    const rename = fs.renameSync.bind(fs)
    let attempts = 0
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      attempts += 1
      if (attempts < 3) throw Object.assign(new Error('temporarily locked'), { code: 'EBUSY' })
      return rename(from, to)
    })
    atomicWriteFileExclusiveSync(target, '{"a":3}', 0o600, '{"a":1}')
    expect(attempts).toBe(3)
    expect(fs.readFileSync(target, 'utf8')).toBe('{"a":3}')
  })
})

describe('M3C host deep coverage: wallpaper & suggester services', () => {

  it('covers WallpaperService magic bytes, streaming 206/416/HEAD, blob fallback, and clear-media', async () => {
    expect(verifyMediaMagicBytes('.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true)
    expect(verifyMediaMagicBytes('.gif', Buffer.from('GIF89a......'))).toBe(true)
    expect(verifyMediaMagicBytes('.webp', Buffer.from('RIFF\x00\x00\x00\x00WEBP'))).toBe(true)
    expect(verifyMediaMagicBytes('.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]))).toBe(true)
    const mp4 = Buffer.alloc(12)
    mp4.write('ftypisom', 4, 'ascii')
    expect(verifyMediaMagicBytes('.mp4', mp4)).toBe(true)
    const avif = Buffer.alloc(12)
    avif.write('ftypavif', 4, 'ascii')
    expect(verifyMediaMagicBytes('.avif', avif)).toBe(true)
    expect(verifyMediaMagicBytes('.jpg', Buffer.from([1, 2]))).toBe(false)

    const d = makeTmp('prism-wp-')
    const jpgPath = path.join(d, 'pic.jpg')
    fs.writeFileSync(jpgPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]))
    expect(validateWallpaperMediaPath('').ok).toBe(false)
    expect(validateWallpaperMediaPath('\\\\unc\\share\\a.png').ok).toBe(false)
    expect(validateWallpaperMediaPath(path.join(d, 'missing.jpg')).ok).toBe(false)

    const wp = new WallpaperService({ configPath: path.join(d, 'wp.json') })
    expect((await wp.handleAction('get-media-blob')).ok).toBe(false)

    const setRes = await wp.handleAction('set-config', {
      mediaPath: jpgPath,
      opacity: 0.5,
      blurPx: 8,
      dimOverlay: 0.4,
      fit: 'contain',
      pauseOnBlur: false,
    })
    expect(setRes.ok).toBe(true)

    const blobRes = await wp.handleAction('get-media-blob')
    expect(blobRes).toMatchObject({ ok: true, base64: fs.readFileSync(jpgPath).toString('base64') })
    const controller = new AbortController()
    const cancelled = wp.handleAction('get-media-blob', {}, controller.signal)
    controller.abort()
    expect(await cancelled).toMatchObject({ ok: false, code: 'cancelled' })

    // HEAD + 206 + 416 + 405
    const r405 = mockRes()
    wp.handleMediaRequest(mockReq({ method: 'POST' }), r405.res)
    expect(r405.status()).toBe(405)

    const rHead = mockRes()
    wp.handleMediaRequest(mockReq({ method: 'HEAD' }), rHead.res)
    expect(rHead.status()).toBe(200)

    const r206 = mockRes()
    wp.handleMediaRequest(mockReq({ method: 'GET', headers: { range: 'bytes=0-3' } }), r206.res)
    await r206.done
    expect(r206.status()).toBe(206)

    const r416 = mockRes()
    wp.handleMediaRequest(mockReq({ method: 'GET', headers: { range: 'bytes=500-600' } }), r416.res)
    expect(r416.status()).toBe(416)

    const cleared = await wp.handleAction('clear-media')
    expect(cleared.enabled).toBe(false)
    const r404 = mockRes()
    wp.handleMediaRequest(mockReq({ method: 'GET' }), r404.res)
    expect(r404.status()).toBe(404)

    expect((await wp.handleAction('unknown')).ok).toBe(false)
  })

  it('enforces strict single byte ranges and media response headers', async () => {
    const d = makeTmp('prism-wp-media-http-')
    const mediaPath = path.join(d, 'range.png')
    const body = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
      16, 17, 18, 19, 20, 21, 22, 23,
    ])
    fs.writeFileSync(mediaPath, body)
    const wp = new WallpaperService({ configPath: path.join(d, 'wp.json') })
    expect((await wp.handleAction('set-config', { mediaPath, enabled: true })).ok).toBe(true)

    const request = async (method: string, headers: Record<string, string> = {}) => {
      const response = mockRes()
      wp.handleMediaRequest(mockReq({ method, headers }), response.res)
      await response.done
      return response
    }

    const full = await request('GET')
    expect(full.status()).toBe(200)
    expect(full.bytes().equals(body)).toBe(true)
    expect(full.headers()).toMatchObject({
      'Content-Type': 'image/png',
      'Content-Length': body.length,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    expect(full.headers()).not.toHaveProperty('ETag')

    const range = await request('GET', { range: 'bytes=0-3' })
    expect(range.status()).toBe(206)
    expect(range.bytes().equals(body.subarray(0, 4))).toBe(true)
    expect(range.headers()).toMatchObject({
      'Content-Range': `bytes 0-3/${String(body.length)}`,
      'Content-Length': 4,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })

    const suffix = await request('GET', { range: 'bytes=-4' })
    expect(suffix.status()).toBe(206)
    expect(suffix.bytes().equals(body.subarray(body.length - 4))).toBe(true)
    expect(suffix.headers()['Content-Range']).toBe(`bytes ${String(body.length - 4)}-${String(body.length - 1)}/${String(body.length)}`)

    const openEnded = await request('GET', { range: 'bytes=5-' })
    expect(openEnded.status()).toBe(206)
    expect(openEnded.bytes().equals(body.subarray(5))).toBe(true)

    const uppercase = await request('GET', { range: 'BYTES=0-1' })
    expect(uppercase.status()).toBe(206)
    expect(uppercase.bytes().equals(body.subarray(0, 2))).toBe(true)

    const clamped = await request('GET', { range: 'bytes=30-999' })
    expect(clamped.status()).toBe(206)
    expect(clamped.headers()['Content-Range']).toBe(`bytes 30-${String(body.length - 1)}/${String(body.length)}`)
    expect(clamped.bytes().equals(body.subarray(30))).toBe(true)

    const headRange = await request('HEAD', { range: 'bytes=0-3' })
    expect(headRange.status()).toBe(206)
    expect(headRange.headers()['Content-Length']).toBe(4)
    expect(headRange.bytes().length).toBe(0)

    for (const invalid of [
      'bytes=0-1, 4-5',
      'bytes=-',
      'bytes=-0',
      'bytes=5-2',
      `bytes=${String(body.length)}-`,
      'items=0-1',
    ]) {
      const bad = await request('GET', { range: invalid })
      expect(bad.status(), invalid).toBe(416)
      expect(bad.headers()['Content-Range'], invalid).toBe(`bytes */${String(body.length)}`)
      expect(bad.headers()['Content-Length'], invalid).toBe(0)
      expect(bad.headers()['Content-Security-Policy'], invalid).toBe("default-src 'none'; sandbox")
      expect(bad.bytes().length, invalid).toBe(0)
    }

    const activeNotModified = await request('GET', { 'if-none-match': '*' })
    expect(activeNotModified.status()).toBe(200)
    expect(activeNotModified.headers()).not.toHaveProperty('ETag')

    const methodNotAllowed = await request('POST')
    expect(methodNotAllowed.status()).toBe(405)
    expect(methodNotAllowed.headers()).toMatchObject({
      Allow: 'GET, HEAD',
      'Accept-Ranges': 'bytes',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })
  })

  it('serves verified Workshop previews with strong ETag revalidation and preview-only caching', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-wp-preview-'))
    dirs.push(d)
    const configPath = path.join(d, 'wallpaper.json')
    const workshop = path.join(d, 'steamapps', 'workshop', 'content', '431960')
    const itemDir = path.join(workshop, '1234')
    fs.mkdirSync(itemDir, { recursive: true })
    fs.writeFileSync(path.join(itemDir, 'project.json'), JSON.stringify({ type: 'scene', preview: 'preview.png' }))
    const previewPath = path.join(itemDir, 'preview.png')
    const pngHeader = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    const firstBytes = Buffer.from([...pngHeader, 1, 2, 3, 4, 5, 6, 7, 8])
    fs.writeFileSync(previewPath, firstBytes)
    const firstTime = new Date(1_700_000_000_000)
    fs.utimesSync(previewPath, firstTime, firstTime)

    const service = new WallpaperService({ configPath })
    const authorized = await service.handleAction('authorize-steam', { path: workshop })
    expect(authorized.ok).toBe(true)
    const catalog = await service.handleAction('scan-steam', { root: authorized.steamRoot })
    expect(catalog).toMatchObject({ ok: true })
    const version = catalog.version as number

    const requestPreview = async (method: string, headers: Record<string, string> = {}) => {
      const response = mockRes()
      service.handleSteamPreviewRequest(mockReq({ method, headers }), response.res, '1234', version)
      await response.done
      return response
    }

    const firstStat = fs.statSync(previewPath)
    const firstEtag = `"${firstStat.size.toString(16)}-${Math.floor(firstStat.mtimeMs).toString(16)}"`
    const first = await requestPreview('GET')
    expect(first.status()).toBe(200)
    expect(first.bytes().equals(firstBytes)).toBe(true)
    expect(first.headers()).toMatchObject({
      'Content-Type': 'image/png',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
      ETag: firstEtag,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })

    const cached = await requestPreview('GET', { 'if-none-match': firstEtag })
    expect(cached.status()).toBe(304)
    expect(cached.bytes().length).toBe(0)
    expect(cached.headers()).toMatchObject({
      ETag: firstEtag,
      'Cache-Control': 'private, max-age=300',
      'Accept-Ranges': 'bytes',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })

    const weakCached = await requestPreview('HEAD', { 'if-none-match': `W/${firstEtag}` })
    expect(weakCached.status()).toBe(304)
    expect(weakCached.bytes().length).toBe(0)

    const listCached = await requestPreview('GET', { 'if-none-match': `"other", ${firstEtag}` })
    expect(listCached.status()).toBe(304)

    const mismatch = await requestPreview('GET', { 'if-none-match': '"other"' })
    expect(mismatch.status()).toBe(200)
    expect(mismatch.bytes().equals(firstBytes)).toBe(true)

    const ranged = await requestPreview('GET', { range: 'bytes=0-3' })
    expect(ranged.status()).toBe(206)
    expect(ranged.bytes().equals(firstBytes.subarray(0, 4))).toBe(true)
    expect(ranged.headers()['ETag']).toBe(firstEtag)

    const multiRange = await requestPreview('GET', { range: 'bytes=0-1, 4-5' })
    expect(multiRange.status()).toBe(416)
    expect(multiRange.headers()['Content-Range']).toBe(`bytes */${String(firstBytes.length)}`)

    const notAllowed = await requestPreview('POST')
    expect(notAllowed.status()).toBe(405)
    expect(notAllowed.headers()).toMatchObject({
      Allow: 'GET, HEAD',
      'Accept-Ranges': 'bytes',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })

    const secondBytes = Buffer.from([...pngHeader, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0])
    fs.writeFileSync(previewPath, secondBytes)
    const secondTime = new Date(1_700_000_005_000)
    fs.utimesSync(previewPath, secondTime, secondTime)
    const secondStat = fs.statSync(previewPath)
    const secondEtag = `"${secondStat.size.toString(16)}-${Math.floor(secondStat.mtimeMs).toString(16)}"`
    expect(secondEtag).not.toBe(firstEtag)

    const changed = await requestPreview('GET', { 'if-none-match': firstEtag })
    expect(changed.status()).toBe(200)
    expect(changed.bytes().equals(secondBytes)).toBe(true)
    expect(changed.headers()['ETag']).toBe(secondEtag)
    expect(changed.headers()['Cache-Control']).toBe('private, max-age=300')
  })

  it('covers PromptSuggesterService config, fetch-models, suggest, cancel, and multi-lang detection', async () => {
    expect(detectConversationLang([{ role: 'user', text: '繁體中文測試這段文字' }], 'en')).toBe('zh-TW')
    expect(detectConversationLang([{ role: 'user', text: 'テストを実行してください' }], 'en')).toBe('ja')
    expect(detectConversationLang([{ role: 'user', text: '테스트 실행해 주세요' }], 'en')).toBe('ko')
    expect(detectConversationLang([{ role: 'user', text: 'Bitte prüfe die große Datei und ändere die Tests' }], 'en')).toBe('de')
    expect(detectConversationLang([{ role: 'user', text: 'Merci, vérifie ce fichier pour continuer' }], 'en')).toBe('fr')
    expect(detectConversationLang([{ role: 'user', text: 'Por favor revisa el código y ejecuta pruebas' }], 'en')).toBe('es')
    expect(detectConversationLang([{ role: 'user', text: 'Lütfen dosyayı kontrol et' }], 'en')).toBe('tr')
    expect(parseSingleSuggestion('1. Great! [data]')).toBe('')
    expect(parseSingleSuggestion('1. Run `pnpm test`')).toBe('Run `pnpm test`')

    const sanitized = sanitizeConversationTurns([
      { role: 'user', text: 'My token is sk-1234567890abcdefghij and gh-x' },
      { role: 'assistant', text: 'Okay' },
    ])
    expect(sanitized[0]?.text).not.toContain('sk-1234567890abcdefghij')

    const d = makeTmp('prism-sug-')
    const tp = new ThoughtProxyService({
      configPath: path.join(d, 'tp.json'),
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        if (url.endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'text-embedding-3' }] }), { status: 200 })
        }
        return new Response(JSON.stringify({
          choices: [{ message: { content: 'Run the test suite now' } }],
        }), { status: 200 })
      },
    })
    tp.saveSettings({
      upsertProfile: {
        id: 'p1',
        name: 'Local',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: '',
        model: 'deepseek-chat',
      },
    })

    const sug = new PromptSuggesterService({ configPath: path.join(d, 'sug.json'), thoughtProxy: tp })
    await sug.handleAction('save-config', { enabled: true, ttlMinutes: 20, activeProfileId: 'p1', profileId: 'p1', model: 'deepseek-chat' })
    const models = await sug.handleAction('fetch-models', { profileId: 'p1' }) as { ok: boolean; models: string[] }
    expect(models.ok).toBe(true)
    expect(models.models).toEqual(['deepseek-chat'])

    const testConn = await sug.handleAction('test-connection', { profileId: 'p1' })
    expect(testConn.ok).toBe(true)

    const cachedHit = await sug.handleAction('suggest', {
      turns: [{ role: 'user', text: 'Briefly summarize the project status.' }],
      profileId: 'p1',
    })
    expect(cachedHit.ok).toBe(true)
    expect(cachedHit.cached).toBe(true)

    await expect(sug.handleAction('cancel')).resolves.toMatchObject({ ok: true })
    expect(await sug.handleAction('clear-cache')).toMatchObject({ ok: true })
    expect(await sug.handleAction('unknown')).toMatchObject({ ok: false })
  })
})

describe('M3C host deep coverage: ThoughtProxy, InlineDiff & OmniHostController', () => {
  it('covers ThoughtProxy SSRF, IPv6/NAT64/6to4, proxy validation, AI translate, fallback & diagnose', async () => {
    expect(parseIpv6Hextets('2001:db8::1:2')).toHaveLength(8)
    expect(parseIpv6Hextets('::ffff:192.168.1.1')).toHaveLength(8)
    expect(parseIpv6Hextets('bad::1::2')).toBeNull()
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true)
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true)
    expect(isBlockedSsrfHost('')).toBe(true)
    expect(validateOpenAiBaseUrl('ftp://example.com').ok).toBe(false)
    expect(validateProxyUrl('').ok).toBe(false)
    expect(validateProxyUrl('https://proxy.local:8443').ok).toBe(true)
    expect(maskProxyUrl('')).toBe('')
    expect(maskApiKey('short')).toBe('****')
    expect(redactSecrets('Bearer sk-abcdefghijklmnopqrstuvwxyz1234')).not.toContain('abcdefghijklmnopqrstuvwxyz')
    await expect(verifyOutboundUrlSafety('https://example.com', {
      dnsLookup: async () => [{ address: '169.254.169.254' }],
    })).rejects.toThrow()

    const d = makeTmp('prism-tp-')
    const tp = new ThoughtProxyService({
      configPath: path.join(d, 'tp.json'),
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        if (url.includes('googleapis.com')) {
          return new Response(JSON.stringify([[['免费翻译结果']]]), { status: 200 })
        }
        if (url.endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), { status: 200 })
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: 'AI翻译结果' } }] }), { status: 200 })
      },
    })

    tp.saveSettings({
      mode: 'ai',
      stylePreset: 'concise',
      customPrompt: 'Short',
      translateToolSummaries: true,
      translateTitles: true,
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7890',
      upsertProfile: {
        id: 'ai1',
        name: 'DeepSeek',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: '',
        model: 'deepseek-chat',
      },
    })
    expect((await tp.handleAction('fetch-models')).ok).toBe(true)
    expect((await tp.handleAction('test-connection')).ok).toBe(true)
    expect((await tp.handleAction('diagnose')).ok).toBe(true)
    expect((await tp.handleAction('translate', { text: 'Read `src/a.ts`', kind: 'toolSummary' })).ok).toBe(true)
    expect((await tp.handleAction('clear-cache')).ok).toBe(true)
    expect((await tp.handleAction('unknown')).ok).toBe(false)

    const mt = new MachineTranslateClient({
      fetchImpl: async () => new Response('err', { status: 503 }),
    })
    expect((await mt.diagnose()).ok).toBe(false)
  })

  it('covers InlineDiff multi-hunk hint focusing, execGit, LRU & semaphore, plus OmniHostController RPCs', async () => {
    const multiHunk = [
      'diff --git a/big.ts b/big.ts',
      '@@ -1,4 +1,5 @@',
      ' a',
      '+add1',
      ' b',
      '@@ -20,4 +21,4 @@',
      ' c',
      '-delTarget',
      '+replaceTarget',
      ' d',
    ].join('\n')
    const focused = parseInlineUnifiedDiff(multiHunk, {
      maxLines: 6,
      hints: { additions: 1, deletions: 1 },
    })
    expect(focused.focusedByHint).toBe(true)
    expect(focused.lines.some(l => l.text.includes('delTarget'))).toBe(true)

    const repo = makeTmp('prism-diff-exec-')
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' })
    const file = path.join(repo, 'demo.ts')
    fs.writeFileSync(file, 'console.log(1)\n', 'utf8')
    const gitExec = await execGitInlineDiff(['-C', repo, 'status', '--porcelain'], { timeoutMs: 2000, maxBuffer: 65536 })
    expect(gitExec.ok).toBe(true)
    const snap = await readSafeInlineDiff(file, { noCache: true })
    expect(snap.ok).toBe(true)

    // OmniHostController RPC actions
    const hooks = {
      revealInFolder: vi.fn(async () => undefined),
      openExternal: vi.fn(async () => undefined),
    }
    const omni = new OmniHostController({ token: 'c'.repeat(64), execHooks: hooks })
    expect(parseHttpByteRange('bytes=-4', 10)).toEqual({ start: 6, end: 9, length: 4 })
    expect(parseRawOmniPathInput('app.ts(10, 2)', repo).col).toBe(2)

    expect((await omni.handleRpcAction('resolvePath', { path: file })).ok).toBe(true)
    expect((await omni.handleRpcAction('revealInFolder', { path: file })).ok).toBe(true)
    expect((await omni.handleRpcAction('openExternal', { target: 'https://deepseek.com' })).ok).toBe(true)
    expect((await omni.handleRpcAction('readTextSlice', { path: file, offset: 0, maxBytes: 100 })).textSlice).toContain('console.log')
    expect((await omni.handleRpcAction('unknown')).ok).toBe(false)
  })

  it('blocks Windows NTFS ADS in WallpaperService, blocks unsafe proxy ports, and tunnels HTTP/SOCKS5 proxies', async () => {
    const d = makeTmp('prism-ads-proxy-')
    const cfgFile = path.join(d, 'config.json')
    fs.writeFileSync(cfgFile, '{"secret":1}', 'utf8')
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    try {
      // On Windows NTFS, write real ADS stream to verify validator blocks it even if stream exists
      fs.writeFileSync(`${cfgFile}:evil.png`, pngHeader)
    } catch {
      /* ignore non-NTFS filesystems */
    }
    const adsRes1 = validateWallpaperMediaPath(`${cfgFile}:evil.png`)
    expect(adsRes1.ok).toBe(false)
    if (!adsRes1.ok) expect(adsRes1.code).toBe('blocked-ads')
    expect(validateWallpaperMediaPath('a:evil.png').ok).toBe(false)
    expect(validateWallpaperMediaPath('~/config.json:evil.png').ok).toBe(false)

    // Proxy port validation (blocks SSH/DB/unsafe ports)
    expect(validateProxyUrl('socks5://127.0.0.1:22').ok).toBe(false)
    expect(validateProxyUrl('http://127.0.0.1:6379').ok).toBe(false)
    expect(validateProxyUrl('http://proxy.example.com:99999').ok).toBe(false)
    expect(validateProxyUrl('https://proxy.example.com').ok).toBe(true)
    expect(validateProxyUrl('http://proxy.example.com').ok).toBe(true)
    expect(validateProxyUrl('socks5://proxy.example.com').ok).toBe(true)

    // Real local target HTTP server
    const targetSrv = http.createServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Multi': 'a' })
        res.end(JSON.stringify({ data: [{ id: 'proxy-model' }] }))
        return
      }
      res.writeHead(204)
      res.end()
    })
    await new Promise<void>(resolve => targetSrv.listen(0, '127.0.0.1', resolve))
    const targetAddr = targetSrv.address() as net.AddressInfo

    // Real local HTTP CONNECT proxy server
    const connectAuths: string[] = []
    let rejectConnect = false
    const httpProxySrv = http.createServer((_req, res) => {
      res.writeHead(405)
      res.end()
    })
    httpProxySrv.on('connect', (req, clientSocket, head) => {
      clientSocket.on('error', () => undefined)
      if (typeof req.headers['proxy-authorization'] === 'string') {
        connectAuths.push(req.headers['proxy-authorization'])
      }
      if (rejectConnect) {
        clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
        clientSocket.destroy()
        return
      }
      const [h, p] = (req.url ?? '').split(':')
      const dialHost = h === 'example.com' ? '127.0.0.1' : h
      const dialPort = h === 'example.com' ? targetAddr.port : Number(p)
      const srvSock = net.connect(dialPort, dialHost, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length > 0) srvSock.write(head)
        srvSock.pipe(clientSocket)
        clientSocket.pipe(srvSock)
      })
      srvSock.on('error', () => { clientSocket.destroy() })
    })
    await new Promise<void>(resolve => httpProxySrv.listen(0, '127.0.0.1', resolve))
    const httpProxyAddr = httpProxySrv.address() as net.AddressInfo

    // Real local SOCKS5 proxy server (handles no-auth & username/password auth)
    const socksUsers: string[] = []
    const socksSrv = net.createServer((client) => {
      client.on('error', () => undefined)
      let stage = 0
      let needAuth = false
      client.on('data', (chunk: Buffer) => {
        if (stage === 0) {
          const nMethods = chunk[1] ?? 0
          const methods = Array.from(chunk.subarray(2, 2 + nMethods))
          if (methods.includes(2)) {
            needAuth = true
            stage = 1
            client.write(Buffer.from([0x05, 0x02]))
          } else {
            stage = 2
            client.write(Buffer.from([0x05, 0x00]))
          }
          return
        }
        if (stage === 1 && needAuth) {
          const uLen = chunk[1] ?? 0
          const u = chunk.subarray(2, 2 + uLen).toString('utf8')
          socksUsers.push(u)
          stage = 2
          client.write(Buffer.from([0x01, 0x00]))
          return
        }
        if (stage === 2) {
          const atyp = chunk[3]
          let off = 4
          let host = ''
          if (atyp === 3) {
            const len = chunk[4] ?? 0
            host = chunk.subarray(5, 5 + len).toString('utf8')
            off = 5 + len
          } else if (atyp === 1) {
            host = `${chunk[4]}.${chunk[5]}.${chunk[6]}.${chunk[7]}`
            off = 8
          }
          const port = chunk.readUInt16BE(off)
          stage = 3
          const upstream = net.connect(port, host, () => {
            client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]))
            upstream.pipe(client)
            client.pipe(upstream)
          })
          upstream.on('error', () => { client.destroy() })
        }
      })
    })
    await new Promise<void>(resolve => socksSrv.listen(0, '127.0.0.1', resolve))
    const socksAddr = socksSrv.address() as net.AddressInfo

    try {
      // ThoughtProxyService without fetchImpl routes through custom HTTP CONNECT proxy
      const tpProxy = new ThoughtProxyService({
        configPath: path.join(d, 'tp-proxy.json'),
        allowPrivateIp: true,
      })
      tpProxy.saveSettings({
        proxyMode: 'custom',
        proxyUrl: `http://alice:secret@127.0.0.1:${String(httpProxyAddr.port)}`,
        upsertProfile: {
          id: 'px1',
          name: 'Proxied',
          baseUrl: `http://127.0.0.1:${String(targetAddr.port)}/v1`,
          apiKey: '',
          model: 'proxy-model',
        },
      })
      const modelsRes = await tpProxy.fetchModels({ profileId: 'px1' })
      expect(modelsRes.ok).toBe(true)
      expect(modelsRes.models).toEqual(['proxy-model'])
      expect(connectAuths.length).toBeGreaterThanOrEqual(1)

      // 204 no-body + POST body through SOCKS5 with auth
      const socksResp = await fetchViaProxy(
        `socks5://bob:pw@127.0.0.1:${String(socksAddr.port)}`,
        `http://127.0.0.1:${String(targetAddr.port)}/empty`,
        { method: 'POST', body: '{"ok":true}', headers: { 'x-test': '1' } },
      )
      expect(socksResp.status).toBe(204)
      expect(socksUsers).toEqual(['bob'])

      // SOCKS5 without auth
      const socksNoAuth = await fetchViaProxy(
        `socks5://127.0.0.1:${String(socksAddr.port)}`,
        `http://127.0.0.1:${String(targetAddr.port)}/v1/models`,
      )
      expect(socksNoAuth.status).toBe(200)

      // Reject HTTP CONNECT 403 error
      rejectConnect = true
      await expect(fetchViaProxy(
        `http://127.0.0.1:${String(httpProxyAddr.port)}`,
        `http://127.0.0.1:${String(targetAddr.port)}/v1/models`,
      )).rejects.toThrow(/CONNECT failed/)
      rejectConnect = false

      // resolveEffectiveProxyUrl branches: direct, custom empty, auto env + NO_PROXY + loopback skip
      tpProxy.saveSettings({ proxyMode: 'direct' })
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      tpProxy.saveSettings({ proxyMode: 'custom', proxyUrl: '' })
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      tpProxy.saveSettings({ proxyMode: 'auto' })
      expect(tpProxy.resolveEffectiveProxyUrl('http://127.0.0.1:11434/v1')).toBe('')
      for (const name of Object.keys(process.env)) {
        if (/^(?:https?|all|no)_proxy$/i.test(name)) vi.stubEnv(name, undefined)
      }
      vi.stubEnv('HTTPS_PROXY', `http://127.0.0.1:${String(httpProxyAddr.port)}`)
      vi.stubEnv('NO_PROXY', 'internal.example.com,.corp.local')
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toContain(String(httpProxyAddr.port))
      expect(tpProxy.resolveEffectiveProxyUrl('https://sub.corp.local/v1')).toBe('')

      // Additional proxy transport edge branches: invalid target URL, HTTP_PROXY / ALL_PROXY, invalid proxy URL,
      // already-aborted signal, SOCKS5 error codes, atyp 0x03/0x04, Uint8Array body, multi-header, TLS error
      expect(tpProxy.resolveEffectiveProxyUrl('not a url')).toBe('')
      expect(tpProxy.saveSettings({ proxyMode: 'custom', proxyUrl: 'http://127.0.0.1:22' }).ok).toBe(false)
      // Tampered config on disk with custom proxyUrl targeting blocked port 22 must resolve to ''
      const tamperedPath = path.join(d, 'tp-tampered.json')
      fs.writeFileSync(tamperedPath, JSON.stringify({ proxyMode: 'custom', proxyUrl: 'http://127.0.0.1:22' }), 'utf8')
      const tpTampered = new ThoughtProxyService({ configPath: tamperedPath, allowPrivateIp: true })
      expect(tpTampered.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      tpProxy.saveSettings({ proxyMode: 'direct' })
      await expect(tpProxy.fetchModels({
        baseUrl: `http://127.0.0.1:${String(targetAddr.port)}/v1`,
      })).resolves.toMatchObject({ ok: true })
      tpProxy.saveSettings({ proxyMode: 'auto' })
      vi.stubEnv('NO_PROXY', '*')
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      vi.stubEnv('NO_PROXY', '')
      vi.stubEnv('HTTP_PROXY', `http://127.0.0.1:${String(httpProxyAddr.port)}`)
      expect(tpProxy.resolveEffectiveProxyUrl('http://api.example.com/v1')).toContain(String(httpProxyAddr.port))
      vi.stubEnv('HTTP_PROXY', '')
      vi.stubEnv('HTTPS_PROXY', '')
      vi.stubEnv('ALL_PROXY', 'socks5://127.0.0.1:22')
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      vi.stubEnv('ALL_PROXY', `socks5://127.0.0.1:${String(socksAddr.port)}`)
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toContain(String(socksAddr.port))
      expect(tpProxy.resolveEffectiveProxyUrl('http://api.example.com/v1')).toContain(String(socksAddr.port))
      vi.stubEnv('ALL_PROXY', '')
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')

      // Already-aborted AbortSignal on SOCKS5
      const aborted = new AbortController()
      aborted.abort()
      await expect(fetchViaProxy(
        `socks5://127.0.0.1:${String(socksAddr.port)}`,
        `http://127.0.0.1:${String(targetAddr.port)}/v1/models`,
        { signal: aborted.signal },
      )).rejects.toThrow(/Aborted/)

      // Long username/password (>255) & long hostname (>255)
      await expect(fetchViaProxy(
        `socks5://${'u'.repeat(256)}:p@127.0.0.1:${String(socksAddr.port)}`,
        `http://127.0.0.1:${String(targetAddr.port)}/v1/models`,
      )).rejects.toThrow(/255/)
      await expect(fetchViaProxy(
        `socks5://127.0.0.1:${String(socksAddr.port)}`,
        `http://${'a'.repeat(256)}.com/v1/models`,
      )).rejects.toThrow(/SOCKS5 limit/)

      // Specialized mock SOCKS5 server exercising rejected method, bad auth, failed CONNECT,
      // atyp 0x03/0x04/0x09, early close, partial close, bad HTTP
      type MockSocksMode =
        | 'reject-method'
        | 'bad-auth'
        | 'fail-connect'
        | 'atyp3'
        | 'atyp4'
        | 'bad-atyp'
        | 'close-early'
        | 'partial-close'
        | 'bad-http'
      let mockSocksMode: MockSocksMode = 'reject-method'
      const edgeSocksSrv = net.createServer((client) => {
        client.on('error', () => undefined)
        let st = 0
        client.on('data', () => {
          if (mockSocksMode === 'close-early') {
            client.destroy()
            return
          }
          if (mockSocksMode === 'partial-close') {
            client.end(Buffer.from([0x05]))
            return
          }
          if (st === 0) {
            if (mockSocksMode === 'reject-method') {
              client.write(Buffer.from([0x05, 0xff]))
              return
            }
            if (mockSocksMode === 'bad-auth') {
              st = 1
              client.write(Buffer.from([0x05, 0x02]))
              return
            }
            st = 2
            client.write(Buffer.from([0x05, 0x00]))
            return
          }
          if (st === 1) {
            client.write(Buffer.from([0x01, 0x01]))
            return
          }
          if (st === 2) {
            st = 3
            if (mockSocksMode === 'fail-connect') {
              client.write(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
              return
            }
            if (mockSocksMode === 'bad-atyp') {
              client.write(Buffer.from([0x05, 0x00, 0x00, 0x09]))
              return
            }
            if (mockSocksMode === 'atyp3') {
              client.write(Buffer.from([0x05, 0x00, 0x00, 0x03, 1, 0x61, 0, 0]))
            } else {
              client.write(Buffer.concat([Buffer.from([0x05, 0x00, 0x00, 0x04]), Buffer.alloc(18)]))
            }
            if (mockSocksMode === 'bad-http') {
              client.end('NOT_VALID_HTTP\r\n\r\n')
              return
            }
            client.write('HTTP/1.1 200 OK\r\nSet-Cookie: a=1\r\nSet-Cookie: b=2\r\nContent-Length: 2\r\n\r\nok')
          }
        })
      })
      await new Promise<void>(resolve => edgeSocksSrv.listen(0, '127.0.0.1', resolve))
      const edgeAddr = edgeSocksSrv.address() as net.AddressInfo
      try {
        mockSocksMode = 'reject-method'
        await expect(fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow(/methods/)
        mockSocksMode = 'bad-auth'
        await expect(fetchViaProxy(`socks5://u:p@127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow(/authentication/)
        mockSocksMode = 'fail-connect'
        await expect(fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow(/SOCKS5 CONNECT failed/)
        mockSocksMode = 'bad-atyp'
        await expect(fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow(/Unsupported SOCKS5 address/)
        mockSocksMode = 'close-early'
        await expect(fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow(/closed/)
        mockSocksMode = 'partial-close'
        await expect(fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow(/closed/)
        mockSocksMode = 'bad-http'
        await expect(fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')).rejects.toThrow()

        mockSocksMode = 'atyp3'
        const r3 = await fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/', {
          method: 'POST',
          body: new Uint8Array([65, 66]),
          signal: new AbortController().signal,
        })
        expect(r3.status).toBe(200)
        expect(r3.headers.get('set-cookie')).toContain('a=1')

        mockSocksMode = 'atyp4'
        const r4 = await fetchViaProxy(`socks5://127.0.0.1:${String(edgeAddr.port)}`, 'http://example.com/')
        expect(r4.status).toBe(200)

        // Default port target without explicit :port through HTTP CONNECT (http -> 80, https -> 443 reject)
        const rDefHttp = await fetchViaProxy(`http://127.0.0.1:${String(httpProxyAddr.port)}`, 'http://example.com/v1/models')
        expect(rDefHttp.status).toBe(200)
        rejectConnect = true
        await expect(fetchViaProxy(`http://127.0.0.1:${String(httpProxyAddr.port)}`, 'https://example.com/v1/models')).rejects.toThrow(/CONNECT failed/)
        rejectConnect = false

        // Default proxy ports (socks5:1080, http:80, https:443) + https proxy missing statusCode via spy
        const netSpy = vi.spyOn(net, 'connect').mockImplementationOnce(() => {
          const sock = new PassThrough() as unknown as net.Socket
          sock.destroy = () => sock
          setImmediate(() => { sock.emit('error', new Error('sock1080')) })
          return sock
        })
        await expect(fetchViaProxy('socks5://127.0.0.1', 'http://example.com/')).rejects.toThrow(/sock1080/)
        netSpy.mockRestore()

        const httpSpy = vi.spyOn(http, 'request').mockImplementationOnce(() => {
          const req = new EventEmitter() as unknown as http.ClientRequest
          req.end = () => { setImmediate(() => { req.emit('connect', { statusCode: undefined }, new PassThrough()) }); return req }
          return req
        })
        await expect(fetchViaProxy('http://127.0.0.1', 'http://example.com/')).rejects.toThrow(/HTTP 0/)
        httpSpy.mockRestore()

        const httpsSpy = vi.spyOn(https, 'request').mockImplementationOnce(() => {
          const req = new EventEmitter() as unknown as http.ClientRequest
          req.end = () => { setImmediate(() => { req.emit('error', new Error('https443')) }); return req }
          return req
        })
        await expect(fetchViaProxy('https://127.0.0.1', 'http://example.com/')).rejects.toThrow(/https443/)
        httpsSpy.mockRestore()

        // Mid-handshake socket error in readExactlyFromSocket & mid-handshake AbortSignal in openSocks5Tunnel
        const makeMockNetSocket = (): net.Socket => {
          const sock = new Duplex({
            read() {},
            write(_c, _e, cb) { cb() },
          }) as unknown as net.Socket
          sock.destroy = (err?: Error) => {
            if (err) sock.emit('error', err)
            return sock
          }
          return sock
        }
        const netErrSpy = vi.spyOn(net, 'connect').mockImplementationOnce(() => {
          const sock = makeMockNetSocket()
          setImmediate(() => {
            sock.emit('connect')
            setTimeout(() => { sock.emit('error', new Error('mid-read-err')) }, 5)
          })
          return sock
        })
        await expect(fetchViaProxy('socks5://127.0.0.1:1080', 'http://example.com/')).rejects.toThrow(/mid-read-err/)
        netErrSpy.mockRestore()

        const netAbortSpy = vi.spyOn(net, 'connect').mockImplementationOnce(() => {
          const sock = makeMockNetSocket()
          setImmediate(() => { sock.emit('connect') })
          return sock
        })
        const midAbort = new AbortController()
        setTimeout(() => { midAbort.abort() }, 10)
        await expect(fetchViaProxy('socks5://127.0.0.1:1080', 'http://example.com/', { signal: midAbort.signal })).rejects.toThrow(/Aborted/)
        netAbortSpy.mockRestore()

        // TLS secureConnect success branch via tls.connect spy
        const tlsSpy = vi.spyOn(tls, 'connect').mockImplementationOnce(() => {
          const tlsSock = makeMockNetSocket() as unknown as tls.TLSSocket
          setImmediate(() => {
            tlsSock.emit('secureConnect')
            setImmediate(() => {
              tlsSock.push('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok')
              tlsSock.push(null)
            })
          })
          return tlsSock
        })
        const tlsRes = await fetchViaProxy(`http://127.0.0.1:${String(httpProxyAddr.port)}`, 'https://example.com/ok')
        expect(tlsRes.status).toBe(200)
        tlsSpy.mockRestore()

        // HTTPS target over HTTP CONNECT -> plain target triggers TLS error path cleanly
        await expect(fetchViaProxy(
          `http://127.0.0.1:${String(httpProxyAddr.port)}`,
          `https://127.0.0.1:${String(targetAddr.port)}/v1/models`,
          { signal: new AbortController().signal },
        )).rejects.toThrow()

        // IPv6 target host through HTTP CONNECT
        await expect(fetchViaProxy(
          `http://127.0.0.1:${String(httpProxyAddr.port)}`,
          'http://[::1]:1/bad',
        )).rejects.toThrow()
      } finally {
        edgeSocksSrv.close()
      }
    } finally {
      targetSrv.close()
      httpProxySrv.close()
      socksSrv.close()
    }
  })

  it('M3C polish #6: masks socks5 credentials, preserves proxy credentials on masked re-save, rejects forged masks, and clears apiKey', async () => {
    const { maskProxyUrl, ThoughtProxyService } = await import('../src/theme/host/thought-proxy.ts')
    expect(maskProxyUrl('socks5://alice:s3cr3t@127.0.0.1:1080')).toBe('socks5://***@127.0.0.1:1080')
    expect(maskProxyUrl('socks5h://bob:pass@127.0.0.1:1081')).toBe('socks5h://***@127.0.0.1:1081')

    const d = makeTmp('prism-thought-proxy-')
    const svc = new ThoughtProxyService({ configPath: path.join(d, 'thought.json') })

    // Reject forged ***@ when no credentialed proxy is saved
    const forged = svc.saveSettings({ proxyMode: 'custom', proxyUrl: 'http://***@127.0.0.1:8080' })
    expect(forged.ok).toBe(false)

    // Save real credentialed proxy URL, then echo back masked URL -> original credentials preserved
    const saved = svc.saveSettings({ proxyMode: 'custom', proxyUrl: 'socks5://user1:secretPass@127.0.0.1:1080' })
    expect(saved.proxyUrl).toBe('socks5://***@127.0.0.1:1080')
    const resaved = svc.saveSettings({ proxyMode: 'custom', proxyUrl: 'socks5://***@127.0.0.1:1080' })
    expect(resaved.ok).not.toBe(false)
    expect(svc.resolveEffectiveProxyUrl('https://api.openai.com/v1')).toBe('socks5://user1:secretPass@127.0.0.1:1080')

    // clearApiKey clears key on keyless local endpoint
    const pSave = svc.saveSettings({
      upsertProfile: {
        id: 'local-1',
        name: 'Local Ollama',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: 'sk-local-123456',
        model: 'qwen2.5',
      },
    })
    expect((pSave.profiles as Array<{ hasApiKey: boolean }>)[0]?.hasApiKey).toBe(true)
    const pCleared = svc.saveSettings({
      upsertProfile: {
        id: 'local-1',
        baseUrl: 'http://127.0.0.1:11434/v1',
        clearApiKey: true,
      },
    })
    expect((pCleared.profiles as Array<{ hasApiKey: boolean }>)[0]?.hasApiKey).toBe(false)
  })
})
