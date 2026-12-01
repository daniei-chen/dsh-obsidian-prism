/** Retain the latest Omni open command until its deferred pane has installed its listener. */
import type { OmniOpenDetail } from './omni-client.ts'

/** One plugin lifetime's pending Omni command; disabled and disposed lifetimes retain nothing. */
export class OmniPaneHandoff {
  private enabled = false
  private ready = false
  private disposed = false
  private pending: OmniOpenDetail | undefined

  /** @param win - Window receiving commands after the pane reports readiness. */
  constructor(private readonly win: Window | undefined) {}

  /**
   * Enable delivery or clear commands and readiness on disable.
   * @param enabled - Current master-theme and Omni setting eligibility.
   */
  configure(enabled: boolean): void {
    if (this.disposed) return
    this.enabled = enabled
    if (!enabled) { this.ready = false; this.pending = undefined }
  }

  /**
   * Deliver an open command, retaining only the latest target while the pane loads.
   * @param detail - URL, file or diagram selected by the current controller.
   */
  open(detail: OmniOpenDetail): void {
    if (!this.enabled || this.disposed) return
    if (!this.ready) { this.pending = detail; return }
    this.win?.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail }))
  }

  /**
   * Flush a pending command after the pane's effect has attached its listener.
   * @param ready - Whether the current pane is mounted and listening.
   */
  setReady(ready: boolean): void {
    if (!this.enabled || this.disposed) return
    this.ready = ready
    const pending = this.pending
    if (!ready || pending === undefined) return
    this.pending = undefined
    this.open(pending)
  }

  /** Discard pending commands and reject commands from retired controller callbacks. */
  destroy(): void {
    this.configure(false)
    this.disposed = true
  }
}
