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

/** Default deadline for bounded Prism API operations. */
export const PRISM_API_DEFAULT_TIMEOUT_MS = 10_000

/** Stable Prism API transport failure classes. */
export type PrismApiFailureCode = 'offline' | 'rpc-timeout' | 'rpc-error'

/** A classified Prism API transport or RPC failure. */
export class PrismApiError extends Error {
  readonly code: PrismApiFailureCode
  readonly status: number | undefined
  readonly retryable: boolean

  constructor(code: PrismApiFailureCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message)
    this.name = 'PrismApiError'
    this.code = code
    this.status = options.status
    this.retryable = code !== 'rpc-error' || options.status === undefined || options.status >= 500
    if (options.cause !== undefined) (this as Error & { cause?: unknown }).cause = options.cause
  }
}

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
  /** Positive deadline in milliseconds. Omit to retain the caller's unbounded transport behavior. */
  timeoutMs?: number | undefined
}

interface PrismApiDeadline {
  signal: AbortSignal | undefined
  timedOut: () => boolean
  dispose: () => void
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException(typeof signal.reason === 'string' ? signal.reason : 'The operation was aborted', 'AbortError')
}

function createPrismApiDeadline(signal: AbortSignal | undefined, timeoutMs: number | undefined): PrismApiDeadline {
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { signal, timedOut: () => false, dispose: () => {} }
  }
  const controller = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const forwardAbort = () => controller.abort(signal?.reason)
  if (signal?.aborted) {
    forwardAbort()
  } else {
    signal?.addEventListener('abort', forwardAbort, { once: true })
    timer = setTimeout(() => {
      timedOut = true
      controller.abort(new DOMException('Prism API request timed out', 'TimeoutError'))
    }, timeoutMs)
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener('abort', forwardAbort)
    },
  }
}

function waitForAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return promise
  if (signal.aborted) {
    // The lower-level operation may still settle later. Observe that result so
    // an already-cancelled caller cannot leave an unhandled rejection behind.
    void promise.catch(() => {})
    return Promise.reject(abortReason(signal))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup()
      reject(abortReason(signal))
    }
    const cleanup = () => signal.removeEventListener('abort', onAbort)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { cleanup(); resolve(value) },
      error => { cleanup(); reject(error) },
    )
  })
}

function classifyTransportFailure(error: unknown, deadline: PrismApiDeadline, callerSignal: AbortSignal | undefined): unknown {
  if (deadline.timedOut()) return new PrismApiError('rpc-timeout', 'Prism API request timed out', { cause: error })
  if (callerSignal?.aborted) return abortReason(callerSignal)
  if (error instanceof PrismApiError) return error
  const message = error instanceof Error && error.name !== 'AbortError'
    ? error.message
    : 'Prism API transport is offline'
  return new PrismApiError('offline', message || 'Prism API transport is offline', { cause: error })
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
  if (getPrismApiToken(doc) === rejected) {
    let meta = doc.querySelector(META_TOKEN_SELECTOR)
    if (!meta) {
      meta = doc.createElement('meta')
      meta.setAttribute('name', 'dsh-prism-api-token')
      doc.head.append(meta)
    }
    meta.setAttribute('content', refreshed)
  }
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
  const deadline = createPrismApiDeadline(options.signal, options.timeoutMs)
  const headers: Record<string, string> = {}
  if (token) headers['X-Prism-Token'] = token
  const method = options.method ?? (options.body !== undefined ? 'POST' : 'GET')
  const init: RequestInit = {
    method,
    headers,
    credentials: 'same-origin',
  }
  if (deadline.signal) {
    init.signal = deadline.signal
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  try {
    let response: Response
    try {
      response = await waitForAbort(fetch(url, init), deadline.signal)
    } catch (error) {
      throw classifyTransportFailure(error, deadline, options.signal)
    }
    if (response.status === 401) {
      let refreshed = token
      try {
        refreshed = await waitForAbort(refreshRejectedToken(doc, token, deadline.signal), deadline.signal)
      } catch (error) {
        if (deadline.timedOut() || options.signal?.aborted) throw classifyTransportFailure(error, deadline, options.signal)
        // An unavailable boot document cannot replace the original authentication error.
      }
      if (refreshed !== '' && refreshed !== token) {
        if (deadline.signal?.aborted) {
          throw classifyTransportFailure(abortReason(deadline.signal), deadline, options.signal)
        }
        headers['X-Prism-Token'] = refreshed
        try {
          response = await waitForAbort(fetch(url, init), deadline.signal)
        } catch (error) {
          throw classifyTransportFailure(error, deadline, options.signal)
        }
      }
    }
    if (!response.ok) {
      let message = `HTTP ${response.status}`
      try {
        const errJson = (await waitForAbort(response.json(), deadline.signal)) as { error?: string }
        if (typeof errJson.error === 'string' && errJson.error.length > 0) {
          message = errJson.error
        }
      } catch (error) {
        if (deadline.timedOut() || options.signal?.aborted) throw classifyTransportFailure(error, deadline, options.signal)
        /* keep HTTP status message */
      }
      throw new PrismApiError('rpc-error', message, { status: response.status })
    }
    try {
      return (await waitForAbort(response.json(), deadline.signal)) as T
    } catch (error) {
      if (deadline.timedOut() || options.signal?.aborted) throw classifyTransportFailure(error, deadline, options.signal)
      throw new PrismApiError('rpc-error', 'Prism API returned an invalid JSON response', {
        status: response.status,
        cause: error,
      })
    }
  } finally {
    deadline.dispose()
  }
}

/**
 * Locate the conversation composer input.
 *
 * Hosts disagree on the element: older ones render a `<textarea>`, while DeepSeek
 * Harness renders a contenteditable `div[role="textbox"]`. Both are returned so callers
 * can branch on the element kind. The contenteditable lookup stays inside the composer
 * card when that card exists, so an unrelated editable region is never mistaken for the
 * conversation input.
 * @param doc - Target document to query.
 * @returns Matching composer element or `null` when absent.
 */
export function findComposerInput(doc: Document = document): HTMLElement | null {
  const textarea =
    doc.querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')
    ?? doc.querySelector<HTMLTextAreaElement>('[data-composer-card] textarea')
    ?? doc.querySelector<HTMLTextAreaElement>('[data-testid="composer-input"]')
    ?? doc.querySelector<HTMLTextAreaElement>('textarea[data-prism-composer]')
  if (textarea !== null) return textarea
  return doc.querySelector<HTMLElement>('[data-composer-card] [contenteditable="true"]')
    ?? doc.querySelector<HTMLElement>('[data-composer-card] [role="textbox"]')
    ?? doc.querySelector<HTMLElement>('[role="textbox"][contenteditable="true"]')
    ?? doc.querySelector<HTMLTextAreaElement>('textarea')
}

/**
 * Replace the whole content of a contenteditable composer.
 *
 * `insertText` keeps the host framework's own input pipeline (selection, IME state,
 * undo history) and is what Harness expects. Environments without `execCommand`, such as
 * jsdom, fall back to a direct text write plus an input event.
 * @param target - Contenteditable composer element.
 * @param text - Replacement text.
 * @param doc - Document owning the target.
 */
function replaceEditableText(target: HTMLElement, text: string, doc: Document): void {
  const selection = doc.defaultView?.getSelection() ?? null
  if (selection !== null) {
    const range = doc.createRange()
    range.selectNodeContents(target)
    selection.removeAllRanges()
    selection.addRange(range)
  }
  // oxlint-disable-next-line typescript/no-deprecated -- insertText preserves the Harness Lexical input pipeline and native undo history.
  if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) {
    // The framework commits the inserted text asynchronously, so the DOM read is not
    // authoritative here; a `true` return means the pipeline accepted the edit.
    return
  }
  target.textContent = text
  target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
}

/**
 * Replace the composer draft text.
 *
 * The `dsh:prism:apply-draft` event remains the first attempt so a host that listens for
 * it keeps its own state authoritative. A `<textarea>` then falls back to the native value
 * setter; a contenteditable composer goes through `replaceEditableText`.
 * @param text - Draft text to apply.
 * @param doc - Target document containing the composer input.
 * @param focus - Whether to focus the composer after applying the draft.
 * @returns `true` if a composer element was found and updated.
 */
export function applyDraftToComposer(
  text: string,
  doc: Document = document,
  focus = true,
): boolean {
  const target = findComposerInput(doc)
  if (target === null) return false
  target.dispatchEvent(new CustomEvent('dsh:prism:apply-draft', {
    detail: { text },
    bubbles: false,
  }))
  if (target instanceof HTMLTextAreaElement) {
    if (target.value !== text) {
      /* v8 ignore start -- jsdom/browser always provides HTMLTextAreaElement value setter */
      const proto = typeof HTMLTextAreaElement !== 'undefined' ? HTMLTextAreaElement.prototype : undefined
      const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : undefined
      if (descriptor?.set) {
        descriptor.set.call(target, text)
      } else {
        target.value = text
      }
      /* v8 ignore stop */
      target.dispatchEvent(new Event('input', { bubbles: true }))
    }
  } else if (target.textContent !== text) {
    replaceEditableText(target, text, doc)
  }
  if (focus) target.focus()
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
