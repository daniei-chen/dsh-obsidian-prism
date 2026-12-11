import { describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Script, createContext } from 'node:vm'

describe('standalone deferred wallpaper chunk', () => {
  it('initializes with its optical dependencies bundled and never requests source-only files from the native loader', async () => {
    const output = await build({
      entryPoints: ['src/theme/client/deferred/wallpaper.ts'], bundle: true,
      format: 'cjs', platform: 'browser', write: false, target: 'chrome120',
      loader: { '.css': 'empty', '.avif': 'dataurl', '.png': 'dataurl' },
    })
    const requested: string[] = []
    const module = { exports: {} as Record<string, unknown> }
    const context = createContext({ module, exports: module.exports,
      require: (id: string) => { requested.push(id); throw new Error(`Unbundled native dependency: ${id}`) },
    })
    new Script(output.outputFiles[0].text).runInContext(context)
    expect(requested).toEqual([])
    expect(module.exports.create).toBeTypeOf('function')
    expect(module.exports.createHud).toBeTypeOf('function')
  })

  it('bundles the generated beta.10 upstream stylesheet into the deferred chunk', async () => {
    const output = await build({
      entryPoints: ['src/theme/client/deferred/wallpaper.ts'], bundle: true,
      format: 'cjs', platform: 'browser', write: false, target: 'chrome120',
      loader: { '.avif': 'dataurl', '.png': 'dataurl' },
      plugins: [{
        name: 'assert-css-bundle',
        setup(build) {
          build.onResolve({ filter: /\.css$/ }, args => ({
            path: args.path.startsWith('.') ? `${args.resolveDir}/${args.path}` : args.path,
            namespace: 'assert-css-bundle',
          }))
          build.onLoad({ filter: /.*/, namespace: 'assert-css-bundle' }, args => ({
            contents: `globalThis.__prismUpstreamCss=${JSON.stringify(readFileSync(args.path, 'utf8'))};`,
            loader: 'js',
          }))
        },
      }],
    })
    const source = output.outputFiles[0].text
    expect(source).toContain('data-ag-wp-live')
    expect(source).toContain('data-ag-prism-wp-stage')
    expect(source).toContain('data-ag-prism-wp-scene')
    expect(source).toContain('data-ag-prism-native')
    expect(source).toContain('safe-area-inset-top')
    for (const [mime, digest] of [
      ['avif', '0f5fbf81e8de8e4917177ee144c784ac9c6e8ee1a602a8521a9edcc287154359'],
      ['png', '9dfb5fc253b76378190f5f0c9442991237cf8ec573ba120cff9048d528d3da34'],
    ]) {
      const assets = [...source.matchAll(new RegExp(`data:image/${mime};base64,([A-Za-z0-9+/=]+)`, 'g'))]
      expect(assets.map(([, data]) => createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex'))).toContain(digest)
    }
  })
})
