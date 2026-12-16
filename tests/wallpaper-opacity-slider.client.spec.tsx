// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { WallpaperOpacitySlider } from '../src/theme/client/ui/WallpaperOpacitySlider.tsx'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('WallpaperOpacitySlider keyboard preview', () => {
  it('previews each keyboard change and commits the last value with its captured revision', async () => {
    const revision = { revision: 'wallpaper-before-keyboard', source: 4 }
    const restore = vi.fn()
    const capture = vi.fn(() => revision)
    const preview = vi.fn(() => restore)
    const commit = vi.fn(async () => {})
    const view = render(<WallpaperOpacitySlider value={0.28} title="Opacity" className="slider"
      capture={capture} preview={preview} commit={commit} />)
    const slider = view.container.querySelector<HTMLInputElement>('input[type="range"]')!

    fireEvent.keyDown(slider, { key: 'ArrowUp' })
    fireEvent.change(slider, { target: { value: '0.29' } })
    fireEvent.change(slider, { target: { value: '0.31' } })

    expect(capture).toHaveBeenCalledOnce()
    expect(preview).toHaveBeenNthCalledWith(1, 0.29)
    expect(preview).toHaveBeenLastCalledWith(0.31)
    expect(commit).not.toHaveBeenCalled()

    fireEvent.keyUp(slider, { key: 'ArrowUp' })
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith(0.31, revision)
    await act(async () => {})
    expect(restore).toHaveBeenCalledOnce()
  })

  it('commits the last keyboard preview when focus leaves before keyup', () => {
    const revision = { revision: 'wallpaper-before-blur', source: 8 }
    const preview = vi.fn(() => vi.fn())
    const commit = vi.fn(async () => {})
    const view = render(<WallpaperOpacitySlider value={0.28} title="Opacity" className="slider"
      capture={() => revision} preview={preview} commit={commit} />)
    const slider = view.container.querySelector<HTMLInputElement>('input[type="range"]')!

    fireEvent.keyDown(slider, { key: 'End' })
    fireEvent.change(slider, { target: { value: '0.75' } })
    fireEvent.blur(slider)

    expect(commit).toHaveBeenCalledWith(0.75, revision)
  })
})

describe('WallpaperOpacitySlider interrupted gestures', () => {
  const pointer = { pointerId: 17, isPrimary: true, button: 0 }
  const key = { key: 'ArrowUp' }

  function mountSlider() {
    const revision = { revision: 'start', source: 1 }
    const capture = vi.fn(() => revision)
    const restore = vi.fn()
    const preview = vi.fn(() => restore)
    const commit = vi.fn(async () => {})
    const view = render(<WallpaperOpacitySlider value={0.28} title="Opacity" className="slider"
      capture={capture} preview={preview} commit={commit} />)
    const slider = view.getByRole<HTMLInputElement>('slider', { name: 'Opacity: 0.28' })
    const input = (value: number) => fireEvent.input(slider, { target: { value: String(value) } })
    return { slider, input, revision, capture, preview, restore, commit }
  }

  it('keeps a cancelled pointer value out of a held keyboard adjustment', () => {
    const { slider, input, revision, preview, commit } = mountSlider()
    fireEvent.keyDown(slider, key)
    input(0.29)
    fireEvent.pointerDown(slider, pointer)
    input(0.49)
    fireEvent.pointerMove(slider, pointer)
    input(0.51)
    fireEvent.pointerCancel(slider, pointer)
    fireEvent.keyUp(slider, key)
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith(0.29, revision)
    expect(preview).toHaveBeenCalledOnce()
  })

  it('blocks the competing pointer through release even if the key comes up first', () => {
    const { slider, input, commit } = mountSlider()
    fireEvent.keyDown(slider, key)
    fireEvent.pointerDown(slider, pointer)
    fireEvent.pointerMove(slider, pointer)
    input(0.51)
    fireEvent.keyUp(slider, key)
    input(0.55)
    fireEvent.pointerUp(slider, pointer)
    expect(slider.value).toBe('0.28')
    expect(commit).not.toHaveBeenCalled()
  })

  it('prevents a range key from changing or committing a pointer preview', () => {
    const { slider, input, commit, restore } = mountSlider()
    fireEvent.pointerDown(slider, pointer)
    input(0.51)
    fireEvent.keyDown(slider, key)
    fireEvent.pointerUp(slider, { pointerId: 99 })
    fireEvent.change(slider, { target: { value: '0.55' } })
    expect(slider.value).toBe('0.51')
    fireEvent.keyUp(slider, key)
    expect(slider.value).toBe('0.51')
    fireEvent.pointerCancel(slider, pointer)
    expect(restore).toHaveBeenCalledOnce()
    expect(commit).not.toHaveBeenCalled()
  })

  it('ignores trailing input after capture loss until the same pointer ends', () => {
    const { slider, input, commit, capture, restore } = mountSlider()
    fireEvent.pointerDown(slider, pointer)
    input(0.51)
    fireEvent.lostPointerCapture(slider, pointer)
    fireEvent.pointerUp(slider, { pointerId: 99 })
    fireEvent.pointerMove(slider, pointer)
    input(0.55)
    fireEvent.change(slider, { target: { value: '0.60' } })
    expect(slider.value).toBe('0.28')
    expect(restore).toHaveBeenCalledOnce()
    expect(capture).toHaveBeenCalledOnce()
    expect(commit).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider, pointer)
    input(0.35)
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith(0.35, capture.mock.results[1]!.value)
  })

  it('accepts fresh keyboard and assistive input even when release is missed', () => {
    const { slider, input, commit, revision } = mountSlider()
    fireEvent.pointerDown(slider, pointer)
    input(0.51)
    fireEvent.lostPointerCapture(slider, pointer)
    fireEvent.pointerMove(slider, pointer)
    fireEvent.keyDown(slider, key)
    input(0.29)
    fireEvent.pointerUp(slider, pointer)
    expect(commit).not.toHaveBeenCalled()
    fireEvent.keyUp(slider, key)
    expect(commit).toHaveBeenCalledWith(0.29, revision)
    fireEvent.pointerDown(slider, pointer)
    input(0.51)
    fireEvent.blur(slider)
    fireEvent.pointerMove(slider, pointer)
    fireEvent.focus(slider)
    input(0.42)
    expect(commit).toHaveBeenCalledTimes(2)
    expect(commit).toHaveBeenLastCalledWith(0.42, revision)
  })

  it('restores assistive input when a competing pointer is cancelled instead of released', () => {
    const { slider, input, commit, revision } = mountSlider()
    fireEvent.keyDown(slider, key)
    fireEvent.pointerDown(slider, pointer)
    fireEvent.pointerMove(slider, pointer)
    input(0.51)
    fireEvent.pointerCancel(slider, pointer)
    fireEvent.keyUp(slider, key)
    input(0.42)
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith(0.42, revision)
  })

  it('accepts an untagged assistive change after pointer interruption without pointerup', () => {
    const { slider, input, commit, revision, restore } = mountSlider()
    fireEvent.pointerDown(slider, pointer)
    input(0.51)
    fireEvent.lostPointerCapture(slider, pointer)

    fireEvent.change(slider, { target: { value: '0.42' } })

    expect(restore).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith(0.42, revision)
  })

  it('cancels an active pointer or keyboard gesture when settings become read-only', async () => {
    const revision = { revision: 'before-lock', source: 2 }
    const restore = vi.fn()
    const preview = vi.fn(() => restore)
    const commit = vi.fn(async () => {})
    const renderSlider = (locked: boolean) => <WallpaperOpacitySlider value={0.28} title="Opacity" className="slider"
      capture={() => revision} preview={preview} commit={commit} locked={locked} />
    const view = render(renderSlider(false))
    const slider = view.container.querySelector<HTMLInputElement>('input[type="range"]')!

    fireEvent.pointerDown(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.51' } })
    expect(slider.value).toBe('0.51')
    view.rerender(renderSlider(true))
    expect(slider.value).toBe('0.28')
    expect(restore).toHaveBeenCalledOnce()
    fireEvent.pointerUp(slider, pointer)
    fireEvent.blur(slider)
    fireEvent.change(slider, { target: { value: '0.55' } })
    expect(commit).not.toHaveBeenCalled()

    view.rerender(renderSlider(false))
    fireEvent.keyDown(slider, key)
    fireEvent.input(slider, { target: { value: '0.62' } })
    expect(slider.value).toBe('0.62')
    view.rerender(renderSlider(true))
    expect(slider.value).toBe('0.28')
    expect(restore).toHaveBeenCalledTimes(2)
    fireEvent.keyUp(slider, key)
    fireEvent.blur(slider)
    await act(async () => {})
    expect(commit).not.toHaveBeenCalled()
  })
})

describe('WallpaperVisualSlider live gesture surface', () => {
  const pointer = { pointerId: 23, isPrimary: true, button: 0 }

  it('announces one active field only after a real preview change and clears every terminal path', async () => {
    const onGestureChange = vi.fn()
    const restore = vi.fn()
    const commit = vi.fn(async () => {})
    const view = render(<WallpaperOpacitySlider value={0.28} title="Opacity" className="slider"
      capture={() => ({ revision: 'gesture-surface', source: 1 })} preview={() => restore}
      commit={commit} onGestureChange={onGestureChange} />)
    const slider = view.container.querySelector<HTMLInputElement>('input[type="range"]')!

    fireEvent.pointerDown(slider, pointer)
    expect(onGestureChange).not.toHaveBeenCalled()
    fireEvent.input(slider, { target: { value: '0.36' } })
    fireEvent.input(slider, { target: { value: '0.42' } })
    expect(onGestureChange.mock.calls).toEqual([[true]])
    fireEvent.pointerUp(slider, pointer)
    expect(onGestureChange.mock.calls).toEqual([[true], [false]])
    await act(async () => {})
    expect(commit).toHaveBeenCalledWith(0.42, { revision: 'gesture-surface', source: 1 })

    fireEvent.keyDown(slider, { key: 'ArrowUp' })
    fireEvent.input(slider, { target: { value: '0.47' } })
    fireEvent.keyUp(slider, { key: 'ArrowUp' })
    expect(onGestureChange.mock.calls.slice(-2)).toEqual([[true], [false]])
    await act(async () => {})

    fireEvent.pointerDown(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.51' } })
    fireEvent.pointerCancel(slider, pointer)
    expect(onGestureChange.mock.calls.slice(-2)).toEqual([[true], [false]])
    expect(commit).toHaveBeenCalledTimes(2)
    expect(restore).toHaveBeenCalledTimes(3)
  })

  it('clears a live surface when focus is lost, locking interrupts the gesture, or the control unmounts', () => {
    const onGestureChange = vi.fn()
    const renderSlider = (locked: boolean) => <WallpaperOpacitySlider value={0.28} title="Opacity" className="slider"
      capture={() => ({ revision: 'gesture-surface', source: 2 })} preview={() => vi.fn()}
      commit={vi.fn(async () => {})} locked={locked} onGestureChange={onGestureChange} />
    const view = render(renderSlider(false))
    const slider = view.container.querySelector<HTMLInputElement>('input[type="range"]')!

    fireEvent.keyDown(slider, { key: 'End' })
    fireEvent.input(slider, { target: { value: '0.75' } })
    fireEvent.blur(slider)
    expect(onGestureChange.mock.calls.slice(-2)).toEqual([[true], [false]])

    onGestureChange.mockClear()
    fireEvent.pointerDown(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.58' } })
    view.rerender(renderSlider(true))
    expect(onGestureChange.mock.calls).toEqual([[true], [false]])

    onGestureChange.mockClear()
    view.rerender(renderSlider(false))
    fireEvent.pointerDown(slider, pointer)
    fireEvent.input(slider, { target: { value: '0.63' } })
    view.unmount()
    expect(onGestureChange.mock.calls).toEqual([[true], [false]])
  })
})
