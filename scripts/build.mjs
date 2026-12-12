/** Build the external plugin without packing or replacing the Harness application. */
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'lightningcss'

const root = fileURLToPath(new URL('..', import.meta.url))
const plugin = root
const require = createRequire(import.meta.url)
const { build } = require('esbuild')
const packageName = 'dsh-obsidian-prism'
const source = join(root, 'src/theme/client')
const assets = {}
// Preserve the released CSS identifiers when sources move out of the Harness workspace.
const styleId = path => relative(root, path).replaceAll('\\', '/').replace(/^src\/theme\//, 'packages/client/ui-prism/src/').replace(/^src\//, 'plugin/src/')
const optional = ['context-menu', 'inline-diff', 'omni', 'thought', 'suggester', 'wallpaper', 'omni-pane', 'periodic', 'periodic-2d', 'adaptation-focus', 'adaptation-performance', 'adaptation-context', 'adaptation-prompt', 'adaptation', 'mascot-codex', 'mascot-stage']
const output = resolve(root, 'lib')
if (relative(root, output) !== 'lib') throw new Error('Build output must remain within this plugin checkout')
await rm(output, { recursive: true, force: true })
await mkdir(join(plugin, 'lib'), { recursive: true })

function cssPlugin() {
  return {
    name: 'prism-css',
    setup(builder) {
      builder.onResolve({ filter: /\.css(?:\?inline)?$/ }, args => {
        const file = join(args.resolveDir, args.path.replace(/\?inline$/, ''))
        return { path: relative(root, file).replaceAll('\\', '/'), pluginData: { file }, namespace: args.path.endsWith('?inline') ? 'inline-css' : 'prism-css' }
      })
      builder.onLoad({ filter: /.*/, namespace: 'inline-css' }, async args => ({ contents: `export default ${JSON.stringify((await readFile(args.pluginData.file, 'utf8')))};`, loader: 'js' }))
      builder.onLoad({ filter: /.*/, namespace: 'prism-css' }, async args => {
        const file = args.pluginData.file
        const result = transform({ filename: styleId(file), code: await readFile(file), cssModules: file.endsWith('.module.css'), minify: true })
        const names = Object.fromEntries(Object.entries(result.exports ?? {}).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([key, value]) => [key, value.name]))
        return { contents: `__prismStyles.push([${JSON.stringify(styleId(file))},${JSON.stringify(result.code.toString())}]);export default ${JSON.stringify(names)};`, loader: 'js' }
      })
      builder.onResolve({ filter: /^prism:deferred-assets$/ }, () => ({ path: 'manifest', namespace: 'prism-manifest' }))
      builder.onLoad({ filter: /.*/, namespace: 'prism-manifest' }, () => ({ contents: `export default ${JSON.stringify(assets)};`, loader: 'js' }))
      builder.onResolve({ filter: /^@deepseek-ai\/dsh-client-runtime\/client$/ }, () => ({ path: '@deepseek-ai/dsh-client-store', external: true }))
    },
  }
}

const ensureStyles = `function __prismEnsureStyles(){for(const [id,css] of __prismStyles){if(!document.querySelector('style[data-prism-package-style='+JSON.stringify(id)+']')){const tag=document.createElement('style');tag.dataset.prismPackageStyle=id;tag.textContent=css;document.head.appendChild(tag)}}}`

async function clientBuild(entry, deferred) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, format: 'cjs', platform: 'browser', target: ['chrome120'], jsx: 'automatic', sourcemap: false,
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', '@deepseek-ai/dsh-client-store'],
    loader: { '.avif': 'dataurl', '.png': 'dataurl' },
    plugins: [cssPlugin()], define: { 'process.env.NODE_ENV': '"production"' }, minify: false, charset: 'utf8',
  })
  const body = result.outputFiles[0].text
  const base = `const __prismStyles=[];const require=__prismRequire;const module={exports:{}};const exports=module.exports;\n${body}\n${ensureStyles}\n`
  if (deferred) return `// SPDX-License-Identifier: GPL-3.0-only\nwindow.__ModuleLoader__.load({id:${JSON.stringify(packageName)},chunk:${JSON.stringify(`client.${deferred}.js`)},factory(__prismRequire){${base}\nconst output={...module.exports};for(const name of ['create','createHud','component']){const original=output[name];if(typeof original==='function')output[name]=function(...args){__prismEnsureStyles();return original(...args)}}return output}});\n`
  return `// SPDX-License-Identifier: GPL-3.0-only\nwindow.__ModuleLoader__.load({id:${JSON.stringify(packageName)},factory(__prismRequire){${base}\nconst original=module.exports.apply;return {...module.exports,apply(ctx,...args){ctx.effect(()=>{__prismEnsureStyles();return ()=>{for(const tag of document.querySelectorAll('style[data-prism-package-style]'))tag.remove()}},'Prism package styles');return original(ctx,...args)}}}});\n`
}

for (const name of optional) {
  const content = await clientBuild(join(source, `deferred/${name}.ts`), name)
  await writeFile(join(plugin, `lib/client.${name}.js`), content)
  assets[name] = `./client.${name}.js`
}
await writeFile(join(plugin, 'lib/client.js'), await clientBuild(join(root, 'src/client.tsx'), false))
await build({ entryPoints: [join(plugin, 'src/host.ts')], outfile: join(plugin, 'lib/index.js'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*', 'fflate'], sourcemap: false, charset: 'utf8' })
await copyFile(join(plugin, 'assets/icon.svg'), join(plugin, 'lib/icon.svg'))
console.log(`Built ${packageName}: one native plugin, ${optional.length} optional chunks, no Harness runtime or CLI.`)
