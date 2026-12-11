/** GPL-3.0-only. Monitor and project matching adapted from beta.10 wallpaper-we-props-store.mjs. */
import { readWallpaperConfigText } from './wallpaper-config-file.ts'
import { normalizePropertyValues, type SceneProperty, type ScenePropertyValues } from '../shared/wallpaper-scene-properties.mjs'

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

const normalizePath = (value: string) => value.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase()

/** Read only matching scalar values. Native profile names and paths stay in the Host. */
export function readNativeSceneOverrides(file: string, id: string, directory: string,
  sourceFile: string, schema: SceneProperty[]): ScenePropertyValues | undefined {
  let config: Record<string, unknown> | undefined
  try { config = record(JSON.parse(readWallpaperConfigText(file))) }
  catch { return }
  if (!config) return
  const preferred = (process.env.USERNAME || process.env.USER || '').toLowerCase()
  const projectDir = normalizePath(directory)
  const projectFile = normalizePath(sourceFile)
  const users = Object.entries(config).filter(([user, value]) => !user.startsWith('?') && record(record(value)?.wproperties))
    .sort(([a], [b]) => Number(b.toLowerCase() === preferred) - Number(a.toLowerCase() === preferred))
  for (const [, value] of users) {
    const wproperties = record(record(value)?.wproperties)
    let best: Record<string, unknown> | undefined
    let bestRank = 0
    for (const [rawPath, entry] of Object.entries(wproperties ?? {})) {
      const path = normalizePath(rawPath)
      const workshop = ('/' + path + '/').includes('/431960/' + id + '/')
      const matchesFile = Boolean(projectFile) && path.endsWith('/' + projectFile)
      const local = path === projectDir || path.startsWith(projectDir + '/')
      const rank = workshop ? matchesFile ? 4 : 3 : local ? matchesFile ? 2 : 1 : 0
      const candidate = record(entry)
      if (rank > bestRank && candidate) { bestRank = rank; best = candidate }
    }
    if (!best) continue
    const monitors = Object.keys(best).filter(key => /^Monitor\d+$/i.test(key))
      .sort((a, b) => Number(a.slice(7)) - Number(b.slice(7)))
    for (const fields of monitors.length ? monitors.map(key => record(best[key])) : [best]) {
      if (!fields) continue
      const values = Object.fromEntries(schema.flatMap(property => {
        if (!Object.hasOwn(fields, property.key) || property.isDisplayOnly) return []
        const entry = fields[property.key]
        const value = record(entry)?.value ?? entry
        return typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)
          || typeof value === 'string' && value.length <= 512 ? [[property.key, value]] : []
      }))
      if (Object.keys(values).length) return normalizePropertyValues(schema, values)
    }
    return
  }
}
