// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import bond, { type BondSnapshot } from '../src/theme/client/runtime/upstream-mascot-bond-core.cjs'

const disposers: Array<() => void> = []
let clock = 1000
beforeEach(() => {
  vi.useFakeTimers()
  clock = 1000
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
})
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function memoryStorage(data = new Map<string, string>()) {
  let failRead = false, failWrite = false
  return {
    getItem: vi.fn((key: string) => {
      if (failRead) throw new DOMException('Storage access temporarily unavailable', 'SecurityError')
      return data.get(key) ?? null
    }),
    setItem: vi.fn((key: string, value: string) => {
      if (failWrite) throw new DOMException('Storage temporarily full', 'QuotaExceededError')
      data.set(key, value)
    }),
    failReads(value: boolean) { failRead = value },
    failWrites(value: boolean) { failWrite = value },
    saved(): BondSnapshot { return JSON.parse(data.get(bond.STORAGE_KEY)!) },
  }
}
function store(storage: ReturnType<typeof memoryStorage> | null, onChange = vi.fn()) {
  const value = bond.createBondStore(window, { storage, nowFn: () => clock, onChange })
  disposers.push(value.dispose)
  return value
}
function seed(storage: ReturnType<typeof memoryStorage>, xp: number) {
  const snapshot = bond.readSnapshot(null, { storage: null })
  snapshot.pets.cat.xp = xp
  storage.setItem(bond.STORAGE_KEY, JSON.stringify(snapshot))
}

describe('Bond persistence and shared snapshots', () => {
  it('retains failed save deltas and retries exactly once without losing XP or discovery counts', () => {
    const storage = memoryStorage(), value = store(storage)
    value.record('poke', 'cat')
    storage.failWrites(true)
    expect(value.flush()).toBe(false)
    expect(value.getSnapshot().pets.cat.xp).toBe(4)
    expect(bond.readSnapshot(window, { storage }).codex.poke).toEqual({ n: 1, p: ['cat'] })
    storage.failWrites(false)
    expect(value.flush()).toBe(true)
    expect(value.flush()).toBe(false)
    expect(storage.saved().pets.cat.xp).toBe(4)
    expect(storage.saved().codex.poke).toEqual({ n: 1, p: ['cat'] })
    expect(bond.readSnapshot(window, { storage })).toEqual(storage.saved())
  })

  it('keeps a failed timed save for the next interaction and does not spin a retry timer', () => {
    const storage = memoryStorage(), value = store(storage)
    value.record('poke', 'cat')
    storage.failWrites(true)
    vi.advanceTimersByTime(2500)
    expect(vi.getTimerCount()).toBe(0)
    expect(value.getSnapshot().pets.cat.xp).toBe(4)
    storage.failWrites(false)
    clock += 2500
    value.record('pet', 'cat')
    vi.advanceTimersByTime(2500)
    expect(storage.saved().pets.cat.xp).toBe(10)
    expect(storage.saved().codex).toEqual({ poke: { n: 1, p: ['cat'] }, pet: { n: 1, p: ['cat'] } })
    expect(value.flush()).toBe(false)
  })

  it('retries a failed pagehide save on hidden visibility and releases listeners without double saving', () => {
    const storage = memoryStorage(), value = store(storage)
    const removeDoc = vi.spyOn(document, 'removeEventListener'), removeWin = vi.spyOn(window, 'removeEventListener')
    value.record('feed_donut', 'cat')
    storage.failWrites(true)
    window.dispatchEvent(new Event('pagehide'))
    storage.failWrites(false)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(storage.saved().pets.cat.xp).toBe(12)
    expect(storage.saved().codex.feed_donut?.n).toBe(1)
    const calls = storage.setItem.mock.calls.length
    value.dispose()
    window.dispatchEvent(new Event('pagehide'))
    expect(storage.setItem).toHaveBeenCalledTimes(calls)
    expect(removeDoc.mock.calls.some(([event]) => event === 'visibilitychange')).toBe(true)
    expect(removeWin.mock.calls.some(([event]) => event === 'pagehide')).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps two stores current before and after their independent delta flushes', () => {
    const storage = memoryStorage(), a = store(storage), b = store(storage)
    a.record('poke', 'cat')
    b.record('pet', 'cat')
    expect(a.getSnapshot().pets.cat.xp).toBe(10)
    expect(b.getSnapshot().pets.cat.xp).toBe(10)
    expect(a.flush()).toBe(true)
    expect(a.getSnapshot().pets.cat.xp).toBe(10)
    expect(b.flush()).toBe(true)
    expect(a.getSnapshot()).toEqual(storage.saved())
    expect(b.getSnapshot()).toEqual(storage.saved())
    expect(storage.saved().pets.cat.xp).toBe(10)
    expect(a.flush()).toBe(false)
  })

  it('uses peer XP to identify a real level crossing and pulse the actual actor with a heart', () => {
    const storage = memoryStorage()
    seed(storage, 20)
    const actor = { kind: 'cat' as const, sym: null as string | null, symUntil: 0 }
    const rig = bond.mountRigBond(window, {
      storage, nowFn: () => clock, mains: () => [actor], workers: () => [actor],
      tower: () => ['cat'], ent: () => actor, isMini: () => false,
    })
    disposers.push(rig.dispose)
    const peer = store(storage)
    peer.record('pet', 'cat')
    peer.flush()
    const result = rig.rb('poke', 'cat')
    expect(result.leveledUpSpecies).toEqual(['cat'])
    expect(actor.sym).toBe('heart')
    expect(rig.state().pets.cat.xp).toBe(30)
  })

  it('does not repeat discovery or a level-up already supplied by another live store', () => {
    const storage = memoryStorage()
    seed(storage, 26)
    const a = store(storage), b = store(storage)
    expect(b.record('poke', 'cat').leveledUpSpecies).toEqual(['cat'])
    const result = a.record('poke', 'cat')
    expect(result.discoveredNew).toBe(false)
    expect(result.leveledUpSpecies).toEqual([])
    expect(a.getSnapshot().pets.cat.xp).toBe(34)
    // Cooldowns remain local to each interaction owner; no global cooldown is fabricated.
    expect(a.record('poke', 'cat').xpGained).toBe(0)
    a.flush(); b.flush()
    expect(storage.saved().codex.poke).toEqual({ n: 3, p: ['cat'] })
  })

  it('reads sequential external writes through distinct storage handles sharing one backend', () => {
    const backend = new Map<string, string>(), firstHandle = memoryStorage(backend), secondHandle = memoryStorage(backend)
    seed(firstHandle, 20)
    const first = store(firstHandle), second = store(secondHandle)
    second.record('pet', 'cat'); second.flush()
    expect(first.getSnapshot().pets.cat.xp).toBe(26)
    expect(first.record('poke', 'cat').leveledUpSpecies).toEqual(['cat'])
    first.flush()
    expect(second.getSnapshot().pets.cat.xp).toBe(30)
    expect(secondHandle.saved().pets.cat.xp).toBe(30)
    // This models sequential visible writes, not atomic read-modify-write across windows/processes.
  })

  it('adds only its pending delta to a sequential external save without copying that saved XP twice', () => {
    const backend = new Map<string, string>(), firstHandle = memoryStorage(backend), secondHandle = memoryStorage(backend)
    seed(firstHandle, 20)
    const first = store(firstHandle), second = store(secondHandle)
    first.record('poke', 'cat')
    second.record('pet', 'cat'); second.flush()
    expect(first.getSnapshot().pets.cat.xp).toBe(30)
    expect(first.record('feed_donut', 'cat').leveledUpSpecies).toEqual([])
    expect(first.flush()).toBe(true)
    expect(firstHandle.saved().pets.cat.xp).toBe(42)
    expect(firstHandle.saved().codex).toEqual({
      poke: { n: 1, p: ['cat'] }, pet: { n: 1, p: ['cat'] }, feed_donut: { n: 1, p: ['cat'] },
    })
  })

  it('does not reaward XP or reset the owner cooldown after a failed flush and snapshot refresh', () => {
    const storage = memoryStorage(), value = store(storage)
    value.record('poke', 'cat')
    storage.failWrites(true)
    value.flush(); value.getSnapshot()
    expect(value.record('poke', 'cat').xpGained).toBe(0)
    storage.failWrites(false)
    value.flush()
    expect(storage.saved().pets.cat.xp).toBe(4)
    expect(storage.saved().codex.poke?.n).toBe(2)
  })

  it('refuses to overwrite persisted data when reading storage fails and retains pending changes for recovery', () => {
    const storage = memoryStorage()
    seed(storage, 20)
    const value = store(storage)
    value.record('poke', 'cat')
    storage.failReads(true)
    expect(value.getSnapshot().pets.cat.xp).toBe(24)
    expect(value.flush()).toBe(false)
    expect(storage.saved().pets.cat.xp).toBe(20)
    storage.failReads(false)
    expect(value.flush()).toBe(true)
    expect(storage.saved().pets.cat.xp).toBe(24)
  })

  it('retains session-only progress when storage is unavailable without reporting a durable flush', () => {
    const value = store(null)
    value.record('poke', 'cat')
    expect(value.flush()).toBe(false)
    value.record('pet', 'cat')
    expect(value.getSnapshot().pets.cat.xp).toBe(10)
    expect(value.getSnapshot().codex.poke?.n).toBe(1)
    expect(value.flush()).toBe(false)
  })

  it('keeps failed deltas separate while a peer succeeds, then retries without double applying either store', () => {
    const storage = memoryStorage(), a = store(storage), b = store(storage)
    a.record('poke', 'cat'); b.record('pet', 'cat')
    storage.failWrites(true)
    a.flush()
    storage.failWrites(false)
    b.flush()
    expect(bond.readSnapshot(window, { storage }).pets.cat.xp).toBe(10)
    expect(a.flush()).toBe(true)
    expect(storage.saved().pets.cat.xp).toBe(10)
    expect(storage.saved().codex.poke?.n).toBe(1)
    expect(storage.saved().codex.pet?.n).toBe(1)
  })

  it('returns detached snapshots and keeps pending deltas retryable after a failed final disposal flush', () => {
    const storage = memoryStorage(), value = store(storage)
    value.record('poke', 'cat')
    const external = value.getSnapshot()
    external.pets.cat.xp = 999
    external.codex.poke!.p.push('whale')
    expect(value.getSnapshot().pets.cat.xp).toBe(4)
    expect(value.getSnapshot().codex.poke?.p).toEqual(['cat'])
    storage.failWrites(true)
    value.dispose()
    expect(value.record('pet', 'cat').ok).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    storage.failWrites(false)
    expect(value.flush()).toBe(true)
    expect(storage.saved().pets.cat.xp).toBe(4)
  })
})

const root = process.cwd()
// Use Node's loader: jsdom's transformed import.meta.url belongs to its HTTP document.
const require = createRequire(path.join(root, 'package.json'))
const { importReviewSegments, REVIEW_DOCUMENTS, reviewSources } = require(path.join(root, 'scripts/audit-upstream-segments.mjs'))
const commit = '6a8919dd41ee5db907692d79cbf7094f18787456'
const evidencePath = 'docs/upstream-evidence/winter-bond-runtime-review.json'
const review = JSON.parse(readFileSync(path.join(root, evidencePath), 'utf8'))
const fixtureOverride = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE
const fixture = path.resolve(root, fixtureOverride ?? '.artifacts/upstream-prism-audit')
const fixturePresent = existsSync(path.join(fixture, '.git'))
const fixtureRequired = fixtureOverride !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const readPinned = (file: string) => execFileSync('git', ['-C', fixture, 'show', `${commit}:${file}`], { maxBuffer: 1024 * 1024 })

describe('complete pinned winter and Bond source review', () => {
  it('accounts for both exact sources with contiguous evidence without claiming installed or whole-port parity', () => {
    expect(REVIEW_DOCUMENTS).toContain('winter-bond-runtime-review')
    expect(review.upstreamCommit).toBe(commit)
    expect(review.completeParity).toBe(false)
    expect(review.validation).toMatchObject({
      nativeAcceptanceRun: false, buildRun: false, fullCheckRun: false, releaseRun: false, auditWriteRun: false,
    })
    expect(review.sourceFiles.map(({ file, sha256: hash, bytes, lines }: any) => ({ file, sha256: hash, bytes, lines }))).toEqual([
      { file: 'src/runtime/mascot-bond-core.js', sha256: '74b03f655e4bc36bb2eb29066992f14796594d2bf0e17244404bc3de9450deb5', bytes: 14757, lines: 332 },
      { file: 'src/runtime/mascot-winter-decor.js', sha256: 'd6c96331c1651a5683f919813ec242fe556b8efa9409cc3cabd091579a4fdaaa', bytes: 5195, lines: 135 },
    ])
    for (const source of review.sourceFiles) {
      let next = 1
      for (const segment of source.segments) {
        expect(segment.startLine).toBe(next)
        expect(Number.isSafeInteger(segment.endLine) && segment.endLine >= next).toBe(true)
        expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
        expect(['retained', 'adapted-with-differences']).toContain(segment.status)
        expect(segment.mapping.length).toBeGreaterThan(50)
        expect(segment.nativeFiles.length).toBeGreaterThan(0)
        for (const file of segment.nativeFiles) expect(statSync(path.join(root, file)).isFile()).toBe(true)
        next = segment.endLine + 1
      }
      expect(next).toBe(source.lines + 1)
    }
    expect(review.seasonalInputFindingOnly.changed).toBe(false)
    expect(review.sharedStorageSemantics.atomicity).toContain('not transactional')
  })

  it.skipIf(!fixturePresent && !fixtureRequired)('independently checks every original blob and segment hash, then verifies importer pointers', () => {
    expect(fixturePresent, 'Pinned upstream fixture is required').toBe(true)
    const sources = reviewSources(review, 'winter-bond-runtime-review')
    expect(sources).toHaveLength(2)
    for (const [index, source] of sources.entries()) {
      const bytes = readPinned(source.file)
      expect(bytes.length).toBe(source.bytes)
      expect(sha256(bytes)).toBe(source.sha256)
      const lines = bytes.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(lines).toHaveLength(source.lines)
      for (const segment of source.segments) {
        expect(sha256(lines.slice(segment.startLine - 1, segment.endLine).join('\n'))).toBe(segment.sha256)
      }
      const imported = importReviewSegments(bytes, { ...source, evidence: 'winter-bond-runtime-review' })
      expect(imported).toHaveLength(source.segments.length)
      for (const [segmentIndex, segment] of imported.entries()) {
        expect(segment.pointer).toBe(`/sourceFiles/${index}/segments/${segmentIndex}`)
        expect(segment.state).toBe('reviewed')
        expect(segment.sourceStatus).toBe(source.segments[segmentIndex].status)
      }
    }
  })

  it.skipIf(!fixturePresent && !fixtureRequired)('retains the complete pure winter drawing algorithm with only module binding and newline differences', () => {
    expect(fixturePresent, 'Pinned upstream fixture is required').toBe(true)
    const upstream = readPinned('src/runtime/mascot-winter-decor.js').toString('utf8')
    const native = readFileSync(path.join(root, 'src/theme/client/runtime/upstream-mascot-winter-decor.cjs'), 'utf8')
    const body = (source: string) => {
      const normalized = source.replaceAll('\r\n', '\n')
      const start = normalized.indexOf('  const STATIC_POSES')
      const end = normalized.indexOf('  return Object.freeze({')
      expect(start).toBeGreaterThan(0)
      expect(end).toBeGreaterThan(start)
      return normalized.slice(start, end)
    }
    expect(body(native)).toBe(body(upstream))
  })
})
