/** Session-scoped command names read through the public native commands Remote. */
export interface NativeCommandDescriptor {
  readonly name: string
}

export type NativeCommandList = (sessionId: string) => Promise<readonly NativeCommandDescriptor[]>

/**
 * Keep one fail-closed command snapshot for the active Session. Requests are
 * fenced on route changes, explicit invalidation and disposal.
 */
export function createNativeCommandAvailability(list: NativeCommandList) {
  let sessionId: string | undefined
  let generation = 0
  let commands = new Set<string>()
  let pending: Promise<void> | undefined
  let disposed = false

  function refresh(expected = sessionId): Promise<void> {
    if (disposed || expected === undefined || expected !== sessionId) return Promise.resolve()
    const epoch = ++generation
    commands = new Set()
    const request = Promise.resolve().then(() => list(expected)).then(result => {
      if (disposed || epoch !== generation || sessionId !== expected) return
      commands = new Set(result.filter(item => typeof item?.name === 'string' && item.name.length > 0).map(item => item.name))
    }).catch(() => {
      if (!disposed && epoch === generation && sessionId === expected) commands = new Set()
    }).finally(() => {
      if (pending === request) pending = undefined
    })
    pending = request
    return request
  }

  return {
    setSession(next: string | undefined): void {
      if (disposed || next === sessionId) return
      generation += 1
      sessionId = next
      commands = new Set()
      pending = undefined
      if (next !== undefined) void refresh(next)
    },
    invalidate(expected = sessionId): void {
      if (disposed || expected === undefined || expected !== sessionId) return
      pending = undefined
      void refresh(expected)
    },
    has(expected: string | undefined, name: string): boolean {
      return !disposed && expected !== undefined && expected === sessionId && commands.has(name)
    },
    getSnapshot(): readonly string[] { return Object.freeze([...commands].sort()) },
    isLoading(): boolean { return pending !== undefined },
    dispose(): void {
      disposed = true
      generation += 1
      sessionId = undefined
      pending = undefined
      commands.clear()
    },
  }
}
