// Inventory the pinned upstream tree without executing any upstream modules.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ledger = JSON.parse(readFileSync(new URL('../docs/upstream-channels.json', import.meta.url), 'utf8'))
const { commit, fixtureRoot } = ledger.upstream
const fixture = process.argv[2] ?? fileURLToPath(new URL(`../${fixtureRoot}/`, import.meta.url))
const treeEntries = execFileSync('git', ['-C', fixture, 'ls-tree', '-r', '-l', '-z', commit], {
  encoding: 'utf8',
}).split('\0').filter(Boolean)
const tracked = new Map(treeEntries.map(entry => {
  const tab = entry.indexOf('\t')
  assert.ok(tab > 0, 'Git tree entry must contain a path')
  const [mode, type, object, size] = entry.slice(0, tab).trim().split(/\s+/)
  assert.match(object, /^[a-f0-9]{40}$/)
  const file = entry.slice(tab + 1)
  return [file, { mode, type, object, bytes: size === '-' ? null : Number(size) }]
}))
const references = new Map()

function reference(file, entry) {
  assert.ok(tracked.has(file), `Ledger path missing at ${commit}: ${file}`)
  const entries = references.get(file) ?? []
  entries.push(entry)
  references.set(file, entries)
}

function requirementReferences(scope, requirement) {
  const { id, status, behavior, nativeFiles, evidence, limitation } = requirement
  for (const file of requirement.upstreamFiles) {
    reference(file, { ...scope, role: 'requirement', id, status, behavior, nativeFiles, evidence, limitation })
  }
}

for (const channel of ledger.channels) {
  const index = { channel: channel.id }
  reference(channel.builder, { ...index, role: 'builder' })
  for (const file of channel.upstreamFiles) reference(file, { ...index, role: 'declared' })
  for (const file of channel.supportFiles) reference(file, { ...index, role: 'support' })
  for (const requirement of channel.requirements) {
    requirementReferences(index, requirement)
  }
}
for (const requirement of ledger.baseRuntime ?? []) {
  requirementReferences({ scope: 'base-runtime' }, requirement)
}

const counts = { 'requirement-reference': 0, 'inventory-reference': 0, 'no-channel-reference': 0 }
const withoutReferencesByArea = {}
const files = [...tracked].map(([file, upstreamObject]) => {
  const entries = references.get(file) ?? []
  const group = entries.some(entry => entry.role === 'requirement') ? 'requirement-reference'
    : entries.length ? 'inventory-reference' : 'no-channel-reference'
  counts[group]++
  if (group === 'no-channel-reference') {
    const parts = file.split('/')
    const area = parts.length === 1 ? '.' : parts.slice(0, ['src', 'vendor'].includes(parts[0]) ? 2 : 1).join('/')
    withoutReferencesByArea[area] = (withoutReferencesByArea[area] ?? 0) + 1
  }
  return { file, ...upstreamObject, group, references: entries }
})

console.log(JSON.stringify({
  commit, trackedFiles: tracked.size, counts, withoutReferencesByArea,
  scope: 'All tracked paths at the pinned commit, including tests, documentation and build tooling. References point to bounded channel and base runtime requirements. Unreferenced paths need separate review before deciding whether a port applies.',
  files,
}, null, 2))
