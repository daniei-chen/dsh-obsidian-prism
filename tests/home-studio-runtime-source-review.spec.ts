// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { transform } from 'lightningcss'
import { describe, expect, it } from 'vitest'
import homeExpand from '../src/theme/client/runtime/upstream-home-expand.cjs'
import { buildHomeStudioCache, HOME_STUDIO_LOCAL_CHAR_BUDGET } from '../src/theme/client/runtime/home-studio-storage.ts'
import { buildSummaryFallbackRollup, quotaForecast, quotaRemaining, quotaWindows } from '../src/theme/client/runtime/usage-core.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const available = existsSync(resolve(fixture, '.git'))
const required = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
type Api = Record<string, any>
function source(file: string) {
  const raw = execFileSync('git', ['-C', fixture, 'show', `${PIN}:${file}`], { encoding: null })
  const module = { exports: {} as Api }
  const scope: Api = { module, Date }
  runInNewContext(raw.toString('utf8'), scope, { timeout: 1000 })
  return { raw, core: module.exports, scope }
}

describe.skipIf(!available && !required)('pinned beta.10 Home Studio raw source and actual behavior', () => {
  it('covers all 684 lines with contiguous, disjoint raw-blob segment hashes and existing native mappings', () => {
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/home-studio-runtime-review.json'), 'utf8'))
    expect(review).toMatchObject({ schemaVersion: 1, upstreamCommit: PIN, completeParity: false })
    expect(review.sourceFiles).toHaveLength(2)
    let covered = 0
    for (const file of review.sourceFiles) {
      const { raw } = source(file.file)
      const lines = raw.toString('utf8').split('\n'); if (lines.at(-1) === '') lines.pop()
      expect(file.bytes).toBe(raw.length)
      expect(file.lines).toBe(lines.length)
      expect(file.sha256).toBe(sha(raw))
      let next = 1
      for (const segment of file.segments) {
        expect(segment.startLine).toBe(next)
        expect(segment.endLine).toBeGreaterThanOrEqual(next)
        expect(segment.sha256).toBe(sha(lines.slice(next - 1, segment.endLine).join('\n')))
        expect(['retained', 'adapted', 'adapted-with-differences', 'native-owned', 'no-active-consumer', 'partial']).toContain(segment.status)
        expect(segment.behavior.length).toBeGreaterThan(15)
        expect(segment.mapping.length).toBeGreaterThan(50)
        expect(segment.nativeFiles.length).toBeGreaterThan(0)
        for (const path of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(path)), path).toBe(true)
        next = segment.endLine + 1
      }
      expect(next).toBe(lines.length + 1)
      covered += lines.length
    }
    expect(covered).toBe(684)
  })

  it('retains the exact expand body, all nine dictionaries and CSS while avoiding global installation', () => {
    const { core, raw } = source('src/runtime/home-studio-expand.js')
    const native = readFileSync(resolve('src/theme/client/runtime/upstream-home-expand.cjs'), 'utf8').replace(/\r\n/g, '\n')
    expect(native.split('\n').slice(4).join('\n').trimEnd().replace(
      '  // Native Harness imports the private factory; no window-global registration.', '  G.__agPrismHomeExpand = api;',
    )).toBe(raw.toString('utf8').trimEnd())
    expect(homeExpand.EXPAND_I18N).toEqual(core.EXPAND_I18N)
    expect(homeExpand.EXPAND_CSS).toBe(core.EXPAND_CSS)
    const module = { exports: {} }
    const scope: Api = { module }
    runInNewContext(native, scope, { timeout: 1000 })
    expect(scope.__agPrismHomeExpand).toBeUndefined()
    for (const lang of ['en-US', 'zh-HK', 'yue_HK', 'zh_Hant', 'ZH-tw', 'ja-JP', 'ko-KR', 'es', 'fr', 'de', 'tr', 'unknown']) {
      expect(homeExpand.normalizeExpandLang(lang)).toBe(core.normalizeExpandLang(lang))
      expect(homeExpand.getExpandStrings(lang)).toEqual(core.getExpandStrings(lang))
    }
  })

  it('compares the actual quota-track resolver with native provider facts, including reset ownership differences', () => {
    const { core } = source('src/runtime/home-studio-expand.js')
    const now = Date.now()
    const group = { id: 'native', name: 'Native', fiveHour: { remaining: .35, resetAt: now + 3_600_000 }, weekly: { remaining: .15, resetAt: now - 1 } }
    const usage = { quotaRemaining, quotaWindows, quotaForecast }
    expect(homeExpand.resolvePoolTracks(usage, group, now)).toEqual(core.resolvePoolTracks(usage, group, now))
    expect(homeExpand.resolvePoolTracks(usage, group, now)).toEqual([
      { windowKey: '5h', remaining: .35, resetInMs: 3_600_000 }, { windowKey: 'weekly', remaining: .15, resetInMs: 0 },
    ])
    expect(homeExpand.resolvePoolTracks(usage, { id: 'unknown', fiveHour: { resetAt: now - 1 } }, now)).toEqual([])
  })

  it('matches upstream selection of the full retained set but deliberately keeps native hot records and lineage intact', () => {
    const { core } = source('src/runtime/home-studio-storage.js')
    expect(core.LS_CHAR_BUDGET).toBe(HOME_STUDIO_LOCAL_CHAR_BUDGET)
    const now = Date.now()
    const records = Array.from({ length: 1200 }, (_, i) => {
      const rec = buildSummaryFallbackRollup({ sessionId: `native-${i}`, updatedAt: now + i * 1000, cwd: 'c:/native',
        origin: i < 300 ? undefined : 'subagent', projections: { values: { tokenUsage: { uncachedInputTokens: 10 } } } })!
      return [rec.sessionId, { ...rec, historySeq: i, historyVersion: 3 as const }] as const
    })
    const foreign = records.map(([id, rec]) => [id, { ...rec, cascadeId: id, workspace: rec.cwd, lastModifiedSec: rec.updatedAt / 1000 }])
    // A plain object crosses the VM boundary; a host Map fails the oracle's instanceof Map.
    const upstream = core.buildTieredLocalPayload(Object.fromEntries(foreign), { maxRecords: 600 })
    const native = buildHomeStudioCache(records)
    expect(new Set(Object.keys(JSON.parse(native.full)))).toEqual(new Set(upstream.fullEntries.map(([id]: [string]) => id)))
    expect(native.local.length).toBeLessThanOrEqual(HOME_STUDIO_LOCAL_CHAR_BUDGET)
    expect(upstream.json.length).toBeLessThanOrEqual(HOME_STUDIO_LOCAL_CHAR_BUDGET)
    expect(upstream.coldCount).toBeGreaterThan(0)
    for (const rec of Object.values(JSON.parse(native.local)) as any[]) {
      expect(rec.sessionId.startsWith('native-')).toBe(true)
      expect(rec.historyVersion).toBe(3)
      expect(rec._cold).toBeUndefined()
    }
  })

  it('matches upstream motion guards, 240ms expansion and 110+190ms collapse with per-panel cancellation', () => {
    const { core } = source('src/runtime/home-studio-expand.js')
    function run(api: Api, attrs: Record<string, string> = {}, reduced = false) {
      const timers = new Map<number, { fn: () => void; ms: number }>()
      const frames = new Map<number, () => void>()
      let expanded = false, id = 0, commits = 0
      const attributes = new Map<string, string>()
      const panel = {
        style: {} as Record<string, string>, offsetWidth: 0,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: expanded ? 820 : 520, height: 300 }),
        setAttribute: (key: string, value: string) => attributes.set(key, value), removeAttribute: (key: string) => attributes.delete(key),
        querySelector: (selector: string) => selector === '.ag-cs-hs-side' && expanded ? {} : null,
      }
      const win = {
        requestAnimationFrame: (fn: () => void) => { frames.set(++id, fn); return id }, cancelAnimationFrame: (key: number) => frames.delete(key),
        setTimeout: (fn: () => void, ms: number) => { timers.set(++id, { fn, ms }); return id }, clearTimeout: (key: number) => timers.delete(key),
        matchMedia: () => ({ matches: reduced }),
      }
      const doc = { documentElement: { getAttribute: (key: string) => attrs[key] ?? null } }
      const first = api.animatePanelToggle(panel, true, () => { expanded = true; commits++ }, doc, win)
      const firstStyle = { ...panel.style }
      for (const [key, fn] of frames) { frames.delete(key); fn() }
      const second = api.animatePanelToggle(panel, false, () => { expanded = false; commits++ }, doc, win)
      const durations = [...timers.values()].map(t => t.ms)
      api.cancelPanelAnim(panel, win)
      return { first, firstStyle, second, durations, commits, frames: frames.size, timers: timers.size, attributes: [...attributes], finalStyle: panel.style }
    }
    for (const [attrs, rm] of [[{}, false], [{ 'data-ag-cs-motion': 'off' }, false], [{ 'data-ag-cs-perf-mode': 'performance' }, false],
      [{ 'data-ag-cs-battery-saving': '1' }, false], [{}, true], [{ 'data-ag-cs-ignore-rm': '1' }, true]] as const) {
      expect(run(homeExpand as Api, attrs, rm)).toEqual(run(core, attrs, rm))
    }
    expect(run(homeExpand as Api)).toMatchObject({ first: { animated: true, durationMs: 240 }, second: { animated: true, durationMs: 300 }, durations: [118], frames: 0, timers: 0 })
  })
})

it('parses the scoped Home Studio motion/track CSS with the packaging CSS parser', () => {
  const css = readFileSync(resolve('src/theme/client/ui/HomeStudio.module.css'))
  const result = transform({ filename: 'HomeStudio.module.css', code: css, cssModules: true })
  expect(result.code.length).toBeGreaterThan(0)
  expect(result.exports?.quotaEta).toBeDefined()
})
