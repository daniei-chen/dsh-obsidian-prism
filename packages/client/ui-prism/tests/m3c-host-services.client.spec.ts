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
import { PrismHostGateway } from '../src/host/prism-gateway.ts'
import {
  execGitInlineDiff,
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/host/inline-diff.ts'
import { OmniHostController, parseHttpByteRange, parseRawOmniPathInput } from '../src/host/omni-server.ts'
import {
  atomicWriteFileExclusiveSync,
  canonicalRealpathSync,
  constantTimeTokenMatch,
  isTrustedLoopbackRequest,
  normalizeComparablePath,
  readJsonBody,
  validateRawCandidatePath,
} from '../src/host/path-guard.ts'
import {
  SidebarStudioService,
  STUDIO_MAX_ASSIGNMENTS,
  STUDIO_MAX_FOLDERS,
} from '../src/host/sidebar-studio-service.ts'
import {
  detectConversationLang,
  parseSingleSuggestion,
  PromptSuggesterService,
  sanitizeConversationTurns,
} from '../src/host/suggester-service.ts'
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
} from '../src/host/thought-proxy.ts'
import { redactSecrets } from '../src/shared/schema.ts'
import {
  validateWallpaperMediaPath,
  verifyMediaMagicBytes,
  WallpaperService,
} from '../src/host/wallpaper-service.ts'

const dirs: string[] = []

function makeTmp(prefix = 'prism-svc-'): string {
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

afterEach(() => {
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
      studioConfigPath: path.join(d, 'studio.json'),
    })

    // Forbidden origin & OPTIONS preflight
    const badOrigin = mockRes()
    await gw.handleHttpRequest(mockReq({
      url: '/prism-api/studio/rpc',
      headers: { host: 'attacker.com', origin: 'https://attacker.com' },
    }), badOrigin.res)
    expect(badOrigin.status()).toBe(403)

    const optRes = mockRes()
    await gw.handleHttpRequest(mockReq({ method: 'OPTIONS', url: '/prism-api/studio/rpc' }), optRes.res)
    expect(optRes.status()).toBe(204)

    // Missing token
    const unauth = mockRes()
    await gw.handleHttpRequest(mockReq({ method: 'POST', url: '/prism-api/studio/rpc' }), unauth.res)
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

    // RPC routes: thought, suggester, wallpaper, studio + unknown 404
    for (const route of ['/prism-api/thought/rpc', '/prism-api/suggester/rpc', '/prism-api/wallpaper/rpc', '/prism-api/studio/rpc']) {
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
        body: JSON.stringify({ action: route.includes('studio') ? 'get-state' : 'get-config' }),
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
    expect(normalizeComparablePath('C:\\Users\\Demo/')).toBe(path.sep === '\\' ? 'c:\\users\\demo' : 'c:/users/demo')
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
})

describe('M3C host deep coverage: sidebar-studio, wallpaper & suggester services', () => {
  it('covers all SidebarStudioService actions, limits, and reload', () => {
    const d = makeTmp('prism-studio-')
    const cfgPath = path.join(d, 'studio.json')
    const s = new SidebarStudioService({ configPath: cfgPath })

    expect(s.handleAction('set-mode', { mode: 'chat', chatKind: 'spark' }).mode).toBe('chat')
    expect(s.handleAction('set-chat-kind', { chatKind: 'knowledge' }).activeChatKind).toBe('knowledge')
    expect(s.handleAction('create-folder', { name: '' }).ok).toBe(false)

    const created = s.handleAction('create-folder', { name: 'Alpha', kind: 'spark' }) as { folders: Array<{ id: string }> }
    const fid = created.folders[0]?.id ?? ''
    expect(s.handleAction('rename-folder', { folderId: fid, name: 'Beta' }).ok).toBe(true)
    expect(s.handleAction('rename-folder', { folderId: 'missing', name: 'X' }).ok).toBe(false)
    expect(s.handleAction('rename-folder', { folderId: fid, name: '' }).ok).toBe(false)
    expect(s.handleAction('toggle-folder', { folderId: fid }).ok).toBe(true)
    expect(s.handleAction('toggle-folder', { folderId: 'missing' }).ok).toBe(false)

    expect(s.handleAction('assign-session', { sessionId: '', folderId: fid }).ok).toBe(false)
    expect(s.handleAction('assign-session', { sessionId: 's1', folderId: 'missing' }).ok).toBe(false)
    expect(s.handleAction('assign-session', { sessionId: 's1', folderId: fid }).ok).toBe(true)
    expect(s.handleAction('assign-session', { sessionId: 's1', folderId: '' }).ok).toBe(true)
    expect(s.handleAction('assign-session', { sessionId: 's1', folderId: fid }).ok).toBe(true)

    expect(s.handleAction('update-session-meta', { sessionId: '', pinned: true }).ok).toBe(false)
    expect(s.handleAction('update-session-meta', { sessionId: 's1', pinned: true, archived: true, customTitle: 'Hi' }).ok).toBe(true)
    expect(s.handleAction('update-session-meta', { sessionId: 's1', customTitle: '' }).ok).toBe(true)

    expect(s.handleAction('update-policy', {
      pure: { webSearch: true, imageAndFiles: true, keepUserRules: false, zeroTools: false },
      spark: { fileAccess: false, schedule: false, webSearch: true, imageAndFiles: true, keepUserRules: false, sandbox: true },
    }).ok).toBe(true)

    expect(s.handleAction('delete-folder', { folderId: fid }).ok).toBe(true)
    expect(s.handleAction('delete-folder', { folderId: fid }).ok).toBe(false)
    expect(s.handleAction('unknown-act').ok).toBe(false)

    // Reload persisted file
    const s2 = new SidebarStudioService({ configPath: cfgPath })
    expect(s2.getState().mode).toBe('chat')
    expect(STUDIO_MAX_ASSIGNMENTS).toBe(2000)

    for (let i = 0; i < STUDIO_MAX_FOLDERS; i += 1) {
      s2.handleAction('create-folder', { name: `F${String(i)}` })
    }
    expect(s2.handleAction('create-folder', { name: 'Overflow' }).ok).toBe(false)
  })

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
    expect(blobRes.ok).toBe(true)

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
      const prevHttps = process.env.HTTPS_PROXY
      const prevNoProxy = process.env.NO_PROXY
      process.env.HTTPS_PROXY = `http://127.0.0.1:${String(httpProxyAddr.port)}`
      process.env.NO_PROXY = 'internal.example.com,.corp.local'
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toContain(String(httpProxyAddr.port))
      expect(tpProxy.resolveEffectiveProxyUrl('https://sub.corp.local/v1')).toBe('')
      process.env.HTTPS_PROXY = prevHttps ?? ''
      process.env.NO_PROXY = prevNoProxy ?? ''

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
      const prevHttp = process.env.HTTP_PROXY
      const prevAll = process.env.ALL_PROXY
      const prevNo = process.env.NO_PROXY
      process.env.NO_PROXY = '*'
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      process.env.NO_PROXY = ''
      process.env.HTTP_PROXY = `http://127.0.0.1:${String(httpProxyAddr.port)}`
      expect(tpProxy.resolveEffectiveProxyUrl('http://api.example.com/v1')).toContain(String(httpProxyAddr.port))
      process.env.HTTP_PROXY = ''
      process.env.HTTPS_PROXY = ''
      process.env.ALL_PROXY = 'socks5://127.0.0.1:22'
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      process.env.ALL_PROXY = `socks5://127.0.0.1:${String(socksAddr.port)}`
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toContain(String(socksAddr.port))
      expect(tpProxy.resolveEffectiveProxyUrl('http://api.example.com/v1')).toContain(String(socksAddr.port))
      process.env.ALL_PROXY = ''
      expect(tpProxy.resolveEffectiveProxyUrl('https://api.example.com/v1')).toBe('')
      process.env.ALL_PROXY = prevAll ?? ''
      process.env.HTTP_PROXY = prevHttp ?? ''
      process.env.NO_PROXY = prevNo ?? ''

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
    const { maskProxyUrl, ThoughtProxyService } = await import('../src/host/thought-proxy.ts')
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
