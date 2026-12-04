import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { computeHorizonUniforms, HORIZON_FRAGMENT_SHADER, type HorizonSpectrumCode } from '../src/theme/client/runtime/horizon-shader.ts'

interface ReferenceHashes {
  shaderSha256: string
  phases: Array<[presence: number, prism: number, surge: number, speed: number, semantic: 0 | 1 | 2 | 3]>
  palettes: Array<{ dark: boolean; spectrum: HorizonSpectrumCode; sha256: string }>
}

const fixture = JSON.parse(readFileSync(new URL('./fixtures/horizon-uniforms.json', import.meta.url), 'utf8')) as ReferenceHashes
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

describe('WebGL horizon from open-source Obsidian Prism', () => {
  it('uses the same fragment shader as the pinned upstream reference', () => {
    expect(digest(HORIZON_FRAGMENT_SHADER)).toBe(fixture.shaderSha256)
  })

  it.each(fixture.palettes)('matches all four session phases for palette $spectrum with dark=$dark', ({ dark, spectrum, sha256 }) => {
    const frames = fixture.phases.map(([presence, prism, surge, speed, semantic]) => {
      const uniforms = { ...computeHorizonUniforms(dark, presence, prism, surge, speed, spectrum, semantic) }
      return Object.entries<readonly number[]>(uniforms).sort()
        .map(([name, values]) => [name, values.map(value => Number(value.toFixed(12)))])
    })
    expect(digest(JSON.stringify(frames))).toBe(sha256)
  })
})
