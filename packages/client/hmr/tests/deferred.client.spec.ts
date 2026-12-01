// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { afterEach, expect, it, vi } from 'vitest'
import { ClientModuleSystem, parseBootManifest, type ClientModuleLoaderTarget } from '../../modules/src/client/index.ts'
import { apply } from '../src/client/index.ts'

afterEach(() => { vi.unstubAllGlobals() })

it('retires companions imported by the old fiber during owner prefetch before the replacement mounts', async () => {
  const owner = '@fixture/gap-owner'
  const child = `${owner}/deferred/pane`
  const source = Object.assign(new EventTarget(), { close: vi.fn() })
  vi.stubGlobal('EventSource', vi.fn(function () { return source }))
  let releaseOwner!: () => void
  const ownerGate = new Promise<void>((resolve) => { releaseOwner = resolve })
  let ownerRequests = 0
  let childRequests = 0
  const mounted: number[] = []
  const oldActions: Array<() => Promise<unknown>> = []
  const disposed = vi.fn()
  const target: ClientModuleLoaderTarget = {
    mode: 'queue', pendingQueue: [], load: () => {}, create: () => { throw new Error('unused') },
  }
  const modules = new ClientModuleSystem({
    manifest: parseBootManifest({ rev: '1', entries: [
      { id: owner, url: '/owner.js', rev: '1' }, { id: child, url: '/pane.js', rev: '1', owner },
    ] }), registrationTarget: target, bootstrapModule: { id: 'modules', exports: {} }, staticModules: {},
    loadBundle: async (url) => {
      if (url === '/pane.js') {
        const incarnation = ++childRequests
        target.load({ id: child, factory: () => {
          const style = document.createElement('style')
          style.dataset.plugin = child
          style.dataset.pluginCss = `${child}/pane.css`
          document.head.appendChild(style)
          return { incarnation }
        } })
        return
      }
      if (++ownerRequests === 2) await ownerGate
      target.load({ id: owner, factory: () => ({ apply: (ctx: Context) => {
        oldActions.push(() => modules.import(child))
        void modules.import(child).then((module) => { mounted.push((module as { incarnation: number }).incarnation) })
        ctx.effect(() => disposed, 'fixture old lifetime')
      } }) })
    },
  })
  const ctx = new Context()
  try {
    ctx.provide('modules', modules)
    await ctx.plugin(Loader)
    ctx.loader.internal = modules as never
    await ctx.loader.create({ name: owner })
    await ctx.loader.await()
    await vi.waitFor(() => { expect(mounted).toEqual([1]) })
    await ctx.plugin({ inject: ['loader', 'modules'], apply })
    source.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'rebuilt', id: owner, rev: '2' }) }))
    await vi.waitFor(() => { expect(ownerRequests).toBe(2) })
    expect(await oldActions[0]!()).toMatchObject({ incarnation: 2 })
    expect(modules.loadCache.get(child)?.exports).toMatchObject({ incarnation: 2 })
    releaseOwner()
    await vi.waitFor(() => { expect(mounted).toEqual([1, 3]) })
    expect(disposed).toHaveBeenCalledOnce()
    expect(childRequests).toBe(3)
    expect(modules.loadCache.get(child)?.exports).toMatchObject({ incarnation: 3 })
    expect(modules.loadCache.get(child)?.styles).toEqual([`${child}/pane.css`])
    expect(document.querySelectorAll(`style[data-plugin="${child}"]`)).toHaveLength(1)
  } finally {
    releaseOwner()
    await ctx.fiber.dispose()
    for (const style of document.querySelectorAll(`style[data-plugin="${child}"]`)) style.remove()
  }
})

it('reloads the owning Cordis entry for a companion change without downloading disabled companions', async () => {
  const owner = '@fixture/owner'
  const child = `${owner}/deferred/heavy`
  let enabled = true
  const created = vi.fn()
  const disposed = vi.fn()
  const mounted = vi.fn()
  const close = vi.fn()
  const source = Object.assign(new EventTarget(), { close })
  vi.stubGlobal('EventSource', vi.fn(function (_url: string) { return source }))
  const target: ClientModuleLoaderTarget = {
    mode: 'queue', pendingQueue: [], load: () => {}, create: () => { throw new Error('unused') },
  }
  const requested: string[] = []
  const modules = new ClientModuleSystem({
    manifest: parseBootManifest({ rev: '1', entries: [
      { id: owner, url: '/owner.js', rev: '1' }, { id: child, url: '/heavy.js', rev: '1', owner },
    ] }),
    registrationTarget: target, bootstrapModule: { id: 'modules', exports: {} }, staticModules: {},
    loadBundle: async (url) => {
      requested.push(url)
      if (url === '/heavy.js') {
        target.load({ id: child, factory: () => {
          const style = document.createElement('style')
          style.dataset.plugin = child
          style.dataset.pluginCss = `${child}/layer.css`
          document.head.appendChild(style)
          return { create: created }
        } })
        return
      }
      target.load({ id: owner, factory: () => ({ apply: (ctx: Context) => {
        mounted()
        let alive = true
        let active = false
        if (enabled) void modules.import(child).then(() => { if (alive) { created(); active = true } })
        ctx.effect(() => () => { alive = false; if (active) disposed() }, 'fixture controller')
      } }) })
    },
  })
  const ctx = new Context()
  ctx.provide('modules', modules)
  await ctx.plugin(Loader)
  ctx.loader.internal = modules as never
  await ctx.loader.create({ name: owner })
  await ctx.loader.await()
  await vi.waitFor(() => { expect(created).toHaveBeenCalledOnce() })
  expect(modules.loadCache.get(child)?.styles).toEqual([`${child}/layer.css`])
  await ctx.plugin({ inject: ['loader', 'modules'], apply })
  enabled = false
  source.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'rebuilt', id: child, rev: '2' }) }))
  await vi.waitFor(() => { expect(mounted).toHaveBeenCalledTimes(2) })
  expect(disposed).toHaveBeenCalledOnce()
  expect(requested).toEqual(['/owner.js', '/heavy.js', '/owner.js'])
  expect(modules.loadCache.has(child)).toBe(false)
  expect(document.querySelector(`style[data-plugin="${child}"]`)).toBeNull()
  expect([...ctx.loader.entries()].map(entry => entry.options.name)).toEqual([owner])
  await ctx.fiber.dispose()
  expect(disposed).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})
