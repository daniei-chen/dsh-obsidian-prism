import { callPrismApi } from './prism-api.ts'

// Adapted from RMvdesi / Obsidian Prism beta.10 vendor/custom-assets/custom-assets-client.js
// (6a8919dd41ee5db907692d79cbf7094f18787456, GPL-3.0-only). The Harness Host owns reads and sanitization.
const STATUS_ATTRIBUTE = 'data-ag-prism-custom-css'
const FILE_STATUSES = new Set(['active', 'empty', 'missing', 'rejected-too-large', 'rejected-symlink',
  'rejected-non-file', 'error'])

interface CustomCssSnapshot {
  ok: boolean
  revision: string
  css: string
  status: string
}

function isCustomCssSnapshot(value: unknown): value is CustomCssSnapshot {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const state = value as Partial<CustomCssSnapshot>
  return state.ok === true && typeof state.revision === 'string' && typeof state.css === 'string'
    && typeof state.status === 'string' && FILE_STATUSES.has(state.status)
}

export class CustomCssController {
  private enabled = false
  private disposed = false
  private style: HTMLStyleElement | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private pending: AbortController | undefined
  private interval = 2500
  private revision = ''
  private readonly wake = () => {
    clearTimeout(this.timer)
    // A save supersedes even an already dispatched poll. The aborted request
    // must not restore an older revision or schedule a second polling loop.
    this.pending?.abort()
    this.pending = undefined
    if (!this.doc.hidden) void this.refresh()
  }

  constructor(private readonly doc: Document) {
    doc.addEventListener('visibilitychange', this.wake)
    doc.defaultView?.addEventListener('dsh:prism:custom-css-changed', this.wake)
  }

  configure(enabled: boolean, interval: number): void {
    const changedInterval = this.interval !== interval
    this.interval = interval
    if (this.disposed) return
    if (this.enabled === enabled) {
      if (enabled && changedInterval && !this.pending) { clearTimeout(this.timer); void this.refresh() }
      return
    }
    this.enabled = enabled
    if (enabled) void this.refresh()
    else {
      clearTimeout(this.timer)
      this.pending?.abort()
      this.pending = undefined
      this.removeSheet()
    }
  }

  private removeSheet(status?: string): void {
    this.style?.remove()
    this.style = undefined
    this.revision = ''
    const root = this.doc.documentElement
    if (root) {
      for (const tier of ['ui', 'chat', 'code']) root.removeAttribute('data-prism-css-' + tier)
      if (status === undefined) root.removeAttribute(STATUS_ATTRIBUTE)
      else if (root.getAttribute(STATUS_ATTRIBUTE) !== status) root.setAttribute(STATUS_ATTRIBUTE, status)
    }
  }

  private async refresh(): Promise<void> {
    if (!this.enabled || this.disposed || this.doc.hidden || this.pending) return
    const request = new AbortController()
    this.pending = request
    try {
      const state = await callPrismApi<CustomCssSnapshot>('/prism-api/custom-css', { method: 'GET', signal: request.signal, doc: this.doc })
      if (request.signal.aborted || this.disposed || !this.enabled) return
      if (!isCustomCssSnapshot(state)) return this.removeSheet('error')
      if (state.status !== 'active' || !state.css.trim()) return this.removeSheet(state.status === 'active' ? 'empty' : state.status || 'missing')
      const sheet = this.style ??= this.doc.createElement('style')
      if (!sheet.hasAttribute('data-prism-custom-css')) sheet.dataset.prismCustomCss = ''
      if (this.revision !== state.revision || !sheet.isConnected) sheet.textContent = state.css
      this.revision = state.revision
      const head = this.doc.head ?? this.doc.documentElement
      if (!head) return this.removeSheet('error')
      if (sheet.parentElement !== head || sheet.nextElementSibling) head.append(sheet)
      const root = this.doc.documentElement
      if (root && root.getAttribute(STATUS_ATTRIBUTE) !== 'active') root.setAttribute(STATUS_ATTRIBUTE, 'active')
      // Read resolved variables together: comments, inactive media queries and
      // empty declarations must never displace a native preference.
      const computed = this.doc.defaultView?.getComputedStyle(root)
      const tiers = ['ui', 'chat', 'code'].map(tier => ({
        tier, active: Boolean(computed?.getPropertyValue('--ag-prism-' + tier + '-font').trim()),
      }))
      if (root) for (const { tier, active } of tiers) root.toggleAttribute('data-prism-css-' + tier, active)
    } catch {
      if (!request.signal.aborted) this.removeSheet('error')
    } finally {
      if (this.pending === request) {
        this.pending = undefined
        if (this.enabled && !this.disposed && !this.doc.hidden) this.timer = setTimeout(() => { void this.refresh() }, this.interval)
      }
    }
  }

  destroy(): void {
    this.configure(false, this.interval)
    this.disposed = true
    this.doc.removeEventListener('visibilitychange', this.wake)
    this.doc.defaultView?.removeEventListener('dsh:prism:custom-css-changed', this.wake)
  }
}
