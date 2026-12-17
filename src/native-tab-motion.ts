// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/vtabs-motion.js.
// Project the vertical FLIP bar onto the horizontal native tab strip. Only
// the temporary indicator belongs to Prism; the strip and chips stay native.
import { glideIndicator, spring, type SpringHandle } from './theme/client/runtime/motion-engine.ts'
import {
  SIDE_PANEL_VTABS_GLIDE_MARGIN_MS,
  SIDE_PANEL_VTABS_GLIDE_SAFETY_MS,
} from './theme/shared/side-panel-vtabs-constants.ts'
import {
  observeSidePanelVtabsMotion,
  sidePanelVtabsMotionPolicy,
} from './theme/shared/side-panel-vtabs-motion.ts'
import { nativeTabPaneKey } from './theme/shared/side-panel-vtabs-resource.ts'

interface Selection {
  tab: string
  occurrence: string
}

interface CurrentSelection extends Selection {
  chip: HTMLElement
  strip: HTMLElement
  title: HTMLElement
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
    const win = this.doc.defaultView
    const policy = sidePanelVtabsMotionPolicy(this.doc)
    if (!win || !policy.allowed) {
      this.clear()
      return
    }
    const motionTier = policy.tier
    // DockKit remounts the tablist on selection. Key by the session and pane,
    // then measure both live chips in the *new* strip. Titles are not IDs.
    const current = new Map<string, CurrentSelection>()
    for (const title of this.doc.querySelectorAll<HTMLElement>(
      '[data-sidebar-right-session] [data-dockkit-strip] [role="tab"][aria-selected="true"] [data-sidebar-right-occurrence][data-sidebar-right-tab]',
    )) {
      const chip = title.closest<HTMLElement>('[role="tab"]')
      const strip = chip?.closest<HTMLElement>('[data-dockkit-strip]')
      const session = strip?.closest<HTMLElement>('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      const pane = strip?.dataset.dockkitStrip
      const { sidebarRightOccurrence: occurrence, sidebarRightTab: tab } = title.dataset
      if (!chip || !strip || !session || !pane || !occurrence || !tab || strip.closest('[hidden]')) continue
      current.set(nativeTabPaneKey(session, pane), { chip, strip, title, tab, occurrence })
    }
    const changed = [...current].some(([key, next]) => {
      const prev = this.selected.get(key)
      return prev === undefined || prev.tab !== next.tab || prev.occurrence !== next.occurrence
    }) || [...this.selected.keys()].some(key => !current.has(key))
    if (changed) this.stopFlight?.()

    for (const [key, next] of current) {
      const prev = this.selected.get(key)
      if (!prev || prev.occurrence === next.occurrence || prev.tab === next.tab) continue
      const source = [...next.strip.querySelectorAll<HTMLElement>('[data-sidebar-right-occurrence][data-sidebar-right-tab]')]
        .find(node => node.dataset.sidebarRightTab === prev.tab && node.dataset.sidebarRightOccurrence === prev.occurrence)
        ?.closest<HTMLElement>('[role="tab"]')
      if (!source || source === next.chip || source.closest('[data-dockkit-strip]') !== next.strip) continue
      const from = barRect(source), to = barRect(next.chip)
      const band = next.strip.getBoundingClientRect()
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
      const icon = next.title.querySelector('svg')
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
        this.doc.removeEventListener('pointerdown', stop, true)
        this.doc.removeEventListener('dragstart', stop, true)
        stopWatching()
        glide.cancel(); pop?.cancel(); layer.remove()
      }
      const policyChanged = () => { if (!sidePanelVtabsMotionPolicy(this.doc).allowed) stop() }
      const stopWatching = observeSidePanelVtabsMotion(this.doc, policyChanged)
      this.stopFlight = stop
      const timer = win.setTimeout(stop, Math.max(
        SIDE_PANEL_VTABS_GLIDE_SAFETY_MS,
        glide.durationMs + SIDE_PANEL_VTABS_GLIDE_MARGIN_MS,
        (pop?.durationMs ?? 0) + SIDE_PANEL_VTABS_GLIDE_MARGIN_MS,
      ))
      win.addEventListener('resize', stop)
      win.addEventListener('scroll', stop, true)
      this.doc.addEventListener('pointerdown', stop, true)
      this.doc.addEventListener('dragstart', stop, true)
      void Promise.all([glide.finished, pop?.finished]).then(stop, stop)
    }
    this.selected = new Map([...current].map(([key, { tab, occurrence }]) => [key, { tab, occurrence }]))
  }
}
