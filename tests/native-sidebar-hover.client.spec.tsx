// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NativeSidebar } from '../src/native-sidebar.tsx'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.useRealTimers() })
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

function setup(enabled = true, writable = true) {
  const actions = { refresh: vi.fn(), toggleExpanded: vi.fn(), activate: vi.fn(), setHoverExpand: vi.fn() }
  const tree = (id = 'session', hover = enabled) => <><input aria-label="Draft" />
    <NativeSidebar useNativeSidebar={select => select({ sessionId: id, activeTabId: 'a', expanded: true,
      tabs: [{ id: 'a', kind: 'browser', contentId: 'web', title: 'Web' }] })}
      useSidebarPreferences={select => select({ sidePanelVerticalTabs: 'on', sidePanelHoverExpand: hover ? 'on' : 'off', hiddenDockTabs: '', writable })}
      useLanguage={select => select('en')} actions={actions} /></>
  const view = render(tree())
  const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
  const editor = view.getByLabelText('Draft')
  editor.focus()
  return { view, actions, tree, trigger, editor }
}

it('previews across the 8px seam without stealing the draft, then retires after a real exit', () => {
  const { view, trigger, editor, actions } = setup()
  fireEvent.pointerEnter(trigger, { pointerType: 'mouse' })
  wait(179)
  expect(view.queryByRole('dialog')).toBeNull()
  wait(1)
  const panel = view.getByRole('dialog')
  expect(document.activeElement).toBe(editor)
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(170, 10, 28, 28))
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 46, 240, 200))
  fireEvent.pointerLeave(trigger, { clientX: 171, clientY: 40, relatedTarget: document.body })
  wait(450)
  expect(view.getByRole('dialog')).toBe(panel)
  fireEvent.pointerMove(document.body, { clientX: 80, clientY: 36 })
  fireEvent.pointerEnter(panel)
  fireEvent.pointerLeave(panel, { clientX: 10, clientY: 50, relatedTarget: document.body })
  wait(259)
  expect(view.getByRole('dialog')).toBe(panel)
  wait(1)
  expect(view.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(editor)
  expect(actions.activate).not.toHaveBeenCalled()
})

it('cancels pending timers on touch, fast movement, a new session and opt-out', () => {
  const { trigger, view, tree, actions } = setup()
  fireEvent.pointerEnter(trigger, { pointerType: 'touch' }); wait(300)
  fireEvent.pointerEnter(trigger); wait(130); fireEvent.pointerLeave(trigger); wait(200)
  fireEvent.pointerEnter(trigger); wait(70); view.rerender(tree('another')); wait(300)
  expect(actions.refresh).not.toHaveBeenCalled()
  const next = view.getByRole('button', { name: 'Open sidebar tabs' })
  fireEvent.pointerEnter(next); wait(180)
  expect(view.getByRole('dialog').getAttribute('data-session-id')).toBe('another')
  view.rerender(tree('another', false))
  expect(view.queryByRole('dialog')).toBeNull()
})

it('holds a manually opened navigator and keeps keyboard focus and native context menus scoped', () => {
  const { trigger, view, actions, editor } = setup()
  fireEvent.pointerEnter(trigger); wait(180); fireEvent.click(trigger)
  fireEvent.pointerLeave(trigger); wait(400)
  const row = view.getByRole('button', { name: 'Web browser' })
  expect(document.activeElement).toBe(row)
  expect(fireEvent.contextMenu(editor)).toBe(true)
  expect(view.queryByRole('menu')).toBeNull()
  fireEvent.keyDown(row, { shiftKey: true, key: 'F10' })
  const option = view.getByRole('menuitemcheckbox', { name: 'Auto-expand on hover' })
  expect(document.activeElement).toBe(option)
  expect(option.getAttribute('aria-checked')).toBe('true')
  fireEvent.click(option)
  expect(actions.setHoverExpand).toHaveBeenCalledWith('off')
  fireEvent.keyDown(option, {key:'Escape'})
  expect(document.activeElement).toBe(trigger)
  expect(view.queryByRole('menu')).toBeNull()
})

it('preserves the saved setting on failure and does not write a read-only form', async () => {
  const { view, actions, trigger } = setup(false)
  actions.setHoverExpand.mockRejectedValueOnce(new Error('not saved'))
  fireEvent.contextMenu(trigger)
  await act(async () => { fireEvent.click(view.getByRole('menuitemcheckbox')) })
  expect(view.getByRole('alert')).toBeTruthy()
  expect(view.getByRole('menuitemcheckbox').getAttribute('aria-checked')).toBe('false')
  view.unmount()
  const locked = setup(false, false)
  fireEvent.contextMenu(locked.trigger)
  fireEvent.click(locked.view.getByRole('menuitemcheckbox'))
  expect(locked.actions.setHoverExpand).not.toHaveBeenCalled()
  fireEvent.scroll(window)
  expect(locked.view.queryByRole('menu')).toBeNull()
})
