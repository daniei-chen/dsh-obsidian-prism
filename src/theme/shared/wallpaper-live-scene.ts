/** The browser receives the stream credential only. Control stays in the Host. */
export interface WallpaperLiveScene {
  id: string
  port: number
  token: string
  fps: number
  switchSeq?: number
  workshopId?: string
}

export function readWallpaperLiveScene(value: unknown): WallpaperLiveScene | null {
  if (!value || typeof value !== 'object') return null
  const { id, port, token, fps, switchSeq, workshopId } = value as Partial<WallpaperLiveScene>
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)
    || typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535
    || typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)
    || typeof fps !== 'number' || !Number.isInteger(fps) || fps < 1 || fps > 60) return null
  return { id, port, token, fps,
    ...(typeof switchSeq === 'number' && Number.isSafeInteger(switchSeq) && switchSeq > 0 ? { switchSeq } : {}),
    ...(typeof workshopId === 'string' && /^\d{1,16}$/.test(workshopId) ? { workshopId } : {}),
  }
}

/** The connection can change without a persisted settings edit. */
export function wallpaperRuntimeVersion(revision: unknown, liveScene: unknown): unknown {
  const scene = readWallpaperLiveScene(liveScene)
  return typeof revision === 'string' ? revision + ':' + (scene?.id ?? '') + ':' + (scene?.switchSeq ?? '') : revision
}
