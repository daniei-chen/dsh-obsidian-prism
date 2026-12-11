import { describe, expect, it } from 'vitest'
import { gzipSync } from 'node:zlib'
import { inspectPrismArchive } from '../scripts/verify-archive.mjs'

function archive(change: (files: Map<string, string>) => void = () => {}) {
  const chunks = ['adaptation', 'adaptation-focus', 'adaptation-performance', 'adaptation-context', 'adaptation-prompt', 'context-menu', 'inline-diff', 'mascot-codex', 'mascot-stage', 'omni', 'omni-pane', 'periodic', 'periodic-2d', 'suggester', 'thought', 'wallpaper']
  const manifest = { name: 'dsh-obsidian-prism', version: '0.0.9', main: 'lib/index.js', icon: 'lib/icon.svg',
    exports: { '.': './lib/index.js', './client': './lib/client.js' }, dsh: { bundle: { patch: './cordis.patch.yml' } } }
  const files = new Map(['package.json', 'cordis.patch.yml', 'lib/index.js', 'lib/icon.svg', 'README.md', 'README.zh.md',
    'LICENSE', 'LICENSE.harness', 'NOTICE', 'NOTICE.upstream', 'THIRD_PARTY_NOTICES.md'].map(name => [`package/${name}`, 'fixture']))
  files.set('package/package.json', JSON.stringify(manifest))
  for (const locale of ['en', 'zh']) files.set(`package/locale/${locale}.json`, '{"name":"Prism"}')
  for (const name of ['client.js', ...chunks.map(chunk => `client.${chunk}.js`)]) {
    files.set(`package/lib/${name}`, `window.__ModuleLoader__.load({id:"dsh-obsidian-prism",chunk:${JSON.stringify(name)},factory(){}})`)
  }
  change(files)
  const entries = [...files].flatMap(([name, source]) => {
    const body = Buffer.from(source)
    const header = Buffer.alloc(512)
    header.write(name)
    header.write(body.length.toString(8).padStart(11, '0') + '\0', 124)
    header.fill(32, 148, 156); header[156] = 48
    const checksum = header.reduce((total, byte) => total + byte, 0)
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
    return [header, body, Buffer.alloc((512 - body.length % 512) % 512)]
  })
  return gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))
}

describe('published npm archive integrity', () => {
  it('accepts a complete single-root package without extracting or executing its factory', () => {
    const result = inspectPrismArchive(archive(), '0.0.9')
    expect(result.files.size).toBe(30)
    expect(result.manifest.version).toBe('0.0.9')
  })
  it.each(['lib/index.js', 'locale/zh.json', 'lib/client.adaptation.js'])('rejects the shipped missing-file failure for %s', file => {
    expect(() => inspectPrismArchive(archive(files => files.delete(`package/${file}`)), '0.0.9')).toThrow(`${file}: missing or empty`)
  })
  it('rejects a nested package/package root and development-machine dependencies', () => {
    expect(() => inspectPrismArchive(archive(files => { for (const [name, text] of [...files]) { files.delete(name); files.set(`package/${name}`, text) } }))).toThrow('missing or empty')
    expect(() => inspectPrismArchive(archive(files => {
      const manifest = JSON.parse(files.get('package/package.json')!)
      manifest.dependencies = { other: 'link:C:/Desktop/temporary-install' }
      files.set('package/package.json', JSON.stringify(manifest))
    }))).toThrow('development machine')
  })
  it('rejects truncated gzip payloads, invalid paths and mismatching versions', () => {
    expect(() => inspectPrismArchive(archive().subarray(0, -10))).toThrow()
    expect(() => inspectPrismArchive(archive(files => files.set('package/../escape.js', 'unsafe')))).toThrow('invalid archive path')
    expect(() => inspectPrismArchive(archive(), '0.0.10')).toThrow()
  })
})
