// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { NativeAdaptation, type NativeFeatureController, type NativeFeatureName } from '../src/theme/client/runtime/native-adaptation.ts'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'

let runtime: NativeAdaptation | undefined
afterEach(() => { runtime?.destroy(); vi.restoreAllMocks() })
it('requests only enabled feature payloads, cancels late arrivals and retries failed loads', async () => {
  const settings = normalizePrismSettings({ strictInputFocus: 'off', hostPerf: 'off', contextGuard: 'off', promptEnhancer: 'off' })
  const pending = new Map<NativeFeatureName, ReturnType<typeof Promise.withResolvers<{ create: () => NativeFeatureController }>>>()
  const load = vi.fn((name: NativeFeatureName) => { const request = Promise.withResolvers<{ create: () => NativeFeatureController }>(); pending.set(name, request); return request.promise })
  const onError = vi.fn()
  runtime = new NativeAdaptation({ doc: document, win: window, settings, locale: 'en', read: () => undefined, restart() {}, loadFeature: load, onError })
  expect(load).not.toHaveBeenCalled()
  runtime.configure({ ...settings, hostPerf: 'on' }, 'en')
  expect(load.mock.calls).toEqual([['performance']])
  const controller = { configure: vi.fn(), destroy: vi.fn() }
  const create = vi.fn(() => controller)
  runtime.configure(settings, 'en')
  pending.get('performance')!.resolve({ create })
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  expect(create).not.toHaveBeenCalled()
  runtime.configure({ ...settings, hostPerf: 'on' }, 'zh-CN')
  pending.get('performance')!.resolve({ create })
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  expect(create).toHaveBeenCalledOnce()
  expect(create.mock.calls[0]![0]).toMatchObject({ locale: 'zh-CN' })
  runtime.configure({ ...settings, hostPerf: 'on', contextGuard: 'on' }, 'en')
  pending.get('context')!.reject(new Error('offline chunk'))
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  expect(onError).toHaveBeenCalledOnce()
  runtime.configure({ ...settings, hostPerf: 'on', contextGuard: 'on' }, 'en')
  expect(load.mock.calls.filter(([name]) => name === 'context')).toHaveLength(2)
  runtime.destroy()
  expect(controller.destroy).toHaveBeenCalledOnce()
  pending.get('context')!.resolve({ create })
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  expect(create).toHaveBeenCalledOnce()
  expect(load.mock.calls.some(([name]) => name === 'prompt' || name === 'focus')).toBe(false)
})
