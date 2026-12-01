/** Production Prism factories built in isolation, fetched over HTTP and registered by the native loader. */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import { build } from 'tsdown'
import { expect, it, vi } from 'vitest'
import { clientBundle } from '../packages/client/tsdown.client.ts'
import { ClientModuleSystem, parseBootManifest, type ClientModuleLoaderTarget } from '../packages/client/modules/src/client/index.ts'
import { readClientBuildRecord, writeClientBuildRecord } from './client-build-environment.ts'

const OWNER = '@deepseek-ai/dsh-client-ui-prism'
const root = fileURLToPath(new URL('..', import.meta.url))
const packageRoot = join(root, 'packages/client/ui-prism')
const require = createRequire(new URL('../packages/client/ui-prism/package.json', import.meta.url))
const heavy = [
  'context-menu-btw.ts', 'inline-diff-client.ts', 'omni-client.ts', 'thought-translator.ts',
  'prompt-suggester.ts', 'wallpaper-controller.ts', 'OmniSidePane.tsx', 'PeriodicModelPicker.tsx', 'periodic-picker-gl.ts',
]

it('publishes independent native factories and leaves every disabled heavy implementation out of the main download', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-deferred-bundle-'))
  const artifactPackageRoot = join(temp, 'packages/client/ui-prism')
  const dom = new JSDOM()
  const document = dom.window.document
  vi.stubGlobal('document', document)
  const manifest = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')) as {
    dsh: { client: { deferred: string[] } }
    files: string[]
  }
  const configs = clientBundle(OWNER, ['lib/types/index.js'], { deferred: true })({ env: {} })
    .filter(config => config.platform === 'browser')
  const files = new Map<string, string>()
  try {
    for (const config of configs) {
      const output = resolve(artifactPackageRoot, config.outDir!)
      await build({ ...config, cwd: packageRoot, config: false, outDir: output, report: false, logLevel: 'silent' })
      const names = await readdir(output)
      expect(names.sort()).toEqual(['client.js', 'client.js.map'])
      const moduleId = config.name!.slice(0, -'/client'.length)
      files.set(`/plugins/${moduleId}/client.js`, join(output, 'client.js'))
    }
    const record = writeClientBuildRecord(temp, {})
    expect(record.artifacts.fileCount).toBe(2 * configs.length)
    expect(readClientBuildRecord(temp)).toEqual(record)
    const mainMap = JSON.parse(await readFile(join(artifactPackageRoot, 'lib/client.js.map'), 'utf8')) as { sources: string[] }
    for (const name of heavy) expect(mainMap.sources.some(source => source.endsWith(`/${name}`)), name).toBe(false)
    expect(manifest.files).toContain('lib/deferred/*/client.js')
    const rows = [...files.keys()].map(url => ({
      id: url.slice('/plugins/'.length, -'/client.js'.length), url, rev: 'test',
      ...(url.includes('/deferred/') ? { owner: OWNER } : {}),
    }))
    const server = createServer((req, res) => {
      const path = files.get(req.url ?? '')
      if (path === undefined) { res.writeHead(404); res.end(); return }
      void readFile(path).then((bytes) => { res.setHeader('content-type', 'text/javascript'); res.end(bytes) })
    })
    await new Promise<void>((yes) => { server.listen(0, '127.0.0.1', yes) })
    try {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('Missing fixture address')
      const base = `http://127.0.0.1:${address.port}`
      const requests: string[] = []
      const target: ClientModuleLoaderTarget = {
        mode: 'queue', pendingQueue: [], load: () => {}, create: () => { throw new Error('unused') },
      }
      const loader = new ClientModuleSystem({
        manifest: parseBootManifest({ rev: 'test', entries: rows }), registrationTarget: target,
        bootstrapModule: { id: 'modules', exports: {} },
        staticModules: {
          react: require('react') as unknown,
          'react-dom': require('react-dom') as unknown,
          'react/jsx-runtime': require('react/jsx-runtime') as unknown,
        },
        loadBundle: async (url) => {
          requests.push(url)
          const response = await fetch(base + url)
          expect(response.status).toBe(200)
          runInNewContext(await response.text(), { window: { __ModuleLoader__: target }, document, console })
        },
      })
      await loader.prefetch(OWNER)
      expect(requests).toEqual([`/plugins/${OWNER}/client.js`])
      expect(loader.manifest.plugins.map(row => row.id)).toEqual([OWNER])
      for (const name of manifest.dsh.client.deferred) {
        const id = `${OWNER}/deferred/${name}`
        const exported = await loader.import(id) as Record<string, unknown>
        expect(typeof (exported.create ?? exported.component), id).toBe('function')
        const map = JSON.parse(await readFile(join(artifactPackageRoot, `lib/deferred/${name}/client.js.map`), 'utf8')) as { sources: string[] }
        const firstParty = map.sources.filter(source => source.includes('packages/'))
        expect(firstParty.length).toBeGreaterThan(0)
        for (const source of firstParty) expect(new URL(source, `${base}/plugins/${id}/client.js.map`).pathname).toMatch(/^\/packages\//)
      }
      expect(requests).toHaveLength(1 + manifest.dsh.client.deferred.length)
      for (const name of ['omni-pane', 'periodic-picker']) {
        const id = `${OWNER}/deferred/${name}`
        const styles = [...document.querySelectorAll(`style[data-plugin="${id}"]`)]
        expect(styles.length).toBeGreaterThan(0)
        expect(loader.loadCache.get(id)?.styles).toEqual(styles.map(style => style.getAttribute('data-plugin-css') ?? id))
      }
    } finally {
      await new Promise<void>((yes) => { server.close(() => { yes() }) })
    }
    for (const extension of ['js', 'js.map']) {
      const path = join(artifactPackageRoot, `lib/deferred/thought/client.${extension}`)
      const original = await readFile(path, 'utf8')
      await writeFile(path, original + '\n')
      expect(() => readClientBuildRecord(temp)).toThrow(/client artifacts differ/)
      await writeFile(path, original)
      expect(readClientBuildRecord(temp)).toEqual(record)
    }
  } finally {
    vi.unstubAllGlobals()
    dom.window.close()
    if (!resolve(temp).startsWith(resolve(tmpdir(), 'dsh-deferred-bundle-'))) throw new Error('Unexpected fixture cleanup path')
    await rm(temp, { recursive: true, force: true })
  }
}, 60_000)
