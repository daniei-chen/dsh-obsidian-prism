import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  classifyBlob, COMMIT, coverLines, generateAudit, importReviewSegments,
  inventoryDigest, NETWORK_NOTE, OUTPUTS, PENDING_FILE, renderMarkdown, REVIEW_DOCUMENTS, reviewSources,
  readReviews, RUNTIME_REVIEW_DOCUMENTS, serializeAudit, parseAudit, verifyOutputs, mergeReviewedSources,
} from '../scripts/audit-upstream-segments.mjs'

type Segment = {
  startLine: number
  endLine: number
  state: 'reviewed' | 'unreviewed'
  sha256?: string
  evidence?: string
  pointer?: string
  sourceStatus?: string
  sourcePointer?: string
  hashMode?: 'source-bytes'
}
type FileRecord = {
  path: string
  mode: string
  object: string
  bytes: number
  sha256: string
  kind: 'text' | 'binary'
  lines: number | null
  reviewState: 'reviewed' | 'partially-reviewed' | 'unreviewed'
  segments?: Segment[]
  note?: string
}
const root = fileURLToPath(new URL('..', import.meta.url))
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const record = parseAudit(read(OUTPUTS[0]))
const files: FileRecord[] = record.files
const byPath = new Map(files.map(file => [file.path, file]))
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const fixtureOverride = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE
const fixture = path.resolve(root, fixtureOverride ?? '.artifacts/upstream-prism-audit')
const fixtureRequired = fixtureOverride !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const fixturePresent = existsSync(path.join(fixture, '.git'))
const git = (args: string[]) => execFileSync('git', ['-C', fixture, ...args], { maxBuffer: 64 * 1024 * 1024 })
// Independently declared contract: an importer allowlist omission must fail these tests.
const v33StaticReviews = {
  'dock-bridges-runtime-review': ['vendor/prism-dock/dock-bridges.js'],
  'dock-i18n-runtime-review': ['vendor/prism-dock/dock-i18n-cjk.js', 'vendor/prism-dock/dock-i18n-latin.js'],
  'dock-i18n-v2-runtime-review': ['vendor/prism-dock/dock-i18n-v2-cjk.js', 'vendor/prism-dock/dock-i18n-v2-latin.js'],
  'dock-system-runtime-review': ['vendor/prism-dock/dock-tab-system-modules.js', 'vendor/prism-dock/dock-tab-system.js'],
  'wallpaper-media-i18n-runtime-review': ['vendor/wallpaper/media-blob-reader.mjs', 'vendor/wallpaper/settings-ui-i18n.js'],
}
const expectedRuntimeReviews = [
  'font-runtime-review', 'battery-runtime-review', 'performance-runtime-review',
  'visual-accents-runtime-review', 'window-chrome-runtime-review', 'reading-runtime-review',
  'motion-engine-runtime-review', 'focus-theme-runtime-review', 'stream-runtime-review',
  'animated-icons-runtime-review', 'caret-runtime-review', 'context-menu-runtime-review',
  'usage-runtime-review',
  'context-vial-runtime-review',
  'prompt-suggester-runtime-review',
  'home-studio-runtime-review',
  'mascot-codex-runtime-review',
  'ripple-worker-runtime-review',
  'host-style-runtime-review',
  'orch-crystal-runtime-review',
  'mascot-hop-runtime-review',
  'settings-extension-runtime-review',
  'turkish-locale-runtime-review',
  'mascot-bond-locale-runtime-review',
  'wallpaper-gallery-runtime-review',
  'inline-diff-runtime-review',
  'composer-drafts-runtime-review',
  'context-guard-runtime-review',
  'telemetry-popover-runtime-review',
  'model-sync-runtime-review',
  'pulse-speed-runtime-review',
  'prompt-enhancer-runtime-review',
  'terminal-font-runtime-review',
  'wallpaper-hud-runtime-review',
  'sidebar-tab-marks-runtime-review',
  'sidebar-constants-runtime-review',
  'sidebar-hover-runtime-review',
  'sidebar-tab-motion-runtime-review',
  'suggester-settings-runtime-review',
  'effort-coexist-runtime-review',
  'effort-client-runtime-review',
  'custom-assets-client-runtime-review',
  'partitions-client-runtime-review',
  'partitions-host-runtime-review',
  'partitions-ui-runtime-review',
  'enhancer-helpers-runtime-review',
  'enhancer-service-runtime-review',
  'enhancer-rpc-runtime-review',
  'dock-ai-runtime-review',
  'dock-about-runtime-review',
  'dock-profiles-runtime-review',
  'llm-profiles-service-runtime-review',
  'llm-profiles-ops-runtime-review',
  'llm-legacy-sync-runtime-review',
  'tavern-stage-runtime-review',
  'dock-mascot-runtime-review',
  'dock-appearance-runtime-review',
  'dock-workspace-runtime-review',
  'conv-aura-runtime-review',
  'home-ripple-host-runtime-review',
  'crystal-prism-core-runtime-review',
  'home-studio-panel-runtime-review',
  'prism-rim-canvas-runtime-review',
  'dock-we-props-parser-runtime-review',
  'wallpaper-slot-selection-runtime-review',
  'dock-shell-runtime-review',
  'dock-host-trigger-runtime-review',
  'dock-ui-kit-runtime-review',
  ...Object.keys(v33StaticReviews),
  'dock-tokens-runtime-review',
  'wallpaper-settings-ui-runtime-review',
  'wallpaper-actions-helper-runtime-review',
  'overlay-scrollbar-clip-runtime-review',
  'custom-assets-i18n-runtime-review',
  'custom-css-io-runtime-review',
  'fs-atomic-runtime-review',
  'fs-safe-runtime-review',
  'process-file-lock-runtime-review',
  'dock-components-runtime-review',
  'dock-layout-runtime-review',
  'dock-we-props-runtime-review',
  'host-i18n-reverse-runtime-review',
]

describe('exhaustive pinned upstream segment inventory', () => {
  it('preserves disjoint partial reviews and rejects ambiguous overlap without inventing hashes', () => {
    const segment = (startLine: number, endLine: number, evidence: string) => ({ startLine, endLine, evidence })
    const first = [segment(1, 3, 'first'), segment(10, 12, 'first')]
    const second = [segment(5, 8, 'second')]
    expect(mergeReviewedSources([first, second])).toEqual([first[0], second[0], first[1]])
    const whole = [segment(1, 12, 'whole')]
    expect(mergeReviewedSources([first, whole])).toEqual(whole)
    const finer = [segment(1, 6, 'finer'), segment(7, 12, 'finer')]
    expect(mergeReviewedSources([whole, finer])).toEqual(finer)
    expect(() => mergeReviewedSources([[segment(1, 6, 'a')], [segment(4, 8, 'b')]]))
      .toThrow(/explicit refinement/)
    expect(first).toEqual([segment(1, 3, 'first'), segment(10, 12, 'first')])
  })
  it('pins one sorted record per tracked path with an independently reconstructed inventory digest', () => {
    expect(COMMIT).toBe('6a8919dd41ee5db907692d79cbf7094f18787456')
    expect(record.upstream).toEqual({
      commit: COMMIT, tree: '3fcceaed1818a91e3d1cfd575fd1f1d62522fa45',
      fixtureRoot: '.artifacts/upstream-prism-audit', trackedPaths: 750,
    })
    expect(files).toHaveLength(750)
    expect(byPath.size).toBe(750)
    expect(files.map(file => file.path)).toEqual([...byPath.keys()].sort())
    const digestInput = files.map(file => `${file.path}\0${file.mode}\0${file.object}\0${file.sha256}`
      + `\0${file.bytes}\0${file.kind}\0${file.lines ?? '-'}`).join('\n')
    expect(hash(digestInput)).toBe(record.inventorySha256)
    expect(record.inventorySha256).toBe('36ca72b656d2345e01837fa1423d2d836b41d2894baab3b43e5ab4c500bfcf6f')
    expect(record.completeParity).toBe(false)
    for (const file of files) {
      expect(file.path).not.toMatch(/\\|(?:^|\/)\.\.(?:\/|$)|^\//)
      expect(file.mode).toMatch(/^(100644|100755|120000)$/)
      expect(file.object).toMatch(/^[a-f0-9]{40}$/)
      expect(file.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(Number.isSafeInteger(file.bytes) && file.bytes >= 0).toBe(true)
    }
    const altered = structuredClone(files)
    altered[0]!.sha256 = '0'.repeat(64)
    expect(inventoryDigest(altered)).not.toBe(record.inventorySha256)
    expect(inventoryDigest(files.slice(1))).not.toBe(record.inventorySha256)
  })

  it('covers every text line exactly once and independently reconciles byte, file and review totals', () => {
    const totals = {
      trackedPaths: files.length, bytes: 0, textFiles: 0, binaryFiles: 0, textLines: 0,
      reviewedFiles: 0, partiallyReviewedFiles: 0, unreviewedFiles: 0,
      reviewedSegments: 0, reviewedLines: 0, unreviewedLines: 0,
    }
    for (const file of files) {
      totals.bytes += file.bytes
      expect(['reviewed', 'partially-reviewed', 'unreviewed']).toContain(file.reviewState)
      const segments = file.segments ?? []
      if (file.kind === 'binary') {
        totals.binaryFiles++
        expect(file.lines).toBeNull()
        expect(segments).toEqual([])
        expect(file.reviewState).toBe('unreviewed')
      } else {
        expect(file.kind).toBe('text')
        expect(Number.isSafeInteger(file.lines) && file.lines! >= 0).toBe(true)
        totals.textFiles++
        totals.textLines += file.lines!
        let next = 1
        for (const segment of segments) {
          expect(segment.startLine, file.path).toBe(next)
          expect(Number.isSafeInteger(segment.endLine) && segment.endLine >= next).toBe(true)
          expect(['reviewed', 'unreviewed']).toContain(segment.state)
          const count = segment.endLine - segment.startLine + 1
          if (segment.state === 'reviewed') {
            totals.reviewedSegments++
            totals.reviewedLines += count
            expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
            expect(segment.evidence).toBeTruthy()
            expect(segment.pointer).toMatch(/^(?:(?:\/(?:sourceFiles|artworkLifecycle)\/\d+|\/upstream\/files\/\d+)?\/segments|\/(?:enhancerSegments|supportingSegments))\/\d+$/)
          } else {
            totals.unreviewedLines += count
            expect(segment).toEqual({ startLine: next, endLine: segment.endLine, state: 'unreviewed' })
          }
          next = segment.endLine + 1
        }
        expect(next, file.path).toBe(file.lines! + 1)
      }
      const reviewed = segments.filter(segment => segment.state === 'reviewed')
      const expectedState = reviewed.length === 0 ? 'unreviewed'
        : reviewed.length === segments.length ? 'reviewed' : 'partially-reviewed'
      expect(file.reviewState, file.path).toBe(expectedState)
      if (expectedState === 'reviewed') totals.reviewedFiles++
      else if (expectedState === 'partially-reviewed') totals.partiallyReviewedFiles++
      else totals.unreviewedFiles++
    }
    expect(totals).toEqual(record.summary)
    expect(totals.bytes).toBe(38_928_443)
    expect(totals.textLines).toBe(totals.reviewedLines + totals.unreviewedLines)
    expect(totals.trackedPaths).toBe(totals.textFiles + totals.binaryFiles)
    expect(totals.trackedPaths).toBe(totals.reviewedFiles + totals.partiallyReviewedFiles + totals.unreviewedFiles)
  })

  it('binds each reviewed range to a specific hashed evidence document and exact source segment', () => {
    expect(record.evidence.map((item: { id: string }) => item.id)).toEqual(REVIEW_DOCUMENTS)
    const documents = new Map<string, any>()
    for (const item of record.evidence) {
      expect(item.path).toBe(`docs/upstream-evidence/${item.id}.json`)
      const bytes = readFileSync(path.join(root, item.path))
      expect(hash(bytes), item.id).toBe(item.sha256)
      const document = JSON.parse(bytes.toString('utf8'))
      expect(document.upstream?.commit ?? document.upstreamCommit).toBe(COMMIT)
      documents.set(item.id, document)
    }
    for (const file of files) for (const segment of file.segments ?? []) {
      if (segment.state !== 'reviewed') continue
      const document = documents.get(segment.evidence!)
      expect(document, file.path).toBeTruthy()
      const parts = segment.pointer!.slice(1).split('/')
      const original = parts.reduce((value, part) => value[part], document)
      const source = segment.sourcePointer
        ? segment.sourcePointer.slice(1).split('/').reduce((value, part) => value[part], document)
        : parts.slice(0, -2).reduce((value, part) => value[part], document)
      expect(source.file ?? source.upstream?.file, file.path).toBe(file.path)
      expect(source.sha256 ?? source.upstream?.sha256).toBe(file.sha256)
      expect(source.lines ?? source.lineCount ?? source.upstream?.lines).toBe(file.lines)
      expect(original).toMatchObject({
        startLine: segment.startLine, endLine: segment.endLine, sha256: segment.sha256,
      })
      expect(segment.sourceStatus).toBe(original.status)
      expect((original.mapping ?? original.finding).trim().length).toBeGreaterThan(0)
      if (segment.evidence !== 'seasonal-next-review') expect(original.nativeFiles.length).toBeGreaterThan(0)
      for (const nativeFile of original.nativeFiles ?? []) expect(statSync(path.join(root, nativeFile)).isFile()).toBe(true)
    }
  })

  it('keeps channel references and retained asset hashes from promoting unreviewed paths', () => {
    const ledger = JSON.parse(read('docs/upstream-channels.json'))
    const referenced = new Set<string>([
      ...ledger.channels.flatMap((channel: any) => [channel.builder, ...channel.upstreamFiles, ...channel.supportFiles,
        ...channel.requirements.flatMap((item: any) => item.upstreamFiles)]),
      ...ledger.baseRuntime.flatMap((item: any) => item.upstreamFiles),
    ])
    const unreviewedReferences = [...referenced].filter(file => byPath.get(file)?.reviewState === 'unreviewed')
    const evidencePaths = new Set(readReviews(root).candidates.map((source: { file: string }) => source.file))
    expect(unreviewedReferences).toEqual([...referenced].filter(file => !evidencePaths.has(file)))
    for (const file of [
      'vendor/thought-translator/translator-service.mjs',
    ]) {
      expect(referenced.has(file)).toBe(true)
      expect(byPath.get(file)?.reviewState).toBe('unreviewed')
    }
    expect(byPath.get('vendor/effort-slider/upstream-client.js')?.reviewState).toBe('reviewed')
    expect(byPath.get('vendor/effort-slider/upstream-client.js')?.segments?.every(segment => segment.evidence === 'effort-client-runtime-review')).toBe(true)
    for (const file of ['vendor/wallpaper/masters/daylight-blinds.avif', 'vendor/wallpaper/masters/daylight-blinds-depth.png']) {
      expect(byPath.get(file)).toMatchObject({ kind: 'binary', lines: null, reviewState: 'unreviewed' })
    }
    expect(byPath.get(PENDING_FILE)).toMatchObject({
      reviewState: 'unreviewed', note: NETWORK_NOTE,
    })
    expect(byPath.get(PENDING_FILE)?.segments).toEqual([
      { startLine: 1, endLine: byPath.get(PENDING_FILE)?.lines, state: 'unreviewed' },
    ])
  })

  it('selects finer existing partitions and preserves missing status without fabricating one', () => {
    expect(byPath.get('vendor/wallpaper/recipe-store.mjs')?.segments).toHaveLength(10)
    expect(byPath.get('vendor/wallpaper/media-preset-store.mjs')?.segments).toHaveLength(4)
    const dom = byPath.get('vendor/wallpaper/runtime-dom.js')!.segments!
    expect(dom).toHaveLength(12)
    expect(dom.every(segment => segment.evidence === 'wallpaper-runtime-dom-review')).toBe(true)
    expect(dom.every(segment => !Object.hasOwn(segment, 'sourceStatus'))).toBe(true)
  })

  it('imports the finalized i18n normalization fix while preserving native differences and unused helpers', () => {
    const i18n = byPath.get('i18n-core.js')!
    expect(i18n).toMatchObject({ lines: 122, reviewState: 'reviewed' })
    expect(i18n.segments).toHaveLength(7)
    expect(i18n.segments!.every(segment => segment.evidence === 'i18n-core-review')).toBe(true)
    const normalization = i18n.segments!.find(segment => segment.startLine === 21)!
    expect(normalization).toMatchObject({ endLine: 64, sourceStatus: 'adapted-with-differences' })
    const review = JSON.parse(read('docs/upstream-evidence/i18n-core-review.json'))
    const evidence = normalization.pointer!.slice(1).split('/').reduce((value, part) => value[part], review)
    expect(evidence.id).toBe('normalization-and-aliases')
    expect(evidence.mapping).toContain('resolvePrismLocale now implements upstream string normalization')
    expect(evidence.mapping).toContain('English fallback remain deliberate differences')
    expect(review.nativeNormalizationFix).toMatchObject({
      file: 'src/theme/shared/i18n.ts', symbol: 'resolvePrismLocale',
    })
    expect(review.nativeNormalizationFix.nativeContract).toContain('string-only signature is unchanged')
    expect(i18n.segments!.find(segment => segment.startLine === 79)?.sourceStatus).toBe('no-active-consumer')
    expect(record.completeParity).toBe(false)
    expect(record.scope).toContain('no whole-file port, runtime parity or native acceptance claim')
  })

  it('imports only exact seasonal support ranges and leaves the rest of those files unreviewed', () => {
    const expected = new Map([
      ['src/config/schema.cjs', [[1, 175]]],
      ['ui-runtime.js', [[790, 794], [2041, 2046], [2152, 2174]]],
    ])
    for (const [file, ranges] of expected) {
      const entry = byPath.get(file)!
      expect(entry.reviewState).toBe('partially-reviewed')
      const reviewed = entry.segments!.filter(segment => segment.state === 'reviewed' && segment.evidence === 'seasonal-next-review')
      expect(reviewed.map(segment => [segment.startLine, segment.endLine])).toEqual(ranges)
      for (const segment of reviewed) {
        expect(segment.evidence).toBe('seasonal-next-review')
        expect(segment.hashMode).toBe('source-bytes')
        expect(segment.sourcePointer).toMatch(/^\/upstream\/files\/\d+$/)
        expect(segment.sourceStatus).toBeUndefined()
      }
    }
    // Seasonal's overlapping 11 enhancer ranges are validated without counting the same lines twice.
    expect(byPath.get('src/runtime/holiday-snow-enhancer.js')!.segments!.every(segment =>
      segment.evidence === 'snow-enhancer-source-review')).toBe(true)
    // The complete caret review supersedes this earlier bounded supporting range.
    expect(byPath.get('smooth-caret.js')).toMatchObject({ reviewState: 'reviewed', lines: 579 })
    expect(byPath.get('smooth-caret.js')!.segments!.every(segment => segment.evidence === 'caret-runtime-review')).toBe(true)
  })

  it('allowlists thumbnail evidence without promoting narrative ranges to exact reviews', () => {
    const review = JSON.parse(read('docs/upstream-evidence/thumbnail-lifecycle-review.json'))
    const candidates = reviewSources(review, 'thumbnail-lifecycle-review')
    expect(record.evidence.find((item: { id: string }) => item.id === 'thumbnail-lifecycle-review')?.candidateSources)
      .toBe(candidates.length)
    if (candidates.length === 0) {
      for (const file of ['vendor/prism-dock/dock-wp-gallery-filter.js', 'vendor/prism-dock/dock-wp-gallery.js']) {
        const source = byPath.get(file)!
        expect(source.reviewState).toBe('reviewed')
        expect(source.segments!.every(segment => segment.evidence === 'wallpaper-gallery-runtime-review')).toBe(true)
      }
    }
    const narrativeOnly = {
      upstream: { commit: COMMIT, files: [{
        file: 'sample.js', sha256: 'a'.repeat(64),
        reviewedSections: ['source lines 1-100; entire behavior implemented'],
      }] },
    }
    expect(reviewSources(narrativeOnly, 'thumbnail-lifecycle-review')).toEqual([])
  })

  it('keeps both generated documents canonical, compact and sensitive to tampering', () => {
    expect(serializeAudit(record)).toBe(read(OUTPUTS[0]))
    expect(renderMarkdown(record)).toBe(read(OUTPUTS[1]))
    expect(() => verifyOutputs(record)).not.toThrow()
    // Budget the pinned inventory and evidence index separately from the growing list of hashed ranges.
    const byteBudget = 220_000 + 72 * record.summary.reviewedSegments
    expect(Buffer.byteLength(read(OUTPUTS[0]))).toBeLessThan(byteBudget)
    const changed = structuredClone(record)
    const implicit = changed.files.find((file: FileRecord) => file.reviewState === 'unreviewed' && file.lines)!
    implicit.segments[0].endLine++
    expect(() => serializeAudit(changed)).toThrow(/Unexpected implicit segment/)
    const altered = structuredClone(record)
    altered.files[0].sha256 = '0'.repeat(64)
    expect(() => verifyOutputs(altered)).toThrow('Stale docs/upstream-segment-audit.json')
  })

  it('preserves legacy ranges and rejects dangling or malformed compact references', () => {
    for (const schemaVersion of [2, 3, 4, 5]) {
      const audit = { ...record, schemaVersion }
      expect(parseAudit(serializeAudit(audit))).toEqual(audit)
    }
    const encoded = JSON.parse(read(OUTPUTS[0]))
    const range = encoded.files.flatMap((file: any) => file.segments ?? []).find((row: any[]) => Array.isArray(row[5]))
    const originalDigest = range[3]
    range[3] = originalDigest.slice(0, -1) + '!'
    expect(() => parseAudit(JSON.stringify(encoded))).toThrow(/Invalid range digest/)
    range[3] = originalDigest
    const originalStatus = range[6]
    range[6] = -1
    expect(() => parseAudit(JSON.stringify(encoded))).toThrow(/Invalid review code/)
    range[6] = originalStatus
    const originalId = range[4]
    range[4] = encoded.evidence.length
    expect(() => parseAudit(JSON.stringify(encoded))).toThrow(/Invalid range evidence index/)
    range[4] = originalId
    range[5] = [0, -1]
    expect(() => parseAudit(JSON.stringify(encoded))).toThrow(/Invalid range pointer/)
  })

  it('rejects stale Markdown even when the machine record is unchanged', () => {
    const auditTempBase = path.resolve(tmpdir())
    const auditTemp = mkdtempSync(path.join(auditTempBase, 'prism-upstream-segment-'))
    try {
      mkdirSync(path.join(auditTemp, 'docs'))
      writeFileSync(path.join(auditTemp, OUTPUTS[0]), serializeAudit(record))
      writeFileSync(path.join(auditTemp, OUTPUTS[1]), 'Stale report.\n')
      expect(() => verifyOutputs(record, auditTemp)).toThrow('Stale docs/upstream-segment-audit.md')
      writeFileSync(path.join(auditTemp, OUTPUTS[1]), renderMarkdown(record))
      expect(() => verifyOutputs(record, auditTemp)).not.toThrow()
    } finally {
      // Check the resolved deletion target remains a direct child of the intended test temp root.
      const cleanupTarget = path.resolve(auditTemp)
      expect(path.dirname(cleanupTarget)).toBe(auditTempBase)
      rmSync(cleanupTarget, { recursive: true, force: true })
    }
  })
})

describe('source line and review boundaries', () => {
  it('reads future thumbnail exact segments without converting narrative sections or inventing source identity', () => {
    const source = {
      file: 'sample.js', sha256: hash('one\ntwo\n'), lines: 2,
      segments: [{ startLine: 1, endLine: 1, sha256: hash('one'), mapping: 'Bounded exact finding.' }],
      reviewedSections: ['Other lines mentioned but not explicitly hashed'],
    }
    const document = { upstream: { commit: COMMIT, files: [source] } }
    const candidates = reviewSources(document, 'thumbnail-lifecycle-review')
    expect(candidates).toHaveLength(1)
    expect(candidates[0].pointer).toBe('/upstream/files/0')
    const segments = importReviewSegments(Buffer.from('one\ntwo\n'), {
      ...candidates[0], evidence: 'thumbnail-lifecycle-review',
    })
    expect(coverLines(2, segments)).toEqual([
      expect.objectContaining({ startLine: 1, endLine: 1, state: 'reviewed', pointer: '/upstream/files/0/segments/0' }),
      { startLine: 2, endLine: 2, state: 'unreviewed' },
    ])
    expect(() => reviewSources({ upstream: { commit: '0'.repeat(40) } }, 'thumbnail-lifecycle-review')).toThrow('Evidence commit')
  })

  it('requires the seasonal hash convention and source identity before adapting its ranges', () => {
    const document = {
      upstream: { commit: COMMIT, verification: 'including the final LF', files: [] },
      supportingSegments: [{ file: 'unknown.js', startLine: 1, endLine: 1, sha256: hash('one\n'), finding: 'Explicit source finding.' }],
    }
    expect(() => reviewSources(document, 'seasonal-next-review')).toThrow('Missing seasonal source identity')
    document.upstream.verification = 'undocumented'
    expect(() => reviewSources(document, 'seasonal-next-review')).toThrow('Seasonal segment hash convention')
  })

  it.each([
    ['', 0], ['\n', 1], ['a', 1], ['a\n', 1], ['a\n\n', 2],
    ['\ufeffa\r\nb\r\n', 2], ['a\rb', 1], ['汉字\t\f\n', 1],
  ])('counts original LF-delimited text lines for %j', (text, lines) => {
    const content = classifyBlob(Buffer.from(text))
    expect(content.kind).toBe('text')
    expect(content.lines).toBe(lines)
    if (text.startsWith('\ufeff')) expect(content.sourceLines[0]).toBe('\ufeffa\r')
  })

  it.each([Buffer.from([0xc3, 0x28]), Buffer.from('a\0b'), Buffer.from([0xff, 0xfe, 65, 0]), Buffer.from([1])])(
    'rejects invalid UTF-8, NUL and binary control data: %j', bytes => {
      expect(classifyBlob(bytes)).toEqual({ kind: 'binary', lines: null })
    },
  )

  const bytes = Buffer.from('alpha\r\nbeta\ngamma\ndelta\n')
  const source = () => ({
    file: 'sample.js', evidence: 'explicit-review', pointer: '',
    bytes: bytes.length, lines: 4, sha256: hash(bytes),
    segments: [{ startLine: 2, endLine: 2, sha256: hash('beta'), mapping: 'An explicit bounded mapping.', status: 'host-specific' }],
  })

  it('preserves gaps before and after a valid review and keeps host exclusions separate from port claims', () => {
    const segments = importReviewSegments(bytes, source())
    expect(segments[0]).toMatchObject({ state: 'reviewed', sourceStatus: 'host-specific', pointer: '/segments/0' })
    expect(coverLines(4, segments)).toEqual([
      { startLine: 1, endLine: 1, state: 'unreviewed' },
      segments[0],
      { startLine: 3, endLine: 4, state: 'unreviewed' },
    ])
    expect(coverLines(4)).toEqual([{ startLine: 1, endLine: 4, state: 'unreviewed' }])
    expect(coverLines(0)).toEqual([])
  })

  it.each([
    ['file hash', (s: ReturnType<typeof source>) => { s.sha256 = '0'.repeat(64) }, /Evidence file hash/],
    ['byte count', (s: ReturnType<typeof source>) => { s.bytes++ }, /Evidence bytes/],
    ['line count', (s: ReturnType<typeof source>) => { s.lines++ }, /Evidence line count/],
    ['segment hash', (s: ReturnType<typeof source>) => { s.segments[0]!.sha256 = '0'.repeat(64) }, /Evidence segment hash/],
    ['mapping', (s: ReturnType<typeof source>) => { s.segments[0]!.mapping = '' }, /Missing mapping/],
    ['ledger status', (s: ReturnType<typeof source>) => { s.segments[0]!.status = 'portable-implemented' }, /Unsupported source status/],
    ['out of bounds', (s: ReturnType<typeof source>) => { s.segments[0]!.endLine = 5 }, /Invalid\/overlapping/],
    ['fractional lines', (s: ReturnType<typeof source>) => { s.segments[0]!.startLine = 1.5 }, /Invalid\/overlapping/],
    ['overlap', (s: ReturnType<typeof source>) => { s.segments.push({ ...s.segments[0]! }) }, /Invalid\/overlapping/],
    ['empty reviews', (s: ReturnType<typeof source>) => { s.segments = [] }, /Empty evidence/],
  ])('rejects invalid evidence: %s', (_name, mutate, expected) => {
    const candidate = source()
    mutate(candidate)
    expect(() => importReviewSegments(bytes, candidate)).toThrow(expected)
  })

  it('hashes BOM and CR bytes exactly and omits only the source segment final LF', () => {
    const exactBytes = Buffer.from('\ufeffalpha\r\nbeta\ngamma\ndelta\n')
    const exact = {
      ...source(), bytes: exactBytes.length, sha256: hash(exactBytes),
      segments: [{ ...source().segments[0]!, startLine: 1, endLine: 1, sha256: hash('\ufeffalpha\r') }],
    }
    expect(importReviewSegments(exactBytes, exact)[0].sha256).toBe(hash('\ufeffalpha\r'))
    exact.segments[0]!.sha256 = hash('\ufeffalpha')
    expect(() => importReviewSegments(exactBytes, exact)).toThrow('Evidence segment hash')
    exact.segments[0]!.sha256 = hash('alpha\r')
    expect(() => importReviewSegments(exactBytes, exact)).toThrow('Evidence segment hash')
    const binary = Buffer.from([0xff])
    expect(() => importReviewSegments(binary, { ...source(), sha256: hash(binary), bytes: 1 })).toThrow('Line evidence requires text')
  })

  it('honors explicitly declared original source bytes, including final LF only where present', () => {
    const exact = {
      ...source(), hashMode: 'source-bytes',
      segments: [{ ...source().segments[0]!, sha256: hash('beta\n') }],
    }
    expect(importReviewSegments(bytes, exact)[0]).toMatchObject({ sha256: hash('beta\n'), hashMode: 'source-bytes' })
    expect(() => importReviewSegments(bytes, { ...exact, hashMode: 'lines-lf' })).toThrow('Evidence segment hash')
    expect(() => importReviewSegments(bytes, { ...exact, hashMode: 'guess' })).toThrow('Unsupported segment hash convention')
    const noFinalLf = Buffer.from('alpha\r\nbeta\ngamma\ndelta')
    const last = {
      ...exact, bytes: noFinalLf.length, sha256: hash(noFinalLf),
      segments: [{ ...exact.segments[0]!, startLine: 4, endLine: 4, sha256: hash('delta') }],
    }
    expect(importReviewSegments(noFinalLf, last)[0].sha256).toBe(hash('delta'))
    expect(() => importReviewSegments(Buffer.concat([noFinalLf, Buffer.from('\n')]), {
      ...last, bytes: bytes.length, sha256: hash(bytes),
    })).toThrow('Evidence segment hash')
  })

  it.each(['partial', 'no-active-consumer', 'native-owned', 'reviewed'])(
    'preserves source review status %s without converting it into a port claim', status => {
      const candidate = source()
      candidate.segments[0]!.status = status
      expect(importReviewSegments(bytes, candidate)[0]).toMatchObject({ state: 'reviewed', sourceStatus: status })
    },
  )

  it('refuses overlapping or unreviewed input as explicit coverage', () => {
    const reviewed = { startLine: 1, endLine: 2, state: 'reviewed' }
    expect(() => coverLines(4, [reviewed, reviewed])).toThrow('Invalid/overlapping coverage range')
    expect(() => coverLines(1, [reviewed])).toThrow('Invalid/overlapping coverage range')
    expect(() => coverLines(4, [{ ...reviewed, state: 'unreviewed' }])).toThrow('Only explicit reviews')
  })
})

describe('runtime review importer contracts', () => {
  const bytes = Buffer.from('first\nsecond\nthird\n')
  const document = () => ({
    upstreamCommit: COMMIT,
    completeParity: false,
    sourceFiles: [{
      file: 'src/runtime/example.js', sha256: hash(bytes), bytes: bytes.length, lines: 3,
      segments: [
        { startLine: 1, endLine: 1, sha256: hash('first'), status: 'adapted-with-differences',
          nativeFiles: ['src/theme/client/runtime/example.ts'], mapping: 'Native owned binding; foreign global is excluded.' },
        { startLine: 2, endLine: 3, sha256: hash('second\nthird'), status: 'host-specific',
          nativeFiles: ['src/theme/client/runtime/example.ts'], mapping: 'Source reviewed; foreign renderer interception is not installed.' },
      ],
    }],
  })
  const imported = (candidate: ReturnType<typeof document>, id = 'font-runtime-review') =>
    importReviewSegments(bytes, { ...reviewSources(candidate, id)[0], evidence: id })

  it('requires each runtime evidence ID exactly once', () => {
    expect(RUNTIME_REVIEW_DOCUMENTS).toEqual(expectedRuntimeReviews)
    for (const id of expectedRuntimeReviews) expect(REVIEW_DOCUMENTS.filter(value => value === id)).toHaveLength(1)
  })

  it.each(Object.entries(v33StaticReviews))('binds %s to the v33 source snapshot without installed acceptance', (id, paths) => {
    const review = JSON.parse(read(`docs/upstream-evidence/${id}.json`))
    expect(review.installedValidation.status).toBe('not-run')
    const scope = review.limits.join(' ')
    expect(scope).toContain('v33')
    expect(scope).toContain('eae73607056c35d19d02eac6131d459826b13e38')
    expect(review.sourceFiles.map((source: { file: string }) => source.file)).toEqual(paths)
    for (const file of paths) {
      const entry = byPath.get(file)!
      expect(entry.reviewState, file).toBe('reviewed')
      expect(entry.segments!.every(segment => segment.evidence === id), file).toBe(true)
    }
  })

  it.each(expectedRuntimeReviews)('accepts the existing sourceFiles schema for %s with no port or native acceptance claim', id => {
    const candidate = document()
    const sources = reviewSources(candidate, id)
    expect(sources).toHaveLength(1)
    expect(sources[0].pointer).toBe('/sourceFiles/0')
    const result = imported(candidate, id)
    expect(result.map(segment => segment.pointer)).toEqual(['/sourceFiles/0/segments/0', '/sourceFiles/0/segments/1'])
    expect(result.map(segment => segment.sourceStatus)).toEqual(['adapted-with-differences', 'host-specific'])
    expect(result.every(segment => segment.state === 'reviewed')).toBe(true)
    expect(result.every(segment => !Object.hasOwn(segment, 'completeParity') && !Object.hasOwn(segment, 'nativeAcceptance'))).toBe(true)
  })

  it.each([
    ['commit', (value: ReturnType<typeof document>) => { value.upstreamCommit = '0'.repeat(40) }, /Evidence commit/],
    ['parity claim', (value: ReturnType<typeof document>) => { value.completeParity = true }, /must not claim complete parity/],
    ['no sources', (value: ReturnType<typeof document>) => { value.sourceFiles = [] }, /requires sourceFiles/],
    ['no segments', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments = [] }, /requires explicit segments/],
    ['missing bytes', (value: ReturnType<typeof document>) => { delete (value.sourceFiles[0] as any).bytes }, /Runtime source bytes/],
    ['invalid lines', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.lines = 0 }, /Runtime source lines/],
    ['duplicate source', (value: ReturnType<typeof document>) => { value.sourceFiles.push(value.sourceFiles[0]!) }, /Duplicate runtime source/],
    ['network source', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.file = PENDING_FILE }, /outside current theme review scope/],
    ['leading gap', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments.shift() }, /Runtime review coverage gap/],
    ['internal gap', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments[1]!.startLine = 3 }, /Runtime review coverage gap/],
    ['trailing gap', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments.pop() }, /Runtime review trailing gap/],
    ['missing status', (value: ReturnType<typeof document>) => { delete (value.sourceFiles[0]!.segments[0] as any).status }, /requires source status/],
    ['port claim', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments[0]!.status = 'fully-ported' }, /requires source status/],
    ['empty mapping', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments[0]!.mapping = ' ' }, /Missing mapping/],
    ['no native mapping', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments[0]!.nativeFiles = [] }, /Missing native mapping/],
    ['segment hash', (value: ReturnType<typeof document>) => { value.sourceFiles[0]!.segments[0]!.sha256 = '0'.repeat(64) }, /Evidence segment hash/],
  ])('rejects incomplete or inflated runtime evidence: %s', (_name, mutate, expected) => {
    const candidate = document()
    mutate(candidate)
    expect(() => imported(candidate)).toThrow(expected)
  })

  it('fails on a missing required evidence document without skipping or writing audit outputs', () => {
    const before = OUTPUTS.map((file: string) => hash(read(file)))
    const auditTempBase = path.resolve(tmpdir())
    const auditTemp = mkdtempSync(path.join(auditTempBase, 'prism-runtime-evidence-'))
    try {
      mkdirSync(path.join(auditTemp, 'docs/upstream-evidence'), { recursive: true })
      // Supply the preceding nine schemas; deliberately leave all six new documents absent.
      for (const id of REVIEW_DOCUMENTS.filter(value => !expectedRuntimeReviews.includes(value))) {
        const relative = `docs/upstream-evidence/${id}.json`
        const evidence = JSON.parse(read(relative))
        for (const source of reviewSources(evidence, id)) for (const segment of source.segments) {
          for (const nativeFile of segment.nativeFiles ?? []) {
            mkdirSync(path.dirname(path.join(auditTemp, nativeFile)), { recursive: true })
            writeFileSync(path.join(auditTemp, nativeFile), '')
          }
        }
        writeFileSync(path.join(auditTemp, relative), read(relative))
      }
      expect(() => readReviews(auditTemp)).toThrow(
        'Required upstream evidence unavailable: docs/upstream-evidence/font-runtime-review.json (ENOENT)',
      )
      expect(OUTPUTS.map((file: string) => hash(read(file)))).toEqual(before)
    } finally {
      const cleanupTarget = path.resolve(auditTemp)
      expect(path.dirname(cleanupTarget)).toBe(auditTempBase)
      rmSync(cleanupTarget, { recursive: true, force: true })
    }
  })
})

describe('complete runtime source evidence', () => {
  it.each(expectedRuntimeReviews)('independently verifies every continuous source segment in %s', id => {
    // Required documents deliberately fail if absent; do not skip on another worker's progress.
    const review = JSON.parse(read(`docs/upstream-evidence/${id}.json`))
    expect(review.upstreamCommit).toBe('6a8919dd41ee5db907692d79cbf7094f18787456')
    expect(review.completeParity).toBe(false)
    expect(Array.isArray(review.sourceFiles) && review.sourceFiles.length > 0).toBe(true)
    expect(new Set(review.sourceFiles.map((source: any) => source.file)).size).toBe(review.sourceFiles.length)
    const sources = reviewSources(review, id)
    expect(sources).toHaveLength(review.sourceFiles.length)
    for (const source of review.sourceFiles) {
      expect(source.file).not.toBe(PENDING_FILE)
      const pinned = byPath.get(source.file)
      expect(pinned, source.file).toBeTruthy()
      expect(source).toMatchObject({ sha256: pinned!.sha256, bytes: pinned!.bytes, lines: pinned!.lines })
      expect(source.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(Array.isArray(source.segments) && source.segments.length > 0).toBe(true)
      let next = 1
      for (const segment of source.segments) {
        expect(segment.startLine, source.file).toBe(next)
        expect(Number.isSafeInteger(segment.endLine) && segment.endLine >= next && segment.endLine <= source.lines).toBe(true)
        expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
        expect([
          'adapted', 'adapted-with-differences', 'host-specific', 'retained', 'retained-with-owned-lifetime',
          'partial', 'no-active-consumer', 'native-owned', 'reviewed',
        ]).toContain(segment.status)
        expect(typeof segment.mapping === 'string' && segment.mapping.trim().length > 0).toBe(true)
        expect(Array.isArray(segment.nativeFiles) && segment.nativeFiles.length > 0).toBe(true)
        for (const nativeFile of segment.nativeFiles) {
          expect(nativeFile).not.toMatch(/\\|(?:^|\/)\.\.(?:\/|$)|^\//)
          expect(statSync(path.join(root, nativeFile)).isFile()).toBe(true)
        }
        next = segment.endLine + 1
      }
      expect(next, source.file).toBe(source.lines + 1)
    }
  })

  it.skipIf(!fixturePresent && !fixtureRequired).each(expectedRuntimeReviews)(
    'independently hashes all Git source bytes and ranges for %s', id => {
      expect(fixturePresent, 'Restore the pinned fixture or provide PRISM_UPSTREAM_SEGMENT_FIXTURE').toBe(true)
      const review = JSON.parse(read(`docs/upstream-evidence/${id}.json`))
      for (const source of review.sourceFiles) {
        const bytes = git(['show', `6a8919dd41ee5db907692d79cbf7094f18787456:${source.file}`])
        expect(bytes.length).toBe(source.bytes)
        expect(hash(bytes)).toBe(source.sha256)
        const lines = bytes.toString('utf8').split('\n')
        if (lines.at(-1) === '') lines.pop()
        expect(lines).toHaveLength(source.lines)
        for (const segment of source.segments) {
          expect(hash(lines.slice(segment.startLine - 1, segment.endLine).join('\n'))).toBe(segment.sha256)
        }
      }
    },
  )
})

describe('pinned Git object verification', () => {
  it('fails explicitly for unavailable objects and incompatible write/check modes with short errors', () => {
    const before = OUTPUTS.map((file: string) => hash(read(file)))
    for (const args of [
      ['--write', '--check'],
      ['--check', '--fixture', path.join(root, '.artifacts', 'upstream-segment-fixture-missing')],
    ]) {
      const result = spawnSync(process.execPath, [path.join(root, 'scripts/audit-upstream-segments.mjs'), ...args], {
        cwd: root, encoding: 'utf8', timeout: 30_000,
      })
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(1)
      expect(result.stdout).toBe('')
      expect(result.stderr).toContain('Upstream segment audit failed:')
      expect(result.stderr.length).toBeLessThan(2_048)
    }
    expect(OUTPUTS.map((file: string) => hash(read(file)))).toEqual(before)
  })

  it.skipIf(!fixturePresent && !fixtureRequired)('reproduces the full record and checks tree membership and sampled blobs independently', () => {
    expect(fixturePresent, 'Restore the pinned fixture or provide PRISM_UPSTREAM_SEGMENT_FIXTURE').toBe(true)
    const generated = generateAudit({ fixture })
    expect(serializeAudit(generated) === read(OUTPUTS[0]), 'Recomputed machine record').toBe(true)
    expect(renderMarkdown(generated) === read(OUTPUTS[1]), 'Recomputed Markdown').toBe(true)
    const tree = git(['ls-tree', '-r', '-z', COMMIT]).toString('utf8').split('\0').filter(Boolean).map(row => {
      const [metadata, file] = row.split('\t')
      const [mode, type, object] = metadata!.split(' ')
      expect(type).toBe('blob')
      return { path: file, mode, object }
    }).sort((a, b) => a.path! < b.path! ? -1 : a.path! > b.path! ? 1 : 0)
    expect(tree).toEqual(files.map(({ path: file, mode, object }) => ({ path: file, mode, object })))
    for (const file of [
      '.gitattributes', 'style.css', PENDING_FILE, 'src/runtime/dom-bus.js',
      'i18n-core.js', 'src/config/schema.cjs', 'smooth-caret.js', 'ui-runtime.js',
      'vendor/wallpaper/recipe-store.mjs', 'vendor/wallpaper/masters/daylight-blinds.avif',
      'vendor/wallpaper/masters/daylight-blinds-depth.png',
    ]) {
      const bytes = git(['show', `${COMMIT}:${file}`])
      const entry = byPath.get(file)!
      expect(bytes.length, file).toBe(entry.bytes)
      expect(hash(bytes), file).toBe(entry.sha256)
      if (entry.kind === 'binary') continue
      const lines = bytes.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(lines.length, file).toBe(entry.lines)
      for (const segment of entry.segments ?? []) if (segment.state === 'reviewed') {
        const suffix = segment.hashMode === 'source-bytes' && (segment.endLine < lines.length || bytes.at(-1) === 10) ? '\n' : ''
        expect(hash(lines.slice(segment.startLine - 1, segment.endLine).join('\n') + suffix)).toBe(segment.sha256)
      }
    }
  })

  it.skipIf(!fixturePresent && !fixtureRequired)('verifies through the CLI with bounded output and no file writes', () => {
    const before = OUTPUTS.map((file: string) => hash(read(file)))
    const result = spawnSync(process.execPath, [
      path.join(root, 'scripts/audit-upstream-segments.mjs'), '--check', '--fixture', fixture,
    ], { cwd: root, encoding: 'utf8', timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toBe('')
    expect(result.stdout).toMatch(/^Verified 750 paths;/)
    expect(result.stdout.length).toBeLessThan(512)
    expect(OUTPUTS.map((file: string) => hash(read(file)))).toEqual(before)
  })
})
