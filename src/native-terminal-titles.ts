/** Optional public terminal metadata only; never allocate a view or retain a terminal. */
export interface NativeTerminalTitleSource<SessionId extends string> {
  readonly webTerminals: {
    watch(sessionId: SessionId, listener: (terminals: readonly { readonly id: string; readonly title: string }[]) => void): () => void
    boundTerminal(sessionId: SessionId, contentId: string): string | undefined
  }
  /** Pass the shipped connection.generation observable to invalidate titles on carrier loss. */
  readonly generation: {
    getSnapshot(): { readonly id: number } | undefined
    subscribe(listener: () => void): () => void
  }
}

/** One roster watch shared by the sidebar bridge's current readers. */
export function createNativeTerminalTitles<SessionId extends string>(
  source: NativeTerminalTitleSource<SessionId>, mounted: { getSnapshot(): SessionId | undefined }, changed: () => void,
) {
  let active = false
  let releaseGeneration: (() => void) | undefined
  const initialGeneration = source.generation.getSnapshot()?.id
  const receivedGenerations = new Map<SessionId, number>()
  let held: { sessionId: SessionId; generation: number; release?: () => void; failed?: boolean } | undefined
  let titles = new Map<string, string>()

  function stopWatch() {
    const previous = held
    held = undefined
    titles.clear()
    previous?.release?.()
  }
  function sync() {
    const sessionId = active ? mounted.getSnapshot() : undefined
    const generation = active ? source.generation.getSnapshot()?.id : undefined
    if (sessionId === undefined || generation === undefined) { stopWatch(); return }
    if (held?.sessionId === sessionId && held.generation === generation) return
    stopWatch()
    const watch: NonNullable<typeof held> = { sessionId, generation }
    held = watch
    let opening = true
    try {
      const release = source.webTerminals.watch(sessionId, terminals => {
        if (!active || held !== watch || watch.failed || mounted.getSnapshot() !== sessionId
          || source.generation.getSnapshot()?.id !== generation) return
        // Native watch can synchronously replay its shared cache. Across connection
        // generations that cache can still belong to the previous carrier.
        if (opening && initialGeneration !== generation && receivedGenerations.get(sessionId) !== generation) return
        receivedGenerations.set(sessionId, generation)
        titles = new Map(terminals.map(terminal => [terminal.id, terminal.title]))
        if (!opening) changed()
      })
      if (held === watch) watch.release = release
      else release()
    } catch {
      if (held === watch) { watch.failed = true; titles.clear() }
    } finally { opening = false }
  }
  return {
    sync,
    start() {
      if (active) return
      active = true
      releaseGeneration = source.generation.subscribe(() => { sync(); changed() })
      sync()
    },
    stop() {
      active = false
      releaseGeneration?.()
      releaseGeneration = undefined
      stopWatch()
    },
    title(sessionId: SessionId, contentId: string): string | undefined {
      if (!active || !held || held.failed || !titles.size || held.sessionId !== sessionId
        || mounted.getSnapshot() !== sessionId || source.generation.getSnapshot()?.id !== held.generation) return undefined
      const id = source.webTerminals.boundTerminal(sessionId, contentId)
      const title = id === undefined ? undefined : titles.get(id)
      return title?.trim() ? title : undefined
    },
  }
}
