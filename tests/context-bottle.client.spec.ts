import { describe, expect, it } from 'vitest'
import vial from '../src/theme/client/runtime/upstream-context-vial.cjs'

describe('retained upstream shallow-water solver', () => {
  it('keeps the original 24-node slosh solver and damping', () => {
    const physics = vial.createWaterVialPhysics({ fill: .48, streaming: false })
    expect(physics.waveH.length).toBe(24)
    physics.injectSlosh(2.2)
    for (let i = 0; i < 6; i++) physics.step(.016)
    const peak = physics.getSnapshot()
    expect(peak.waveEnergy).toBeGreaterThan(2)
    expect(Math.abs(peak.tiltAngle)).toBeGreaterThan(.04)
    for (let i = 0; i < 180; i++) physics.step(.025)
    expect(physics.getSnapshot().waveEnergy).toBeLessThan(peak.waveEnergy * .25)
  })
  it('represents zero and full occupancy exactly, with no upstream minimum or invented capacity', () => {
    const physics = vial.createWaterVialPhysics({ fill: 0, streaming: false })
    expect(physics.getSnapshot().fill).toBe(0)
    expect(physics.getSurfacePixelY()).toBe(195)
    physics.snapFillNow(1)
    expect(physics.getSnapshot().fill).toBe(1)
    expect(physics.getSurfacePixelY()).toBe(26.5)
  })
  it('retains falling-droplet interaction with the real liquid surface', () => {
    const physics = vial.createWaterVialPhysics({ fill: .42, streaming: true })
    physics.spawnDropletNow()
    expect(physics.getSnapshot().fallingCount).toBe(1)
    let impact = false
    for (let i = 0; i < 60; i++) {
      physics.step(.016)
      const frame = physics.getSnapshot()
      if (frame.fallingCount === 0 && frame.waveEnergy > .2) {
        expect(frame.bubbleCount).toBeGreaterThan(0); impact = true; break
      }
    }
    expect(impact).toBe(true)
  })
})
