// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import review from '../docs/upstream-evidence/performance-runtime-review.json'
import media from '../src/theme/client/runtime/adaptation-upstream/host-media-reclaim.cjs'
import perf from '../src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs'

const COMMIT = '6a8919dd41ee5db907692d79cbf7094f18787456'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = existsSync(resolve(fixture, '.git'))
const identities = [
  { file: 'src/runtime/host-media-reclaim.js', bytes: 9747, lines: 213,
    sha256: 'a98b0776d4113d9a72cfc3f182451c7c756db89872c143141df51f2ee2fbdd93' },
  { file: 'src/runtime/host-perf-accelerator.js', bytes: 24571, lines: 477,
    sha256: '4e9b0bde6b5e7ce0b41800bce27f46a52eac29cd09e1ae88ca967595ac69063e' },
]
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const blob = (file: string) => execFileSync('git', ['-C', fixture, 'cat-file', 'blob', `${COMMIT}:${file}`])
const statuses = ['adapted', 'adapted-with-differences', 'native-owned', 'host-specific', 'no-active-consumer', 'retained', 'partial']
const disposers: Array<() => void> = []

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  vi.restoreAllMocks(); document.body.innerHTML = ''
})
beforeAll(() => {
  if (process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1' || process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE) {
    expect(fixturePresent, 'Pinned Git fixture is required').toBe(true)
  }
})

it('records complete disjoint continuous ranges and explicit native mapping without claiming full parity', () => {
  expect(review.upstreamCommit).toBe(COMMIT)
  expect(review.completeParity).toBe(false)
  expect(review.sourceFiles).toHaveLength(2)
  let segments = 0
  for (const [index, source] of review.sourceFiles.entries()) {
    expect(source).toMatchObject(identities[index]!)
    let next = 1
    for (const segment of source.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
      expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(statuses).toContain(segment.status)
      expect(segment.mapping.length).toBeGreaterThan(70)
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const file of segment.nativeFiles) expect(existsSync(resolve(file)), file).toBe(true)
      next = segment.endLine + 1
      segments++
    }
    expect(next).toBe(source.lines + 1)
  }
  expect(segments).toBe(36)
  expect(review.remainingReview).toEqual([])
  expect(review.callerChangesRequired).toEqual([])
  expect(review.verification).toMatchObject({ fullCheck: false, build: false, native: false, publish: false })
})

describe.skipIf(!fixturePresent)('fixed beta.10 Git blob comparison', () => {
  it('hashes the exact Git blobs and every LF-joined segment without a final LF', () => {
    expect(execFileSync('git', ['-C', fixture, 'rev-parse', `${COMMIT}^{commit}`], { encoding: 'utf8' }).trim()).toBe(COMMIT)
    for (const source of review.sourceFiles) {
      const bytes = blob(source.file)
      expect(bytes.length).toBe(source.bytes)
      expect(sha256(bytes)).toBe(source.sha256)
      const lines = bytes.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(lines).toHaveLength(source.lines)
      for (const segment of source.segments) {
        expect(sha256(lines.slice(segment.startLine - 1, segment.endLine).join('\n'))).toBe(segment.sha256)
      }
    }
  })

  function oracle(file: string) {
    const source = blob(file)
    expect(sha256(source)).toBe(identities.find(identity => identity.file === file)!.sha256)
    const module = { exports: {} as Record<string, any> }
    runInNewContext(source.toString('utf8'), { module }, { filename: `${COMMIT}:${file}`, timeout: 1000 })
    return module.exports
  }

  it('keeps large static media eligibility thresholds and exclusions equal to the pinned oracle', () => {
    const upstream = oracle(identities[0]!.file)
    document.body.innerHTML = '<main data-conversation-content data-testid="conversation-view"></main>'
    const root = document.querySelector('main')!
    const cases = [
      { width: 600, height: 600, source: 'https://fixture.invalid/still.png', eligible: true },
      { width: 599, height: 600, source: 'https://fixture.invalid/still.png', eligible: false },
      { width: 10, height: 10, source: 'data:image/png;base64,' + 'A'.repeat(120000 - 'data:image/png;base64,'.length), eligible: true },
      { width: 10, height: 10, source: 'data:image/png;base64,' + 'A'.repeat(119999 - 'data:image/png;base64,'.length), eligible: false },
      { width: 900, height: 700, source: 'https://fixture.invalid/animated.gif#frame', eligible: false },
      { width: 900, height: 700, source: 'data:image/gif;base64,' + 'A'.repeat(120000), eligible: false },
    ]
    for (const item of cases) {
      const img = document.createElement('img'); img.src = item.source; root.append(img)
      Object.defineProperties(img, { complete: { value: true }, naturalWidth: { value: item.width }, naturalHeight: { value: item.height } })
      expect(upstream.isTargetMediaImg(img)).toBe(item.eligible)
      expect(media.isTargetMediaImg(img)).toBe(item.eligible)
      img.srcset = ''
      expect(upstream.isTargetMediaImg(img)).toBe(false)
      expect(media.isTargetMediaImg(img)).toBe(false)
      img.remove()
    }
  })

  it('retains bounded turn selection and running/editor exemptions with native host markers', () => {
    const upstream = oracle(identities[1]!.file)
    document.body.innerHTML = '<main data-testid="conversation-view" data-conversation-content><div data-testid="autoscroll-viewport" data-chat-flow>'
      + '<div data-testid="user-message" data-chat-flow-kind="user"><span id="history"></span></div>'
      + '<div data-testid="assistant-message" data-chat-flow-kind="assistant"></div>'
      + '<div data-testid="user-message" data-chat-flow-kind="user"></div>'
      + '<div data-testid="assistant-message" data-chat-flow-kind="assistant"><span id="latest"></span></div>'
      + '</div></main><div data-composer-card class="surface-composer-card"><div contenteditable="true"><span id="editor"></span></div></div>'
    const upstreamTurns = upstream.resolveTurnContainerAndTurns(document)
    const nativeTurns = perf.resolveTurnContainerAndTurns(document)
    expect([...nativeTurns.turns]).toEqual([...upstreamTurns.turns])
    expect([...nativeTurns.activeSet]).toEqual([...upstreamTurns.activeSet])
    document.documentElement.setAttribute('data-ag-cs-stream-active', '1')
    try {
      for (const [id, exempt] of [['history', false], ['latest', true], ['editor', true]] as const) {
        const node = document.getElementById(id)!
        expect(upstream.isElementExempt(node, document)).toBe(exempt)
        expect(perf.isElementExempt(node, document)).toBe(exempt)
      }
    } finally { document.documentElement.removeAttribute('data-ag-cs-stream-active') }
  })

  it('deliberately replaces upstream blur/global optical control with native coverage ownership', () => {
    const upstream = oracle(identities[1]!.file)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const callbacks = new Map<string, EventListener>()
    const optical = { pause: vi.fn(), resume: vi.fn() }
    const root = { __agPrismRippleHost: optical, __agPrismLivingStage: optical, CustomEvent,
      addEventListener: (name: string, callback: EventListener) => callbacks.set(name, callback),
      removeEventListener() {},
    }
    const foreign = upstream.mountHostPerfAccelerator({ doc: document, root, config: { hostPerf: 'on', performanceMode: 'performance' } })
    callbacks.get('blur')!(new Event('blur'))
    expect(document.documentElement.getAttribute('data-ag-hp-blur')).toBe('1')
    expect(optical.pause).toHaveBeenCalledTimes(2)
    foreign.destroy()
    const native = perf.mountHostPerfAccelerator({ doc: document, root: window, config: { hostPerf: 'on', performanceMode: 'performance' } })
    disposers.push(() => native.destroy())
    window.dispatchEvent(new Event('blur'))
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-host-perf')).toBe(false)
  })
})
