// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism behavior oracle; native adaptation review 2026-12-12.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  detentTargetIndex, pctFromIndex, indexFromPct, knobOffsetOf, motionStep, releaseIndexFor,
  readEffortSliderSettings, type EffortMotionState,
} from '../src/theme/client/runtime/effort-slider.ts'
import { EFFORT_SETTINGS_I18N } from '../src/theme/client/runtime/upstream-effort-i18n.cjs'

const commit = '6a8919dd41ee5db907692d79cbf7094f18787456'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const available = existsSync(resolve(fixture, 'vendor/effort-slider/upstream-client.js'))
const required = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
function source(file: string): Buffer {
  return execFileSync('git', ['-C', fixture, 'show', `${commit}:${file}`], { encoding: null })
}
function lines(bytes: Buffer): string[] {
  const result = bytes.toString('utf8').split('\n')
  if (result.at(-1) === '') result.pop()
  return result
}

describe.skipIf(!available && !required)('pinned effort source review', () => {
  it('binds every declared reviewed range to raw git show bytes without claiming complete ui-runtime coverage', () => {
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/effort-runtime-review.json'), 'utf8'))
    expect(review.upstreamCommit).toBe(commit)
    expect(review.completeParity).toBe(false)
    for (const file of review.sourceFiles) {
      const bytes = source(file.file)
      expect(file.sha256).toBe(hash(bytes))
      expect(file.bytes).toBe(bytes.length)
      const content = lines(bytes)
      expect(file.lines).toBe(content.length)
      let end = 0
      for (const segment of file.segments) {
        expect(segment.startLine).toBeGreaterThan(end)
        expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
        expect(segment.endLine).toBeLessThanOrEqual(content.length)
        expect(segment.sha256).toBe(hash(content.slice(segment.startLine - 1, segment.endLine).join('\n')))
        end = segment.endLine
      }
      if (file.file === 'ui-runtime.js') {
        expect(file.partialReview).toBe(true)
        expect(file.segments.reduce((count: number, segment: { startLine: number; endLine: number }) => count + segment.endLine - segment.startLine + 1, 0))
          .toBeLessThan(content.length)
      }
    }
  })

  it('matches actual pinned detents, offsets, physics, release projection and legacy normalization', () => {
    const content = lines(source('vendor/effort-slider/upstream-client.js'))
    const oracle = runInNewContext(`${content[8]}\n${content.slice(45, 182).join('\n')}
      ({detentTargetIndex,pctFromIndex,indexFromPct,knobOffsetOf,motionStep,releaseIndexFor,normalizeSettings})`, { globalRoot: {} })
    for (const count of [1, 2, 5, 7]) {
      for (let index = -1; index <= count; index++) {
        expect(pctFromIndex(index, count)).toBe(oracle.pctFromIndex(index, count))
        for (const position of [-0.1, 0, 0.1, 1 / 3, 0.5, 2 / 3, 1, 1.1]) {
          expect(detentTargetIndex(index, position, count)).toBe(oracle.detentTargetIndex(index, position, count))
          expect(indexFromPct(position, count)).toBe(oracle.indexFromPct(position, count))
          expect(knobOffsetOf(position)).toBe(oracle.knobOffsetOf(position))
          for (const idle of [0, 0.05, 0.1, 0.25]) {
            expect(releaseIndexFor(position, 1.4, idle, count)).toBe(oracle.releaseIndexFor(position, 1.4, idle, count))
          }
        }
      }
    }
    const native: EffortMotionState = { x: 0, target: 1, v: 0, a: 0 }
    const upstream = { ...native }
    for (let frame = 0; frame < 160; frame++) {
      if (frame === 20) native.target = upstream.target = 0.3
      if (frame === 40) native.target = upstream.target = 0.85
      motionStep(native, 1 / 60)
      oracle.motionStep(upstream, 1 / 60)
      expect(native).toEqual(upstream)
    }
    for (const settings of [{ reducedMotion: true, ticks: 'dim' }, { motion: 'full' }, { motion: 'wrong', ticks: 'wrong' }, null]) {
      expect(readEffortSliderSettings({ getItem: () => JSON.stringify(settings) })).toEqual(oracle.normalizeSettings(settings))
    }
  })

  it('retains all nine pinned settings dictionaries without installing upstream globals', () => {
    const box = { module: { exports: {} as { EFFORT_SETTINGS_I18N: unknown } } }
    runInNewContext(source('vendor/effort-slider/effort-i18n.js').toString('utf8'), box)
    expect(EFFORT_SETTINGS_I18N).toEqual(box.module.exports.EFFORT_SETTINGS_I18N)
    expect(Object.keys(EFFORT_SETTINGS_I18N)).toHaveLength(9)
    expect((globalThis as unknown as Record<string, unknown>).__agEffortSliderI18n).toBeUndefined()
  })
})
