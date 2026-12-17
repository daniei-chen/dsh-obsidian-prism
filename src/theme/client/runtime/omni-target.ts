/** Parsing and workspace resolution for Omni file targets and line ranges. */

/** A local or remote Omni target with optional source-position metadata. */
export interface OmniResolvedTarget {
  target: string
  lineStart: number | null
  lineEnd: number | null
  column: number | null
}

const EMPTY_TARGET: OmniResolvedTarget = {
  target: '',
  lineStart: null,
  lineEnd: null,
  column: null,
}

function parsePositiveInteger(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null
  const parsed = Number.parseInt(value, 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/**
 * Split `#L10-L20`, `:10`, `:10:5`, or `(10,5)` from a path or file URI.
 * HTTP(S) and mail targets are returned intact because their fragments and ports
 * are part of the remote address rather than local source coordinates.
 */
export function splitOmniLineSuffix(rawInput: string): OmniResolvedTarget {
  let raw = String(rawInput ?? '').trim()
  if (raw === '') return { ...EMPTY_TARGET }
  if (/^(?:https?:\/\/|localhost:\d{1,5}(?:\/|$)|mailto:)/i.test(raw)) {
    return { target: raw, lineStart: null, lineEnd: null, column: null }
  }
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim()
  }
  if (raw === '' || raw.includes('\0') || /[\x00-\x1f\x7f]/.test(raw)) {
    return { ...EMPTY_TARGET }
  }

  let lineStart: number | null = null
  let lineEnd: number | null = null
  let column: number | null = null

  const hashMatch = /#L?(\d+)(?:-(?:L)?(\d+))?$/i.exec(raw)
  if (hashMatch?.[1] !== undefined) {
    const parsedStart = parsePositiveInteger(hashMatch[1])
    const parsedEnd = parsePositiveInteger(hashMatch[2])
    if (parsedStart !== null) {
      lineStart = parsedStart
      lineEnd = parsedEnd
      raw = raw.slice(0, hashMatch.index).trim()
    }
  }

  if (lineStart === null) {
    const parenMatch = /\((\d+)(?:,\s*(\d+))?\)$/.exec(raw)
    if (parenMatch?.[1] !== undefined) {
      const parsedStart = parsePositiveInteger(parenMatch[1])
      if (parsedStart !== null) {
        lineStart = parsedStart
        lineEnd = parsedStart
        column = parsePositiveInteger(parenMatch[2])
        raw = raw.slice(0, parenMatch.index).trim()
      }
    }
  }

  if (lineStart === null) {
    const colonMatch = /^(.*?):(\d+)(?:(?:-(\d+))|(?::(\d+)))?$/.exec(raw)
    const pathPart = colonMatch?.[1]?.trim() ?? ''
    const parsedStart = parsePositiveInteger(colonMatch?.[2])
    if (colonMatch !== null
      && pathPart !== ''
      && parsedStart !== null
      && !(pathPart.length === 1 && /^[A-Za-z]$/.test(pathPart))) {
      raw = pathPart
      lineStart = parsedStart
      lineEnd = parsePositiveInteger(colonMatch[3])
      column = parsePositiveInteger(colonMatch[4])
    }
  }

  return { target: raw.trim(), lineStart, lineEnd, column }
}

function resolveRelativeTarget(relativePath: string, workspaceRoot: string): string {
  const windows = /^[A-Za-z]:[\\/]/.test(workspaceRoot) || workspaceRoot.includes('\\')
  const separator = windows ? '\\' : '/'
  const normalizedRoot = windows
    ? workspaceRoot.replaceAll('/', '\\')
    : workspaceRoot.replaceAll('\\', '/')

  let prefix = ''
  let rootParts: string[]
  if (windows && /^[A-Za-z]:\\/.test(normalizedRoot)) {
    prefix = `${normalizedRoot.slice(0, 2)}\\`
    rootParts = normalizedRoot.slice(2).split('\\')
  } else if (windows && normalizedRoot.startsWith('\\\\')) {
    prefix = '\\\\'
    rootParts = normalizedRoot.slice(2).split('\\')
  } else if (!windows && normalizedRoot.startsWith('/')) {
    prefix = '/'
    rootParts = normalizedRoot.slice(1).split('/')
  } else {
    rootParts = normalizedRoot.split(separator)
  }

  const segments = rootParts.filter(Boolean)
  const relative = windows ? relativePath.replaceAll('/', '\\') : relativePath.replaceAll('\\', '/')
  for (const segment of relative.split(separator)) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return `${prefix}${segments.join(separator)}`
}

/**
 * Resolve a raw Omni file target against the workspace while preserving line metadata.
 * Remote URLs, absolute paths, drive paths, and file URIs remain untouched.
 */
export function resolveOmniOpenTarget(
  rawInput: string,
  workspaceRoot?: string | undefined,
): OmniResolvedTarget {
  const parsed = splitOmniLineSuffix(rawInput)
  const target = parsed.target
  if (target === '' || /^(?:https?:\/\/|mailto:|file:\/\/)/i.test(target)) return parsed
  if (/^(?:[A-Za-z]:[\\/]|[/\\]{1,2})/.test(target)) return parsed

  const root = workspaceRoot?.trim()
  if (!root) return parsed
  return { ...parsed, target: resolveRelativeTarget(target, root) }
}

/**
 * Identify a relative prose anchor that should open in the Omni local-file pane.
 * Remote schemes, root paths, fragments, and query-only links are left to their owners.
 */
export function isOmniRelativeFileHref(rawHref: string): boolean {
  const href = String(rawHref ?? '').trim()
  if (href === ''
    || href.startsWith('#')
    || href.startsWith('?')
    || /^[/\\]/.test(href)
    || /^[A-Za-z]:[\\/]/.test(href)
    || /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(href)
    || /^(?:mailto|data|javascript|blob|tel|ftp):/i.test(href)
    || href.includes('\0')
    || /[\x00-\x1f\x7f]/.test(href)) {
    return false
  }
  const { target } = splitOmniLineSuffix(href)
  if (target === '' || target.includes('?')) return false
  const basename = target.split(/[\\/]/).at(-1) ?? ''
  return /^[^/\\]+\.[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/.test(basename)
}
