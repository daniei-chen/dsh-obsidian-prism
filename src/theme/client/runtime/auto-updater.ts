/** Opt-in native updates. Never restart the application or install during an active turn. */
import type { PrismUpdateStatus } from '../../shared/prism-release.ts'

interface UpdateActions {
  check(version?: string, force?: boolean): Promise<PrismUpdateStatus>
  install(version: string, permit?: () => boolean): Promise<unknown>
  getOperation(): 'checking' | 'installing' | null
}

export function createPrismAutoUpdater(options: {
  actions: UpdateActions
  canInstall: () => boolean
  onError: (error: unknown) => void
  now?: () => number
  win?: Window
}) {
  const win = options.win ?? window
  const now = options.now ?? Date.now
  const visible = () => win.document.visibilityState !== 'hidden'
  let enabled = false
  let disposed = false
  let active = false
  let timer: number | undefined
  let nextCheck = 0
  let generation = 0
  const schedule = (delay = 60_000) => {
    if (enabled && !disposed && timer === undefined) timer = win.setTimeout(() => { timer = undefined; void tick() }, delay)
  }
  const tick = async () => {
    if (!enabled || disposed || active) return
    if (!visible() || !options.canInstall() || options.actions.getOperation() !== null || now() < nextCheck) { schedule(); return }
    const stamp = generation
    active = true
    try {
      const status = await options.actions.check()
      if (enabled && !disposed && stamp === generation && status.candidate && !status.pendingVersion && options.canInstall() && visible()) {
        await options.actions.install(status.candidate.version, () => enabled && !disposed && stamp === generation && options.canInstall() && visible())
      }
      nextCheck = now() + 60 * 60_000
    } catch (error) {
      nextCheck = now() + 10 * 60_000
      if (!disposed) options.onError(error)
    } finally { active = false; schedule() }
  }
  const wake = () => { void tick() }
  return {
    configure(next: boolean) {
      if (next === enabled || disposed) return
      enabled = next
      generation++
      if (enabled) { nextCheck = 0; win.addEventListener('focus', wake); schedule(5_000) }
      else { if (timer !== undefined) win.clearTimeout(timer); timer = undefined; win.removeEventListener('focus', wake) }
    },
    dispose() {
      disposed = true
      generation++
      if (timer !== undefined) win.clearTimeout(timer)
      win.removeEventListener('focus', wake)
    },
  }
}
