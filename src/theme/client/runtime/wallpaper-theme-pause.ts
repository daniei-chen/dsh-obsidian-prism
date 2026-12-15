/** beta.10 theme-toggle.js wallpaper pause and six-second restore action.
 * Native preferences and revision-checked wallpaper settings remain separate owners.
 * SPDX-License-Identifier: GPL-3.0-only
 */
import type { NativeThemePreference } from './native-theme-transition.ts'

type Config = Record<string, unknown>
interface Options {
  doc: Document
  enabled: () => boolean
  isLightPreference: () => boolean
  edit: (build: (state: Config) => Config | undefined, stillWanted: () => boolean) => Promise<string | undefined>
  restoreTheme: (preference: NativeThemePreference) => Promise<void>
  copy: () => { paused: string; restore: string }
  error: (error: unknown) => void
}

// dock-bridges.js L132-147: keep the remaining action time (at least 800 ms).
// Only the first hold stops the clock and only the last release restarts it.
function startToastTimer(toast: HTMLElement, signal: AbortSignal, expire: () => void): void {
  const holds = new Set<string>()
  let remaining = 6000
  let deadline = 0
  const arm = () => {
    deadline = performance.now() + remaining
    return setTimeout(expire, remaining)
  }
  let timer = arm()
  const hold = (source: string) => {
    if (!holds.size) {
      clearTimeout(timer)
      remaining = Math.max(800, deadline - performance.now())
    }
    holds.add(source)
  }
  const release = (source: string) => {
    if (holds.delete(source) && !holds.size) timer = arm()
  }
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  toast.addEventListener('pointerenter', event => hold(`pointer:${event.pointerId}`), { signal })
  toast.addEventListener('pointerleave', event => release(`pointer:${event.pointerId}`), { signal })
  toast.addEventListener('pointercancel', event => release(`pointer:${event.pointerId}`), { signal })
  toast.addEventListener('mouseenter', () => hold('mouse'), { signal })
  toast.addEventListener('mouseleave', () => release('mouse'), { signal })
  toast.addEventListener('focusin', () => hold('focus'), { signal })
  toast.addEventListener('focusout', event => {
    if (event.relatedTarget instanceof Node && toast.contains(event.relatedTarget)) return
    release('focus')
  }, { signal })
}

export class WallpaperThemePause {
  private generation = 0
  private dismiss: (() => void) | undefined

  constructor(private readonly options: Options) {}

  onThemeCommit(target: NativeThemePreference, previous: NativeThemePreference): void {
    this.clear()
    if (target !== 'light' || !this.options.enabled()
      || this.options.doc.documentElement.getAttribute('data-ag-prism-wallpaper') !== 'on') return
    const generation = this.generation
    const stillWanted = () => generation === this.generation && this.options.enabled() && this.options.isLightPreference()
    void this.options.edit(state => state.enabled === true && state.pauseOnLightTheme === true ? { enabled: false } : undefined, stillWanted)
      .then(revision => { if (revision && stillWanted()) this.show(previous, revision, stillWanted) })
      .catch(error => { if (stillWanted()) this.options.error(error) })
  }

  private show(previous: NativeThemePreference, revision: string, stillWanted: () => boolean): void {
    const { doc } = this.options
    const copy = this.options.copy()
    const toast = doc.createElement('div')
    toast.className = 'prism-wallpaper-theme-toast'
    toast.setAttribute('data-prism-ignore', '1')
    const text = doc.createElement('span')
    text.setAttribute('role', 'status')
    text.textContent = copy.paused
    const restore = doc.createElement('button')
    restore.type = 'button'
    restore.dataset.testid = 'prism-wallpaper-theme-restore'
    restore.textContent = copy.restore
    const interaction = new (doc.defaultView?.AbortController ?? AbortController)()
    const dismiss = () => {
      interaction.abort()
      toast.remove()
    }
    restore.addEventListener('click', () => {
      if (!stillWanted()) { this.clear(); return }
      // Disabling a focused button can fire focusout while the write is pending.
      interaction.abort()
      restore.disabled = true
      void this.options.edit(state => state.revision === revision && state.enabled === false && state.pauseOnLightTheme === true
        ? { enabled: true } : undefined, stillWanted)
        .then(async saved => {
          if (saved && stillWanted()) await this.options.restoreTheme(previous)
        })
        .catch(error => { if (stillWanted()) this.options.error(error) })
        .finally(() => { if (this.dismiss === dismiss) this.clear() })
    }, { once: true, signal: interaction.signal })
    toast.append(text, restore)
    doc.body.append(toast)
    this.dismiss = dismiss
    startToastTimer(toast, interaction.signal, () => this.clear())
  }

  clear(): void {
    this.generation++
    const dismiss = this.dismiss
    this.dismiss = undefined
    dismiss?.()
  }
}
