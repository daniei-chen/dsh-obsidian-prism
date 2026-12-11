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

export class WallpaperThemePause {
  private generation = 0
  private toast: HTMLElement | undefined
  private timeout: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly options: Options) {}

  onThemeCommit(target: NativeThemePreference, previous: NativeThemePreference): void {
    this.clear()
    if (target !== 'light' || !this.options.enabled()
      || this.options.doc.documentElement.getAttribute('data-ag-prism-wallpaper') !== 'on') return
    const generation = this.generation
    const stillWanted = () => generation === this.generation && this.options.enabled() && this.options.isLightPreference()
    void this.options.edit(state => state.enabled === true && state.pauseOnLightTheme === true ? { enabled: false } : undefined, stillWanted)
      .then(revision => { if (revision && stillWanted()) this.show(previous, revision, stillWanted) })
      .catch(this.options.error)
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
    restore.addEventListener('click', () => {
      if (!stillWanted()) { this.clear(); return }
      clearTimeout(this.timeout)
      restore.disabled = true
      void this.options.edit(state => state.revision === revision && state.enabled === false && state.pauseOnLightTheme === true
        ? { enabled: true } : undefined, stillWanted)
        .then(async saved => {
          if (saved && stillWanted()) await this.options.restoreTheme(previous)
        })
        .catch(this.options.error)
        .finally(() => { if (this.toast === toast) this.clear() })
    }, { once: true })
    toast.append(text, restore)
    doc.body.append(toast)
    this.toast = toast
    this.timeout = setTimeout(() => this.clear(), 6000)
  }

  clear(): void {
    this.generation++
    clearTimeout(this.timeout)
    this.timeout = undefined
    this.toast?.remove()
    this.toast = undefined
  }
}
