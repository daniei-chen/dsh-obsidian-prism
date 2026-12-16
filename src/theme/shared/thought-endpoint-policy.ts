/**
 * Client-safe mirror of the host Thought Translator endpoint policy.
 *
 * Keep `BLOCKED_AI_PORTS`, `isBlockedSsrfHost`, and `isKeylessAllowedEndpoint`
 * aligned with `src/theme/host/thought-proxy.ts` so the settings UI never
 * promises keyless access that the host will reject, or requires a key for an
 * endpoint the host accepts.
 */

/** Sensitive/non-HTTP TCP ports blocked on outbound AI endpoint connections. */
export const BLOCKED_AI_PORTS = new Set([
  21, 22, 23, 25, 53, 110, 135, 139, 143, 445, 1433, 3306, 3389, 5432, 6379, 11211, 27017,
])

const RAW_PROXY_CONTROL_RE = /[\r\n\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/
const TRIMMED_PROXY_CONTROL_RE = /[\x00-\x1f\x7f]/
const MASKED_PROXY_CREDENTIAL_RE = /^[a-z][a-z0-9+.-]*:\/\/\*\*\*@/i

/** Return `true` if a raw proxy input contains disallowed control characters. */
export function hasInvalidThoughtProxyControlChars(rawProxy: string): boolean {
  const trimmed = rawProxy.trim()
  return RAW_PROXY_CONTROL_RE.test(rawProxy)
    || (trimmed !== '' && TRIMMED_PROXY_CONTROL_RE.test(trimmed))
}

/** Outbound proxy mode shared by host settings and connection-test preflight. */
export type ThoughtProxyPolicyMode = 'auto' | 'custom' | 'direct'

/** Explicit proxy selection override accepted by host connection tests. */
export interface ThoughtProxyOverride {
  proxyMode?: ThoughtProxyPolicyMode | undefined
  /** Raw or masked proxy URL supplied alongside the test request. */
  customProxyUrl?: string | undefined
}

/** Saved proxy state used to validate and resolve an override. */
export interface ThoughtProxyPolicyState {
  proxyMode: ThoughtProxyPolicyMode
  proxyUrl: string
  maskedProxyUrl: string
}

export type ThoughtProxySelectionResult =
  | { ok: true; override: ThoughtProxyOverride | null; mode: ThoughtProxyPolicyMode; proxyUrl: string }
  | { ok: false; error: string }

function parseIpv4Octets(raw: string): [number, number, number, number] | null {
  const parts = raw.split('.')
  if (parts.length !== 4) return null
  const out: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (!Number.isInteger(n) || n < 0 || n > 255) return null
    out.push(n)
  }
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0, out[3] ?? 0]
}

function isBlockedCloudOrUnspecifiedIpv4(a: number, b: number, c: number, d: number): boolean {
  if (a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 100 && b === 100 && c === 100 && d === 200) return true
  if (a >= 224) return true
  return false
}

function parseIpv6Hextets(raw: string): number[] | null {
  let s = raw.trim().toLowerCase().replace(/^\[|\]$/g, '')
  const zoneIdx = s.indexOf('%')
  if (zoneIdx >= 0) s = s.slice(0, zoneIdx)
  if (!s.includes(':')) return null

  let ipv4Tail: [number, number] | null = null
  const lastColon = s.lastIndexOf(':')
  const tailPart = s.slice(lastColon + 1)
  if (tailPart.includes('.')) {
    const octets = parseIpv4Octets(tailPart)
    if (octets === null) return null
    ipv4Tail = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]]
    s = lastColon > 0 && s[lastColon - 1] === ':' ? s.slice(0, lastColon + 1) : s.slice(0, lastColon)
  }

  const targetGroups = ipv4Tail !== null ? 6 : 8
  const dblIdx = s.indexOf('::')
  let groups: string[]
  if (dblIdx >= 0) {
    if (s.includes('::', dblIdx + 2)) return null
    const leftStr = s.slice(0, dblIdx)
    const rightStr = s.slice(dblIdx + 2)
    const left = leftStr !== '' ? leftStr.split(':') : []
    const right = rightStr !== '' ? rightStr.split(':') : []
    const missing = targetGroups - left.length - right.length
    if (missing < 1) return null
    groups = [...left, ...new Array<string>(missing).fill('0'), ...right]
  } else {
    groups = s.split(':')
    if (groups.length !== targetGroups) return null
  }

  const hextets: number[] = []
  for (const grp of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(grp)) return null
    hextets.push(Number.parseInt(grp, 16))
  }
  if (ipv4Tail !== null) hextets.push(ipv4Tail[0], ipv4Tail[1])
  return hextets.length === 8 ? hextets : null
}

function extractEmbeddedIpv4FromIpv6(h: number[]): [number, number, number, number] | null {
  const isV4Mapped = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff
  const isV4Translated = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0
  const h6 = h[6] ?? 0
  const h7 = h[7] ?? 0
  const isV4Compatible =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0
    && (h6 !== 0 || (h7 !== 0 && h7 !== 1))
  const isNat64 = h[0] === 0x0064 && h[1] === 0xff9b && ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 0x0001)
  if (isV4Mapped || isV4Translated || isV4Compatible || isNat64) {
    return [h6 >> 8, h6 & 0xff, h7 >> 8, h7 & 0xff]
  }
  const h1 = h[1] ?? 0
  const h2 = h[2] ?? 0
  if (h[0] === 0x2002) {
    return [h1 >> 8, h1 & 0xff, h2 >> 8, h2 & 0xff]
  }
  return null
}

/** Return `true` if `rawHost` is a cloud metadata, unspecified, link-local, or malformed SSRF target. */
export function isBlockedSsrfHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (host === '') return true
  if (
    host === 'metadata.google.internal'
    || host.endsWith('.metadata.google.internal')
    || host === 'metadata.goog'
    || host === 'metadata'
    || host === 'instance-data'
  ) {
    return true
  }

  const v4 = parseIpv4Octets(host)
  if (v4 !== null) return isBlockedCloudOrUnspecifiedIpv4(v4[0], v4[1], v4[2], v4[3])

  if (host.includes(':')) {
    const h = parseIpv6Hextets(host)
    if (h === null) return true
    if (h.every(x => x === 0)) return true
    if (((h[0] ?? 0) & 0xffc0) === 0xfe80) return true
    if (h[0] === 0xfd00 && h[1] === 0x0ec2) return true
    const embedded = extractEmbeddedIpv4FromIpv6(h)
    if (embedded !== null && isBlockedCloudOrUnspecifiedIpv4(embedded[0], embedded[1], embedded[2], embedded[3])) {
      return true
    }
  }

  return false
}

/**
 * Return `true` if `rawUrl` points to a local loopback or LAN endpoint where
 * keyless inference (Ollama/LM Studio/vLLM) is permitted, while still blocking
 * SSRF targets and unsafe ports.
 */
export function isKeylessAllowedEndpoint(rawUrl: string): boolean {
  const raw = rawUrl.trim()
  if (raw === '') return false
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)
    || /^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+(?:[/?#]|$))/.test(raw)
  const withProto = hasExplicitScheme ? raw : `http://${raw}`
  try {
    const parsed = new URL(withProto)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (isBlockedSsrfHost(host)) return false
    if (parsed.port !== '' && BLOCKED_AI_PORTS.has(Number(parsed.port))) return false
    if (
      host === 'localhost'
      || host.endsWith('.localhost')
      || host === '::1'
      || host === 'host.docker.internal'
      || host === 'gateway.docker.internal'
    ) {
      return true
    }
    if (/^127(?:\.\d{1,3}){3}$/.test(host)) return true
    if (/^10(?:\.\d{1,3}){3}$/.test(host)) return true
    if (/^192\.168(?:\.\d{1,3}){2}$/.test(host)) return true
    if (/^172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2}$/.test(host)) return true
    if (/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2}$/.test(host)) return true
    if (/^(?:f[cd][0-9a-f]{2}:|fe80:)/i.test(host)) return true
    if (/\.(?:local|lan|internal|home|arpa)$/i.test(host)) return true
    if (!host.includes('.') && !host.includes(':')) return true
    return false
  } catch {
    return false
  }
}

/**
 * Validate an OpenAI-compatible Base URL with the same rules used by host
 * save and test-connection preflight (`http:`/`https:`, no credentials, no
 * blocked ports, and SSRF-hardened host rejection).
 */
export function validateThoughtEndpointUrl(
  rawUrl: string,
): { ok: true; url: string; insecureHttp: boolean } | { ok: false; reason: string; error: string } {
  const trimmed = rawUrl.trim()
  if (trimmed === '' || /[\x00-\x08\x0e-\x1f\x7f\s]/.test(trimmed)) {
    return { ok: false, reason: 'invalid-url', error: 'Invalid Base URL format' }
  }
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    || /^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+(?:[/?#]|$))/.test(trimmed)
  const withProto = hasExplicitScheme ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(withProto)
  } catch {
    return { ok: false, reason: 'invalid-url', error: 'Invalid Base URL format' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'invalid-protocol', error: `Unsupported protocol: ${parsed.protocol}` }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'credentials-in-url', error: 'Credentials inside Base URL are not allowed' }
  }
  const port = parsed.port !== '' ? Number(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80)
  if (!Number.isInteger(port) || port < 1 || port > 65535 || BLOCKED_AI_PORTS.has(port)) {
    return { ok: false, reason: 'blocked-port', error: `Blocked target port: ${String(port)}` }
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isBlockedSsrfHost(host)) {
    return { ok: false, reason: 'blocked-ssrf-host', error: 'Blocked target host (SSRF protection)' }
  }
  const pathname = parsed.pathname.replace(/\/+$/, '')
  return {
    ok: true,
    url: `${parsed.origin}${pathname}`,
    insecureHttp: parsed.protocol === 'http:',
  }
}

/**
 * Validate a custom outbound proxy URL with the same protocol, port, and SSRF
 * rules used by host saveSettings and fetchViaProxy preflight.
 */
export function validateThoughtProxyUrl(
  rawProxy: string,
): { ok: true; url: string } | { ok: false; error: string } {
  if (hasInvalidThoughtProxyControlChars(rawProxy)) {
    return { ok: false, error: 'Invalid proxy URL' }
  }
  const trimmed = rawProxy.trim()
  if (trimmed === '') {
    return { ok: false, error: 'Invalid proxy URL' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: 'Malformed proxy URL' }
  }
  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
    return { ok: false, error: `Unsupported proxy protocol: ${parsed.protocol}` }
  }
  const defaultPort = parsed.protocol === 'https:' ? 443 : parsed.protocol === 'http:' ? 80 : 1080
  const port = parsed.port !== '' ? Number(parsed.port) : defaultPort
  if (!Number.isInteger(port) || port < 1 || port > 65535 || BLOCKED_AI_PORTS.has(port)) {
    return { ok: false, error: `Blocked proxy port: ${String(port)}` }
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isBlockedSsrfHost(host)) {
    return { ok: false, error: 'Blocked SSRF proxy host' }
  }
  return { ok: true, url: parsed.href }
}

/**
 * Resolve the effective outbound proxy policy for a saved configuration plus
 * an optional explicit test/request override. Custom URLs are validated with
 * the same rules as saveSettings before any network work starts; a masked URL
 * may only reuse the exact credentials already stored on the host.
 */
export function resolveThoughtProxySelection(
  saved: ThoughtProxyPolicyState,
  input?: { proxyMode?: unknown; customProxyUrl?: unknown } | null,
): ThoughtProxySelectionResult {
  let override: ThoughtProxyOverride | null = null
  if (input !== null && input !== undefined && (input.proxyMode !== undefined || input.customProxyUrl !== undefined)) {
    if (input.customProxyUrl !== undefined && typeof input.customProxyUrl !== 'string') {
      return { ok: false, error: 'Invalid proxy URL' }
    }
    const rawProxy = typeof input.customProxyUrl === 'string' ? input.customProxyUrl : ''
    if (hasInvalidThoughtProxyControlChars(rawProxy)) {
      return { ok: false, error: 'Invalid proxy URL' }
    }
    const proxyMode = input.proxyMode === 'auto' || input.proxyMode === 'custom' || input.proxyMode === 'direct'
      ? input.proxyMode
      : undefined
    override = {
      ...(proxyMode !== undefined ? { proxyMode } : {}),
      ...(typeof input.customProxyUrl === 'string' ? { customProxyUrl: input.customProxyUrl } : {}),
    }
  }

  const hasOverrideMode = override?.proxyMode !== undefined
  const overrideUrl = override?.customProxyUrl
  const hasOverrideUrl = typeof overrideUrl === 'string'
  const rawOverride = typeof overrideUrl === 'string' ? overrideUrl : ''
  const trimmedOverride = rawOverride.trim()
  const mode: ThoughtProxyPolicyMode = hasOverrideMode && override?.proxyMode !== undefined
    ? override.proxyMode
    : trimmedOverride !== ''
      ? 'custom'
      : saved.proxyMode

  const savedMask = saved.proxyUrl !== '' ? saved.maskedProxyUrl : ''
  const matchesSavedMask = hasOverrideUrl && trimmedOverride !== '' && savedMask !== '' && trimmedOverride === savedMask
  // Validate every explicitly supplied non-empty proxy URL, including when the
  // selected mode would ignore it, so test-connection and save reject the same
  // malformed or unsafe values.
  if (hasOverrideUrl && trimmedOverride !== '' && !matchesSavedMask) {
    if (MASKED_PROXY_CREDENTIAL_RE.test(trimmedOverride)) {
      return { ok: false, error: 'Invalid proxy credentials' }
    }
    const checked = validateThoughtProxyUrl(rawOverride)
    if (!checked.ok) return { ok: false, error: checked.error }
  }
  if (mode === 'direct') return { ok: true, override, mode, proxyUrl: '' }
  if (mode !== 'custom') return { ok: true, override, mode, proxyUrl: '' }

  let rawCustom = saved.proxyUrl
  if (hasOverrideUrl) {
    if (trimmedOverride === '') rawCustom = ''
    else if (matchesSavedMask) rawCustom = saved.proxyUrl
    else rawCustom = rawOverride
  }
  if (rawCustom.trim() === '') return { ok: true, override, mode, proxyUrl: '' }
  const checked = validateThoughtProxyUrl(rawCustom)
  if (!checked.ok) return { ok: false, error: checked.error }
  return { ok: true, override, mode, proxyUrl: checked.url }
}
