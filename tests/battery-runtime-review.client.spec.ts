// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Obsidian Prism battery guard: Copyright (C) 2026 RMvdesi.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setImmediate as flushMicrotasks } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'
import battery from '../src/theme/client/runtime/upstream-battery-power.cjs'
import review from '../docs/upstream-evidence/battery-runtime-review.json'

const COMMIT = '6a8919dd41ee5db907692d79cbf7094f18787456'
const FILE = 'src/runtime/battery-power-guard.js'
const SHA256 = '5b6adbdecddc405f797cd7071f9c7a42cef7c0e60ee99d406de879eda34d7867'
const fixture = resolve(process.cwd(), process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = existsSync(resolve(fixture, '.git'))
const required = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sha256 = (input: string | Buffer) => createHash('sha256').update(input).digest('hex')
type BatteryApi = typeof battery

function evaluate(source: string) {
  const sandbox = { module: { exports: {} as BatteryApi }, window: {} as Record<string, unknown> }
  runInNewContext(source, sandbox, { timeout: 5_000 })
  return { api: sandbox.module.exports, sandbox: sandbox as typeof sandbox & { __agPrismBatteryPowerGuard: BatteryApi } }
}

function environment() {
  const doc = document.implementation.createHTMLDocument('isolated battery owner')
  const manager = Object.assign(new EventTarget(), { charging: true })
  const listeners = new Set<EventListenerOrEventListenerObject>()
  const add = manager.addEventListener.bind(manager), remove = manager.removeEventListener.bind(manager)
  manager.addEventListener = (name, listener, options) => { if (listener) listeners.add(listener); add(name, listener, options) }
  manager.removeEventListener = (name, listener, options) => { if (listener) listeners.delete(listener); remove(name, listener, options) }
  let probes = 0
  const win = Object.assign(new EventTarget(), {
    document: doc, CustomEvent, Event,
    navigator: { getBattery: () => { probes++; return Promise.resolve(manager) } },
    matchMedia: () => ({ matches: false }),
  })
  const events: unknown[] = []
  win.addEventListener('ag-prism-battery-saver-change', event => events.push((event as CustomEvent).detail))
  const snapshot = (guard: ReturnType<BatteryApi['mountBatteryPowerGuard']>) => ({
    state: guard.getState(), probes, listeners: listeners.size,
    attributes: [...doc.documentElement.attributes].map(attribute => [attribute.name, attribute.value]),
  })
  return { doc, win, events, snapshot, charge(next: boolean) { manager.charging = next; manager.dispatchEvent(new Event('chargingchange')) } }
}

async function lifecycle(api: BatteryApi) {
  const env = environment()
  env.doc.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
  env.doc.documentElement.setAttribute('data-ag-cs-perf-mode', 'quality')
  const baseline = Object.freeze({ motionLevel: 'ultra', performanceMode: 'quality' })
  const guard = api.mountBatteryPowerGuard({ doc: env.doc, win: env.win, enabled: false, baseline })
  const states = [env.snapshot(guard)]
  guard.setEnabled(true)
  await flushMicrotasks()
  states.push(env.snapshot(guard))
  env.charge(false)
  states.push(env.snapshot(guard))
  guard.updateBaseline(Object.freeze({ motionLevel: 'off', performanceMode: 'auto' }))
  env.charge(true)
  states.push(env.snapshot(guard))
  env.charge(false)
  guard.setEnabled(false)
  states.push(env.snapshot(guard))
  guard.destroy(); guard.destroy()
  states.push(env.snapshot(guard))
  api.dispose(env.doc, env.win)
  return { states, events: env.events, baseline }
}

describe('battery runtime review evidence', () => {
  it('covers all 315 lines once with allowed statuses and concrete native mappings', () => {
    expect(review.upstreamCommit).toBe(COMMIT)
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles).toHaveLength(1)
    expect(review.sourceFiles[0]).toMatchObject({ file: FILE, sha256: SHA256, bytes: 11423, lines: 315 })
    const statuses = new Set(['adapted', 'adapted-with-differences', 'native-owned', 'host-specific', 'no-active-consumer', 'retained', 'partial'])
    let next = 1
    for (const segment of review.sourceFiles[0].segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(statuses.has(segment.status)).toBe(true)
      expect(segment.behavior.length).toBeGreaterThan(20)
      expect(segment.mapping.length).toBeGreaterThan(50)
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const file of segment.nativeFiles) expect(existsSync(resolve(process.cwd(), file)), file).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(316)
  })

  it('requires the fixed Git fixture when explicitly requested', () => {
    if (required) expect(fixturePresent, 'PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1 requires the pinned Git fixture').toBe(true)
  })

  it('retains CommonJS and browser-global exports in an isolated native module evaluation', () => {
    const { api, sandbox } = evaluate(readFileSync(resolve(process.cwd(), 'src/theme/client/runtime/upstream-battery-power.cjs'), 'utf8'))
    expect(Object.keys(api)).toEqual(['BATTERY_ATTR', 'MOTION_ATTR', 'PERF_MODE_ATTR', 'EVENT_NAME', 'isBatterySaving', 'mountBatteryPowerGuard', 'dispose'])
    expect(sandbox.__agPrismBatteryPowerGuard).toBe(api)
    expect(sandbox.window.__agPrismBatteryPowerGuard).toBe(api)
  })
})

describe.skipIf(!fixturePresent)('fixed Git blob battery oracle', () => {
  let bytes: Buffer
  let oracle: BatteryApi
  beforeAll(() => {
    bytes = execFileSync('git', ['-C', fixture, 'show', `${COMMIT}:${FILE}`], { timeout: 10_000 })
    expect(sha256(bytes)).toBe(SHA256)
    oracle = evaluate(bytes.toString('utf8')).api
  })

  it('recomputes every segment hash from LF-split Git bytes with no added terminal LF', () => {
    expect(bytes.length).toBe(11423)
    const lines = bytes.toString('utf8').split('\n')
    if (lines.at(-1) === '') lines.pop()
    expect(lines).toHaveLength(315)
    for (const segment of review.sourceFiles[0].segments) {
      expect(sha256(lines.slice(segment.startLine - 1, segment.endLine).join('\n')), `${segment.startLine}-${segment.endLine}`).toBe(segment.sha256)
    }
  })

  it('matches upstream opt-in, charging, baseline, event and disposal behavior on the retained path', async () => {
    const expected = await lifecycle(oracle)
    const actual = await lifecycle(battery)
    expect(actual).toEqual(expected)
    expect(actual.states.map(state => state.state.saving)).toEqual([false, false, true, false, false, false])
    expect(actual.states.at(-1)?.listeners).toBe(0)
    expect(actual.states.at(-1)?.probes).toBe(1)
    expect(actual.events).toHaveLength(4)
  })

  it('preserves dataset-only and Event-constructor fallback behavior', async () => {
    const exercise = async (api: BatteryApi) => {
      const root = { dataset: { agCsMotion: 'ultra', agCsPerfMode: 'quality' } as Record<string, string> }
      const doc = { documentElement: root }
      const events: Array<{ type: string; detail?: unknown }> = []
      const win = { document: doc, navigator: { getBattery: async () => ({ charging: false }) },
        Event: class { constructor(readonly type: string) {} }, dispatchEvent: (event: { type: string; detail?: unknown }) => events.push(event) }
      const guard = api.mountBatteryPowerGuard({ doc, win, enabled: 'on' })
      await flushMicrotasks()
      expect(api.isBatterySaving(doc)).toBe(true)
      const active = { ...root.dataset }
      const dispose = Reflect.get(guard, 'dispose') as () => void
      expect(dispose).toBe(guard.destroy)
      dispose()
      return { active, restored: root.dataset, names: events.map(event => event.type), state: guard.getState() }
    }
    expect(await exercise(battery)).toEqual(await exercise(oracle))
  })
})
