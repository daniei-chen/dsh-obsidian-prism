/** Build the external plugin without packing or replacing the Harness application. */
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'lightningcss'

const root = fileURLToPath(new URL('..', import.meta.url))
const plugin = join(root, 'plugin')
const require = createRequire(import.meta.url)
const { build } = createRequire(require.resolve('tsx/package.json'))('esbuild')
const packageName = 'dsh-obsidian-prism'
const source = join(root, 'packages/client/ui-prism/src/client')
const assets = {}
const optional = ['context-menu', 'inline-diff', 'omni', 'thought', 'suggester', 'wallpaper', 'omni-pane']
await rm(join(plugin, 'lib'), { recursive: true, force: true })
await mkdir(join(plugin, 'lib'), { recursive: true })

function cssPlugin() {
  return {
    name: 'prism-css',
    setup(builder) {
      builder.onResolve({ filter: /\.css(?:\?inline)?$/ }, args => ({ path: join(args.resolveDir, args.path.replace(/\?inline$/, '')), namespace: args.path.endsWith('?inline') ? 'inline-css' : 'prism-css' }))
      builder.onLoad({ filter: /.*/, namespace: 'inline-css' }, async args => ({ contents: `export default ${JSON.stringify((await readFile(args.path, 'utf8')))};`, loader: 'js' }))
      builder.onLoad({ filter: /.*/, namespace: 'prism-css' }, async args => {
        const result = transform({ filename: relative(root, args.path).replaceAll('\\', '/'), code: await readFile(args.path), cssModules: args.path.endsWith('.module.css'), minify: true })
        const names = Object.fromEntries(Object.entries(result.exports ?? {}).map(([key, value]) => [key, value.name]))
        return { contents: `__prismStyles.push([${JSON.stringify(relative(root, args.path).replaceAll('\\', '/'))},${JSON.stringify(result.code.toString())}]);export default ${JSON.stringify(names)};`, loader: 'js' }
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
    plugins: [cssPlugin()], define: { 'process.env.NODE_ENV': '"production"' }, minify: false,
  })
  const body = result.outputFiles[0].text
  const base = `const __prismStyles=[];const require=__prismRequire;const module={exports:{}};const exports=module.exports;\n${body}\n${ensureStyles}\n`
  if (deferred) return `// SPDX-License-Identifier: GPL-3.0-only\nwindow.__ModuleLoader__.load({id:${JSON.stringify(packageName)},chunk:${JSON.stringify(`client.${deferred}.js`)},factory(__prismRequire){${base}\nconst output={...module.exports};for(const name of ['create','component']){const original=output[name];if(typeof original==='function')output[name]=function(...args){__prismEnsureStyles();return original(...args)}}return output}});\n`
  return `// SPDX-License-Identifier: GPL-3.0-only\nwindow.__ModuleLoader__.load({id:${JSON.stringify(packageName)},factory(__prismRequire){${base}\nconst original=module.exports.apply;return {...module.exports,apply(ctx,...args){ctx.effect(()=>{__prismEnsureStyles();return ()=>{for(const tag of document.querySelectorAll('style[data-prism-package-style]'))tag.remove()}},'Prism package styles');return original(ctx,...args)}}}});\n`
}

for (const name of optional) {
  const content = await clientBuild(join(source, `deferred/${name}.ts`), name)
  await writeFile(join(plugin, `lib/client.${name}.js`), content)
  assets[name] = `./client.${name}.js`
}
await writeFile(join(plugin, 'lib/client.js'), await clientBuild(join(plugin, 'src/client.tsx'), false))
await build({ entryPoints: [join(plugin, 'src/host.ts')], outfile: join(plugin, 'lib/index.js'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*', 'fflate'], sourcemap: false })
for (const notice of ['LICENSE', 'NOTICE', 'NOTICE.upstream', 'THIRD_PARTY_NOTICES.md']) await copyFile(join(root, notice), join(plugin, notice))
await writeFile(join(plugin, 'lib/icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><rect width="64" height="48" rx="12" fill="#141418"/><path d="M9 25c3-9 15-12 24-7l7 6 8-3 7-7v12l-9 9H25L12 31z" fill="#669df6"/><path d="M14 28h24v6H24z" fill="#c9e3ff"/><circle cx="20" cy="24" r="2" fill="#0b0b0e"/><path d="m34 6 5 5-5 5-5-5z" fill="#b49aff"/></svg>\n')
console.log(`Built ${packageName}: one native plugin, seven optional chunks, no Harness runtime or CLI.`)
