import { callPrismApi } from './prism-api.ts'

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
    if (this.doc.hidden) { this.pending?.abort(); this.pending = undefined }
    else void this.refresh()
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
    else { clearTimeout(this.timer); this.pending?.abort(); this.pending = undefined; this.style?.remove(); this.style = undefined; this.revision = '' }
  }

  private async refresh(): Promise<void> {
    if (!this.enabled || this.disposed || this.doc.hidden || this.pending) return
    const request = new AbortController()
    this.pending = request
    try {
      const state = await callPrismApi<{ ok: boolean; revision: string; css: string; status: string }>('/prism-api/custom-css', { method: 'GET', signal: request.signal, doc: this.doc })
      if (request.signal.aborted || this.disposed || !this.enabled || !state.ok || typeof state.css !== 'string') return
      if (state.revision !== this.revision || !this.style?.isConnected) {
        this.style ??= this.doc.createElement('style')
        this.style.dataset.prismCustomCss = ''
        this.style.textContent = state.css
        if (!this.style.isConnected) this.doc.head.append(this.style)
        this.revision = state.revision
      }
    } catch {
      if (!request.signal.aborted) { this.style?.remove(); this.style = undefined; this.revision = '' }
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
