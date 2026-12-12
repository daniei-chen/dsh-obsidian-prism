/** Native preference ownership with the upstream 360ms circular theme reveal.
 * Motion adapted from RMvdesi/obsidian-prism src/runtime/theme-toggle.js
 * at 6a8919dd41ee5db907692d79cbf7094f18787456. GPL-3.0-only.
 */
import { isReducedMotion, observeReducedMotion } from './reduced-motion-guard.ts'

export type NativeThemePreference = 'light' | 'dark' | 'system'
export interface ThemeRevealOrigin { x: number; y: number }
export interface NativeThemeTransitionOptions {
  doc: Document
  win: Window
  read: () => { preference: string; active: { colorScheme: 'light' | 'dark' } }
  write: (preference: NativeThemePreference) => void
  onCommit?: (target: NativeThemePreference, previous: NativeThemePreference) => void
  animate: () => boolean
}

interface ThemeChange {
  target: NativeThemePreference
  commit: () => void
  transition?: ViewTransition
  animation?: Animation
}

/** One owner for both settings changes and the header's quick switch. */
export class NativeThemeTransition {
  private generation = 0
  private active: ThemeChange | undefined
  private destroyed = false
  private previousMarker: string | null = null
  private readonly releaseMotionGuard: () => void

  constructor(private readonly options: NativeThemeTransitionOptions) {
    this.releaseMotionGuard = observeReducedMotion(options.doc, options.win, () => {
      if (this.active && isReducedMotion(options.doc, options.win)) this.cancel()
    })
  }

  toggle(origin?: ThemeRevealOrigin): Promise<void> {
    const target = this.active?.target
    const dark = target === 'dark' || (target !== 'light' && this.options.read().active.colorScheme === 'dark')
    return this.set(dark ? 'light' : 'dark', origin)
  }

  async set(target: NativeThemePreference, origin?: ThemeRevealOrigin): Promise<void> {
    if (this.destroyed) return
    this.cancel()
    if (this.options.read().preference === target) return
    const { doc, win, read, write, animate } = this.options
    const commitPreference = () => {
      const current = read().preference
      const previous = current === 'light' || current === 'dark' ? current : 'system'
      write(target)
      this.options.onCommit?.(target, previous)
    }
    if (doc.hidden || !animate() || isReducedMotion(doc, win) || typeof doc.startViewTransition !== 'function') { commitPreference(); return }
    const resolved = target === 'system' ? (win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : target
    if (read().active.colorScheme === resolved) { commitPreference(); return }
    const generation = ++this.generation
    let committed = false
    const change: ThemeChange = { target, commit: () => {
      if (committed || generation !== this.generation) return
      committed = true
      commitPreference()
    } }
    this.active = change
    const root = doc.documentElement
    this.previousMarker = root.getAttribute('data-prism-theme-transition')
    root.setAttribute('data-prism-theme-transition', '')
    try {
      let transition: ViewTransition
      try { transition = doc.startViewTransition(change.commit) }
      catch { change.commit(); return }
      change.transition = transition
      // A skipped transition must still commit the preference; only visual readiness is optional.
      void transition.ready.then(() => {
        if (this.active !== change) return
        if (!animate() || isReducedMotion(doc, win) || !root.animate) { transition.skipTransition(); return }
        const width = win.innerWidth, height = win.innerHeight
        const x = Math.max(0, Math.min(width, Number.isFinite(origin?.x) ? origin!.x : width - 110))
        const y = Math.max(0, Math.min(height, Number.isFinite(origin?.y) ? origin!.y : 48))
        const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
        change.animation = root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, {
          duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)',
        })
      }).catch(() => { /* Browser skips, overlap and hidden pages can reject visual readiness. */ })
      await transition.updateCallbackDone
      await transition.finished.catch(() => {})
    } finally {
      if (this.active === change) this.release()
    }
  }

  /** Finish the requested native write before releasing a skipped or disabled reveal. */
  cancel(): void {
    const change = this.active
    if (!change) return
    try { change.commit() }
    finally {
      this.generation++
      change.transition?.skipTransition()
      change.animation?.cancel()
      this.release()
    }
  }

  private release(): void {
    this.active = undefined
    const root = this.options.doc.documentElement
    if (this.previousMarker === null) root.removeAttribute('data-prism-theme-transition')
    else root.setAttribute('data-prism-theme-transition', this.previousMarker)
    this.previousMarker = null
  }

  dispose(): void {
    if (this.destroyed) return
    try { this.cancel() }
    finally { this.destroyed = true; this.releaseMotionGuard() }
  }
}
