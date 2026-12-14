import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'

const aura = createRequire(import.meta.url)('../src/theme/client/runtime/upstream-conv-aura.cjs')
const source = '.artifacts/upstream-prism-audit/conv-aura.js'
const fixtureRequired = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'

it('attenuates warm dark light without weakening semantic signals or changing daylight', () => {
  expect(aura.CONV_AURA_LIFT_MS).toBe(720)
  const sample = (phase: string, dark: boolean, warm: boolean) =>
    aura.computeConvAuraFrame(phase, 0, 240, dark, true, 'vivid', warm)
  for (const phase of ['awaiting-decision', 'decision-clear', 'error-halted', 'long-task-complete']) {
    expect(sample(phase, true, true)).toEqual(sample(phase, true, false))
  }
  expect(sample('idle', false, true)).toEqual(sample('idle', false, false))
  expect(sample('running', true, true).strength).toBeCloseTo(sample('running', true, false).strength * 0.9, 8)
})

it.skipIf(!fixtureRequired && !existsSync(source))('matches pinned beta.10 phase and lift optics at early, peak, transition and settled frames', () => {
  const raw = readFileSync(source, 'utf8').replaceAll('\r\n', '\n')
  expect(createHash('sha256').update(raw).digest('hex')).toBe('c1afb3c92d492cc82525d6bdee8d35c501ef1a1f042f4656e4d8770f4e0397fa')
  const lines = raw.split('\n')
  const segment = (start: number, end: number) => lines.slice(start - 1, end).join('\n')
  // Execute the upstream math directly; provide only the clock, tier and spectrum inputs.
  const reference = runInNewContext([
    segment(4, 4).replace('root || ', ''), segment(7, 12), segment(92, 131),
    '(phase, now, isDark, tier, warm, lEl, wasRunning) => {',
    'const state = {phaseAt: 0, wasRunning}, inLift = lEl >= 0 && lEl < LIFT_MS;',
    'const ga = name => name === "data-ag-cs-dark-aura" ? tier : "";',
    'const resolveSpectrum = () => warm ? "warm" : "default", isDarkTheme = () => isDark;',
    segment(619, 635), 'return {...opt}; }',
  ].join('\n'))
  let count = 0
  for (const tier of ['subtle', 'balanced', 'vivid']) for (const dark of [false, true]) for (const warm of [false, true]) {
    for (const phase of ['idle', 'start', 'running', 'awaiting-decision', 'decision-clear', 'error-halted', 'long-task-complete', 'focus-fade', 'complete']) {
      for (const now of [0, 100, 575, 820, 1150, 1800]) for (const wasRunning of [false, true]) {
        expect(aura.computeConvAuraFrame(phase, 0, now, dark, wasRunning, tier, warm)).toEqual(
          reference(phase, now, dark, tier, warm, -1, wasRunning))
        count++
      }
    }
    for (const elapsed of [0, 14, 58, 129, 360, 520, 710, 719, 720, 721]) {
      expect(aura.computeConvAuraFrame('running', 0, elapsed, dark, true, tier, warm, elapsed)).toEqual(
        reference('running', elapsed, dark, tier, warm, elapsed, true))
      count++
    }
  }
  expect(count).toBe(1416)
})
