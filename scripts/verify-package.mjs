/** Verify the standalone source layout, documentation, and native factory payload. */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
const pkg = JSON.parse(read('package.json'))
assert.equal(pkg.name, 'dsh-obsidian-prism')
assert.equal(pkg.version, read('src/theme/shared/prism-release.ts').match(/PRISM_RELEASE = 'v([^']+)'/)[1])
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
assert.equal(pkg.main, 'lib/index.js')
assert.equal(pkg.icon, 'lib/icon.svg')
assert.equal(pkg.repository.directory, undefined)
assert.equal(Object.values({ ...pkg.dependencies, ...pkg.devDependencies }).some(value => value.startsWith('workspace:')), false)
for (const obsolete of ['packages', 'apps', 'vendor', 'python', 'native', 'website', 'examples', 'plugin', '.gitlab-ci.yml']) {
  assert.equal(existsSync(join(root, obsolete)), false, `${obsolete} is outside the standalone plugin`)
}

const expected = ['index.js', 'client.js', 'icon.svg', ...['context-menu', 'inline-diff', 'omni', 'thought', 'suggester', 'wallpaper', 'omni-pane', 'periodic', 'periodic-2d', 'adaptation', 'adaptation-focus', 'adaptation-performance', 'adaptation-context', 'adaptation-prompt', 'mascot-codex', 'mascot-stage'].map(name => `client.${name}.js`)]
assert.deepEqual(readdirSync(join(root, 'lib')).sort(), expected.sort())
for (const name of expected.filter(name => name.endsWith('.js'))) {
  const content = read(`lib/${name}`)
  assert.doesNotMatch(content, /(?:prism-css|inline-css):(?:[a-z]:[\\/]|\/)/i, `${name}: virtual CSS path must be relative`)
  for (const localRoot of [root, root.replaceAll('\\', '/'), root.replaceAll('\\', '\\\\')]) {
    assert.ok(!content.includes(localRoot), `${name}: build workspace path leaked`)
  }
}
for (const name of expected.filter(name => name.startsWith('client.'))) {
  const registrations = []
  new Script(read(`lib/${name}`), { filename: name }).runInNewContext({ window: { __ModuleLoader__: { load: entry => registrations.push(entry) } } })
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].id, pkg.name)
  assert.equal(typeof registrations[0].factory, 'function')
  if (name !== 'client.js') assert.equal(registrations[0].chunk, name)
}
const host = await import(new URL('../lib/index.js', import.meta.url))
assert.equal(typeof host.apply, 'function')
assert.ok(host.Config)
assert.match(read('LICENSE'), /GNU GENERAL PUBLIC LICENSE/)
assert.match(read('NOTICE'), /RMvdesi/)
assert.match(read('NOTICE.upstream'), /Obsidian Prism/)

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? files(path) : [path]
  })
}
const docs = [join(root, 'README.md'), join(root, 'README.zh.md'), ...files(join(root, 'docs')).filter(path => path.endsWith('.md'))]
for (const file of docs) {
  const content = readFileSync(file, 'utf8')
  // Version-pinned README images are distributed through the tag, not inside the tarball.
  // Check their source now so a missing screenshot cannot ship as a broken remote image.
  for (const match of content.matchAll(/https:\/\/raw\.githubusercontent\.com\/daniei-chen\/dsh-obsidian-prism\/v[\d.]+\/([^\s"<>\)]+)/g)) {
    const image = resolve(root, decodeURIComponent(match[1]))
    assert.equal(relative(root, image).startsWith('..'), false)
    assert.ok(existsSync(image), `${file}: missing tagged image ${match[1]}`)
  }
  for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0]
    if (!target || /^[a-z]+:/i.test(target)) continue
    const local = resolve(file, '..', target)
    assert.equal(relative(root, local).startsWith('..'), false, `${file}: link leaves repository`)
    assert.ok(existsSync(local), `${file}: missing ${target}`)
  }
}
console.log(`Verified standalone plugin layout, ${expected.filter(name => name.startsWith('client.')).length} client factories, host entry, notices, and documentation links.`)
