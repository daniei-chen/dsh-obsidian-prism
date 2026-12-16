// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/
// vtabs-constants.js (CAUSTIC_DURATION_MS), vtabs-motion.js
// (processTabBtwState / clearTabCausticAndReady / pruneStaleTabState) and
// vtabs-theme.css. Harness sessionStatus supplies completionUnread; native tab
// DOM, close, terminal and browser ownership stay with Harness.
import { isReducedMotion } from './theme/client/runtime/reduced-motion-guard.ts'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from './theme/shared/window-visibility.ts'
import type { NativeSidebarTabRecord, NativeTabStatuses } from './theme/shared/native-sidebar.ts'

/** beta.10 vtabs-constants.js: CAUSTIC_DURATION_MS. */
export const COMPLETION_CAUSTIC_MS = 920

const MOTION_ATTRIBUTES = [
  'data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-battery-saving',
  'data-prism-motion-occluded', 'data-ag-cs-ignore-rm',
] as const

export interface NativeCompletionRow {
  readonly tab: Pick<NativeSidebarTabRecord, 'id' | 'kind' | 'contentId'>
  /** nativeTabMarks set a role, so childFor already confirmed this is a subagent child. */
  readonly confirmedChild: boolean
  readonly running: boolean
}

export interface NativeCompletionInput {
  readonly open: boolean
  readonly activeTabId: string | undefined
  readonly rows: readonly NativeCompletionRow[]
  readonly statuses: NativeTabStatuses | undefined
}

/**
 * Read the child id from a tab nativeTabMarks has already confirmed as a
 * subagent child. Ordinary links and malformed addresses are rejected.
 */
export function subagentSessionId(
  tab: Pick<NativeSidebarTabRecord, 'kind' | 'contentId'>, confirmedChild: boolean,
): string | undefined {
  if (!confirmedChild || (tab.kind !== 'subagentchat' && tab.kind !== 'subagent')) return
  try {
    const url = new URL(tab.contentId)
    const authority = tab.contentId.slice('dsh-resource://'.length).split(/[/?#]/, 1)[0] ?? ''
    if (url.protocol !== 'dsh-resource:' || url.host !== 'subagentchat' || url.username || authority.includes('@') || url.hash) return
    const path = /^\/session\/([^/]+)$/.exec(url.pathname)
    if (!path) return
    return decodeURIComponent(path[1]!) || undefined
  } catch { return undefined }
}

/** Harness completionUnread is authoritative; active or running tabs never look ready. */
export function isCompletionReady(
  active: boolean, running: boolean, status: { readonly completionUnread?: boolean } | undefined,
): boolean {
  return !active && !running && status?.completionUnread === true
}

/** Match NativeTabMotion's policy and beta.10's standard/ultra caustic gate. */
export function completionMotionAllowed(doc: Document): boolean {
  const root = doc.documentElement
  const tier = root.getAttribute('data-ag-cs-motion')
  if (tier !== 'standard' && tier !== 'ultra') return false
  if (isPrismMotionSuspended(doc)) return false
  if (root.getAttribute('data-ag-cs-perf-mode') === 'performance') return false
  if (root.getAttribute('data-ag-cs-battery-saving') === '1') return false
  const win = doc.defaultView
  return win === null || !isReducedMotion(doc, win)
}

interface TrackedTab {
  readonly identity: string
  readonly running: boolean
  readonly unread: boolean
}

type TimerHandle = ReturnType<typeof setTimeout> | number

/**
 * Tracks running -> completed transitions for confirmed subagent tabs and owns
 * only the transient Prism caustic sweep. Ready state itself is derived from
 * Harness completionUnread during render, so it survives navigator close/reopen
 * and clears when Harness marks the session read or the tab becomes active.
 */
export class NativeTabCompletion {
  private readonly tracked = new Map<string, TrackedTab>()
  private readonly timers = new Map<string, TimerHandle>()
  private readonly caustic = new Set<string>()
  private emitted = new Set<string>()
  private doc: Document | undefined
  private watchedDoc: Document | undefined
  private observer: MutationObserver | undefined

  constructor(private readonly onChange: (caustic: ReadonlySet<string>) => void) {}

  sync(input: NativeCompletionInput, doc?: Document): void {
    if (doc !== undefined) this.doc = doc
    if (!input.open || input.statuses === undefined || this.doc === undefined) {
      this.clearAllCaustic()
      this.tracked.clear()
      this.syncWatchers()
      this.flush()
      return
    }
    const statuses = input.statuses
    const motionAllowed = completionMotionAllowed(this.doc)
    const present = new Set<string>()
    for (const row of input.rows) {
      const id = row.tab.id
      present.add(id)
      const childId = row.confirmedChild ? subagentSessionId(row.tab, true) : undefined
      if (childId === undefined) {
        this.clearTab(id)
        this.tracked.delete(id)
        continue
      }
      const identity = `${row.tab.kind}\u0000${row.tab.contentId}`
      const unread = statuses.get(childId)?.completionUnread === true
      const active = id === input.activeTabId
      let previous = this.tracked.get(id)
      if (previous !== undefined && previous.identity !== identity) {
        this.clearTab(id)
        this.tracked.delete(id)
        previous = undefined
      }
      const becameComplete = previous !== undefined && previous.running
        && !row.running && !active && unread
      if (becameComplete && motionAllowed) {
        this.cancelTimer(id)
        this.scheduleTimer(id)
        this.caustic.add(id)
      } else if (active || row.running || !unread || !motionAllowed) {
        this.clearTab(id)
      }
      this.tracked.set(id, { identity, running: row.running, unread })
    }
    for (const id of [...this.tracked.keys()]) {
      if (present.has(id)) continue
      this.clearTab(id)
      this.tracked.delete(id)
    }
    for (const id of [...this.timers.keys()]) if (!present.has(id)) this.cancelTimer(id)
    for (const id of [...this.caustic]) if (!present.has(id)) this.caustic.delete(id)
    this.syncWatchers()
    this.flush()
  }

  dispose(): void {
    this.clearAllCaustic()
    this.tracked.clear()
    this.syncWatchers()
    this.doc = undefined
  }

  private readonly suspend = () => {
    if (this.doc === undefined || this.timers.size === 0 || completionMotionAllowed(this.doc)) return
    this.clearAllCaustic()
    this.syncWatchers()
    this.flush()
  }

  private scheduleTimer(id: string): void {
    const win = this.doc?.defaultView
    const timer: TimerHandle = win
      ? win.setTimeout(() => this.expire(id), COMPLETION_CAUSTIC_MS)
      : setTimeout(() => this.expire(id), COMPLETION_CAUSTIC_MS)
    this.timers.set(id, timer)
  }

  private expire(id: string): void {
    if (!this.timers.delete(id)) return
    this.caustic.delete(id)
    this.syncWatchers()
    this.flush()
  }

  private cancelTimer(id: string): void {
    const timer = this.timers.get(id)
    if (timer === undefined) return
    this.timers.delete(id)
    const win = this.doc?.defaultView
    if (win) win.clearTimeout(timer as number)
    else clearTimeout(timer as ReturnType<typeof setTimeout>)
  }

  private clearTab(id: string): void {
    this.cancelTimer(id)
    this.caustic.delete(id)
  }

  private clearAllCaustic(): void {
    for (const id of [...this.timers.keys()]) this.cancelTimer(id)
    this.caustic.clear()
  }

  private syncWatchers(): void {
    const doc = this.timers.size > 0 ? this.doc : undefined
    if (this.watchedDoc === doc) return
    if (this.watchedDoc !== undefined) {
      this.watchedDoc.defaultView?.removeEventListener(MOTION_VISIBILITY_EVENT, this.suspend)
      this.watchedDoc.removeEventListener('visibilitychange', this.suspend)
      this.observer?.disconnect()
      this.observer = undefined
      this.watchedDoc = undefined
    }
    if (doc === undefined) return
    this.watchedDoc = doc
    doc.defaultView?.addEventListener(MOTION_VISIBILITY_EVENT, this.suspend)
    doc.addEventListener('visibilitychange', this.suspend)
    if (typeof MutationObserver === 'undefined') return
    this.observer = new MutationObserver(this.suspend)
    this.observer.observe(doc.documentElement, { attributes: true, attributeFilter: [...MOTION_ATTRIBUTES] })
  }

  private flush(): void {
    if (this.caustic.size === this.emitted.size && [...this.caustic].every(id => this.emitted.has(id))) return
    this.emitted = new Set(this.caustic)
    this.onChange(new Set(this.caustic))
  }
}
