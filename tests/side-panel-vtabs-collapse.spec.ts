// @vitest-environment jsdom
import { cleanup, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  inSidebarSeam,
  SidePanelHoverSession,
} from '../src/theme/shared/side-panel-vtabs-collapse.ts'
import {
  SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS,
  SIDE_PANEL_VTABS_HOVER_EXPAND_MS,
  SIDE_PANEL_VTABS_SEAM_MAX_GAP_PX,
  SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX,
} from '../src/theme/shared/side-panel-vtabs-constants.ts'

type Fixture = ReturnType<typeof fixture>

function fixture(mode: 'closed' | 'preview' = 'closed') {
  document.body.innerHTML = '<button id="trigger">Tabs</button><div id="panel"><button id="row">Terminal</button></div>'
  const trigger = document.querySelector<HTMLElement>('#trigger')!
  const panel = document.querySelector<HTMLElement>('#panel')!
  const row = document.querySelector<HTMLElement>('#row')!
  const preview = vi.fn()
  const close = vi.fn()
  const session = new SidePanelHoverSession({ trigger, panel, mode, preview, close }).attach()
  return { trigger, panel, row, preview, close, session }
}

const wait = (ms: number) => vi.advanceTimersByTime(ms)

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  document.body.replaceChildren()
})

it('keeps the upstream delays and corridor bounds', () => {
  expect(SIDE_PANEL_VTABS_HOVER_EXPAND_MS).toBe(180)
  expect(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS).toBe(260)
  expect(SIDE_PANEL_VTABS_SEAM_MAX_GAP_PX).toBe(64)
  expect(SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX).toBe(4)
  expect(inSidebarSeam(new DOMRect(170, 10, 28, 28), new DOMRect(80, 46, 240, 200), 171, 42)).toBe(true)
  expect(inSidebarSeam(new DOMRect(170, 10, 28, 28), new DOMRect(80, 110, 240, 200), 171, 42)).toBe(false)
  expect(inSidebarSeam(new DOMRect(0, 0, 0, 0), new DOMRect(80, 46, 240, 200), 171, 42)).toBe(false)
})

it('opens a keyboard-focused trigger after the hover delay but ignores touch and pressed entry', () => {
  const keyboard = fixture()
  fireEvent.keyDown(document, { key: 'Tab' })
  keyboard.trigger.focus()
  wait(SIDE_PANEL_VTABS_HOVER_EXPAND_MS - 1)
  expect(keyboard.preview).not.toHaveBeenCalled()
  wait(1)
  expect(keyboard.preview).toHaveBeenCalledOnce()
  keyboard.session.dispose()

  const touch = fixture()
  fireEvent.pointerEnter(touch.trigger, { pointerType: 'touch' })
  wait(SIDE_PANEL_VTABS_HOVER_EXPAND_MS)
  expect(touch.preview).not.toHaveBeenCalled()
  touch.session.dispose()

  const pressed = fixture()
  fireEvent.pointerEnter(pressed.trigger, { pointerType: 'mouse', buttons: 1 })
  wait(SIDE_PANEL_VTABS_HOVER_EXPAND_MS)
  expect(pressed.preview).not.toHaveBeenCalled()
  pressed.session.dispose()
})

it('holds a preview across the seam and releases only after leaving the corridor', () => {
  const state = fixture('preview')
  vi.spyOn(state.trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(170, 10, 28, 28))
  vi.spyOn(state.panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 46, 240, 200))
  fireEvent.pointerLeave(state.trigger, { pointerType: 'mouse', clientX: 171, clientY: 40, relatedTarget: document.body })
  wait(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS + 100)
  expect(state.close).not.toHaveBeenCalled()
  fireEvent.pointerMove(document.body, { clientX: 10, clientY: 10 })
  wait(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS - 1)
  expect(state.close).not.toHaveBeenCalled()
  wait(1)
  expect(state.close).toHaveBeenCalledOnce()
  state.session.dispose()
})

it('keeps focus and drag holds independent, then collapses after both release', () => {
  const state = fixture('preview')
  fireEvent.focusIn(state.row)
  fireEvent.pointerLeave(state.trigger, { pointerType: 'mouse', clientX: 10, clientY: 10, relatedTarget: document.body })
  wait(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS + 100)
  expect(state.close).not.toHaveBeenCalled()

  fireEvent.dragStart(state.row)
  fireEvent.focusOut(state.row, { relatedTarget: document.body })
  wait(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS + 100)
  expect(state.close).not.toHaveBeenCalled()

  fireEvent.dragEnd(state.row)
  wait(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS - 1)
  expect(state.close).not.toHaveBeenCalled()
  wait(1)
  expect(state.close).toHaveBeenCalledOnce()
  state.session.dispose()
})

it('abandons a preview on visibility loss and removes every timer on dispose', () => {
  const state = fixture('preview')
  fireEvent.focusIn(state.row)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(state.close).toHaveBeenCalledOnce()

  state.session.dispose()
  state.close.mockClear()
  fireEvent.focusIn(state.row)
  wait(SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS * 2)
  expect(state.close).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})
