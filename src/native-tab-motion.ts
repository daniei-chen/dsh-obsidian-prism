// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/vtabs-motion.js.
// Project the vertical FLIP bar onto the horizontal native tab strip. Only
// the temporary indicator belongs to Prism; the strip and chips stay native.
import { glideIndicator, spring, type SpringHandle } from './theme/client/runtime/motion-engine.ts'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from './theme/shared/window-visibility.ts'

interface Selection {
  tab: string
  occurrence: string
}

function barRect(chip: HTMLElement) {
  const box = chip.getBoundingClientRect()
  if (box.width < 20 || box.height < 8) return
  return { left: box.left + 4, top: box.bottom - 5, height: 3, width: box.width - 8 }
}

export class NativeTabMotion {
  private selected = new Map<string, Selection>()
  private stopFlight?: () => void
  constructor(private readonly doc: Document) {}

  clear() {
    this.stopFlight?.()
    this.selected.clear()
  }

  sync() {
    const root = this.doc.documentElement
    const motionTier = root.getAttribute('data-ag-cs-motion')
    const win = this.doc.defaultView
    if (!win || (motionTier !== 'standard' && motionTier !== 'ultra') || isPrismMotionSuspended(this.doc)
      || root.dataset.agCsPerfMode === 'performance' || root.dataset.agCsBatterySaving === '1') {
      this.clear()
      return
    }
    // DockKit remounts the tablist on selection. Key by the session and pane,
    // then measure both live chips in the *new* strip. Titles are not IDs.
    const current = new Map<string, Selection>()
    for (const title of this.doc.querySelectorAll<HTMLElement>(
      '[data-sidebar-right-session] [data-dockkit-strip] [role="tab"][aria-selected="true"] [data-sidebar-right-occurrence][data-sidebar-right-tab]',
    )) {
      const chip = title.closest<HTMLElement>('[role="tab"]')
      const strip = chip?.closest<HTMLElement>('[data-dockkit-strip]')
      const session = strip?.closest<HTMLElement>('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      const pane = strip?.dataset.dockkitStrip
      const { sidebarRightOccurrence: occurrence, sidebarRightTab: tab } = title.dataset
      if (!chip || !strip || !session || !pane || !occurrence || !tab || strip.closest('[hidden]')) continue
      const key = JSON.stringify([session, pane])
      const prev = this.selected.get(key)
      current.set(key, { tab, occurrence })
      if (!prev || prev.occurrence === occurrence || prev.tab === tab) continue
      this.stopFlight?.()
      const source = [...strip.querySelectorAll<HTMLElement>('[data-sidebar-right-occurrence][data-sidebar-right-tab]')]
        .find(node => node.dataset.sidebarRightTab === prev.tab && node.dataset.sidebarRightOccurrence === prev.occurrence)
        ?.closest<HTMLElement>('[role="tab"]')
      if (!source || source === chip || source.closest('[data-dockkit-strip]') !== strip) continue
      const from = barRect(source), to = barRect(chip)
      const band = strip.getBoundingClientRect()
      if (!from || !to || band.width <= 0 || band.height <= 0 || Math.abs(from.left - to.left) < 0.5) continue
      const layer = this.doc.createElement('div')
      layer.dataset.prismTabFlight = ''
      layer.setAttribute('aria-hidden', 'true')
      Object.assign(layer.style, { position: 'fixed', pointerEvents: 'none', overflow: 'hidden', zIndex: '4',
        top: `${band.top}px`, left: `${band.left}px`, width: `${band.width}px`, height: `${band.height}px` })
      const bar = this.doc.createElement('div')
      Object.assign(bar.style, { position: 'absolute', borderRadius: '3px', height: '3px', width: `${to.width}px`,
        left: `${to.left - band.left}px`, top: `${to.top - band.top}px`, background: 'var(--ag-cs-accent, var(--dsw-alias-brand-primary, #669df6))' })
      layer.append(bar)
      this.doc.body.append(layer)
      const glide = glideIndicator(bar, from, to, { stiffness: 430, damping: 30, mass: 0.9, motionTier })
      if (!glide.animation) { layer.remove(); continue }
      const icon = title.querySelector('svg')
      let pop: SpringHandle | undefined
      if (icon && !icon.closest('button,[role="button"],[data-dockkit-tab-close]')) {
        pop = spring(icon, [{ transform: 'scale(0.84)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }],
          { stiffness: 450, damping: 22, mass: 0.85, slot: 'vtab-active', motionTier })
      }
      const stop = () => {
        if (this.stopFlight !== stop) return
        this.stopFlight = undefined
        win.clearTimeout(timer)
        win.removeEventListener('resize', stop)
        win.removeEventListener('scroll', stop, true)
        win.removeEventListener(MOTION_VISIBILITY_EVENT, visibility)
        this.doc.removeEventListener('visibilitychange', visibility)
        this.doc.removeEventListener('pointerdown', stop, true)
        glide.cancel(); pop?.cancel(); layer.remove()
      }
      const visibility = () => { if (isPrismMotionSuspended(this.doc)) stop() }
      this.stopFlight = stop
      const timer = win.setTimeout(stop, Math.max(420, glide.durationMs + 120, (pop?.durationMs ?? 0) + 120))
      win.addEventListener('resize', stop)
      win.addEventListener('scroll', stop, true)
      win.addEventListener(MOTION_VISIBILITY_EVENT, visibility)
      this.doc.addEventListener('visibilitychange', visibility)
      this.doc.addEventListener('pointerdown', stop, true)
      void Promise.all([glide.finished, pop?.finished]).then(stop, stop)
    }
    if ([...this.selected.keys()].some(key => !current.has(key))) this.stopFlight?.()
    this.selected = current
  }
}
