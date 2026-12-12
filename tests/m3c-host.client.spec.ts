import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismHostGateway } from '../src/theme/host/prism-gateway.ts'
import {
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/theme/host/inline-diff.ts'
import {
  detectOmniPreviewKind,
  lookupOmniMimeType,
  OmniHostController,
  parseHttpByteRange,
  parseRawOmniPathInput,
  trimIncompleteUtf8Tail,
} from '../src/theme/host/omni-server.ts'
import {
  atomicWriteFileExclusiveSync,
  constantTimeTokenMatch,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  hasDotDotPathSegment,
  isPathWithinRoot,
  isSensitivePath,
  isTrustedLoopbackRequest,
  isWindowsReservedName,
  isWindowsShortNameSegment,
  readJsonBody,
  validateRawCandidatePath,
} from '../src/theme/host/path-guard.ts'
import {
  curateChatModelList,
  DEFAULT_SUGGESTER_CONFIG,
  detectConversationLang,
  parseSingleSuggestion,
  PromptSuggesterService,
  sanitizeConversationTurns,
} from '../src/theme/host/suggester-service.ts'
import {
  assertAllowedMtUrl,
  buildNoThinkingParams,
  fetchNoRedirect,
  isBlockedSsrfHost,
  isKeylessAllowedEndpoint,
  isPrivateOrReservedIp,
  MachineTranslateClient,
  maskApiKey,
  maskProxyUrl,
  protectToolSummaryIdentifiers,
  redactWithKeys,
  restoreToolSummaryIdentifiers,
  splitOversizedThought,
  ThoughtProxyService,
  validateOpenAiBaseUrl,
  validateProxyUrl,
} from '../src/theme/host/thought-proxy.ts'
import {
  DEFAULT_WALLPAPER_CONFIG,
  validateWallpaperMediaPath,
  verifyMediaMagicBytes,
  WallpaperService,
} from '../src/theme/host/wallpaper-service.ts'

const tempDirs: string[] = []

function makeTmpDir(prefix = 'prism-m3c-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function createMockReq(opts: {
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
  mutableReq.headers = { host: '127.0.0.1:3000', ...opts.headers }
  mutableReq.socket = { remoteAddress: opts.remoteAddress ?? '127.0.0.1' }
  return req
}

function createMockRes(): {
  res: ServerResponse
  status: () => number
  headers: () => Record<string, string | number | string[]>
  bodyBuffer: () => Buffer
  bodyText: () => string
  bodyJson: () => Record<string, unknown>
} {
  let code = 200
  let hdrs: Record<string, string | number | string[]> = {}
  const chunks: Buffer[] = []
  let ended = false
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
  mutableRes.write = (chunk) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    return true
  }
  mutableRes.end = (chunk) => {
    if (chunk !== undefined) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    ended = true
    res.emit('finish')
    return res
  }
  mutableRes.destroy = () => {
    mutableRes.destroyed = true
    return res
  }
  void ended
  return {
    res,
    status: () => code,
    headers: () => hdrs,
    bodyBuffer: () => Buffer.concat(chunks),
    bodyText: () => Buffer.concat(chunks).toString('utf8'),
    bodyJson: () => JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
  }
}

afterEach(() => {
  resetInlineDiffCache()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('native Chat tool catalog authentication', () => {
  it('requires the per-boot token and same-origin loopback before reading a live preset; rejects writes', async () => {
    const catalog = vi.fn(async () => ({ available: true, tools: [{ name: 'read', kind: 'file' as const }] }))
    const gateway = new PrismHostGateway({ token: 'c'.repeat(64), chatTools: catalog })
    for (const [headers, status] of [[{}, 401], [{ 'x-prism-token': gateway.token, origin: 'https://other.example' }, 403]] as const) {
      const response = createMockRes()
      await gateway.handleHttpRequest(createMockReq({ url: '/prism-api/chat-tools', headers }), response.res)
      expect(response.status()).toBe(status)
    }
    expect(catalog).not.toHaveBeenCalled()
    const response = createMockRes()
    await gateway.handleHttpRequest(createMockReq({ url: '/prism-api/chat-tools', headers: { 'x-prism-token': gateway.token } }), response.res)
    expect(response.status()).toBe(200)
    expect(response.bodyJson()).toEqual({ available: true, tools: [{ name: 'read', kind: 'file' }] })
    expect(catalog).toHaveBeenCalledOnce()
    const write = createMockRes()
    await gateway.handleHttpRequest(createMockReq({ url: '/prism-api/chat-tools', method: 'POST', headers: { 'x-prism-token': gateway.token } }), write.res)
    expect(write.status()).toBe(405)
    expect(catalog).toHaveBeenCalledOnce()
  })
})

describe('M3C host security path-guard', () => {
  it('blocks UNC/SMB/NT device prefixes, ADS, 8.3 short names, reserved names, and sensitive files', () => {
    expect(hasBlockedUncOrDevicePath('\\\\evil-server\\share\\file.txt')).toBe(true)
    expect(hasBlockedUncOrDevicePath('//10.0.0.1/c$/secret')).toBe(true)
    expect(hasBlockedUncOrDevicePath('\\\\?\\C:\\Windows\\win.ini')).toBe(true)
    expect(hasBlockedUncOrDevicePath('/globalroot/device/mup/host')).toBe(true)
    expect(hasBlockedUncOrDevicePath('file://evil-host/share/a.txt')).toBe(true)
    expect(hasBlockedUncOrDevicePath('file:///C:/repo/src/index.ts')).toBe(false)

    expect(isWindowsReservedName('CON')).toBe(true)
    expect(isWindowsReservedName('nul.txt')).toBe(true)
    expect(isWindowsShortNameSegment('PROGRA~1')).toBe(true)
    expect(hasBlockedWinSegment('C:\\PROGRA~1\\app\\CON.txt')).toBe(true)
    expect(hasDotDotPathSegment('src/../.env')).toBe(true)

    expect(isSensitivePath('/workspace/.env.local')).toBe(true)
    expect(isSensitivePath('/home/user/.ssh/id_ed25519')).toBe(true)
    expect(isSensitivePath('/home/user/.gemini/settings.json')).toBe(true)
    expect(isSensitivePath('/repo/.git/config')).toBe(true)
    expect(isSensitivePath('/etc/shadow')).toBe(true)
    expect(isSensitivePath('C:/Windows/System32/config/SAM')).toBe(true)
    expect(isSensitivePath('/workspace/src/app.ts')).toBe(false)

    expect(validateRawCandidatePath('a'.repeat(2050)).ok).toBe(false)
    expect(validateRawCandidatePath('foo%00bar').ok).toBe(false)
    expect(validateRawCandidatePath('C:\\repo\\file.txt:zone').ok).toBe(false)
  })

  it('enforces containment, atomic 0o600 writes, loopback fencing, and bounded JSON bodies', async () => {
    const dir = makeTmpDir()
    const inside = path.join(dir, 'sub', 'file.json')
    const outside = path.join(path.dirname(dir), 'other.json')
    expect(isPathWithinRoot(dir, inside)).toBe(true)
    expect(isPathWithinRoot(dir, outside)).toBe(false)

    atomicWriteFileExclusiveSync(inside, JSON.stringify({ secret: 1 }), 0o600)
    expect(JSON.parse(fs.readFileSync(inside, 'utf8'))).toEqual({ secret: 1 })

    expect(constantTimeTokenMatch('abc123', 'abc123')).toBe(true)
    expect(constantTimeTokenMatch('abc123', 'abc124')).toBe(false)
    expect(constantTimeTokenMatch('abc', 'abcd')).toBe(false)

    expect(isTrustedLoopbackRequest(createMockReq({ headers: { host: '127.0.0.1:4173' } }))).toBe(true)
    expect(isTrustedLoopbackRequest(createMockReq({ headers: { host: 'evil.com' } }))).toBe(false)
    expect(isTrustedLoopbackRequest(createMockReq({
      headers: { host: '127.0.0.1:4173', 'sec-fetch-site': 'cross-site' },
    }))).toBe(false)
    expect(isTrustedLoopbackRequest(createMockReq({
      headers: { host: '127.0.0.1:4173', origin: 'null' },
    }))).toBe(false)
    expect(isTrustedLoopbackRequest(createMockReq({
      headers: { host: '127.0.0.1:4173', origin: 'http://evil.com:3000' },
    }))).toBe(false)

    const okBody = await readJsonBody(createMockReq({ body: '{"hello":"world"}' }))
    expect(okBody).toEqual({ ok: true, value: { hello: 'world' } })
    const badBody = await readJsonBody(createMockReq({ body: '{bad' }))
    expect(badBody.ok).toBe(false)
  })
})

describe('M3C host inline-diff', () => {
  it('parses unified diffs with hint-aware windowing and blocks traversal headers', () => {
    const sample = [
      'diff --git a/src/demo.ts b/src/demo.ts',
      '@@ -1,2 +1,3 @@',
      ' const a = 1',
      '-const b = 2',
      '+const b = 3',
      '+const c = 4',
    ].join('\n')
    const parsed = parseInlineUnifiedDiff(sample)
    expect(parsed.blocked).toBe(false)
    expect(parsed.additions).toBe(2)
    expect(parsed.deletions).toBe(1)
    expect(parsed.lines.length).toBeGreaterThan(0)

    const evilDiff = 'diff --git a/../secret b/../secret\n@@ -1 +1 @@\n+leak\n'
    expect(parseInlineUnifiedDiff(evilDiff).blocked).toBe(true)
  })

  it('fails closed outside git repos and reads real git diff + untracked snapshots', async () => {
    const nonGit = makeTmpDir()
    const nonGitFile = path.join(nonGit, 'plain.txt')
    fs.writeFileSync(nonGitFile, 'hello', 'utf8')
    const failRes = await readSafeInlineDiff(nonGitFile)
    expect(failRes.ok).toBe(false)

    const repo = makeTmpDir('prism-git-')
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' })
    const tracked = path.join(repo, 'app.ts')
    fs.writeFileSync(tracked, 'export const v = 1\n', 'utf8')
    execFileSync('git', ['add', 'app.ts'], { cwd: repo, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repo, stdio: 'ignore' })
    fs.writeFileSync(tracked, 'export const v = 2\nexport const w = 3\n', 'utf8')

    const diffRes = await readSafeInlineDiff(tracked, { noCache: true })
    expect(diffRes.ok).toBe(true)
    if (diffRes.ok) {
      expect(diffRes.mode).toBe('git-diff')
      expect(diffRes.additions).toBeGreaterThanOrEqual(1)
    }

    const untracked = path.join(repo, 'brand-new.ts')
    fs.writeFileSync(untracked, 'export const fresh = true\n', 'utf8')
    const snapRes = await readSafeInlineDiff(untracked, { noCache: true })
    expect(snapRes.ok).toBe(true)
    if (snapRes.ok) {
      expect(snapRes.mode).toBe('new-file')
    }

    // Unsafe git config with [filter / fsmonitor= must skip git subprocess & fall back to snapshot
    const gitCfgPath = path.join(repo, '.git', 'config')
    fs.appendFileSync(gitCfgPath, '\n[filter "evil"]\n\tclean = calc\n')
    const execSpy = vi.fn()
    const blockedCfg = await readSafeInlineDiff(tracked, { noCache: true, execGit: execSpy })
    expect(blockedCfg.ok).toBe(true)
    if (blockedCfg.ok) expect(blockedCfg.mode).toBe('snapshot')
    expect(execSpy).not.toHaveBeenCalled()
  })
})

describe('M3C host omni-server & PrismHostGateway', () => {
  it('handles preview kind, ranges, UTF-8 tail trim, sandbox token isolation, and openExternal guard', async () => {
    expect(detectOmniPreviewKind('README.md')).toBe('text')
    expect(detectOmniPreviewKind('data.csv')).toBe('table')
    expect(detectOmniPreviewKind('page.html')).toBe('html')
    expect(detectOmniPreviewKind('pic.png')).toBe('image')
    expect(detectOmniPreviewKind('clip.mp4')).toBe('video')
    expect(detectOmniPreviewKind('song.mp3')).toBe('audio')
    expect(detectOmniPreviewKind('doc.pdf')).toBe('pdf')
    expect(lookupOmniMimeType('doc.pdf', true)).toBe('application/pdf')
    expect(parseRawOmniPathInput('src/app.ts:42:5', '/repo').lineStart).toBe(42)

    const truncUtf8 = Buffer.from([0x61, 0x62, 0xe4, 0xb8]) // incomplete 3-byte char at tail
    expect(trimIncompleteUtf8Tail(truncUtf8)).toBe(2)

    expect(parseHttpByteRange('bytes=0-3', 10)).toEqual({ start: 0, end: 3, length: 4 })
    expect(parseHttpByteRange('bytes=99-120', 10)).toEqual({ unsatisfiable: true })

    const dir = makeTmpDir('prism-omni-')
    const htmlFile = path.join(dir, 'widget.html')
    fs.writeFileSync(htmlFile, '<!doctype html><html><body>hi</body></html>', 'utf8')
    const txtFile = path.join(dir, 'notes.txt')
    fs.writeFileSync(txtFile, '0123456789', 'utf8')

    const gateway = new PrismHostGateway({ token: 'a'.repeat(64) })
    const metaTags = gateway.buildBootMetaInjections()
    expect(metaTags[0]?.kind).toBe('html')
    if (metaTags[0]?.kind === 'html') {
      expect(metaTags[0].html).toContain('dsh-prism-api-token')
      expect(metaTags[0].html).toContain('&quot;suggesterEnabled&quot;:false')
    }

    // Unauthorized without token
    const unauth = createMockRes()
    await gateway.handleHttpRequest(createMockReq({ url: '/prism-api/omni/health' }), unauth.res)
    expect(unauth.status()).toBe(401)

    // Meta & Range stream
    const metaRes = createMockRes()
    await gateway.handleHttpRequest(createMockReq({
      url: `/prism-api/omni/meta?path=${encodeURIComponent(txtFile)}`,
      headers: { 'x-prism-token': gateway.token },
    }), metaRes.res)
    expect(metaRes.status()).toBe(200)
    expect(metaRes.bodyJson().textSlice).toBe('0123456789')

    const rangeRes = createMockRes()
    await gateway.handleHttpRequest(createMockReq({
      url: `/prism-api/omni/stream?path=${encodeURIComponent(txtFile)}`,
      headers: { 'x-prism-token': gateway.token, range: 'bytes=2-5' },
    }), rangeRes.res)
    expect(rangeRes.status()).toBe(206)
    await new Promise(r => setTimeout(r, 25))
    expect(rangeRes.bodyText()).toBe('2345')

    // Sandbox init + master token rejection on sandbox route + valid sandbox serve
    const sbInit = createMockRes()
    await gateway.handleHttpRequest(createMockReq({
      url: `/prism-api/omni/sandbox-init?path=${encodeURIComponent(htmlFile)}`,
      headers: { 'x-prism-token': gateway.token },
    }), sbInit.res)
    const sbData = sbInit.bodyJson() as { sandboxUrl: string; mountId: string }
    expect(sbData.sandboxUrl).toContain('/prism-api/omni/sandbox/')

    const masterOnSandbox = createMockRes()
    await gateway.handleHttpRequest(createMockReq({
      url: `/prism-api/omni/sandbox/${gateway.token}/${sbData.mountId}/widget.html`,
    }), masterOnSandbox.res)
    expect(masterOnSandbox.status()).toBe(401)

    const validSandbox = createMockRes()
    await gateway.handleHttpRequest(createMockReq({
      url: sbData.sandboxUrl,
      headers: { 'sec-fetch-site': 'cross-site', origin: 'null' },
    }), validSandbox.res)
    expect(validSandbox.status()).toBe(200)
    expect(validSandbox.headers()['Referrer-Policy']).toBe('no-referrer')
    expect(validSandbox.headers()['X-Content-Type-Options']).toBe('nosniff')
    expect(validSandbox.headers()['Content-Security-Policy']).toContain('sandbox allow-scripts')
    expect(validSandbox.headers()['Content-Security-Policy']).not.toContain('allow-same-origin')

    const nonSandboxHtml = createMockRes()
    await gateway.handleHttpRequest(createMockReq({
      url: `/prism-api/omni/stream?path=${encodeURIComponent(htmlFile)}`,
      headers: { 'x-prism-token': gateway.token },
    }), nonSandboxHtml.res)
    expect(nonSandboxHtml.status()).toBe(200)
    expect(nonSandboxHtml.headers()['X-Content-Type-Options']).toBe('nosniff')
    expect(String(nonSandboxHtml.headers()['Content-Security-Policy'])).toContain('sandbox')

    // openExternal blocks executables and unsafe schemes
    const omniCtrl = new OmniHostController({ token: gateway.token })
    const blockedExe = await omniCtrl.handleRpcAction('openExternal', { target: path.join(dir, 'run.exe') })
    expect(blockedExe.ok).toBe(false)
    const blockedScheme = await omniCtrl.handleRpcAction('openExternal', { target: 'javascript:alert(1)' })
    expect(blockedScheme.ok).toBe(false)
  })
})

describe('M3C host thought-proxy, suggester & wallpaper', () => {
  it('blocks SSRF IPv4/IPv6/NAT64/6to4/ports/redirects and allows keyless localhost', async () => {
    expect(isBlockedSsrfHost('0.0.0.0')).toBe(true)
    expect(isBlockedSsrfHost('169.254.169.254')).toBe(true)
    expect(isBlockedSsrfHost('100.100.100.200')).toBe(true)
    expect(isBlockedSsrfHost('metadata.google.internal')).toBe(true)
    expect(isBlockedSsrfHost('sub.metadata.google.internal')).toBe(true)
    expect(isBlockedSsrfHost('::')).toBe(true)
    expect(isBlockedSsrfHost('fe80::1')).toBe(true)
    expect(isBlockedSsrfHost('fd00:ec2::254')).toBe(true)
    expect(isBlockedSsrfHost('::ffff:169.254.169.254')).toBe(true)
    expect(isBlockedSsrfHost('64:ff9b::169.254.169.254')).toBe(true)
    expect(isBlockedSsrfHost('2002:a9fe:a9fe::1')).toBe(true)
    expect(isBlockedSsrfHost('not:valid::ipv6::1')).toBe(true)

    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false)
    expect(validateOpenAiBaseUrl('https://127.0.0.1:22/v1').ok).toBe(false)
    expect(validateOpenAiBaseUrl('http://127.0.0.1:11434/v1').ok).toBe(true)
    expect(isKeylessAllowedEndpoint('http://127.0.0.1:11434/v1')).toBe(true)
    expect(isKeylessAllowedEndpoint('https://api.deepseek.com/v1')).toBe(false)
    expect(validateProxyUrl('socks5://127.0.0.1:1080').ok).toBe(true)
    expect(maskProxyUrl('http://user:pass@127.0.0.1:8080')).not.toContain('pass')
    expect(maskApiKey('sk-1234567890abcdef')).not.toContain('567890')
    expect(redactWithKeys('err sk-secret-token-xyz here', ['sk-secret-token-xyz'])).not.toContain('sk-secret-token-xyz')
    expect(buildNoThinkingParams('deepseek-reasoner', 'https://api.deepseek.com')).toBeTypeOf('object')
    expect(splitOversizedThought('a'.repeat(5000), 1800).length).toBeGreaterThan(1)
    const prot = protectToolSummaryIdentifiers('Read `src/app.ts` exit code 0')
    expect(restoreToolSummaryIdentifiers(prot.masked, prot.tokens)).toBe('Read `src/app.ts` exit code 0')
    expect(() => assertAllowedMtUrl('https://evil.example.com/translate')).toThrow()

    const mock302Fetch = vi.fn(async () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254' } }))
    await expect(fetchNoRedirect(mock302Fetch, 'https://api.deepseek.com/v1/models')).rejects.toThrow(/Redirect/)

    const cfgDir = makeTmpDir('prism-thought-')
    const tp = new ThoughtProxyService({
      configPath: path.join(cfgDir, 'thought.json'),
      fetchImpl: async () => new Response(JSON.stringify([[['你好世界']]]), { status: 200 }),
    })
    const mt = new MachineTranslateClient({
      fetchImpl: async () => new Response(JSON.stringify([[['测试译文']]]), { status: 200 }),
    })
    expect((await mt.translate('hello', 'zh-CN')).text).toBe('测试译文')
    const trRes = await tp.handleAction('translate', { text: 'hello world', mode: 'machine', targetLang: 'zh-CN' })
    expect(trRes.ok).toBe(true)
  })

  it('sanitizes suggester turns, detects langs, and validates wallpaper magic bytes', async () => {
    expect(DEFAULT_SUGGESTER_CONFIG.enabled).toBe(false)
    expect(curateChatModelList(['text-embedding-3-small', 'deepseek-chat', 'deepseek-reasoner'])).toEqual([
      'deepseek-chat',
      'deepseek-reasoner',
    ])
    const sanitized = sanitizeConversationTurns([{ role: 'user', text: 'key is sk-1234567890abcdef123456' }], ['sk-1234567890abcdef123456'])
    expect(sanitized[0]?.text).not.toContain('sk-1234567890abcdef123456')
    expect(detectConversationLang([{ role: 'user', text: '请帮我排查这个构建错误' }], 'en')).toBe('zh-CN')
    expect(parseSingleSuggestion('"Run vitest now"')).toBe('Run vitest now')

    const dir = makeTmpDir('prism-media-')
    const tp = new ThoughtProxyService({ configPath: path.join(dir, 'tp.json') })
    const sug = new PromptSuggesterService({ configPath: path.join(dir, 'sug.json'), thoughtProxy: tp })
    expect(sug.getPublicState().enabled).toBe(false)

    // Wallpaper magic bytes + SVG blocklist
    expect(DEFAULT_WALLPAPER_CONFIG.enabled).toBe(false)
    expect(verifyMediaMagicBytes('.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe(true)
    expect(verifyMediaMagicBytes('.png', Buffer.from('not-a-png'))).toBe(false)
    const pngPath = path.join(dir, 'bg.png')
    fs.writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))
    expect(validateWallpaperMediaPath(pngPath).ok).toBe(true)
    const svgPath = path.join(dir, 'bad.svg')
    fs.writeFileSync(svgPath, '<svg></svg>', 'utf8')
    expect(validateWallpaperMediaPath(svgPath).ok).toBe(false)

    const wp = new WallpaperService({ configPath: path.join(dir, 'wp.json') })
    const wpSet = await wp.handleAction('set-config', { enabled: true, mediaPath: pngPath, opacity: 0.5 })
    expect(wpSet.enabled).toBe(true)

  })
})
