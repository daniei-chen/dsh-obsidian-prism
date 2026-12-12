import { callPrismApi } from './prism-api.ts'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_OCCLUSION_THRESHOLD, MOTION_VISIBILITY_EVENT, type WindowVisibility } from '../../shared/window-visibility.ts'
export { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from '../../shared/window-visibility.ts'

/** One poller per enabled native client. Focus never establishes occlusion. */
export class PrismWindowVisibility {
  private running = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private request: AbortController | undefined
  private epoch = 0
  constructor(private readonly doc: Document, private readonly read = (signal: AbortSignal) =>
    callPrismApi<WindowVisibility>('/prism-api/window-visibility', { doc, signal })) {}

  /** Non-Desktop browser pages use the browser's real hidden state, without OS guessing. */
  configure(enabled: boolean): void {
    if (enabled === this.running) return
    this.running = enabled
    this.epoch++
    if (enabled) {
      this.doc.addEventListener('visibilitychange', this.visibility)
      this.doc.defaultView?.addEventListener('focus', this.refresh)
      this.doc.defaultView?.addEventListener('blur', this.refresh)
      void this.poll()
    } else this.stop()
  }

  private readonly refresh = () => {
    if (!this.running || this.request) return
    clearTimeout(this.timer); void this.poll()
  }
  private readonly visibility = () => { this.publish(false); this.refresh() }

  private publish(occluded: boolean): void {
    const root = this.doc.documentElement
    if ((root.getAttribute(MOTION_OCCLUDED_ATTRIBUTE) === '1') === occluded) return
    if (occluded) root.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    else root.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    this.doc.defaultView?.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
  }

  private async poll(): Promise<void> {
    if (!this.running || this.request) return
    const request = new AbortController(); this.request = request
    const epoch = this.epoch
    const deadline = setTimeout(() => request.abort(), 9000)
    let delay = 1000
    try {
      const sample = await this.read(request.signal)
      if (request.signal.aborted || !this.running || epoch !== this.epoch) return
      this.publish(sample.available === true && (sample.minimized === true
        || Number.isFinite(sample.coveredRatio) && sample.coveredRatio >= MOTION_OCCLUSION_THRESHOLD))
      if (!sample.available) delay = 5000
    } catch { if (this.running && epoch === this.epoch) { this.publish(false); delay = 5000 } }
    finally {
      clearTimeout(deadline)
      if (this.request === request) this.request = undefined
      if (this.running && epoch === this.epoch) this.timer = setTimeout(() => { void this.poll() }, delay)
    }
  }

  private stop(): void {
    clearTimeout(this.timer); this.timer = undefined
    this.request?.abort(); this.request = undefined
    this.doc.removeEventListener('visibilitychange', this.visibility)
    this.doc.defaultView?.removeEventListener('focus', this.refresh)
    this.doc.defaultView?.removeEventListener('blur', this.refresh)
    this.publish(false)
  }
  destroy(): void { this.running = false; this.epoch++; this.stop() }
}
