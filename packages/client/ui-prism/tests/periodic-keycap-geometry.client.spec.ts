import { describe, expect, it } from 'vitest'
import { buildPeriodicKeycapGeometry, buildPeriodicChassisGeometry, buildPeriodicSwitchGeometry, createPeriodicKeyboardProjection } from '../src/client/runtime/periodic-keycap-geometry.ts'

describe('perspective keycap geometry', () => {
  it('bounds the chassis to a balanced real catalog without adding placeholder keys', () => {
    for (let count = 1; count <= 72; count++) {
      const projection = createPeriodicKeyboardProjection(count, 2.5)
      expect(projection.centers).toHaveLength(count)
      expect(projection.columns).toBeLessThanOrEqual(6)
      expect(projection.rows * projection.columns - count).toBeLessThan(projection.rows)
    }
    const seven = createPeriodicKeyboardProjection(7, 2.5)
    expect(seven.columns).toBe(4)
    expect(seven.rows).toBe(2)
  })

  it('partitions fixed optical switch geometry into contiguous material ranges with valid surface normals', () => {
    const { vertices, vertexCount, ranges } = buildPeriodicSwitchGeometry()
    expect(ranges.map(range => range.material)).toEqual(['housing', 'pc', 'lens', 'collar', 'cross'])
    let end = 0
    for (const range of ranges) {
      expect(range.first).toBe(end)
      expect(range.count).toBeGreaterThan(0)
      expect(range.count % 3).toBe(0)
      end += range.count
    }
    expect(end).toBe(vertexCount)
    expect(vertices.length).toBe(vertexCount * 8)
    for (let index = 0; index < vertices.length; index += 8) {
      const x = vertices[index]!
      const y = vertices[index + 1]!
      const z = vertices[index + 2]!
      expect(Math.abs(x)).toBeLessThan(0.46)
      expect(Math.abs(z)).toBeLessThan(0.46)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(0.51401)
      expect(Math.hypot(vertices[index + 3]!, vertices[index + 4]!, vertices[index + 5]!)).toBeCloseTo(1)
      expect(vertices[index + 6]).toBe(-1)
      expect(vertices[index + 7]).toBe(-1)
    }
    for (let index = 0; index < vertices.length; index += 24) {
      const ab = [vertices[index + 8]! - vertices[index]!, vertices[index + 9]! - vertices[index + 1]!,
        vertices[index + 10]! - vertices[index + 2]!]
      const ac = [vertices[index + 16]! - vertices[index]!, vertices[index + 17]! - vertices[index + 1]!,
        vertices[index + 18]! - vertices[index + 2]!]
      const normal = [ab[1]! * ac[2]! - ab[2]! * ac[1]!, ab[2]! * ac[0]! - ab[0]! * ac[2]!, ab[0]! * ac[1]! - ab[1]! * ac[0]!]
      expect(Math.hypot(...normal)).toBeGreaterThan(1e-8)
    }
  })

  it('uses a crowned south lens and a genuinely hollow twelve-facet collar around the fixed cross', () => {
    const { vertices, ranges } = buildPeriodicSwitchGeometry()
    const points = (material: typeof ranges[number]['material']) => {
      const range = ranges.find(item => item.material === material)!
      return Array.from({ length: range.count }, (_, index) => [
        ...vertices.slice((range.first + index) * 8, (range.first + index + 1) * 8),
      ])
    }
    const lens = points('lens')
    expect(lens).toHaveLength(8 * 5 * 6)
    expect(Math.max(...lens.map(point => point[1]!))).toBeGreaterThan(0.270)
    expect(Math.min(...lens.map(point => point[1]!))).toBeCloseTo(0.198)
    expect(lens.every(point => Math.abs(point[0]!) <= 0.14801 && point[2]! >= 0.18999 && point[2]! <= 0.31401 && point[4]! > 0)).toBe(true)
    expect(new Set(lens.map(point => point.slice(3, 6).map(value => value.toFixed(3)).join(','))).size).toBeGreaterThan(20)
    const collar = points('collar')
    expect(Math.max(...collar.map(point => Math.hypot(point[0]!, point[2]!)))).toBeCloseTo(0.285)
    expect(Math.min(...collar.map(point => Math.hypot(point[0]!, point[2]!)))).toBeCloseTo(0.160)
    expect(collar.some(point => point[0]! * point[3]! + point[2]! * point[5]! < -0.05)).toBe(true)
    expect(collar.some(point => point[0]! * point[3]! + point[2]! * point[5]! > 0.05)).toBe(true)
    for (let index = 0; index < collar.length; index += 3) {
      const [a, b, c] = collar.slice(index, index + 3)
      // Each triangle stays in its own angular sector instead of filling the optical bore.
      for (const [p, q] of [[a!, b!], [b!, c!], [c!, a!]] as const) expect(p[0]! * q[0]! + p[2]! * q[2]!).toBeGreaterThan(0)
    }
    const crossTop = points('cross').filter(point => point[1]! > 0.45601)
    expect(crossTop.length).toBeGreaterThan(0)
    expect(crossTop.every(point => Math.min(Math.abs(point[0]!), Math.abs(point[2]!)) <= 0.03801)).toBe(true)
    expect(Math.max(...crossTop.map(point => point[1]!))).toBeCloseTo(0.514)
    expect(Math.max(...points('pc').map(point => point[1]!))).toBeCloseTo(0.252)
    expect(Math.min(...points('housing').map(point => point[1]!))).toBe(0)
  })

  it('keeps a level full-width rim around a recessed switch bed with inward wall normals', () => {
    const { vertices, vertexCount } = buildPeriodicChassisGeometry()
    expect(vertices.length).toBe(vertexCount * 8)
    const top: number[][] = []
    for (let index = 0; index < vertices.length; index += 8) {
      if (vertices[index + 4] === 1) top.push([vertices[index]!, vertices[index + 1]!, vertices[index + 2]!])
    }
    expect(top.length).toBeGreaterThan(24)
    expect(top.every(point => Math.abs(point[1]! - 0.112) < 0.00001 || Math.abs(point[1]! - 0.06) < 0.00001)).toBe(true)
    expect(top.filter(point => Math.abs(point[1]! - 0.112) < 0.00001).length).toBeGreaterThan(24)
    expect(top.some(point => point[0] === 0 && point[2] === 0 && Math.abs(point[1]! - 0.06) < 0.00001)).toBe(true)
    expect(Math.max(...top.map(point => Math.abs(point[0]!)))).toBeCloseTo(0.485)
    expect(Math.max(...top.map(point => Math.abs(point[2]!)))).toBeCloseTo(0.485)
    let inward = 0
    for (let index = 0; index < vertices.length; index += 8) {
      const dot = vertices[index]! * vertices[index + 3]! + vertices[index + 2]! * vertices[index + 5]!
      if (dot < -0.1) inward++
      expect(Math.hypot(vertices[index + 3]!, vertices[index + 4]!, vertices[index + 5]!)).toBeCloseTo(1, 5)
    }
    expect(inward).toBeGreaterThan(24)
  })

  it('tags each chassis triangle as bed, anodized shell or polished bevel without interpolating across materials', () => {
    const { vertices } = buildPeriodicChassisGeometry()
    const seen = new Set<number>()
    for (let index = 0; index < vertices.length; index += 24) {
      const regions = [vertices[index + 7]! + 1, vertices[index + 15]! + 1, vertices[index + 23]! + 1]
      expect(new Set(regions).size).toBe(1)
      const region = regions[0]!
      seen.add(region)
      for (const vertex of [index, index + 8, index + 16]) {
        expect(vertices[vertex + 6]).toBe(-1)
        if (region === 0) {
          expect(vertices[vertex + 1]).toBeCloseTo(0.06)
          expect(vertices[vertex + 4]).toBe(1)
        } else if (region === 1) {
          expect(vertices[vertex + 1]!).toBeGreaterThanOrEqual(0.08999)
          expect(vertices[vertex + 1]!).toBeLessThanOrEqual(0.11201)
        }
      }
    }
    expect([...seen].sort()).toEqual([0, 0.5, 1])
  })

  it('distinguishes side, shoulder, dish and cavity without moving the shared top seam or legend UVs', () => {
    const { vertices, outerVertexCount } = buildPeriodicKeycapGeometry()
    const counts = { side: 0, shoulder: 0, dish: 0, cavity: 0 }
    for (let index = 0; index < vertices.length; index += 8) {
      const u = vertices[index + 6]!, v = vertices[index + 7]!
      const region = u < 0 ? v + 1 : 1
      if (u >= 0) {
        expect(u).toBeLessThanOrEqual(1)
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
        expect(region).toBe(1)
        counts.dish++
      } else if (index / 8 >= outerVertexCount) {
        expect(region).toBeCloseTo(0.18)
        counts.cavity++
      } else if (vertices[index + 1]! >= 0.55599) {
        expect(region).toBe(0.5)
        counts.shoulder++
      } else {
        expect(region).toBe(0)
        counts.side++
      }
    }
    expect(Object.values(counts).every(count => count > 24)).toBe(true)
    const seamRegions = new Set<number>()
    for (let index = 0; index < outerVertexCount * 8; index += 8) {
      if (Math.abs(vertices[index + 1]! - 0.5815) > 1e-6) continue
      seamRegions.add(vertices[index + 6]! < 0 ? vertices[index + 7]! + 1 : 1)
    }
    expect([...seamRegions].sort()).toEqual([0.5, 1])
  })

  it('provides the actual south lens crown calibration for edge and center shading', () => {
    const { vertices, ranges, lensProfile } = buildPeriodicSwitchGeometry()
    expect(lensProfile).toEqual([0.198, 0.078, 1.6])
    const [base, crown, exponent] = lensProfile
    const lens = ranges.find(range => range.material === 'lens')!
    const edgeFocus: number[] = [], centerFocus: number[] = []
    for (let vertex = lens.first; vertex < lens.first + lens.count; vertex++) {
      const x = vertices[vertex * 8]!, y = vertices[vertex * 8 + 1]!, z = vertices[vertex * 8 + 2]!
      const depth = (y - base) / crown
      expect(depth).toBeGreaterThanOrEqual(-1e-6)
      expect(depth).toBeLessThanOrEqual(1)
      const focus = Math.max(0, depth) ** exponent
      if (Math.abs(x) > 0.12 && Math.abs(z - 0.252) > 0.04) edgeFocus.push(focus)
      if (Math.abs(x) < 0.01 && Math.abs(z - 0.252) < 0.02) centerFocus.push(focus)
    }
    expect(edgeFocus.length).toBeGreaterThan(0)
    expect(centerFocus.length).toBeGreaterThan(0)
    expect(Math.max(...edgeFocus)).toBeLessThan(0.1)
    expect(Math.min(...centerFocus)).toBeGreaterThan(0.9)
  })

  it('contains a real skirt, shoulder, curved top and unit-length normals', () => {
    const { vertices, vertexCount, outerVertexCount } = buildPeriodicKeycapGeometry()
    expect(outerVertexCount).toBeLessThan(vertexCount)
    expect(outerVertexCount % 3).toBe(0)
    expect(vertexCount).toBeGreaterThan(1000)
    expect(vertices.length).toBe(vertexCount * 8)
    const levels = new Set<number>()
    let sideNormals = 0
    let topNormals = 0
    const topHeights: number[] = []
    for (let index = 0; index < vertices.length; index += 8) {
      const x = vertices[index]!
      const y = vertices[index + 1]!
      const z = vertices[index + 2]!
      const nx = vertices[index + 3]!
      const ny = vertices[index + 4]!
      const nz = vertices[index + 5]!
      expect(Number.isFinite(x + y + z)).toBe(true)
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 5)
      levels.add(Math.round(y * 10000))
      if (ny < 0.5) sideNormals++
      if (vertices[index + 6]! >= 0) { topNormals++; topHeights.push(y) }
    }
    expect(sideNormals).toBeGreaterThan(100)
    expect(topNormals).toBeGreaterThan(1000)
    expect(levels.size).toBeGreaterThan(12)
    expect(Math.max(...topHeights) - Math.min(...topHeights)).toBeGreaterThan(0.025)
    const seam = new Map<string, Set<boolean>>()
    for (let index = 0; index < vertices.length; index += 8) {
      if (Math.abs(vertices[index + 1]! - 0.5815) > 0.000001) continue
      const key = [vertices[index], vertices[index + 1], vertices[index + 2]].join(',')
      const surfaces = seam.get(key) ?? new Set<boolean>()
      surfaces.add(vertices[index + 6]! >= 0)
      seam.set(key, surfaces)
    }
    expect(seam.size).toBe(24)
    expect([...seam.values()].every(surfaces => surfaces.size === 2)).toBe(true)
    const underside: number[][] = []
    let inwardCavity = 0
    for (let index = 0; index < vertices.length; index += 8) {
      if (vertices[index + 4] === -1) underside.push([...vertices.slice(index, index + 8)])
      const radialNormal = vertices[index]! * vertices[index + 3]! + vertices[index + 2]! * vertices[index + 5]!
      if (vertices[index + 1]! <= 0.27601 && radialNormal < -0.1) inwardCavity++
    }
    expect(underside.length).toBeGreaterThan(0)
    expect(Math.max(...underside.map(point => Math.max(Math.abs(point[0]!), Math.abs(point[2]!))))).toBeCloseTo(0.460)
    const innerUnderside = underside.filter(point => Math.max(Math.abs(point[0]!), Math.abs(point[2]!)) < 0.4)
    expect(Math.max(...innerUnderside.map(point => Math.max(Math.abs(point[0]!), Math.abs(point[2]!))))).toBeCloseTo(0.395)
    expect(Math.min(...innerUnderside.map(point => Math.max(Math.abs(point[0]!), Math.abs(point[2]!)))))
      .toBeCloseTo(0.345 + Math.SQRT1_2 * 0.050)
    expect(inwardCavity).toBeGreaterThan(24)
  })

  it.each([0, 1, 3, 6, 7, 24, 72].flatMap(count => [1.1, 2.5, 5].map(aspect => ({ count, aspect }))))(
    'frames every raised corner and later row at count $count / aspect $aspect', ({ count, aspect }) => {
      const { matrix, centers, columns, rows } = createPeriodicKeyboardProjection(count, aspect, 1, -1)
      expect(centers).toHaveLength(count)
      expect(columns).toBeLessThanOrEqual(6)
      expect(rows * columns).toBeGreaterThanOrEqual(count)
      expect(matrix[11]).not.toBe(0)
      for (const [cx, , cz] of centers) {
        for (const [dx, dy, dz] of [-0.46, 0.46].flatMap(x => [0, 1.8].flatMap(y => [-0.46, 0.46].map(z => [x, y, z] as const)))) {
          const x = cx + dx
          const y = dy
          const z = cz + dz
          const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15]
          const clipX = (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w
          const clipY = (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w
          expect(w).toBeGreaterThan(0)
          expect(Math.abs(clipX)).toBeLessThan(1)
          expect(Math.abs(clipY)).toBeLessThan(1)
        }
      }
    })
})
