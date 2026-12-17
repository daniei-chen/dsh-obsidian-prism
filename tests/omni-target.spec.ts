import { describe, expect, it } from 'vitest'
import {
  isOmniRelativeFileHref,
  resolveOmniOpenTarget,
  splitOmniLineSuffix,
} from '../src/theme/client/runtime/omni-target.ts'
import { omniTokens } from '../src/theme/client/runtime/omni-highlight.ts'

describe('Omni target parsing and workspace resolution', () => {
  it.each([
    ['/repo/src/a.ts#L10-L20', '/repo/src/a.ts', 10, 20, null],
    ['/repo/src/a.ts:10:5', '/repo/src/a.ts', 10, null, 5],
    ['/repo/src/a.ts(10,5)', '/repo/src/a.ts', 10, 10, 5],
    ['https://example.test/docs#L10', 'https://example.test/docs#L10', null, null, null],
  ])('parses %s without changing remote fragments', (input, target, lineStart, lineEnd, column) => {
    expect(splitOmniLineSuffix(input)).toEqual({ target, lineStart, lineEnd, column })
  })

  it('resolves POSIX and Windows relative paths while retaining line metadata', () => {
    expect(resolveOmniOpenTarget('./src/a.ts#L3-L5', '/work/project')).toEqual({
      target: '/work/project/src/a.ts',
      lineStart: 3,
      lineEnd: 5,
      column: null,
    })
    expect(resolveOmniOpenTarget('../shared/b.ts:7', 'C:\\work\\project')).toEqual({
      target: 'C:\\work\\shared\\b.ts',
      lineStart: 7,
      lineEnd: null,
      column: null,
    })
  })

  it('accepts relative file anchors and leaves routes and remote schemes alone', () => {
    expect(isOmniRelativeFileHref('./src/a.ts#L2')).toBe(true)
    expect(isOmniRelativeFileHref('docs/guide.md')).toBe(true)
    expect(isOmniRelativeFileHref('a.ts:12')).toBe(true)
    expect(isOmniRelativeFileHref('#section')).toBe(false)
    expect(isOmniRelativeFileHref('mailto:user@example.com')).toBe(false)
    expect(isOmniRelativeFileHref('docs/route')).toBe(false)
  })

  it('keeps a hash line range inside the relative bare-link token', () => {
    expect(omniTokens('Open ./src/tool.ts#L3-L5 now').map(token => token.value))
      .toEqual(['./src/tool.ts#L3-L5'])
  })
})
