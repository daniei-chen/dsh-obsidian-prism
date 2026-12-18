// Read Git objects only: never execute upstream modules or trust working-tree line endings.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

export const COMMIT = '6a8919dd41ee5db907692d79cbf7094f18787456'
export const TRACKED_PATHS = 750
export const FIXTURE_ROOT = '.artifacts/upstream-prism-audit'
export const OUTPUTS = ['docs/upstream-segment-audit.json', 'docs/upstream-segment-audit.md']
const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const RUNTIME_REVIEW_DOCUMENTS = [
  'font-runtime-review',
  'battery-runtime-review',
  'performance-runtime-review',
  'visual-accents-runtime-review',
  'window-chrome-runtime-review',
  'reading-runtime-review',
  'motion-engine-runtime-review',
  'focus-theme-runtime-review',
  'stream-runtime-review',
  'animated-icons-runtime-review',
  'caret-runtime-review',
  'context-menu-runtime-review',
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
  'dock-bridges-runtime-review',
  'dock-i18n-runtime-review',
  'dock-i18n-v2-runtime-review',
  'dock-system-runtime-review',
  'wallpaper-media-i18n-runtime-review',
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
// This is an explicit evidence allowlist, independent of channel/requirement status.
export const REVIEW_DOCUMENTS = [
  'dom-bus-source-review',
  'snow-enhancer-source-review',
  'wallpaper-runtime-dom-review',
  'wallpaper-recipe-store-review',
  'wallpaper-legacy-config-review',
  'wallpaper-optics-director-review',
  'i18n-core-review',
  'seasonal-next-review',
  'thumbnail-lifecycle-review',
  ...RUNTIME_REVIEW_DOCUMENTS,
  'workbench-code-runtime-review',
  'effort-runtime-review',
  'periodic-runtime-review',
  'periodic-render-scheduling-review',
  'sidebar-flip-followup',
  'winter-bond-runtime-review',
]
const SOURCE_STATUSES = new Set([
  'adapted', 'adapted-with-differences', 'host-specific', 'retained', 'retained-with-owned-lifetime',
  'partial', 'no-active-consumer', 'native-owned', 'reviewed',
])
export const PENDING_FILE = 'src/security/net-guard.mjs'
export const NETWORK_NOTE = 'Unreviewed network source; excluded from the current theme work. No port claim.'
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0

function safeRelative(file) {
  assert.ok(typeof file === 'string' && file.length > 0 && !path.posix.isAbsolute(file)
    && !/[\\:\x00-\x1f]/.test(file) && !file.split('/').some(part => ['.', '..', ''].includes(part)),
  `Unsafe relative path: ${file}`)
  return file
}

export function classifyBlob(bytes) {
  let text
  try {
    // Preserve a UTF-8 BOM and CR bytes; source evidence hashes use LF-separated lines.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return { kind: 'binary', lines: null }
  }
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text)) return { kind: 'binary', lines: null }
  const sourceLines = text === '' ? [] : text.split('\n')
  if (sourceLines.at(-1) === '') sourceLines.pop()
  return { kind: 'text', lines: sourceLines.length, sourceLines }
}

export function readPinnedTree(fixture) {
  const git = args => execFileSync('git', ['-C', fixture, ...args], { maxBuffer: 256 * 1024 * 1024 })
  assert.equal(git(['rev-parse', `${COMMIT}^{commit}`]).toString().trim(), COMMIT, 'Pinned commit unavailable')
  const tree = git(['rev-parse', `${COMMIT}^{tree}`]).toString().trim()
  const entries = git(['ls-tree', '-r', '-l', '-z', COMMIT]).toString('utf8').split('\0').filter(Boolean).map(raw => {
    const tab = raw.indexOf('\t')
    assert.ok(tab > 0, 'Invalid Git tree entry')
    const [mode, type, object, size] = raw.slice(0, tab).trim().split(/\s+/)
    assert.equal(type, 'blob', 'Every tracked path must be a blob; do not omit gitlinks')
    assert.match(mode, /^(100644|100755|120000)$/)
    assert.match(object, /^[a-f0-9]{40}$/)
    assert.match(size, /^\d+$/)
    return { path: safeRelative(raw.slice(tab + 1)), mode, object, bytes: Number(size) }
  }).sort((a, b) => order(a.path, b.path))
  assert.equal(entries.length, TRACKED_PATHS, 'Pinned tree path count changed')
  assert.equal(new Set(entries.map(entry => entry.path)).size, TRACKED_PATHS, 'Duplicate tracked path')

  // Batch once, then respect each binary-safe size header rather than splitting blob bytes.
  const batch = execFileSync('git', ['-C', fixture, 'cat-file', '--batch'], {
    input: entries.map(entry => entry.object).join('\n') + '\n',
    maxBuffer: entries.reduce((sum, entry) => sum + entry.bytes + 128, 1024),
  })
  let offset = 0
  const blobs = new Map()
  for (const entry of entries) {
    const headerEnd = batch.indexOf(10, offset)
    assert.ok(headerEnd >= offset, `Missing blob header: ${entry.path}`)
    assert.equal(batch.subarray(offset, headerEnd).toString(), `${entry.object} blob ${entry.bytes}`)
    const end = headerEnd + 1 + entry.bytes
    assert.equal(batch[end], 10, `Truncated blob: ${entry.path}`)
    const bytes = batch.subarray(headerEnd + 1, end)
    assert.equal(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), entry.object,
      `Git object content mismatch: ${entry.path}`)
    blobs.set(entry.path, bytes)
    offset = end + 1
  }
  assert.equal(offset, batch.length, 'Unexpected batch trailing bytes')
  return { tree, entries, blobs }
}

// Adapt only explicit schemas. Narrative sections and full-file hashes never become line reviews.
export function reviewSources(review, id) {
  assert.equal(review.upstream?.commit ?? review.upstreamCommit, COMMIT, `Evidence commit: ${id}`)
  if (RUNTIME_REVIEW_DOCUMENTS.includes(id)) {
    assert.equal(review.upstreamCommit, COMMIT, `Runtime evidence upstreamCommit: ${id}`)
    assert.equal(review.completeParity, false, `Runtime evidence must not claim complete parity: ${id}`)
    assert.ok(Array.isArray(review.sourceFiles) && review.sourceFiles.length > 0,
      `Runtime evidence requires sourceFiles: ${id}`)
    const seen = new Set()
    for (const source of review.sourceFiles) {
      safeRelative(source.file)
      assert.notEqual(source.file, PENDING_FILE, 'Network source is outside current theme review scope')
      assert.ok(!seen.has(source.file), `Duplicate runtime source: ${id} ${source.file}`)
      seen.add(source.file)
      assert.match(source.sha256, /^[a-f0-9]{64}$/, `Runtime source SHA-256: ${id} ${source.file}`)
      assert.ok(Number.isSafeInteger(source.bytes) && source.bytes >= 0,
        `Runtime source bytes: ${id} ${source.file}`)
      assert.ok(Number.isSafeInteger(source.lines) && source.lines > 0,
        `Runtime source lines: ${id} ${source.file}`)
      assert.ok(Array.isArray(source.segments) && source.segments.length > 0,
        `Runtime source requires explicit segments: ${id} ${source.file}`)
    }
  }
  const sources = []
  const add = (source, pointer) => {
    if (source.segments !== undefined) sources.push({ ...source, pointer })
  }
  if (review.segments !== undefined) add({
    file: review.upstream?.file ?? review.file,
    sha256: review.upstream?.sha256 ?? review.sha256,
    bytes: review.upstream?.bytes ?? review.bytes,
    lines: review.upstream?.lines ?? review.lineCount,
    segments: review.segments,
  }, '')
  for (const key of ['artworkLifecycle', 'sourceFiles']) {
    for (const [index, source] of (review[key] ?? []).entries()) add(source, `/${key}/${index}`)
  }
  for (const [index, source] of (review.upstream?.files ?? []).entries()) add(source, `/upstream/files/${index}`)
  if (id === 'seasonal-next-review' && (review.enhancerSegments || review.supportingSegments)) {
    assert.ok(review.upstream.verification.includes('including the final LF'),
      'Seasonal segment hash convention must explicitly include the final LF')
    const identities = new Map(review.upstream.files.map((source, index) =>
      [source.file, { ...source, sourcePointer: `/upstream/files/${index}` }]))
    const groups = new Map()
    const append = (file, segment, pointer) => {
      assert.ok(identities.has(file), `Missing seasonal source identity: ${file}`)
      if (!groups.has(file)) groups.set(file, { ...identities.get(file), hashMode: 'source-bytes', segments: [] })
      groups.get(file).segments.push({ ...segment, pointer })
    }
    for (const [index, segment] of (review.enhancerSegments ?? []).entries()) {
      append('src/runtime/holiday-snow-enhancer.js', segment, `/enhancerSegments/${index}`)
    }
    for (const [index, segment] of (review.supportingSegments ?? []).entries()) {
      append(segment.file, segment, `/supportingSegments/${index}`)
    }
    sources.push(...groups.values())
  }
  return sources
}

export function readReviews(root) {
  const documents = []
  const candidates = []
  for (const id of REVIEW_DOCUMENTS) {
    const file = `docs/upstream-evidence/${id}.json`
    let bytes
    try { bytes = readFileSync(path.join(root, file)) } catch (error) {
      throw new Error(`Required upstream evidence unavailable: ${file} (${error.code})`, { cause: error })
    }
    const review = JSON.parse(bytes.toString('utf8'))
    const sources = reviewSources(review, id)
    documents.push({ id, path: file, sha256: sha256(bytes), candidateSources: sources.length,
      ...(!sources.length ? { note: 'No explicit hashed line segments; narrative sections grant no coverage.' } : {}),
    })
    for (const source of sources) {
      safeRelative(source.file)
      assert.notEqual(source.file, PENDING_FILE, 'Network source is outside current theme review scope')
      assert.ok(Array.isArray(source.segments), `Invalid evidence segments: ${id} ${source.file}`)
      for (const segment of source.segments) {
        // Seasonal findings explicitly review source and owner boundaries without per-range native mappings.
        if (id !== 'seasonal-next-review') assert.ok(Array.isArray(segment.nativeFiles) && segment.nativeFiles.length > 0,
          `Missing native mapping: ${id} ${source.file}`)
        for (const nativeFile of segment.nativeFiles ?? []) {
          assert.ok(statSync(path.join(root, safeRelative(nativeFile))).isFile(), `Missing mapping: ${nativeFile}`)
        }
      }
      candidates.push({ ...source, evidence: id })
    }
  }
  return { documents, candidates }
}

// Validate every candidate, including overlapping documents that will not be selected.
export function importReviewSegments(bytes, source) {
  const label = `${source.evidence} ${source.file}`
  assert.equal(sha256(bytes), source.sha256, `Evidence file hash: ${label}`)
  if (source.bytes !== undefined) assert.equal(bytes.length, source.bytes, `Evidence bytes: ${label}`)
  const content = classifyBlob(bytes)
  assert.equal(content.kind, 'text', `Line evidence requires text: ${label}`)
  assert.equal(content.lines, source.lines, `Evidence line count: ${label}`)
  assert.ok(Array.isArray(source.segments) && source.segments.length > 0, `Empty evidence: ${label}`)
  const hashMode = source.hashMode ?? 'lines-lf'
  assert.ok(['lines-lf', 'source-bytes'].includes(hashMode), `Unsupported segment hash convention: ${label}`)
  const fullRuntimeReview = RUNTIME_REVIEW_DOCUMENTS.includes(source.evidence)
  let previousEnd = 0
  const imported = source.segments.map((segment, index) => {
    const { startLine, endLine, sha256: digest, status } = segment
    const mapping = segment.mapping ?? (source.evidence === 'seasonal-next-review' ? segment.finding : undefined)
    assert.ok(Number.isSafeInteger(startLine) && Number.isSafeInteger(endLine)
      && startLine > previousEnd && endLine >= startLine && endLine <= content.lines,
    `Invalid/overlapping evidence range: ${label} segment ${index}`)
    if (fullRuntimeReview) {
      assert.equal(startLine, previousEnd + 1, `Runtime review coverage gap: ${label} segment ${index}`)
      assert.ok(SOURCE_STATUSES.has(status), `Runtime review requires source status: ${label} segment ${index}`)
      assert.ok(Array.isArray(segment.nativeFiles) && segment.nativeFiles.length > 0,
        `Missing native mapping: ${label} segment ${index}`)
      for (const file of segment.nativeFiles) safeRelative(file)
    }
    assert.ok(typeof mapping === 'string' && mapping.trim().length > 0, `Missing mapping: ${label}`)
    if (status !== undefined) assert.ok(SOURCE_STATUSES.has(status), `Unsupported source status: ${label}: ${status}`)
    const text = content.sourceLines.slice(startLine - 1, endLine).join('\n')
      + (hashMode === 'source-bytes' && (endLine < content.lines || bytes.at(-1) === 10) ? '\n' : '')
    assert.equal(sha256(Buffer.from(text)), digest,
      `Evidence segment hash: ${label} segment ${index}`)
    previousEnd = endLine
    return {
      startLine, endLine, state: 'reviewed', sha256: digest,
      evidence: source.evidence, pointer: segment.pointer ?? `${source.pointer}/segments/${index}`,
      ...(source.sourcePointer ? { sourcePointer: source.sourcePointer } : {}),
      ...(hashMode === 'source-bytes' ? { hashMode } : {}),
      ...(status === undefined ? {} : { sourceStatus: status }),
    }
  })
  if (fullRuntimeReview) assert.equal(previousEnd, content.lines, `Runtime review trailing gap: ${label}`)
  return imported
}

export function coverLines(lines, reviewed = []) {
  assert.ok(Number.isSafeInteger(lines) && lines >= 0, 'Invalid text line count')
  const segments = []
  let next = 1
  for (const segment of reviewed) {
    assert.ok(Number.isSafeInteger(segment.startLine) && Number.isSafeInteger(segment.endLine)
      && segment.startLine >= next && segment.endLine >= segment.startLine && segment.endLine <= lines,
    'Invalid/overlapping coverage range')
    assert.equal(segment.state, 'reviewed', 'Only explicit reviews may supply coverage')
    if (segment.startLine > next) segments.push({ startLine: next, endLine: segment.startLine - 1, state: 'unreviewed' })
    segments.push(segment)
    next = segment.endLine + 1
  }
  if (next <= lines) segments.push({ startLine: next, endLine: lines, state: 'unreviewed' })
  return segments
}

export const inventoryDigest = files => sha256(files.map(file => [
  file.path, file.mode, file.object, file.sha256, file.bytes, file.kind, file.lines ?? '-',
].join('\0')).join('\n'))

/** Preserve disjoint partial reviews without promoting narrative or overlapping ranges. */
export function mergeReviewedSources(sources) {
  const ranked = sources.map((segments, index) => ({ segments, index,
    lines: segments.reduce((total, segment) => total + segment.endLine - segment.startLine + 1, 0),
  })).sort((a, b) => b.lines - a.lines || b.segments.length - a.segments.length || a.index - b.index)
  const merged = []
  for (const { segments } of ranked) for (const segment of segments) {
    const overlaps = merged.filter(existing => existing.startLine <= segment.endLine && existing.endLine >= segment.startLine)
    if (!overlaps.length) { merged.push(segment); continue }
    // Never invent a clipped source hash/provenance pointer or silently discard
    // partly uncovered lines. Equivalent ranges retain the fuller/finer source.
    let next = segment.startLine
    for (const existing of overlaps.sort((a, b) => a.startLine - b.startLine)) {
      if (existing.startLine > next) break
      next = Math.max(next, existing.endLine + 1)
    }
    assert.ok(next > segment.endLine,
      `Partially overlapping source evidence requires explicit refinement: ${segment.evidence} ${segment.startLine}-${segment.endLine}`)
  }
  return merged.sort((a, b) => a.startLine - b.startLine)
}

export function generateAudit({ root = ROOT, fixture = path.resolve(root, FIXTURE_ROOT) } = {}) {
  const { tree, entries, blobs } = readPinnedTree(fixture)
  const { documents, candidates } = readReviews(root)
  const sourceSets = new Map()
  for (const source of candidates) {
    assert.ok(blobs.has(source.file), `Evidence path outside pinned tree: ${source.file}`)
    const segments = importReviewSegments(blobs.get(source.file), source)
    if (!sourceSets.has(source.file)) sourceSets.set(source.file, [])
    sourceSets.get(source.file).push(segments)
  }
  const selected = new Map([...sourceSets].map(([file, sources]) => [file, mergeReviewedSources(sources)]))
  const files = entries.map(entry => {
    const bytes = blobs.get(entry.path)
    const { kind, lines } = classifyBlob(bytes)
    const segments = kind === 'text' ? coverLines(lines, selected.get(entry.path)) : []
    const reviewed = segments.filter(segment => segment.state === 'reviewed')
    const reviewState = reviewed.length === 0 ? 'unreviewed'
      : segments.every(segment => segment.state === 'reviewed') ? 'reviewed' : 'partially-reviewed'
    return {
      ...entry, sha256: sha256(bytes), kind, lines, reviewState,
      ...(segments.length ? { segments } : {}),
      ...(entry.path === PENDING_FILE ? { note: NETWORK_NOTE } : {}),
    }
  })
  assert.equal(files.find(file => file.path === PENDING_FILE)?.reviewState, 'unreviewed')
  const summary = {
    trackedPaths: files.length, bytes: 0, textFiles: 0, binaryFiles: 0, textLines: 0,
    reviewedFiles: 0, partiallyReviewedFiles: 0, unreviewedFiles: 0,
    reviewedSegments: 0, reviewedLines: 0, unreviewedLines: 0,
  }
  for (const file of files) {
    summary.bytes += file.bytes
    summary[file.kind === 'text' ? 'textFiles' : 'binaryFiles']++
    summary.textLines += file.lines ?? 0
    summary[{ reviewed: 'reviewedFiles', 'partially-reviewed': 'partiallyReviewedFiles', unreviewed: 'unreviewedFiles' }[file.reviewState]]++
    for (const segment of file.segments ?? []) {
      summary[segment.state === 'reviewed' ? 'reviewedLines' : 'unreviewedLines'] += segment.endLine - segment.startLine + 1
      if (segment.state === 'reviewed') summary.reviewedSegments++
    }
  }
  return {
    schemaVersion: 5,
    upstream: { commit: COMMIT, tree, fixtureRoot: FIXTURE_ROOT, trackedPaths: TRACKED_PATHS },
    completeParity: false,
    scope: 'Exhaustive pinned-tree inventory. Audited source counts only; no whole-file port, runtime parity or native acceptance claim.',
    inventorySha256: inventoryDigest(files),
    summary, evidence: documents, files,
  }
}

// Keep the per-line digests and evidence pointers inspectable, without
// repeating the same property names for every reviewed interval.
const RANGE_KEYS = ['startLine', 'endLine', 'state', 'sha256', 'evidence', 'pointer', 'sourceStatus', 'sourcePointer', 'hashMode']

function packRange(segment) {
  const tuple = RANGE_KEYS.map(key => segment[key])
  while (tuple.length && tuple.at(-1) === undefined) tuple.pop()
  assert.deepEqual(unpackRange(tuple), segment, 'Unexpected segment field')
  return tuple
}

function unpackRange(tuple) {
  assert.ok(Array.isArray(tuple) && tuple.length >= 3 && tuple.length <= RANGE_KEYS.length, 'Invalid range tuple')
  return Object.fromEntries(tuple.flatMap((value, index) => value == null ? [] : [[RANGE_KEYS[index], value]]))
}

// Evidence ids repeat across hundreds of segments. Reference the same ordered,
// hash-bound evidence list already carried by this document. Keep v2/v3 readable.
function packReference(segment, evidence) {
  const tuple = packRange(segment)
  if (segment.evidence !== undefined) {
    const index = evidence.findIndex(item => item.id === segment.evidence)
    assert.ok(index >= 0, 'Missing range evidence')
    tuple[4] = index
  }
  const common = /^\/sourceFiles\/(0|[1-9]\d*)\/segments\/(0|[1-9]\d*)$/.exec(segment.pointer ?? '')
  if (common) tuple[5] = [Number(common[1]), Number(common[2])]
  return tuple
}

function unpackReference(tuple, evidence) {
  const range = unpackRange(tuple)
  if (range.state === 'reviewed' || range.evidence !== undefined) {
    const i = range.evidence
    assert.ok(Number.isInteger(i) && i >= 0 && i < evidence.length, 'Invalid range evidence index')
    range.evidence = evidence[i].id
  }
  if (Array.isArray(range.pointer)) {
    assert.ok(range.pointer.length === 2 && range.pointer.every(n => Number.isSafeInteger(n) && n >= 0), 'Invalid range pointer')
    range.pointer = `/sourceFiles/${range.pointer[0]}/segments/${range.pointer[1]}`
  }
  return range
}

// Schema 5: stable ordinal tables independent of the allowed-status set. Each
// digest retains all 32 bytes. Reject noncanonical encodings, not just bad lengths.
const REVIEW_STATES = ['unreviewed', 'reviewed']
const SOURCE_CODES = [
  'adapted', 'adapted-with-differences', 'host-specific', 'retained', 'retained-with-owned-lifetime',
  'partial', 'no-active-consumer', 'native-owned', 'reviewed',
]
function packCompact(segment, evidence) {
  const tuple = packReference(segment, evidence)
  tuple[2] = REVIEW_STATES.indexOf(segment.state)
  if (segment.sourceStatus != null) tuple[6] = SOURCE_CODES.indexOf(segment.sourceStatus)
  if (segment.sha256 != null) tuple[3] = Buffer.from(segment.sha256, 'hex').toString('base64url')
  assert.deepEqual(unpackCompact(tuple, evidence), segment, 'Unexpected compact segment')
  return tuple
}
function unpackCompact(tuple, evidence) {
  assert.ok(Array.isArray(tuple), 'Invalid compact range')
  const fields = tuple.slice()
  for (const [slot, table] of [[2, REVIEW_STATES], [6, SOURCE_CODES]]) {
    if (slot === 6 && fields[slot] == null) continue
    const code = fields[slot]
    assert.ok(Number.isInteger(code) && code >= 0 && code < table.length, 'Invalid review code')
    fields[slot] = table[code]
  }
  if (fields[2] === 'reviewed' || fields[3] != null) {
    const hash = fields[3]
    assert.ok(typeof hash === 'string' && hash.length === 43, 'Invalid range digest')
    const bytes = Buffer.from(hash, 'base64url')
    assert.ok(bytes.length === 32 && bytes.toString('base64url') === hash, 'Invalid range digest')
    fields[3] = bytes.toString('hex')
  }
  return unpackReference(fields, evidence)
}

export function serializeAudit(audit) {
  // A wholly unreviewed file has one unambiguous range. Keep that implicit
  // on disk and retain every explicit range for partial and complete reviews.
  const { files, ...header } = audit
  return JSON.stringify(header, null, 2).slice(0, -2) + ',\n  "files": [\n'
    + files.map(({ segments, ...file }) => {
      if (file.reviewState !== 'unreviewed') {
        const ranges = audit.schemaVersion === 5 ? segments.map(segment => packCompact(segment, audit.evidence))
          : audit.schemaVersion === 4 ? segments.map(segment => packReference(segment, audit.evidence))
          : audit.schemaVersion === 3 ? segments.map(packRange) : segments
        return JSON.stringify({ ...file, segments: ranges })
      }
      assert.deepEqual(segments ?? [], file.lines ? coverLines(file.lines) : [], `Unexpected implicit segment: ${file.path}`)
      return JSON.stringify(file)
    }).join(',\n') + '\n  ]\n}\n'
}

export function parseAudit(json) {
  const audit = JSON.parse(json)
  assert.ok([2, 3, 4, 5].includes(audit.schemaVersion), 'Unsupported source audit schema')
  for (const file of audit.files) {
    if (audit.schemaVersion === 5 && file.segments) file.segments = file.segments.map(tuple => unpackCompact(tuple, audit.evidence))
    if (audit.schemaVersion === 4 && file.segments) file.segments = file.segments.map(tuple => unpackReference(tuple, audit.evidence))
    if (audit.schemaVersion === 3 && file.segments) file.segments = file.segments.map(unpackRange)
    if (file.reviewState === 'unreviewed' && file.lines && !Object.hasOwn(file, 'segments')) {
      file.segments = coverLines(file.lines)
    }
  }
  return audit
}

export function renderMarkdown(audit) {
  const s = audit.summary
  const evidenceRows = audit.evidence.map(item =>
    `| [${item.id}](upstream-evidence/${item.id}.json) | ${item.candidateSources}${item.note ? ' (awaiting exact segments)' : ''} | \`${item.sha256}\` |`).join('\n')
  const reviewedRows = audit.files.filter(file => file.reviewState !== 'unreviewed').map(file =>
    `| \`${file.path}\` | ${file.lines} | ${file.segments.filter(segment => segment.state === 'reviewed').length} | ${file.reviewState} |`).join('\n')
  return `# Pinned upstream source segment inventory

The [machine record](upstream-segment-audit.json) inventories all **${s.trackedPaths} tracked paths** at Obsidian Prism commit \`${COMMIT}\`, tree \`${audit.upstream.tree}\`. It includes source, assets, tests, documentation and tooling. Inventory SHA-256: \`${audit.inventorySha256}\`.

| Measure | Count |
| --- | ---: |
| Tracked bytes | ${s.bytes} |
| Text / binary files | ${s.textFiles} / ${s.binaryFiles} |
| Text lines | ${s.textLines} |
| Files with every line explicitly reviewed | ${s.reviewedFiles} |
| Files with partially reviewed lines | ${s.partiallyReviewedFiles} |
| Unreviewed files | ${s.unreviewedFiles} |
| Imported reviewed segments | ${s.reviewedSegments} |
| Reviewed / unreviewed text lines | ${s.reviewedLines} / ${s.unreviewedLines} |

Schema 5 stores range SHA-256 values as unpadded base64url. State and source status use zero-based indices into [${REVIEW_STATES.join(', ')}] and [${SOURCE_CODES.join(', ')}] respectively. It stores ranges as tuples in this order: ${RANGE_KEYS.join(', ')}. Evidence uses zero-based indices into the evidence list; [file, segment] expands to /sourceFiles/{file}/segments/{segment}. Other pointers stay literal. Trailing absent fields are omitted. Use \`parseAudit\` to expand these or read schema 2, 3 and 4 records. Entirely unreviewed files retain their implicit full range. Partial reviews retain explicit gaps and all reviewed segments retain their evidence and hashes.

**Review coverage describes existing source evidence. It does not establish that a file is fully ported.** \`completeParity\` remains \`false\`. The existing [channel ledger](upstream-channels.json), matching filenames, native module names, whole-file hashes and installed acceptance alone do not grant reviewed status. No state from that ledger is imported or changed.

\`${PENDING_FILE}\` remains **unreviewed** and outside the current theme work; no network port is claimed. Counts describe audited source ranges only and make no native acceptance claim. The remaining executable theme ranges still require explicit evidence; this inventory does not declare them all audited. Binary assets, including the two wallpaper assets with separate byte-match evidence, remain unreviewed under this line-segment review policy.

## Reproduce and verify

Run from this repository with Node.js 24+ and the pinned Git object database available at \`${FIXTURE_ROOT}\`:

\`\`\`sh
node scripts/audit-upstream-segments.mjs --write
node scripts/audit-upstream-segments.mjs --check
node scripts/test.mjs tests/upstream-segment-audit.spec.ts
\`\`\`

The default command computes a short summary without writing. \`--write\` regenerates only these two audit documents. \`--check\` recomputes the inventory and compares both canonical documents, exits nonzero for stale output or invalid evidence, and prints only a short result. Use \`--fixture <path>\` for another Git checkout containing the same pinned commit. The checkout's HEAD and working files are not inputs. Nothing is fetched and no upstream code is executed. Missing objects or evidence fail explicitly. No timestamps, absolute paths or local HEAD values enter the outputs.

## Record and coverage rules

Each path records Git mode/object ID, byte length, byte-exact SHA-256, \`kind\`, \`lines\` and \`reviewState\`. Git blobs are read in one binary-safe batch and verified against their Git object IDs. Paths appear once in deterministic ordinal order; the inventory digest hashes each row's path, mode, object, SHA-256, bytes, kind and line count separated by NULs, with LF between rows and no final LF. Binary line counts use \`-\` in that digest.

Text means strict valid UTF-8 with no ASCII control characters other than TAB, LF, FF and CR. A UTF-8 BOM is preserved. Empty text has zero lines; otherwise count LF-delimited lines, omitting only the empty token after a final LF. CR bytes are preserved. Binary files have \`lines: null\` and no source-line segments. Empty files remain unreviewed and have no invented line range.

Every nonempty text file is partitioned into inclusive, one-based, nonoverlapping segments covering lines 1 through \`lines\` exactly once. Gaps around explicit reviews become \`unreviewed\` segments. Reviewed segments carry a SHA-256 of the selected original lines joined with LF, without an added final LF by default. Seasonal-next evidence explicitly includes the original final LF where present; those imported ranges record \`hashMode: source-bytes\`. Conventions are selected from the explicit schema, never inferred by trying hashes. Their \`evidence\` ID and RFC 6901 \`pointer\` identify the exact existing segment. An optional \`sourcePointer\` identifies its separate whole-file identity. \`sourceStatus\`, when present, preserves the evidence's wording, including partial, native-owned and no-active-consumer; it is independent of review state. A missing source status stays absent.

Only the ${audit.evidence.length} documents below may supply segments. Before import, every candidate's pinned commit, whole-file SHA-256, declared bytes where present, line count, ordered disjoint ranges, segment SHA-256 and mapping are checked. Declared native paths must exist. Seasonal source findings also qualify without inventing a per-range native mapping or status. This also validates candidates superseded by a finer review. Entries lacking explicit hashed segments, including narrative \`reviewedSections\`, grant no reviewed coverage. Supported exact layouts include root \`segments\`, \`sourceFiles\`, \`artworkLifecycle\`, \`upstream.files[].segments\` and the seasonal \`enhancerSegments\`/\`supportingSegments\` arrays. For duplicate source reviews, greater reviewed-line coverage takes priority, then finer partitions, then document order. Disjoint exact ranges from separate partial reviews are retained with their original hashes and provenance. Fully covered overlapping ranges are not counted twice; ambiguous partial overlap fails and requires explicit refinement. No clipped range or replacement hash is invented. Evidence document hashes bind the exact mapping and limitations used; they do not hash or certify the current native implementation. Evidence documents remain read-only; a worker's later edit invalidates \`--check\` until regeneration and validation succeed.

| Allowed existing evidence | Candidate source records | Evidence SHA-256 |
| --- | ---: | --- |
${evidenceRows}

## Paths with imported review segments

The complete 750-path list and all unreviewed ranges are in the machine record. The rows below identify only paths with imported explicit reviews; a \`reviewed\` row asserts line coverage, with implementation differences and host boundaries retained in its source evidence.

| Upstream path | Text lines | Reviewed segments | Review state |
| --- | ---: | ---: | --- |
${reviewedRows}
`
}

export function verifyOutputs(audit, root = ROOT) {
  const expected = [serializeAudit(audit), renderMarkdown(audit)]
  for (const [index, file] of OUTPUTS.entries()) {
    assert.equal(readFileSync(path.join(root, file), 'utf8') === expected[index], true,
      `Stale ${file}; regenerate with node scripts/audit-upstream-segments.mjs --write`)
  }
}

function main() {
  const { values } = parseArgs({ options: {
    write: { type: 'boolean' }, check: { type: 'boolean' },
    fixture: { type: 'string' }, help: { type: 'boolean' },
  } })
  assert.ok(!(values.write && values.check), 'Choose --write or --check')
  if (values.help) {
    console.log('Usage: node scripts/audit-upstream-segments.mjs [--write | --check] [--fixture <path>]')
    return
  }
  const audit = generateAudit({ fixture: path.resolve(ROOT, values.fixture ?? FIXTURE_ROOT) })
  if (values.write) {
    writeFileSync(path.join(ROOT, OUTPUTS[0]), serializeAudit(audit))
    writeFileSync(path.join(ROOT, OUTPUTS[1]), renderMarkdown(audit))
  }
  if (values.check) verifyOutputs(audit)
  const s = audit.summary
  console.log(`${values.check ? 'Verified' : values.write ? 'Wrote' : 'Inventoried'} ${s.trackedPaths} paths; `
    + `${s.textFiles} text / ${s.binaryFiles} binary; ${s.reviewedSegments} reviewed segments; `
    + `${s.reviewedLines}/${s.textLines} reviewed text lines; ${s.unreviewedFiles} unreviewed files.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main() } catch (error) {
    console.error(`Upstream segment audit failed: ${error.message}`)
    process.exitCode = 1
  }
}
