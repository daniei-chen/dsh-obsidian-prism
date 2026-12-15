// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (compared upstream behavior).
// Added 2026-12-12: native caret geometry, failure and cancellation regressions.
// Modified 2026-12-15: beta.10 anchor comparisons and layout-read regressions.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SmoothCaretController, snapDevicePx } from '../src/theme/client/runtime/smooth-caret.ts'
import { resolveEffectiveMotionLevel } from '../src/theme/client/theme-tokens.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import type { PrismDomObservation } from '../src/theme/client/runtime/dom-observation.ts'

const controllers: SmoothCaretController[] = []
const rect = (left = 20, top = 30, width = 300, height = 40): DOMRect =>
  ({ x: left, y: top, left, top, right: left + width, bottom: top + height, width, height, toJSON: () => ({}) })

function fixture(html = 'hello') {
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  const host = document.createElement('div')
  const editor = document.createElement('div')
  editor.setAttribute('contenteditable', 'true')
  editor.style.cssText = 'padding:0;font-size:14px;line-height:22px'
  editor.innerHTML = html
  host.append(editor); card.append(host); document.body.append(card)
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect())
  vi.spyOn(editor, 'getBoundingClientRect').mockReturnValue(rect())
  editor.focus()
  const caret = () => host.querySelector<HTMLElement>('.ag-cs-smooth-caret')
  return { card, host, editor, caret }
}

function selection(node: Node, offset: number, box = rect(95, 34, 0, 20)) {
  const range = document.createRange()
  range.setStart(node, offset); range.collapse(true)
  Object.assign(range, { getBoundingClientRect: vi.fn(() => box), getClientRects: vi.fn(() => box.height ? [box] : []) })
  const sel = document.getSelection()!
  sel.removeAllRanges(); sel.addRange(range)
  return range
}

function controller(batch?: Pick<PrismDomObservation, 'measure' | 'mutate'>) {
  const value = new SmoothCaretController(document, batch)
  controllers.push(value)
  return value
}

// Deliberately permits a cancelled callback to be invoked, as if already copied
// by a scheduler. The controller must retire its own obsolete work too.
function deferredBatch() {
  const reads: Array<() => void> = [], writes: Array<() => void> = []
  const measure = vi.fn((_key, run) => { reads.push(run); return vi.fn() })
  const mutate = vi.fn((_key, run) => { writes.push(run); return vi.fn() })
  return { measure, mutate, reads, writes }
}

beforeEach(() => { vi.useFakeTimers(); document.body.replaceChildren(); document.getSelection()?.removeAllRanges() })
afterEach(() => {
  for (const value of controllers.splice(0)) value.destroy()
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
})

describe('caret failure and native selection ownership', () => {
  it.each(['missing', 'external', 'throwing', 'zero', 'invalid'] as const)('restores the native caret for a %s selection on nonempty content and recovers', failure => {
    const f = fixture()
    const range = selection(f.editor.firstChild!, 3)
    const value = controller()
    value.syncNow(true)
    expect(f.editor.getAttribute('data-ag-cs-smooth-caret')).toBe('1')
    if (failure === 'missing') document.getSelection()!.removeAllRanges()
    if (failure === 'external') { const text = document.createTextNode('outside'); document.body.append(text); selection(text, 1) }
    if (failure === 'throwing') vi.spyOn(range, 'getClientRects').mockImplementation(() => { throw new Error('retired range') })
    if (failure === 'zero') {
      vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 0, 0))
      vi.spyOn(range, 'getClientRects').mockReturnValue([] as never)
    }
    if (failure === 'invalid') {
      vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(rect(Number.NaN, 0, 0, 20))
      vi.spyOn(range, 'getClientRects').mockReturnValue([rect(Number.NaN, 0, 0, 20)] as never)
    }
    expect(() => value.syncNow()).not.toThrow()
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    expect(f.caret()?.getAttribute('data-ag-cs-caret-visible')).toBe('0')
    expect(f.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
    selection(f.editor.firstChild!, 4)
    value.syncNow()
    expect(f.editor.getAttribute('data-ag-cs-smooth-caret')).toBe('1')
  })

  it('uses metrics only for genuinely empty content and treats textless decorators as content', () => {
    const f = fixture('<p><br></p>')
    const value = controller()
    value.syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(0px, 2px, 0)')
    expect(f.caret()?.style.height).toBe('18px')
    f.editor.innerHTML = '<span contenteditable="false" data-lexical-decorator></span>'
    value.syncNow()
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
  })

  it('keeps live selection, editor content and native event delivery unchanged during IME', () => {
    const f = fixture()
    const range = selection(f.editor.firstChild!, 3)
    const value = controller()
    value.attach(); value.syncNow(true)
    const html = f.editor.innerHTML
    const delivered = vi.fn()
    f.editor.addEventListener('compositionstart', delivered)
    f.editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    expect(delivered).toHaveBeenCalledOnce()
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    f.editor.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: '中' }))
    vi.advanceTimersByTime(32)
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    f.editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '中' }))
    vi.advanceTimersByTime(32)
    expect(f.editor.getAttribute('data-ag-cs-smooth-caret')).toBe('1')
    expect(f.editor.innerHTML).toBe(html)
    expect(document.getSelection()!.getRangeAt(0)).toBe(range)
    expect(range.startOffset).toBe(3)
  })
})

describe('caret scheduling lifetime', () => {
  it.each(['disable', 'destroy', 'composition', 'sync'] as const)('retires an already measured write after %s', action => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch(), value = controller(batch)
    value.attach(); value.schedule(true); batch.reads.shift()!()
    expect(batch.writes).toHaveLength(1)
    if (action === 'disable') { value.setEnabled(false); value.setEnabled(true) }
    if (action === 'destroy') value.destroy()
    if (action === 'composition') f.editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    if (action === 'sync') { document.getSelection()!.removeAllRanges(); value.syncNow() }
    batch.writes.shift()!()
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    expect(f.caret()?.getAttribute('data-ag-cs-caret-visible')).not.toBe('1')
  })

  it('retires a cancelled measure even after re-enable and accepts only the new frame', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch(), value = controller(batch)
    value.schedule(true)
    const stale = batch.reads.shift()!
    value.setEnabled(false); value.setEnabled(true)
    stale()
    expect(batch.writes).toHaveLength(0)
    batch.reads.shift()!(); batch.writes.shift()!()
    expect(f.caret()?.getAttribute('data-ag-cs-caret-visible')).toBe('1')
    expect(f.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
  })

  it.each(['blur', 'detach', 'readonly', 'hidden', 'selection', 'expand'] as const)('does not hide the native caret with a stale measurement after %s', action => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch(), value = controller(batch)
    value.schedule(); batch.reads.shift()!()
    if (action === 'blur') f.editor.blur()
    if (action === 'detach') f.editor.remove()
    if (action === 'readonly') f.editor.setAttribute('contenteditable', 'false')
    if (action === 'hidden') f.card.hidden = true
    if (action === 'selection') selection(f.editor.firstChild!, 4)
    if (action === 'expand') document.getSelection()!.getRangeAt(0).setEnd(f.editor.firstChild!, 4)
    batch.writes.shift()!()
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    expect(f.caret()?.getAttribute('data-ag-cs-caret-visible')).not.toBe('1')
  })

  it('uses the existing effective-motion disable contract, including queued work and override recovery', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch(), value = controller(batch)
    value.syncNow(true); value.schedule(true); batch.reads.shift()!()
    const nativeInput = vi.fn()
    f.editor.addEventListener('input', nativeInput)
    const motion = resolveEffectiveMotionLevel(DEFAULT_PRISM_SETTINGS, true)
    expect(motion).toBe('off')
    value.setEnabled(motion !== 'off')
    batch.writes.shift()!(); vi.advanceTimersByTime(500)
    expect(f.caret()).toBeNull()
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    f.editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'a' }))
    expect(nativeInput).toHaveBeenCalledOnce()
    const override = resolveEffectiveMotionLevel({ ...DEFAULT_PRISM_SETTINGS, ignoreReducedMotion: true }, true)
    value.setEnabled(override !== 'off'); batch.reads.shift()!(); batch.writes.shift()!()
    expect(f.caret()?.getAttribute('data-ag-cs-caret-visible')).toBe('1')
    expect(f.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
  })

  it('clears the old typing pause on focus transfer and ignores unrelated input', () => {
    const a = fixture(), b = fixture()
    a.editor.focus(); selection(a.editor.firstChild!, 2)
    const value = controller(); value.attach(); value.syncNow(true)
    b.editor.focus(); selection(b.editor.firstChild!, 3); value.syncNow(true)
    expect(a.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
    vi.advanceTimersByTime(421)
    expect(b.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
    const unrelated = document.createElement('input'); document.body.append(unrelated)
    unrelated.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'x' }))
    vi.advanceTimersByTime(32)
    expect(b.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
  })

  it('releases detached hosts and removes only the nodes and markers it acquired', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const foreign = document.createElement('div'); foreign.className = 'ag-cs-smooth-caret'
    foreign.setAttribute('data-ag-cs-caret-host', 'native'); document.body.append(foreign)
    const value = controller(); value.syncNow(true)
    const owned = f.caret()!
    f.card.remove(); value.syncNow()
    expect(owned.parentNode).toBeNull()
    expect(f.host.hasAttribute('data-ag-cs-caret-host')).toBe(false)
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    value.destroy()
    expect(foreign.isConnected).toBe(true)
    expect(foreign.getAttribute('data-ag-cs-caret-host')).toBe('native')
  })

  it('retains the typing pause when selectionchange supersedes a measured input frame', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch(), value = controller(batch)
    value.attach(); value.schedule(true); batch.reads.shift()!()
    const stale = batch.writes.shift()!
    document.dispatchEvent(new Event('selectionchange'))
    stale(); expect(f.caret()).toBeNull()
    batch.reads.shift()!(); batch.writes.shift()!()
    expect(f.caret()?.getAttribute('data-ag-cs-caret-typing')).toBe('1')
    vi.advanceTimersByTime(421)
    expect(f.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
  })

  it('releases pooled geometry observers and rejects callbacks from a retired attachment to the same editor', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch()
    const callbacks: Array<() => void> = [], releases: Array<ReturnType<typeof vi.fn>> = []
    const observeSize = vi.fn((_target, receive) => {
      callbacks.push(receive); const release = vi.fn(); releases.push(release); return release
    })
    const value = new SmoothCaretController(document, { ...batch, observeSize }); controllers.push(value)
    value.syncNow()
    expect(observeSize.mock.calls.map(call => call[0])).toEqual([f.editor, f.host, f.card])
    const old = callbacks[0]!
    value.setEnabled(false)
    for (const release of releases) expect(release).toHaveBeenCalledOnce()
    value.setEnabled(true); batch.reads.shift()!(); batch.writes.shift()!()
    const reads = batch.reads.length
    old(); expect(batch.reads).toHaveLength(reads)
    callbacks.at(-1)!(); expect(batch.reads).toHaveLength(reads + 1)
    f.card.remove(); batch.reads.shift()!(); batch.writes.shift()!()
    for (const release of releases) expect(release).toHaveBeenCalledOnce()
    expect(f.host.querySelector('.ag-cs-smooth-caret')).toBeNull()
  })

  it('skips repeated selection reads but refreshes for scroll, layout changes and large jumps', () => {
    const f = fixture(), range = selection(f.editor.firstChild!, 2)
    f.host.setAttribute('data-input-scroll', '')
    const batch = deferredBatch(), value = controller(batch)
    const scan = vi.spyOn(document, 'querySelectorAll'), style = vi.spyOn(globalThis, 'getComputedStyle')
    const reads = () => [scan, style, f.host.getBoundingClientRect, f.editor.getBoundingClientRect, range.getClientRects]
      .map(fn => vi.mocked(fn).mock.calls.length)
    const frame = () => {
      document.dispatchEvent(new Event('selectionchange'))
      batch.reads.shift()!(); batch.writes.shift()?.()
    }
    value.attach(); value.syncNow()
    expect(reads()).toEqual([1, 1, 1, 1, 1])
    frame(); frame(); frame()
    expect(reads()).toEqual([1, 1, 1, 1, 1])
    f.host.scrollTop = 12; frame()
    expect(f.caret()?.style.transform).toBe('translate3d(75px, 16px, 0)')
    f.editor.dispatchEvent(new Event('scroll')); frame()
    expect(reads()).toEqual([3, 3, 3, 3, 3])
    window.dispatchEvent(new Event('ag-prism-composer-geom-dirty')); frame()
    expect(reads()).toEqual([4, 4, 4, 4, 4])
    vi.mocked(f.host.getBoundingClientRect).mockReturnValue(rect(60, 70))
    vi.mocked(f.editor.getBoundingClientRect).mockReturnValue(rect(60, 70))
    selection(f.editor.firstChild!, 4, rect(215, 78, 0, 20)); frame()
    expect(f.caret()?.style.transform).toBe('translate3d(155px, 20px, 0)')
    expect(reads()).toEqual([5, 5, 5, 5, 4])
    f.editor.style.fontSize = '16px'; frame()
    f.editor.dispatchEvent(new InputEvent('input', { bubbles: true })); frame()
    expect(reads()).toEqual([7, 7, 7, 7, 4])
    expect(f.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(true)
    vi.advanceTimersByTime(250); frame()
    expect(reads()).toEqual([8, 8, 8, 8, 4])
  })

  it('reuses only a committed visible position in the animation-frame fallback', () => {
    const f = fixture('<span contenteditable="false">ref</span>\u200b')
    const chip = f.editor.firstElementChild!
    vi.spyOn(chip, 'getClientRects').mockReturnValue([rect(20, 34, 120, 20)] as never)
    selection(f.editor.lastChild!, 0, rect(110, 34, 0, 20))
    const value = controller(); value.attach(); value.syncNow()
    const frame = () => { document.dispatchEvent(new Event('selectionchange')); vi.advanceTimersByTime(32) }
    frame()
    expect(f.editor.getBoundingClientRect).toHaveBeenCalledOnce()
    const replacement = chip.cloneNode(true) as Element
    vi.spyOn(replacement, 'getClientRects').mockReturnValue([rect(20, 34, 145, 20)] as never)
    chip.replaceWith(replacement); frame()
    expect(f.caret()?.style.transform).toBe('translate3d(146px, 4px, 0)')
    f.caret()!.remove(); frame()
    expect(f.caret()?.hidden).toBe(false)
    f.editor.blur(); frame()
    expect(f.caret()?.hidden).toBe(true)
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
  })

  it('filters subpixel size noise per target without losing cumulative drift', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    const batch = deferredBatch(), receivers = new Map<Element, (entry: ResizeObserverEntry) => void>()
    const value = new SmoothCaretController(document, { ...batch, observeSize(target, receive) {
      receivers.set(target, receive); return () => receivers.delete(target)
    } })
    controllers.push(value); value.syncNow()
    const resize = (target: Element, width: number) => receivers.get(target)!({ target, contentRect: rect(20, 30, width) } as ResizeObserverEntry)
    resize(f.editor, 300); batch.reads.shift()!(); batch.writes.shift()!()
    resize(f.editor, 300.25); resize(f.editor, 300.49)
    expect(batch.reads).toHaveLength(0)
    resize(f.editor, 300.5); batch.reads.shift()!(); batch.writes.shift()!()
    resize(f.host, 300.5)
    expect(batch.reads).toHaveLength(1)
  })

  it('survives size-observer failure and keeps native composition input visible even without compositionstart', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2)
    vi.stubGlobal('ResizeObserver', class { constructor() { throw new Error('observer unavailable') } })
    const value = controller(); value.attach()
    expect(() => value.syncNow()).not.toThrow()
    expect(f.editor.getAttribute('data-ag-cs-smooth-caret')).toBe('1')
    f.editor.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: '中' }))
    expect(f.editor.hasAttribute('data-ag-cs-smooth-caret')).toBe(false)
    f.editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    vi.advanceTimersByTime(32)
    expect(f.editor.getAttribute('data-ag-cs-smooth-caret')).toBe('1')
  })

  it('snaps first appearance and scroll immediately, pauses blink for movement and avoids identical DOM writes', () => {
    const f = fixture(), range = selection(f.editor.firstChild!, 2)
    const value = controller(); value.syncNow()
    expect(f.caret()?.style.transition).toBe('none')
    vi.advanceTimersByTime(32)
    expect(f.caret()?.style.transition).toBe('')
    const observer = new MutationObserver(() => {})
    observer.observe(f.host, { attributes: true, subtree: true, childList: true })
    value.syncNow(); expect(observer.takeRecords()).toEqual([])
    observer.disconnect()
    vi.spyOn(range, 'getClientRects').mockReturnValue([rect(125, 34, 0, 20)] as never)
    value.syncNow()
    expect(f.caret()?.style.transition).toBe('')
    expect(f.caret()?.getAttribute('data-ag-cs-caret-typing')).toBe('1')
    vi.advanceTimersByTime(221)
    expect(f.caret()?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)
    f.host.scrollTop = 10; value.syncNow()
    expect(f.caret()?.style.transition).toBe('none')
    value.setEnabled(false); vi.advanceTimersByTime(32)
    expect(f.caret()).toBeNull()
  })
})

describe('caret geometry adapted from the full pinned controller', () => {
  it('converts viewport coordinates using host borders and scroll in the read phase', () => {
    const f = fixture(); selection(f.editor.firstChild!, 2, rect(150, 70, 0, 20))
    Object.defineProperties(f.host, { clientLeft: { value: 3 }, clientTop: { value: 4 } })
    f.host.scrollLeft = 25; f.host.scrollTop = 15
    const batch = deferredBatch(), value = controller(batch)
    value.schedule(); batch.reads.shift()!()
    vi.mocked(f.host.getBoundingClientRect).mockImplementation(() => { throw new Error('layout read during mutate') })
    batch.writes.shift()!()
    expect(f.caret()?.style.transform).toBe('translate3d(152px, 51px, 0)')
  })

  it('clamps against the narrower host client area, scrollbar and right padding', () => {
    const f = fixture(); f.editor.style.paddingRight = '6px'
    Object.defineProperty(f.host, 'clientWidth', { value: 180 })
    Object.defineProperty(f.editor, 'clientWidth', { value: 290 })
    selection(f.editor.firstChild!, 2, rect(500, 34, 0, 20))
    controller().syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(172px, 4px, 0)')
  })

  it('prefers the last nonempty range fragment and preserves fractional height at device density', () => {
    const f = fixture(), range = selection(f.editor.firstChild!, 2)
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2)
    vi.spyOn(range, 'getClientRects').mockReturnValue([rect(90, 34, 0, 20), rect(125.5, 56, 0, 19.5)] as never)
    controller().syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(105.5px, 26px, 0)')
    expect(f.caret()?.style.height).toBe('19.5px')
  })

  it.each([false, true])('uses the outside of reference padding before a zero-width anchor (rtl=%s)', rtl => {
    const f = fixture('<span contenteditable="false">ref</span>\u200b')
    if (rtl) f.editor.style.direction = 'rtl'
    const chip = f.editor.firstElementChild!
    vi.spyOn(chip, 'getClientRects').mockReturnValue([rect(20, 34, 120, 20)] as never)
    selection(f.editor.lastChild!, 0, rect(0, 0, 0, 0))
    const html = f.editor.innerHTML
    controller().syncNow()
    expect(f.caret()?.style.transform).toBe(`translate3d(${rtl ? 0 : 120}px, 5px, 0)`)
    expect(f.editor.innerHTML).toBe(html)
  })

  it.each([false, true])('positions after a %s managed linebreak without using the previous line edge', managed => {
    const f = fixture('<p>hello<br></p>'), p = f.editor.firstElementChild!, br = p.lastElementChild!
    if (managed) br.setAttribute('data-lexical-managed-linebreak', 'true')
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(20, 34, 300, 22))
    vi.spyOn(br, 'getBoundingClientRect').mockReturnValue(rect(100, 34, 0, 22))
    selection(p, 2, rect(0, 0, 0, 0))
    controller().syncNow()
    expect(f.caret()?.style.transform).toBe(`translate3d(0px, ${managed ? 4 : 26}px, 0)`)
  })

  it.each(['replace', 'metrics', 'multiple', 'composition'] as const)('discards an empty br position after %s', change => {
    const f = fixture('<p><br></p>'), p = f.editor.firstElementChild!, br = p.firstElementChild!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(0, 34, 300, 22))
    vi.spyOn(br, 'getBoundingClientRect').mockReturnValue(rect(44, 42, 0, 21))
    selection(p, 1, rect(0, 0, 0, 0))
    const value = controller(); value.attach(); value.syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(24px, 12px, 0)')
    document.getSelection()!.removeAllRanges()
    value.syncNow()
    expect(f.caret()?.style.height).toBe('21px')
    if (change === 'replace') p.replaceChildren(document.createElement('br'))
    if (change === 'metrics') f.editor.style.paddingTop = '10px'
    if (change === 'multiple') p.append(document.createElement('br'))
    if (change === 'composition') {
      f.editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      f.editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    }
    document.dispatchEvent(new Event('selectionchange')); vi.advanceTimersByTime(32)
    expect(f.caret()?.style.transform).toBe(`translate3d(0px, ${change === 'metrics' ? 12 : 2}px, 0)`)
    expect(f.caret()?.style.height).toBe('18px')
  })

  it('uses the preceding text insertion point before trailing zero widths without modifying the live range', () => {
    const f = fixture('text\u200b\ufeff<span>\u200b</span>')
    const anchor = f.editor.lastChild!.firstChild!, range = selection(anchor, 1, rect(0, 0, 0, 0))
    const probe = range.cloneRange()
    vi.spyOn(range, 'cloneRange').mockReturnValue(probe)
    Object.assign(probe, { getClientRects: () => probe.collapsed && probe.startOffset === 4 ? [rect(120, 34, 0, 20)] : [] })
    controller().syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(100px, 4px, 0)')
    expect(document.getSelection()!.getRangeAt(0)).toBe(range)
    expect([range.startContainer, range.startOffset]).toEqual([anchor, 1])
  })

  it('corrects a nonzero anchor rectangle inside a chip while respecting new block boundaries', () => {
    const f = fixture('<span contenteditable="false">ref</span>\u200b')
    vi.spyOn(f.editor.firstElementChild!, 'getClientRects').mockReturnValue([rect(20, 34, 120, 20)] as never)
    selection(f.editor.lastChild!, 0, rect(110, 34, 0, 20))
    const value = controller(); value.syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(121px, 4px, 0)')
    f.editor.innerHTML = '<span contenteditable="false">ref</span><p>next</p>'
    const p = f.editor.lastElementChild!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(20, 56, 300, 22))
    selection(p, 0, rect(0, 0, 0, 0)); value.syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(0px, 26px, 0)')
  })

  it('snaps directly to the empty insertion position after clearing text', () => {
    const f = fixture(); selection(f.editor.firstChild!, 5)
    const value = controller(); value.syncNow(true); vi.advanceTimersByTime(32)
    f.editor.innerHTML = '<p><br></p>'
    document.getSelection()!.removeAllRanges()
    value.syncNow(true)
    expect(f.caret()?.style.transform).toBe('translate3d(0px, 2px, 0)')
    expect(f.caret()?.style.transition).toBe('none')
  })
})

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SOURCE_HASH = '323f0ba267618ea032e677e94f92c203032eaa045de85c43c755cf41262354c6'
const fixtureRoot = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixtureFile = resolve(fixtureRoot, 'smooth-caret.js')
const sourcePresent = existsSync(fixtureFile)
const required = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')

describe.skipIf(!sourcePresent && !required)('exact pinned beta.10 caret comparison', () => {
  let source: Buffer
  let upstream: {
    snapDevicePx: typeof snapDevicePx
    createSmoothCaretController: (deps: unknown) => { sync: (typing?: boolean, refresh?: boolean) => void; teardown: () => void }
  }
  beforeAll(() => {
    expect(sourcePresent, 'Required beta.10 smooth-caret.js fixture is missing').toBe(true)
    source = readFileSync(fixtureFile)
    expect(source.length).toBe(29624)
    expect(sha256(source)).toBe(SOURCE_HASH)
    const module = { exports: {} }
    runInNewContext(source.toString('utf8'), { module, document, window, getComputedStyle,
      requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, setTimeout, clearTimeout, Date })
    upstream = module.exports as typeof upstream
  })

  it('matches exact commit bytes when the optional fixture has Git metadata', () => {
    if (!existsSync(resolve(fixtureRoot, '.git'))) return
    const original = execFileSync('git', ['-C', fixtureRoot, 'show', `${PIN}:smooth-caret.js`])
    expect(source.equals(original)).toBe(true)
  })

  it('compares actual upstream snapping and records the intentional nonfinite-input difference', () => {
    for (const dpr of [0, 1, 1.25, 1.5, 2, 4, 8]) {
      for (const value of [-10.33, 0, 10.26, 49.1]) expect(snapDevicePx(value, dpr)).toBe(upstream.snapDevicePx(value, dpr))
    }
    expect(snapDevicePx(Infinity, 2)).toBe(0)
    expect(upstream.snapDevicePx(Infinity, 2)).toBe(Infinity)
  })

  it.each(['text', 'empty', 'clip', 'border-scroll', 'chip', 'anchor', 'block', 'break'] as const)('compares real upstream and native %s geometry', scenario => {
    const f = fixture(scenario === 'empty' ? '<p><br></p>' : scenario === 'chip' ? '<span contenteditable="false">ref</span>' : scenario === 'break' ? '<p>hello<br></p>' : 'hello')
    f.card.setAttribute('data-testid', 'agent-input-box')
    f.editor.style.cssText = 'font-size:14px;line-height:22px;padding:8px 6px'
    if (scenario !== 'empty') selection(f.editor.firstChild!, f.editor.firstChild!.nodeType === 3 ? 2 : 0)
    if (scenario === 'clip') {
      Object.defineProperty(f.host, 'clientWidth', { value: 180 })
      selection(f.editor.firstChild!, 2, rect(500, 34, 0, 20))
    }
    if (scenario === 'border-scroll') {
      Object.defineProperties(f.host, { clientLeft: { value: 3 }, clientTop: { value: 4 } })
      f.host.scrollLeft = 25; f.host.scrollTop = 15
    }
    if (scenario === 'chip') {
      vi.spyOn(f.editor.firstElementChild!, 'getClientRects').mockReturnValue([rect(20, 34, 120, 20)] as never)
      selection(f.editor, 1, rect(0, 0, 0, 0))
    }
    if (scenario === 'anchor') {
      f.editor.innerHTML = '<span contenteditable="false">ref</span>\u200b'
      vi.spyOn(f.editor.firstElementChild!, 'getClientRects').mockReturnValue([rect(20, 34, 120, 20)] as never)
      selection(f.editor.lastChild!, 0, rect(110, 34, 0, 20))
    }
    if (scenario === 'block') {
      f.editor.innerHTML = '<div contenteditable="false">ref</div>'
      vi.spyOn(f.editor.firstElementChild!, 'getClientRects').mockReturnValue([rect(20, 34, 120, 20)] as never)
      selection(f.editor, 1, rect(28, 56, 0, 20))
    }
    if (scenario === 'break') {
      const p = f.editor.firstElementChild!, br = p.lastElementChild!
      vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(20, 34, 300, 22))
      vi.spyOn(br, 'getBoundingClientRect').mockReturnValue(rect(100, 34, 0, 22))
      selection(p, 2, rect(0, 0, 0, 0))
    }
    const original = upstream.createSmoothCaretController({ isDestroyed: () => false, isEnabled: () => true,
      setAttrIfChanged: (el: HTMLElement, key: string, value: string) => el.setAttribute(key, value), runGuardedMut: (run: () => void) => run() })
    let expected: { transform: string; height: string }
    try {
      original.sync(false, true)
      expect(f.caret()?.getAttribute('data-ag-cs-caret-visible')).toBe('1')
      expected = { transform: f.caret()!.style.transform, height: f.caret()!.style.height }
    } finally { original.teardown() }
    controller().syncNow()
    expect({ transform: f.caret()?.style.transform, height: f.caret()?.style.height }).toEqual(expected)
  })

  it.each([1, 1.5])('matches the pinned empty break after selection loss and a host-relative move at DPR %s', density => {
    const f = fixture('<p><br></p>')
    f.card.setAttribute('data-testid', 'agent-input-box')
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(density)
    const p = f.editor.firstElementChild!, br = p.firstElementChild!
    vi.spyOn(br, 'getBoundingClientRect').mockReturnValue(rect(44, 42, 0, 21))
    const sample = (sync: () => void) => {
      vi.mocked(f.editor.getBoundingClientRect).mockReturnValue(rect())
      selection(p, 0, rect(0, 0, 0, 0))
      sync()
      const first = f.caret()!.style.transform
      document.getSelection()!.removeAllRanges()
      vi.mocked(f.editor.getBoundingClientRect).mockReturnValue(rect(28, 36))
      sync()
      return [first, f.caret()!.style.transform, f.caret()!.style.height]
    }
    const original = upstream.createSmoothCaretController({ isDestroyed: () => false, isEnabled: () => true,
      setAttrIfChanged: (el: HTMLElement, key: string, value: string) => el.setAttribute(key, value), runGuardedMut: (run: () => void) => run() })
    let expected: string[]
    try { expected = sample(() => original.sync(false, true)) } finally { original.teardown() }
    const value = controller()
    expect(sample(() => value.syncNow())).toEqual(expected)
    expect(f.editor.innerHTML).toBe('<p><br></p>')
    expect(document.getSelection()!.rangeCount).toBe(0)
  })

  it.each([1, 1.5])('keeps native zero padding rather than inventing the pinned 8px inset at DPR %s', density => {
    const f = fixture('<p><br></p>')
    f.card.setAttribute('data-testid', 'agent-input-box')
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(density)
    document.getSelection()!.removeAllRanges()
    const original = upstream.createSmoothCaretController({ isDestroyed: () => false, isEnabled: () => true,
      setAttrIfChanged: (el: HTMLElement, key: string, value: string) => el.setAttribute(key, value), runGuardedMut: (run: () => void) => run() })
    try {
      original.sync(false, true)
      expect(f.caret()?.style.transform).toBe('translate3d(8px, 10px, 0)')
    } finally { original.teardown() }
    controller().syncNow()
    expect(f.caret()?.style.transform).toBe('translate3d(0px, 2px, 0)')
  })

  it('verifies a continuous disjoint partition of every pinned line and real mapping paths', () => {
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/caret-runtime-review.json'), 'utf8'))
    expect(review.upstreamCommit).toBe(PIN)
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles).toHaveLength(1)
    const file = review.sourceFiles[0]
    expect(file).toMatchObject({ file: 'smooth-caret.js', sha256: SOURCE_HASH, bytes: 29624, lines: 579 })
    const lines = source.toString('utf8').split('\n'); if (lines.at(-1) === '') lines.pop()
    let next = 1
    for (const segment of file.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(sha256(lines.slice(next - 1, segment.endLine).join('\n')))
      expect(['adapted', 'adapted-with-differences', 'native-owned', 'partial']).toContain(segment.status)
      expect(segment.behavior.length).toBeGreaterThan(15)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const path of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(path)), path).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(580)
  })
})
