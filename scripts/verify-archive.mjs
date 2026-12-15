/** Inspect the distributable itself, without executing its entry or extracting files. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { Script } from 'node:vm'

const chunks = ['adaptation', 'adaptation-focus', 'adaptation-performance', 'adaptation-context', 'adaptation-prompt', 'context-menu', 'inline-diff', 'mascot-codex', 'mascot-stage', 'omni', 'omni-pane', 'periodic', 'periodic-2d', 'suggester', 'thought', 'wallpaper']
const text = bytes => bytes.toString('utf8').replace(/\0.*$/s, '')

/** Reject truncated/nested/source-only packages before the native installer sees them. */
export function inspectPrismArchive(archive, version) {
  const tar = gunzipSync(archive, { maxOutputLength: 64 * 1024 * 1024 })
  const files = new Map()
  let offset = 0
  for (; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const sum = [...header].reduce((total, byte, index) => total + (index >= 148 && index < 156 ? 32 : byte), 0)
    assert.equal(Number.parseInt(text(header.subarray(148, 156)).trim(), 8), sum, 'Invalid tar header checksum')
    const prefix = text(header.subarray(345, 500))
    const name = `${prefix ? `${prefix}/` : ''}${text(header.subarray(0, 100))}`
    const size = Number.parseInt(text(header.subarray(124, 136)).trim(), 8)
    assert.ok(Number.isSafeInteger(size) && size >= 0, 'Invalid tar member size')
    assert.ok(offset + 512 + size <= tar.length, `${name}: truncated archive`)
    assert.match(name, /^package\//, 'Expected the standard npm package/ root')
    assert.ok(!name.includes('\\') && !name.split('/').some(part => part === '.' || part === '..'), `${name}: invalid archive path`)
    const kind = header[156]
    assert.ok(kind === 0 || kind === 48 || kind === 53, `${name}: links and special members are not allowed`)
    if (kind !== 53) {
      assert.ok(!files.has(name), `${name}: duplicate archive member`)
      files.set(name, tar.subarray(offset + 512, offset + 512 + size))
    }
    offset += 512 + Math.ceil(size / 512) * 512
  }
  assert.ok(offset + 1024 <= tar.length && tar.subarray(offset).every(byte => byte === 0), 'Missing tar end marker or trailing payload')
  const required = ['package.json', 'cordis.patch.yml', 'lib/index.js', 'lib/client.js', 'lib/icon.svg',
    ...chunks.map(chunk => `lib/client.${chunk}.js`), 'locale/en.json', 'locale/zh.json',
    'README.md', 'README.zh.md', 'LICENSE', 'LICENSE.harness', 'NOTICE', 'NOTICE.upstream', 'THIRD_PARTY_NOTICES.md']
  for (const name of required) assert.ok(files.get(`package/${name}`)?.length, `${name}: missing or empty; install the .tgz, not an incomplete extracted directory`)
  assert.deepEqual([...files.keys()].sort(), required.map(name => `package/${name}`).sort(), 'Unexpected files in the published package')
  const manifest = JSON.parse(files.get('package/package.json').toString('utf8'))
  assert.equal(manifest.name, 'dsh-obsidian-prism')
  if (version) assert.equal(manifest.version, version)
  assert.equal(manifest.main, 'lib/index.js')
  assert.equal(manifest.exports['.'], './lib/index.js')
  assert.equal(manifest.exports['./client'], './lib/client.js')
  assert.equal(manifest.icon, 'lib/icon.svg')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(Object.values(manifest.dependencies ?? {}).some(value => /^(?:file:|link:|workspace:)/.test(value)), false, 'Production dependencies must not point to a development machine')
  for (const locale of ['en', 'zh']) assert.ok(Object.keys(JSON.parse(files.get(`package/locale/${locale}.json`).toString('utf8'))).length)
  for (const name of ['client.js', ...chunks.map(chunk => `client.${chunk}.js`)]) {
    const registrations = []
    new Script(files.get(`package/lib/${name}`).toString('utf8'), { filename: name }).runInNewContext({
      window: { __ModuleLoader__: { load: entry => registrations.push(entry) } },
    })
    assert.equal(registrations.length, 1, `${name}: expected one native client factory`)
    assert.equal(registrations[0].id, manifest.name)
    assert.equal(typeof registrations[0].factory, 'function')
    if (name !== 'client.js') assert.equal(registrations[0].chunk, name)
  }
  return { manifest, files }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const archive = resolve(process.argv[2] ?? `${source.name}-${source.version}.tgz`)
  const result = inspectPrismArchive(await readFile(archive), source.version)
  assert.ok(source.dsh?.engines?.dsh, 'Missing Harness engine range in package.json')
  assert.equal(result.manifest.dsh?.engines?.dsh, source.dsh.engines.dsh, 'Archive must support the same Harness releases as the source manifest')
  console.log(`Verified archive ${result.manifest.name}@${result.manifest.version}: ${result.files.size} files, host/client entries, ${chunks.length} deferred chunks, locales and notices.`)
}
