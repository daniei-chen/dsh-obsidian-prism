import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseInlineUnifiedDiff, readSafeInlineDiff } from '../src/theme/host/inline-diff.ts'

describe('Inline diff preview provenance', () => {
  it('reports the Git command that supplied the patch and distinguishes snapshots from confirmed untracked files', async () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'prism-inline-source-'))
    mkdirSync(join(dir.path, '.git'))
    const path = join(dir.path, 'example.ts')
    writeFileSync(path, '0123456789\n')
    const patch = 'diff --git a/example.ts b/example.ts\n@@ -1 +1 @@\n-before\n+after\n'
    for (const source of ['worktree', 'staged', 'last-commit', 'snapshot', 'untracked']) {
      const result = await readSafeInlineDiff(path, {
        noCache: true,
        hints: source === 'last-commit' ? { deletions: 1 } : { additions: 1 },
        maxLineChars: 8,
        execGit: async args => {
          if (source === 'staged' && args.includes('HEAD')) return { ok: false, code: '128', stdout: '' }
          const found = (source === 'worktree' && args.includes('HEAD'))
            || (source === 'staged' && args.includes('--cached'))
            || (source === 'last-commit' && args.includes('log'))
          const untracked = source === 'untracked' && args.includes('status')
          return { ok: true, code: null, stdout: found ? patch : untracked ? '?? example.ts\n' : '' }
        },
      })
      if (source === 'snapshot' || source === 'untracked') {
        expect(result).toMatchObject({ ok: true, mode: 'new-file', source, lines: [{ text: '0123456…', clipped: true }] })
      } else {
        expect(result).toMatchObject({ ok: true, mode: 'git-diff', source, additions: 1, deletions: 1 })
      }
    }
  })

  it('keeps the character cap, avoids splitting surrogate pairs and distinguishes a literal ellipsis', () => {
    const result = parseInlineUnifiedDiff('@@ -1 +1 @@\n-123456…\n+123456😀more\n', { maxLineChars: 8 })
    expect(result.lines[1]).toEqual({ kind: 'del', sign: '-', ln: '1', text: '123456…' })
    expect(result.lines[2]).toEqual({ kind: 'add', sign: '+', ln: '1', text: '123456…', clipped: true })
    expect(result.lines.every(line => line.text.length <= 8)).toBe(true)
  })
})
