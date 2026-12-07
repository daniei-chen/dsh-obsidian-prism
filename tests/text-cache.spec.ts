import { describe, expect, it } from 'vitest'
import { BoundedTextCache } from '../src/theme/client/runtime/text-cache.ts'

describe('translation memory budget', () => {
  it('evicts the least recently used entry when source and translation together exceed the character budget', () => {
    const cache = new BoundedTextCache<string>(text => text.length, 12, 10)
    cache.set('a', '11111'); cache.set('b', '22222')
    expect(cache.get('a')).toBe('11111')
    cache.set('c', '33333')
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe('11111')
    expect(cache.get('c')).toBe('33333')
    cache.set('oversized', '4'.repeat(20))
    expect(cache.get('oversized')).toBeUndefined()
    expect(cache.get('a')).toBe('11111')
  })
  it('enforces entry count independently and releases replacement, delete and clear costs', () => {
    const cache = new BoundedTextCache<string>(text => text.length, 20, 2)
    cache.set('a', '1111'); cache.set('b', '2222'); cache.set('a', '1')
    cache.set('c', '3333')
    expect(cache.get('b')).toBeUndefined()
    cache.delete('a'); cache.set('d', '4444')
    expect(cache.get('c')).toBe('3333')
    cache.clear(); cache.set('e', '5'.repeat(19))
    expect(cache.get('e')).toHaveLength(19)
  })
})
