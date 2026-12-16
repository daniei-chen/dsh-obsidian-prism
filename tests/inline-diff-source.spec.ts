import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { parseInlineUnifiedDiff, readSafeInlineDiff, resetInlineDiffCache } from '../src/theme/host/inline-diff.ts'
import { PrismHostGateway } from '../src/theme/host/prism-gateway.ts'

async function postInlineDiff(gateway: PrismHostGateway, body: Record<string, unknown>) {
  const req = Readable.from([Buffer.from(JSON.stringify(body), 'utf8')], { objectMode: true }) as unknown as IncomingMessage
  const mutableReq = req as unknown as {
    method: string
    url: string
    headers: Record<string, string>
    socket: { remoteAddress: string }
  }
  mutableReq.method = 'POST'
  mutableReq.url = '/prism-api/inline-diff'
  mutableReq.headers = { host: '127.0.0.1:4173', 'x-prism-token': gateway.token }
  mutableReq.socket = { remoteAddress: '127.0.0.1' }

  const chunks: Buffer[] = []
  let statusCode = 0
  const res = new EventEmitter() as unknown as ServerResponse & {
    headersSent: boolean
    destroyed: boolean
    writableEnded: boolean
    writableFinished: boolean
    writeHead: (code: number) => ServerResponse
    end: (chunk?: Buffer | string) => ServerResponse
  }
  res.headersSent = false
  res.destroyed = false
  res.writableEnded = false
  res.writableFinished = false
  res.writeHead = (code) => {
    statusCode = code
    res.headersSent = true
    return res
  }
  res.end = (chunk) => {
    if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'))
    res.writableEnded = true
    res.writableFinished = true
    res.emit('finish')
    return res
  }

  await gateway.handleHttpRequest(req, res)
  return {
    statusCode,
    body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
  }
}

describe('Inline diff preview provenance', () => {
  it('reports the Git command that supplied the patch and distinguishes snapshots from confirmed untracked files', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'prism-inline-source-'))
    mkdirSync(join(dir.path, '.git'))
    const path = join(dir.path, 'example.ts')
    writeFileSync(path, '0123456789\n')
    const patch = 'diff --git a/example.ts b/example.ts\n@@ -1 +1 @@\n-before\n+after\n'
    for (const source of ['worktree', 'staged', 'last-commit', 'snapshot', 'untracked']) {
      const calls: string[][] = []
      const result = await readSafeInlineDiff(path, {
        noCache: true,
        hints: { additions: 1, deletions: 0 },
        maxLineChars: 8,
        execGit: async args => {
          calls.push([...args])
          if (source === 'staged' && args.includes('HEAD')) return { ok: false, code: '128', stdout: '' }
          const found = (source === 'worktree' && args.includes('HEAD'))
            || (source === 'staged' && args.includes('--cached'))
            || (source === 'last-commit' && args.includes('log'))
          const untracked = source === 'untracked' && args.includes('status')
          return { ok: true, code: null, stdout: found ? patch : untracked ? '?? example.ts\n' : '' }
        },
      })
      if (source === 'snapshot') {
        expect(result).toMatchObject({
          ok: true,
          mode: 'snapshot',
          source,
          totalLines: 1,
          lines: [{ kind: 'ctx', text: '0123456…', clipped: true }],
        })
        expect(calls.some(args => args.includes('log'))).toBe(true)
      } else if (source === 'untracked') {
        expect(result).toMatchObject({
          ok: true,
          mode: 'new-file',
          source,
          totalLines: 1,
          lines: [{ kind: 'add', text: '0123456…', clipped: true }],
        })
      } else {
        expect(result).toMatchObject({ ok: true, mode: 'git-diff', source, additions: 1, deletions: 1 })
        if (source === 'last-commit') expect(calls.some(args => args.includes('log'))).toBe(true)
      }
    }
  })

  it('suppresses last-commit fallback for isCreated and only treats untracked or created snapshots as new files', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'prism-inline-created-'))
    mkdirSync(join(dir.path, '.git'))
    const path = join(dir.path, 'created.ts')
    writeFileSync(path, 'alpha\nbeta\ngamma\ndelta\n')
    const calls: string[][] = []
    const execGit = async (args: readonly string[]) => {
      calls.push([...args])
      return { ok: true, code: null, stdout: '' }
    }

    const snapshot = await readSafeInlineDiff(path, {
      noCache: true,
      hints: { additions: 2, deletions: 0 },
      maxSnapshotLines: 2,
      execGit,
    })
    expect(snapshot).toMatchObject({
      ok: true,
      mode: 'snapshot',
      source: 'snapshot',
      truncated: true,
      totalLines: 4,
    })
    expect((snapshot as { lines: unknown[] }).lines).toHaveLength(2)
    expect(calls.some(args => args.includes('log'))).toBe(true)

    calls.length = 0
    const created = await readSafeInlineDiff(path, {
      noCache: true,
      hints: { additions: 2, deletions: 0, isCreated: true },
      maxSnapshotLines: 2,
      execGit,
    })
    expect(created).toMatchObject({
      ok: true,
      mode: 'new-file',
      source: 'snapshot',
      additions: 2,
      deletions: 0,
      truncated: true,
      totalLines: 4,
    })
    expect(calls.some(args => args.includes('log'))).toBe(false)
  })

  it('separates raw cache entries for identical paths and counts with different isCreated hints', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'prism-inline-cache-created-'))
    mkdirSync(join(dir.path, '.git'))
    const path = join(dir.path, 'cached.ts')
    writeFileSync(path, 'one\ntwo\n')
    let gitCalls = 0
    const execGit = async () => {
      gitCalls += 1
      return { ok: true, code: null, stdout: '' }
    }
    resetInlineDiffCache()
    try {
      const snapshot = await readSafeInlineDiff(path, {
        hints: { additions: 0, deletions: 0 },
        execGit,
      })
      const created = await readSafeInlineDiff(path, {
        hints: { additions: 0, deletions: 0, isCreated: true },
        execGit,
      })
      expect(snapshot).toMatchObject({ ok: true, mode: 'snapshot' })
      expect(created).toMatchObject({ ok: true, mode: 'new-file' })
      expect(gitCalls).toBe(4)
    } finally {
      resetInlineDiffCache()
    }
  })

  it('flags exact-step cumulative hunks with the exact-step bonus while preserving natural file order', () => {
    const result = parseInlineUnifiedDiff([
      'diff --git a/example.ts b/example.ts',
      '@@ -1,2 +1,2 @@',
      '-old-a',
      '-old-b',
      '+new-a',
      '+new-b',
      '@@ -10 +10,2 @@',
      '-old-c',
      '+new-c1',
      '+new-c2',
      '',
    ].join('\n'), { hints: { additions: 2, deletions: 1 } })

    expect(result).toMatchObject({
      blocked: false,
      cumulativeDiff: true,
      focusHunk: 1,
      focusedByHint: true,
      totalLines: 9,
      truncated: false,
    })
    expect(result.lines.filter(line => line.kind === 'hunk').map(line => line.text)).toEqual([
      '@@ -1,2 +1,2 @@',
      '@@ -10 +10,2 @@',
    ])
  })

  it('keeps natural order and reports a focus index relative to emitted hunks after truncation', () => {
    const result = parseInlineUnifiedDiff([
      'diff --git a/example.ts b/example.ts',
      '@@ -1,0 +1,3 @@',
      '+a1',
      '+a2',
      '+a3',
      '@@ -10,0 +10,1 @@',
      '+b1',
      '@@ -20,0 +20,2 @@',
      '+c1',
      '+c2',
      '@@ -30,0 +30,2 @@',
      '+d1',
      '+d2',
      '',
    ].join('\n'), { maxLines: 10, hints: { additions: 2, deletions: 0 } })

    expect(result).toMatchObject({
      cumulativeDiff: true,
      focusHunk: 1,
      focusedByHint: true,
      totalLines: 12,
      truncated: true,
    })
    expect(result.lines).toHaveLength(10)
    expect(result.lines.filter(line => line.kind === 'hunk').map(line => line.text)).toEqual([
      '@@ -1,0 +1,3 @@',
      '@@ -20,0 +20,2 @@',
      '@@ -30,0 +30,2 @@',
    ])
  })

  it('projects bounded cumulative and focus metadata through the host reader', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'prism-inline-projection-'))
    mkdirSync(join(dir.path, '.git'))
    const path = join(dir.path, 'projected.ts')
    writeFileSync(path, 'file\n')
    const rawDiff = [
      'diff --git a/projected.ts b/projected.ts',
      '@@ -1,0 +1,3 @@',
      '+a1',
      '+a2',
      '+a3',
      '@@ -10,0 +10,1 @@',
      '+b1',
      '@@ -20,0 +20,2 @@',
      '+c1',
      '+c2',
      '@@ -30,0 +30,2 @@',
      '+d1',
      '+d2',
      '',
    ].join('\n')
    const result = await readSafeInlineDiff(path, {
      noCache: true,
      maxDiffLines: 10,
      hints: { additions: 2, deletions: 0 },
      execGit: async args => ({
        ok: true,
        code: null,
        stdout: args.includes('HEAD') ? rawDiff : '',
      }),
    })

    expect(result).toMatchObject({
      ok: true,
      mode: 'git-diff',
      source: 'worktree',
      cumulativeDiff: true,
      focusHunk: 1,
      focused: true,
      totalLines: 12,
      truncated: true,
    })
    expect((result as { lines: unknown[] }).lines).toHaveLength(10)
  })

  it('parses gateway hints defensively and forwards isCreated only when explicitly true', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'prism-inline-gateway-'))
    mkdirSync(join(dir.path, '.git'))
    const path = join(dir.path, 'gateway.ts')
    writeFileSync(path, 'created\n')
    const gateway = new PrismHostGateway({
      token: 'a'.repeat(64),
      inlineDiffOptions: {
        noCache: true,
        execGit: async () => ({ ok: true, code: null, stdout: '' }),
      },
    })

    const created = await postInlineDiff(gateway, {
      uri: path,
      hints: { additions: 1, deletions: 0, isCreated: true },
    })
    expect(created.statusCode).toBe(200)
    expect(created.body).toMatchObject({ ok: true, mode: 'new-file', source: 'snapshot' })

    const malformed = await postInlineDiff(gateway, {
      uri: path,
      hints: { additions: '1', deletions: -1, isCreated: 'true' },
    })
    expect(malformed.statusCode).toBe(200)
    expect(malformed.body).toMatchObject({ ok: true, mode: 'snapshot', source: 'snapshot' })

    const arrayHints = await postInlineDiff(gateway, { uri: path, hints: [] })
    expect(arrayHints.statusCode).toBe(200)
    expect(arrayHints.body).toMatchObject({ ok: true, mode: 'snapshot', source: 'snapshot' })
  })

  it('keeps the character cap, avoids splitting surrogate pairs and distinguishes a literal ellipsis', () => {
    const result = parseInlineUnifiedDiff('@@ -1 +1 @@\n-123456…\n+123456😀more\n', { maxLineChars: 8 })
    expect(result.lines[1]).toEqual({ kind: 'del', sign: '-', ln: '1', text: '123456…' })
    expect(result.lines[2]).toEqual({ kind: 'add', sign: '+', ln: '1', text: '123456…', clipped: true })
    expect(result.lines.every(line => line.text.length <= 8)).toBe(true)
  })
})
