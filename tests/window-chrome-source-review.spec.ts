// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import review from '../docs/upstream-evidence/window-chrome-runtime-review.json'
import { isReducedMotion } from '../src/theme/client/runtime/reduced-motion-guard.ts'

const COMMIT = '6a8919dd41ee5db907692d79cbf7094f18787456'
const PINNED = [
  ['src/runtime/reduced-motion-guard.js', '52c40ab213f0d218a79a5e1b245d8cb918fffdd37960b90555abc6472d3fdd2b', 6066, 175],
  ['src/runtime/sidebar-motion.js', '88df93e42bc8f01f90e1783160d45669fab1879d72c4f59161fc0f733386e7c3', 5921, 98],
  ['src/runtime/titlebar-overlay.js', '64a2b537eec3717612c353bd93605412217926c70814f3968f8246574cb2e528', 7352, 157],
] as const
const root = path.resolve(import.meta.dirname, '..')
const fixture = path.join(root, '.artifacts/upstream-prism-audit')
const available = existsSync(path.join(fixture, '.git'))
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const blob = (file: string) => execFileSync('git', ['-C', fixture, 'show', `${COMMIT}:${file}`], { windowsHide: true })
const policyAttributes = ['data-ag-cs-motion', 'data-ag-cs-battery-saving', 'data-ag-cs-ignore-rm']

afterEach(() => {
  for (const attribute of policyAttributes) document.documentElement.removeAttribute(attribute)
  vi.unstubAllGlobals()
})

describe('complete bounded window chrome source review', () => {
  it('pins exactly three sources and continuously covers all 430 lines with explicit native mappings', () => {
    expect(review.upstreamCommit).toBe(COMMIT)
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles.map(source => [source.file, source.sha256, source.bytes, source.lines])).toEqual(PINNED)
    let count = 0
    for (const source of review.sourceFiles) {
      let next = 1
      for (const segment of source.segments) {
        expect(segment.startLine).toBe(next)
        expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
        expect(segment.endLine).toBeLessThanOrEqual(source.lines)
        expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
        expect(['adapted', 'adapted-with-differences', 'native-owned', 'host-specific', 'no-active-consumer', 'retained', 'partial']).toContain(segment.status)
        expect(segment.mapping.trim().length).toBeGreaterThan(0)
        expect(segment.nativeFiles.length).toBeGreaterThan(0)
        for (const file of segment.nativeFiles) expect(existsSync(path.join(root, file)), file).toBe(true)
        count += segment.endLine - segment.startLine + 1
        next = segment.endLine + 1
      }
      expect(next).toBe(source.lines + 1)
    }
    expect(count).toBe(430)
    expect(review.sharedFileBoundary.changed).toBe(false)
  })

  it.skipIf(!available)('reconstructs every segment hash from fixed Git blobs with the required LF convention', () => {
    for (const source of review.sourceFiles) {
      const raw = blob(source.file)
      expect(hash(raw)).toBe(source.sha256)
      expect(raw.length).toBe(source.bytes)
      const lines = raw.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(lines).toHaveLength(source.lines)
      for (const segment of source.segments) {
        expect(hash(lines.slice(segment.startLine - 1, segment.endLine).join('\n')),
          `${source.file}:${segment.startLine}-${segment.endLine}`).toBe(segment.sha256)
      }
      const gitBlob = execFileSync('git', ['-C', fixture, 'rev-parse', `${COMMIT}:${source.file}`], { encoding: 'utf8', windowsHide: true }).trim()
      expect(gitBlob).toBe(source.gitBlob)
    }
  })

  it.skipIf(!available)('matches the verified beta.10 reduced-motion priority oracle across root flags and OS states', () => {
    const raw = blob(PINNED[0][0])
    expect(hash(raw)).toBe(PINNED[0][1])
    const module = { exports: {} as { isReducedMotion: (doc: Document, win: Window) => boolean } }
    // The verified, pure policy module is evaluated in an isolated VM with no IO/process APIs.
    runInNewContext(raw.toString('utf8'), { module }, { timeout: 1000 })
    let cases = 0
    for (const motion of [null, 'off', 'subtle', 'standard', 'ultra']) {
      for (const battery of [false, true]) for (const ignore of [false, true]) for (const os of [false, true]) {
        for (const attribute of policyAttributes) document.documentElement.removeAttribute(attribute)
        if (motion) document.documentElement.setAttribute('data-ag-cs-motion', motion)
        if (battery) document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
        if (ignore) document.documentElement.setAttribute('data-ag-cs-ignore-rm', '1')
        vi.stubGlobal('matchMedia', () => ({ matches: os }))
        expect(isReducedMotion(document, window), JSON.stringify({ motion, battery, ignore, os }))
          .toBe(module.exports.isReducedMotion(document, window))
        cases++
      }
    }
    expect(cases).toBe(40)
  })

  it('keeps adapter policy read-only and the active reveal as its explicit consumer', () => {
    const guard = readFileSync(path.join(root, 'src/theme/client/runtime/reduced-motion-guard.ts'), 'utf8')
    expect(guard).not.toMatch(/setAttribute\(|removeAttribute\(|setTitleBarOverlay\(|hasFocus\(|addEventListener\(['"]blur/)
    const reveal = readFileSync(path.join(root, 'src/theme/client/runtime/native-theme-transition.ts'), 'utf8')
    expect(reveal).toContain("from './reduced-motion-guard.ts'")
    expect(review.sourceFiles[1].segments.find(segment => segment.startLine === 70)?.status).toBe('partial')
  })
})
