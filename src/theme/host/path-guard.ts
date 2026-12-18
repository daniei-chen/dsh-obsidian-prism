/**
 * Unified host-side path security guard, symlink checks, atomic `0o600` file
 * writes, constant-time token comparison, and loopback HTTP trust checks for
 * `@deepseek-ai/dsh-client-ui-prism`.
 *
 * Combines the superset of security rules from `obsidian-prism`'s
 * `inline-diff`, `omni-viewer`, `wallpaper`, and `net-guard`.
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { harnessHome, isPrivateConfigName, PRISM_PRIVATE_DIRECTORY } from './private-config-paths.ts'

/** Maximum accepted raw URI/path length. */
export const MAX_URI_LENGTH = 2048

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/
const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const WIN_SHORT_NAME_RE = /^[^~]{1,6}~\d+(?:\.[^.]+)?$/i

const SENSITIVE_BASENAMES = new Set([
  'config.json',
  'model-hub.config.json',
  'secrets.json',
  'credentials.json',
  'auth.json',
  'token.json',
  'mcp_config.json',
  'transcript.jsonl',
  'transcript_full.jsonl',
  'state.vscdb',
  '.claude.json',
  'keys.txt',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
  '.netrc',
  '.envrc',
  '.pgpass',
  '.bash_history',
  'consolehost_history.txt',
  'hosts.yml',
  'logins.json',
  'key4.db',
  'kubeconfig',
  'cookies',
  'cookies-journal',
  'login data',
  'login data-journal',
  'local state',
  'web data',
  'obsidian-prism-sidebar.json',
  'obsidian-prism-wallpaper.json',
])

const SENSITIVE_EXTS = new Set([
  '.env',
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.kdbx',
  '.jks',
  '.keystore',
  '.ppk',
  '.ovpn',
  '.vscdb',
  '.sqlite',
  '.sqlite3',
  '.db',
])

const SENSITIVE_DIR_SEGMENTS = new Set([
  '.ssh',
  '.aws',
  '.azure',
  '.kube',
  '.gnupg',
  '.gpg',
  '.docker',
  '.gemini',
  '.antigravity',
  '.claude',
  '.codex',
  '.cursor',
  '.vscode-server',
  'keychains',
  '1password',
  'bitwarden',
])

const SENSITIVE_SSH_KEYS = new Set([
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
  'id_dsa',
  'id_ed25519_sk',
  'id_ecdsa_sk',
])

const SENSITIVE_SYS_PREFIX_RE = new RegExp(
  '^(?:\\/(?:proc|sys|dev|etc|boot|root|sbin|usr\\/sbin|var\\/run|run|private\\/etc|private\\/var\\/db|system\\/library)(?:\\/|$)'
  + '|(?:[a-z]:)?\\/(?:windows|programdata|system volume information|\\$recycle\\.bin|etc|proc|sys|dev|boot|root)'
  + '(?:\\/|$))',
)

const SENSITIVE_SUBPATH_RE = new RegExp(
  '(?:^|\\/)(?:\\.config\\/(?:gcloud|gh|op|aws|antigravity|code)|appdata\\/(?:roaming|local)'
  + '|library\\/(?:application support|keychains))(?:\\/|$)',
)
const PROGRAM_FILES_PREFIX_RE = /^(?:[a-z]:)?\/program files(?: \(x86\))?(?:\/|$)/

const SENSITIVE_SYS_SUFFIXES = [
  '/etc/shadow',
  '/etc/gshadow',
  '/etc/master.passwd',
  '/etc/sudoers',
  '/windows/system32/config/sam',
  '/windows/system32/config/system',
  '/windows/system32/config/security',
] as const

/**
 * Return `true` if a path segment is a Windows reserved device name (`CON`, `NUL`, etc.).
 * @param seg - Path segment to inspect.
 * @returns `true` if the segment matches a reserved Windows device name.
 */
export function isWindowsReservedName(seg: string): boolean {
  const dotIdx = seg.indexOf('.')
  const base = dotIdx >= 0 ? seg.slice(0, dotIdx) : seg
  return WIN_RESERVED_DEVICE_RE.test(base)
}

/**
 * Return `true` if a path segment looks like an unexpanded Windows 8.3 short name (`PROGRA~1`).
 * @param seg - Path segment to inspect.
 * @returns `true` if the segment matches Windows 8.3 tilde short-name syntax.
 */
export function isWindowsShortNameSegment(seg: string): boolean {
  return WIN_SHORT_NAME_RE.test(seg)
}

/**
 * Return `true` if any segment in `candidatePath` is a Windows 8.3 short name or reserved device name.
 * @param candidatePath - Path string to inspect.
 * @returns `true` if any path segment is blocked.
 */
export function hasBlockedWinSegment(candidatePath: string): boolean {
  const parts = candidatePath.split(/[\\/]+/).filter(Boolean)
  for (const part of parts) {
    if (isWindowsReservedName(part) || isWindowsShortNameSegment(part)) return true
  }
  return false
}

/**
 * Return `true` if `rawPath` contains any literal `..` traversal segment.
 * @param rawPath - Path string to inspect.
 * @returns `true` if a `..` traversal segment is present.
 */
export function hasDotDotPathSegment(rawPath: string): boolean {
  return rawPath.split(/[\\/]+/).some(seg => seg === '..')
}

/**
 * Return `true` if `rawInput` is a UNC, SMB, NT object-manager device prefix,
 * or non-empty `file://host/` URI that could trigger NetNTLMv2/device leaks.
 * @param rawInput - Raw URI or filesystem path.
 * @returns `true` if the input represents a blocked UNC, SMB, or NT device path.
 */
export function hasBlockedUncOrDevicePath(rawInput: string): boolean {
  const s = rawInput.trim()
  if (s === '') return false
  if (/^file:\/\//i.test(s)) {
    const afterScheme = s.slice(7)
    if (!afterScheme.startsWith('/')) return true
    try {
      const decoded = decodeURIComponent(afterScheme)
      if (hasBlockedUncOrDevicePath(decoded)) return true
    } catch {
      return true
    }
    return false
  }
  if (/^[\\/]{2}/.test(s)) return true
  if (/^[\\/](?:[?.]+[\\/])+/.test(s)) return true
  if (/^[\\/]globalroot[\\/]/i.test(s)) return true
  if (/^[\\/](?:global(?:root)?[\\/]+)*(?:unc|device[\\/]+(?:mup|lanmanredirector|webdavredirector|hgfs|vmhgfs|vboxsvr))(?:[\\/]|$)/i
    .test(s)) {
    return true
  }
  return false
}

/**
 * Return `true` if `filePath` matches the superset sensitive/credential/system path blocklist.
 * @param filePath - Candidate or canonicalized filesystem path.
 * @param options - Optional extra directories to block.
 * @returns `true` if the path targets a sensitive, credential, or protected system location.
 */
export function isSensitivePath(
  filePath: string,
  options?: { extraBlockedDirs?: readonly string[]; allowGitRootSegment?: boolean; allowProgramFiles?: boolean; allowHarnessMedia?: boolean },
): boolean {
  if (filePath === '') return true
  let normalized = filePath.replaceAll('\\', '/')
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1)
  if (normalized === '') return true
  const lower = normalized.toLowerCase()
  const base = path.posix.basename(lower)

  const cleanBase = base.replace(/[. ]+$/, '')
  const basesToCheck = cleanBase !== '' && cleanBase !== base ? [base, cleanBase] : [base]
  for (const b of basesToCheck) {
    if (isPrivateConfigName(b)) return true
    if (b.startsWith('.env')) return true
    if (b.endsWith('_history')) return true
    if (b.startsWith('obsidian-prism-thought') && (b.endsWith('.json') || b.endsWith('.json.tmp'))) {
      return true
    }
    if (SENSITIVE_BASENAMES.has(b)) return true
    if (SENSITIVE_SSH_KEYS.has(b)) return true
    const ext = path.posix.extname(b)
    if (ext !== '' && SENSITIVE_EXTS.has(ext)) return true
  }

  const cleanLower = lower.replace(/[. ]+$/, '')
  if (
    SENSITIVE_SYS_PREFIX_RE.test(lower)
    || SENSITIVE_SYS_PREFIX_RE.test(cleanLower)
    || (!options?.allowProgramFiles && (PROGRAM_FILES_PREFIX_RE.test(lower) || PROGRAM_FILES_PREFIX_RE.test(cleanLower)))
    || SENSITIVE_SUBPATH_RE.test(lower)
    || SENSITIVE_SUBPATH_RE.test(cleanLower)
  ) {
    return true
  }

  for (const envVar of [process.env.SystemRoot, process.env.WINDIR]) {
    if (typeof envVar === 'string' && envVar.trim() !== '') {
      const envNorm = envVar.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
      if (envNorm !== '' && (lower === envNorm || lower.startsWith(`${envNorm}/`))) {
        return true
      }
    }
  }

  if (options?.extraBlockedDirs !== undefined) {
    for (const dir of options.extraBlockedDirs) {
      if (dir.trim() === '') continue
      const dNorm = path.resolve(dir).replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
      if (dNorm !== '' && (lower === dNorm || lower.startsWith(`${dNorm}/`))) {
        return true
      }
    }
  }

  const segs = lower.split('/').filter(Boolean)
  // Content previews may never expose a relocated Harness profile. Media callers
  // opt out only after applying their own extension, signature and fd checks.
  if (!options?.allowHarnessMedia) {
    const configured = path.resolve(harnessHome())
    let canonical = configured
    try { canonical = fs.realpathSync(configured) } catch { /* Missing homes still protect their configured path. */ }
    const absolute = path.resolve(filePath).replaceAll('\\', '/').replace(/[. ]+$/, '').toLowerCase()
    for (const root of [configured, canonical]) {
      const home = root.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
      if (absolute === home || absolute.startsWith(`${home}/`)) return true
    }
    if (segs.some(seg => seg.replace(/[. ]+$/, '') === '.dsh')) return true
  }
  for (const [i, seg] of segs.entries()) {
    if (seg.replace(/[. ]+$/, '') === PRISM_PRIVATE_DIRECTORY || seg === 'settings-snapshots') return true
    if (SENSITIVE_DIR_SEGMENTS.has(seg)) return true
    if (options?.allowGitRootSegment !== true && i < segs.length - 1 && seg === '.git') return true
    if (seg === 'thought-translator' && basesToCheck.some(b => b.endsWith('.json'))) return true
  }

  for (const suffix of SENSITIVE_SYS_SUFFIXES) {
    if (lower === suffix || lower.endsWith(suffix) || cleanLower === suffix || cleanLower.endsWith(suffix)) {
      return true
    }
  }

  return false
}

/**
 * Resolve canonical filesystem path using `fs.realpathSync.native` when available.
 * @param targetPath - Path to canonicalize.
 * @returns Canonicalized native filesystem path.
 */
export function canonicalRealpathSync(targetPath: string): string {
  /* v8 ignore next -- Node 22 always provides fs.realpathSync.native */
  if (typeof fs.realpathSync.native === 'function') {
    return fs.realpathSync.native(targetPath)
  }
  /* v8 ignore next -- fallback on non-native runtimes */
  return fs.realpathSync(targetPath)
}

/**
 * Normalize path string for cross-platform case-insensitive comparison on Windows.
 * @param p - Filesystem path.
 * @returns Normalized comparable path string.
 */
export function normalizeComparablePath(p: string): string {
  let norm = path.normalize(p)
  if (norm.length > 1 && (norm.endsWith(path.sep) || norm.endsWith('/'))) {
    norm = norm.slice(0, -1)
  }
  /* v8 ignore next -- platform-specific case folding */
  return process.platform === 'win32' ? norm.toLowerCase() : norm
}

/**
 * Return `true` if `candidatePath` sits strictly inside `rootDir` (never equal to `rootDir`).
 * @param rootDir - Canonical root directory.
 * @param candidatePath - Canonical candidate path.
 * @returns `true` if `candidatePath` is strictly contained within `rootDir`.
 */
export function isPathWithinRoot(rootDir: string, candidatePath: string): boolean {
  const rel = path.relative(rootDir, candidatePath)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * Return `true` if any component in `targetPath` up to `stopRoot` is a symbolic link.
 * @param targetPath - Target path to walk upward.
 * @param stopRoot - Optional ancestor stop directory.
 * @returns `true` if any traversed segment is a symbolic link or fails closed.
 */
export function hasSymlinkInChain(targetPath: string, stopRoot = ''): boolean {
  let cur = path.resolve(targetPath)
  const stop = stopRoot !== '' ? normalizeComparablePath(stopRoot) : ''
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      const st = fs.lstatSync(cur)
      if (st.isSymbolicLink()) return true
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      /* v8 ignore next -- non-ENOENT stat failure fails closed */
      if (code !== 'ENOENT') return true
    }
    if (stop !== '' && normalizeComparablePath(cur) === stop) break
    const parent = path.dirname(cur)
    if (parent === '' || parent === cur) break
    cur = parent
  }
  return false
}

/**
 * Assert that `filePath` and every existing ancestor component contains no symbolic links,
 * and if `filePath` exists, verify it is a non-hardlinked regular file (or directory).
 * @param filePath - Path to verify.
 * @param options - Expect directory instead of regular file.
 * @returns Resolved absolute path.
 */
export function assertNoSymlink(filePath: string, options?: { expectDir?: boolean }): string {
  const resolved = path.resolve(filePath)
  const root = path.parse(resolved).root
  const rel = path.relative(root, resolved)
  const parts = rel !== '' ? rel.split(path.sep).filter(Boolean) : []
  let cur = root
  for (const part of parts) {
    cur = path.join(cur, part)
    try {
      const st = fs.lstatSync(cur)
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing symbolic link path: ${cur}`)
      }
      if (cur === resolved) {
        if (options?.expectDir === true) {
          if (!st.isDirectory()) throw new Error(`Refusing non-directory path: ${cur}`)
        } else if (!st.isFile() || (typeof st.nlink === 'number' && st.nlink > 1)) {
          throw new Error(`Refusing unsafe non-regular or hardlinked target: ${cur}`)
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT') break
      throw err
    }
  }
  return resolved
}

/** Existing settings conflict code used by Host services for stale writes. */
export const ATOMIC_WRITE_CONFLICT_CODE = 'settings-conflict'

/** A compare-and-swap atomic write found different bytes on disk than the caller last read. */
export class AtomicWriteConflictError extends Error {
  readonly code = ATOMIC_WRITE_CONFLICT_CODE

  constructor() {
    super('Settings changed in another window. Review your draft and save again.')
    this.name = 'AtomicWriteConflictError'
  }
}

/**
 * Identify an atomic-write conflict across module instances and structured error copies.
 * @param error - Error raised by {@link atomicWriteFileExclusiveSync}.
 * @returns Whether the write was blocked because the durable bytes changed.
 */
export function isAtomicWriteConflictError(error: unknown): error is AtomicWriteConflictError {
  return error instanceof AtomicWriteConflictError
    || (error !== null && typeof error === 'object'
      && (error as { code?: unknown }).code === ATOMIC_WRITE_CONFLICT_CODE)
}

function readOptionalFileSync(filePath: string): Buffer | null {
  try {
    return fs.readFileSync(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return null
    throw error
  }
}

function matchesExpectedBytes(expected: string | Buffer | null, actual: Buffer | null): boolean {
  if (expected === null || actual === null) return expected === actual
  if (Buffer.isBuffer(expected)) return actual.equals(expected)
  // Configuration readers normalize a UTF-8 BOM before parsing. Treat that
  // encoding-only prefix as equivalent so a pristine upstream file can be
  // edited once without being reported as a concurrent settings conflict.
  const actualText = actual.toString('utf8').replace(/^\uFEFF/, '')
  const expectedText = expected.replace(/^\uFEFF/, '')
  return actualText === expectedText
}

const WINDOWS_RENAME_RETRY_DELAYS_MS = [15, 40] as const

function isRetryableWindowsRenameError(error: unknown): boolean {
  if (process.platform !== 'win32') return false
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES' || code === 'EEXIST'
}

function waitForRenameRetrySync(delayMs: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs)
}

function renameAtomicTempSync(tmp: string, resolved: string): void {
  let retry = 0
  for (;;) {
    try {
      fs.renameSync(tmp, resolved)
      return
    } catch (error) {
      if (!isRetryableWindowsRenameError(error) || retry >= WINDOWS_RENAME_RETRY_DELAYS_MS.length) throw error
      waitForRenameRetrySync(WINDOWS_RENAME_RETRY_DELAYS_MS[retry])
      retry += 1
    }
  }
}

/**
 * Atomically write `content` to `filePath` with `mode` (`0o600`), refusing symlinks.
 * @param filePath - Destination config file path.
 * @param content - UTF-8 content to persist.
 * @param mode - POSIX file mode (default `0o600`).
 * @param expectedContent - Optional exact bytes last read by the caller; `null` expects no file.
 */
export function atomicWriteFileExclusiveSync(
  filePath: string,
  content: string,
  mode = 0o600,
  expectedContent?: string | Buffer | null,
): void {
  const resolved = assertNoSymlink(filePath)
  const dir = path.dirname(resolved)
  fs.mkdirSync(dir, { recursive: true })
  assertNoSymlink(dir, { expectDir: true })
  if (expectedContent !== undefined && !matchesExpectedBytes(expectedContent, readOptionalFileSync(resolved))) {
    throw new AtomicWriteConflictError()
  }
  const tmp = path.join(
    dir,
    `.${path.basename(resolved)}.${String(process.pid)}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  )
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode, flag: 'wx' })
    assertNoSymlink(resolved)
    renameAtomicTempSync(tmp, resolved)
    try {
      fs.chmodSync(resolved, mode)
    } catch {
      /* v8 ignore next -- Windows ACL fallback */
    }
  } catch (err) {
    /* v8 ignore start -- temp cleanup on failed write/rename */
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    } catch {}
    throw err
    /* v8 ignore stop */
  }
}

/**
 * Constant-time UTF-8 string comparison using `crypto.timingSafeEqual`.
 * @param expectedHex - Expected secret token.
 * @param providedStr - Client-supplied secret token.
 * @returns `true` if both non-empty strings match in constant time.
 */
export function constantTimeTokenMatch(expectedHex: string, providedStr: string): boolean {
  if (expectedHex === '' || expectedHex.length !== providedStr.length) return false
  const a = Buffer.from(expectedHex, 'utf8')
  const b = Buffer.from(providedStr, 'utf8')
  /* v8 ignore next -- byte-length mismatch after UTF-8 encode of multi-byte input */
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * Validate `Host`, `sec-fetch-site`, and `Origin` headers for loopback HTTP endpoints.
 * Rejects non-loopback `Host`, `sec-fetch-site: cross-site` (except allowed sandbox/media),
 * and `Origin: null` (opaque sandboxed iframes).
 * @param req - Incoming HTTP request.
 * @param options - Loopback validation options.
 * @returns `true` if request origin, host, fetch-site, and peer address are trusted loopback.
 */
export function isTrustedLoopbackRequest(
  req: IncomingMessage,
  options?: { allowSandboxCrossSite?: boolean },
): boolean {
  const socketObj = req.socket as { remoteAddress?: unknown } | undefined
  const remoteAddr = typeof socketObj?.remoteAddress === 'string'
    ? socketObj.remoteAddress.trim().toLowerCase()
    : ''
  if (
    remoteAddr !== ''
    && remoteAddr !== '127.0.0.1'
    && remoteAddr !== '::1'
    && remoteAddr !== '::ffff:127.0.0.1'
  ) {
    return false
  }

  const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : ''
  if (rawHost === '') return false
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(rawHost)) {
    return false
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : ''
  if (origin !== '') {
    if (origin === 'null') {
      if (options?.allowSandboxCrossSite !== true) return false
    } else {
      let originUrl: URL
      try {
        originUrl = new URL(origin)
      } catch {
        return false
      }
      if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false
      const originHost = originUrl.host.toLowerCase()
      if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(originHost)) {
        return false
      }
      if (originHost !== rawHost) {
        return false
      }
    }
  }

  const fetchSite = typeof req.headers['sec-fetch-site'] === 'string'
    ? req.headers['sec-fetch-site'].trim().toLowerCase()
    : ''
  if (fetchSite === 'cross-site' && options?.allowSandboxCrossSite !== true) {
    return false
  }

  return true
}

/**
 * Send a JSON HTTP response with strict security headers (`nosniff`, `no-store`, `no-referrer`).
 * @param res - HTTP response object.
 * @param statusCode - HTTP status code.
 * @param bodyObj - JSON-serializable payload.
 * @param extraHeaders - Optional additional HTTP headers.
 */
export function sendPrismJson(
  res: ServerResponse,
  statusCode: number,
  bodyObj: unknown,
  extraHeaders?: Record<string, string | number>,
): void {
  /* v8 ignore next -- guard against double-sending headers */
  if (res.headersSent) return
  const buf = Buffer.from(JSON.stringify(bodyObj), 'utf8')
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  res.end(buf)
}

/**
 * Read and parse a bounded JSON request body from an `IncomingMessage`.
 * @param req - Incoming HTTP request.
 * @param maxBytes - Maximum permitted body byte length.
 * @returns Parsed JSON object or HTTP status/error outcome.
 */
export async function readJsonBody(
  req: IncomingMessage,
  maxBytes = 131_072,
): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  let total = 0
  const chunks: Buffer[] = []
  try {
    // Returning from the default async iterator destroys IncomingMessage. That
    // emits 'aborted' before the gateway can deliver a 413 to a connected caller.
    const input = typeof req.iterator === 'function' ? req.iterator({ destroyOnReturn: false }) : req
    for await (const rawChunk of input) {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(String(rawChunk), 'utf8')
      total += chunk.length
      if (total > maxBytes) {
        req.resume?.()
        return { ok: false, status: 413, error: 'Payload too large' }
      }
      chunks.push(chunk)
    }
  } catch {
    /* v8 ignore next -- aborted request stream */
    return { ok: false, status: 400, error: 'Failed to read request body' }
  }
  if (chunks.length === 0) return { ok: true, value: {} }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return { ok: true, value: {} }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'JSON root must be an object' }
  }
  return { ok: true, value: parsed as Record<string, unknown> }
}

/**
 * Validate raw URI/path syntax before filesystem resolution (length, control chars,
 * `%00`, `..`, UNC/NT device prefixes, Windows ADS, 8.3 short names, sensitive paths).
 * @param rawUri - Raw URI or path string.
 * @returns Normalized candidate path or validation error code.
 */
export function validateRawCandidatePath(
  rawUri: string,
): { ok: true; candidatePath: string } | { ok: false; error: string } {
  const raw = rawUri.trim()
  if (raw === '' || raw.length > MAX_URI_LENGTH) {
    return { ok: false, error: 'invalid_uri' }
  }
  if (CONTROL_CHAR_RE.test(raw) || /%00/i.test(raw)) {
    return { ok: false, error: 'invalid_uri' }
  }
  if (hasBlockedUncOrDevicePath(raw)) {
    return { ok: false, error: 'blocked_unc' }
  }

  let candidatePath = ''
  if (/^file:/i.test(raw)) {
    if (!/^file:\/\//i.test(raw)) {
      return { ok: false, error: 'invalid_uri' }
    }
    const afterScheme = raw.slice(7)
    const qIdx = afterScheme.search(/[?#]/)
    const rawPathPart = qIdx >= 0 ? afterScheme.slice(0, qIdx) : afterScheme
    /* v8 ignore next -- non-slash authority already rejected by hasBlockedUncOrDevicePath */
    if (!rawPathPart.startsWith('/')) {
      return { ok: false, error: 'blocked_unc' }
    }
    if (hasDotDotPathSegment(rawPathPart)) {
      return { ok: false, error: 'blocked_traversal' }
    }
    let decodedPart = ''
    try {
      decodedPart = decodeURIComponent(rawPathPart)
    } catch {
      /* v8 ignore next -- malformed percent already rejected by hasBlockedUncOrDevicePath */
      return { ok: false, error: 'invalid_uri' }
    }
    if (decodedPart === '' || CONTROL_CHAR_RE.test(decodedPart)) {
      return { ok: false, error: 'invalid_uri' }
    }
    /* v8 ignore start -- UNC in decoded file:// already caught by hasBlockedUncOrDevicePath */
    if (
      hasBlockedUncOrDevicePath(decodedPart)
      || (decodedPart.startsWith('/') && hasBlockedUncOrDevicePath(decodedPart.slice(1)))
    ) {
      return { ok: false, error: 'blocked_unc' }
    }
    /* v8 ignore stop */
    if (hasDotDotPathSegment(decodedPart)) {
      return { ok: false, error: 'blocked_traversal' }
    }
    let parsedUrl: URL
    try {
      parsedUrl = new URL(raw)
    } catch {
      /* v8 ignore next -- decodedPart checks catch malformed URLs first */
      return { ok: false, error: 'invalid_uri' }
    }
    /* v8 ignore next -- scheme already matched file:// */
    if (parsedUrl.protocol !== 'file:') return { ok: false, error: 'invalid_uri' }
    /* v8 ignore next -- non-empty hostname already rejected by hasBlockedUncOrDevicePath */
    if (parsedUrl.hostname !== '') return { ok: false, error: 'blocked_unc' }
    /* v8 ignore else -- rawPathPart starts with / */
    if (/^\/[A-Za-z]:[\\/]/.test(decodedPart)) {
      /* v8 ignore next -- POSIX vs win32 platform branch */
      candidatePath = process.platform === 'win32' ? path.resolve(decodedPart.slice(1)) : decodedPart
    } else if (decodedPart.startsWith('/')) {
      candidatePath = decodedPart
    } else {
      return { ok: false, error: 'invalid_uri' }
    }
  } else {
    const isWinDriveAbs = /^[A-Za-z]:[\\/]/.test(raw)
    if (!isWinDriveAbs && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)) {
      return { ok: false, error: 'invalid_uri' }
    }
    if (hasDotDotPathSegment(raw)) {
      return { ok: false, error: 'blocked_traversal' }
    }
    if (!isWinDriveAbs && !raw.startsWith('/')) {
      return { ok: false, error: 'invalid_uri' }
    }
    /* v8 ignore next -- POSIX vs win32 platform branch */
    candidatePath = isWinDriveAbs && process.platform === 'win32' ? path.resolve(raw) : raw
  }

  /* v8 ignore next -- UNC already checked before branch */
  if (hasBlockedUncOrDevicePath(candidatePath)) {
    return { ok: false, error: 'blocked_unc' }
  }
  if (hasBlockedWinSegment(candidatePath)) {
    return { ok: false, error: 'blocked_sensitive' }
  }
  if (isSensitivePath(candidatePath)) {
    return { ok: false, error: 'blocked_sensitive' }
  }
  if (/^[A-Za-z]:[\\/]/.test(candidatePath)) {
    if (candidatePath.slice(2).includes(':')) {
      return { ok: false, error: 'invalid_uri' }
    }
  } else {
    /* v8 ignore next -- POSIX path handling unreachable on win32 */
    if (process.platform === 'win32' || !candidatePath.startsWith('/')) {
      return { ok: false, error: 'invalid_uri' }
    }
  }

  return { ok: true, candidatePath }
}
