import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hasUnsafeGitConfig,
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/theme/host/inline-diff.ts'
import {
  OmniHostController,
  parseHttpByteRange,
  parseRawOmniPathInput,
} from '../src/theme/host/omni-server.ts'
import { assertNoSymlink, hasBlockedUncOrDevicePath, hasSymlinkInChain } from '../src/theme/host/path-guard.ts'
import { PromptSuggesterService } from '../src/theme/host/suggester-service.ts'
import {
  assertAllowedMtUrl,
  buildNoThinkingParams,
  fetchNoRedirect,
  isBlockedSsrfHost,
  isExplicitLoopbackHost,
  isKeylessAllowedEndpoint,
  isPrivateOrReservedIp,
  MachineTranslateClient,
  parseIpv6Hextets,
  redactWithKeys,
  splitOversizedThought,
  ThoughtProxyService,
  validateOpenAiBaseUrl,
  validateProxyUrl,
  verifyOutboundUrlSafety,
} from '../src/theme/host/thought-proxy.ts'

const dirs: string[] = []

function makeTmp(prefix = 'prism-edge-'): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  dirs.push(d)
  return d
}

function mockReq(opts: {
  method?: string
  url?: string
  headers?: Record<string, string>
  body?: string
} = {}): IncomingMessage {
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
  mutableReq.socket = { remoteAddress: '127.0.0.1' }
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
  while (dirs.length > 0) {
    const d = dirs.pop()
    if (d) fs.rmSync(d, { recursive: true, force: true })
  }
})

describe('Edge coverage: path-guard symlink & ThoughtProxy IPv6/SSRF/fallback/concurrency', () => {
  it('covers assertNoSymlink non-regular/dir errors and UNC decode branches', () => {
    const d = makeTmp('prism-pg-edge-')
    const f = path.join(d, 'reg.txt')
    fs.writeFileSync(f, 'x', 'utf8')
    expect(() => assertNoSymlink(f, { expectDir: true })).toThrow()
    expect(() => assertNoSymlink(d, { expectDir: false })).toThrow()
    expect(hasSymlinkInChain(f, d)).toBe(false)
    expect(hasBlockedUncOrDevicePath('')).toBe(false)
    expect(hasBlockedUncOrDevicePath('file://evil/share')).toBe(true)
    expect(hasBlockedUncOrDevicePath('file:///%E0%A4%A')).toBe(true)
    expect(hasBlockedUncOrDevicePath('file:///C:/ok/a.txt')).toBe(false)
    expect(hasBlockedUncOrDevicePath('/globalroot/x')).toBe(true)
    expect(hasBlockedUncOrDevicePath('/??/C:/secret')).toBe(true)
    expect(hasBlockedUncOrDevicePath('/Device/Mup/share')).toBe(true)
    // Junction symlink in chain detection
    const jLink = path.join(d, 'junc-dir')
    const jReal = path.join(d, 'real-dir')
    fs.mkdirSync(jReal, { recursive: true })
    fs.symlinkSync(jReal, jLink, 'junction')
    expect(hasSymlinkInChain(path.join(jLink, 'sub.txt'), d)).toBe(true)
    expect(() => assertNoSymlink(path.join(jLink, 'sub.txt'))).toThrow()

    expect(isExplicitLoopbackHost('')).toBe(false)
    expect(isExplicitLoopbackHost('::1')).toBe(true)
    expect(isExplicitLoopbackHost('bad:host')).toBe(false)
    expect(isExplicitLoopbackHost('sub.localhost')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:0:10.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('::10.0.0.1')).toBe(true)
  })

  it('covers ThoughtProxy IPv6, SSRF, DNS rebinding, params, split, concurrency, and machine fallback', async () => {
    expect(parseIpv6Hextets('::1%eth0')).toHaveLength(8)
    expect(parseIpv6Hextets('no-colons')).toBeNull()
    expect(parseIpv6Hextets('::ffff:999.1.1.1')).toBeNull()
    expect(parseIpv6Hextets('::ffff:1.2.3.4')).toHaveLength(8)
    expect(parseIpv6Hextets('1:2:3:4:5:6:7:8:9')).toBeNull()
    expect(parseIpv6Hextets('1:2:3:4:5:6:7:8::')).toBeNull()
    expect(parseIpv6Hextets('1:2:3:4')).toBeNull()
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true)
    expect(isPrivateOrReservedIp('224.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false)
    expect(isPrivateOrReservedIp('2001:4860:4860::8888')).toBe(false)
    expect(isPrivateOrReservedIp('::1')).toBe(true)
    expect(isPrivateOrReservedIp('bad-ip')).toBe(true)

    expect(isBlockedSsrfHost('0.0.0.0')).toBe(true)
    expect(isBlockedSsrfHost('metadata.goog')).toBe(true)
    expect(isBlockedSsrfHost('::')).toBe(true)
    expect(isBlockedSsrfHost('fd00:ec2::254')).toBe(true)
    expect(isBlockedSsrfHost('::ffff:169.254.169.254')).toBe(true)
    expect(isBlockedSsrfHost('bad:ipv6')).toBe(true)

    expect(isKeylessAllowedEndpoint('http://10.0.0.1:8000')).toBe(true)
    expect(isKeylessAllowedEndpoint('http://172.16.0.1:8000')).toBe(true)
    expect(isKeylessAllowedEndpoint('http://[fe80::1]:8000')).toBe(false)
    expect(isKeylessAllowedEndpoint('http://[fd12::1]:8000')).toBe(true)
    expect(isKeylessAllowedEndpoint('http://box.local:8000')).toBe(true)
    expect(isKeylessAllowedEndpoint('my-box:8000')).toBe(true)
    expect(isKeylessAllowedEndpoint('http://[::1]:22')).toBe(false)
    expect(isKeylessAllowedEndpoint('http://[::invalid')).toBe(false)

    expect(validateOpenAiBaseUrl('not valid url space').ok).toBe(false)
    expect(validateOpenAiBaseUrl('https://user:pass@api.example.com').ok).toBe(false)
    expect(validateProxyUrl('bad-url').ok).toBe(false)
    expect(validateProxyUrl('https://169.254.169.254').ok).toBe(false)
    expect(redactWithKeys('secret=abcdef12', ['  ', 'abcdef12'])).not.toContain('abcdef12')

    expect(buildNoThinkingParams('')).toBeNull()
    expect(buildNoThinkingParams('qwen3-8b', 'http://127.0.0.1:11434/v1')).toMatchObject({ reasoning_effort: 'none' })
    expect(buildNoThinkingParams('deepseek-chat')).toMatchObject({ thinking: { type: 'disabled' } })
    expect(buildNoThinkingParams('gpt-5')).toMatchObject({ reasoning_effort: 'low' })
    expect(buildNoThinkingParams('llama3')).toBeNull()

    expect(splitOversizedThought('   ')).toEqual([])
    expect(splitOversizedThought('hello', 100)).toEqual(['hello'])
    expect(splitOversizedThought(`${'a'.repeat(15)}\n${'b'.repeat(20)}`, 22, 3).length).toBe(2)

    expect(() => assertAllowedMtUrl('not-url')).toThrow()
    expect(() => assertAllowedMtUrl('https://evil.com/x')).toThrow()
    await expect(verifyOutboundUrlSafety('ftp://a.com')).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://a.com:22')).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://metadata.goog')).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://127.0.0.1')).resolves.toMatchObject({ loopback: true })
    await expect(verifyOutboundUrlSafety('https://10.0.0.1')).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://8.8.8.8')).resolves.toMatchObject({ host: '8.8.8.8' })
    await expect(verifyOutboundUrlSafety('https://example.com', { skipDnsLookup: true })).resolves.toMatchObject({ host: 'example.com' })
    await expect(verifyOutboundUrlSafety('https://example.com', { dnsLookup: async () => [] })).rejects.toThrow()
    await expect(verifyOutboundUrlSafety('https://example.com', { dnsLookup: async () => ['93.184.216.34'] })).resolves.toMatchObject({
      resolvedAddresses: ['93.184.216.34'],
    })

    await expect(fetchNoRedirect(async () => new Response('', { status: 302 }), 'https://example.com')).rejects.toThrow()

    const mtOk = new MachineTranslateClient({
      fetchImpl: async () => new Response(JSON.stringify([[['你好']]]), { status: 200 }),
    })
    expect(await mtOk.diagnose()).toMatchObject({ ok: true, target: 'gtx' })

    const d = makeTmp('prism-tp-edge-')
    const cfg = path.join(d, 'tp.json')
    fs.writeFileSync(cfg, JSON.stringify({
      activeProfileId: 'p1',
      profiles: [{ id: 'p1', name: 'P1', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'sk-xyz12345', model: 'm1' }],
      stylePreset: 'concise',
      proxyMode: 'direct',
    }), 'utf8')

    let failAi = false
    let failMt = false
    const tp = new ThoughtProxyService({
      configPath: cfg,
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        if (url.includes('googleapis.com')) {
          if (failMt) throw new Error('mt down')
          return new Response(JSON.stringify([[['译文']]]), { status: 200 })
        }
        if (url.endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'm1' }, { id: '' }] }), { status: 200 })
        }
        if (failAi) return new Response('ai fail', { status: 502 })
        return new Response(JSON.stringify({ choices: [{ text: 'JSON fallback' }] }), { status: 200 })
      },
    })

    expect(await tp.handleAction('diagnose', { profileId: 'p1' })).toMatchObject({ ok: true })
    expect(await tp.handleAction('test-connection', { profileId: 'p1' })).toMatchObject({ ok: true })
    expect(await tp.handleAction('translate', { text: '   ', mode: 'ai' })).toMatchObject({ translatedText: '' })
    expect(await tp.handleAction('translate', { text: 'Hi', mode: 'machine', targetLang: 'zh-CN' })).toMatchObject({ engine: 'machine' })
    expect(await tp.handleAction('translate', { text: 'Hi', mode: 'machine', targetLang: 'zh-CN' })).toMatchObject({ cached: true })

    // Concurrency queue (>3 simultaneous) + AI non-SSE JSON + AI fail -> MT fallback -> both fail
    const jobs = Array.from({ length: 5 }, (_, i) => tp.handleAction('translate', {
      text: `Parallel ${i}`,
      mode: 'ai',
      noCache: true,
    }))
    const results = await Promise.all(jobs)
    expect(results.every(r => r.ok === true)).toBe(true)

    failAi = true
    expect(await tp.handleAction('translate', { text: 'Fallback', mode: 'ai', isToolSummary: true, noCache: true })).toMatchObject({
      ok: true,
      engine: 'machine-fallback',
    })
    failMt = true
    expect(await tp.handleAction('translate', { text: 'FailBoth', mode: 'ai', noCache: true })).toMatchObject({ ok: false })
    expect(await tp.handleAction('translate', { text: 'FailMt', mode: 'machine', noCache: true })).toMatchObject({ ok: false })

    // No usable AI profile falls back to MT then error
    tp.saveSettings({ deleteProfileId: 'p1' })
    expect(await tp.handleAction('diagnose')).toMatchObject({ ok: false })
    expect(await tp.handleAction('translate', { text: 'NoProf', mode: 'ai', noCache: true })).toMatchObject({ ok: false })
    expect(await tp.handleAction('clear-cache')).toMatchObject({ ok: true })

    // Exercise profile update preserving fields, >16 cap, remote missing key on fetchModels, and AI HTTP error -> MT fallback
    for (let i = 0; i < 18; i += 1) {
      tp.saveSettings({ upsertProfile: { id: `cap-${i}`, baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'm' } })
    }
    expect(tp.getInternalProfiles().length).toBe(16)
    expect(tp.saveSettings({ upsertProfile: { id: 'cap-0', name: 'Updated' } })).toMatchObject({ ok: true })
    expect(await tp.handleAction('fetch-models', { baseUrl: 'https://api.deepseek.com/v1', apiKey: '' })).toMatchObject({
      ok: false,
    })
    const tpErrModel = new ThoughtProxyService({
      configPath: path.join(d, 'tp-em.json'),
      allowPrivateIp: true,
      fetchImpl: async () => { throw new Error('connect refused') },
    })
    expect(await tpErrModel.handleAction('fetch-models', { baseUrl: 'http://127.0.0.1:11434/v1' })).toMatchObject({
      ok: false,
    })
  })

  it('covers PromptSuggesterService abort cancel and remote-key guards', async () => {
    const d = makeTmp('prism-sug-edge-')
    const cfg = path.join(d, 'sug.json')
    fs.writeFileSync(cfg, JSON.stringify({
      enabled: true,
      ttlMinutes: 10,
      activeProfileId: 'p-rem',
      modelsByProfile: { 'p-rem': 'deepseek-chat', empty: '   ' },
    }), 'utf8')

    const tp = new ThoughtProxyService({
      configPath: path.join(d, 'tp.json'),
      allowPrivateIp: true,
      dnsLookup: async () => ['93.184.216.34'],
      fetchImpl: async (_url, init) => new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => { rej(new DOMException('Aborted', 'AbortError')) })
      }),
    })
    tp.saveSettings({
      upsertProfile: { id: 'p-rem', name: 'Remote', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-123456', model: 'deepseek-chat' },
    })

    const sug = new PromptSuggesterService({ configPath: cfg, thoughtProxy: tp })
    const inflightPromise = sug.handleAction('suggest', {
      requestId: 'req-slow',
      turns: [{ role: 'user', text: 'Next?' }],
      locale: 'fr-FR',
    })
    await new Promise(r => setTimeout(r, 15))
    sug.cancelRequest('req-slow')
    expect(await inflightPromise).toMatchObject({ cancelled: true })

    expect(sug.saveWorkbenchConfig({ profileId: 'p-rem', model: '' })).toMatchObject({ ok: true })
    expect(sug.getPublicState().activeProfileId).toBe('p-rem')

    // Cover remaining suggester branches: blank turns, SELF_NARRATION_RE, missing key, error, cancel all
    const { detectConversationLang, parseSingleSuggestion, sanitizeConversationTurns } = await import('../src/theme/host/suggester-service.ts')
    expect(detectConversationLang([{ role: 'user', text: '   ' }], '')).toBe('en')
    expect(sanitizeConversationTurns([{ role: 'user', text: '   ' }, { role: 'user', text: 'Valid' }])).toHaveLength(1)
    expect(parseSingleSuggestion('I will go check that now')).toBe('')

    const tpErr = new ThoughtProxyService({
      configPath: path.join(d, 'tp-err.json'),
      allowPrivateIp: true,
      dnsLookup: async () => ['93.184.216.34'],
      fetchImpl: async () => new Response('bad upstream', { status: 502 }),
    })
    tpErr.saveSettings({
      upsertProfile: { id: 'p-loc', name: 'Local', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'm1' },
    })
    const sugErr = new PromptSuggesterService({ configPath: path.join(d, 'sug-err.json'), thoughtProxy: tpErr })
    expect(await sugErr.handleAction('fetch-models', { profileId: 'p-loc' })).toMatchObject({ ok: false })
    expect(await sugErr.handleAction('suggest', { turns: [{ role: 'user', text: 'Hello' }], profileId: 'p-loc' })).toMatchObject({
      reason: 'upstream-error',
    })

    // Remote profile with manually cleared apiKey on disk -> missing-api-key
    const remCfg = path.join(d, 'tp-nokey.json')
    fs.writeFileSync(remCfg, JSON.stringify({
      activeProfileId: 'p-nk',
      profiles: [{ id: 'p-nk', name: 'NK', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'm1' }],
    }), 'utf8')
    const tpNk = new ThoughtProxyService({ configPath: remCfg })
    const sugNk = new PromptSuggesterService({ configPath: path.join(d, 'sug-nk.json'), thoughtProxy: tpNk })
    expect(await sugNk.handleAction('suggest', { turns: [{ role: 'user', text: 'Hi' }] })).toMatchObject({
      reason: 'missing-api-key',
    })
    expect(sugNk.cancelRequest()).toMatchObject({ ok: true })
  })
})

describe('Edge coverage: InlineDiff & OmniHostController', () => {
  it('covers InlineDiff git worktree pointer, commondir, semaphore queueing, execGit fallbacks, and diff parser', async () => {
    const d = makeTmp('prism-wt-')
    const realGitDir = path.join(d, 'actual-git')
    const commonDir = path.join(d, 'actual-common')
    fs.mkdirSync(realGitDir, { recursive: true })
    fs.mkdirSync(commonDir, { recursive: true })
    fs.writeFileSync(path.join(realGitDir, 'commondir'), '../actual-common\n', 'utf8')
    fs.writeFileSync(path.join(commonDir, 'config'), '[core]\n\tfsmonitor = true\n', 'utf8')
    expect(hasUnsafeGitConfig(realGitDir, commonDir)).toBe(true)

    const cleanCommon = path.join(d, 'clean-common')
    fs.mkdirSync(cleanCommon, { recursive: true })
    fs.writeFileSync(path.join(realGitDir, 'commondir'), '../clean-common\n', 'utf8')
    expect(hasUnsafeGitConfig(realGitDir, cleanCommon)).toBe(false)

    const wt = path.join(d, 'worktree')
    fs.mkdirSync(wt, { recursive: true })
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${realGitDir}\n`, 'utf8')
    const wtFile = path.join(wt, 'app.ts')
    fs.writeFileSync(wtFile, 'line1\nline2\n', 'utf8')

    let execStep = 0
    const resUntracked = await readSafeInlineDiff(wtFile, {
      noCache: true,
      execGit: async (args) => {
        execStep += 1
        if (args.includes('HEAD')) return { ok: true, code: null, stdout: '' }
        if (args.includes('--cached')) return { ok: true, code: null, stdout: '' }
        if (args.includes('-n')) return { ok: true, code: null, stdout: '' }
        return { ok: true, code: null, stdout: '?? app.ts\n' }
      },
    })
    expect(resUntracked).toMatchObject({ ok: true, mode: 'new-file' })
    expect(execStep).toBeGreaterThan(0)

    // Semaphore >3 concurrent requests + cached diff + diff --cached + log -n 1 fallback
    const cachedRes = await readSafeInlineDiff(wtFile, {
      execGit: async () => ({
        ok: true,
        code: null,
        stdout: 'diff --git a/app.ts b/app.ts\n@@ -1,1 +1,2 @@\n line1\n+line2\n',
      }),
    })
    expect(cachedRes).toMatchObject({ ok: true, mode: 'git-diff' })
    expect(await readSafeInlineDiff(wtFile)).toMatchObject({ ok: true, mode: 'git-diff' })

    const files = Array.from({ length: 5 }, (_, i) => {
      const p = path.join(wt, `f${i}.ts`)
      fs.writeFileSync(p, `export const v = ${i}\n`, 'utf8')
      return p
    })
    const conc = await Promise.all(files.map(f => readSafeInlineDiff(f, {
      noCache: true,
      execGit: async () => ({
        ok: true,
        code: null,
        stdout: 'diff --git a/f.ts b/f.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n',
      }),
    })))
    expect(conc.every(r => r.ok)).toBe(true)

    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\nGIT binary patch').isBinary).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\n--- a/.env').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\nBinary files a/.env and b/a.ts differ').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\n@@ -1,1 +1,1 @@\n+line', { maxLines: 1, maxLineChars: 2 }).truncated).toBe(true)

    // Cover diff --cached / log -n 1 fallback + bad .git pointer / blocked & binary git probe + 49-entry LRU eviction + concurrent dedupe
    const cachedFile = path.join(wt, 'cached.ts')
    fs.writeFileSync(cachedFile, 'const c = 1\n', 'utf8')
    expect(await readSafeInlineDiff(cachedFile, {
      noCache: true,
      execGit: async (args) => {
        if (args.includes('HEAD')) return { ok: false, code: '128', stdout: '' }
        if (args.includes('--cached')) return { ok: true, code: null, stdout: 'diff --git a/cached.ts b/cached.ts\n@@ -1 +1 @@\n-x\n+y\n' }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, mode: 'git-diff' })

    const logFile = path.join(wt, 'logged.ts')
    fs.writeFileSync(logFile, 'const l = 1\n', 'utf8')
    expect(await readSafeInlineDiff(logFile, {
      noCache: true,
      hints: { additions: 1, deletions: 1 },
      execGit: async (args) => {
        if (args.includes('-n')) {
          return {
            ok: false,
            code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
            stdout: 'diff --git a/logged.ts b/logged.ts\n@@ -1 +1 @@\n-a\n+b\n',
          }
        }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, mode: 'git-diff', truncated: true })

    expect(await readSafeInlineDiff(logFile, {
      noCache: true,
      execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/.env b/.env\n+X=1\n' }),
    })).toMatchObject({ ok: false, reason: 'blocked' })
    expect(await readSafeInlineDiff(logFile, {
      noCache: true,
      execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/x.bin b/x.bin\nGIT binary patch\n' }),
    })).toMatchObject({ ok: true, mode: 'binary' })

    // Concurrent single-flight dedupe + 49-entry LRU eviction
    const dedupePair = await Promise.all([
      readSafeInlineDiff(logFile, { execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/logged.ts b/logged.ts\n@@ -1 +1 @@\n+1\n' }) }),
      readSafeInlineDiff(logFile, { execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/logged.ts b/logged.ts\n@@ -1 +1 @@\n+1\n' }) }),
    ])
    expect(dedupePair[0]?.ok).toBe(true)
    for (let i = 0; i < 49; i += 1) {
      const fp = path.join(wt, `lru-${i}.ts`)
      fs.writeFileSync(fp, '1\n', 'utf8')
      await readSafeInlineDiff(fp, { execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/x.ts b/x.ts\n@@ -1 +1 @@\n+1\n' }) })
    }

    // Bad .git pointer file fails closed
    const badWt = path.join(d, 'bad-wt')
    fs.mkdirSync(badWt, { recursive: true })
    fs.writeFileSync(path.join(badWt, '.git'), 'invalid pointer', 'utf8')
    const badWtFile = path.join(badWt, 'a.ts')
    fs.writeFileSync(badWtFile, '1', 'utf8')
    expect(await readSafeInlineDiff(badWtFile)).toMatchObject({ ok: false })
  })

  it('covers OmniHostController all error/edge routes, UTF-8 slice trim, expired sandbox, and RPC actions', async () => {
    expect(parseHttpByteRange('bad', 10)).toBeNull()
    expect(parseHttpByteRange('bytes=20-30', 10)).toMatchObject({ unsatisfiable: true })
    expect(parseRawOmniPathInput('file:///C:/repo/a.ts').cleanPath).toContain('a.ts')
    expect(parseRawOmniPathInput('app.ts:12:4', '/repo')).toMatchObject({ lineStart: 12, col: 4 })

    const d = makeTmp('prism-omni-edge-')
    const utf8File = path.join(d, 'utf8.txt')
    // 4-byte emoji split across 6-byte boundary triggers trimIncompleteUtf8Tail
    fs.writeFileSync(utf8File, `abc${'\u{1F600}'.repeat(4)}`, 'utf8')
    const binFile = path.join(d, 'bin.dat')
    fs.writeFileSync(binFile, Buffer.from([0x41, 0x00, 0x42]))
    const htmlFile = path.join(d, 'p.html')
    fs.writeFileSync(htmlFile, '<p>ok</p>', 'utf8')
    const emptyFile = path.join(d, 'empty.txt')
    fs.writeFileSync(emptyFile, '', 'utf8')

    let fakeNow = 1_000
    const omni = new OmniHostController({
      token: 'e'.repeat(64),
      now: () => fakeNow,
      sandboxTtlMs: 500,
      execHooks: {
        revealInFolder: async () => undefined,
        openExternal: async () => undefined,
      },
    })

    // HTTP method/route checks
    const hdr = { 'x-prism-token': 'e'.repeat(64) }
    for (const [method, sub, u] of [
      ['GET', '/rpc', '/rpc'],
      ['POST', '/meta', '/meta'],
      ['GET', '/unknown', '/unknown'],
    ] as const) {
      const r = mockRes()
      await omni.handleHttpRequest(mockReq({ method, headers: hdr }), r.res, sub, new URL(`http://127.0.0.1${u}`))
      expect([404, 405]).toContain(r.status())
    }

    const rBadJsonRpc = mockRes()
    await omni.handleHttpRequest(
      mockReq({ method: 'POST', headers: hdr, body: '{bad' }),
      rBadJsonRpc.res,
      '/rpc',
      new URL('http://127.0.0.1/rpc'),
    )
    expect(rBadJsonRpc.status()).toBe(400)

    const rBinMeta = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      rBinMeta.res,
      '/meta',
      new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(binFile)}`),
    )
    expect(rBinMeta.json()).toMatchObject({ ok: true, isBinary: true })

    const rMissingMeta = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      rMissingMeta.res,
      '/meta',
      new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(path.join(d, 'nope.txt'))}`),
    )
    expect(rMissingMeta.status()).toBe(404)

    // Stream 416, 0-byte, HEAD, .html non-sandbox CSP
    const r416 = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: { ...hdr, range: 'bytes=999-1000' } }),
      r416.res,
      '/stream',
      new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(utf8File)}`),
    )
    expect(r416.status()).toBe(416)

    const rHead206 = mockRes()
    await omni.handleHttpRequest(
      mockReq({ method: 'HEAD', headers: { ...hdr, range: 'bytes=0-1' } }),
      rHead206.res,
      '/stream',
      new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(utf8File)}`),
    )
    expect(rHead206.status()).toBe(206)

    const rEmptyStream = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      rEmptyStream.res,
      '/stream',
      new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(emptyFile)}`),
    )
    expect(rEmptyStream.status()).toBe(200)

    const rHtmlDirect = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      rHtmlDirect.res,
      '/stream',
      new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(htmlFile)}`),
    )
    await rHtmlDirect.done
    expect(rHtmlDirect.status()).toBe(200)

    // Sandbox routes + expiry
    const sbInit = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      sbInit.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(htmlFile)}`),
    )
    const sbUrl = (sbInit.json() as { sandboxUrl: string }).sandboxUrl
    const sbSub = sbUrl.slice('/prism-api/omni'.length)
    const [sbTok, mountId] = sbSub.slice('/sandbox/'.length).split('/')

    for (const [method, sPath, expStatus] of [
      ['POST', sbSub, 405],
      ['GET', '/sandbox/a/b', 404],
      ['GET', `/sandbox/${sbTok}/nothex/p.html`, 404],
      ['GET', `/sandbox/badtok/${mountId}/p.html`, 401],
      ['GET', `/sandbox/${sbTok}/${mountId}/missing.html`, 404],
    ] as const) {
      const rr = mockRes()
      await omni.handleHttpRequest(mockReq({ method }), rr.res, sPath, new URL('http://127.0.0.1/sandbox'))
      expect(rr.status()).toBe(expStatus)
    }

    fakeNow = 5_000
    const rExpired = mockRes()
    await omni.handleHttpRequest(mockReq(), rExpired.res, sbSub, new URL('http://127.0.0.1/sandbox'))
    expect(rExpired.status()).toBe(404)

    // Viewer + RPC actions
    const rViewerFile = mockRes()
    await omni.handleHttpRequest(
      mockReq({ method: 'HEAD', headers: hdr }),
      rViewerFile.res,
      '/viewer',
      new URL(`http://127.0.0.1/viewer?path=${encodeURIComponent(utf8File)}`),
    )
    expect(rViewerFile.status()).toBe(200)

    const rViewer400 = mockRes()
    await omni.handleHttpRequest(mockReq({ headers: hdr }), rViewer400.res, '/viewer', new URL('http://127.0.0.1/viewer'))
    expect(rViewer400.status()).toBe(400)

    expect(await omni.handleRpcAction('resolvePath', { path: '\\\\unc\\share\\a' })).toMatchObject({ blockedUnc: true })
    expect(await omni.handleRpcAction('resolvePath', { path: '' })).toMatchObject({ ok: false })
    expect(await omni.handleRpcAction('resolvePath', { path: d })).toMatchObject({ ok: true, isDir: true })
    expect(await omni.handleRpcAction('revealInFolder', { path: d })).toMatchObject({ ok: true, isDir: true })
    expect(await omni.handleRpcAction('revealInFolder', { path: path.join(d, 'missing') })).toMatchObject({ ok: false })
    expect(await omni.handleRpcAction('openExternal', { target: 'mailto:dev@deepseek.com' })).toMatchObject({ ok: true })
    expect(await omni.handleRpcAction('openExternal', { target: '' })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('openExternal', { target: '\\\\unc\\a' })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('openExternal', { target: path.join(d, '.env') })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('readTextSlice', { path: utf8File, offset: 0, maxBytes: 5 })).toMatchObject({
      ok: true,
      truncated: true,
    })
    expect(await omni.handleRpcAction('readTextSlice', { path: path.join(d, 'missing.txt') })).toMatchObject({
      ok: false,
      status: 404,
    })

    // Missing/UNC/bad-URI coverage on /meta, /stream, /sandbox-init, /sandbox, /viewer, and RPC
    for (const [sub, q] of [
      ['/meta', ''],
      ['/meta', 'path=%5C%5Cunc%5Cx'],
      ['/stream', ''],
      ['/stream', 'path=%5C%5Cunc%5Cx'],
      ['/stream', `path=${encodeURIComponent(path.join(d, 'nope.txt'))}`],
      ['/sandbox-init', ''],
      ['/sandbox-init', 'path=%5C%5Cunc%5Cx'],
      ['/sandbox-init', `path=${encodeURIComponent(path.join(d, 'nope.html'))}`],
      ['/viewer', 'path=%5C%5Cunc%5Cx'],
      ['/viewer', `path=${encodeURIComponent(path.join(d, 'nope.html'))}`],
    ] as const) {
      const rr = mockRes()
      await omni.handleHttpRequest(mockReq({ headers: hdr }), rr.res, sub, new URL(`http://127.0.0.1${sub}${q ? `?${q}` : ''}`))
      expect(rr.status()).toBeGreaterThanOrEqual(400)
    }

    // Bad URI encoding & sensitive .env inside active sandbox + sandbox HEAD
    const sb2Init = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      sb2Init.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(htmlFile)}`),
    )
    const sb2Url = (sb2Init.json() as { sandboxUrl: string }).sandboxUrl
    const [, m2, f2] = sb2Url.slice('/prism-api/omni/sandbox/'.length).split('/')
    const t2 = sb2Url.slice('/prism-api/omni/sandbox/'.length).split('/')[0]
    fs.writeFileSync(path.join(d, '.env'), 'SECRET=1', 'utf8')
    const rBadEnc = mockRes()
    await omni.handleHttpRequest(mockReq(), rBadEnc.res, `/sandbox/${t2}/${m2}/%E0%A4%A`, new URL('http://127.0.0.1/sandbox'))
    expect(rBadEnc.status()).toBe(400)
    const rSensSb = mockRes()
    await omni.handleHttpRequest(mockReq(), rSensSb.res, `/sandbox/${t2}/${m2}/.env`, new URL('http://127.0.0.1/sandbox'))
    expect(rSensSb.status()).toBe(403)
    const rHeadSb = mockRes()
    await omni.handleHttpRequest(mockReq({ method: 'HEAD' }), rHeadSb.res, `/sandbox/${t2}/${m2}/${f2}`, new URL('http://127.0.0.1/sandbox'))
    expect(rHeadSb.status()).toBe(200)

    expect(await omni.handleRpcAction('revealInFolder', { path: '' })).toMatchObject({ ok: false })
    expect(await omni.handleRpcAction('revealInFolder', { path: '\\\\unc\\a' })).toMatchObject({ ok: false })
    expect(await omni.handleRpcAction('readTextSlice', { path: '' })).toMatchObject({ ok: false })
    expect(await omni.handleRpcAction('readTextSlice', { path: '\\\\unc\\a' })).toMatchObject({ ok: false, status: 403 })
    expect(await omni.handleRpcAction('openExternal', { target: 'http://[::bad' })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('openExternal', { target: path.join(d, 'missing.txt') })).toMatchObject({ ok: false })
  })
})
