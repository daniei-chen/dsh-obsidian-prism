/** Per-window RAF scheduling and frame-rate admission for participating Prism canvas effects. */
import { DEFAULT_PRISM_SETTINGS, type PrismTargetFps } from '../../shared/schema.ts'

/** Deadline-based clock that limits rendering without drifting to a divisor of display refresh. */
export class PrismFrameClock {
  private lastDraw: number | null = null
  private nextDraw = 0
  private cap: PrismTargetFps | undefined

  /** Reset elapsed time after sleeping so a resumed animation never advances by its hidden duration. */
  reset(): void {
    this.lastDraw = null
    this.nextDraw = 0
  }

  /**
   * Admit a frame and return elapsed seconds, or null before the next deadline.
   * @param nowMs - Monotonic-within-run render timestamp in milliseconds.
   * @param targetFps - User frame-rate setting; native follows the display.
   * @returns Seconds since the preceding admitted frame, with zero on initial/resumed frames.
   */
  take(nowMs: number, targetFps = DEFAULT_PRISM_SETTINGS.targetFps): number | null {
    if (this.cap !== targetFps) {
      this.reset()
      this.cap = targetFps
    }
    if (this.lastDraw !== null && nowMs < this.lastDraw) this.reset()
    const interval = targetFps === 'native' ? 0 : 1000 / Number(targetFps)
    if (this.lastDraw !== null && nowMs + 0.1 < this.nextDraw) return null
    const elapsed = this.lastDraw === null ? 0 : (nowMs - this.lastDraw) / 1000
    this.lastDraw = nowMs
    this.nextDraw = interval === 0 ? nowMs : this.nextDraw === 0
      ? nowMs + interval
      : this.nextDraw + Math.max(1, Math.floor((nowMs - this.nextDraw) / interval) + 1) * interval
    return elapsed
  }
}

/** One canvas effect's independently capped work inside the shared Window RAF. */
export interface PrismFrameTask {
  /** Admission clock; synchronous draws must use the owning Window's performance timestamp. */
  clock: PrismFrameClock
  /** Read the current frame cap without rebuilding the subscription. */
  targetFps: () => PrismTargetFps | undefined
  /** Draw an admitted frame; return false to release this subscription. */
  onFrame: (elapsedSeconds: number) => boolean
}

/** A continuous frame subscription which stops independently of its peers. */
export interface PrismFrameSubscription {
  /** Whether this task is still registered; false after stopping, declining, or throwing. */
  readonly active: boolean
  /** Release this task, reset its clock, and cancel the native RAF when no tasks remain. */
  stop: () => void
}

const windowSchedulers = new WeakMap<Window, WindowFrameScheduler>()

interface FrameEntry {
  task: PrismFrameTask
}

class WindowFrameScheduler {
  private readonly entries = new Set<FrameEntry>()
  private rafId: number | null = null
  private generation = 0
  private dispatching = false

  constructor(private readonly view: Window) {}

  add(task: PrismFrameTask): PrismFrameSubscription {
    const entries = this.entries
    const entry = { task }
    this.entries.add(entry)
    this.schedule()
    return {
      get active() { return entries.has(entry) },
      stop: () => { this.remove(entry) },
    }
  }

  private remove(entry: FrameEntry): void {
    if (!this.entries.delete(entry)) return
    entry.task.clock.reset()
    if (this.entries.size !== 0) return
    this.generation += 1
    if (this.rafId !== null) this.view.cancelAnimationFrame(this.rafId)
    this.rafId = null
    windowSchedulers.delete(this.view)
  }

  private schedule(): void {
    if (this.dispatching || this.rafId !== null || this.entries.size === 0) return
    const generation = ++this.generation
    this.rafId = this.view.requestAnimationFrame((nowMs) => {
      if (generation !== this.generation) return
      this.rafId = null
      this.dispatching = true
      try {
        for (const entry of [...this.entries]) {
          if (!this.entries.has(entry)) continue
          const { task } = entry
          try {
            const elapsed = task.clock.take(nowMs, task.targetFps())
            if (elapsed !== null && !task.onFrame(elapsed)) this.remove(entry)
          } catch (error) {
            this.remove(entry)
            console.error('[Prism] Animation callback failed; subscription stopped.', error)
          }
        }
      } finally {
        this.dispatching = false
        this.schedule()
      }
    })
  }
}

/**
 * Share one outstanding native RAF per Window among registered tasks.
 * Each task keeps its own cap and elapsed clock. A failed task is removed and logged
 * without preventing peer callbacks. Unsupported RAF hosts receive an inactive subscription.
 * @param view - The canvas owner's Window; its RAF methods retain their receiver.
 * @param task - Capped work which returns false when it no longer needs frames.
 * @returns Independently disposable subscription; stopping the last task cancels the RAF.
 */
export function subscribePrismFrames(view: Window, task: PrismFrameTask): PrismFrameSubscription {
  if (typeof view.requestAnimationFrame !== 'function' || typeof view.cancelAnimationFrame !== 'function') {
    return { active: false, stop: () => {} }
  }
  let scheduler = windowSchedulers.get(view)
  if (scheduler === undefined) {
    scheduler = new WindowFrameScheduler(view)
    windowSchedulers.set(view, scheduler)
  }
  return scheduler.add(task)
}
