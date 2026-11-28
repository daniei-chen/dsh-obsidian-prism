import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  hasUnsafeGitConfig,
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/host/inline-diff.ts'
import {
  OmniHostController,
  parseHttpByteRange,
  parseRawOmniPathInput,
  trimIncompleteUtf8Tail,
} from '../src/host/omni-server.ts'
import {
  hasBlockedUncOrDevicePath,
  hasSymlinkInChain,
  isSensitivePath,
  isTrustedLoopbackRequest,
  readJsonBody,
  validateRawCandidatePath,
} from '../src/host/path-guard.ts'
import { SidebarStudioService } from '../src/host/sidebar-studio-service.ts'
import {
  detectConversationLang,
  parseSingleSuggestion,
  PromptSuggesterService,
  sanitizeConversationTurns,
} from '../src/host/suggester-service.ts'
import {
  assertAllowedMtUrl,
  isBlockedSsrfHost,
  isKeylessAllowedEndpoint,
  MachineTranslateClient,
  ThoughtProxyService,
  validateOpenAiBaseUrl,
  validateProxyUrl,
  verifyOutboundUrlSafety,
} from '../src/host/thought-proxy.ts'
import { validateWallpaperMediaPath, WallpaperService } from '../src/host/wallpaper-service.ts'

const dirs: string[] = []
const rejectRaw = (reason: unknown): Promise<Response> =>
  vi.fn<() => Promise<Response>>().mockRejectedValueOnce(reason)()

function makeTmp(prefix = 'prism-cov-'): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  dirs.push(d)
  return d
}

function mockReq(opts: {
  method?: string
  url?: string
  headers?: Record<string, string>
  remoteAddress?: string
  chunks?: Array<Buffer | string>
} = {}): IncomingMessage {
  const stream = Readable.from(opts.chunks ?? [], { objectMode: true })
  const req = stream as unknown as IncomingMessage
  const mutableReq = req as unknown as {
    method: string
    url: string
    headers: Record<string, unknown>
    socket: { remoteAddress?: string }
  }
  mutableReq.method = opts.method ?? 'GET'
  mutableReq.url = opts.url ?? '/'
  mutableReq.headers = { host: '127.0.0.1:4173', ...opts.headers }
  mutableReq.socket = opts.remoteAddress !== undefined ? { remoteAddress: opts.remoteAddress } : {}
  return req
}

function mockRes(): {
  res: ServerResponse
  done: Promise<void>
  status: () => number
  text: () => string
  json: () => Record<string, unknown>
} {
  let code = 200
  const chunks: Buffer[] = []
  let resolveDone!: () => void
  const done = new Promise<void>((resolve) => { resolveDone = resolve })
  const res = new EventEmitter() as unknown as ServerResponse & {
    headersSent: boolean
    destroyed: boolean
    writeHead: (c: number) => ServerResponse
    write: (chunk: Buffer | string) => boolean
    end: (chunk?: Buffer | string) => ServerResponse
    destroy: () => ServerResponse
  }
  res.headersSent = false
  res.destroyed = false
  res.writeHead = (c) => {
    code = c
    res.headersSent = true
    return res
  }
  res.write = (c) => {
    chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)))
    return true
  }
  res.end = (c) => {
    if (c !== undefined) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)))
    res.emit('finish')
    resolveDone()
    return res
  }
  res.destroy = () => {
    res.destroyed = true
    resolveDone()
    return res
  }
  return {
    res,
    done,
    status: () => code,
    text: () => Buffer.concat(chunks).toString('utf8'),
    json: () => JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
  }
}

afterEach(() => {
  resetInlineDiffCache()
  vi.restoreAllMocks()
  while (dirs.length > 0) {
    const d = dirs.pop()
    if (d) fs.rmSync(d, { recursive: true, force: true })
  }
})

describe('Host coverage closure: path-guard, sidebar-studio, suggester, wallpaper', () => {
  it('closes remaining path-guard and SidebarStudioService branches', async () => {
    expect(hasBlockedUncOrDevicePath('file:///%2f/unc/share')).toBe(true)
    expect(isSensitivePath('/work/obsidian-prism-thought-backup.json.tmp')).toBe(true)
    expect(isSensitivePath('/work/obsidian-prism-thought.txt')).toBe(false)
    expect(isSensitivePath('/work/credentials.json')).toBe(true)
    expect(isSensitivePath('/custom/windows/system32/config/sam')).toBe(true)
    expect(isSensitivePath('C:\\blocked\\sub\\file.txt', { extraBlockedDirs: ['  ', 'C:\\blocked'] })).toBe(true)

    const origWindir = process.env.WINDIR
    try {
      process.env.WINDIR = 'D:\\CustomWinRoot'
      expect(isSensitivePath('D:\\CustomWinRoot\\note.txt')).toBe(true)
      process.env.WINDIR = ''
      expect(isSensitivePath('D:\\PlainDir\\note.txt')).toBe(false)
    } finally {
      if (origWindir === undefined) Reflect.deleteProperty(process.env, 'WINDIR')
      else process.env.WINDIR = origWindir
    }

    const d = makeTmp('prism-pg2-')
    expect(hasSymlinkInChain(d)).toBe(false)
    expect(isTrustedLoopbackRequest(mockReq({ remoteAddress: '' }))).toBe(true)
    const badHostReq = mockReq()
    ;(badHostReq.headers as Record<string, unknown>).host = 123
    expect(isTrustedLoopbackRequest(badHostReq)).toBe(false)

    expect(await readJsonBody(mockReq({ chunks: [] }))).toEqual({ ok: true, value: {} })
    expect(await readJsonBody(mockReq({ chunks: ['{"x":1}'] }))).toEqual({ ok: true, value: { x: 1 } })

    expect(validateRawCandidatePath('file:///c:/%01.txt').ok).toBe(false)
    expect(validateRawCandidatePath('file:///c:/%2e%2e/a.txt').ok).toBe(false)
    expect(validateRawCandidatePath('file:///%5C%5Cunc%5Cx').ok).toBe(false)
    expect(validateRawCandidatePath('file:///plain/posix/file.txt').ok).toBe(false)
    expect(validateRawCandidatePath('D:\\safe\\sub\\file.txt').ok).toBe(true)

    // SidebarStudioService default path & remaining actions
    const origDsh = process.env.DSH_HOME
    vi.spyOn(os, 'homedir').mockReturnValue(d)
    Reflect.deleteProperty(process.env, 'DSH_HOME')
    const studioCfg = path.join(d, '.dsh', 'ui-prism-studio.json')
    fs.mkdirSync(path.dirname(studioCfg), { recursive: true })
    fs.writeFileSync(studioCfg, JSON.stringify({
      folders: [{ id: 'f1', name: 'F1', kind: 'knowledge' }, { id: 'f2', name: 'F2', kind: 'spark' }],
      assignments: { s1: 'f1', s2: 'f2' },
      sessionMeta: { '': { pinned: true }, s1: { pinned: true } },
    }))
    try {
      const studio = new SidebarStudioService()
      expect(studio.handleAction('set-chat-kind', { chatKind: 'knowledge' })).toMatchObject({ activeChatKind: 'knowledge' })
      expect(studio.handleAction('set-chat-kind', { chatKind: 'spark' })).toMatchObject({ activeChatKind: 'spark' })
      const del = studio.handleAction('delete-folder', { folderId: 'f1' })
      expect((del.assignments as Record<string, string>).s2).toBe('f2')
    } finally {
      if (origDsh === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = origDsh
    }
  })

  it('closes PromptSuggesterService and WallpaperService remaining branches', async () => {
    const d = makeTmp('prism-sw-')
    expect(detectConversationLang([{ role: 'user', text: 'hello' }], undefined)).toBe('en')
    const longTxt = 'A'.repeat(2100)
    const trunc = sanitizeConversationTurns([
      { role: 'user', text: 123 },
      { role: 'user', text: longTxt },
      { role: 'user', text: longTxt },
      { role: 'user', text: longTxt },
      { role: 'user', text: 'x'.repeat(2000) },
      { role: 'user', text: 'short' },
    ])
    expect(trunc.length).toBeGreaterThanOrEqual(3)
    const truncSmall = sanitizeConversationTurns([
      { role: 'user', text: 'B'.repeat(2200) },
      { role: 'user', text: 'B'.repeat(2200) },
      { role: 'user', text: 'B'.repeat(2200) },
      { role: 'user', text: 'B'.repeat(590) },
      { role: 'user', text: 'too late for remaining 10 chars' },
    ])
    expect(truncSmall).toHaveLength(4)

    expect(parseSingleSuggestion('')).toBe('')
    expect(parseSingleSuggestion('`Run check`')).toBe('Run check')
    expect(parseSingleSuggestion('`Run `nested` check`')).toBe('`Run `nested` check`')
    expect(parseSingleSuggestion('x'.repeat(130))).toHaveLength(120)
    expect(parseSingleSuggestion(`a${' '.repeat(125)}b`)).toBe('')

    const origDsh = process.env.DSH_HOME
    vi.spyOn(os, 'homedir').mockReturnValue(d)
    Reflect.deleteProperty(process.env, 'DSH_HOME')
    const sugCfg = path.join(d, '.dsh', 'ui-prism-suggester.json')
    fs.mkdirSync(path.dirname(sugCfg), { recursive: true })
    fs.writeFileSync(sugCfg, JSON.stringify({ ttlMinutes: 'bad' }))
    const proxy = new ThoughtProxyService({
      configPath: path.join(d, 'tp.json'),
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        if (url.endsWith('/models')) return new Response(JSON.stringify({}), { status: 200 })
        return new Response(JSON.stringify({}), { status: 200 })
      },
    })
    proxy.saveSettings({
      upsertProfile: { id: 'p1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen' },
    })

    let sug!: PromptSuggesterService
    try {
      sug = new PromptSuggesterService({ thoughtProxy: proxy })
    } finally {
      if (origDsh === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = origDsh
    }
    sug.saveWorkbenchConfig({ ttlMinutes: 'bad', profileId: 'p1', model: 123 })
    expect(await sug.fetchModels()).toEqual({ ok: true, models: [] })
    expect(await sug.suggest({})).toMatchObject({ reason: 'empty-context' })
    expect(await sug.suggest({
      turns: [{ role: 'user', text: 'next?' }],
      model: 'custom-m',
      locale: 123,
    })).toMatchObject({ reason: 'empty-suggestion' })
    expect(await sug.handleAction('cancel', {})).toEqual({ ok: true })

    // WallpaperService coverage
    const regFile = path.join(d, 'regular.png')
    fs.writeFileSync(regFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]))
    const dirPng = path.join(d, 'dir.png')
    fs.mkdirSync(dirPng)
    expect(validateWallpaperMediaPath('\\\\unc\\share\\a.png')).toMatchObject({ ok: false, code: 'blocked-unc-or-device' })
    vi.spyOn(fs, 'lstatSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('perm denied'), { code: 'EACCES' })
    })
    expect(validateWallpaperMediaPath(regFile)).toMatchObject({ ok: false, code: 'file-unreadable' })
    expect(validateWallpaperMediaPath(dirPng)).toMatchObject({ ok: false, code: 'not-a-regular-file' })

    const cwdSpy = vi.spyOn(process, 'cwd')
    cwdSpy.mockReturnValue('C:\\Users\\x\\.ssh')
    expect(validateWallpaperMediaPath('a.png')).toMatchObject({ ok: false, code: 'blocked-sensitive-path' })
    cwdSpy.mockReturnValue('\\\\unc\\share')
    expect(validateWallpaperMediaPath('a.png')).toMatchObject({ ok: false, code: 'blocked-unc-or-device' })
    cwdSpy.mockRestore()

    vi.spyOn(fs, 'lstatSync').mockReturnValueOnce({ isSymbolicLink: () => true, isFile: () => false } as fs.Stats)
    expect(validateWallpaperMediaPath(regFile)).toMatchObject({ ok: false, code: 'symlink-not-allowed' })
    vi.restoreAllMocks()

    const wpCfg = path.join(d, '.dsh', 'ui-prism-wallpaper.json')
    fs.mkdirSync(path.dirname(wpCfg), { recursive: true })
    fs.writeFileSync(wpCfg, JSON.stringify({ enabled: true, mediaPath: 123 }))
    vi.spyOn(os, 'homedir').mockReturnValue(d)
    Reflect.deleteProperty(process.env, 'DSH_HOME')
    let wp!: WallpaperService
    try {
      wp = new WallpaperService()
    } finally {
      if (origDsh === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = origDsh
    }
    expect(wp.setConfig({ opacity: 0.4 })).toMatchObject({ ok: true, opacity: 0.4 })
    const bigPng = path.join(d, 'big.png')
    const bigBuf = Buffer.alloc(8 * 1024 * 1024 + 32)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigBuf)
    fs.writeFileSync(bigPng, bigBuf)
    wp.setConfig({ mediaPath: bigPng })
    expect(wp.getMediaBlob()).toMatchObject({ ok: false })

    // Stream cleanup both mid-stream (206) and post-end (200)
    const r206 = mockRes()
    const req206 = mockReq({ headers: { range: 'bytes=0-100' } })
    wp.handleMediaRequest(req206, r206.res)
    req206.emit('close')
    const r200 = mockRes()
    const req200 = mockReq()
    wp.handleMediaRequest(req200, r200.res)
    await r200.done
    req200.emit('close')
  })
})

describe('Host coverage closure: ThoughtProxy, InlineDiff, OmniServer', () => {
  it('closes remaining ThoughtProxyService & helper branches', async () => {
    expect(isBlockedSsrfHost('[fe80::1]')).toBe(true)
    expect(isBlockedSsrfHost('64:ff9b::10.0.0.1')).toBe(false)
    expect(isBlockedSsrfHost('64:ff9b::169.254.169.254')).toBe(true)
    expect(isBlockedSsrfHost('2002:a9fe:a9fe::1')).toBe(true)
    expect(isKeylessAllowedEndpoint('ftp://127.0.0.1')).toBe(false)
    expect(isKeylessAllowedEndpoint('http://127.0.0.1:8080')).toBe(true)
    expect(isKeylessAllowedEndpoint('mailto:a@b.com')).toBe(false)

    expect(validateOpenAiBaseUrl('localhost:11434/v1').ok).toBe(true)
    expect(validateOpenAiBaseUrl('mailto:a@b.com').ok).toBe(false)
    expect(validateOpenAiBaseUrl('http://api.example.com').ok).toBe(true)
    expect(validateOpenAiBaseUrl('https://api.example.com:8443').ok).toBe(true)
    expect(validateOpenAiBaseUrl('https://metadata.google.internal').ok).toBe(false)
    expect(validateProxyUrl('socks5://127.0.0.1:1080').ok).toBe(true)
    await expect(verifyOutboundUrlSafety('ftp://example.com')).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://example.com:22')).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://example.com', {
      dnsLookup: async () => [],
    })).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://example.com', {
      dnsLookup: async () => [{ address: '127.0.0.1' }],
    })).rejects.toThrow()
    expect(await verifyOutboundUrlSafety('https://example.com', {
      dnsLookup: async () => ['93.184.216.34'],
    })).toMatchObject({ ok: true })

    expect(() => assertAllowedMtUrl('not-a-url')).toThrow()
    expect(() => assertAllowedMtUrl('http://translate.googleapis.com')).toThrow()
    expect(() => assertAllowedMtUrl('https://translate.googleapis.com:8443')).toThrow()
    expect(() => assertAllowedMtUrl('https://u@translate.googleapis.com')).toThrow()

    const mtBad = new MachineTranslateClient({
      fetchImpl: async () => new Response(JSON.stringify([[['ok'], 'non-array']]), { status: 200 }),
    })
    expect(await mtBad.translate('hello')).toEqual({ text: 'ok', route: 'gtx' })
    const mtStr = new MachineTranslateClient({
      fetchImpl: async () => rejectRaw('str-mt'),
    })
    expect(await mtStr.diagnose()).toMatchObject({ ok: false, error: 'str-mt' })

    const d = makeTmp('prism-tp2-')
    const origDsh = process.env.DSH_HOME
    vi.spyOn(os, 'homedir').mockReturnValue(d)
    Reflect.deleteProperty(process.env, 'DSH_HOME')
    const tpCfg = path.join(d, '.dsh', 'ui-prism-thought.json')
    fs.mkdirSync(path.dirname(tpCfg), { recursive: true })
    fs.writeFileSync(tpCfg, JSON.stringify({
      profiles: [{}, { id: 'p1', name: 1, baseUrl: 2, apiKey: 3, model: 4 }],
      stylePreset: 'concise',
      customPrompt: 123,
      proxyMode: 'direct',
      proxyUrl: 456,
    }))
    let step = 0
    const tp = new ThoughtProxyService({
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        step += 1
        if (url.includes('translate.googleapis.com')) {
          return new Response(JSON.stringify([[['FB']]]), { status: 200 })
        }
        if (url.endsWith('/models')) {
          if (step === 1) return new Response(JSON.stringify({}), { status: 200 })
          return rejectRaw('str-models')
        }
        if (step === 5) {
          return new Response(JSON.stringify({ choices: [{ text: 'Plain text' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (step === 6) {
          return new Response(JSON.stringify({}), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (step === 7) {
          const enc = new TextEncoder()
          const stream = new ReadableStream<Uint8Array>({
            start(ctl) {
              ctl.enqueue(enc.encode('not-data\n'))
              ctl.enqueue(enc.encode('data: \n'))
              ctl.enqueue(enc.encode('data: {bad\n'))
              ctl.enqueue(enc.encode('data: {"choices":[{"message":{"content":"Msg"}}]}\n'))
              ctl.enqueue(enc.encode('data: [DONE]\n'))
              ctl.close()
            },
          })
          return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
        }
        return rejectRaw('ai-str-err')
      },
    })
    if (origDsh === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = origDsh

    tp.saveSettings({
      proxyUrl: '',
      activeProfileId: 'p1',
      deleteProfileId: 'other',
      upsertProfile: { id: 'p2', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3' },
    })
    tp.saveSettings({
      upsertProfile: { id: 'p2' },
    })
    expect(tp.saveSettings({ upsertProfile: { baseUrl: 'https://api.example.com' } })).toMatchObject({ ok: false })
    expect(tp.saveSettings({ deleteProfileId: 'p2' })).toMatchObject({ ok: true })
    expect(await tp.fetchModels({ baseUrl: 'http://127.0.0.1:11434/v1' })).toEqual({ ok: true, models: [] })
    expect(await tp.fetchModels({ baseUrl: 'http://127.0.0.1:11434/v1' })).toMatchObject({ ok: false, error: 'str-models' })
    expect(await tp.fetchModels({ baseUrl: '' })).toMatchObject({ ok: false })
    expect(await tp.fetchModels({ baseUrl: 'https://api.example.com' })).toMatchObject({ ok: false })

    // No profile -> machine-fallback, then custom prompt + tool summary + SSE + null body + unknown action
    expect(await tp.translate({ text: 123 })).toMatchObject({ translatedText: '' })
    expect(await tp.translate({
      text: 'Check `foo.ts`',
      mode: 'ai',
      isToolSummary: true,
    })).toMatchObject({ engine: 'machine-fallback', fallbackReason: 'no-ai-profile' })

    tp.saveSettings({
      stylePreset: 'custom',
      customPrompt: 'Custom prompt',
      upsertProfile: { id: 'ai1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm1' },
    })
    step = 4
    expect(await tp.translate({ text: 'A `b`', mode: 'ai', isToolSummary: true, noCache: true })).toMatchObject({ ok: true })
    expect(await tp.translate({ text: 'Empty json', mode: 'ai', noCache: true })).toMatchObject({ ok: true, translatedText: '' })
    expect(await tp.translate({ text: 'SSE msg', mode: 'ai', noCache: true })).toMatchObject({ ok: true, translatedText: 'Msg' })
    expect(await tp.translate({ text: 'Str err', mode: 'ai', noCache: true })).toMatchObject({
      engine: 'machine-fallback',
      fallbackReason: 'ai-str-err',
    })
    expect(await tp.handleAction('unknown', {})).toMatchObject({ ok: false })
  })

  it('closes InlineDiff git worktree, quoted/binary/hint-focus, and OmniServer sandbox/RPC branches', async () => {
    const d = makeTmp('prism-id-om-')

    // Worktree .git file + commondir + unsafe config on commonGitDir
    const wtRoot = path.join(d, 'wt-repo')
    const realGitDir = path.join(d, 'wt-git')
    const realCommon = path.join(d, 'wt-common')
    fs.mkdirSync(wtRoot, { recursive: true })
    fs.mkdirSync(realGitDir, { recursive: true })
    fs.mkdirSync(realCommon, { recursive: true })
    fs.writeFileSync(path.join(wtRoot, '.git'), `gitdir: ${realGitDir}\n`, 'utf8')
    fs.writeFileSync(path.join(realGitDir, 'commondir'), `${realCommon}\n`, 'utf8')
    fs.writeFileSync(path.join(realGitDir, 'index'), 'idx', 'utf8')
    fs.writeFileSync(path.join(realCommon, 'config'), '[filter "lfs"]\n\tsmudge = git-lfs\n', 'utf8')
    expect(hasUnsafeGitConfig(realGitDir, realCommon)).toBe(true)

    // Worktree file snapshot when unsafe git config skips subprocesses -> snapshot fallback
    const wtFile = path.join(wtRoot, 'hello.ts')
    fs.writeFileSync(wtFile, 'const x = 1\n', 'utf8')
    const wtSnap = await readSafeInlineDiff(wtFile, { maxDiffLines: -5, hints: { additions: 1 }, noCache: true })
    expect(wtSnap).toMatchObject({ ok: true, mode: 'new-file' })

    // Invalid commondir & symlink .git config & junction to .env fail-closed
    fs.writeFileSync(path.join(realGitDir, 'commondir'), '   ', 'utf8')
    expect(await readSafeInlineDiff(wtFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.writeFileSync(path.join(realGitDir, 'commondir'), path.join(d, 'missing-common'), 'utf8')
    expect(await readSafeInlineDiff(wtFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.writeFileSync(path.join(realGitDir, 'commondir'), '\\\\unc\\share', 'utf8')
    expect(await readSafeInlineDiff(wtFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })

    const plainGit = path.join(d, 'plain-git')
    fs.mkdirSync(path.join(plainGit, '.git'), { recursive: true })
    const secretDir = path.join(d, 'secrets')
    fs.mkdirSync(secretDir, { recursive: true })
    fs.writeFileSync(path.join(secretDir, 'a.txt'), 'secret', 'utf8')
    fs.symlinkSync(secretDir, path.join(plainGit, '.env-link'), 'junction')
    const envTargetDir = path.join(d, '.ssh')
    fs.mkdirSync(envTargetDir, { recursive: true })
    fs.writeFileSync(path.join(envTargetDir, 'key.txt'), 'k', 'utf8')
    fs.symlinkSync(envTargetDir, path.join(plainGit, 'safe-link'), 'junction')
    expect(await readSafeInlineDiff(path.join(plainGit, 'safe-link', 'key.txt'))).toMatchObject({ error: 'blocked_sensitive' })

    // Mocked git subprocess pipeline: diff HEAD -> diff --cached -> log -n 1 -p -> snapshot + untracked
    const okFile = path.join(plainGit, 'src.ts')
    fs.writeFileSync(okFile, 'line1\nline2\n', 'utf8')
    const resCached = await readSafeInlineDiff(okFile, {
      noCache: true,
      execGit: async (args) => {
        if (args.includes('HEAD')) return { ok: false, code: '128', stdout: '' }
        if (args.includes('--cached')) {
          return {
            ok: false,
            code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
            stdout: 'diff --git a/src.ts b/src.ts\n--- a/src.ts\n+++ b/src.ts\n@@ -1 +1 @@\n-a\n+b\n',
          }
        }
        return { ok: true, code: null, stdout: '' }
      },
    })
    expect(resCached).toMatchObject({ ok: true, mode: 'git-diff', truncated: true })

    const resLog = await readSafeInlineDiff(okFile, {
      noCache: true,
      hints: { deletions: 1 },
      execGit: async (args) => {
        if (args.includes('log')) {
          return { ok: true, code: null, stdout: 'GIT binary patch\n' }
        }
        return { ok: true, code: null, stdout: '' }
      },
    })
    expect(resLog).toMatchObject({ ok: true, mode: 'binary' })

    const resUntracked = await readSafeInlineDiff(okFile, {
      noCache: true,
      execGit: async (args) => {
        if (args.includes('status')) return { ok: true, code: null, stdout: '?? src.ts\n' }
        return { ok: true, code: null, stdout: '' }
      },
    })
    expect(resUntracked).toMatchObject({ ok: true, mode: 'new-file' })

    // parseInlineUnifiedDiff quoted/escaped/rename/binary/hint-focus
    expect(parseInlineUnifiedDiff('diff --git   \n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git "a/q\\n\\t.ts" "b/q\\n\\t.ts"\n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff(
      'diff --git "a/q\\"\\\\\\z\\344\\270\\255.ts" "b/q\\"\\\\\\z\\344\\270\\255.ts"\n'
      + 'rename from q.ts\nrename to q2.ts\n--- a/q.ts\n+++ b/q2.ts\n@@ -1 +1 @@\n-old\n+new\n',
    )).toMatchObject({ blocked: false, additions: 1, deletions: 1 })
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\n--- a/.env\n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\nrename to .env\n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.bin b/a.bin\nBinary files a/.env and b/a.bin differ\n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff(
      'diff --git a/x.ts b/x.ts\n'
      + '@@ -1,3 +1,3 @@\n+a1\n+a2\n+a3\n'
      + '@@ -10,5 +10,5 @@\n+b1\n+b2\n-d1\n+b3\n+b4\n'
      + '@@ -30,3 +30,3 @@\n+c1\n+c2\n',
      { maxLines: 9, hints: { additions: 1, deletions: 0 } },
    )).toMatchObject({ blocked: false, truncated: true })
    expect(parseInlineUnifiedDiff(
      'diff --git a/x.ts b/x.ts\n'
      + '@@ -1,5 +1,5 @@\n+a1\n+a2\n+a3\n+a4\n+a5\n'
      + '@@ -10,4 +10,4 @@\n-d1\n-d2\n+b1\n+b2\n',
      { maxLines: 6, hints: { additions: 1, deletions: 2 } },
    )).toMatchObject({ focusedByHint: true })

    // OmniServer path parsing, UTF-8 trim, ranges, sandbox mounts LRU, junction escape, openExternal
    expect(parseRawOmniPathInput('   ').cleanPath).toBe('')
    expect(parseRawOmniPathInput(`"${okFile}(10,5)"`).col).toBe(5)
    expect(parseRawOmniPathInput(`${okFile}:10-20`).lineEnd).toBe(20)
    expect(parseRawOmniPathInput(`${okFile}:10:5`).col).toBe(5)
    expect(parseRawOmniPathInput('file:///%E0%A4%A').cleanPath).toBe('')
    expect(parseRawOmniPathInput('ok.ts', `file:///${d.replaceAll('\\', '/')}`).relPath).toBe('ok.ts')
    expect(trimIncompleteUtf8Tail(Buffer.from([0x61, 0x62]))).toBe(2)
    expect(trimIncompleteUtf8Tail(Buffer.from([0x61, 0x62, 0x63, 0xe4]))).toBe(3)
    expect(trimIncompleteUtf8Tail(Buffer.from([0x61, 0x62, 0x63, 0xff]))).toBe(4)
    expect(trimIncompleteUtf8Tail(Buffer.from([0x80, 0x80, 0x80, 0x80]))).toBe(4)
    expect(parseHttpByteRange('bytes=0-1', 0)).toEqual({ unsatisfiable: true })
    expect(parseHttpByteRange('bytes=-', 10)).toEqual({ unsatisfiable: true })
    expect(parseHttpByteRange('bytes=-0', 10)).toEqual({ unsatisfiable: true })
    expect(parseHttpByteRange('bytes=-4', 10)).toEqual({ start: 6, end: 9, length: 4 })

    const omni = new OmniHostController({
      token: 'master-tok',
      sandboxTtlMs: 5000,
      execHooks: {
        revealInFolder: async () => undefined,
        openExternal: async () => undefined,
      },
    })
    // Register 17 sandbox mounts to cover OMNI_MAX_SANDBOX_MOUNTS eviction
    let lastSbUrl = ''
    for (let i = 0; i < 17; i += 1) {
      const mDir = path.join(d, `sb-${String(i)}`)
      fs.mkdirSync(mDir, { recursive: true })
      const hf = path.join(mDir, 'index.html')
      fs.writeFileSync(hf, '<h1>x</h1>', 'utf8')
      const rInit = mockRes()
      await omni.handleHttpRequest(
        mockReq({ headers: { 'x-prism-token': omni.token } }),
        rInit.res,
        '/sandbox-init',
        new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(hf)}`),
      )
      lastSbUrl = (rInit.json() as { sandboxUrl: string }).sandboxUrl
    }
    const [sbTok, sbId] = lastSbUrl.slice('/prism-api/omni/sandbox/'.length).split('/')
    const lastDir = path.join(d, 'sb-16')
    const outsideDir = path.join(d, 'outside')
    fs.mkdirSync(outsideDir, { recursive: true })
    fs.writeFileSync(path.join(outsideDir, 'escape.txt'), 'nope', 'utf8')
    fs.symlinkSync(outsideDir, path.join(lastDir, 'esc-link'), 'junction')

    for (const [sub, expected] of [
      ['/sandbox/bad/nothex/a.html', 404],
      [`/sandbox/${omni.token}/${sbId}/index.html`, 401],
      [`/sandbox/${sbTok}/${sbId}/../secret.txt`, 403],
      [`/sandbox/${sbTok}/${sbId}/`, 404],
      [`/sandbox/${sbTok}/${sbId}/esc-link/escape.txt`, 403],
      [`/sandbox/${sbTok}/${sbId}/missing.txt`, 404],
    ] as const) {
      const rr = mockRes()
      await omni.handleHttpRequest(mockReq(), rr.res, sub, new URL('http://127.0.0.1/sandbox'))
      expect(rr.status()).toBe(expected)
    }

    const rOpts = mockRes()
    await omni.handleHttpRequest(mockReq({ method: 'OPTIONS' }), rOpts.res, '/health', new URL('http://127.0.0.1/health'))
    expect(rOpts.status()).toBe(204)
    const r404 = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { 'x-prism-token': omni.token } }),
      r404.res,
      '/unknown-route',
      new URL('http://127.0.0.1/unknown-route'),
    )
    expect(r404.status()).toBe(404)

    expect(await omni.handleRpcAction('resolvePath', { path: path.join(plainGit, 'safe-link', 'key.txt') })).toMatchObject({ ok: true })
    expect(await omni.handleRpcAction('openExternal', { target: 'javascript:alert(1)' })).toMatchObject({ blocked: true })
    const exePath = path.join(d, 'run.exe')
    fs.writeFileSync(exePath, 'MZ', 'utf8')
    expect(await omni.handleRpcAction('openExternal', { target: exePath })).toMatchObject({ blocked: true })
  })
})
