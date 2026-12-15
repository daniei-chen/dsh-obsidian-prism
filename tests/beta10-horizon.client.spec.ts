import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const core = createRequire(import.meta.url)('../src/theme/client/runtime/upstream-ripple-core.cjs')
// Reference pixels from RMvdesi's beta.10 ripple-core.js at 6a8919dd41ee5db907692d79cbf7094f18787456.
// dark/light × conversation/home × four stops/mono/ordinary, using a fresh 80×32 canvas per upstream draw.
const frames = [
  '8d6f4b145866d11ed7fff9035db92eda59a6f4a03ca314f789152f79792632ac',
  '95675f871b9540c6a2546fe6fe6874bf09821f2df22c7f773830317b81244545',
  'dbb95801cf039f6a81f162adf7c610fea4850491faff8c9cde8b09938882f049',
  'fa703001bd9040e54e47f6a9fc0eeeba8f1c6e30319a0102fbb05202e9041d52',
  '99df2f95778eb2cfb653ebdd0599c7eb19e9fb9ae0e753d8aa3910c8cfc6935b',
  'c86f68d21880766c90992445cfd691d04de4421bd2e4b397734062acffc209b4',
  '31bacd98bb677834e7a32d4f1ae3ceb381f7b7bf95a53e3e627d778d34e5eac9',
  '55b0407768cf57e2bd98c1924a2c5dd2208161951a7879871fe88d6ad72f231b',
  'bf3ef84d2dd9e105140bc33c337ccbd71aab8d50344ccb22db94a008a67a6a4e',
  '31bacd98bb677834e7a32d4f1ae3ceb381f7b7bf95a53e3e627d778d34e5eac9',
  '55b0407768cf57e2bd98c1924a2c5dd2208161951a7879871fe88d6ad72f231b',
  'bf3ef84d2dd9e105140bc33c337ccbd71aab8d50344ccb22db94a008a67a6a4e',
]

describe('installed beta.10 horizon renderers', () => {
  it('applies the beta.10 direct GL pixel budget only to conversations and releases it again on shrink', () => {
    const gl = {
      createShader: () => ({}), shaderSource() {}, compileShader() {}, getShaderParameter: () => true,
      createProgram: () => ({}), attachShader() {}, linkProgram() {}, getProgramParameter: () => true,
      useProgram() {}, getUniformLocation: () => ({}), deleteProgram() {},
    }
    for (const conv of [true, false]) {
      const canvas = { width: 0, height: 0, className: conv ? 'ag-cs-conv-glow' : 'home', getContext: () => gl }
      const renderer = core.mountBrandHorizonGlow(canvas, { width: 1920, height: 540, dpr: 1.5 })
      expect(renderer.mode).toBe('webgl2')
      expect([canvas.width, canvas.height]).toEqual(conv ? [1279, 360] : [2880, 810])
      renderer.resize(640, 160, 1.5)
      expect([canvas.width, canvas.height]).toEqual([960, 240])
      renderer.dispose()
    }
  })

  it('matches all twelve reference frames on one reused 2D canvas without carrying over a previous palette', () => {
    let pixels = new Uint8ClampedArray()
    const ctx = {
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (image: { data: typeof pixels }) => { pixels = image.data },
    }
    const canvas = { width: 80, height: 32, getContext: (type: string) => type === '2d' ? ctx : null }
    const renderer = core.mountBrandHorizonGlow(canvas, { force2D: true, width: 80, height: 32 })
    const hashes: string[] = []
    for (const dark of [true, false]) for (const conv of [true, false]) {
      for (const wpPalette of [{ colors: ['#3ae', 'rgb(76, 99, 141)', '214,60,12', '#dd2198'] }, { mono: 1 }, null]) {
        expect(renderer.drawStaticSnapshot(0, dark, 0.88, { conv, wpPalette, prism: 0.35, spectrum: 'default', reach: 0.72 })).toBe(true)
        hashes.push(createHash('sha256').update(pixels).digest('hex'))
      }
    }
    expect(hashes).toEqual(frames)
    renderer.dispose()
  })

  it('uses all four stops and preserves the semantic layer while isolating a separate home draw', () => {
    const base = core.computeHorizonUniforms(false, 0.8, 0.2, 0, 1, 0, 2)
    const hu = core.computeHorizonUniforms(false, 0.8, 0.2, 0, 1, 0, 2, { colors: ['#fff', '255,0,0', '#0f0', 'rgb(0,0,255)'] }, true)
    expect(hu).toMatchObject({ lightA: [0.76, 0.76, 0.76], baseB: [0.92, 0, 0], prismA: [0, 1, 0], prismB: [0, 0, 1], semA: base.semA })
    expect(hu.pre1[0]).toBe(10)
    expect(core.computeHorizonUniforms(false, 0.8, 0.2, 0, 1, 0, 2)).toEqual(base)
  })
})
