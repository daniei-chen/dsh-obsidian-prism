/** Make the Host-owned configuration mirror loading and retry state observable to Prism UI. */
export type NativeSettingsAvailability = 'loading' | 'ready' | 'unavailable' | 'error' | 'invalid'

export interface NativeSettingsNamespaceSnapshot {
  ns: string
  value?: unknown
  revision?: number
}

export interface NativeSettingsFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value?: unknown
  writable?: boolean
  revision?: number
}

export interface NativeSettingsForm {
  getSnapshot(): NativeSettingsFormSnapshot
  subscribe(listener: () => void): () => void
}

export interface NativeSettingsDescribeSnapshot {
  status: 'idle' | 'loading' | 'ready'
  view?: { writable?: boolean; namespaces?: readonly NativeSettingsNamespaceSnapshot[] }
  error?: string | null
}

export interface NativeSettingsDescribe {
  getSnapshot(): NativeSettingsDescribeSnapshot
  subscribe(listener: () => void): () => void
  ensure(): Promise<void>
  /**
   * Concrete Harness SettingsDescribeMirror refreshes through load() even
   * while a held view keeps status ready. The public face hides this method,
   * so treat it as an optional compatibility seam.
   */
  load?(): Promise<void>
}

export interface NativeSettingsAvailabilitySnapshot {
  status: NativeSettingsAvailability
  writable: boolean
  hasLastConfirmedValue: boolean
  retryable: boolean
}

const RETRY_DELAYS = [500, 1_500, 4_000, 10_000] as const

function isConfirmedSettingsValue(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}

/**
 * Observe the public ConfigForms/describe faces. A failed first describe read
 * returns the Host mirror to idle while ConfigForm remains loading, so retry
 * through the documented ensure() face without ever writing a default.
 */
export class NativeSettingsReadiness {
  private readonly listeners = new Set<() => void>()
  private readonly offForm: () => void
  private readonly offDescribe: () => void
  private timer: ReturnType<typeof setTimeout> | undefined
  private inFlight = false
  private attempts = 0
  private disposed = false
  private lastKey = ''
  private hasConfirmedValue = false

  constructor(
    private readonly form: NativeSettingsForm,
    private readonly describe: NativeSettingsDescribe,
    private readonly namespace: string,
  ) {
    this.offForm = form.subscribe(() => this.reconcile())
    this.offDescribe = describe.subscribe(() => this.reconcile())
    this.reconcile()
  }

  getSnapshot(): NativeSettingsAvailabilitySnapshot {
    return { ...this.readState(), hasLastConfirmedValue: this.hasConfirmedValue }
  }

  private readState(): Omit<NativeSettingsAvailabilitySnapshot, 'hasLastConfirmedValue'> {
    const form = this.form.getSnapshot()
    const mirror = this.describe.getSnapshot()
    const namespace = mirror.view?.namespaces?.find(entry => entry.ns === this.namespace)
    const mirrorFailed = mirror.error !== null && mirror.error !== undefined
    const canRefresh = mirror.status === 'idle' || typeof this.describe.load === 'function'
    let status: NativeSettingsAvailability
    if (form.status === 'unavailable') status = 'unavailable'
    else if (this.inFlight) status = 'loading'
    else if (mirrorFailed && mirror.status !== 'loading') status = 'error'
    else if (form.status === 'ready') {
      // ConfigFormController.decode() keeps the last accepted value when a
      // later descriptor is malformed. For ui-prism the form uses the default
      // identity decoder, so a different descriptor value proves that decode
      // was rejected even though the form snapshot still says ready. A
      // present namespace without its own value cannot prove decode either.
      const descriptorPresent = namespace === undefined || hasOwn(namespace, 'value')
      const descriptorValue = namespace !== undefined && hasOwn(namespace, 'value') ? namespace.value : form.value
      status = descriptorPresent && isConfirmedSettingsValue(form.value) && descriptorValue === form.value ? 'ready' : 'invalid'
    } else if (mirror.status === 'loading') status = 'loading'
    else if (mirror.status === 'ready' && mirror.view !== undefined && namespace === undefined) status = 'unavailable'
    else if (mirror.status === 'ready' && namespace !== undefined) status = 'invalid'
    else status = 'loading'
    const writable = status === 'ready' && form.writable === true && mirror.view?.writable !== false
    return {
      status,
      writable,
      retryable: (status === 'error' || status === 'invalid') && canRefresh,
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  start(): void {
    this.requestRead(false)
    this.reconcile()
  }

  retry(): void {
    if (this.disposed) return
    this.clearTimer()
    this.attempts = 0
    this.requestRead(true)
    this.reconcile()
  }

  dispose(): void {
    this.disposed = true
    this.clearTimer()
    this.offForm()
    this.offDescribe()
    this.listeners.clear()
  }

  private requestRead(force: boolean): void {
    if (this.disposed || this.inFlight) return
    const mirror = this.describe.getSnapshot()
    const loader = this.describe.load
    const useLoad = force && typeof loader === 'function'
    if (!useLoad && mirror.status !== 'idle') return
    this.inFlight = true
    this.reconcile()
    let pending: Promise<void>
    try {
      pending = useLoad ? loader.call(this.describe) : this.describe.ensure()
    } catch {
      this.inFlight = false
      this.reconcile()
      return
    }
    void Promise.resolve(pending).catch(() => {}).finally(() => {
      this.inFlight = false
      this.reconcile()
    })
  }

  private reconcile(): void {
    if (this.disposed) return
    const state = this.readState()
    if (state.status === 'ready') this.hasConfirmedValue = true
    const snapshot: NativeSettingsAvailabilitySnapshot = { ...state, hasLastConfirmedValue: this.hasConfirmedValue }
    const key = snapshot.status + ':' + snapshot.writable + ':' + snapshot.hasLastConfirmedValue + ':' + snapshot.retryable
    if (key !== this.lastKey) {
      this.lastKey = key
      for (const listener of this.listeners) listener()
    }
    if (snapshot.status === 'ready' || snapshot.status === 'unavailable') {
      this.attempts = 0
      this.clearTimer()
      return
    }
    if (snapshot.status === 'loading') {
      this.clearTimer()
      this.requestRead(false)
      return
    }
    if (!snapshot.retryable || this.timer !== undefined || this.inFlight || this.attempts >= RETRY_DELAYS.length) return
    const delay = RETRY_DELAYS[this.attempts++]!
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.requestRead(true)
    }, delay)
  }

  private clearTimer(): void {
    if (this.timer === undefined) return
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
