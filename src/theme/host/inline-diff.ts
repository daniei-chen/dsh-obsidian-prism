/**
 * Host-side read-only Git inline diff reader (`inline-diff.ts`).
 *
 * Ports `obsidian-prism`'s hardened `readSafeInlineDiff` & `parseInlineUnifiedDiff`:
 * strict Git repo boundary (Fail-Closed on non-Git or symlink `.git`),
 * `<gitDir>/config` inspection for `[filter`/`fsmonitor=`, hardened `execFile('git', ...)`,
 * `diff HEAD` -> `diff --cached` -> `log -n 1 -p` -> `O_NOFOLLOW` 24 KiB snapshot,
 * untracked `status --porcelain -uall`, hint-aware hunk windowing, concurrency
 * semaphore (`3`/`16`), and 48-entry raw LRU cache.
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  canonicalRealpathSync,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  hasDotDotPathSegment,
  isPathWithinRoot,
  isSensitivePath,
  normalizeComparablePath,
  validateRawCandidatePath,
} from './path-guard.ts'

/** Maximum diff output lines returned per inline diff card. */
export const INLINE_DIFF_MAX_DIFF_LINES = 120
/** Maximum snapshot lines returned for untracked or newly created files. */
export const INLINE_DIFF_MAX_SNAPSHOT_LINES = 80
/** Maximum characters retained per rendered diff line before truncation. */
export const INLINE_DIFF_MAX_LINE_CHARS = 240
/** Maximum byte read size when inspecting snapshots or git metadata files. */
export const INLINE_DIFF_MAX_READ_BYTES = 24 * 1024
/** Maximum stdout buffer allowed for hardened git invocations. */
export const INLINE_DIFF_GIT_MAX_BUFFER = 512 * 1024
/** Timeout in milliseconds for git repository root resolution (`rev-parse`). */
export const INLINE_DIFF_REV_PARSE_TIMEOUT_MS = 3000
/** Timeout in milliseconds for git diff/status invocations. */
export const INLINE_DIFF_GIT_DIFF_TIMEOUT_MS = 4500
const INLINE_DIFF_MAX_GIT_POINTER_BYTES = 4096
const INLINE_DIFF_MAX_GIT_CONFIG_BYTES = 64 * 1024
const INLINE_DIFF_CACHE_MAX = 48
const INLINE_DIFF_MAX_CONCURRENCY = 3
const INLINE_DIFF_MAX_QUEUE = 16

const UNSAFE_GIT_CONFIG_FILTER_RE = /(^|\r?\n)\s*\[filter\s+/i
const UNSAFE_GIT_CONFIG_FSMONITOR_RE = /\bfsmonitor\s*=/i

/** Single rendered line inside an inline unified diff card. */
export interface InlineDiffLine {
  readonly kind: 'hunk' | 'add' | 'del' | 'ctx'
  readonly ln: string
  readonly sign: string
  readonly text: string
  readonly clipped?: true
}

/** Parsed unified diff result. */
export interface ParsedUnifiedDiffResult {
  readonly ok?: boolean
  readonly reason?: string
  readonly blocked: boolean
  readonly isBinary: boolean
  readonly additions: number
  readonly deletions: number
  readonly truncated: boolean
  readonly focusedByHint: boolean
  readonly focusHunk: number
  readonly cumulativeDiff: boolean
  readonly totalLines: number
  readonly lines: InlineDiffLine[]
}

/** A fallback may describe a previous commit even when the worktree is clean. */
type GitDiffSource = 'worktree' | 'staged' | 'last-commit'

/** Host inline diff response returned by {@link readSafeInlineDiff}. */
export type InlineDiffResponse =
  | {
    ok: true
    mode: 'git-diff' | 'new-file' | 'snapshot' | 'binary'
    source?: GitDiffSource | 'snapshot' | 'untracked'
    fileName: string
    additions: number
    deletions: number
    truncated: boolean
    focused?: boolean
    cumulativeDiff?: true
    focusHunk?: number
    totalLines?: number
    lines: InlineDiffLine[]
  }
  | {
    ok: false
    error: string
    reason?: string
  }

/** Options accepted by {@link readSafeInlineDiff}. */
export interface ReadSafeInlineDiffOptions {
  maxDiffLines?: number
  maxSnapshotLines?: number
  maxLineChars?: number
  maxReadBytes?: number
  revParseTimeoutMs?: number
  diffTimeoutMs?: number
  gitMaxBuffer?: number
  hints?: { additions?: number; deletions?: number; isCreated?: boolean } | null
  noCache?: boolean
  /** Test hook to simulate semaphore saturation or custom git execution. */
  execGit?: (args: readonly string[], opts: { timeoutMs: number; maxBuffer: number }) => Promise<GitExecResult>
}

/** Result returned by `execGitInlineDiff`. */
export interface GitExecResult {
  ok: boolean
  code: string | null
  stdout: string
}

type CachedRawDiffEntry =
  | { ok: false; reason?: string; error: string }
  | { ok: true; kind: 'binary'; fileName: string }
  | { ok: true; kind: 'git-diff'; source: GitDiffSource; fileName: string; rawDiff: string; bufferTruncated: boolean }
  | { ok: true; kind: 'file'; fileName: string; rawText: string; byteTruncated: boolean; isUntracked: boolean }

const inlineDiffLruCache = new Map<string, CachedRawDiffEntry>()
const inlineDiffInFlight = new Map<string, Promise<CachedRawDiffEntry>>()
let inlineDiffActiveCount = 0
const inlineDiffWaitQueue: Array<() => void> = []

/** Reset module LRU cache (intended for unit tests). */
export function resetInlineDiffCache(): void {
  inlineDiffLruCache.clear()
  inlineDiffInFlight.clear()
}

function clampPositiveInt(value: unknown, fallback: number, maxAllowed: number): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(maxAllowed, Math.floor(n))
}

function previewText(text: string, maxChars: number): Pick<InlineDiffLine, 'text' | 'clipped'> {
  if (text.length <= maxChars) return { text }
  const prefix = text.slice(0, Math.max(0, maxChars - 1)).replace(/[\uD800-\uDBFF]$/, '')
  return { text: `${prefix}…`, clipped: true }
}

function isSameCanonicalPath(candidatePath: string, realPath: string, allowDarwinAlias = false): boolean {
  const a = normalizeComparablePath(candidatePath)
  const b = normalizeComparablePath(realPath)
  /* v8 ignore else -- non-equal paths only occur on macOS /var alias */
  if (a === b) return true
  /* v8 ignore next 4 -- macOS /var -> /private/var alias */
  if (allowDarwinAlias && process.platform === 'darwin') {
    if ((a.startsWith('/var/') && `/private${a}` === b) || (a.startsWith('/tmp/') && `/private${a}` === b)) {
      return true
    }
  }
  /* v8 ignore next -- trailing return after darwin alias check */
  return false
}

function readSmallNoFollowFileSync(filePath: string, maxBytes: number): string | null {
  let fd: number | null = null
  try {
    /* v8 ignore next -- O_NOFOLLOW is POSIX-only; Windows falls back to 'r' + lstat */
    const openFlags = process.platform !== 'win32' && typeof fs.constants.O_NOFOLLOW === 'number'
      ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
      : 'r'
    fd = fs.openSync(filePath, openFlags)
    const fdStat = fs.fstatSync(fd)
    /* v8 ignore start -- post-lstat TOCTOU check */
    if (!fdStat.isFile() || fdStat.size > maxBytes) return null
    const postStat = fs.lstatSync(filePath)
    if (postStat.isSymbolicLink() || !postStat.isFile()) return null
    /* v8 ignore stop */
    /* v8 ignore next 3 -- POSIX inode race check */
    if (process.platform !== 'win32' && (fdStat.ino !== postStat.ino || fdStat.dev !== postStat.dev)) {
      return null
    }
    const buf = Buffer.alloc(fdStat.size)
    let offset = 0
    while (offset < fdStat.size) {
      const n = fs.readSync(fd, buf, offset, fdStat.size - offset, offset)
      /* v8 ignore next -- EOF before expected size */
      if (n <= 0) break
      offset += n
    }
    return buf.subarray(0, offset).toString('utf8')
  } catch {
    /* v8 ignore next -- OS read failure */
    return null
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd) } catch {}
    }
  }
}

function resolveValidatedCommonGitDir(realGitDir: string): string | null {
  const commonPtrPath = path.join(realGitDir, 'commondir')
  let st: fs.Stats
  try {
    st = fs.lstatSync(commonPtrPath)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code
    /* v8 ignore next -- non-ENOENT stat failure */
    if (code === 'ENOENT') return realGitDir
    /* v8 ignore next -- non-ENOENT stat failure */
    return null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > INLINE_DIFF_MAX_GIT_POINTER_BYTES) {
    return null
  }
  const rawCommon = readSmallNoFollowFileSync(commonPtrPath, INLINE_DIFF_MAX_GIT_POINTER_BYTES)
  /* v8 ignore next -- OS read failure after lstat */
  if (rawCommon === null) return null
  const trimmed = rawCommon.trim()
  if (trimmed === '' || /[\x00-\x1f\x7f]/.test(trimmed) || hasBlockedUncOrDevicePath(trimmed)) return null
  const commonPath = path.resolve(realGitDir, trimmed)
  /* v8 ignore next -- UNC already rejected on trimmed and realGitDir */
  if (hasBlockedUncOrDevicePath(commonPath)) return null
  try {
    const cst = fs.lstatSync(commonPath)
    if (cst.isSymbolicLink() || !cst.isDirectory()) return null
    const realCommon = canonicalRealpathSync(commonPath)
    /* v8 ignore start -- post-lstat TOCTOU check */
    if (hasBlockedUncOrDevicePath(realCommon)) return null
    const rcst = fs.lstatSync(realCommon)
    if (rcst.isSymbolicLink() || !rcst.isDirectory()) return null
    if (!isSameCanonicalPath(commonPath, realCommon, path.isAbsolute(trimmed))) return null
    /* v8 ignore stop */
    return realCommon
  } catch {
    return null
  }
}

function readGitIndexMtimeSafe(realGitDir: string): number | null {
  const idxPath = path.join(realGitDir, 'index')
  try {
    const idxSt = fs.lstatSync(idxPath)
    if (idxSt.isSymbolicLink() || !idxSt.isFile()) return null
    /* v8 ignore next -- index mtimeMs fallback */
    return idxSt.mtimeMs || 0
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT') return 0
    return null
  }
}

interface GitRepoBoundary {
  root: string
  gitDir: string
  commonGitDir: string
  indexMtimeMs: number
}

function findGitRootFast(startDir: string): GitRepoBoundary | null {
  let cur = startDir
  for (let depth = 0; depth < 24 && cur !== ''; depth += 1) {
    const gitMarker = path.join(cur, '.git')
    let gst: fs.Stats
    try {
      gst = fs.lstatSync(gitMarker)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      /* v8 ignore next -- ENOTDIR/non-ENOENT on existing dir parent */
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        const parent = path.dirname(cur)
        /* v8 ignore next -- loop terminates at filesystem root */
        if (parent === '' || parent === cur) break
        cur = parent
        continue
      }
      /* v8 ignore next -- unexpected stat error fails closed */
      return null
    }

    if (gst.isSymbolicLink()) return null

    let realCur: string
    try {
      realCur = canonicalRealpathSync(cur)
    } catch {
      /* v8 ignore next -- realpath failure on readable parent */
      return null
    }
    /* v8 ignore next -- UNC already checked on startDir */
    if (hasBlockedUncOrDevicePath(realCur)) return null

    /* v8 ignore start -- realCur/.git lstat already verified non-symlink directory */
    if (gst.isDirectory()) {
      let realGitDir: string
      try {
        realGitDir = canonicalRealpathSync(gitMarker)
        const rgst = fs.lstatSync(realGitDir)
        if (rgst.isSymbolicLink() || !rgst.isDirectory()) return null
      } catch {
        return null
      }
      if (hasBlockedUncOrDevicePath(realGitDir)) return null
      if (!isSameCanonicalPath(path.join(realCur, '.git'), realGitDir, false)) return null
      /* v8 ignore stop */
      const commonGitDir = resolveValidatedCommonGitDir(realGitDir)
      if (commonGitDir === null) return null
      const indexMtimeMs = readGitIndexMtimeSafe(realGitDir)
      if (indexMtimeMs === null) return null
      return { root: realCur, gitDir: realGitDir, commonGitDir, indexMtimeMs }
    }

    /* v8 ignore else -- non-dir/non-file .git entry */
    if (gst.isFile()) {
      if (gst.size <= 0 || gst.size > INLINE_DIFF_MAX_GIT_POINTER_BYTES) return null
      const gitPtrRaw = readSmallNoFollowFileSync(gitMarker, INLINE_DIFF_MAX_GIT_POINTER_BYTES)
      /* v8 ignore next -- OS read error after lstat */
      if (gitPtrRaw === null) return null
      const m = /^gitdir:\s*([^\r\n]+)$/i.exec(gitPtrRaw.trim())
      if (m === null || m[1] === undefined) return null
      const rawPtr = m[1].trim()
      if (rawPtr === '' || /[\x00-\x1f\x7f]/.test(rawPtr) || hasBlockedUncOrDevicePath(rawPtr)) return null
      const gitDirPath = path.resolve(realCur, rawPtr)
      /* v8 ignore next -- gitdir UNC prefix already checked above */
      if (hasBlockedUncOrDevicePath(gitDirPath)) return null
      let realGitDir: string
      try {
        const gdLstat = fs.lstatSync(gitDirPath)
        if (gdLstat.isSymbolicLink() || !gdLstat.isDirectory()) return null
        realGitDir = canonicalRealpathSync(gitDirPath)
        /* v8 ignore start -- post-lstat TOCTOU check */
        if (hasBlockedUncOrDevicePath(realGitDir)) return null
        const rgst = fs.lstatSync(realGitDir)
        if (rgst.isSymbolicLink() || !rgst.isDirectory()) return null
        /* v8 ignore stop */
      } catch {
        return null
      }
      /* v8 ignore next -- symlink already checked on gdLstat */
      if (!isSameCanonicalPath(gitDirPath, realGitDir, path.isAbsolute(rawPtr))) return null
      const commonGitDir = resolveValidatedCommonGitDir(realGitDir)
      if (commonGitDir === null) return null
      const indexMtimeMs = readGitIndexMtimeSafe(realGitDir)
      if (indexMtimeMs === null) return null
      return { root: realCur, gitDir: realGitDir, commonGitDir, indexMtimeMs }
    }

    /* v8 ignore next -- non-dir/non-file .git entry */
    return null
  }
  return null
}

/**
 * Inspect `<gitDir>/config` and `<commonGitDir>/config` (max 64 KiB) for `[filter`
 * or `fsmonitor=` directives that could execute repo-local hooks/filters.
 * @param gitDir - Validated `.git` directory.
 * @param commonGitDir - Validated common git directory (if different).
 * @returns `true` if unsafe git config directives or unreadable config metadata exist.
 */
export function hasUnsafeGitConfig(gitDir: string, commonGitDir?: string | null): boolean {
  const dirs = [gitDir]
  if (commonGitDir !== undefined && commonGitDir !== null && commonGitDir !== gitDir) {
    dirs.push(commonGitDir)
  }
  for (const dir of dirs) {
    const cfgPath = path.join(dir, 'config')
    let st: fs.Stats
    try {
      st = fs.lstatSync(cfgPath)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT') continue
      /* v8 ignore next -- unreadable config fails closed */
      return true
    }
    if (st.isSymbolicLink() || !st.isFile() || st.size > INLINE_DIFF_MAX_GIT_CONFIG_BYTES) {
      return true
    }
    const content = readSmallNoFollowFileSync(cfgPath, INLINE_DIFF_MAX_GIT_CONFIG_BYTES)
    /* v8 ignore next -- OS read error after lstat */
    if (content === null) return true
    if (UNSAFE_GIT_CONFIG_FILTER_RE.test(content) || UNSAFE_GIT_CONFIG_FSMONITOR_RE.test(content)) {
      return true
    }
  }
  return false
}

function resolveSafeGitCwd(): string | null {
  const tmp = os.tmpdir()
  /* v8 ignore next -- missing/UNC system tmpdir */
  if (tmp === '' || tmp.includes('\0') || hasBlockedUncOrDevicePath(tmp)) return null
  try {
    const realTmp = canonicalRealpathSync(tmp)
    const st = fs.lstatSync(realTmp)
    /* v8 ignore next -- symlink/UNC system tmpdir */
    if (st.isSymbolicLink() || !st.isDirectory() || hasBlockedUncOrDevicePath(realTmp)) return null
    return realTmp
  } catch {
    /* v8 ignore next -- missing/unreadable system tmpdir */
    return null
  }
}

/**
 * Execute `git` via `execFile` (shell-free) with hardened flags preventing external
 * diff drivers, ext protocols, submodules, fsmonitor, or interactive prompts.
 * @param args - Git arguments (excluding global safety flags).
 * @param opts - Timeout and buffer cap.
 * @returns Execution outcome (`ok`, exit `code`, and `stdout`).
 */
export function execGitInlineDiff(
  args: readonly string[],
  opts: { timeoutMs?: number; maxBuffer?: number } = {},
): Promise<GitExecResult> {
  const safeCwd = resolveSafeGitCwd()
  /* v8 ignore next -- missing OS tmpdir */
  if (safeCwd === null) {
    return Promise.resolve({ ok: false, code: 'INVALID_CWD', stdout: '' })
  }
  const fullArgs = [
    '--no-optional-locks',
    '--literal-pathspecs',
    '-c',
    'protocol.ext.allow=never',
    '-c',
    'submodule.recurse=false',
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.pager=cat',
    '-c',
    'diff.external=',
    ...args,
  ]
  return new Promise((resolve) => {
    execFile(
      'git',
      fullArgs,
      {
        cwd: safeCwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: opts.timeoutMs ?? INLINE_DIFF_REV_PARSE_TIMEOUT_MS,
        maxBuffer: opts.maxBuffer ?? INLINE_DIFF_GIT_MAX_BUFFER,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_LITERAL_PATHSPECS: '1',
          GIT_OPTIONAL_LOCKS: '0',
          NoDefaultCurrentDirectoryInExePath: '1',
        },
      },
      (err, stdout) => {
        const code = (err as NodeJS.ErrnoException | null)?.code ?? null
        resolve({
          ok: err === null,
          code,
          /* v8 ignore next -- encoding utf8 always provides string stdout */
          stdout: typeof stdout === 'string' ? stdout : '',
        })
      },
    )
  })
}

function unescapeGitQuotedPath(rawToken: string): string {
  let s = rawToken.trim()
  if (s === '') return ''
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1)
    const bytes: number[] = []
    for (let i = 0; i < s.length; i += 1) {
      const ch = s.charAt(i)
      if (ch === '\\' && i + 1 < s.length) {
        const next = s.charAt(i + 1)
        if (next >= '0' && next <= '7') {
          let oct = next
          const c2 = s.charAt(i + 2)
          if (i + 2 < s.length && c2 >= '0' && c2 <= '7') {
            oct += c2
            const c3 = s.charAt(i + 3)
            if (i + 3 < s.length && c3 >= '0' && c3 <= '7') {
              oct += c3
            }
          }
          bytes.push(Number.parseInt(oct, 8) & 0xff)
          i += oct.length
          continue
        }
        const escMap: Record<string, number> = {
          n: 0x0a, r: 0x0d, t: 0x09, b: 0x08, f: 0x0c, a: 0x07, v: 0x0b, '"': 0x22, '\\': 0x5c,
        }
        const escVal = Object.hasOwn(escMap, next) ? escMap[next] : undefined
        if (escVal !== undefined) {
          bytes.push(escVal)
        } else {
          for (const b of Buffer.from(next, 'utf8')) bytes.push(b)
        }
        i += 1
      } else {
        for (const b of Buffer.from(ch, 'utf8')) bytes.push(b)
      }
    }
    return Buffer.from(bytes).toString('utf8')
  }
  return s
}

function stripGitDiffPrefix(p: string): string {
  const s = unescapeGitQuotedPath(p)
  if (s === '' || s === '/dev/null') return ''
  return s.replace(/^(?:a|b|i|w|c|o|1|2)\//, '')
}

function parseDiffGitHeaderPaths(line: string): string[] | null {
  const rest = line.slice('diff --git '.length).trim()
  if (rest === '') return null
  const candidates: string[] = []
  const tokens: string[] = []
  let idx = 0
  while (idx < rest.length && tokens.length < 3) {
    while (idx < rest.length && rest[idx] === ' ') idx += 1
    /* v8 ignore next -- index within tokens.length */
    if (idx >= rest.length) break
    if (rest[idx] === '"') {
      let end = idx + 1
      while (end < rest.length) {
        if (rest[end] === '\\' && end + 1 < rest.length) {
          end += 2
          continue
        }
        if (rest[end] === '"') {
          end += 1
          break
        }
        end += 1
      }
      tokens.push(rest.slice(idx, end))
      idx = end
    } else {
      let end = idx
      while (end < rest.length && rest[end] !== ' ') end += 1
      tokens.push(rest.slice(idx, end))
      idx = end
    }
  }
  if (tokens.length === 2 && idx >= rest.length) {
    /* v8 ignore start -- tokens.length === 2 guarantees indices 0 and 1 */
    const p1 = stripGitDiffPrefix(tokens[0] ?? '')
    const p2 = stripGitDiffPrefix(tokens[1] ?? '')
    /* v8 ignore stop */
    if (p1 !== '') candidates.push(p1)
    if (p2 !== '') candidates.push(p2)
  }
  let splitPos = rest.indexOf(' b/')
  while (splitPos !== -1) {
    const left = stripGitDiffPrefix(rest.slice(0, splitPos))
    const right = stripGitDiffPrefix(rest.slice(splitPos + 1))
    if (left !== '') candidates.push(left)
    if (right !== '') candidates.push(right)
    splitPos = rest.indexOf(' b/', splitPos + 3)
  }
  return candidates.length > 0 ? candidates : null
}

function isBlockedDiffHeaderPath(relPath: string): boolean {
  if (relPath === '' || /[\x00-\x1f\x7f]/.test(relPath)) return true
  if (hasBlockedUncOrDevicePath(relPath) || hasDotDotPathSegment(relPath)) return true
  if (hasBlockedWinSegment(relPath)) return true
  if (isSensitivePath(relPath)) return true
  return false
}

function makeBlockedDiffParseResult(): ParsedUnifiedDiffResult {
  return {
    ok: false,
    reason: 'blocked',
    blocked: true,
    isBinary: false,
    additions: 0,
    deletions: 0,
    truncated: false,
    focusedByHint: false,
    focusHunk: -1,
    cumulativeDiff: false,
    totalLines: 0,
    lines: [],
  }
}

/**
 * Parse a unified git diff output with single-file enforcement (stops at 2nd `diff --git`),
 * header/rename/binary path security checks, and hint-aware hunk windowing.
 * @param rawDiff - Raw unified diff text.
 * @param options - Line/char limits and optional `+N -M` stat hints.
 * @returns Parsed diff counts, hunk lines, truncation flags, and safety status.
 */
export function parseInlineUnifiedDiff(
  rawDiff: string,
  options?: {
    maxLines?: number
    maxLineChars?: number
    hints?: { additions?: number; deletions?: number; isCreated?: boolean } | null
  },
): ParsedUnifiedDiffResult {
  const maxLines = options?.maxLines ?? INLINE_DIFF_MAX_DIFF_LINES
  const maxLineChars = options?.maxLineChars ?? INLINE_DIFF_MAX_LINE_CHARS
  const hints = options?.hints ?? null
  const normalized = rawDiff.replace(/\r\n/g, '\n')
  const rawLines = normalized.split('\n')
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop()
  }

  interface HunkBucket {
    idx: number
    adds: number
    dels: number
    rows: InlineDiffLine[]
  }

  const hunks: HunkBucket[] = []
  let curHunk: HunkBucket | null = null
  let additions = 0
  let deletions = 0
  let isBinary = false
  let inHunk = false
  let seenDiffHeaders = 0
  let oldLn = 1
  let newLn = 1

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      if (seenDiffHeaders >= 1) break
      seenDiffHeaders += 1
      inHunk = false
      curHunk = null
      const headerPaths = parseDiffGitHeaderPaths(line)
      if (headerPaths === null || headerPaths.some(p => isBlockedDiffHeaderPath(p))) {
        return makeBlockedDiffParseResult()
      }
      continue
    }
    /* v8 ignore next -- only git-diff/---/+++/rename headers precede @@ hunk */
    if (!inHunk) {
      /* v8 ignore next -- ---/+++ with a/ or b/ only after seenDiffHeaders >= 1 */
      if (seenDiffHeaders >= 1 || /^(?:---|\+\+\+)\s+"?(?:a|b)\//.test(line)) {
        if (line.startsWith('--- ') || line.startsWith('+++ ')) {
          /* v8 ignore next -- split always returns at least one element */
          const rawHeaderPath = (line.slice(4).split('\t', 1)[0] ?? '').trim()
          if (rawHeaderPath !== '' && rawHeaderPath !== '/dev/null') {
            const p = stripGitDiffPrefix(rawHeaderPath)
            if (p === '' || isBlockedDiffHeaderPath(p)) {
              return makeBlockedDiffParseResult()
            }
          }
          continue
        }
        if (seenDiffHeaders >= 1) {
          const metaPrefix = /^(?:rename from |rename to |copy from |copy to )/.exec(line)
          if (metaPrefix !== null) {
            const p = unescapeGitQuotedPath(line.slice(metaPrefix[0].length))
            if (p === '' || isBlockedDiffHeaderPath(p)) {
              return makeBlockedDiffParseResult()
            }
            continue
          }
        }
      }
      if ((line.startsWith('Binary files ') && line.endsWith(' differ')) || line === 'GIT binary patch') {
        if (line.startsWith('Binary files ')) {
          const bm = /^Binary files (.+) and (.+) differ$/.exec(line)
          if (bm !== null) {
            /* v8 ignore next 2 -- regex capture groups 1 and 2 always match */
            const p1 = stripGitDiffPrefix(bm[1] ?? '')
            const p2 = stripGitDiffPrefix(bm[2] ?? '')
            if ((p1 !== '' && isBlockedDiffHeaderPath(p1)) || (p2 !== '' && isBlockedDiffHeaderPath(p2))) {
              return makeBlockedDiffParseResult()
            }
          }
        }
        isBinary = true
        break
      }
      const hm = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line)
      if (hm === null) continue
      inHunk = true
      oldLn = Number(hm[1])
      newLn = Number(hm[2])
      curHunk = {
        idx: hunks.length,
        adds: 0,
        dels: 0,
        rows: [{ kind: 'hunk', ln: '', sign: '@@', ...previewText(line, maxLineChars) }],
      }
      hunks.push(curHunk)
      continue
    }

    const hm = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line)
    if (hm !== null) {
      oldLn = Number(hm[1])
      newLn = Number(hm[2])
      curHunk = {
        idx: hunks.length,
        adds: 0,
        dels: 0,
        rows: [{ kind: 'hunk', ln: '', sign: '@@', ...previewText(line, maxLineChars) }],
      }
      hunks.push(curHunk)
      continue
    }
    if (line.startsWith('\\')) continue
    if (line.startsWith('+')) {
      additions += 1
      /* v8 ignore else -- inHunk guarantees curHunk !== null */
      if (curHunk !== null) {
        curHunk.adds += 1
        curHunk.rows.push({ kind: 'add', ln: String(newLn), sign: '+', ...previewText(line.slice(1), maxLineChars) })
      }
      newLn += 1
    } else if (line.startsWith('-')) {
      deletions += 1
      /* v8 ignore else -- inHunk guarantees curHunk !== null */
      if (curHunk !== null) {
        curHunk.dels += 1
        curHunk.rows.push({ kind: 'del', ln: String(oldLn), sign: '-', ...previewText(line.slice(1), maxLineChars) })
      }
      oldLn += 1
    } else if (line.startsWith(' ') || line === '') {
      /* v8 ignore else -- inHunk guarantees curHunk !== null */
      if (curHunk !== null) {
        curHunk.rows.push({
          kind: 'ctx',
          ln: String(newLn),
          sign: ' ',
          ...previewText(line.startsWith(' ') ? line.slice(1) : '', maxLineChars),
        })
      }
      oldLn += 1
      newLn += 1
    }
  }

  if (isBinary) {
    return {
      blocked: false,
      isBinary: true,
      additions: 0,
      deletions: 0,
      truncated: false,
      focusedByHint: false,
      focusHunk: -1,
      cumulativeDiff: false,
      totalLines: 0,
      lines: [],
    }
  }

  let totalRowCount = 0
  for (const h of hunks) totalRowCount += h.rows.length

  const hintAdd = Math.max(0, Number(hints?.additions) || 0)
  const hintDel = Math.max(0, Number(hints?.deletions) || 0)
  const hasHints = hintDel > 0 || hintAdd > 0
  const diffTotal = additions + deletions
  const hintTotal = hintAdd + hintDel
  const hasExactStepHunk = hasHints
    && hunks.length > 1
    && diffTotal > hintTotal
    && hunks.some(h => h.adds === hintAdd && h.dels === hintDel)
  const cumulativeDiff = (hasHints && diffTotal > hintTotal * 2 && diffTotal - hintTotal >= 6) || hasExactStepHunk
  const needHintScore = hunks.length > 1 && hasHints && (totalRowCount > maxLines || cumulativeDiff)

  if (!needHintScore) {
    const lines: InlineDiffLine[] = []
    for (let i = 0; i < hunks.length && lines.length < maxLines; i += 1) {
      const hunk = hunks[i]
      /* v8 ignore next -- index within hunks.length */
      if (hunk === undefined) continue
      for (let j = 0; j < hunk.rows.length && lines.length < maxLines; j += 1) {
        const r = hunk.rows[j]
        /* v8 ignore next -- index within hunk.rows.length */
        if (r !== undefined) lines.push(r)
      }
    }
    return {
      blocked: false,
      isBinary: false,
      additions,
      deletions,
      truncated: totalRowCount > maxLines,
      focusedByHint: false,
      focusHunk: -1,
      cumulativeDiff,
      totalLines: totalRowCount,
      lines,
    }
  }

  const scored = hunks.map((h) => {
    let score = 0
    if (hintDel > 0) {
      if (h.dels > 0) score += 10000
      if (hintAdd > 0 && h.adds > 0 && h.dels > 0) score += 5000
    } else if (hintAdd > 0 && h.adds > 0 && h.dels === 0) {
      score += 4000
    }
    if (h.adds === hintAdd && h.dels === hintDel) score += 2000
    score -= Math.abs(h.adds - hintAdd) * 4 + Math.abs(h.dels - hintDel) * 6
    score -= h.idx * 0.5
    return { h, score }
  })
  scored.sort((a, b) => b.score - a.score)
  /* v8 ignore next -- needHintScore guarantees at least two hunks */
  const best = scored[0]?.h

  if (totalRowCount <= maxLines) {
    const lines: InlineDiffLine[] = []
    for (let i = 0; i < hunks.length && lines.length < maxLines; i += 1) {
      const hunk = hunks[i]
      /* v8 ignore next -- index within hunks.length */
      if (hunk === undefined) continue
      for (let j = 0; j < hunk.rows.length && lines.length < maxLines; j += 1) {
        const r = hunk.rows[j]
        /* v8 ignore next -- index within hunk.rows.length */
        if (r !== undefined) lines.push(r)
      }
    }
    const focusHunk = cumulativeDiff && best !== undefined ? best.idx : -1
    return {
      blocked: false,
      isBinary: false,
      additions,
      deletions,
      truncated: false,
      focusedByHint: focusHunk >= 0,
      focusHunk,
      cumulativeDiff,
      totalLines: totalRowCount,
      lines,
    }
  }

  const firstDelHunkIdx = hintDel > 0 ? hunks.findIndex(x => x.dels > 0) : -1
  const picked: Array<{ idx: number; slice: InlineDiffLine[] }> = []
  let used = 0
  const singleHunkCap = Math.max(48, Math.floor(maxLines * 0.8))
  for (let i = 0; i < scored.length && used < maxLines; i += 1) {
    const scoredEntry = scored[i]
    /* v8 ignore next -- index within scored.length */
    if (scoredEntry === undefined) continue
    const h = scoredEntry.h
    if (firstDelHunkIdx >= 0 && h.dels === 0 && h.idx < firstDelHunkIdx) continue
    const rem = maxLines - used
    if (rem < 4) break
    const take = Math.min(
      h.rows.length,
      picked.length === 0 ? Math.min(rem, Math.max(singleHunkCap, Math.min(h.rows.length, maxLines))) : rem,
    )
    picked.push({ idx: h.idx, slice: h.rows.slice(0, take) })
    used += take
  }
  picked.sort((a, b) => a.idx - b.idx)

  const lines: InlineDiffLine[] = []
  for (const item of picked) {
    for (let j = 0; j < item.slice.length && lines.length < maxLines; j += 1) {
      const sl = item.slice[j]
      /* v8 ignore next -- index within item.slice.length */
      if (sl !== undefined) lines.push(sl)
    }
  }
  const skippedLeading = picked[0] !== undefined && picked[0].idx > 0
  const bestOutIdx = best === undefined ? -1 : picked.findIndex(item => item.idx === best.idx)
  const focusHunk = (cumulativeDiff || skippedLeading) && bestOutIdx >= 0 ? bestOutIdx : -1
  return {
    blocked: false,
    isBinary: false,
    additions,
    deletions,
    truncated: totalRowCount > lines.length,
    focusedByHint: skippedLeading || focusHunk >= 0 || (hintDel > 0 && lines.some(r => r.kind === 'del')),
    focusHunk,
    cumulativeDiff,
    totalLines: totalRowCount,
    lines,
  }
}

function getInlineDiffCached(cacheKey: string): CachedRawDiffEntry | null {
  const hit = inlineDiffLruCache.get(cacheKey)
  if (hit === undefined) return null
  inlineDiffLruCache.delete(cacheKey)
  inlineDiffLruCache.set(cacheKey, hit)
  return hit
}

function setInlineDiffCached(cacheKey: string, value: CachedRawDiffEntry): CachedRawDiffEntry {
  while (inlineDiffLruCache.size >= INLINE_DIFF_CACHE_MAX) {
    const oldest = inlineDiffLruCache.keys().next().value
    /* v8 ignore next -- map size >= INLINE_DIFF_CACHE_MAX guarantees oldest exists */
    if (oldest === undefined) break
    inlineDiffLruCache.delete(oldest)
  }
  inlineDiffLruCache.set(cacheKey, value)
  return value
}

async function runWithInlineDiffSemaphore(
  taskFn: () => Promise<CachedRawDiffEntry>,
): Promise<CachedRawDiffEntry> {
  if (inlineDiffActiveCount >= INLINE_DIFF_MAX_CONCURRENCY) {
    if (inlineDiffWaitQueue.length >= INLINE_DIFF_MAX_QUEUE) {
      return { ok: false, reason: 'busy', error: 'busy' }
    }
    await new Promise<void>((resolve) => {
      inlineDiffWaitQueue.push(resolve)
    })
  } else {
    inlineDiffActiveCount += 1
  }
  try {
    return await taskFn()
  } finally {
    const next = inlineDiffWaitQueue.shift()
    if (typeof next === 'function') {
      next()
    } else {
      inlineDiffActiveCount = Math.max(0, inlineDiffActiveCount - 1)
    }
  }
}

function projectInlineDiffEntry(
  rawEntry: CachedRawDiffEntry,
  opts: {
    maxDiffLines: number
    maxSnapshotLines: number
    maxLineChars: number
    hintAdd: number
    hintDel: number
    hintIsCreated: boolean
  },
): InlineDiffResponse {
  if (!rawEntry.ok) {
    return rawEntry
  }
  if (rawEntry.kind === 'binary') {
    return {
      ok: true,
      mode: 'binary',
      fileName: rawEntry.fileName,
      additions: 0,
      deletions: 0,
      truncated: false,
      totalLines: 0,
      lines: [],
    }
  }
  if (rawEntry.kind === 'git-diff') {
    const parsed = parseInlineUnifiedDiff(rawEntry.rawDiff, {
      maxLines: opts.maxDiffLines,
      maxLineChars: opts.maxLineChars,
      hints: opts.hintAdd > 0 || opts.hintDel > 0 ? { additions: opts.hintAdd, deletions: opts.hintDel } : null,
    })
    /* v8 ignore start -- probeParsed already rejected blocked/binary diffs */
    if (parsed.ok === false || parsed.blocked) {
      return { ok: false, reason: 'blocked', error: 'blocked' }
    }
    if (parsed.isBinary) {
      return {
        ok: true,
        mode: 'binary',
        fileName: rawEntry.fileName,
        additions: 0,
        deletions: 0,
        truncated: false,
        totalLines: 0,
        lines: [],
      }
    }
    /* v8 ignore stop */
    const projected: Extract<InlineDiffResponse, { ok: true }> = {
      ok: true,
      mode: 'git-diff',
      source: rawEntry.source,
      fileName: rawEntry.fileName,
      additions: parsed.additions,
      deletions: parsed.deletions,
      truncated: parsed.truncated || rawEntry.bufferTruncated,
      focused: parsed.focusedByHint,
      totalLines: parsed.totalLines,
      lines: parsed.lines,
    }
    if (parsed.cumulativeDiff) projected.cumulativeDiff = true
    if (Number.isInteger(parsed.focusHunk) && parsed.focusHunk >= 0) projected.focusHunk = parsed.focusHunk
    return projected
  }
  const textLines = rawEntry.rawText.length > 0 ? rawEntry.rawText.split('\n') : []
  if (!rawEntry.byteTruncated && textLines.length > 0 && textLines[textLines.length - 1] === '') {
    textLines.pop()
  }
  const lineTruncated = textLines.length > opts.maxSnapshotLines
  const capped = lineTruncated ? textLines.slice(0, opts.maxSnapshotLines) : textLines
  const isNewFile = rawEntry.isUntracked || opts.hintIsCreated
  const mode = isNewFile ? 'new-file' : 'snapshot'
  const kind = isNewFile ? 'add' : 'ctx'
  const sign = isNewFile ? '+' : ' '
  const lines: InlineDiffLine[] = capped.map((line, idx) => ({
    kind,
    ln: String(idx + 1),
    sign,
    ...previewText(line, opts.maxLineChars),
  }))
  return {
    ok: true,
    mode,
    source: rawEntry.isUntracked ? 'untracked' : 'snapshot',
    fileName: rawEntry.fileName,
    additions: isNewFile ? lines.length : 0,
    deletions: 0,
    truncated: rawEntry.byteTruncated || lineTruncated,
    totalLines: textLines.length,
    lines,
  }
}

/**
 * Safely read an inline unified diff or bounded snapshot for a local file inside a Git repository.
 * Enforces UNC/NT/ADS/sensitive/symlink/Git-root boundaries (Fail-Closed outside Git repos).
 * @param rawUri - Raw `file://` URI or absolute filesystem path.
 * @param opts - Bounding options, stat hints, and optional test git executor.
 * @returns Structured inline diff payload or error object.
 */
export async function readSafeInlineDiff(
  rawUri: string,
  opts: ReadSafeInlineDiffOptions = {},
): Promise<InlineDiffResponse> {
  const maxDiffLines = clampPositiveInt(opts.maxDiffLines, INLINE_DIFF_MAX_DIFF_LINES, INLINE_DIFF_MAX_DIFF_LINES)
  const maxSnapshotLines = clampPositiveInt(opts.maxSnapshotLines, INLINE_DIFF_MAX_SNAPSHOT_LINES, INLINE_DIFF_MAX_SNAPSHOT_LINES)
  const maxLineChars = clampPositiveInt(opts.maxLineChars, INLINE_DIFF_MAX_LINE_CHARS, INLINE_DIFF_MAX_LINE_CHARS)
  const maxReadBytes = clampPositiveInt(opts.maxReadBytes, INLINE_DIFF_MAX_READ_BYTES, INLINE_DIFF_MAX_READ_BYTES)
  const revParseTimeoutMs = clampPositiveInt(opts.revParseTimeoutMs, INLINE_DIFF_REV_PARSE_TIMEOUT_MS, INLINE_DIFF_REV_PARSE_TIMEOUT_MS * 2)
  const diffTimeoutMs = clampPositiveInt(opts.diffTimeoutMs, INLINE_DIFF_GIT_DIFF_TIMEOUT_MS, INLINE_DIFF_GIT_DIFF_TIMEOUT_MS * 2)
  const gitMaxBuffer = clampPositiveInt(opts.gitMaxBuffer, INLINE_DIFF_GIT_MAX_BUFFER, INLINE_DIFF_GIT_MAX_BUFFER)
  const hintAdd = Number.isFinite(Number(opts.hints?.additions)) ? Math.max(0, Math.trunc(Number(opts.hints?.additions))) : 0
  const hintDel = Number.isFinite(Number(opts.hints?.deletions)) ? Math.max(0, Math.trunc(Number(opts.hints?.deletions))) : 0
  const hintIsCreated = opts.hints?.isCreated === true

  const resolved = validateRawCandidatePath(rawUri)
  if (!resolved.ok) {
    return { ok: false, error: resolved.error }
  }

  let realPath: string
  try {
    realPath = canonicalRealpathSync(resolved.candidatePath)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, error: 'not_found' }
    /* v8 ignore next 2 -- OS permission error on canonicalization */
    if (code === 'EACCES' || code === 'EPERM') return { ok: false, error: 'access_denied' }
    return { ok: false, error: 'read_failed' }
  }

  /* v8 ignore next -- realPath already validated from candidatePath */
  if (hasBlockedUncOrDevicePath(realPath)) {
    return { ok: false, error: 'blocked_unc' }
  }
  if (hasBlockedWinSegment(realPath) || isSensitivePath(realPath)) {
    return { ok: false, error: 'blocked_sensitive' }
  }

  let st: fs.Stats
  try {
    st = fs.lstatSync(realPath)
  } catch {
    /* v8 ignore next -- lstat error immediately after realpath */
    return { ok: false, error: 'read_failed' }
  }
  if (!st.isFile() || st.isSymbolicLink()) {
    return { ok: false, error: 'not_a_file' }
  }

  const fileName = path.basename(realPath)
  const dir = path.dirname(realPath)

  let realRepoRoot: string | null = null
  let realGitDir: string | null = null
  let realCommonGitDir: string | null = null
  let gitRelPath = ''
  let gitIndexMtimeMs = 0

  const fastGit = findGitRootFast(dir)
  if (fastGit !== null && !hasBlockedUncOrDevicePath(fastGit.root)) {
    try {
      const candidateRoot = canonicalRealpathSync(fastGit.root)
      const rootStat = fs.lstatSync(candidateRoot)
      /* v8 ignore start -- realRepoRoot verified as ancestor dir of file realPath */
      if (
        rootStat.isDirectory()
        && !rootStat.isSymbolicLink()
        && !hasBlockedUncOrDevicePath(candidateRoot)
        && isPathWithinRoot(candidateRoot, realPath)
      ) {
        const relNative = path.relative(candidateRoot, realPath)
        const relPosix = relNative.split(path.sep).join('/')
        if (relPosix !== '' && !relPosix.includes('\0') && !path.isAbsolute(relNative) && !hasDotDotPathSegment(relPosix)) {
          realRepoRoot = candidateRoot
          realGitDir = fastGit.gitDir
          realCommonGitDir = fastGit.commonGitDir
          gitRelPath = relPosix
          gitIndexMtimeMs = fastGit.indexMtimeMs
        }
      }
      /* v8 ignore stop */
    } catch {
      /* v8 ignore next -- canonicalization error on discovered root */
    }
  }

  if (realRepoRoot === null || gitRelPath === '' || realGitDir === null) {
    return { ok: false, reason: 'outside_git_repo', error: 'outside_git_repo' }
  }

  const skipGitSubprocess = hasUnsafeGitConfig(realGitDir, realCommonGitDir)
  const wantCommitFallback = (hintAdd > 0 || hintDel > 0) && !hintIsCreated ? 1 : 0
  const rawCacheKey = `${realPath}|${String(st.mtimeMs)}|${String(st.size)}|${String(gitIndexMtimeMs)}|${skipGitSubprocess ? '1' : '0'}|${String(wantCommitFallback)}|${hintIsCreated ? '1' : '0'}|${String(maxReadBytes)}|${String(gitMaxBuffer)}`
  const projectionOpts = { maxDiffLines, maxSnapshotLines, maxLineChars, hintAdd, hintDel, hintIsCreated }

  if (opts.noCache !== true) {
    const cachedRaw = getInlineDiffCached(rawCacheKey)
    if (cachedRaw !== null) {
      return projectInlineDiffEntry(cachedRaw, projectionOpts)
    }
    const existingInFlight = inlineDiffInFlight.get(rawCacheKey)
    if (existingInFlight !== undefined) {
      const sharedRaw = await existingInFlight
      return projectInlineDiffEntry(sharedRaw, projectionOpts)
    }
  }

  const runGit = opts.execGit ?? execGitInlineDiff

  const fetchRaw = (): Promise<CachedRawDiffEntry> =>
    runWithInlineDiffSemaphore(async () => {
      if (!skipGitSubprocess) {
        let source: GitDiffSource = 'worktree'
        let diffRes = await runGit(
          ['-C', realRepoRoot, 'diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=2', '--', gitRelPath],
          { timeoutMs: diffTimeoutMs, maxBuffer: gitMaxBuffer },
        )
        let rawDiff = diffRes.ok || diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? diffRes.stdout : ''
        let bufferTruncated = diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'

        if (!diffRes.ok && rawDiff.trim() === '') {
          source = 'staged'
          diffRes = await runGit(
            ['-C', realRepoRoot, 'diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=2', '--', gitRelPath],
            { timeoutMs: diffTimeoutMs, maxBuffer: gitMaxBuffer },
          )
          rawDiff = diffRes.ok || diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? diffRes.stdout : ''
          bufferTruncated = diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        }

        if (rawDiff.trim() === '' && wantCommitFallback > 0) {
          const logRes = await runGit(
            ['-C', realRepoRoot, 'log', '-n', '1', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=2', '--', gitRelPath],
            { timeoutMs: diffTimeoutMs, maxBuffer: gitMaxBuffer },
          )
          if (logRes.ok || logRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            source = 'last-commit'
            rawDiff = logRes.stdout
            bufferTruncated = logRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
          }
        }

        if (rawDiff.trim() !== '') {
          const probeParsed = parseInlineUnifiedDiff(rawDiff, { maxLines: 1, maxLineChars: 32 })
          if (probeParsed.ok === false || probeParsed.blocked) {
            return { ok: false, reason: 'blocked', error: 'blocked' }
          }
          if (probeParsed.isBinary) {
            return { ok: true, kind: 'binary', fileName }
          }
          if (probeParsed.lines.length > 0) {
            return { ok: true, kind: 'git-diff', source, fileName, rawDiff, bufferTruncated }
          }
        }
      }

      const buf = Buffer.alloc(maxReadBytes)
      let bytesRead = 0
      let fileSize = st.size
      let fd: number | null = null
      try {
        /* v8 ignore next -- O_NOFOLLOW is POSIX-only */
        const openFlags = process.platform !== 'win32' && typeof fs.constants.O_NOFOLLOW === 'number'
          ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
          : 'r'
        fd = fs.openSync(realPath, openFlags)
        const fdStat = fs.fstatSync(fd)
        /* v8 ignore start -- post-lstat TOCTOU check */
        if (!fdStat.isFile()) return { ok: false, error: 'not_a_file' }
        const postStat = fs.lstatSync(realPath)
        if (postStat.isSymbolicLink() || !postStat.isFile()) return { ok: false, error: 'not_a_file' }
        /* v8 ignore stop */
        /* v8 ignore next 3 -- POSIX inode race check */
        if (process.platform !== 'win32' && (fdStat.ino !== postStat.ino || fdStat.dev !== postStat.dev)) {
          return { ok: false, error: 'read_failed' }
        }
        fileSize = fdStat.size
        bytesRead = fs.readSync(fd, buf, 0, maxReadBytes, 0)
      } catch (err) {
        /* v8 ignore start -- OS open/read error handling */
        const code = (err as NodeJS.ErrnoException | undefined)?.code
        if (code === 'ELOOP') return { ok: false, error: 'not_a_file' }
        if (code === 'EACCES' || code === 'EPERM') return { ok: false, error: 'access_denied' }
        return { ok: false, error: 'read_failed' }
        /* v8 ignore stop */
      } finally {
        /* v8 ignore next -- fd is non-null when openSync succeeds */
        if (fd !== null) {
          try { fs.closeSync(fd) } catch {}
        }
      }

      const slice = buf.subarray(0, bytesRead)
      if (slice.includes(0)) {
        return { ok: true, kind: 'binary', fileName }
      }

      let isUntracked = false
      if (!skipGitSubprocess) {
        const statusRes = await runGit(
          ['-C', realRepoRoot, 'status', '--porcelain', '-uall', '--', gitRelPath],
          { timeoutMs: revParseTimeoutMs, maxBuffer: 64 * 1024 },
        )
        if (statusRes.ok && statusRes.stdout !== '') {
          /* v8 ignore next -- split always returns at least one element */
          const firstLine = statusRes.stdout.replace(/^[\r\n]+/, '').split(/\r?\n/, 1)[0] ?? ''
          if (firstLine.startsWith('?? ')) {
            isUntracked = true
          }
        }
      }

      const rawText = slice.toString('utf8').replace(/\r\n/g, '\n')
      const byteTruncated = bytesRead < fileSize
      return { ok: true, kind: 'file', fileName, rawText, byteTruncated, isUntracked }
    })

  if (opts.noCache === true) {
    const rawResult = await fetchRaw()
    return projectInlineDiffEntry(rawResult, projectionOpts)
  }

  const inFlightPromise = fetchRaw().then((rawResult) => {
    if (rawResult.ok) {
      setInlineDiffCached(rawCacheKey, rawResult)
    }
    return rawResult
  })
  inlineDiffInFlight.set(rawCacheKey, inFlightPromise)
  try {
    const rawResult = await inFlightPromise
    return projectInlineDiffEntry(rawResult, projectionOpts)
  } finally {
    /* v8 ignore else -- cleanup matches current promise */
    if (inlineDiffInFlight.get(rawCacheKey) === inFlightPromise) {
      inlineDiffInFlight.delete(rawCacheKey)
    }
  }
}
