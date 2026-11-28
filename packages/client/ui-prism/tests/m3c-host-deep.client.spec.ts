import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import {
  execGitInlineDiff,
  hasUnsafeGitConfig,
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/host/inline-diff.ts'
import {
  detectOmniPreviewKind,
  lookupOmniMimeType,
  OmniHostController,
  parseRawOmniPathInput,
} from '../src/host/omni-server.ts'
import {
  constantTimeTokenMatch,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  hasDotDotPathSegment,
  isPathWithinRoot,
  isSensitivePath,
  isTrustedLoopbackRequest,
  readJsonBody,
  sendPrismJson,
  validateRawCandidatePath,
} from '../src/host/path-guard.ts'
import { PrismHostGateway } from '../src/host/prism-gateway.ts'
import {
  SidebarStudioService,
  STUDIO_MAX_ASSIGNMENTS,
  STUDIO_MAX_FOLDERS,
} from '../src/host/sidebar-studio-service.ts'
import {
  curateChatModelList,
  detectConversationLang,
  parseSingleSuggestion,
  PromptSuggesterService,
  sanitizeConversationTurns,
} from '../src/host/suggester-service.ts'
import {
  isBlockedSsrfHost,
  isKeylessAllowedEndpoint,
  isPrivateOrReservedIp,
  MachineTranslateClient,
  maskApiKey,
  maskProxyUrl,
  parseIpv4Octets,
  parseIpv6Hextets,
  readResponseTextBounded,
  ThoughtProxyService,
  validateOpenAiBaseUrl,
  validateProxyUrl,
} from '../src/host/thought-proxy.ts'
import {
  validateWallpaperMediaPath,
  verifyMediaMagicBytes,
  WallpaperService,
} from '../src/host/wallpaper-service.ts'

const dirs: string[] = []

function makeTmp(prefix = 'prism-deep-'): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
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
    text: () => Buffer.concat(chunks).toString('utf8'),
    json: () => JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
  }
}

function buildFtypBox(major: string, compat: readonly string[] = []): Buffer {
  const size = 16 + compat.length * 4
  const buf = Buffer.alloc(size)
  buf.writeUInt32BE(size, 0)
  buf.write('ftyp', 4, 'ascii')
  buf.write(major.padEnd(4, ' ').slice(0, 4), 8, 'ascii')
  for (let i = 0; i < compat.length; i += 1) {
    buf.write((compat[i] ?? '').padEnd(4, ' ').slice(0, 4), 16 + i * 4, 'ascii')
  }
  return buf
}

afterEach(() => {
  resetInlineDiffCache()
  while (dirs.length > 0) {
    const d = dirs.pop()
    if (d) fs.rmSync(d, { recursive: true, force: true })
  }
})

describe('Deep coverage: path-guard & PrismHostGateway', () => {
  it('covers sensitive checks, extraBlockedDirs, UNC/URI edge cases, readJsonBody, and gateway error paths', async () => {
    const d = makeTmp('prism-pg2-')
    expect(hasBlockedUncOrDevicePath('\\\\server\\share')).toBe(true)
    expect(hasBlockedUncOrDevicePath('//server/share')).toBe(true)
    expect(hasBlockedWinSegment('C:\\PROGRA~1\\app.ts')).toBe(true)
    expect(hasBlockedWinSegment('C:\\repo\\NUL.txt')).toBe(true)
    expect(hasDotDotPathSegment('a/b/../c')).toBe(true)
    expect(isSensitivePath('')).toBe(true)
    expect(isSensitivePath('/')).toBe(true)
    expect(isSensitivePath(path.join(d, '.env.local'))).toBe(true)
    expect(isSensitivePath(path.join(d, '.bash_history'))).toBe(true)
    expect(isSensitivePath(path.join(d, 'obsidian-prism-thought.json'))).toBe(true)
    expect(isSensitivePath(path.join(d, 'id_rsa'))).toBe(true)
    expect(isSensitivePath(path.join(d, 'secret.pem'))).toBe(true)
    expect(isSensitivePath(path.join(d, '.git', 'config'))).toBe(true)
    expect(isSensitivePath(path.join(d, 'thought-translator', 'state.json'))).toBe(true)
    expect(isSensitivePath('/etc/passwd')).toBe(true)
    expect(isSensitivePath('C:\\repo\\sub\\a.ts', { extraBlockedDirs: ['C:\\repo\\sub'] })).toBe(true)
    expect(isSensitivePath('C:\\repo\\sub', { extraBlockedDirs: ['C:\\repo\\sub\\'] })).toBe(true)
    expect(isSensitivePath('C:\\repo\\sub\\a.ts', { extraBlockedDirs: ['   '] })).toBe(false)
    expect(isSensitivePath(process.env.SystemRoot ?? 'C:\\Windows')).toBe(true)
    expect(isSensitivePath('C:\\Users\\Demo\\a.txt.')).toBe(false)
    expect(isPathWithinRoot('/repo', '/repo2/file.ts')).toBe(false)
    expect(isPathWithinRoot('/repo', '/repo/sub/file.ts')).toBe(true)

    expect(constantTimeTokenMatch('ab\u00e9', 'abc')).toBe(false)
    expect(validateRawCandidatePath('a'.repeat(2100)).ok).toBe(false)
    expect(validateRawCandidatePath('/repo/bad%00.ts').ok).toBe(false)
    expect(validateRawCandidatePath('file:/single/slash.ts').ok).toBe(false)
    expect(validateRawCandidatePath('file://').ok).toBe(false)
    expect(validateRawCandidatePath('file:///a/%E0%A4%A').ok).toBe(false)
    expect(validateRawCandidatePath('file:///a/../b.ts').ok).toBe(false)
    expect(validateRawCandidatePath('file:///C:/repo/x.ts').ok).toBe(true)
    expect(validateRawCandidatePath('http://example.com/a.ts').ok).toBe(false)
    expect(validateRawCandidatePath('C:\\Windows\\System32\\a.ts').ok).toBe(false)

    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: '127.0.0.1', origin: 'not-url' } }))).toBe(false)
    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: '127.0.0.1', origin: 'ftp://localhost' } }))).toBe(false)
    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: '127.0.0.1', origin: 'http://evil.com' } }))).toBe(false)
    expect(isTrustedLoopbackRequest(mockReq({
      headers: { host: '127.0.0.1:4173', origin: 'http://127.0.0.1:9999' },
    }))).toBe(false)
    expect(isTrustedLoopbackRequest(mockReq({ headers: { host: 'localhost', 'sec-fetch-site': 'cross-site' } }))).toBe(false)

    expect(await readJsonBody(mockReq({ body: '[1,2]' }))).toMatchObject({ ok: false, status: 400 })
    expect(await readJsonBody(mockReq({ body: '{broken' }))).toMatchObject({ ok: false, status: 400 })

    const rJson = mockRes()
    sendPrismJson(rJson.res, 200, { ok: true })
    sendPrismJson(rJson.res, 200, { ok: true })
    expect(rJson.status()).toBe(200)

    const gw = new PrismHostGateway({
      studioConfigPath: path.join(d, 'studio.json'),
      suggesterConfigPath: path.join(d, 'suggester.json'),
    })
    for (const ep of ['/prism-api/inline-diff', '/prism-api/thought/rpc']) {
      const badJson = mockRes()
      await gw.handleHttpRequest(mockReq({
        method: 'POST',
        url: ep,
        headers: { 'x-prism-token': gw.token },
        body: '{bad-json',
      }), badJson.res)
      expect(badJson.status()).toBe(400)
    }
    const diffHints = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'POST',
      url: '/prism-api/inline-diff',
      headers: { 'x-prism-token': gw.token },
      body: JSON.stringify({ uri: 'relative.ts', hints: { additions: 1, deletions: 2 } }),
    }), diffHints.res)
    expect(diffHints.status()).toBe(200)

    const diffEmpty = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'POST',
      url: '/prism-api/inline-diff',
      headers: { 'x-prism-token': gw.token },
      body: JSON.stringify({}),
    }), diffEmpty.res)
    expect(diffEmpty.status()).toBe(200)

    const omniRoot = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'GET',
      url: '/prism-api/omni',
      headers: { 'x-prism-token': gw.token },
    }), omniRoot.res)
    expect(omniRoot.status()).toBe(404)

    const noActionRpc = mockRes()
    await gw.handleHttpRequest(mockReq({
      method: 'POST',
      url: '/prism-api/studio/rpc',
      headers: { 'x-prism-token': gw.token },
      body: JSON.stringify({}),
    }), noActionRpc.res)
    expect(noActionRpc.status()).toBe(200)

    const reqNoUrl = mockReq({ method: 'GET', headers: { 'x-prism-token': gw.token } })
    Object.defineProperty(reqNoUrl, 'url', { configurable: true, value: undefined })
    const noUrlRes = mockRes()
    await gw.handleHttpRequest(reqNoUrl, noUrlRes.res)
    expect(noUrlRes.status()).toBe(404)
  })
})

describe('Deep coverage: sidebar-studio, wallpaper & suggester services', () => {
  it('covers SidebarStudioService corrupt recovery, folder/assignment caps, and unassign', () => {
    const d = makeTmp('prism-ss2-')
    const cfg = path.join(d, 'studio.json')
    fs.writeFileSync(cfg, '{corrupt', 'utf8')
    const svc0 = new SidebarStudioService({ configPath: cfg })
    expect(svc0.getState().mode).toBe('code')

    fs.writeFileSync(cfg, JSON.stringify({
      mode: 'chat',
      activeChatKind: 'spark',
      folders: [{ id: 'f1', name: 'F1', kind: 'spark', collapsed: true, createdAt: 1 }],
      assignments: { s1: 'f1', '': 'f1', s2: 'missing' },
      sessionMeta: { s1: { pinned: true, archived: true, customTitle: 'Title1' } },
      chatPolicy: { pure: { webSearch: true }, spark: { sandbox: true } },
    }), 'utf8')
    const svc = new SidebarStudioService({ configPath: cfg })
    expect(svc.getState().mode).toBe('chat')
    expect(svc.getState().assignments).toEqual({ s1: 'f1' })
    expect(svc.handleAction('assign-session', { sessionId: 's1', folderId: '' })).toMatchObject({ ok: true })
    expect(svc.handleAction('update-session-meta', { sessionId: 's1', customTitle: '' })).toMatchObject({ ok: true })

    for (let i = 1; i < STUDIO_MAX_FOLDERS; i += 1) {
      svc.handleAction('create-folder', { name: `F-${i}` })
    }
    expect(svc.handleAction('create-folder', { name: 'OverLimit' })).toMatchObject({ code: 'LIMIT_EXCEEDED' })

    const bulkAssignments: Record<string, string> = {}
    const bulkMeta: Record<string, unknown> = {}
    for (let i = 0; i < STUDIO_MAX_ASSIGNMENTS + 2; i += 1) {
      bulkAssignments[`s-${i}`] = 'f1'
      bulkMeta[`s-${i}`] = { pinned: false, archived: false, customTitle: '' }
    }
    fs.writeFileSync(cfg, JSON.stringify({
      mode: 'chat',
      activeChatKind: 'knowledge',
      folders: [{ id: 123, name: '   ' }, { id: 'f1', name: 'F1', kind: 'knowledge', collapsed: false, createdAt: 1 }],
      assignments: bulkAssignments,
      sessionMeta: { ...bulkMeta, '': {} },
    }), 'utf8')
    const svcFull = new SidebarStudioService({ configPath: cfg })
    expect(svcFull.handleAction('assign-session', { sessionId: 's-over', folderId: 'f1' })).toMatchObject({
      code: 'LIMIT_EXCEEDED',
    })
    expect(svcFull.handleAction('set-mode', { mode: 'code' })).toMatchObject({ ok: true })
    expect(svcFull.handleAction('set-chat-kind', { chatKind: 'knowledge' })).toMatchObject({ ok: true })
    expect(svcFull.handleAction('create-folder', { name: '  ' })).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcFull.handleAction('rename-folder', { folderId: 'missing', name: 'X' })).toMatchObject({ code: 'NOT_FOUND' })
    expect(svcFull.handleAction('rename-folder', { folderId: 'f1', name: '  ' })).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcFull.handleAction('toggle-folder', { folderId: 'missing' })).toMatchObject({ code: 'NOT_FOUND' })
    expect(svcFull.handleAction('delete-folder', { folderId: 'missing' })).toMatchObject({ code: 'NOT_FOUND' })
    expect(svcFull.handleAction('assign-session', { sessionId: '' })).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcFull.handleAction('update-session-meta', { sessionId: '' })).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcFull.handleAction('update-policy', {})).toMatchObject({ ok: true })
    expect(svcFull.handleAction('update-policy', {
      pure: { webSearch: true, imageAndFiles: true, keepUserRules: false, zeroTools: true },
      spark: { fileAccess: false, schedule: false, webSearch: true, imageAndFiles: true, keepUserRules: false, sandbox: false },
    })).toMatchObject({ ok: true })

    // Exercise default DSH_HOME empty fallback and null/undefined JSON fields on load
    const prevDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = ''
    const svcDefaultHome = new SidebarStudioService()
    expect(svcDefaultHome.configPath).toContain('.dsh')
    process.env.DSH_HOME = prevDshHome

    const minCfg = path.join(d, 'min.json')
    fs.writeFileSync(minCfg, JSON.stringify({ mode: 'code', activeChatKind: 'knowledge' }), 'utf8')
    const svcMin = new SidebarStudioService({ configPath: minCfg })
    expect(svcMin.getState().folders).toEqual([])
    expect(svcMin.handleAction('create-folder', { name: 'SparkFolder', kind: 'spark' })).toMatchObject({ ok: true })
    expect(svcMin.handleAction('update-session-meta', { sessionId: 'sx', pinned: false, archived: false })).toMatchObject({ ok: true })
    expect(svcMin.handleAction('update-session-meta', { sessionId: 'sx', pinned: true, archived: true })).toMatchObject({ ok: true })
    // Exercise non-string / non-boolean payload branches across all studio actions
    expect(svcMin.handleAction('set-chat-kind', {})).toMatchObject({ ok: true })
    expect(svcMin.handleAction('create-folder', {})).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcMin.handleAction('rename-folder', {})).toMatchObject({ code: 'NOT_FOUND' })
    expect(svcMin.handleAction('toggle-folder', {})).toMatchObject({ code: 'NOT_FOUND' })
    expect(svcMin.handleAction('delete-folder', {})).toMatchObject({ code: 'NOT_FOUND' })
    expect(svcMin.handleAction('assign-session', {})).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcMin.handleAction('update-session-meta', {})).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(svcMin.handleAction('update-policy', {
      pure: { webSearch: 'x', imageAndFiles: 1, keepUserRules: null, zeroTools: 'y' },
      spark: { fileAccess: 1, schedule: 'a', webSearch: null, imageAndFiles: 2, keepUserRules: 'b', sandbox: 3 },
    })).toMatchObject({ ok: true })

    const malformedCfg = path.join(d, 'malformed.json')
    fs.writeFileSync(malformedCfg, JSON.stringify({
      folders: [{ id: '', name: 123 }],
      sessionMeta: { s1: { customTitle: 123 } },
      chatPolicy: { pure: {}, spark: {} },
    }), 'utf8')
    const svcMal = new SidebarStudioService({ configPath: malformedCfg })
    expect(svcMal.getState().folders).toHaveLength(1)
  })

  it('covers WallpaperService magic bytes, media validation, corrupt reload, and pickMedia', async () => {
    expect(verifyMediaMagicBytes('.jpg', Buffer.from([1, 2]))).toBe(false)
    expect(verifyMediaMagicBytes('.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true)
    expect(verifyMediaMagicBytes('.gif', Buffer.from('GIF89a1234'))).toBe(true)
    expect(verifyMediaMagicBytes('.webp', Buffer.from('RIFF1234WEBP'))).toBe(true)
    expect(verifyMediaMagicBytes('.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]))).toBe(true)
    expect(verifyMediaMagicBytes('.avif', buildFtypBox('avif'))).toBe(true)
    expect(verifyMediaMagicBytes('.mp4', buildFtypBox('avif'))).toBe(false)
    expect(verifyMediaMagicBytes('.mp4', buildFtypBox('isom', ['avc1']))).toBe(true)
    expect(verifyMediaMagicBytes('.bmp', Buffer.from([1, 2, 3, 4]))).toBe(false)
    expect(verifyMediaMagicBytes('.gif', Buffer.from('GIF87a1234'))).toBe(true)
    expect(verifyMediaMagicBytes('.webp', Buffer.from('RIFF1234XXXX'))).toBe(false)
    expect(verifyMediaMagicBytes('.avif', Buffer.from([0, 0, 0, 12]))).toBe(false)
    expect(verifyMediaMagicBytes('.avif', buildFtypBox('mp41', ['avif']))).toBe(true)
    expect(verifyMediaMagicBytes('.mp4', buildFtypBox('avif', ['mp42']))).toBe(true)
    expect(verifyMediaMagicBytes('.mp4', buildFtypBox('isom', ['mp42']))).toBe(true)
    expect(validateWallpaperMediaPath(`${'a'.repeat(4100)}.png`).ok).toBe(false)

    const d = makeTmp('prism-wp2-')

    // Junction symlink ancestor directory & symlink file checks (non-admin on Windows)
    const linkParent = path.join(d, 'junc-parent')
    const realSub = path.join(d, 'real-sub')
    fs.mkdirSync(realSub, { recursive: true })
    const subPng = path.join(realSub, 'ok.png')
    fs.writeFileSync(subPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]))
    fs.symlinkSync(realSub, linkParent, 'junction')
    expect(validateWallpaperMediaPath(path.join(linkParent, 'ok.png')).ok).toBe(false)

    // >8 MiB file fails getMediaBlob limit while remaining valid under 64 MiB image cap
    const bigPng = path.join(d, 'nine-mb.png')
    const bigBuf = Buffer.alloc(8 * 1024 * 1024 + 10)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigBuf, 0)
    fs.writeFileSync(bigPng, bigBuf)
    const wpBig = new WallpaperService({ configPath: path.join(d, 'wp-big.json') })
    expect(wpBig.setConfig({ mediaPath: bigPng })).toMatchObject({ ok: true })
    expect(wpBig.getMediaBlob()).toMatchObject({ ok: false, code: 'blob-too-large' })

    // Invalid mediaPath persisted in config on startup disables wallpaper cleanly
    const badCfgPath = path.join(d, 'wp-bad-media.json')
    fs.writeFileSync(badCfgPath, JSON.stringify({ enabled: true, mediaPath: path.join(d, 'missing.png') }), 'utf8')
    expect(new WallpaperService({ configPath: badCfgPath }).getConfig().enabled).toBe(false)
    fs.writeFileSync(badCfgPath, JSON.stringify({ enabled: true, mediaPath: '' }), 'utf8')
    expect(new WallpaperService({ configPath: badCfgPath }).getConfig().enabled).toBe(false)

    const cfgPath = path.join(d, 'wp.json')
    fs.writeFileSync(cfgPath, '{bad', 'utf8')
    const wpBad = new WallpaperService({ configPath: cfgPath })
    expect(wpBad.getConfig().enabled).toBe(false)

    const emptyPng = path.join(d, 'empty.png')
    fs.writeFileSync(emptyPng, Buffer.alloc(0))
    expect(validateWallpaperMediaPath(emptyPng).ok).toBe(false)
    const badMagic = path.join(d, 'bad.png')
    fs.writeFileSync(badMagic, Buffer.from('not-a-png-header-at-all'))
    expect(validateWallpaperMediaPath(badMagic).ok).toBe(false)
    expect(validateWallpaperMediaPath('   ').ok).toBe(false)
    expect(validateWallpaperMediaPath('bad\x00.png').ok).toBe(false)
    expect(validateWallpaperMediaPath('https://x.com/a.png').ok).toBe(false)
    expect(validateWallpaperMediaPath('\\\\unc\\share\\a.png').ok).toBe(false)
    expect(validateWallpaperMediaPath('~/\\\\unc\\share\\a.png').ok).toBe(false)
    expect(validateWallpaperMediaPath('~').ok).toBe(false)
    expect(validateWallpaperMediaPath(path.join(d, 'x.svg')).ok).toBe(false)
    expect(validateWallpaperMediaPath(path.join(d, 'conversations_archive', 'bg.png')).ok).toBe(false)
    expect(validateWallpaperMediaPath(d).ok).toBe(false)
    expect(verifyMediaMagicBytes('.jpeg', Buffer.from([0xff, 0xd8, 0xff, 0]))).toBe(true)
    expect(verifyMediaMagicBytes('.avif', Buffer.from([0, 0, 0, 12, 0x78, 0x78, 0x78, 0x78, 0, 0, 0, 0]))).toBe(false)
    expect(verifyMediaMagicBytes('.mp4', Buffer.from([0, 0, 0, 1, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]))).toBe(false)
    expect(verifyMediaMagicBytes('.mp4', Buffer.from([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]))).toBe(true)

    const validMp4 = path.join(d, 'clip.mp4')
    fs.writeFileSync(validMp4, buildFtypBox('isom', ['avc1']))
    expect(validateWallpaperMediaPath(validMp4).ok).toBe(true)

    const validPng = path.join(d, 'ok.png')
    fs.writeFileSync(validPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]))
    fs.writeFileSync(cfgPath, JSON.stringify({
      enabled: true,
      mediaPath: validPng,
      opacity: 0.7,
      blurPx: 6,
      dimOverlay: 0.3,
      fit: 'contain',
      pauseOnBlur: false,
    }), 'utf8')
    const wpPicked = new WallpaperService({
      configPath: cfgPath,
      pickMediaImpl: async () => null,
    })
    expect(wpPicked.getConfig().enabled).toBe(true)
    expect(await wpPicked.handleAction('pick-media')).toMatchObject({ ok: false, cancelled: true })

    const wpInvalidPick = new WallpaperService({
      configPath: cfgPath,
      pickMediaImpl: async () => badMagic,
    })
    expect(await wpInvalidPick.handleAction('pick-media')).toMatchObject({ ok: false, code: 'invalid-magic-bytes' })

    const wpOkPick = new WallpaperService({
      configPath: cfgPath,
      pickMediaImpl: async () => validPng,
    })
    expect(await wpOkPick.handleAction('pick-media')).toMatchObject({ ok: true, enabled: true })
    // Corrupt file after setConfig -> getMediaBlob & handleMediaRequest 403 paths + HEAD 206
    const wpMediaHead = mockRes()
    wpOkPick.handleMediaRequest(mockReq({ method: 'HEAD', headers: { range: 'bytes=0-2' } }), wpMediaHead.res)
    expect(wpMediaHead.status()).toBe(206)
    const wpFullHead = mockRes()
    wpOkPick.handleMediaRequest(mockReq({ method: 'HEAD' }), wpFullHead.res)
    expect(wpFullHead.status()).toBe(200)
    const wpFullGet = mockRes()
    wpOkPick.handleMediaRequest(mockReq({ method: 'GET' }), wpFullGet.res)
    await wpFullGet.done
    expect(wpFullGet.status()).toBe(200)

    fs.writeFileSync(validPng, Buffer.from('corrupted'))
    expect(await wpOkPick.handleAction('get-media-blob')).toMatchObject({ ok: false, code: 'invalid-magic-bytes' })
    const wpBadMedia = mockRes()
    wpOkPick.handleMediaRequest(mockReq({ method: 'GET' }), wpBadMedia.res)
    expect(wpBadMedia.status()).toBe(403)
    expect(wpOkPick.setConfig({ mediaPath: badMagic })).toMatchObject({ ok: false })
    expect(wpOkPick.setConfig({ mediaPath: '' })).toMatchObject({ enabled: false })
  })

  it('covers PromptSuggesterService locales, model filtering, error branches, and cache eviction', async () => {
    expect(detectConversationLang([], 'yue-HK')).toBe('zh-CN')
    expect(detectConversationLang([], 'zh-TW')).toBe('zh-TW')
    expect(detectConversationLang([], 'zh')).toBe('zh-CN')
    expect(detectConversationLang([], 'jp')).toBe('ja')
    expect(detectConversationLang([], 'kr')).toBe('ko')
    expect(detectConversationLang([], 'es-ES')).toBe('es')
    expect(detectConversationLang([], 'fr-FR')).toBe('fr')
    expect(detectConversationLang([], 'de-DE')).toBe('de')
    expect(detectConversationLang([], 'tr-TR')).toBe('tr')
    expect(detectConversationLang([], 'xx-YY')).toBe('en')
    expect(detectConversationLang([{ role: 'assistant', text: '1234' }], 'en')).toBe('en')
    expect(parseSingleSuggestion('NOTHING')).toBe('')
    expect(parseSingleSuggestion('x'.repeat(140)).length).toBe(120)
    expect(curateChatModelList(['text-embedding-3', 'gpt-4o', 'gpt-4o-mini', 'deepseek-chat'])).toEqual([
      'deepseek-chat',
      'gpt-4o-mini',
      'gpt-4o',
    ])
    expect(sanitizeConversationTurns([
      { role: 'user', text: 'a'.repeat(2500) },
      { role: 'user', text: 'b'.repeat(2500) },
      { role: 'user', text: 'c'.repeat(2500) },
      { role: 'user', text: 'd'.repeat(2500) },
      { role: 'user', text: 'e'.repeat(2500) },
    ]).length).toBe(4)

    const d = makeTmp('prism-sug2-')
    const sugCfg = path.join(d, 'sug.json')
    fs.writeFileSync(sugCfg, '{bad', 'utf8')

    let nextMode: 'ok' | 'nothing' | 'empty' | 'http500' | 'throw' = 'nothing'
    let idx = 0
    const tp = new ThoughtProxyService({
      configPath: path.join(d, 'tp.json'),
      allowPrivateIp: true,
      fetchImpl: async () => {
        idx += 1
        if (nextMode === 'throw') throw new Error('boom')
        if (nextMode === 'http500') return new Response('err', { status: 500 })
        if (nextMode === 'nothing') return new Response(JSON.stringify({ choices: [{ message: { content: 'NOTHING' } }] }), { status: 200 })
        if (nextMode === 'empty') return new Response(JSON.stringify({ choices: [{ message: { content: 'a' } }] }), { status: 200 })
        return new Response(JSON.stringify({ choices: [{ message: { content: `Check step ${idx}` } }] }), { status: 200 })
      },
    })

    const sug = new PromptSuggesterService({ configPath: sugCfg, thoughtProxy: tp })
    expect(await sug.handleAction('suggest', { turns: [] })).toMatchObject({ reason: 'empty-context' })
    expect(await sug.handleAction('suggest', { turns: [{ role: 'user', text: 'hi' }] })).toMatchObject({ reason: 'no-profile' })

    tp.saveSettings({
      upsertProfile: { id: 'p1', name: 'RemoteNoModel', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-abc', model: '' },
    })
    sug.saveWorkbenchConfig({ activeProfileId: 'p1', profileId: 'p1', model: '' })
    expect(await sug.handleAction('suggest', { turns: [{ role: 'user', text: 'hi' }] })).toMatchObject({ reason: 'no-model' })

    sug.saveWorkbenchConfig({ profileId: 'p1', model: 'deepseek-chat' })
    expect(await sug.handleAction('suggest', { turns: [{ role: 'user', text: 'hi' }] })).toMatchObject({ reason: 'no-clear-step' })
    nextMode = 'empty'
    expect(await sug.handleAction('suggest', { turns: [{ role: 'user', text: 'hi' }] })).toMatchObject({ reason: 'empty-suggestion' })
    nextMode = 'http500'
    expect(await sug.handleAction('suggest', { turns: [{ role: 'user', text: 'hi' }] })).toMatchObject({ reason: 'upstream-error' })
    nextMode = 'throw'
    expect(await sug.handleAction('suggest', { turns: [{ role: 'user', text: 'hi' }] })).toMatchObject({ reason: 'upstream-error' })

    nextMode = 'ok'
    for (let i = 0; i < 34; i += 1) {
      await sug.handleAction('suggest', { turns: [{ role: 'user', text: `Turn ${i}` }] })
    }
    expect(sug.getPublicState().cacheSize).toBe(32)
    expect(await sug.handleAction('get-config')).toMatchObject({ ok: true })
  })
})

describe('Deep coverage: ThoughtProxy, InlineDiff & OmniHostController', () => {
  it('covers ThoughtProxy SSRF, SSE streaming, proxies, corrupt config, and bounded reads', async () => {
    expect(parseIpv4Octets('999.1.1.1')).toBeNull()
    expect(parseIpv4Octets('1.2.3')).toBeNull()
    expect(parseIpv6Hextets('::')).toHaveLength(8)
    expect(parseIpv6Hextets('2001:0db8:0:0:0:0:2:1')).toHaveLength(8)
    expect(parseIpv6Hextets('bad::g')).toBeNull()
    expect(isPrivateOrReservedIp('0.0.0.0')).toBe(true)
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('100.64.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('::')).toBe(true)
    expect(isPrivateOrReservedIp('64:ff9b::169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('2002:7f00:1::1')).toBe(true)
    expect(isBlockedSsrfHost('metadata.google.internal')).toBe(true)
    expect(isBlockedSsrfHost('sub.metadata.google.internal')).toBe(true)
    expect(isBlockedSsrfHost('100.100.100.200')).toBe(true)
    expect(isKeylessAllowedEndpoint('')).toBe(false)
    expect(isKeylessAllowedEndpoint('localhost:11434')).toBe(true)
    expect(isKeylessAllowedEndpoint('http://192.168.1.5:11434')).toBe(true)
    expect(isKeylessAllowedEndpoint('http://100.64.0.5:11434')).toBe(true)
    expect(isKeylessAllowedEndpoint('https://api.openai.com')).toBe(false)
    expect(validateOpenAiBaseUrl('').ok).toBe(false)
    expect(validateOpenAiBaseUrl('https://127.0.0.1:22/v1').ok).toBe(false)
    expect(validateProxyUrl('ftp://proxy:21').ok).toBe(false)
    expect(maskProxyUrl('http://user:pass@proxy.local:8080')).not.toContain('pass')
    expect(maskApiKey('sk-1234567890abcdef')).toContain('...')

    const mtFail = new MachineTranslateClient({ fetchImpl: async () => new Response('fail', { status: 503 }) })
    expect(await mtFail.translate('   ', 'zh-CN')).toEqual({ text: '', route: 'gtx' })
    await expect(mtFail.translate('Hello world', 'zh-CN')).rejects.toThrow()
    expect(await mtFail.diagnose()).toMatchObject({ ok: false, status: 503 })
    const mtBadJson = new MachineTranslateClient({ fetchImpl: async () => new Response('{}', { status: 200 }) })
    await expect(mtBadJson.translate('Hello world', 'zh-CN')).rejects.toThrow()
    const mtThrow = new MachineTranslateClient({ fetchImpl: async () => { throw new Error('net down') } })
    expect(await mtThrow.diagnose()).toMatchObject({ ok: false })

    const bodyRes = new Response(null, { status: 200 })
    expect(await readResponseTextBounded(bodyRes, 100)).toBe('')
    await expect(readResponseTextBounded(new Response('abcdefgh', { status: 200 }), 4)).rejects.toThrow()

    const d = makeTmp('prism-tp2-')
    const tpCfg = path.join(d, 'tp.json')
    fs.writeFileSync(tpCfg, '{corrupt', 'utf8')
    const tpCorrupt = new ThoughtProxyService({ configPath: tpCfg })
    expect(tpCorrupt.getInternalProfiles()).toEqual([])

    const ssePayload = [
      'data: {"choices":[{"delta":{"content":"First "}}]}\n\n',
      'data: {keepalive\n\n',
      'data: {"choices":[{"delta":{"content":"Second"}}]}\n\n',
      'data: [DONE]\n\n',
    ].join('')
    const tp = new ThoughtProxyService({
      configPath: tpCfg,
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        if (url.endsWith('/models')) {
          return new Response('unauthorized', { status: 401 })
        }
        return new Response(ssePayload, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        })
      },
    })
    expect(tp.saveSettings({ proxyUrl: 'ftp://bad' })).toMatchObject({ ok: false })
    expect(tp.saveSettings({ upsertProfile: { baseUrl: 'https://api.deepseek.com/v1', apiKey: '' } })).toMatchObject({
      ok: false,
    })
    tp.saveSettings({
      stylePreset: 'custom',
      customPrompt: 'Translate accurately',
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:8080',
      translateToolSummaries: true,
      translateTitles: true,
      upsertProfile: { id: 'p1', name: 'P1', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'sk-123456', model: 'm1' },
    })
    expect(await tp.handleAction('fetch-models', { profileId: 'p1' })).toMatchObject({ ok: false })
    const sseTr = await tp.handleAction('translate', {
      text: 'Read `file.ts` carefully',
      mode: 'ai',
      targetLang: 'zh-CN',
      kind: 'toolSummary',
    })
    expect(sseTr).toMatchObject({ ok: true, engine: 'ai' })
    expect(tp.saveSettings({ deleteProfileId: 'p1' })).toMatchObject({ activeProfileId: '' })
    expect(await tp.handleAction('unknown')).toMatchObject({ ok: false })
  })

  it('covers InlineDiff git worktree pointer, unsafe config, binary diff, clean file, and error paths', async () => {
    const d = makeTmp('prism-diff2-')
    const subRepo = path.join(d, 'repo')
    fs.mkdirSync(subRepo, { recursive: true })
    execFileSync('git', ['init'], { cwd: subRepo, stdio: 'ignore' })
    const gitCfgPath = path.join(subRepo, '.git', 'config')
    fs.appendFileSync(gitCfgPath, '\n[filter "lfs"]\n\tclean = echo\n')
    expect(hasUnsafeGitConfig(path.join(subRepo, '.git'))).toBe(true)

    const cleanRepo = makeTmp('prism-clean-')
    execFileSync('git', ['init'], { cwd: cleanRepo, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.email', 'a@b.c'], { cwd: cleanRepo, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: cleanRepo, stdio: 'ignore' })
    const tracked = path.join(cleanRepo, 'tracked.ts')
    fs.writeFileSync(tracked, 'const a = 1\n', 'utf8')
    execFileSync('git', ['add', 'tracked.ts'], { cwd: cleanRepo, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'init'], { cwd: cleanRepo, stdio: 'ignore' })
    expect(await readSafeInlineDiff(tracked, { noCache: true })).toMatchObject({ ok: true })

    const binPath = path.join(cleanRepo, 'blob.dat')
    fs.writeFileSync(binPath, Buffer.from([1, 2, 0, 3, 4]))
    expect(await readSafeInlineDiff(binPath, { noCache: true })).toMatchObject({ ok: true, mode: 'binary' })

    expect(await readSafeInlineDiff(path.join(cleanRepo, 'missing.ts'))).toMatchObject({ ok: false, error: 'not_found' })
    expect(await readSafeInlineDiff(cleanRepo)).toMatchObject({ ok: false, error: 'not_a_file' })
    expect(await readSafeInlineDiff(path.join(os.tmpdir(), 'outside.ts'))).toMatchObject({ ok: false })

    const parsedMulti = parseInlineUnifiedDiff([
      'diff --git "a/foo\\141bar.ts" "b/foo\\141bar.ts"',
      '--- "a/foo\\141bar.ts"',
      '+++ "b/foo\\141bar.ts"',
      '@@ -1,1 +1,1 @@',
      '-old',
      '+new',
      '\\ No newline at end of file',
      'diff --git a/second.ts b/second.ts',
      '+ignored',
    ].join('\n'))
    expect(parsedMulti.additions).toBe(1)
    expect(parseInlineUnifiedDiff('diff --git "a/x\\ty.ts" "b/x\\ty.ts"\n+1').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/.env b/.env\n+SECRET=1').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\nBinary files a/a.ts and b/a.ts differ').isBinary).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\nrename to .ssh/id_rsa').blocked).toBe(true)

    const gitFail = await execGitInlineDiff(['-C', d, 'rev-parse', '--show-toplevel'], { timeoutMs: 2000 })
    expect(gitFail.ok).toBe(false)
  })

  it('covers OmniHostController sandbox routes, range requests, viewer, meta, stream & openExternal guards', async () => {
    expect(detectOmniPreviewKind('a.mp4')).toBe('video')
    expect(detectOmniPreviewKind('a.mp3')).toBe('audio')
    expect(detectOmniPreviewKind('a.svg')).toBe('svg')
    expect(detectOmniPreviewKind('a.png')).toBe('image')
    expect(detectOmniPreviewKind('a.html')).toBe('html')
    expect(detectOmniPreviewKind('a.pdf')).toBe('pdf')
    expect(detectOmniPreviewKind('a.csv')).toBe('table')
    expect(detectOmniPreviewKind('a.woff2')).toBe('font')
    expect(detectOmniPreviewKind('a.mmd')).toBe('mermaid')
    expect(detectOmniPreviewKind('a.bin', 'video/webm')).toBe('video')
    expect(detectOmniPreviewKind('a.bin', 'audio/ogg')).toBe('audio')
    expect(detectOmniPreviewKind('a.bin', 'image/svg+xml')).toBe('svg')
    expect(detectOmniPreviewKind('a.bin', 'image/png')).toBe('image')
    expect(detectOmniPreviewKind('a.bin', 'text/html')).toBe('html')
    expect(detectOmniPreviewKind('a.bin', 'application/pdf')).toBe('pdf')
    expect(detectOmniPreviewKind('a.bin', 'font/woff2')).toBe('font')
    expect(lookupOmniMimeType('unknown.xyz', true)).toBe('application/octet-stream')
    expect(parseRawOmniPathInput('')).toMatchObject({ cleanPath: '' })
    expect(parseRawOmniPathInput('\\\\unc\\share\\a.txt')).toMatchObject({ blockedUnc: true })
    expect(parseRawOmniPathInput('@"app.ts"#L10-L20', '/repo')).toMatchObject({ lineStart: 10, lineEnd: 20 })

    const d = makeTmp('prism-omni2-')
    const htmlFile = path.join(d, 'demo.html')
    fs.writeFileSync(htmlFile, '<h1>Hi & "Bye"</h1>', 'utf8')
    const txtFile = path.join(d, 'note.txt')
    fs.writeFileSync(txtFile, '0123456789abcdef', 'utf8')

    const omni = new OmniHostController({
      token: 'd'.repeat(64),
      execHooks: {
        revealInFolder: async () => undefined,
        openExternal: async () => undefined,
      },
    })

    const optRes = mockRes()
    await omni.handleHttpRequest(mockReq({ method: 'OPTIONS' }), optRes.res, '/health', new URL('http://127.0.0.1/health'))
    expect(optRes.status()).toBe(204)

    const badHost = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { host: 'evil.com' } }),
      badHost.res,
      '/health',
      new URL('http://evil.com/health'),
    )
    expect(badHost.status()).toBe(403)

    const health = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { 'x-prism-token': 'd'.repeat(64) } }),
      health.res,
      '/health',
      new URL('http://127.0.0.1/prism-api/omni/health'),
    )
    expect(health.status()).toBe(200)

    const meta = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { 'x-prism-token': 'd'.repeat(64) } }),
      meta.res,
      '/meta',
      new URL(`http://127.0.0.1/prism-api/omni/meta?path=${encodeURIComponent(txtFile)}&headBytes=8`),
    )
    expect(meta.json()).toMatchObject({ ok: true, truncated: true, nextOffset: 8 })

    const sbInit = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { 'x-prism-token': 'd'.repeat(64) } }),
      sbInit.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/prism-api/omni/sandbox-init?path=${encodeURIComponent(htmlFile)}`),
    )
    const sbData = sbInit.json() as { sandboxUrl: string }
    expect(sbData.sandboxUrl).toContain('/sandbox/')

    const sbSub = sbData.sandboxUrl.slice('/prism-api/omni'.length)
    const sbHit = mockRes()
    await omni.handleHttpRequest(mockReq({ method: 'GET' }), sbHit.res, sbSub, new URL(`http://127.0.0.1${sbData.sandboxUrl}`))
    await sbHit.done
    expect(sbHit.status()).toBe(200)
    expect(sbHit.text()).toContain('<h1>')

    // Master token rejected on sandbox route
    const [, mountId, fname] = sbSub.slice('/sandbox/'.length).split('/')
    const sbMaster = mockRes()
    await omni.handleHttpRequest(
      mockReq({ method: 'GET' }),
      sbMaster.res,
      `/sandbox/${'d'.repeat(64)}/${mountId}/${fname}`,
      new URL('http://127.0.0.1/sandbox'),
    )
    expect(sbMaster.status()).toBe(401)

    // Sandbox traversal blocked
    const sbTrav = mockRes()
    const sbTok = sbSub.slice('/sandbox/'.length).split('/')[0]
    await omni.handleHttpRequest(
      mockReq({ method: 'GET' }),
      sbTrav.res,
      `/sandbox/${sbTok}/${mountId}/../etc/passwd`,
      new URL('http://127.0.0.1/sandbox'),
    )
    expect(sbTrav.status()).toBe(403)

    // Stream 206 & 416 + viewer HTML + openExternal blocked schemes/executables
    const st206 = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { 'x-prism-token': 'd'.repeat(64), range: 'bytes=0-3' } }),
      st206.res,
      '/stream',
      new URL(`http://127.0.0.1/prism-api/omni/stream?path=${encodeURIComponent(txtFile)}`),
    )
    await st206.done
    expect(st206.status()).toBe(206)

    const viewer = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { 'x-prism-token': 'd'.repeat(64) } }),
      viewer.res,
      '/viewer',
      new URL(`http://127.0.0.1/prism-api/omni/viewer?kind=mermaid&name=${encodeURIComponent('<script>')}`),
    )
    expect(viewer.status()).toBe(200)
    expect(viewer.text()).not.toContain('<script>')

    expect(await omni.handleRpcAction('openExternal', { target: 'javascript:alert(1)' })).toMatchObject({ blocked: true })
    const exeFile = path.join(d, 'run.exe')
    fs.writeFileSync(exeFile, 'MZ', 'utf8')
    expect(await omni.handleRpcAction('openExternal', { target: exeFile })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('openExternal', { target: txtFile })).toMatchObject({ ok: true, kind: 'file' })
  })
})
