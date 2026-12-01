/**
 * Shared client-side transport bridge to `/prism-api/*` host endpoints and
 * composer draft application (`dsh:prism:apply-draft`).
 */

export interface PrismBootFlags {
  suggesterEnabled: boolean
  wallpaperEnabled: boolean
}

const META_TOKEN_SELECTOR = 'meta[name="dsh-prism-api-token"]'
const META_BOOT_FLAGS_SELECTOR = 'meta[name="dsh-prism-boot-flags"]'

/**
 * Read the per-boot Prism API token injected into `<meta name="dsh-prism-api-token">`.
 * @param doc - Target document to inspect.
 * @returns Trimmed token string, or empty string when absent.
 */
export function getPrismApiToken(doc: Document = document): string {
  const meta = doc.querySelector(META_TOKEN_SELECTOR)
  return meta?.getAttribute('content')?.trim() ?? ''
}

/**
 * Parse lightweight opt-in boot flags exposed via `<meta name="dsh-prism-boot-flags">`.
 * @param doc - Target document to inspect.
 * @returns Normalized boot flag state.
 */
export function getPrismBootFlags(doc: Document = document): PrismBootFlags {
  const meta = doc.querySelector(META_BOOT_FLAGS_SELECTOR)
  const raw = meta?.getAttribute('content')?.trim()
  if (!raw) return { suggesterEnabled: false, wallpaperEnabled: false }
  try {
    const parsed = JSON.parse(raw) as Partial<PrismBootFlags>
    return {
      suggesterEnabled: Boolean(parsed.suggesterEnabled),
      wallpaperEnabled: Boolean(parsed.wallpaperEnabled),
    }
  } catch {
    return { suggesterEnabled: false, wallpaperEnabled: false }
  }
}

/**
 * Normalize a Prism API route and optionally append the per-boot token query parameter.
 * @param route - Relative `/prism-api/...` route.
 * @param includeToken - Whether to append `?token=` for direct media requests.
 * @param doc - Target document providing the boot meta tag.
 * @returns Normalized request URL path.
 */
export function buildPrismApiUrl(
  route: string,
  includeToken = false,
  doc: Document = document,
): string {
  const normalized = route.startsWith('/') ? route : `/${route}`
  if (!includeToken) return normalized
  const token = getPrismApiToken(doc)
  if (!token) return normalized
  const sep = normalized.includes('?') ? '&' : '?'
  return `${normalized}${sep}token=${encodeURIComponent(token)}`
}

/** Request options accepted by {@link callPrismApi}. */
export interface PrismApiCallOptions {
  method?: 'GET' | 'POST' | undefined
  body?: unknown
  signal?: AbortSignal | undefined
  doc?: Document | undefined
}

async function refreshRejectedToken(doc: Document, rejected: string, signal?: AbortSignal): Promise<string> {
  if (getPrismApiToken(doc) !== rejected) return getPrismApiToken(doc)
  const response = await fetch('/', {
    credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'text/html' },
    ...(signal === undefined ? {} : { signal }),
  })
  if (!response.ok) return rejected
  const boot = new DOMParser().parseFromString(await response.text(), 'text/html')
  signal?.throwIfAborted()
  const refreshed = getPrismApiToken(boot)
  if (!/^[a-f0-9]{64}$/i.test(refreshed)) return rejected
  // Another request may already have published a later boot while this read was pending.
  if (getPrismApiToken(doc) === rejected) doc.querySelector(META_TOKEN_SELECTOR)?.setAttribute('content', refreshed)
  return getPrismApiToken(doc)
}

/**
 * Send an authenticated JSON request to a `/prism-api/*` host endpoint.
 * An explicit 401 may refresh the boot token and retry once; transport and
 * server failures never replay a possibly committed operation.
 * @param route - Target `/prism-api/...` route.
 * @param options - Request method, JSON payload, signal, and document overrides.
 * @returns Parsed JSON response body.
 */
export async function callPrismApi<T>(
  route: string,
  options: PrismApiCallOptions = {},
): Promise<T> {
  const doc = options.doc ?? document
  const url = buildPrismApiUrl(route, false, doc)
  const token = getPrismApiToken(doc)
  const headers: Record<string, string> = {}
  if (token) headers['X-Prism-Token'] = token
  const method = options.method ?? (options.body !== undefined ? 'POST' : 'GET')
  const init: RequestInit = {
    method,
    headers,
    credentials: 'same-origin',
  }
  if (options.signal) {
    init.signal = options.signal
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  let response = await fetch(url, init)
  if (response.status === 401 && token !== '') {
    let refreshed = token
    try {
      refreshed = await refreshRejectedToken(doc, token, options.signal)
    } catch (error) {
      if (options.signal?.aborted) throw error
      // An unavailable boot document cannot replace the original authentication error.
    }
    if (refreshed !== '' && refreshed !== token) {
      options.signal?.throwIfAborted()
      headers['X-Prism-Token'] = refreshed
      response = await fetch(url, init)
    }
  }
  if (!response.ok) {
    let message = `HTTP ${response.status}`
    try {
      const errJson = (await response.json()) as { error?: string }
      if (typeof errJson.error === 'string' && errJson.error.length > 0) {
        message = errJson.error
      }
    } catch {
      /* keep HTTP status message */
    }
    throw new Error(message)
  }
  return (await response.json()) as T
}

/**
 * Locate the primary conversation composer `<textarea>` element.
 * @param doc - Target document to query.
 * @returns Matching `<textarea>` or `null` when absent.
 */
export function findComposerInput(doc: Document = document): HTMLTextAreaElement | null {
  const el =
    doc.querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')
    ?? doc.querySelector<HTMLTextAreaElement>('[data-composer-card] textarea')
    ?? doc.querySelector<HTMLTextAreaElement>('[data-testid="composer-input"]')
    ?? doc.querySelector<HTMLTextAreaElement>('textarea[data-prism-composer]')
    ?? doc.querySelector<HTMLTextAreaElement>('textarea')
  return el
}

/**
 * Replace the composer input text using `dsh:prism:apply-draft` with React value-setter fallback.
 * @param text - Draft text to apply.
 * @param doc - Target document containing the composer input.
 * @param focus - Whether to focus the composer after applying the draft.
 * @returns `true` if a composer `<textarea>` was found and updated.
 */
export function applyDraftToComposer(
  text: string,
  doc: Document = document,
  focus = true,
): boolean {
  const textarea = findComposerInput(doc)
  if (!textarea) return false
  textarea.dispatchEvent(new CustomEvent('dsh:prism:apply-draft', {
    detail: { text },
    bubbles: false,
  }))
  if (textarea.value !== text) {
    /* v8 ignore start -- jsdom/browser always provides HTMLTextAreaElement value setter */
    const proto = typeof HTMLTextAreaElement !== 'undefined' ? HTMLTextAreaElement.prototype : undefined
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : undefined
    if (descriptor?.set) {
      descriptor.set.call(textarea, text)
    } else {
      textarea.value = text
    }
    /* v8 ignore stop */
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (focus) textarea.focus()
  return true
}

/**
 * Determine whether an event target resides inside an editable control.
 * @param target - DOM event target to inspect.
 * @returns `true` if target is an input, textarea, select, or contenteditable region.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true
  }
  return target.isContentEditable || target.getAttribute('contenteditable') === 'true' || target.closest('[contenteditable="true"]') !== null
}

/**
 * Format selected conversation text as a Markdown blockquote.
 * @param text - Raw selected text.
 * @returns Quoted Markdown block or empty string if blank.
 */
export function formatSelectionBlock(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  return trimmed
    .split(/\r?\n/)
    .map(line => `> ${line}`)
    .join('\n')
}
