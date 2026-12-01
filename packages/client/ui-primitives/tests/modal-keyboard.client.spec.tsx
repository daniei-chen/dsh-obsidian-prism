// @vitest-environment jsdom
import { StrictMode, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'

beforeEach(() => {
  // JSDOM has no layout; hidden ancestors must still exclude a control.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden], [inert], [aria-hidden="true"]') === null
      ? [new DOMRect(0, 0, 20, 20)] as unknown as DOMRectList
      : [] as unknown as DOMRectList
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Owner({ unmount = false }: { unmount?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => { setOpen(true) }}>Choose folder</button>
      {(!unmount || open) && (
        <Modal open={open} onClose={() => { setOpen(false) }} title="Folders" closeLabel="Close folders" footer={<button type="button">Open folder</button>}>
          <input aria-label="Path" />
          <button type="button" disabled>Disabled</button>
          <button type="button" hidden>Hidden</button>
        </Modal>
      )}
      <button type="button">Background</button>
    </>
  )
}

describe('Modal keyboard ownership', () => {
  it.each([false, true])('enters, contains Tab in both directions and restores its opener (unmount: %s)', async (unmount) => {
    render(<StrictMode><Owner unmount={unmount} /></StrictMode>)
    const opener = screen.getByRole('button', { name: 'Choose folder' })
    opener.focus()
    fireEvent.click(opener)
    const first = screen.getByRole('button', { name: 'Close folders' })
    const last = screen.getByRole('button', { name: 'Open folder' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => { expect(document.activeElement).toBe(opener) })
  })

  it('preserves focus during owner rerenders and ignores handled or composing Escape', () => {
    const close = vi.fn()
    const { rerender } = render(<Modal open onClose={close} title="Folders"><input aria-label="Path" /></Modal>)
    const input = screen.getByRole('textbox', { name: 'Path' })
    input.focus()
    const nextClose = vi.fn()
    rerender(<Modal open onClose={nextClose} title="Folders"><input aria-label="Path" /></Modal>)
    expect(document.activeElement).toBe(input)
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handled.preventDefault()
    fireEvent(input, handled)
    expect(nextClose).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(nextClose).toHaveBeenCalledOnce()
    expect(close).not.toHaveBeenCalled()
  })

  it('lets a portaled menu consume Escape without closing its dialog', async () => {
    const close = vi.fn()
    function WithMenu() {
      const [open, setOpen] = useState(false)
      return (
        <Modal open onClose={close} title="Folders">
          <Menu open={open} portal anchor={<button type="button" onClick={() => { setOpen(true) }}>Options</button>}
            items={[{ id: 'one', label: 'One' }]} onSelect={vi.fn()} onClose={() => { setOpen(false) }} />
        </Modal>
      )
    }
    render(<WithMenu />)
    const trigger = screen.getByRole('button', { name: 'Options' })
    trigger.focus()
    fireEvent.click(trigger)
    const item = screen.getByRole('menuitem', { name: 'One' })
    item.focus()
    fireEvent.keyDown(item, { key: 'Escape' })
    expect(close).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
  })

  it('closes only the nested dialog and returns to its parent control', async () => {
    const closeParent = vi.fn()
    function Nested() {
      const [child, setChild] = useState(false)
      return (
        <Modal open onClose={closeParent} title="Folders">
          <button type="button" onClick={() => { setChild(true) }}>New folder</button>
          <Modal open={child} onClose={() => { setChild(false) }} title="Create folder"><input aria-label="Name" autoFocus /></Modal>
        </Modal>
      )
    }
    render(<Nested />)
    const trigger = screen.getByRole('button', { name: 'New folder' })
    trigger.focus()
    fireEvent.click(trigger)
    const child = screen.getByRole('dialog', { name: 'Create folder' })
    expect(document.activeElement).toBe(within(child).getByRole('textbox', { name: 'Name' }))
    fireEvent.keyDown(within(child).getByRole('button', { name: 'Close' }), { key: 'Escape' })
    expect(closeParent).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: 'Create folder' })).toBeNull()
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
  })

  it('keeps an empty headless dialog keyboard reachable', () => {
    render(<Modal open headless title="Loading" onClose={vi.fn()}>Loading</Modal>)
    const dialog = screen.getByRole('dialog', { name: 'Loading' })
    expect(document.activeElement).toBe(dialog)
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(dialog)
  })

  it('excludes hidden and disabled trailing controls from the current Tab cycle', () => {
    render(
      <Modal open headless title="Folders" onClose={vi.fn()}>
        <button type="button">First</button>
        <button type="button">Last</button>
        <button type="button" disabled>Disabled</button>
        <button type="button" aria-disabled="true">Unavailable</button>
        <button type="button" style={{ visibility: 'hidden' }}>Invisible</button>
        <div ref={(element) => { element?.setAttribute('inert', '') }}><button type="button">Inert</button></div>
        <button type="button" hidden>Hidden</button>
      </Modal>,
    )
    const first = screen.getByRole('button', { name: 'First' })
    const last = screen.getByRole('button', { name: 'Last' })
    first.focus()
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
  })

  it('retains the opener across repeated autofocus entries', async () => {
    function Reopening() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => { setOpen(true) }}>Open</button>
          <Modal open={open} title="Edit" onClose={() => { setOpen(false) }}><input aria-label="Name" autoFocus /></Modal>
        </>
      )
    }
    render(<StrictMode><Reopening /></StrictMode>)
    const trigger = screen.getByRole('button', { name: 'Open' })
    for (let index = 0; index < 3; index++) {
      trigger.focus()
      fireEvent.click(trigger)
      const input = screen.getByRole('textbox', { name: 'Name' })
      expect(document.activeElement).toBe(input)
      fireEvent.keyDown(input, { key: 'Escape' })
      await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    }
  })

  it('does not take focus from a successor when its original opener survives', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(<Modal open title="First" onClose={vi.fn()} />)
    const focus = vi.spyOn(opener, 'focus')
    unmount()
    render(<Modal open title="Next" onClose={vi.fn()} />)
    await act(async () => {})
    expect(focus).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Next' }).contains(document.activeElement)).toBe(true)
    opener.remove()
  })

  it('does not restore a removed opener or steal focus from a successor dialog', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(<Modal open title="First" onClose={vi.fn()} />)
    opener.remove()
    const focus = vi.spyOn(opener, 'focus')
    unmount()
    render(<Modal open title="Next" onClose={vi.fn()} />)
    await act(async () => {})
    expect(focus).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Next' }).contains(document.activeElement)).toBe(true)
  })
})
