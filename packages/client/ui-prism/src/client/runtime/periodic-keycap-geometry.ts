/** Sculpted keycap geometry adapted from RMvdesi / Obsidian Prism's GPL-3.0-only periodic keyboard. */

/** Interleaved XYZ, normal XYZ and UV data; negative U marks unlettered surfaces, with V + 1 storing their material region. */
export interface PeriodicKeycapGeometry {
  vertices: Float32Array
  vertexCount: number
}

/**
 * Build a rounded chassis tagged as bed (0), anodized shell (0.5) and polished bevel (1).
 * @returns Unit-width/depth chassis triangles with the same vertex attributes as keycaps.
 */
export function buildPeriodicChassisGeometry(): PeriodicKeycapGeometry {
  const vertices: number[] = []
  const surface = (point: readonly number[], region: number) => [...point.slice(0, 6), -1, region - 1]
  const profile = [
    [0.5, 0, 0, 1], [0.5, 0.055, 0.1, 1], [0.497, 0.09, 0.5, 1],
    [0.485, 0.112, 1, 1], [0.465, 0.112, 1, 1],
    [0.452, 0.092, 0.4, -1], [0.450, 0.06, 0, -1],
  ] as const
  const loops = profile.map(([half, height, ny, direction]) => {
    const ring: number[][] = []
    for (let corner = 0; corner < 4; corner++) {
      const cx = (corner === 0 || corner === 3 ? 1 : -1) * (half - 0.055)
      const cz = (corner < 2 ? 1 : -1) * (half - 0.055)
      for (let step = 0; step < 6; step++) {
        const angle = corner * Math.PI / 2 + step * Math.PI / 12
        const x = Math.cos(angle)
        const z = Math.sin(angle)
        const normalScale = Math.sqrt(1 - ny * ny)
        ring.push([cx + x * 0.055, height, cz + z * 0.055, x * normalScale * direction, ny, z * normalScale * direction, -1, -1])
      }
    }
    return ring
  })
  for (let index = 0; index < loops.length; index++) {
    const ring = loops[index]
    if (ring === undefined) throw new Error('Incomplete chassis ring')
    for (let point = 0; point < ring.length; point++) {
      const nextPoint = (point + 1) % ring.length
      const a = ring[point]
      const b = ring[nextPoint]
      if (a === undefined || b === undefined) throw new Error('Incomplete chassis edge')
      const upper = loops[index + 1]
      if (upper === undefined) {
        const topA = [...a.slice(0, 3), 0, 1, 0, -1, -1]
        const topB = [...b.slice(0, 3), 0, 1, 0, -1, -1]
        vertices.push(...topA, 0, 0.06, 0, 0, 1, 0, -1, -1, ...topB)
      } else {
        const c = upper[point]
        const d = upper[nextPoint]
        if (c === undefined || d === undefined) throw new Error('Incomplete chassis shoulder')
        const region = index === 2 || index === 4 ? 1 : 0.5
        vertices.push(...surface(a, region), ...surface(c, region), ...surface(d, region),
          ...surface(a, region), ...surface(d, region), ...surface(b, region))
      }
    }
  }
  return { vertices: new Float32Array(vertices), vertexCount: vertices.length / 8 }
}

/** Fixed switch surfaces requiring separate dielectric, PC and crystal shading. */
export interface PeriodicSwitchDrawRange {
  readonly material: 'housing' | 'pc' | 'lens' | 'collar' | 'cross'
  readonly first: number
  readonly count: number
}

/** A single static switch mesh with non-overlapping material draw ranges. */
export interface PeriodicSwitchGeometry extends PeriodicKeycapGeometry {
  readonly ranges: readonly PeriodicSwitchDrawRange[]
  /** Lens base height, crown height and optical focus exponent, shared with the renderer. */
  readonly lensProfile: readonly [number, number, number]
}

/**
 * Build the reference's fixed housing, PC cover, south lens and annular crystal switch.
 * Heights are measured from the switch bed, independently of the floating cap's effort travel.
 * @returns Static switch triangles and material ranges; negative UVs exclude the legend atlas.
 */
export function buildPeriodicSwitchGeometry(): PeriodicSwitchGeometry {
  const vertices: number[] = []
  const ranges: PeriodicSwitchDrawRange[] = []
  const lensProfile = [0.198, 0.078, 1.6] as const
  type Point = readonly [number, number, number]
  const at = (ring: readonly Point[] | undefined, index: number): Point => {
    const point = ring?.[index]
    if (point === undefined) throw new Error('Incomplete switch ring')
    return point
  }
  const triangle = (a: Point, b: Point, c: Point, normals?: readonly [Point, Point, Point]) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const
    const normal = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]] as const
    const length = Math.hypot(...normal)
    if (length < 1e-10) throw new Error('Degenerate switch triangle')
    ;[a, b, c].forEach((point, index) => {
      const n = normals?.[index] ?? normal
      const size = Math.hypot(...n)
      vertices.push(...point, n[0] / size, n[1] / size, n[2] / size, -1, -1)
    })
  }
  const quad = (a: Point, b: Point, c: Point, d: Point) => {
    triangle(a, b, c)
    triangle(a, c, d)
  }
  const material = (name: PeriodicSwitchDrawRange['material'], build: () => void) => {
    const first = vertices.length / 8
    build()
    ranges.push({ material: name, first, count: vertices.length / 8 - first })
  }
  const chamferedBlock = (x0: number, z0: number, x1: number, z1: number, low: number, high: number, bevel: number) => {
    const loop = (inset: number, y: number): Point[] => {
      const a = x0 + inset, b = z0 + inset, c = x1 - inset, d = z1 - inset
      const r = Math.min(bevel, (c - a) / 4, (d - b) / 4)
      return [[c, y, b + r], [c, y, d - r], [c - r, y, d], [a + r, y, d],
        [a, y, d - r], [a, y, b + r], [a + r, y, b], [c - r, y, b]]
    }
    const rings = [loop(0, low), loop(0, high - bevel), loop(bevel * 0.45, high)]
    for (let side = 0; side < 8; side++) {
      const next = (side + 1) % 8
      for (let layer = 0; layer < rings.length - 1; layer++) {
        quad(at(rings[layer], side), at(rings[layer + 1], side), at(rings[layer + 1], next), at(rings[layer], next))
      }
      triangle(at(rings[2], side), [(x0 + x1) / 2, high, (z0 + z1) / 2], at(rings[2], next))
      triangle(at(rings[0], next), [(x0 + x1) / 2, low, (z0 + z1) / 2], at(rings[0], side))
    }
  }
  material('housing', () => {
    chamferedBlock(-0.382, -0.382, 0.382, 0.382, 0, 0.068, 0.012)
    chamferedBlock(-0.194, -0.196, 0.194, 0.182, 0.070, 0.238, 0.012)
  })
  material('pc', () => {
    chamferedBlock(-0.352, -0.348, -0.194, 0.342, 0.068, 0.252, 0.036)
    chamferedBlock(0.194, -0.348, 0.352, 0.342, 0.068, 0.252, 0.036)
    chamferedBlock(-0.206, -0.352, 0.206, -0.196, 0.068, 0.238, 0.028)
    chamferedBlock(-0.206, 0.180, 0.206, 0.348, 0.068, 0.202, 0.020)
    chamferedBlock(-0.162, 0.176, 0.162, 0.328, 0.176, 0.206, 0.012)
  })
  material('lens', () => {
    const point = (u: number, v: number): Point => {
      const rq = Math.min(1, u * u * 0.86 + v * v * 0.86 + u * u * v * v * 0.14)
      const crown = (Math.sqrt(Math.max(0, 1 - rq * 0.88)) - Math.sqrt(0.12)) / (1 - Math.sqrt(0.12))
      return [u * 0.148 * (1 - 0.08 * v * v), lensProfile[0] + crown * lensProfile[1], 0.252 + v * 0.062 * (1 - 0.08 * u * u)]
    }
    const normal = (u: number, v: number): Point => {
      const a = point(u - 0.001, v), b = point(u + 0.001, v)
      const c = point(u, v - 0.001), d = point(u, v + 0.001)
      const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
      const z = [d[0] - c[0], d[1] - c[1], d[2] - c[2]] as const
      return [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
    }
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 8; column++) {
        const u0 = column / 4 - 1, u1 = (column + 1) / 4 - 1
        const v0 = row / 2.5 - 1, v1 = (row + 1) / 2.5 - 1
        const a = point(u0, v0), b = point(u0, v1), c = point(u1, v1), d = point(u1, v0)
        const na = normal(u0, v0), nb = normal(u0, v1), nc = normal(u1, v1), nd = normal(u1, v0)
        triangle(a, b, c, [na, nb, nc])
        triangle(a, c, d, [na, nc, nd])
      }
    }
  })
  material('collar', () => {
    const rings = [[0.285, 0.215], [0.232, 0.330], [0.194, 0.415]] as const
    const point = (radius: number, y: number, side: number): Point => {
      const angle = side * Math.PI / 6 + Math.PI / 12
      return [Math.cos(angle) * radius, y, Math.sin(angle) * radius]
    }
    for (let side = 0; side < 12; side++) {
      for (let layer = 0; layer < rings.length - 1; layer++) {
        const lower = rings[layer], upper = rings[layer + 1]
        if (lower === undefined || upper === undefined) throw new Error('Incomplete crystal collar')
        const [r0, y0] = lower, [r1, y1] = upper
        quad(point(r0, y0, side), point(r1, y1, side), point(r1, y1, side + 1), point(r0, y0, side + 1))
        quad(point(r0 - 0.034, y0, side + 1), point(r1 - 0.034, y1, side + 1), point(r1 - 0.034, y1, side), point(r0 - 0.034, y0, side))
      }
      for (const [radius, y] of [rings[0], rings[2]]) {
        const a = point(radius, y, side), b = point(radius - 0.034, y, side)
        const c = point(radius - 0.034, y, side + 1), d = point(radius, y, side + 1)
        if (y === rings[0][1]) quad(d, c, b, a)
        else quad(a, b, c, d)
      }
    }
  })
  material('cross', () => {
    chamferedBlock(-0.178, 0.150, 0.178, 0.178, 0.236, 0.456, 0.009)
    chamferedBlock(-0.178, -0.178, 0.178, -0.150, 0.236, 0.456, 0.009)
    chamferedBlock(-0.178, -0.150, -0.150, 0.150, 0.236, 0.456, 0.009)
    chamferedBlock(0.150, -0.150, 0.178, 0.150, 0.236, 0.456, 0.009)
    chamferedBlock(-0.130, -0.038, 0.130, 0.038, 0.236, 0.514, 0.012)
    chamferedBlock(-0.038, -0.130, 0.038, 0.130, 0.236, 0.514, 0.012)
  })
  return { vertices: new Float32Array(vertices), vertexCount: vertices.length / 8, ranges, lensProfile }
}

/**
 * Build side (0), shoulder (0.5), dish (1) and inner cavity (0.18) material regions.
 * The 0.065-unit wall and stepped inner cavity receive the separate switch's local light.
 * @returns Shared triangles and the outer-only draw count, excluding hidden cavities on seated caps.
 */
export function buildPeriodicKeycapGeometry(): PeriodicKeycapGeometry & { readonly outerVertexCount: number } {
  const rings = [
    [0.460, 0.460, 0.064, 0.000, 0.000, 0.19],
    [0.414, 0.413, 0.067, 0.265, -0.006, 0.198],
    [0.370, 0.367, 0.069, 0.525, -0.012, 0.22],
    [0.362, 0.359, 0.069, 0.556, -0.0128, 0.46],
    [0.357, 0.354, 0.068, 0.571, -0.013, 0.72],
    [0.3532, 0.3532, 0.068, 0.5815, -0.013, 0.90],
  ] as const
  const vertices: number[] = []
  const ringPoints = rings.map(([hw, hd, radius, y, shift, ny]) => {
    const points: number[][] = []
    for (let corner = 0; corner < 4; corner++) {
      const cx = (corner === 0 || corner === 3 ? 1 : -1) * (hw - radius)
      const cz = (corner < 2 ? 1 : -1) * (hd - radius)
      for (let step = 0; step < 6; step++) {
        const angle = (corner * Math.PI / 2) + step * Math.PI / 12
        const nx = Math.cos(angle)
        const nz = Math.sin(angle)
        // Corner 0 starts at +X/+Z, progressing counter-clockwise around the skirt.
        const r = Math.sqrt(1 - ny * ny)
        points.push([cx + nx * radius, y, cz + nz * radius + shift, nx * r, ny, nz * r, -1, ny >= 0.46 ? -0.5 : -1])
      }
    }
    return points
  })
  const triangle = (a: readonly number[] | undefined, b: readonly number[] | undefined, c: readonly number[] | undefined) => {
    if (a === undefined || b === undefined || c === undefined) throw new Error('Incomplete keycap triangle')
    vertices.push(...a, ...b, ...c)
  }
  for (let ring = 0; ring < ringPoints.length - 1; ring++) {
    const lower = ringPoints[ring]
    const upper = ringPoints[ring + 1]
    if (lower === undefined || upper === undefined) throw new Error('Incomplete keycap ring')
    for (let index = 0; index < lower.length; index++) {
      const next = (index + 1) % lower.length
      triangle(lower[index], upper[index], upper[next])
      triangle(lower[index], upper[next], lower[next])
    }
  }
  const perimeter = ringPoints.at(-1)
  if (perimeter === undefined) throw new Error('Missing keycap perimeter')
  const dish = Array.from({ length: 10 }, (_, layer) => perimeter.map((edge) => {
    const [edgeX, , edgeZ] = edge
    if (edgeX === undefined || edgeZ === undefined) throw new Error('Incomplete dish perimeter')
    const radius = 1 - layer / 10
    const x = edgeX * radius
    const z = (edgeZ + 0.013) * radius
    const ux = x / 0.3532
    const uz = z / 0.3532
    // The outer loop is identical to the shoulder; the dish deepens only inside it.
    const depth = (0.038 * (1 - ux * ux * 0.96) + 0.006 * (1 - uz * uz * 0.85)) * (1 - radius ** 8)
    const nx = -ux * 0.148
    const nz = -uz * 0.032
    const normalLength = Math.hypot(nx, 1, nz)
    return [x, 0.5815 - depth, z - 0.013, nx / normalLength, 1 / normalLength, nz / normalLength, (ux + 1) / 2, (uz + 1) / 2]
  }))
  for (let layer = 0; layer < dish.length; layer++) {
    const outer = dish[layer]
    if (outer === undefined) throw new Error('Missing dish ring')
    const inner = dish[layer + 1]
    for (let point = 0; point < perimeter.length; point++) {
      const next = (point + 1) % perimeter.length
      if (inner === undefined) triangle(outer[point], [0, 0.5375, -0.013, 0, 1, 0, 0.5, 0.5], outer[next])
      else {
        triangle(outer[point], inner[point], inner[next])
        triangle(outer[point], inner[next], outer[next])
      }
    }
  }
  const outerVertexCount = vertices.length / 8
  const cavity = ([[0.395, 0.050, 0], [0.369, 0.044, 0.064], [0.332, 0.040, 0.276]] as const).map(([half, radius, y]) => {
    return Array.from({ length: 24 }, (_, point) => {
      const corner = Math.floor(point / 6)
      const angle = corner * Math.PI / 2 + (point % 6) * Math.PI / 12
      const nx = Math.cos(angle), nz = Math.sin(angle)
      const cx = (corner === 0 || corner === 3 ? 1 : -1) * (half - radius)
      const cz = (corner < 2 ? 1 : -1) * (half - radius)
      return [cx + nx * radius, y, cz + nz * radius, -nx * Math.sqrt(0.96), -0.2, -nz * Math.sqrt(0.96), -1, -0.82]
    })
  })
  for (let point = 0; point < 24; point++) {
    const next = (point + 1) % 24
    const underside = (vertex: number[] | undefined) => {
      if (vertex === undefined) throw new Error('Missing keycap underside')
      return [...vertex.slice(0, 3), 0, -1, 0, -1, -0.82]
    }
    triangle(underside(ringPoints[0]?.[next]), underside(cavity[0]?.[next]), underside(cavity[0]?.[point]))
    triangle(underside(ringPoints[0]?.[next]), underside(cavity[0]?.[point]), underside(ringPoints[0]?.[point]))
    for (let layer = 0; layer < cavity.length - 1; layer++) {
      triangle(cavity[layer]?.[next], cavity[layer + 1]?.[next], cavity[layer + 1]?.[point])
      triangle(cavity[layer]?.[next], cavity[layer + 1]?.[point], cavity[layer]?.[point])
    }
  }
  return { vertices: new Float32Array(vertices), vertexCount: vertices.length / 8, outerVertexCount }
}

/** Projected keyboard camera and model centers, shared by rendering and pointer selection. */
export interface PeriodicKeyboardProjection {
  matrix: Float32Array & Record<0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15, number>
  eye: readonly [number, number, number]
  centers: readonly (readonly [number, number, number])[]
  columns: number
  rows: number
}

/**
 * Frame all available models with the reference's 18° perspective and 71.5° pitch.
 * Balance columns within the row count so small catalogs do not leave most of a row empty.
 * @param count - Complete catalog size, including models beyond the first row.
 * @param aspect - Positive drawing-surface width/height ratio.
 * @param tiltX - Horizontal pointer response, suppressed by the caller for reduced motion.
 * @param tiltY - Vertical pointer response.
 * @returns Column-major view-projection matrix and centered key positions.
 */
export function createPeriodicKeyboardProjection(count: number, aspect: number, tiltX = 0, tiltY = 0): PeriodicKeyboardProjection {
  const rows = Math.max(1, Math.ceil(count / 6))
  const columns = Math.max(1, Math.ceil(count / rows))
  const pitch = (71.5 + tiltY * 3) * Math.PI / 180
  const yaw = tiltX * 0.07
  const z = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)] as const
  const xLength = Math.hypot(z[2], z[0])
  const x = [z[2] / xLength, 0, -z[0] / xLength] as const
  const y = [z[1] * x[2], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]] as const
  const f = 1 / Math.tan(Math.PI / 20)
  const horizontal = f / Math.max(0.1, aspect)
  // Fit the chassis and maximum lifted key, including the far corners under pointer tilt.
  let distance = 1
  for (const bx of [-(columns + 0.48) / 2, (columns + 0.48) / 2]) {
    for (const by of [-0.13, 1.8]) {
      for (const bz of [-(rows + 0.48) / 2, (rows + 0.48) / 2]) {
        const depth = z[0] * bx + z[1] * by + z[2] * bz
        const projectedX = Math.abs(x[0] * bx + x[1] * by + x[2] * bz) * horizontal
        const projectedY = Math.abs(y[0] * bx + y[1] * by + y[2] * bz) * f
        distance = Math.max(distance, depth + Math.max(projectedX, projectedY) / 0.92)
      }
    }
  }
  const eye = [z[0] * distance, z[1] * distance, z[2] * distance] as const
  const near = 0.1
  const far = distance + rows + 20
  const depth = (far + near) / (near - far)
  const translation = 2 * far * near / (near - far)
  const matrix = new Float32Array([
    horizontal * x[0], f * y[0], depth * z[0], -z[0],
    horizontal * x[1], f * y[1], depth * z[1], -z[1],
    horizontal * x[2], f * y[2], depth * z[2], -z[2],
    0, 0, translation - depth * distance, distance,
  ]) as PeriodicKeyboardProjection['matrix']
  const centers = Array.from({ length: count }, (_, index) => [
    index % columns - (columns - 1) * 0.5, 0, Math.floor(index / columns) - (rows - 1) * 0.5,
  ] as const)
  return { matrix, eye, centers, columns, rows }
}
