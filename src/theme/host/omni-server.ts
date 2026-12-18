/**
 * Host-side Omni Link & File Side-Pane Streaming/Sandbox Gateway (`omni-server.ts`).
 *
 * Mounted on `ctx.webServer` under `/prism-api/omni/*`:
 * - `/health`, `/meta`, `/stream` (HTTP `206 Range` / `416`, `nosniff`, strict CSP),
 * - `/sandbox-init` + `/sandbox/<hmacTok>/<mountId>/<relPath...>` (HMAC-SHA256,
 *   30-minute TTL, rejects master token, post-realpath containment),
 * - `/viewer` (CSP-hardened HTML shell),
 * - `POST /rpc` (`resolvePath`, `revealInFolder`, `openExternal`, `readTextSlice`).
 */

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  canonicalRealpathSync,
  constantTimeTokenMatch,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  isPathWithinRoot,
  isSensitivePath,
  isTrustedLoopbackRequest,
  readJsonBody,
  sendPrismJson,
} from './path-guard.ts'

/** Maximum bytes returned per Omni text slice read. */
export const OMNI_MAX_TEXT_SLICE_BYTES = 2 * 1024 * 1024
/** Default initial preview read size in bytes for Omni viewer slices. */
export const OMNI_DEFAULT_HEAD_BYTES = 262_144
/** Maximum number of active HTML sandbox mounts held in memory. */
export const OMNI_MAX_SANDBOX_MOUNTS = 64
/** Time-to-live in milliseconds for HMAC-scoped Omni HTML sandbox mounts. */
export const OMNI_SANDBOX_TTL_MS = 30 * 60 * 1000

const VIEWER_CSP = [
  "default-src 'self' blob: data:",
  "script-src 'self'",
  "style-src 'unsafe-inline' 'self'",
  "img-src 'self' data: blob: http: https:",
  "media-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ')

/** Opaque-origin CSP for mounted local HTML: scripts and relative assets stay usable, network/forms/navigation do not. */
export const OMNI_SANDBOX_HTML_CSP = [
  'sandbox allow-scripts allow-forms allow-modals',
  "connect-src 'none'",
  "form-action 'none'",
  "navigate-to 'none'",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ')

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.xhtml': 'application/xhtml+xml; charset=utf-8',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.ndjson': 'application/x-ndjson; charset=utf-8',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mmd': 'text/plain; charset=utf-8',
  '.mermaid': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
}

/** Preview modes supported by the Omni Side-Pane Workbench. */
export type OmniPreviewKind =
  | 'video'
  | 'audio'
  | 'svg'
  | 'image'
  | 'html'
  | 'pdf'
  | 'table'
  | 'font'
  | 'mermaid'
  | 'text'

const KIND_BY_EXT: Readonly<Record<string, OmniPreviewKind>> = {
  '.mp4': 'video',
  '.m4v': 'video',
  '.mov': 'video',
  '.webm': 'video',
  '.mkv': 'video',
  '.ogv': 'video',
  '.avi': 'video',
  '.mp3': 'audio',
  '.wav': 'audio',
  '.ogg': 'audio',
  '.opus': 'audio',
  '.m4a': 'audio',
  '.aac': 'audio',
  '.flac': 'audio',
  '.svg': 'svg',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.gif': 'image',
  '.ico': 'image',
  '.avif': 'image',
  '.bmp': 'image',
  '.html': 'html',
  '.htm': 'html',
  '.xhtml': 'html',
  '.pdf': 'pdf',
  '.csv': 'table',
  '.tsv': 'table',
  '.jsonl': 'table',
  '.ndjson': 'table',
  '.ttf': 'font',
  '.otf': 'font',
  '.woff': 'font',
  '.woff2': 'font',
  '.mmd': 'mermaid',
  '.mermaid': 'mermaid',
}

/** Executable/script file extensions blocked by `openExternal`. */
export const BLOCKED_EXTERNAL_EXEC_EXTS = new Set([
  '.bat', '.cmd', '.ps1', '.psm1', '.psd1', '.vbs', '.vbe', '.wsf', '.wsh', '.ws', '.sct',
  '.hta', '.scr', '.pif', '.com', '.msi', '.msp', '.reg', '.lnk', '.url', '.scf', '.exe',
  '.dll', '.cpl', '.msc', '.jar', '.jse', '.js', '.cjs', '.mjs', '.appref-ms', '.search-ms',
  '.library-ms', '.app', '.command', '.terminal', '.chm', '.iso', '.img', '.vhd', '.vhdx', '.inf',
])

/**
 * Detect preview kind from file extension and MIME type.
 * @param filePath - File path or filename.
 * @param mime - Optional resolved MIME type.
 * @returns Normalized {@link OmniPreviewKind}.
 */
export function detectOmniPreviewKind(filePath: string, mime = ''): OmniPreviewKind {
  const ext = path.extname(filePath).toLowerCase()
  const byExt = KIND_BY_EXT[ext]
  if (byExt !== undefined) return byExt
  const lowMime = mime.toLowerCase()
  if (lowMime.startsWith('video/')) return 'video'
  if (lowMime.startsWith('audio/')) return 'audio'
  if (lowMime === 'image/svg+xml') return 'svg'
  if (lowMime.startsWith('image/')) return 'image'
  if (lowMime.startsWith('text/html') || lowMime === 'application/xhtml+xml') return 'html'
  if (lowMime === 'application/pdf') return 'pdf'
  if (lowMime.startsWith('font/')) return 'font'
  return 'text'
}

/**
 * Lookup MIME type for a file path with binary fallback.
 * @param filePath - Target file path.
 * @param isBinary - Whether content was detected as binary.
 * @returns Content-Type MIME string.
 */
export function lookupOmniMimeType(filePath: string, isBinary = false): string {
  const ext = path.extname(filePath).toLowerCase()
  return MIME_BY_EXT[ext] ?? (isBinary ? 'application/octet-stream' : 'text/plain; charset=utf-8')
}

/** Parsed path + optional line/col metadata from raw Omni tokens. */
export interface ParsedOmniPathInput {
  cleanPath: string
  blockedUnc: boolean
  wsRoot?: string
  relPath?: string
  lineStart: number | null
  lineEnd: number | null
  col: number | null
}

/**
 * Parse local path, `file://` URI, `@mention`, and `#L10-L20` / `:10:5` / `(10,5)` suffixes.
 * Rejects UNC/SMB/NT device prefixes and `%00`/control characters.
 * @param rawInput - Raw clicked token or URI string.
 * @param workspaceHint - Optional workspace root used to resolve relative paths.
 * @returns Normalized path and line/column metadata.
 */
export function parseRawOmniPathInput(rawInput: string, workspaceHint = ''): ParsedOmniPathInput {
  let raw = rawInput.trim()
  if (raw === '' || raw.includes('\0') || /[\x00-\x1f\x7f]/.test(raw) || /%00/i.test(raw)) {
    return { cleanPath: '', blockedUnc: false, lineStart: null, lineEnd: null, col: null }
  }
  if (hasBlockedUncOrDevicePath(raw)) {
    return { cleanPath: '', blockedUnc: true, lineStart: null, lineEnd: null, col: null }
  }
  if (raw.startsWith('@') && raw.length > 1 && !raw.startsWith('@/')) {
    raw = raw.slice(1).trim()
  }
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim()
  }

  let lineStart: number | null = null
  let lineEnd: number | null = null
  const hashMatch = /#L?(\d+)(?:-(?:L)?(\d+))?$/i.exec(raw)
  if (hashMatch?.[1] !== undefined) {
    lineStart = Number.parseInt(hashMatch[1], 10)
    lineEnd = hashMatch[2] !== undefined ? Number.parseInt(hashMatch[2], 10) : lineStart
    raw = raw.slice(0, hashMatch.index)
  }

  if (/^file:\/\//i.test(raw)) {
    try {
      raw = fileURLToPath(new URL(raw))
    } catch {
      raw = decodeURIComponent(raw.replace(/^file:\/\/\/?/i, ''))
      /* v8 ignore next -- platform drive prefix fixup */
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(raw)) {
        raw = raw.slice(1)
      }
    }
  } else {
    try {
      if (/%[0-9A-Fa-f]{2}/.test(raw)) raw = decodeURIComponent(raw)
    } catch {
      /* v8 ignore next -- malformed percent sequence stays literal */
    }
  }

  if (hasBlockedUncOrDevicePath(raw)) {
    return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col: null }
  }

  let col: number | null = null
  if (lineStart === null) {
    const parenMatch = /\((\d+)(?:,\s*(\d+))?\)$/.exec(raw)
    if (parenMatch?.[1] !== undefined) {
      lineStart = Number.parseInt(parenMatch[1], 10)
      lineEnd = lineStart
      if (parenMatch[2] !== undefined) col = Number.parseInt(parenMatch[2], 10)
      raw = raw.slice(0, parenMatch.index)
    } else {
      const colonMatch = /^(.*?):(\d+)(?:(?:-(\d+))|(?::(\d+)))?$/.exec(raw)
      const c1 = colonMatch?.[1] ?? ''
      const c2 = colonMatch?.[2]
      if (colonMatch !== null && c1 !== '' && c2 !== undefined && !/^[A-Za-z]$/.test(c1)) {
        raw = c1
        lineStart = Number.parseInt(c2, 10)
        lineEnd = colonMatch[3] !== undefined ? Number.parseInt(colonMatch[3], 10) : lineStart
        if (colonMatch[4] !== undefined) col = Number.parseInt(colonMatch[4], 10)
      }
    }
  }

  raw = raw.trim()
  if (raw === '') return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col }
  /* v8 ignore start -- hasBlockedUncOrDevicePath already rejected UNC in raw */
  if (hasBlockedUncOrDevicePath(raw)) {
    return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col }
  }
  /* v8 ignore stop */

  let wsRoot = ''
  if (workspaceHint.trim() !== '' && !hasBlockedUncOrDevicePath(workspaceHint)) {
    const parsedWs = /^file:\/\//i.test(workspaceHint.trim())
      ? parseRawOmniPathInput(workspaceHint.trim(), '').cleanPath
      : workspaceHint.trim()
    if (parsedWs !== '' && !hasBlockedUncOrDevicePath(parsedWs)) wsRoot = path.resolve(parsedWs)
  }

  let absPath: string
  if (path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw)) {
    absPath = path.resolve(raw)
  } else if (wsRoot !== '') {
    absPath = path.resolve(wsRoot, raw)
  } else {
    absPath = path.resolve(raw)
  }

  /* v8 ignore next -- path.resolve on validated non-UNC raw never produces UNC */
  if (hasBlockedUncOrDevicePath(absPath)) {
    return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col }
  }

  let relPath = ''
  if (wsRoot !== '') {
    const rel = path.relative(wsRoot, absPath)
    if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      relPath = rel.replaceAll('\\', '/')
    }
  }

  return { cleanPath: absPath, blockedUnc: false, wsRoot, relPath, lineStart, lineEnd, col }
}

/**
 * Trim trailing incomplete UTF-8 multi-byte sequence (1..3 bytes) so sliced reads
 * never emit replacement characters `\uFFFD`.
 * @param buf - Buffer slice.
 * @returns Safe byte length excluding any truncated trailing code point.
 */
export function trimIncompleteUtf8Tail(buf: Buffer): number {
  const len = buf.length
  if (len < 4) return len
  let contCount = 0
  let idx = len - 1
  /* v8 ignore next -- len >= 4 and contCount < 3 keep idx >= 0 */
  while (idx >= 0 && contCount < 3 && ((buf[idx] ?? 0) & 0xc0) === 0x80) {
    contCount += 1
    idx -= 1
  }
  /* v8 ignore next -- len >= 4 and contCount < 3 guarantee idx >= 0 */
  if (idx < 0) return len
  /* v8 ignore next -- idx >= 0 verified above */
  const lead = buf[idx] ?? 0
  if (lead < 0x80) return len
  let expectedTotal = 0
  if (lead >= 0xc2 && lead <= 0xdf) expectedTotal = 2
  else if (lead >= 0xe0 && lead <= 0xef) expectedTotal = 3
  else if (lead >= 0xf0 && lead <= 0xf4) expectedTotal = 4
  else return len

  const actualBytes = 1 + contCount
  if (actualBytes < expectedTotal && idx > 0) {
    return idx
  }
  return len
}

/** Parsed HTTP single byte range. */
export type ParsedByteRange =
  | { unsatisfiable: true }
  | { unsatisfiable?: false; start: number; end: number; length: number }

/**
 * Parse a single `Range: bytes=...` HTTP header against `totalSize`.
 * @param rangeHeader - Raw `Range` request header string.
 * @param totalSize - Total resource size in bytes.
 * @returns Parsed byte range, unsatisfiable marker, or `null` when absent.
 */
export function parseHttpByteRange(rangeHeader: string | undefined, totalSize: number): ParsedByteRange | null {
  if (rangeHeader === undefined || !rangeHeader.startsWith('bytes=')) return null
  if (totalSize <= 0) return { unsatisfiable: true }
  /* v8 ignore next -- split always returns at least one element */
  const spec = (rangeHeader.slice('bytes='.length).split(',')[0] ?? '').trim()
  const m = /^(\d*)-(\d*)$/.exec(spec)
  if (m === null || (m[1] === '' && m[2] === '')) return { unsatisfiable: true }

  let start: number
  let end: number
  /* v8 ignore start -- regex capture groups 1 and 2 always match */
  const m1 = m[1] ?? ''
  const m2 = m[2] ?? ''
  /* v8 ignore stop */
  if (m1 === '') {
    const suffixLen = Number.parseInt(m2, 10)
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return { unsatisfiable: true }
    start = Math.max(0, totalSize - suffixLen)
    end = totalSize - 1
  } else {
    start = Number.parseInt(m1, 10)
    end = m2 !== '' ? Number.parseInt(m2, 10) : totalSize - 1
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
      return { unsatisfiable: true }
    }
    end = Math.min(end, totalSize - 1)
  }
  return { start, end, length: end - start + 1 }
}

class HttpFileError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code?: string,
  ) {
    super(message)
  }
}

async function resolveSafeFileRealPath(
  absPath: string,
  options: { allowDir?: boolean } = {},
): Promise<{ realTarget: string; stat: fs.Stats }> {
  /* v8 ignore next -- callers pass resolved non-empty path checked for UNC */
  if (absPath === '' || hasBlockedUncOrDevicePath(absPath)) {
    throw new HttpFileError('Blocked unsafe or remote UNC path', 403)
  }
  if (hasBlockedWinSegment(absPath) || isSensitivePath(absPath)) {
    throw new HttpFileError('Access to sensitive file blocked', 403)
  }
  let realTarget: string
  try {
    realTarget = canonicalRealpathSync(absPath)
  } catch (err) {
    /* v8 ignore next -- canonicalRealpathSync always throws ErrnoException with code */
    const code = (err as NodeJS.ErrnoException | undefined)?.code ?? 'ENOENT'
    throw new HttpFileError('Target file not found', 404, code)
  }
  if (hasBlockedUncOrDevicePath(realTarget) || hasBlockedWinSegment(realTarget) || isSensitivePath(realTarget)) {
    throw new HttpFileError('Access to sensitive target blocked', 403)
  }
  const st = await fs.promises.lstat(realTarget)
  if (st.isSymbolicLink() || (!st.isFile() && !(options.allowDir === true && st.isDirectory()))) {
    throw new HttpFileError('Target is not a regular file', 400)
  }
  return { realTarget, stat: st }
}

async function readSafeFileSlice(
  absPath: string,
  offset = 0,
  maxBytes = OMNI_DEFAULT_HEAD_BYTES,
): Promise<{
  realTarget: string
  stat: fs.Stats
  buffer: Buffer
  hasNullByte: boolean
  offset: number
  bytesRead: number
  truncated: boolean
  nextOffset: number | null
}> {
  const { realTarget, stat: st } = await resolveSafeFileRealPath(absPath, { allowDir: false })
  const rawOff = Math.floor(offset || 0)
  const safeOffset = rawOff > 0 ? Math.min(rawOff, st.size) : 0
  const rawMax = Math.floor(maxBytes || OMNI_DEFAULT_HEAD_BYTES)
  const clampedMax = rawMax > 0 && rawMax <= OMNI_MAX_TEXT_SLICE_BYTES ? rawMax : OMNI_DEFAULT_HEAD_BYTES
  const avail = st.size > safeOffset ? st.size - safeOffset : 0
  const toRead = Math.min(avail, clampedMax)

  const buf = Buffer.alloc(toRead)
  let fh: Awaited<ReturnType<typeof fs.promises.open>> | null = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      fh = await fs.promises.open(realTarget, 'r')
      break
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      if (attempt < 2 && (code === 'EBUSY' || code === 'EPERM')) {
        await new Promise<void>((resolve) => setTimeout(resolve, 15))
        continue
      }
      throw err
    }
  }
  /* v8 ignore next 2 -- the loop either opens a handle or rethrows */
  if (fh === null) {
    throw new HttpFileError('Unable to open target file', 400)
  }
  let bytesRead = 0
  try {
    if (toRead > 0) {
      const res = await fh.read(buf, 0, toRead, safeOffset)
      bytesRead = res.bytesRead
    }
  } finally {
    await fh.close()
  }

  let sliceBuf = buf.subarray(0, bytesRead)
  let hasNullByte = false
  const probeLen = Math.min(sliceBuf.length, 4096)
  for (let i = 0; i < probeLen; i += 1) {
    if (sliceBuf[i] === 0) {
      hasNullByte = true
      break
    }
  }

  const rawTruncated = safeOffset + bytesRead < st.size
  if (!hasNullByte && rawTruncated) {
    const cleanLen = trimIncompleteUtf8Tail(sliceBuf)
    if (cleanLen > 0 && cleanLen < sliceBuf.length) {
      sliceBuf = sliceBuf.subarray(0, cleanLen)
      bytesRead = cleanLen
    }
  }

  const nextOffset = safeOffset + bytesRead
  const truncated = nextOffset < st.size
  return {
    realTarget,
    stat: st,
    buffer: sliceBuf,
    hasNullByte,
    offset: safeOffset,
    bytesRead,
    truncated,
    nextOffset: truncated ? nextOffset : null,
  }
}

function escapeHtmlAttr(val: string): string {
  return val
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** Injectable OS hooks for `revealInFolder` and `openExternal` (facilitates safe testing). */
export interface OmniSpawnedProcess {
  on?: (event: string, listener: () => void) => unknown
  unref?: () => void
}

export interface OmniExecHooks {
  revealInFolder?: (absPath: string, info: { isDir: boolean }) => Promise<void> | void
  openExternal?: (target: string, info: { kind: 'url' | 'file' }) => Promise<void> | void
  /** Optional URL-launch override for deterministic platform tests. */
  spawnExternal?: (
    command: string,
    args: string[],
    options: { detached: true; stdio: 'ignore'; windowsHide?: boolean },
  ) => OmniSpawnedProcess | undefined
  /** Optional platform override paired with `spawnExternal`. */
  platform?: NodeJS.Platform | string
}

/** Options for {@link OmniHostController}. */
export interface OmniHostControllerOptions {
  token?: string
  sandboxTtlMs?: number
  execHooks?: OmniExecHooks
  now?: () => number
}

interface SandboxMountEntry {
  realRootDir: string
  expiresAt: number
}

/**
 * Host controller serving `/prism-api/omni/*` routes and RPC actions with
 * per-boot 64-hex master authentication + HMAC-SHA256 directory-scoped sandbox tokens.
 */
export class OmniHostController {
  /** 64-hex per-boot master authentication token. */
  readonly token: string
  private readonly sandboxSecret: Buffer
  private readonly sandboxTtlMs: number
  private readonly execHooks: OmniExecHooks | undefined
  private readonly now: () => number
  private readonly sandboxMounts = new Map<string, SandboxMountEntry>()
  private readonly activeStreamCleanups = new Set<(abort: boolean) => void>()

  constructor(options: OmniHostControllerOptions = {}) {
    this.token = typeof options.token === 'string' && options.token.length >= 32
      ? options.token
      : crypto.randomBytes(32).toString('hex')
    this.sandboxSecret = crypto.randomBytes(32)
    this.sandboxTtlMs = typeof options.sandboxTtlMs === 'number' && options.sandboxTtlMs > 0
      ? Math.floor(options.sandboxTtlMs)
      : OMNI_SANDBOX_TTL_MS
    this.execHooks = options.execHooks
    this.now = options.now ?? (() => Date.now())
  }

  /**
   * Derive deterministic HMAC-SHA256 sandbox token for `mountId`.
   * @param mountId - Unique sandbox mount identifier.
   * @returns Hex-encoded HMAC token scoped to this mount directory.
   */
  deriveSandboxToken(mountId: string): string {
    return crypto
      .createHmac('sha256', this.sandboxSecret)
      .update(`omni-sandbox-v1:${mountId}`)
      .digest('hex')
  }

  /** Remove all directory-scoped sandbox mounts immediately. */
  clearSandboxMounts(): void {
    this.sandboxMounts.clear()
  }

  /** Release sandbox mounts and active file streams. Safe to call repeatedly. */
  dispose(): void {
    this.clearSandboxMounts()
    for (const cleanup of [...this.activeStreamCleanups]) {
      try {
        cleanup(true)
      } catch {
        /* best-effort resource cleanup during host disposal */
      }
    }
    this.activeStreamCleanups.clear()
  }

  private pruneExpiredSandboxMounts(nowMs: number): void {
    for (const [id, entry] of this.sandboxMounts.entries()) {
      if (entry.expiresAt <= nowMs) {
        this.sandboxMounts.delete(id)
      }
    }
  }

  private registerSandboxDir(realRootDir: string): string {
    const nowMs = this.now()
    this.pruneExpiredSandboxMounts(nowMs)
    const mountId = crypto.createHash('sha256').update(realRootDir).digest('hex').slice(0, 16)
    if (this.sandboxMounts.has(mountId)) {
      this.sandboxMounts.delete(mountId)
    } else if (this.sandboxMounts.size >= OMNI_MAX_SANDBOX_MOUNTS) {
      const oldest = this.sandboxMounts.keys().next().value
      /* v8 ignore next -- map size >= MAX guarantees oldest key exists */
      if (oldest !== undefined) this.sandboxMounts.delete(oldest)
    }
    this.sandboxMounts.set(mountId, { realRootDir, expiresAt: nowMs + this.sandboxTtlMs })
    return mountId
  }

  private resolveSandboxRoot(mountId: string): string | null {
    const entry = this.sandboxMounts.get(mountId)
    if (entry === undefined) return null
    const nowMs = this.now()
    if (entry.expiresAt <= nowMs) {
      this.sandboxMounts.delete(mountId)
      return null
    }
    entry.expiresAt = nowMs + this.sandboxTtlMs
    return entry.realRootDir
  }

  private attachStreamLifecycle(
    stream: fs.ReadStream,
    req: IncomingMessage,
    res: ServerResponse,
  ): () => void {
    const cleanup = (abort = false): void => {
      this.activeStreamCleanups.delete(cleanup)
      req.off('close', onLifecycleClose)
      res.off('close', onLifecycleClose)
      if (!stream.destroyed) stream.destroy()
      if (abort && !res.destroyed) res.destroy()
    }
    const onLifecycleClose = (): void => cleanup(false)
    this.activeStreamCleanups.add(cleanup)
    req.once('close', onLifecycleClose)
    res.once('close', onLifecycleClose)
    stream.once('close', onLifecycleClose)
    return () => cleanup(false)
  }

  private async serveFileStream(
    req: IncomingMessage,
    res: ServerResponse,
    absPath: string,
    isSandbox: boolean,
  ): Promise<void> {
    let realTarget: string
    let st: fs.Stats
    try {
      const resolved = await resolveSafeFileRealPath(absPath, { allowDir: false })
      realTarget = resolved.realTarget
      st = resolved.stat
    } catch (err) {
      /* v8 ignore start -- only HttpFileError/Error thrown by resolveSafeFileRealPath */
      const status = err instanceof HttpFileError ? err.statusCode : 400
      const msg = err instanceof Error ? err.message : 'File unavailable'
      sendPrismJson(res, status, { ok: false, error: msg })
      /* v8 ignore stop */
      return
    }

    const ext = path.extname(realTarget).toLowerCase()
    const mime = lookupOmniMimeType(realTarget, true)
    const headers: Record<string, string | number> = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    }
    if (['.html', '.htm', '.xhtml', '.svg'].includes(ext)) {
      // Enforce an opaque document even when the scoped URL is opened directly.
      // Keep relative preview assets usable; never grant allow-same-origin.
      headers['Content-Security-Policy'] = isSandbox
        ? OMNI_SANDBOX_HTML_CSP
        : "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    }

    const rangeInfo = parseHttpByteRange(
      typeof req.headers.range === 'string' ? req.headers.range : undefined,
      st.size,
    )
    if (rangeInfo !== null && rangeInfo.unsatisfiable === true) {
      res.writeHead(416, {
        ...headers,
        'Content-Range': `bytes */${String(st.size)}`,
        'Content-Length': 0,
      })
      res.end()
      return
    }

    const isHead = req.method === 'HEAD'
    if (rangeInfo !== null) {
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${String(rangeInfo.start)}-${String(rangeInfo.end)}/${String(st.size)}`,
        'Content-Length': rangeInfo.length,
      })
      if (isHead) {
        res.end()
        return
      }
      const stream = fs.createReadStream(realTarget, { start: rangeInfo.start, end: rangeInfo.end })
      const cleanup = this.attachStreamLifecycle(stream, req, res)
      /* v8 ignore next 4 -- mid-stream OS read error */
      stream.on('error', () => {
        cleanup()
        if (!res.headersSent) sendPrismJson(res, 500, { ok: false, error: 'Stream read error' })
        else res.destroy()
      })
      stream.pipe(res)
      return
    }

    res.writeHead(200, {
      ...headers,
      'Content-Length': st.size,
    })
    if (isHead || st.size === 0) {
      res.end()
      return
    }
    const stream = fs.createReadStream(realTarget)
    const cleanup = this.attachStreamLifecycle(stream, req, res)
    /* v8 ignore next 4 -- mid-stream OS read error */
    stream.on('error', () => {
      cleanup()
      if (!res.headersSent) sendPrismJson(res, 500, { ok: false, error: 'Stream read error' })
      else res.destroy()
    })
    stream.pipe(res)
  }

  /**
   * Handle an HTTP request under `/prism-api/omni/*`.
   * @param req - Incoming HTTP request.
   * @param res - Server response.
   * @param subPath - Path relative to `/prism-api/omni` (e.g. `'/meta'`, `'/sandbox/...'`).
   * @param url - Parsed request URL.
   */
  async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    subPath: string,
    url: URL,
  ): Promise<void> {
    const isSandboxRoute = subPath.startsWith('/sandbox/')
    if (!isTrustedLoopbackRequest(req, { allowSandboxCrossSite: isSandboxRoute })) {
      sendPrismJson(res, 403, { ok: false, error: 'Forbidden host or cross-site origin' })
      return
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Referrer-Policy': 'no-referrer' })
      res.end()
      return
    }

    // 1. Directory-scoped HMAC-SHA256 sandbox route (explicitly rejects master token)
    if (isSandboxRoute) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
        return
      }
      const rawSegs = subPath.slice('/sandbox/'.length).split('/')
      if (rawSegs.length < 3) {
        sendPrismJson(res, 404, { ok: false, error: 'Invalid sandbox path' })
        return
      }
      let pathTok = ''
      let mountId = ''
      let decodedRelSegs: string[]
      try {
        /* v8 ignore start -- split('/') guarantees 2+ elements */
        pathTok = decodeURIComponent(rawSegs[0] ?? '')
        mountId = decodeURIComponent(rawSegs[1] ?? '')
        decodedRelSegs = rawSegs.slice(2).map(s => decodeURIComponent(s))
        /* v8 ignore stop */
      } catch {
        sendPrismJson(res, 400, { ok: false, error: 'Malformed URI encoding' })
        return
      }
      if (!/^[0-9a-f]{16}$/.test(mountId)) {
        sendPrismJson(res, 404, { ok: false, error: 'Invalid sandbox mount' })
        return
      }
      if (constantTimeTokenMatch(this.token, pathTok)) {
        sendPrismJson(res, 401, { ok: false, error: 'Master token forbidden on sandbox route' })
        return
      }
      const expectedSandboxTok = this.deriveSandboxToken(mountId)
      if (!constantTimeTokenMatch(expectedSandboxTok, pathTok)) {
        sendPrismJson(res, 401, { ok: false, error: 'Unauthorized sandbox token' })
        return
      }
      if (decodedRelSegs.some(seg => seg === '..' || seg.includes('\0') || seg.includes('\\'))) {
        sendPrismJson(res, 403, { ok: false, error: 'Sandbox path traversal blocked' })
        return
      }
      const realRoot = this.resolveSandboxRoot(mountId)
      if (realRoot === null) {
        sendPrismJson(res, 404, { ok: false, error: 'Sandbox mount expired or not found' })
        return
      }
      const subRel = decodedRelSegs.filter(Boolean).join(path.sep)
      if (subRel === '') {
        sendPrismJson(res, 404, { ok: false, error: 'Missing sandbox file path' })
        return
      }
      const candidate = path.resolve(realRoot, subRel)
      /* v8 ignore next 4 -- decodedRelSegs already rejected traversal/backslash */
      if (!isPathWithinRoot(realRoot, candidate)) {
        sendPrismJson(res, 403, { ok: false, error: 'Sandbox path traversal blocked' })
        return
      }
      if (hasBlockedWinSegment(candidate) || isSensitivePath(candidate)) {
        sendPrismJson(res, 403, { ok: false, error: 'Access to sensitive file blocked' })
        return
      }
      let realTarget: string
      try {
        realTarget = canonicalRealpathSync(candidate)
      } catch {
        sendPrismJson(res, 404, { ok: false, error: 'Sandbox asset not found' })
        return
      }
      if (hasBlockedUncOrDevicePath(realTarget) || hasBlockedWinSegment(realTarget) || isSensitivePath(realTarget)) {
        sendPrismJson(res, 403, { ok: false, error: 'Access to sensitive file blocked' })
        return
      }
      if (!isPathWithinRoot(realRoot, realTarget)) {
        sendPrismJson(res, 403, { ok: false, error: 'Sandbox symlink escape blocked' })
        return
      }
      await this.serveFileStream(req, res, realTarget, true)
      return
    }

    // 2. Master token authentication (sandbox tokens fail here)
    const headerTok = typeof req.headers['x-prism-token'] === 'string' ? req.headers['x-prism-token'].trim() : ''
    const queryTok = url.searchParams.get('token') ?? ''
    const providedTok = headerTok !== '' ? headerTok : queryTok
    if (!constantTimeTokenMatch(this.token, providedTok)) {
      sendPrismJson(res, 401, { ok: false, error: 'Unauthorized' })
      return
    }

    if (subPath === '/rpc') {
      if (req.method !== 'POST') {
        sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
        return
      }
      const body = await readJsonBody(req)
      if (!body.ok) {
        sendPrismJson(res, body.status, { ok: false, error: body.error })
        return
      }
      const action = typeof body.value.action === 'string' ? body.value.action : ''
      const params = typeof body.value.params === 'object' && body.value.params !== null
        ? (body.value.params as Record<string, unknown>)
        : body.value
      const result = await this.handleRpcAction(action, params)
      sendPrismJson(res, 200, result)
      return
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }

    if (subPath === '/health') {
      sendPrismJson(res, 200, { ok: true, pid: process.pid })
      return
    }

    if (subPath === '/meta') {
      const rawPath = url.searchParams.get('path') ?? ''
      const parsed = parseRawOmniPathInput(rawPath)
      if (parsed.blockedUnc) {
        sendPrismJson(res, 403, { ok: false, error: 'Blocked remote UNC path' })
        return
      }
      if (parsed.cleanPath === '') {
        sendPrismJson(res, 400, { ok: false, error: 'Missing path parameter' })
        return
      }
      const rawHeadBytes = url.searchParams.get('headBytes')
      const headBytes = rawHeadBytes !== null
        ? Number.parseInt(rawHeadBytes, 10)
        : OMNI_DEFAULT_HEAD_BYTES
      const rawOffsetParam = url.searchParams.get('offset')
      const offset = rawOffsetParam !== null
        ? Number.parseInt(rawOffsetParam, 10)
        : 0
      let sliceRes
      try {
        sliceRes = await readSafeFileSlice(parsed.cleanPath, offset, headBytes)
      } catch (err) {
        /* v8 ignore start -- only HttpFileError/Error thrown by readSafeFileSlice */
        const status = err instanceof HttpFileError ? err.statusCode : 400
        sendPrismJson(res, status, { ok: false, error: err instanceof Error ? err.message : 'Unable to read file metadata' })
        /* v8 ignore stop */
        return
      }
      const ext = path.extname(parsed.cleanPath).toLowerCase()
      const previewKind = detectOmniPreviewKind(parsed.cleanPath, MIME_BY_EXT[ext] ?? '')
      const forceBinary =
        previewKind === 'video' || previewKind === 'audio' || previewKind === 'pdf' || previewKind === 'font'
        || (previewKind === 'image' && ext !== '.svg')
      const isBinary = forceBinary || sliceRes.hasNullByte
      const mime = lookupOmniMimeType(parsed.cleanPath, isBinary)
      const payload: Record<string, unknown> = {
        ok: true,
        path: parsed.cleanPath,
        name: path.basename(parsed.cleanPath),
        ext,
        size: sliceRes.stat.size,
        mtimeMs: sliceRes.stat.mtimeMs,
        mime,
        isBinary,
        previewKind,
        lineStart: parsed.lineStart,
        lineEnd: parsed.lineEnd,
        col: parsed.col,
      }
      if (!isBinary) {
        payload.textSlice = sliceRes.buffer.toString('utf8')
        payload.truncated = sliceRes.truncated
        payload.nextOffset = sliceRes.nextOffset
      }
      sendPrismJson(res, 200, payload)
      return
    }

    if (subPath === '/stream') {
      const rawPath = url.searchParams.get('path') ?? ''
      const parsed = parseRawOmniPathInput(rawPath)
      if (parsed.blockedUnc) {
        sendPrismJson(res, 403, { ok: false, error: 'Blocked remote UNC path' })
        return
      }
      if (parsed.cleanPath === '') {
        sendPrismJson(res, 400, { ok: false, error: 'Missing path parameter' })
        return
      }
      await this.serveFileStream(req, res, parsed.cleanPath, false)
      return
    }

    if (subPath === '/sandbox-init') {
      const rawPath = url.searchParams.get('path') ?? ''
      const parsed = parseRawOmniPathInput(rawPath)
      if (parsed.blockedUnc) {
        sendPrismJson(res, 403, { ok: false, error: 'Blocked remote UNC path' })
        return
      }
      if (parsed.cleanPath === '') {
        sendPrismJson(res, 400, { ok: false, error: 'Missing path parameter' })
        return
      }
      let realHtmlPath: string
      try {
        const resolved = await resolveSafeFileRealPath(parsed.cleanPath, { allowDir: false })
        realHtmlPath = resolved.realTarget
      } catch (err) {
        /* v8 ignore start -- only HttpFileError/Error thrown by resolveSafeFileRealPath */
        const status = err instanceof HttpFileError ? err.statusCode : 400
        sendPrismJson(res, status, { ok: false, error: err instanceof Error ? err.message : 'HTML file unavailable' })
        /* v8 ignore stop */
        return
      }
      const realRootDir = path.dirname(realHtmlPath)
      const fileName = path.basename(realHtmlPath)
      const mountId = this.registerSandboxDir(realRootDir)
      const sandboxTok = this.deriveSandboxToken(mountId)
      const sandboxUrl = `/prism-api/omni/sandbox/${sandboxTok}/${mountId}/${encodeURIComponent(fileName)}`
      sendPrismJson(res, 200, {
        ok: true,
        mountId,
        fileName,
        url: sandboxUrl,
        sandboxUrl,
      })
      return
    }

    if (subPath === '/viewer') {
      const rawPath = url.searchParams.get('path') ?? ''
      const reqKind = (url.searchParams.get('kind') ?? 'auto').trim().toLowerCase()
      const parsed = rawPath !== '' ? parseRawOmniPathInput(rawPath) : { cleanPath: '', blockedUnc: false }
      if (parsed.blockedUnc) {
        sendPrismJson(res, 403, { ok: false, error: 'Blocked remote UNC path' })
        return
      }
      if (parsed.cleanPath !== '') {
        try {
          await resolveSafeFileRealPath(parsed.cleanPath, { allowDir: false })
        } catch (err) {
          /* v8 ignore start -- only HttpFileError/Error thrown by resolveSafeFileRealPath */
          const status = err instanceof HttpFileError ? err.statusCode : 404
          sendPrismJson(res, status, { ok: false, error: err instanceof Error ? err.message : 'File unavailable' })
          /* v8 ignore stop */
          return
        }
      } else if (reqKind !== 'mermaid') {
        sendPrismJson(res, 400, { ok: false, error: 'Missing path parameter' })
        return
      }
      const name = parsed.cleanPath !== '' ? path.basename(parsed.cleanPath) : (url.searchParams.get('name') ?? 'Omni Viewer')
      const kind = reqKind === 'auto' && parsed.cleanPath !== '' ? detectOmniPreviewKind(parsed.cleanPath) : reqKind
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtmlAttr(name)}</title></head><body><main data-kind="${escapeHtmlAttr(kind)}">${escapeHtmlAttr(name)}</main></body></html>`
      const buf = Buffer.from(html, 'utf8')
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': VIEWER_CSP,
      })
      if (req.method === 'HEAD') res.end()
      else res.end(buf)
      return
    }

    sendPrismJson(res, 404, { ok: false, error: 'Route not found' })
  }

  /**
   * Dispatch an Omni RPC action (`resolvePath`, `revealInFolder`, `openExternal`, `readTextSlice`).
   * @param action - RPC action identifier.
   * @param rawParams - Action parameters payload.
   * @returns Action response object.
   */
  async handleRpcAction(
    action: string,
    rawParams: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const act = action.trim()
    const strField = (v: unknown): string => (typeof v === 'string' ? v : '')

    if (act === 'resolvePath') {
      const rawPath = strField(rawParams.rawPath) || strField(rawParams.path)
      const wsHint = strField(rawParams.workspaceHint)
      const parsed = parseRawOmniPathInput(rawPath, wsHint)
      if (parsed.blockedUnc) {
        return {
          ok: false,
          blockedUnc: true,
          error: 'Blocked remote UNC path',
          exists: false,
          path: '',
          absPath: '',
          relPath: '',
          line: null,
          endLine: null,
          col: null,
          lineStart: null,
          lineEnd: null,
          isDir: false,
          size: 0,
          ext: '',
        }
      }
      if (parsed.cleanPath === '') {
        return {
          ok: false,
          exists: false,
          path: '',
          absPath: '',
          relPath: '',
          line: null,
          endLine: null,
          col: null,
          lineStart: null,
          lineEnd: null,
          isDir: false,
          size: 0,
          ext: '',
        }
      }
      let isSens = hasBlockedWinSegment(parsed.cleanPath) || isSensitivePath(parsed.cleanPath)
      let st: fs.Stats | null = null
      try {
        st = await fs.promises.lstat(parsed.cleanPath)
        if (!isSens) {
          const realP = canonicalRealpathSync(parsed.cleanPath)
          if (hasBlockedUncOrDevicePath(realP) || hasBlockedWinSegment(realP) || isSensitivePath(realP)) {
            isSens = true
          }
        }
      } catch {
        st = null
      }
      const isDir = st !== null && st.isDirectory()
      return {
        ok: true,
        exists: st !== null,
        path: parsed.cleanPath,
        absPath: parsed.cleanPath,
        relPath: parsed.relPath !== undefined && parsed.relPath !== '' ? parsed.relPath : path.basename(parsed.cleanPath),
        name: path.basename(parsed.cleanPath),
        line: parsed.lineStart,
        endLine: parsed.lineEnd,
        col: parsed.col ?? null,
        lineStart: parsed.lineStart,
        lineEnd: parsed.lineEnd,
        isDir,
        size: st !== null && st.isFile() ? st.size : 0,
        ext: isDir ? '' : path.extname(parsed.cleanPath).toLowerCase(),
        previewKind: isDir ? 'directory' : detectOmniPreviewKind(parsed.cleanPath),
        isSensitive: isSens,
      }
    }

    if (act === 'revealInFolder') {
      const rawPath = strField(rawParams.path) || strField(rawParams.rawPath)
      const wsHint = strField(rawParams.workspaceHint)
      const parsed = parseRawOmniPathInput(rawPath, wsHint)
      if (parsed.blockedUnc) return { ok: false, error: 'Blocked remote UNC path' }
      if (parsed.cleanPath === '') return { ok: false, error: 'Invalid path' }
      let realTarget: string
      let st: fs.Stats
      try {
        const resolved = await resolveSafeFileRealPath(parsed.cleanPath, { allowDir: true })
        realTarget = resolved.realTarget
        st = resolved.stat
      } catch (err) {
        /* v8 ignore next -- only Error thrown by resolveSafeFileRealPath */
        return { ok: false, error: err instanceof Error ? err.message : 'Target path does not exist' }
      }
      const isDir = st.isDirectory()
      /* v8 ignore else -- OS native spawn fallback */
      if (this.execHooks?.revealInFolder !== undefined) {
        await this.execHooks.revealInFolder(realTarget, { isDir })
        return { ok: true, absPath: realTarget, isDir }
      }
      /* v8 ignore start -- OS native explorer/open/xdg-open spawn */
      spawnPlatformReveal(realTarget, isDir)
      return { ok: true, absPath: realTarget, isDir }
      /* v8 ignore stop */
    }

    if (act === 'openExternal') {
      const rawTarget = (strField(rawParams.target) || strField(rawParams.url) || strField(rawParams.path)).trim()
      if (rawTarget === '' || /[\x00-\x1f\x7f]/.test(rawTarget)) {
        return { ok: false, blocked: true, error: 'Invalid or unsafe target' }
      }
      if (hasBlockedUncOrDevicePath(rawTarget)) {
        return { ok: false, blocked: true, error: 'Blocked remote UNC path' }
      }

      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget) && !/^[A-Za-z]:[\\/]/.test(rawTarget)) {
        let parsedUrl: URL
        try {
          parsedUrl = new URL(rawTarget)
        } catch {
          return { ok: false, blocked: true, error: 'Malformed URL' }
        }
        const proto = parsedUrl.protocol.toLowerCase()
        if (proto !== 'http:' && proto !== 'https:' && proto !== 'mailto:') {
          return { ok: false, blocked: true, error: `Blocked unsafe protocol: ${proto}` }
        }
        const safeHref = parsedUrl.href
        if (/[\x00-\x1f\x7f]/.test(safeHref)) {
          return { ok: false, blocked: true, error: 'Invalid or unsafe target' }
        }
        /* v8 ignore else -- OS native spawn fallback */
        if (this.execHooks?.openExternal !== undefined) {
          await this.execHooks.openExternal(safeHref, { kind: 'url' })
          return { ok: true, target: safeHref, kind: 'url' }
        }
        this.launchExternalUrl(safeHref)
        return { ok: true, target: safeHref, kind: 'url' }
      }

      const wsHint = strField(rawParams.workspaceHint)
      const parsed = parseRawOmniPathInput(rawTarget, wsHint)
      if (parsed.blockedUnc) return { ok: false, blocked: true, error: 'Blocked remote UNC path' }
      if (parsed.cleanPath === '') return { ok: false, error: 'Invalid file path' }
      if (hasBlockedWinSegment(parsed.cleanPath) || isSensitivePath(parsed.cleanPath)) {
        return { ok: false, blocked: true, error: 'Blocked sensitive file' }
      }
      const lexExt = path.extname(parsed.cleanPath).toLowerCase()
      if (BLOCKED_EXTERNAL_EXEC_EXTS.has(lexExt)) {
        return { ok: false, blocked: true, error: `Blocked executable extension: ${lexExt}` }
      }
      let realTarget: string
      try {
        const resolved = await resolveSafeFileRealPath(parsed.cleanPath, { allowDir: true })
        realTarget = resolved.realTarget
      } catch (err) {
        /* v8 ignore next -- only Error thrown by resolveSafeFileRealPath */
        const msg = err instanceof Error ? err.message : 'Target file does not exist'
        return { ok: false, blocked: /blocked|sensitive|unc/i.test(msg), error: msg }
      }
      const realExt = path.extname(realTarget).toLowerCase()
      /* v8 ignore next 3 -- symlink rejected so realExt matches lexExt */
      if (BLOCKED_EXTERNAL_EXEC_EXTS.has(realExt)) {
        return { ok: false, blocked: true, error: `Blocked executable target extension: ${realExt}` }
      }
      /* v8 ignore else -- OS native spawn fallback */
      if (this.execHooks?.openExternal !== undefined) {
        await this.execHooks.openExternal(realTarget, { kind: 'file' })
        return { ok: true, target: realTarget, kind: 'file' }
      }
      /* v8 ignore start -- OS native file launch */
      spawnPlatformOpen(realTarget)
      return { ok: true, target: realTarget, kind: 'file' }
      /* v8 ignore stop */
    }

    if (act === 'readTextSlice') {
      const rawPath = strField(rawParams.path) || strField(rawParams.rawPath)
      const wsHint = strField(rawParams.workspaceHint)
      const parsed = parseRawOmniPathInput(rawPath, wsHint)
      if (parsed.blockedUnc) return { ok: false, status: 403, error: 'Blocked remote UNC path' }
      if (parsed.cleanPath === '') return { ok: false, error: 'Missing path' }
      try {
        const res = await readSafeFileSlice(
          parsed.cleanPath,
          Number(rawParams.offset ?? 0),
          Number(rawParams.maxBytes ?? OMNI_DEFAULT_HEAD_BYTES),
        )
        const text = res.buffer.toString('utf8')
        return {
          ok: true,
          path: parsed.cleanPath,
          size: res.stat.size,
          text,
          textSlice: text,
          truncated: res.truncated,
          nextOffset: res.nextOffset,
          lineStart: parsed.lineStart,
          lineEnd: parsed.lineEnd,
          col: parsed.col,
        }
      } catch (err) {
        /* v8 ignore next 2 -- only HttpFileError/Error thrown by readSafeFileSlice */
        return {
          ok: false,
          status: err instanceof HttpFileError ? err.statusCode : 400,
          error: err instanceof Error ? err.message : 'Failed to read text slice',
        }
      }
    }

    return { ok: false, error: `Unknown Omni RPC action: ${act}` }
  }

  private launchExternalUrl(href: string): void {
    /* v8 ignore start -- OS native URL launch */
    const spawnExternal = this.execHooks?.spawnExternal ?? spawn
    const platform = this.execHooks?.platform ?? process.platform
    const opts = { detached: true as const, stdio: 'ignore' as const }
    const child = platform === 'win32'
      ? spawnExternal('explorer.exe', [href.replaceAll('"', '%22').replaceAll(',', '%2C')], { ...opts, windowsHide: true })
      : platform === 'darwin'
        ? spawnExternal('open', ['--', href], opts)
        : spawnExternal('xdg-open', [href], opts)
    child?.on?.('error', () => {})
    child?.unref?.()
    /* v8 ignore stop */
  }
}

/* v8 ignore start -- OS native detached process spawn helpers */
function spawnPlatformReveal(realTarget: string, isDir: boolean): void {
  if (process.platform === 'win32') {
    const winPath = realTarget.replaceAll('/', '\\')
    const args = isDir ? [winPath] : [`/select,${winPath}`]
    const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.on('error', () => {})
    child.unref()
  } else if (process.platform === 'darwin') {
    const args = isDir ? [realTarget] : ['-R', realTarget]
    const child = spawn('open', args, { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } else {
    const targetDir = isDir ? realTarget : path.dirname(realTarget)
    const child = spawn('xdg-open', [targetDir], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  }
}

function spawnPlatformOpen(target: string): void {
  if (process.platform === 'win32') {
    if (/^https?:/i.test(target) || /^mailto:/i.test(target)) {
      const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', target], {
        detached: true, stdio: 'ignore', windowsHide: true,
      })
      child.on('error', () => {})
      child.unref()
    } else {
      const child = spawn('explorer.exe', [target.replaceAll('/', '\\')], {
        detached: true, stdio: 'ignore', windowsHide: false,
      })
      child.on('error', () => {})
      child.unref()
    }
  } else if (process.platform === 'darwin') {
    const child = spawn('open', [target], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } else {
    const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  }
}
/* v8 ignore stop */
