// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CustomCssController } from '../src/theme/client/runtime/custom-css.ts'

let controller: CustomCssController
const sheet = () => document.head.querySelector<HTMLStyleElement>('style[data-prism-custom-css]')
const status = () => document.documentElement.getAttribute('data-ag-prism-custom-css')
const changed = () => window.dispatchEvent(new Event('dsh:prism:custom-css-changed'))
const state = (revision: string, status = 'active') => Response.json({
  revision, status, ok: true, css: status === 'active' ? ':root{--ag-prism-chat-font: ' + revision + ';}' : '',
})

beforeEach(() => {
  vi.useFakeTimers()
  controller = new CustomCssController(document)
})
afterEach(() => {
  controller.destroy()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('rejects a poll that ignores cancellation and schedules only one next read', async () => {
  let finish!: (r: Response) => void
  const get = vi.fn().mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve }))
    .mockResolvedValueOnce(state('Saved')).mockResolvedValueOnce(state('Third'))
  vi.stubGlobal('fetch', get)
  controller.configure(true, 60000)
  changed()
  await vi.advanceTimersByTimeAsync(0)
  expect(get.mock.calls[0]![1].signal.aborted).toBe(true)
  expect(sheet()?.textContent).toContain('Saved')
  finish(state('Stale'))
  await vi.advanceTimersByTimeAsync(59999)
  expect(sheet()?.textContent).toContain('Saved')
  expect(get).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)
  expect(sheet()?.textContent).toContain('Third')
  expect(get).toHaveBeenCalledTimes(3)
  controller.destroy()
  changed()
  await vi.advanceTimersByTimeAsync(60000)
  expect(get).toHaveBeenCalledTimes(3)
  expect(sheet()).toBeNull()
  expect(status()).toBeNull()
})

it.each(['missing', 'empty', 'rejected-symlink', 'rejected-too-large', 'rejected-non-file', 'error'])('removes stale rules when a poll reports %s', async inactive => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(state('Initial')).mockResolvedValueOnce(state('Inactive', inactive)))
  controller.configure(true, 2500)
  await vi.advanceTimersByTimeAsync(0)
  expect(status()).toBe('active')
  expect(sheet()).not.toBeNull()
  await vi.advanceTimersByTimeAsync(2500)
  expect(sheet()).toBeNull()
  expect(status()).toBe(inactive)
  expect(document.documentElement.hasAttribute('data-prism-css-chat')).toBe(false)
  controller.configure(false, 2500)
  expect(status()).toBeNull()
})

it.each([
  null,
  { ok: false, revision: 'Bad', status: 'active', css: ':root{}' },
  { ok: true, revision: 'Bad', status: 'unknown', css: ':root{}' },
  { ok: true, revision: 3, status: 'active', css: ':root{}' },
])('removes stale rules and reports an error for an invalid response %j', async invalid => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(state('Initial'))
    .mockResolvedValueOnce(Response.json(invalid)))
  controller.configure(true, 2500)
  await vi.advanceTimersByTimeAsync(0)
  expect(sheet()).not.toBeNull()
  await vi.advanceTimersByTimeAsync(2500)
  expect(sheet()).toBeNull()
  expect(status()).toBe('error')
})
