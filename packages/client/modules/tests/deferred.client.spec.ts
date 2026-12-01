/** Deferred factories use the production registry, HTTP route and native module table. */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import type { WebRoute, WebServer } from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClientModuleRegistry } from '../src/index.ts'
import { ClientModuleSystem, parseBootManifest, type ClientModuleLoaderTarget, type WebBootEntry } from '../src/client/index.ts'

const OWNER = '@fixture/deferred'
const child = (name: string): string => `${OWNER}/deferred/${name}`
const roots: string[] = []
const servers: Server[] = []
const contexts: Context[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) {
    if (!root.startsWith(join(realpathSync(tmpdir()), 'dsh-deferred-'))) throw new Error('Unexpected fixture cleanup path')
    rmSync(root, { recursive: true, force: true })
  }
})

function fixture(deferred: unknown = ['alpha', 'beta']) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-deferred-')))
  roots.push(root)
  const pkg = join(root, 'node_modules', '@fixture', 'deferred')
  mkdirSync(join(pkg, 'lib'), { recursive: true })
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({
    name: OWNER, exports: { './client': './lib/client.js', './package.json': './package.json' },
    dsh: { client: { platform: 'web', deferred } },
  }))
  const writeBundle = (id: string, path: string, marker: string): void => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `window.__ModuleLoader__.load({id:${JSON.stringify(id)},factory:()=>{window.executed.push(${JSON.stringify(id)});return {marker:${JSON.stringify(marker)}}}});`)
    writeFileSync(`${path}.map`, JSON.stringify({ version: 3, sources: [`${marker}.ts`] }))
  }
  const pathFor = (name: string): string => join(pkg, 'lib', 'deferred', name, 'client.js')
  writeBundle(OWNER, join(pkg, 'lib', 'client.js'), 'owner')
  for (const name of ['alpha', 'beta']) writeBundle(child(name), pathFor(name), name)
  const entries = [{ options: { name: OWNER }, fiber: {}, disabled: false }]
  const ctx = new Context()
  contexts.push(ctx)
  ctx.baseUrl = pathToFileURL(root).href + '/'
  ctx.provide('loader', { *entries() { yield* entries } })
  let route: WebRoute | undefined
  ctx.provide('webServer', {
    register: (candidate: WebRoute) => { route = candidate; return () => {} },
  } as WebServer)
  const registry = new ClientModuleRegistry(ctx)
  const handler = route!.handler
  const serve = async (): Promise<string> => {
    const server = createServer((req, res) => { void handler(req, res) })
    servers.push(server)
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('Missing fixture port')
    return `http://127.0.0.1:${address.port}`
  }
  return { ctx, registry, entries, serve, pathFor, writeBundle }
}

describe('native deferred companion resources', () => {
  it.each(['import', 'prefetch'] as const)('drains and rejects a retired %s before a new owner epoch can register its replacement', async (operation) => {
    const f = fixture(['alpha'])
    const base = await f.serve()
    let releaseOld!: () => void
    const oldGate = new Promise<void>((resolve) => { releaseOld = resolve })
    let oldDownloaded = false
    const requested: string[] = []
    const executed: string[] = []
    const target: ClientModuleLoaderTarget = {
      mode: 'queue', pendingQueue: [], load: () => {}, create: () => { throw new Error('unused') },
    }
    const loader = new ClientModuleSystem({
      manifest: parseBootManifest(f.registry.graph()), registrationTarget: target,
      bootstrapModule: { id: 'modules', exports: {} }, staticModules: {},
      loadBundle: async (url) => {
        requested.push(url)
        const code = await (await fetch(base + url)).text()
        if (requested.length === 1) { oldDownloaded = true; await oldGate }
        runInNewContext(code, { window: { __ModuleLoader__: target, executed } })
      },
    })
    const retired = expect(loader[operation](child('alpha'))).rejects.toThrow(/invalidated during bundle arrival/)
    await vi.waitFor(() => { expect(oldDownloaded).toBe(true) })
    loader.invalidate(OWNER)
    f.writeBundle(child('alpha'), f.pathFor('alpha'), 'new epoch')
    const current = loader.import(child('alpha'))
    await Promise.resolve()
    expect(requested).toHaveLength(1)
    releaseOld()
    await retired
    expect(await current).toMatchObject({ marker: 'new epoch' })
    expect(requested).toHaveLength(2)
    expect(executed).toEqual([child('alpha')])
    expect(loader.loadCache.get(child('alpha'))?.exports).toMatchObject({ marker: 'new epoch' })
    expect(await loader.import(child('alpha'))).toBe(await current)
  })

  it('downloads only the owner at boot, deduplicates requested companions and invalidates them with their owner', async () => {
    const { registry, serve } = fixture()
    const base = await serve()
    const manifest = parseBootManifest(registry.graph())
    expect(manifest.plugins.map(row => row.id)).toEqual([OWNER])
    expect(manifest.modules.map(row => row.id)).toEqual([OWNER, child('alpha'), child('beta')])
    const requested: string[] = []
    const executed: string[] = []
    const target: ClientModuleLoaderTarget = {
      mode: 'queue', pendingQueue: [], load: () => {}, create: () => { throw new Error('unused bootstrap') },
    }
    const loader = new ClientModuleSystem({
      manifest, registrationTarget: target, staticModules: {}, bootstrapModule: { id: 'modules', exports: {} },
      loadBundle: async (url) => {
        requested.push(url)
        const response = await fetch(base + url)
        expect(response.status).toBe(200)
        runInNewContext(await response.text(), { window: { __ModuleLoader__: target, executed } })
      },
    })
    for (const row of manifest.plugins) await loader.import(row.id)
    expect(requested).toHaveLength(1)
    expect(executed).toEqual([OWNER])
    const [first, second] = await Promise.all([loader.import(child('alpha')), loader.import(`${child('alpha')}/client`)])
    expect(first).toBe(second)
    expect(first).toMatchObject({ marker: 'alpha' })
    expect(requested).toHaveLength(2)
    expect(executed).toEqual([OWNER, child('alpha')])
    await loader.prefetch(child('beta'))
    expect(executed).not.toContain(child('beta'))
    await loader.import(child('beta'))
    loader.invalidate(OWNER)
    expect(loader.loadCache.has(child('alpha'))).toBe(false)
    expect(loader.loadCache.has(child('beta'))).toBe(false)
    await loader.import(OWNER)
    expect(requested).toHaveLength(4)
    expect(await loader.import(child('alpha'))).not.toBe(first)
    expect(requested).toHaveLength(5)
  })

  it('serves only declared live resources, source maps and HEAD, and hashes companion rebuilds independently', async () => {
    const f = fixture(['alpha'])
    const base = await f.serve()
    const before = f.registry.graph()
    const originalOwner = before.entries.find(row => row.id === OWNER)!.rev
    const notices: string[] = []
    f.registry.onRebuilt((id) => { notices.push(id) })
    f.writeBundle(child('alpha'), f.pathFor('alpha'), 'updated')
    const rev = f.registry.rebuilt(child('alpha'))
    expect(rev).not.toBe(before.entries.find(row => row.id === child('alpha'))!.rev)
    expect(f.registry.graph().rev).not.toBe(before.rev)
    expect(f.registry.graph().entries.find(row => row.id === OWNER)!.rev).toBe(originalOwner)
    expect(notices).toEqual([child('alpha')])
    const url = `${base}/plugins/${child('alpha')}/client.js`
    expect((await fetch(url)).status).toBe(200)
    const head = await fetch(url, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    expect((await fetch(url, { method: 'POST' })).status).toBe(405)
    const map = await fetch(`${url}.map`)
    expect(map.headers.get('content-type')).toContain('application/json')
    expect(map.headers.get('cache-control')).toBe('no-cache')
    expect(await map.json()).toMatchObject({ sources: ['updated.ts'] })
    for (const path of [child('beta'), `${OWNER}/deferred/unknown`, `${OWNER}/deferred/%2e%2e%2falpha`]) {
      expect((await fetch(`${base}/plugins/${path}/client.js`)).status).toBe(404)
    }
    f.entries.length = 0
    f.ctx.emit('internal/plugin', { entry: { options: { name: OWNER } } } as never)
    await Promise.resolve()
    expect(f.registry.graph().entries).toEqual([])
    expect(f.registry.clientPath(child('alpha'))).toBeUndefined()
    expect((await fetch(url)).status).toBe(404)
  })

  it.each([true, 'alpha', ['alpha', 'alpha'], ['../alpha'], ['a/b'], ['client'], ['%2e%2e']])(
    'rejects malformed or path-bearing deferred declarations %j', (names) => {
      expect(() => fixture(names)).toThrow(/deferred/)
    },
  )

  it('rejects missing built companions instead of publishing unusable graph rows', () => {
    expect(() => fixture(['missing'])).toThrow(/client bundles not found/)
  })

  it.each([
    { owner: 'unknown' }, { owner: 3 }, { owner: `${OWNER}/deferred/alpha` },
    { immediately: true }, { inject: ['sessions'] }, { id: `${OWNER}/deferred/../escape` },
  ])('rejects invalid owner and plugin semantics at the boot wire %j', (changes) => {
    const owner: WebBootEntry = { id: OWNER, url: '/owner.js', rev: '1' }
    const companion = { id: child('alpha'), url: '/alpha.js', rev: '2', owner: OWNER, ...changes }
    expect(() => parseBootManifest({ rev: 'graph', entries: [owner, companion] })).toThrow(/deferred/)
  })
})
