#!/usr/bin/env node
/**
 * Assemble the publishable plugin directory from the built client artifacts.
 *
 * `plugin/lib` is what npm publishes, but it is not a build output: the client half is
 * built under `packages/client/ui-prism/lib`. Copying by hand is how the deferred
 * factories went missing — the engine loader asks for `<owner>/deferred/<name>`, and
 * without `lib/deferred/<name>/client.js` every optional engine fails to activate and
 * swallows the error.
 *
 * Sourcemaps are deliberately not copied: they are development artifacts and would
 * roughly triple the published tarball.
 *
 * Run: node scripts/assemble-plugin.mjs
 */
import { cp, mkdir, rm, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const source = join(root, 'packages', 'client', 'ui-prism', 'lib')
const target = join(root, 'plugin', 'lib')

/** Files a published plugin needs from the built client package. */
const PLAIN_FILES = ['client.js', 'index.js', 'invariant.js']

/** Directories copied wholesale when present. */
const TREES = ['deferred', 'assets']

const exists = async (path) => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

if (!await exists(source)) {
  console.error(`assemble-plugin: build the client first, ${source} does not exist`)
  process.exit(1)
}

await mkdir(target, { recursive: true })

for (const name of PLAIN_FILES) {
  const from = join(source, name)
  if (!await exists(from)) {
    console.error(`assemble-plugin: missing ${from}`)
    process.exit(1)
  }
  await cp(from, join(target, name))
}

for (const tree of TREES) {
  const from = join(source, tree)
  if (!await exists(from)) continue
  const to = join(target, tree)
  await rm(to, { recursive: true, force: true })
  await cp(from, to, {
    recursive: true,
    filter: (path) => !path.endsWith('.map'),
  })
}

const deferred = await exists(join(target, 'deferred'))
  ? (await readdir(join(target, 'deferred'), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : []

if (deferred.length === 0) {
  console.error('assemble-plugin: no deferred factories were copied; optional engines would stay dead')
  process.exit(1)
}

console.log(JSON.stringify({ target, deferred }, null, 2))
