// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/vtabs-motion.js.
// Project the vertical FLIP bar onto the horizontal native tab strip. Only
// the temporary indicator belongs to Prism; the strip and chips stay native.
import { glideIndicator, spring, type SpringHandle } from './theme/client/runtime/motion-engine.ts'
import {
  SIDE_PANEL_VTABS_GLIDE_MARGIN_MS,
  SIDE_PANEL_VTABS_GLIDE_SAFETY_MS,
  SIDE_PANEL_VTABS_LAYOUT_ATTRIBUTES,
} from './theme/shared/side-panel-vtabs-constants.ts'
import { collectVtabsActiveTabs } from './theme/shared/side-panel-vtabs-dom.ts'
import {
  observeSidePanelVtabsMotion,
  sidePanelVtabsMotionPolicy,
} from './theme/shared/side-panel-vtabs-motion.ts'
import { nativeTabPaneKey } from './theme/shared/side-panel-vtabs-resource.ts'

interface Selection {
  tab: string
  occurrence: string
  layout: string
}

interface CurrentSelection extends Selection {
  chip: HTMLElement
  strip: HTMLElement
  title: HTMLElement
}

const nodeTokens = new WeakMap<Element, number>()
let nextNodeToken = 0

function nodeToken(element: Element): number {
  let token = nodeTokens.get(element)
  if (token === undefined) {
    token = ++nextNodeToken
    nodeTokens.set(element, token)
  }
  return token
}

function rectSignature(element: Element): string {
  try {
    const box = element.getBoundingClientRect()
    return [box.left, box.top, box.width, box.height]
      .map(value => Number.isFinite(value) ? Math.round(value * 100) / 100 : 0)
      .join(',')
  } catch {
    return '0,0,0,0'
  }
}

function layoutSignature(selection: Omit<CurrentSelection, 'layout'>): string {
  return [
    nodeToken(selection.strip),
    nodeToken(selection.chip),
    rectSignature(selection.strip),
    rectSignature(selection.chip),
  ].join('|')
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

  private collect(): Map<string, CurrentSelection> {
    const current = new Map<string, CurrentSelection>()
    for (const view of collectVtabsActiveTabs(this.doc)) {
      const selection = { ...view }
      current.set(nativeTabPaneKey(view.session, view.pane), {
        ...selection,
        layout: layoutSignature(selection),
      })
    }
    return current
  }

  sync() {
    const win = this.doc.defaultView
    const policy = sidePanelVtabsMotionPolicy(this.doc)
    if (!win) {
      this.clear()
      return
    }
    const current = this.collect()
    if (!policy.allowed) {
      this.stopFlight?.()
      this.selected = new Map([...current].map(([key, { tab, occurrence, layout }]) => [key, { tab, occurrence, layout }]))
      return
    }
    const motionTier = policy.tier
    // DockKit remounts the tablist on selection. Key by the session and pane,
    // then measure both live chips in the *new* strip. Titles are not IDs.
    const changed = [...current].some(([key, next]) => {
      const prev = this.selected.get(key)
      return prev === undefined || prev.tab !== next.tab || prev.occurrence !== next.occurrence
        || prev.layout !== next.layout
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
      this.stopFlight?.()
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
      let resizeObserver: ResizeObserver | undefined
      let stopLayoutWatch = () => {}
      const stop = () => {
        if (this.stopFlight !== stop) return
        this.stopFlight = undefined
        win.clearTimeout(timer)
        win.removeEventListener('resize', stop)
        win.removeEventListener('scroll', stop, true)
        this.doc.removeEventListener('pointerdown', stop, true)
        this.doc.removeEventListener('dragstart', stop, true)
        stopLayoutWatch()
        resizeObserver?.disconnect()
        stopWatching()
        glide.cancel(); pop?.cancel(); layer.remove()
      }
      const policyChanged = () => { if (!sidePanelVtabsMotionPolicy(this.doc).allowed) stop() }
      const stopWatching = observeSidePanelVtabsMotion(this.doc, policyChanged)
      const MutationObserverCtor = win.MutationObserver
      const layoutChanged = typeof MutationObserverCtor === 'function'
        ? new MutationObserverCtor(() => stop())
        : undefined
      layoutChanged?.observe(this.doc.documentElement, {
        attributes: true,
        subtree: true,
        attributeFilter: [...SIDE_PANEL_VTABS_LAYOUT_ATTRIBUTES],
      })
      const transitionEnd = (event: Event) => {
        const transition = event as TransitionEvent
        if (transition.target === next.strip
          && (!transition.propertyName || /width|basis|height/i.test(transition.propertyName))) stop()
      }
      this.doc.addEventListener('transitionend', transitionEnd, true)
      const ResizeObserverCtor = win.ResizeObserver
      if (typeof ResizeObserverCtor === 'function') {
        let measured = false
        resizeObserver = new ResizeObserverCtor(entries => {
          if (!measured) {
            measured = entries.length > 0
            return
          }
          if (entries.some(entry => entry.target === next.strip)) stop()
        })
        resizeObserver.observe(next.strip)
      }
      stopLayoutWatch = () => {
        layoutChanged?.disconnect()
        this.doc.removeEventListener('transitionend', transitionEnd, true)
      }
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
    this.selected = new Map([...current].map(([key, { tab, occurrence, layout }]) => [key, { tab, occurrence, layout }]))
  }
}
