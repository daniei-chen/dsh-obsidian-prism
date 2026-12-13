import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  execGitInlineDiff,
  hasUnsafeGitConfig,
  parseInlineUnifiedDiff,
  readSafeInlineDiff,
  resetInlineDiffCache,
} from '../src/theme/host/inline-diff.ts'
import {
  lookupOmniMimeType,
  OmniHostController,
  parseHttpByteRange,
  parseRawOmniPathInput,
  trimIncompleteUtf8Tail,
} from '../src/theme/host/omni-server.ts'
import { assertNoSymlink, isSensitivePath, validateRawCandidatePath } from '../src/theme/host/path-guard.ts'
import { PromptSuggesterService } from '../src/theme/host/suggester-service.ts'
import {
  buildNoThinkingParams,
  isBlockedSsrfHost,
  isKeylessAllowedEndpoint,
  readResponseTextBounded,
  restoreToolSummaryIdentifiers,
  ThoughtProxyService,
  validateOpenAiBaseUrl,
} from '../src/theme/host/thought-proxy.ts'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'

const dirs: string[] = []
const rejectRaw = (reason: unknown): Promise<Response> =>
  vi.fn<() => Promise<Response>>().mockRejectedValueOnce(reason)()

function makeTmp(prefix = 'prism-cov2-'): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  dirs.push(d)
  return d
}

function mockReq(opts: {
  method?: string
  url?: string
  headers?: Record<string, string>
  chunks?: Array<Buffer | string>
} = {}): IncomingMessage {
  const stream = Readable.from(opts.chunks ?? [], { objectMode: true })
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

describe('Host coverage closure part 2 (DSH_HOME, ThoughtProxy, Suggester, Wallpaper)', () => {
  it('covers DSH_HOME config paths, path-guard edge checks, Suggester HTTP error & cancel', async () => {
    const d = makeTmp('prism-dsh-')
    const origDsh = process.env.DSH_HOME
    process.env.DSH_HOME = d
    try {

      const tp = new ThoughtProxyService({
        allowPrivateIp: true,
        fetchImpl: async () => new Response('fail-body', { status: 500 }),
      })
      expect(tp.configPath.startsWith(d)).toBe(true)
      tp.saveSettings({
        upsertProfile: { id: 'p1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm1' },
      })

      const sug = new PromptSuggesterService({ thoughtProxy: tp })
      expect(sug.configPath.startsWith(d)).toBe(true)

      const wp = new WallpaperService()
      expect(wp.configPath.startsWith(d)).toBe(true)

      // Suggester non-ok upstream, cancel in-flight, non-Error reject, non-array fetchModels, handleAction cancel string
      expect(await sug.suggest({
        turns: [{ role: 'user', text: 'Next?' }],
        requestId: 'r-500',
      })).toMatchObject({ ok: false, reason: 'upstream-error' })

      vi.spyOn(tp, 'fetchModels').mockResolvedValueOnce({ ok: true, models: 'not-array' })
      expect(await sug.fetchModels()).toEqual({ ok: true, models: [], latencyMs: expect.any(Number) })

      let rejectAborted!: (e: Error) => void
      const tpSlow = new ThoughtProxyService({
        configPath: path.join(d, 'tp-slow.json'),
        allowPrivateIp: true,
        fetchImpl: (_u, init) => new Promise<Response>((_, rej) => {
          rejectAborted = rej
          init?.signal?.addEventListener('abort', () => { rej(new Error('Aborted')) })
        }),
      })
      tpSlow.saveSettings({
        upsertProfile: { id: 'p1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm1' },
      })
      const sugSlow = new PromptSuggesterService({
        configPath: path.join(d, 'sug-slow.json'),
        thoughtProxy: tpSlow,
      })
      const pCancel = sugSlow.suggest({ turns: [{ role: 'user', text: 'Next?' }], requestId: 'r-hang' })
      await vi.waitFor(() => { expect(typeof rejectAborted).toBe('function') })
      expect(sugSlow.cancelRequest()).toEqual({ ok: true })
      expect(await pCancel).toMatchObject({ cancelled: true })
      expect(await sugSlow.handleAction('cancel', { requestId: 'r-none' })).toEqual({ ok: true })

      const tpErr = new ThoughtProxyService({
        configPath: path.join(d, 'tp-err.json'),
        allowPrivateIp: true,
        fetchImpl: async () => rejectRaw('str-sug-err'),
      })
      tpErr.saveSettings({
        upsertProfile: { id: 'p1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm1' },
      })
      const sugErr = new PromptSuggesterService({
        configPath: path.join(d, 'sug-err.json'),
        thoughtProxy: tpErr,
      })
      expect(await sugErr.suggest({ turns: [{ role: 'user', text: 'Next?' }] })).toMatchObject({ error: 'str-sug-err' })

      // Wallpaper openSync fail (fd===null), missing file on getMediaBlob, 206 close after end + 200 close mid-stream
      const pngPath = path.join(d, 'wp.png')
      fs.writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]))
      wp.setConfig({ mediaPath: pngPath })
      const r206 = mockRes()
      const req206 = mockReq({ headers: { range: 'bytes=0-3' } })
      wp.handleMediaRequest(req206, r206.res)
      await r206.done
      req206.emit('close')

      const r200 = mockRes()
      const req200 = mockReq()
      wp.handleMediaRequest(req200, r200.res)
      req200.emit('close')
      await new Promise(r => setTimeout(r, 10))

      vi.spyOn(fs, 'openSync').mockImplementationOnce(() => { throw new Error('eio') })
      expect(wp.setConfig({ mediaPath: pngPath })).toMatchObject({ ok: false, code: 'file-unreadable' })
      fs.unlinkSync(pngPath)
      expect(await wp.getMediaBlob()).toMatchObject({ ok: false })
    } finally {
      if (origDsh === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = origDsh
    }

    // path-guard exact extraBlockedDirs match, root assertNoSymlink, query ? in file:// URI
    const blocked = path.join(d, 'blocked')
    expect(isSensitivePath(blocked, { extraBlockedDirs: [blocked] })).toBe(true)
    expect(isSensitivePath(path.join(d, 'unblocked'), { extraBlockedDirs: [blocked] })).toBe(false)
    expect(assertNoSymlink(path.parse(d).root, { expectDir: true })).toBe(path.parse(d).root)
    expect(validateRawCandidatePath('file:///c:/%E0%A4%A').ok).toBe(false)
    expect(validateRawCandidatePath('file:///c:/ok.txt?q=1#h').ok).toBe(true)

    // ThoughtProxy remaining IPv6, config, 16-profile cap, SSE limit, null body, test-connection
    expect(isBlockedSsrfHost('64:ff9b:1::10.0.0.1')).toBe(false)
    expect(isBlockedSsrfHost('::ffff:0:169.254.169.254')).toBe(true)
    expect(isBlockedSsrfHost('::100.100.100.200')).toBe(true)
    expect(isBlockedSsrfHost('2002:0808:0808::1')).toBe(false)
    expect(isKeylessAllowedEndpoint('http://host.docker.internal:8000')).toBe(true)
    expect(validateOpenAiBaseUrl('ftp://api.example.com').ok).toBe(false)
    expect(buildNoThinkingParams('qwen3')).toMatchObject({ enable_thinking: false })
    expect(restoreToolSummaryIdentifiers('__OPID_99__', [])).toBe('__OPID_99__')
    expect(await readResponseTextBounded({ body: null, text: async () => 'null-body' } as unknown as Response, 64)).toBe('null-body')

    const d2 = makeTmp('prism-tp3-')
    const badTpPath = path.join(d2, 'bad-tp.json')
    fs.writeFileSync(badTpPath, JSON.stringify({
      profiles: 'not-array',
      stylePreset: 'custom',
      proxyMode: 'auto',
    }))
    let callMode: 'models-err' | 'ai-500' | 'mt-fail' | 'sse-huge' = 'models-err'
    const tp2 = new ThoughtProxyService({
      configPath: badTpPath,
      allowPrivateIp: true,
      dnsLookup: async () => ['192.0.2.1'],
      fetchImpl: async (url) => {
        if (url.includes('translate.googleapis.com') && callMode === 'mt-fail') {
          throw new Error('mt down')
        }
        if (callMode === 'models-err') return new Response('err', { status: 500 })
        if (callMode === 'ai-500' || callMode === 'mt-fail') return new Response('ai down', { status: 500 })
        if (callMode === 'sse-huge') {
          const hugeChunk = new Uint8Array(9 * 1024 * 1024)
          const stream = new ReadableStream<Uint8Array>({
            start(ctl) {
              ctl.enqueue(hugeChunk)
              ctl.close()
            },
          })
          return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
        }
        return new Response(JSON.stringify({}), { status: 200 })
      },
    })
    for (let i = 0; i < 17; i += 1) {
      tp2.saveSettings({
        upsertProfile: { id: `p-${String(i)}`, baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' },
      })
    }
    expect(tp2.getInternalProfiles()).toHaveLength(16)
    expect(tp2.saveSettings({
      upsertProfile: { id: 'p-1', baseUrl: 'https://api.example.com' },
    })).toMatchObject({ ok: false })

    callMode = 'models-err'
    expect(await tp2.fetchModels({ baseUrl: 'https://api.example.com', apiKey: 'sk-123' })).toMatchObject({
      ok: false,
      error: 'HTTP 500: err',
    })
    callMode = 'mt-fail'
    expect(await tp2.translate({ text: 'hello', mode: 'machine' })).toMatchObject({ ok: false })
    expect(await tp2.translate({ text: 'hello', mode: 'ai' })).toMatchObject({ ok: false })
    expect(await tp2.handleAction('test-connection', {
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'm',
    })).toMatchObject({ ok: false })
    callMode = 'sse-huge'
    expect(await tp2.translate({
      text: 'huge',
      mode: 'ai',
      noCache: true,
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'm',
    })).toMatchObject({ ok: false, error: 'Stream exceeded 8388608 byte safety limit' })
  })

  it('closes InlineDiff and OmniServer remaining branches', async () => {
    const d = makeTmp('prism-io2-')

    // InlineDiff: non-git path to root, symlink .git, bad .git pointer file, worktree without commondir & symlink commondir
    const outsideFile = path.join(d, 'no-repo.ts')
    fs.writeFileSync(outsideFile, 'x\n')
    expect(await readSafeInlineDiff(outsideFile)).toMatchObject({ reason: 'outside_git_repo' })
    expect(await readSafeInlineDiff(d)).toMatchObject({ error: 'not_a_file' })

    const symGitRepo = path.join(d, 'sym-git-repo')
    const realTargetGit = path.join(d, 'real-git-dir')
    fs.mkdirSync(symGitRepo, { recursive: true })
    fs.mkdirSync(realTargetGit, { recursive: true })
    fs.symlinkSync(realTargetGit, path.join(symGitRepo, '.git'), 'junction')
    const symRepoFile = path.join(symGitRepo, 'a.ts')
    fs.writeFileSync(symRepoFile, 'a\n')
    expect(await readSafeInlineDiff(symRepoFile)).toMatchObject({ reason: 'outside_git_repo' })

    const badPtrRepo = path.join(d, 'bad-ptr')
    fs.mkdirSync(badPtrRepo, { recursive: true })
    const badPtrFile = path.join(badPtrRepo, 'a.ts')
    fs.writeFileSync(badPtrFile, 'a\n')
    fs.writeFileSync(path.join(badPtrRepo, '.git'), 'not-a-gitdir-pointer\n')
    expect(await readSafeInlineDiff(badPtrFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.writeFileSync(path.join(badPtrRepo, '.git'), 'gitdir: \\\\unc\\share\n')
    expect(await readSafeInlineDiff(badPtrFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.writeFileSync(path.join(badPtrRepo, '.git'), `gitdir: ${path.join(d, 'missing-gd')}\n`)
    expect(await readSafeInlineDiff(badPtrFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.writeFileSync(path.join(badPtrRepo, '.git'), 'x'.repeat(5000))
    expect(await readSafeInlineDiff(badPtrFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })

    const noCommonWt = path.join(d, 'nocommon-wt')
    const noCommonGd = path.join(d, 'nocommon-gd')
    fs.mkdirSync(noCommonWt, { recursive: true })
    fs.mkdirSync(noCommonGd, { recursive: true })
    fs.writeFileSync(path.join(noCommonWt, '.git'), `gitdir: ${noCommonGd}\n`)
    fs.writeFileSync(path.join(noCommonGd, 'config'), 'x'.repeat(70_000))
    expect(hasUnsafeGitConfig(noCommonGd)).toBe(true)

    const emptyFile = path.join(noCommonWt, 'empty.ts')
    fs.writeFileSync(emptyFile, '')
    expect(await readSafeInlineDiff(emptyFile, {
      noCache: true,
      maxSnapshotLines: 2,
      maxLineChars: 20,
      maxReadBytes: 500,
      maxDiffLines: 10,
    })).toMatchObject({ ok: true, mode: 'snapshot', lines: [] })

    // In-flight dedupe + queue saturation (>16 queued) + blocked probe + status non-??
    fs.rmSync(path.join(noCommonGd, 'config'))
    const multiLine = path.join(noCommonWt, 'multi.ts')
    fs.writeFileSync(multiLine, 'l1\nl2\nl3\nl4\n')
    let releaseGit!: () => void
    const gate = new Promise<void>((res) => { releaseGit = res })
    const p1 = readSafeInlineDiff(multiLine, {
      maxSnapshotLines: 2,
      execGit: async (args) => {
        await gate
        if (args.includes('HEAD')) return { ok: true, code: null, stdout: '' }
        if (args.includes('status')) return { ok: true, code: null, stdout: ' M multi.ts\n' }
        return { ok: true, code: null, stdout: '' }
      },
    })
    const p2 = readSafeInlineDiff(multiLine, { maxSnapshotLines: 2 }) // hits existingInFlight!
    const satJobs: Array<Promise<unknown>> = []
    for (let i = 0; i < 20; i += 1) {
      const f = path.join(noCommonWt, `q-${String(i)}.ts`)
      fs.writeFileSync(f, 'x\n')
      satJobs.push(readSafeInlineDiff(f, { noCache: true, execGit: async () => { await gate; return { ok: true, code: null, stdout: '' } } }))
    }
    releaseGit()
    expect(await p1).toMatchObject({ ok: true, truncated: true })
    expect(await p2).toMatchObject({ ok: true, truncated: true })
    await Promise.all(satJobs)

    expect(await readSafeInlineDiff(multiLine, {
      noCache: true,
      execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/.env b/.env\n' }),
    })).toMatchObject({ ok: false, reason: 'blocked' })

    // execGitInlineDiff real git run with custom opts
    const execRes = await execGitInlineDiff(['--version'], { timeoutMs: 2500, maxBuffer: 65536 })
    expect(typeof execRes.ok).toBe('boolean')

    // parseInlineUnifiedDiff remaining branches: octal 1/2-digit, spaced path, CON.txt, /dev/null, blank ctx line, no-del hint focus
    expect(parseInlineUnifiedDiff('diff --git "a/\\7\\12a.ts" "b/\\7\\12a.ts"\n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/CON.txt b/CON.txt\n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff(
      'diff --git a/my file.ts b/my file.ts\ncopy from my file.ts\nindex 1..2 100644\n'
      + '--- /dev/null\n+++ b/my file.ts\n@@ -1,3 +1,4 @@\n+add\n\n ctx\n',
    )).toMatchObject({ blocked: false, additions: 1 })
    expect(parseInlineUnifiedDiff(
      'diff --git a/x.ts b/x.ts\n@@ -1,6 +1,6 @@\n+a1\n+a2\n+a3\n+a4\n+a5\n+a6\n@@ -10,2 +10,2 @@\n+b1\n+b2\n',
      { maxLines: 5, hints: { additions: 6, deletions: 1 } },
    )).toMatchObject({ focusedByHint: false })

    // OmniServer remaining branches
    expect(lookupOmniMimeType('file.unknown', false)).toContain('text/plain')
    expect(parseRawOmniPathInput("'quoted.ts'#L2-L4").lineEnd).toBe(4)
    expect(parseRawOmniPathInput('a.ts#5').lineStart).toBe(5)
    expect(parseRawOmniPathInput('a.ts(10)').lineStart).toBe(10)
    expect(parseRawOmniPathInput('C:/a%ZZ.ts').cleanPath).toContain('a%ZZ.ts')
    expect(parseRawOmniPathInput('C:\\outside\\x.ts', d).relPath).toBe('')
    expect(parseRawOmniPathInput('#L1').cleanPath).toBe('')
    expect(trimIncompleteUtf8Tail(Buffer.from([0x61, 0x61, 0x61, 0xc2]))).toBe(3)
    expect(trimIncompleteUtf8Tail(Buffer.from([0x61, 0x61, 0x61, 0xf0, 0x90, 0x80]))).toBe(3)
    expect(trimIncompleteUtf8Tail(Buffer.from([0x61, 0x61, 0xc2, 0xa9]))).toBe(4)
    expect(parseHttpByteRange('bytes=0-1, 4-5', 10)).toEqual({ start: 0, end: 1, length: 2 })
    expect(parseHttpByteRange('bytes=abc', 10)).toEqual({ unsatisfiable: true })
    expect(parseHttpByteRange('bytes=5-', 10)).toEqual({ start: 5, end: 9, length: 5 })
    expect(parseHttpByteRange('bytes=5-2', 10)).toEqual({ unsatisfiable: true })

    let fakeNow = 1000
    const omni = new OmniHostController({
      sandboxTtlMs: 100,
      now: () => fakeNow,
      execHooks: {
        revealInFolder: async () => undefined,
        openExternal: async () => undefined,
      },
    })
    const sbDir1 = path.join(d, 'sb1')
    const sbDir2 = path.join(d, 'sb2')
    fs.mkdirSync(sbDir1, { recursive: true })
    fs.mkdirSync(sbDir2, { recursive: true })
    const h1 = path.join(sbDir1, 'a.html')
    const h2 = path.join(sbDir2, 'b.html')
    fs.writeFileSync(h1, '<p>1</p>')
    fs.writeFileSync(h2, '<p>2</p>')
    const hdr = { 'x-prism-token': omni.token }

    const init1 = mockRes()
    await omni.handleHttpRequest(mockReq({ headers: hdr }), init1.res, '/sandbox-init', new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(h1)}`))
    // Refresh same mountId before expiry
    const init1Again = mockRes()
    await omni.handleHttpRequest(mockReq({ headers: hdr }), init1Again.res, '/sandbox-init', new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(h1)}`))
    // Expire mount 1 when registering mount 2 (pruneExpiredSandboxMounts)
    fakeNow = 5000
    const init2 = mockRes()
    await omni.handleHttpRequest(mockReq({ headers: hdr }), init2.res, '/sandbox-init', new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(h2)}`))
    expect(init2.status()).toBe(200)

    // Unknown mountId
    const sbTokUnknown = omni.deriveSandboxToken('0123456789abcdef')
    const rUnk = mockRes()
    await omni.handleHttpRequest(mockReq(), rUnk.res, `/sandbox/${sbTokUnknown}/0123456789abcdef/a.html`, new URL('http://127.0.0.1/sandbox'))
    expect(rUnk.status()).toBe(404)

    // /stream dir -> 400, 206 close after end & 200 close mid-stream, /rpc errors & params
    const rStreamDir = mockRes()
    await omni.handleHttpRequest(mockReq({ headers: hdr }), rStreamDir.res, '/stream', new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(d)}`))
    expect(rStreamDir.status()).toBe(400)

    const rStream206 = mockRes()
    const reqS206 = mockReq({ headers: { ...hdr, range: 'bytes=0-2' } })
    await omni.handleHttpRequest(reqS206, rStream206.res, '/stream', new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(h1)}`))
    await rStream206.done
    reqS206.emit('close')

    const rRpcGet = mockRes()
    await omni.handleHttpRequest(mockReq({ method: 'GET', headers: hdr }), rRpcGet.res, '/rpc', new URL('http://127.0.0.1/rpc'))
    expect(rRpcGet.status()).toBe(405)

    const rRpcBadJson = mockRes()
    await omni.handleHttpRequest(
      mockReq({ method: 'POST', headers: hdr, chunks: ['{bad'] }),
      rRpcBadJson.res,
      '/rpc',
      new URL('http://127.0.0.1/rpc'),
    )
    expect(rRpcBadJson.status()).toBe(400)

    const rRpcFlat = mockRes()
    await omni.handleHttpRequest(
      mockReq({ method: 'POST', headers: hdr, chunks: [JSON.stringify({ action: 'unknown', params: null })] }),
      rRpcFlat.res,
      '/rpc',
      new URL('http://127.0.0.1/rpc'),
    )
    expect(rRpcFlat.status()).toBe(200)

    // /meta with offset/headBytes & binary types (mp4, mp3, pdf, woff2, png) + /viewer mermaid without path
    const rMetaSlice = mockRes()
    await omni.handleHttpRequest(
      mockReq({ headers: hdr }),
      rMetaSlice.res,
      '/meta',
      new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(multiLine)}&offset=-1&headBytes=-1`),
    )
    expect(rMetaSlice.status()).toBe(200)

    for (const ext of ['.mp4', '.mp3', '.pdf', '.woff2', '.png']) {
      const bf = path.join(d, `sample${ext}`)
      fs.writeFileSync(bf, Buffer.from([1, 2, 3, 4]))
      const rm = mockRes()
      await omni.handleHttpRequest(mockReq({ headers: hdr }), rm.res, '/meta', new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(bf)}`))
      expect(rm.json()).toMatchObject({ ok: true, isBinary: true })
    }

    const rViewerMermaid = mockRes()
    await omni.handleHttpRequest(mockReq({ headers: hdr }), rViewerMermaid.res, '/viewer', new URL('http://127.0.0.1/viewer?kind=mermaid&name=Chart'))
    expect(rViewerMermaid.status()).toBe(200)

    expect(await omni.handleRpcAction('openExternal', { target: 'a\x01b' })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('openExternal', { target: 'file:///%5C%5Cunc%5Cx' })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('openExternal', { target: '   ' })).toMatchObject({ blocked: true })
    expect(await omni.handleRpcAction('resolvePath', { path: multiLine, workspaceHint: sbDir1 })).toMatchObject({ ok: true })
  })

  it('closes final remaining host service micro-branches across Suggester, ThoughtProxy, InlineDiff, OmniServer', async () => {
    const d = makeTmp('prism-final-')

    // 1. Suggester HTTP 500 where body stream read rejects (.catch(() => ''))
    const errStream = new ReadableStream<Uint8Array>({
      start(ctl) { ctl.error(new Error('broken body')) },
    })
    const tpSugBodyErr = new ThoughtProxyService({
      configPath: path.join(d, 'tp-body-err.json'),
      allowPrivateIp: true,
      fetchImpl: async () => new Response(errStream, { status: 500 }),
    })
    tpSugBodyErr.saveSettings({ upsertProfile: { id: 'p1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } })
    const sugBodyErr = new PromptSuggesterService({
      configPath: path.join(d, 'sug-body-err.json'),
      thoughtProxy: tpSugBodyErr,
    })
    expect(await sugBodyErr.suggest({ turns: [{ role: 'user', text: 'Next?' }] })).toMatchObject({
      ok: false,
      reason: 'upstream-error',
    })

    // 2. ThoughtProxy remaining branches: ::1 port check, bad URL, port on IP, loadConfig strings, saveSettings edges,
    // fetchModels profile fallback, machine toolSummary & string error, AI fallback string error, SSE delta/empty, handleAction
    expect(isKeylessAllowedEndpoint('http://[::1]:22')).toBe(false)
    expect(isKeylessAllowedEndpoint('http://[::1]:8000')).toBe(true)
    expect(validateOpenAiBaseUrl('http://[invalid').ok).toBe(false)
    const { verifyOutboundUrlSafety } = await import('../src/theme/host/thought-proxy.ts')
    expect(await verifyOutboundUrlSafety('https://93.184.216.34:8443', { skipDnsLookup: true })).toMatchObject({ ok: true })

    const tpCfgStr = path.join(d, 'tp-str.json')
    fs.writeFileSync(tpCfgStr, JSON.stringify({
      profiles: [{ id: 'p1', name: 'P1', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'sk-1', model: 'm1' }],
      customPrompt: 'My prompt',
      proxyUrl: 'http://127.0.0.1:8888',
    }))
    let tpMode: 'mt-str' | 'ai-str-both' | 'ai-no-ct' | 'sse-delta' | 'mt-fb' = 'ai-no-ct'
    const tpStr = new ThoughtProxyService({
      configPath: tpCfgStr,
      allowPrivateIp: true,
      dnsLookup: async () => ['192.0.2.1'],
      fetchImpl: async (url) => {
        if (url.includes('translate.googleapis.com')) {
          if (tpMode === 'mt-str' || tpMode === 'ai-str-both') return rejectRaw('str-mt-err')
          return new Response(JSON.stringify([[['MT-OK']]]), { status: 200 })
        }
        if (url.endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'm1' }] }), { status: 200 })
        }
        if (tpMode === 'ai-str-both' || tpMode === 'mt-fb') return rejectRaw('str-ai-err')
        if (tpMode === 'ai-no-ct') return new Response(JSON.stringify({ choices: [{ text: 'NoCT' }] }), { status: 200 })
        const enc = new TextEncoder()
        const s = new ReadableStream<Uint8Array>({
          start(ctl) {
            ctl.enqueue(enc.encode('data: {"choices":[]}\n'))
            ctl.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n'))
            ctl.close()
          },
        })
        return new Response(s, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      },
    })
    tpStr.saveSettings({ upsertProfile: { id: 'p1', baseUrl: 'http://[invalid' } })
    tpStr.saveSettings({ upsertProfile: { id: 'p1', model: 123 as unknown as string } })
    expect(await tpStr.handleAction('get-config')).toMatchObject({ ok: true })
    expect(await tpStr.handleAction('save-config', {})).toMatchObject({ ok: true })
    expect(await tpStr.handleAction('fetch-models', { profileId: 'p1' })).toMatchObject({ ok: true })
    expect(await tpStr.handleAction('diagnose', { profileId: 'p1' })).toMatchObject({ ok: true })
    expect(await tpStr.handleAction('clear-cache')).toMatchObject({ ok: true })

    expect(await tpStr.translate({ text: 'Run `cmd`', mode: 'machine', isToolSummary: true })).toMatchObject({ ok: true })
    tpMode = 'mt-fb'
    expect(await tpStr.translate({ text: 'No summary', mode: 'ai', noCache: true, isToolSummary: false })).toMatchObject({
      engine: 'machine-fallback',
    })
    tpMode = 'mt-str'
    expect(await tpStr.translate({ text: 'Fail str', mode: 'machine', noCache: true })).toMatchObject({
      ok: false, error: expect.stringContaining('Machine translate failed'),
    })
    tpMode = 'ai-str-both'
    expect(await tpStr.translate({
      text: 'Fail both',
      mode: 'ai',
      noCache: true,
      apiKey: 'sk-override',
      baseUrl: 'https://api.example.com',
      model: 'm1',
    })).toMatchObject({ ok: false, error: 'str-ai-err' })
    // No usable AI + bad baseUrl + machine fail -> !baseCheck.ok error
    const tpNoAi = new ThoughtProxyService({
      configPath: path.join(d, 'tp-noai.json'),
      allowPrivateIp: true,
      fetchImpl: async () => { throw new Error('mt-err') },
    })
    expect(await tpNoAi.translate({ text: 'Bad base', mode: 'ai', baseUrl: 'http://[bad' })).toMatchObject({ ok: false })
    expect(await tpNoAi.translate({ text: 'No model', mode: 'ai', baseUrl: 'http://127.0.0.1:11434/v1' })).toMatchObject({ ok: false })

    tpMode = 'ai-no-ct'
    expect(await tpStr.translate({ text: 'No CT', mode: 'ai', noCache: true })).toMatchObject({ ok: true, translatedText: 'NoCT' })
    tpMode = 'sse-delta'
    expect(await tpStr.translate({ text: 'SSE delta', mode: 'ai', noCache: true })).toMatchObject({ ok: true, translatedText: 'Hi' })

    // 3. InlineDiff remaining: .git/index symlink & 0-byte, junction commondir, symlink .git/config, failed execGit,
    // parseDiffHeader blank/3-tokens/b-prefix/Binary non-blocked/rename empty, setInlineDiffCached ok:false
    const gRepo = path.join(d, 'g-repo')
    const gDir = path.join(gRepo, '.git')
    fs.mkdirSync(gDir, { recursive: true })
    const gFile = path.join(gRepo, 'f.ts')
    fs.writeFileSync(gFile, 'hello\n')
    fs.writeFileSync(path.join(gDir, 'index'), '')
    expect(await readSafeInlineDiff(gFile, { noCache: true, execGit: async () => ({ ok: true, code: null, stdout: '' }) }))
      .toMatchObject({ ok: true })
    fs.unlinkSync(path.join(gDir, 'index'))
    fs.symlinkSync(gDir, path.join(gDir, 'index'), 'junction')
    expect(await readSafeInlineDiff(gFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.rmSync(path.join(gDir, 'index'), { recursive: true, force: true })

    // .git/config as junction -> hasUnsafeGitConfig true
    fs.symlinkSync(gDir, path.join(gDir, 'config'), 'junction')
    expect(hasUnsafeGitConfig(gDir)).toBe(true)
    fs.rmSync(path.join(gDir, 'config'), { recursive: true, force: true })

    // commondir pointing to junction -> outside_git_repo
    const jCommon = path.join(d, 'j-common')
    const realCommonTarget = path.join(d, 'real-common-tgt')
    fs.mkdirSync(realCommonTarget, { recursive: true })
    fs.symlinkSync(realCommonTarget, jCommon, 'junction')
    const wtJ = path.join(d, 'wt-j')
    const gdJ = path.join(d, 'gd-j')
    fs.mkdirSync(wtJ, { recursive: true })
    fs.mkdirSync(gdJ, { recursive: true })
    fs.writeFileSync(path.join(wtJ, '.git'), `gitdir: ${gdJ}\n`)
    fs.writeFileSync(path.join(gdJ, 'commondir'), `${jCommon}\n`)
    const wtJFile = path.join(wtJ, 'x.ts')
    fs.writeFileSync(wtJFile, 'x\n')
    expect(await readSafeInlineDiff(wtJFile, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })

    // execGitInlineDiff failing command
    const failExec = await execGitInlineDiff(['-C', d, 'rev-parse', '--verify', 'NONEXISTENT_REF_XYZ'])
    expect(failExec.ok).toBe(false)

    expect(parseInlineUnifiedDiff('diff --git a/a.ts b/a.ts\nrename from \n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git "a/x.ts"   \n').blocked).toBe(true)
    expect(parseInlineUnifiedDiff('diff --git a/x.ts b/y.ts c/z.ts\n').blocked).toBe(false)
    expect(parseInlineUnifiedDiff('diff --git a/ b/y.ts\n@@ -1 +1 @@\n+a\n').blocked).toBe(false)
    expect(parseInlineUnifiedDiff('diff --git a/x.ts b/y.ts\nBinary files a/x.ts and b/y.ts differ\n')).toMatchObject({
      blocked: false,
      isBinary: true,
    })
    expect(parseInlineUnifiedDiff('diff --git a/x.ts b/x.ts\n@@ -1 +1 @@\n\n').lines.length).toBeGreaterThan(0)
    // Calling readSafeInlineDiff WITHOUT noCache on blocked probe covers setInlineDiffCached(!value.ok)
    expect(await readSafeInlineDiff(gFile, {
      execGit: async () => ({ ok: true, code: null, stdout: 'diff --git a/.env b/.env\n' }),
    })).toMatchObject({ ok: false, reason: 'blocked' })

    // 4. OmniServer remaining: %5C UNC, junction to .ssh inside sandbox & /meta, empty file slice, stream close order, /rpc params object
    expect(parseRawOmniPathInput('%5C%5Cunc%5Cx').blockedUnc).toBe(true)
    expect(parseRawOmniPathInput('a.ts', '\\\\unc\\share').wsRoot).toBe('')
    expect(trimIncompleteUtf8Tail(Buffer.from([0x80, 0x80, 0x80, 0x80]))).toBe(4)

    const omni2 = new OmniHostController({
      execHooks: { revealInFolder: async () => undefined, openExternal: async () => undefined },
    })
    const hdr2 = { 'x-prism-token': omni2.token }
    const sbR = path.join(d, 'sb-sens')
    const sshTarget = path.join(d, '.ssh')
    fs.mkdirSync(sbR, { recursive: true })
    fs.mkdirSync(sshTarget, { recursive: true })
    fs.writeFileSync(path.join(sshTarget, 'id.txt'), 'secret')
    fs.symlinkSync(sshTarget, path.join(sbR, 'sens-link'), 'junction')
    const sbHtml = path.join(sbR, 'index.html')
    const zeroFile = path.join(sbR, 'zero.txt')
    fs.writeFileSync(sbHtml, '<h1>hi</h1>')
    fs.writeFileSync(zeroFile, '')

    const rSbInit = mockRes()
    await omni2.handleHttpRequest(mockReq({ headers: hdr2 }), rSbInit.res, '/sandbox-init', new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(sbHtml)}`))
    const sbUrl2 = (rSbInit.json() as { sandboxUrl: string }).sandboxUrl
    const [t2, m2] = sbUrl2.slice('/prism-api/omni/sandbox/'.length).split('/')

    const rSbSens = mockRes()
    await omni2.handleHttpRequest(mockReq(), rSbSens.res, `/sandbox/${t2}/${m2}/sens-link/id.txt`, new URL('http://127.0.0.1/sandbox'))
    expect(rSbSens.status()).toBe(403)

    const rMetaEnv = mockRes()
    await omni2.handleHttpRequest(mockReq({ headers: hdr2 }), rMetaEnv.res, '/meta', new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(path.join(sbR, '.env'))}`))
    expect(rMetaEnv.status()).toBe(403)

    const rMetaLinkSens = mockRes()
    await omni2.handleHttpRequest(mockReq({ headers: hdr2 }), rMetaLinkSens.res, '/meta', new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(path.join(sbR, 'sens-link', 'id.txt'))}`))
    expect(rMetaLinkSens.status()).toBe(403)

    const rMetaDir = mockRes()
    await omni2.handleHttpRequest(mockReq({ headers: hdr2 }), rMetaDir.res, '/meta', new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(sbR)}`))
    expect(rMetaDir.status()).toBe(400)

    const rMetaZero = mockRes()
    await omni2.handleHttpRequest(mockReq({ headers: hdr2 }), rMetaZero.res, '/meta', new URL(`http://127.0.0.1/meta?path=${encodeURIComponent(zeroFile)}&offset=10`))
    expect(rMetaZero.status()).toBe(200)

    // /stream 206 mid-stream close & 200 post-end close
    const rS206 = mockRes()
    const req206Mid = mockReq({ headers: { ...hdr2, range: 'bytes=0-2' } })
    await omni2.handleHttpRequest(req206Mid, rS206.res, '/stream', new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(sbHtml)}`))
    req206Mid.emit('close')

    const rS200 = mockRes()
    const req200Post = mockReq({ headers: hdr2 })
    await omni2.handleHttpRequest(req200Post, rS200.res, '/stream', new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(sbHtml)}`))
    await rS200.done
    req200Post.emit('close')

    // /rpc with params object & missing action
    const rRpcObj = mockRes()
    await omni2.handleHttpRequest(
      mockReq({ method: 'POST', headers: hdr2, chunks: [JSON.stringify({ action: 'resolvePath', params: { path: sbHtml } })] }),
      rRpcObj.res,
      '/rpc',
      new URL('http://127.0.0.1/rpc'),
    )
    expect(rRpcObj.json()).toMatchObject({ ok: true })

    const rRpcNoAct = mockRes()
    await omni2.handleHttpRequest(
      mockReq({ method: 'POST', headers: hdr2, chunks: [JSON.stringify({})] }),
      rRpcNoAct.res,
      '/rpc',
      new URL('http://127.0.0.1/rpc'),
    )
    expect(rRpcNoAct.json()).toMatchObject({ ok: false })

    // readTextSlice on directory (400) & openExternal UNC decoded & ':' invalid
    expect(await omni2.handleRpcAction('readTextSlice', { path: sbR })).toMatchObject({ ok: false, status: 400 })
    expect(await omni2.handleRpcAction('openExternal', { target: '%5C%5Cunc%5Cx' })).toMatchObject({ blocked: true })
    expect(await omni2.handleRpcAction('openExternal', { target: ':' })).toMatchObject({ ok: false })
  })

  it('closes absolute final branches in ThoughtProxy, InlineDiff, and OmniServer', async () => {
    const d = makeTmp('prism-abs-')

    // ThoughtProxy final 7 branches
    const { verifyOutboundUrlSafety } = await import('../src/theme/host/thought-proxy.ts')
    expect(await verifyOutboundUrlSafety('http://93.184.216.34', { skipDnsLookup: true })).toMatchObject({ ok: true })
    let tpMode: 'msg-content' | 'mt-ok' | 'mt-str' = 'msg-content'
    const tp = new ThoughtProxyService({
      configPath: path.join(d, 'tp-abs.json'),
      allowPrivateIp: true,
      fetchImpl: async (url) => {
        if (url.includes('translate.googleapis.com')) {
          if (tpMode === 'mt-str') return rejectRaw('mt-raw-str')
          return new Response(JSON.stringify([[['MT']]]), { status: 200 })
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: 'FromMsg' } }] }), { status: 200 })
      },
    })
    expect(tp.saveSettings({ upsertProfile: { id: 'no-exist', model: 'm' } })).toMatchObject({ ok: false })
    expect(tp.saveSettings({ upsertProfile: { id: 'no-exist', baseUrl: 'http://127.0.0.1:11434/v1' } })).toMatchObject({ ok: true })
    tpMode = 'mt-ok'
    const tpNoAi = new ThoughtProxyService({
      configPath: path.join(d, 'tp-noai2.json'),
      allowPrivateIp: true,
      fetchImpl: async () => {
        if (tpMode === 'mt-str') return rejectRaw('mt-raw-str')
        return new Response(JSON.stringify([[['MT-FB']]]), { status: 200 })
      },
    })
    expect(await tpNoAi.fetchModels({ baseUrl: 123 as unknown as string, profileId: 'missing-prof' })).toMatchObject({ ok: false })
    expect(await tpNoAi.translate({ text: 'A `b`', mode: 'ai', isToolSummary: true, noCache: true })).toMatchObject({ ok: true })
    expect(await tpNoAi.translate({ text: 'Plain', mode: 'ai', isToolSummary: false, noCache: true })).toMatchObject({ ok: true })
    tpMode = 'mt-str'
    expect(await tpNoAi.translate({
      text: 'Fail str',
      mode: 'ai',
      baseUrl: 'http://127.0.0.1:11434/v1',
      noCache: true,
    })).toMatchObject({ ok: false, error: expect.stringContaining('Machine translate failed') })
    tp.saveSettings({ upsertProfile: { id: 'ai1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } })
    expect(await tp.translate({ text: 'Msg content', mode: 'ai', noCache: true })).toMatchObject({ translatedText: 'FromMsg' })

    // InlineDiff final branches
    const wt = path.join(d, 'wt-abs')
    const gd = path.join(d, 'gd-abs')
    fs.mkdirSync(wt, { recursive: true })
    fs.mkdirSync(gd, { recursive: true })
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${gd}\n`)
    fs.writeFileSync(path.join(gd, 'commondir'), 'x'.repeat(5000))
    const wtF = path.join(wt, 'a.ts')
    fs.writeFileSync(wtF, 'a\n')
    expect(await readSafeInlineDiff(wtF, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    fs.rmSync(path.join(gd, 'commondir'))
    fs.writeFileSync(path.join(gd, 'index'), 'idx')
    fs.utimesSync(path.join(gd, 'index'), 0, 0)
    expect(await readSafeInlineDiff(wtF, {
      noCache: true,
      execGit: async (args) => {
        if (args.includes('HEAD')) return { ok: false, code: '128', stdout: '' }
        if (args.includes('log')) return { ok: false, code: '128', stdout: '' }
        if (args.includes('status')) return { ok: true, code: null, stdout: '\n' }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, mode: 'snapshot' })
    expect(await readSafeInlineDiff(wtF, {
      noCache: true,
      execGit: async (args) => {
        if (args.includes('HEAD')) return { ok: true, code: null, stdout: 'diff --git a/a.ts b/a.ts\n' }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, mode: 'snapshot' })
    expect(await readSafeInlineDiff(path.join(d, 'missing-999.ts'))).toMatchObject({ error: 'not_found' })

    const openSpy = vi.spyOn(fs, 'openSync').mockImplementationOnce(() => { throw new Error('open fail') })
    expect(await readSafeInlineDiff(wtF, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    openSpy.mockRestore()

    const badTargetWt = path.join(d, 'wt-file-gd')
    const fileGd = path.join(d, 'file-as-gd')
    fs.mkdirSync(badTargetWt, { recursive: true })
    fs.writeFileSync(fileGd, 'not-dir')
    fs.writeFileSync(path.join(badTargetWt, '.git'), `gitdir: ${fileGd}\n`)
    const badTargetF = path.join(badTargetWt, 'b.ts')
    fs.writeFileSync(badTargetF, 'b\n')
    expect(await readSafeInlineDiff(badTargetF, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })

    const lstatSpy = vi.spyOn(fs, 'lstatSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('perm'), { code: 'EACCES' })
    })
    expect(hasUnsafeGitConfig(gd)).toBe(true)
    lstatSpy.mockRestore()

    const origLstatSync = fs.lstatSync
    const idxErrSpy = vi.spyOn(fs, 'lstatSync').mockImplementation((p: fs.PathLike) => {
      if (String(p).endsWith(`${path.sep}index`)) throw Object.assign(new Error('perm'), { code: 'EACCES' })
      return origLstatSync(p)
    })
    expect(await readSafeInlineDiff(wtF, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })
    idxErrSpy.mockRestore()

    expect(parseInlineUnifiedDiff('diff --git a/dev/null b/x.ts\n').blocked).toBe(false)
    expect(parseInlineUnifiedDiff('diff --git a/x.ts b/\n').blocked).toBe(false)
    expect(parseInlineUnifiedDiff('diff --git a/my file.ts b/\n').blocked).toBe(false)
    expect(parseInlineUnifiedDiff('diff --git a/x.ts b/x.ts\n--- \t2026\nBinary files foo differ\n').isBinary).toBe(true)

    // OmniServer final branches
    expect(parseRawOmniPathInput('file:///relative.txt').cleanPath).toContain('relative.txt')
    const omni3 = new OmniHostController({
      execHooks: { revealInFolder: async () => undefined, openExternal: async () => undefined },
    })
    const hdr3 = { 'x-prism-token': omni3.token }
    const sbD = path.join(d, 'sb-final')
    fs.mkdirSync(sbD, { recursive: true })
    const sbH = path.join(sbD, 'p.html')
    const sbJs = path.join(sbD, 's.js')
    fs.writeFileSync(sbH, '<p>x</p>')
    fs.writeFileSync(sbJs, 'console.log(1)')
    const initF = mockRes()
    await omni3.handleHttpRequest(
      mockReq({ headers: hdr3 }),
      initF.res,
      '/sandbox-init',
      new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(sbH)}`),
    )
    const sbU = (initF.json() as { sandboxUrl: string }).sandboxUrl
    const [tokF, mF] = sbU.slice('/prism-api/omni/sandbox/'.length).split('/')
    const rJs = mockRes()
    await omni3.handleHttpRequest(mockReq(), rJs.res, `/sandbox/${tokF}/${mF}/s.js`, new URL('http://127.0.0.1/sandbox'))
    await rJs.done
    expect(rJs.status()).toBe(200)

    const rS200Mid = mockRes()
    const reqMid = mockReq({ headers: hdr3 })
    await omni3.handleHttpRequest(reqMid, rS200Mid.res, '/stream', new URL(`http://127.0.0.1/stream?path=${encodeURIComponent(sbJs)}`))
    reqMid.emit('close')

    const rRpcStrParams = mockRes()
    await omni3.handleHttpRequest(
      mockReq({ method: 'POST', headers: hdr3, chunks: [JSON.stringify({ action: 123, params: 'bad' })] }),
      rRpcStrParams.res,
      '/rpc',
      new URL('http://127.0.0.1/rpc'),
    )
    expect(rRpcStrParams.json()).toMatchObject({ ok: false })

    expect(await omni3.handleRpcAction('resolvePath', { path: path.join(d, 'missing-res.txt') })).toMatchObject({ exists: false })
    expect(await omni3.handleRpcAction('openExternal', { target: '#L1' })).toMatchObject({ ok: false })
    expect(await omni3.handleRpcAction('readTextSlice', { path: sbJs, maxBytes: 0 })).toMatchObject({ ok: true })

    // ThoughtProxy response with zero Content-Type header (Buffer body)
    const tpNoCt = new ThoughtProxyService({
      configPath: path.join(d, 'tp-noct.json'),
      allowPrivateIp: true,
      fetchImpl: async () => new Response(Buffer.from(JSON.stringify({ choices: [{ message: { content: 'BufMsg' } }] }))),
    })
    tpNoCt.saveSettings({ upsertProfile: { id: 'p1', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } })
    expect(await tpNoCt.translate({ text: 'Buf', mode: 'ai', noCache: true })).toMatchObject({ translatedText: 'BufMsg' })

    // OmniServer: 66 mounts for OMNI_MAX_SANDBOX_MOUNTS=64 eviction, /viewer?kind=mermaid, resolvePath sensitive & ws, file:///
    for (let i = 0; i < 66; i += 1) {
      const mD = path.join(d, `evict-${String(i)}`)
      fs.mkdirSync(mD, { recursive: true })
      const hf = path.join(mD, 'a.html')
      fs.writeFileSync(hf, '<p>e</p>')
      const ri = mockRes()
      await omni3.handleHttpRequest(
        mockReq({ headers: hdr3 }),
        ri.res,
        '/sandbox-init',
        new URL(`http://127.0.0.1/sandbox-init?path=${encodeURIComponent(hf)}`),
      )
      expect(ri.status()).toBe(200)
    }
    const rVNoName = mockRes()
    await omni3.handleHttpRequest(mockReq({ headers: hdr3 }), rVNoName.res, '/viewer', new URL('http://127.0.0.1/viewer?kind=mermaid'))
    expect(rVNoName.status()).toBe(200)
    expect(parseRawOmniPathInput('a.ts', 'file:///').wsRoot).toBe(process.platform === 'win32' ? '' : '/')
    fs.writeFileSync(path.join(sbD, '.env'), 'K=1')
    expect(await omni3.handleRpcAction('resolvePath', { path: path.join(sbD, '.env') })).toMatchObject({ ok: true })
    expect(await omni3.handleRpcAction('resolvePath', { path: sbH, workspaceHint: sbD })).toMatchObject({ relPath: 'p.html' })

    // InlineDiff: .git dir with bad commondir, gitdir symlink index, HEAD/log maxBuffer/fail, EIO/ENOTDIR, /dev/null, hunk ctx
    const badDirCommon = path.join(d, 'bad-dir-common')
    fs.mkdirSync(path.join(badDirCommon, '.git'), { recursive: true })
    fs.writeFileSync(path.join(badDirCommon, '.git', 'commondir'), '   ')
    const bdcF = path.join(badDirCommon, 'f.ts')
    fs.writeFileSync(bdcF, 'x\n')
    expect(await readSafeInlineDiff(bdcF, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })

    const symIdxWt = path.join(d, 'sym-idx-wt')
    const symIdxGd = path.join(d, 'sym-idx-gd')
    fs.mkdirSync(symIdxWt, { recursive: true })
    fs.mkdirSync(symIdxGd, { recursive: true })
    fs.writeFileSync(path.join(symIdxWt, '.git'), `gitdir: ${symIdxGd}\n`)
    fs.symlinkSync(symIdxGd, path.join(symIdxGd, 'index'), 'junction')
    const symIdxF = path.join(symIdxWt, 's.ts')
    fs.writeFileSync(symIdxF, 's\n')
    expect(await readSafeInlineDiff(symIdxF, { noCache: true })).toMatchObject({ reason: 'outside_git_repo' })

    fs.rmSync(path.join(symIdxGd, 'index'), { recursive: true, force: true })
    expect(await readSafeInlineDiff(symIdxF, {
      noCache: true,
      execGit: async (args) => {
        if (args.includes('HEAD')) {
          return {
            ok: false,
            code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
            stdout: 'diff --git a/s.ts b/s.ts\n--- a/s.ts\n+++ b/s.ts\n@@ -1 +1 @@\n-a\n+b\n',
          }
        }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, truncated: true })
    expect(await readSafeInlineDiff(symIdxF, {
      noCache: true,
      hints: { deletions: 1 },
      execGit: async (args) => {
        if (args.includes('HEAD') || args.includes('log')) return { ok: false, code: '128', stdout: '' }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, mode: 'snapshot' })
    expect(await readSafeInlineDiff(symIdxF, {
      noCache: true,
      hints: { deletions: 1 },
      execGit: async (args) => {
        if (args.includes('HEAD')) return { ok: false, code: '128', stdout: '' }
        if (args.includes('--cached')) return { ok: false, code: '128', stdout: '' }
        if (args.includes('log')) {
          return {
            ok: false,
            code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
            stdout: 'diff --git a/s.ts b/s.ts\n--- a/s.ts\n+++ b/s.ts\n@@ -1 +1 @@\n-a\n+b\n',
          }
        }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, truncated: true })
    expect(await readSafeInlineDiff(symIdxF, {
      noCache: true,
      hints: { deletions: 1 },
      execGit: async (args) => {
        if (args.includes('HEAD') || args.includes('log')) return { ok: false, code: '128', stdout: '' }
        return { ok: true, code: null, stdout: '' }
      },
    })).toMatchObject({ ok: true, mode: 'snapshot' })

    vi.spyOn(fs.realpathSync, 'native')
      .mockImplementationOnce(() => { throw Object.assign(new Error('eio'), { code: 'EIO' }) })
      .mockImplementationOnce(() => { throw Object.assign(new Error('notdir'), { code: 'ENOTDIR' }) })
    expect(await readSafeInlineDiff(symIdxF, { noCache: true })).toMatchObject({ error: 'read_failed' })
    expect(await readSafeInlineDiff(symIdxF, { noCache: true })).toMatchObject({ error: 'not_found' })

    expect(parseInlineUnifiedDiff('diff --git /dev/null b/x.ts\n@@ -1 +1 @@\ncorrupt-ctx\n').blocked).toBe(false)
  })
})
