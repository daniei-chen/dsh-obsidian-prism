import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { captureSceneWindow } from '../src/theme/host/wallpaper-window-recorder.ts'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))

const title = 'PrismScene_' + 'a'.repeat(32)

function stubCapture() {
  const child = Object.assign(new EventEmitter(), { stderr: new PassThrough() })
  vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>)
  return child
}

afterEach(() => vi.mocked(spawn).mockReset())

it('captures just the owned window and reports bounded progress across split FFmpeg lines', async () => {
  const child = stubCapture()
  const progress = vi.fn()
  const capture = captureSceneWindow('ffmpeg.exe', title, 'clip.mp4', 15, new AbortController().signal, progress)
  const args = vi.mocked(spawn).mock.calls[0][1] as string[]
  expect(args[args.indexOf('-i') + 1]).toBe('title=' + title)
  expect(args).toContain('gdigrab')
  expect(args).toContain('libx264')
  expect(args).toContain('-n')
  child.stderr.write('out_ti')
  child.stderr.write('me_us=7500000\r\nout_time_us=1000000\nout_time_us=15000000\n')
  child.emit('close', 0)
  await expect(capture).resolves.toBe(true)
  expect(progress.mock.calls).toEqual([[50], [99]])
})

it('waits for the aborted child to close before returning the failed capture', async () => {
  const child = stubCapture()
  const cancel = new AbortController()
  const settled = vi.fn()
  const capture = captureSceneWindow('ffmpeg.exe', title, 'clip.mp4', 15, cancel.signal, vi.fn()).then(settled)
  cancel.abort()
  child.emit('error', new Error('aborted'))
  await Promise.resolve()
  expect(settled).not.toHaveBeenCalled()
  child.emit('close', 0)
  await capture
  expect(settled).toHaveBeenCalledExactlyOnceWith(false)
  expect(await captureSceneWindow('ffmpeg.exe', 'desktop', 'clip.mp4', 15, new AbortController().signal, vi.fn())).toBe(false)
  expect(spawn).toHaveBeenCalledOnce()
})
