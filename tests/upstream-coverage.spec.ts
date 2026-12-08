import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import ledger from '../docs/upstream-coverage.json'
import baseline from './fixtures/upstream-config-beta5.json'

describe('pinned upstream adaptation ledger', () => {
  it('classifies every pinned upstream key exactly once without hiding unresolved work', () => {
    const keys = ledger.groups.flatMap(group => group.keys)
    expect(Object.keys(baseline)).toHaveLength(81)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.sort()).toEqual(Object.keys(baseline).sort())
    expect(ledger.completeParity).toBe(false)
    const partialKeys = ledger.groups.filter(group => group.status === 'partial').flatMap(group => group.keys)
    expect([...ledger.audit.unresolvedPortableKeys].sort()).toEqual(partialKeys.sort())
    expect(ledger.groups.filter(group => group.status === 'host-specific').flatMap(group => group.keys)).toHaveLength(4)
    expect(ledger.audit.reviewedVersion).toBe('1.0.9-beta.10')
    expect(ledger.groups.every(group => ['adapted', 'partial', 'native-owned', 'host-specific', 'metadata'].includes(group.status))).toBe(true)
    for (const group of ledger.groups) {
      expect(group.note.length).toBeGreaterThan(25)
      if (['adapted', 'partial', 'native-owned', 'metadata'].includes(group.status)) {
        expect(group.implementation.length).toBeGreaterThan(0)
        expect(group.evidence.length).toBeGreaterThan(0)
      }
      if (group.status === 'partial') {
        expect('missing' in group && group.missing.length > 0).toBe(true)
      }
      for (const file of [...group.implementation, ...group.evidence]) {
        const target = path.resolve(file)
        expect(path.relative(process.cwd(), target).startsWith('..')).toBe(false)
        expect(fs.existsSync(target), file).toBe(true)
      }
    }
  })
})
