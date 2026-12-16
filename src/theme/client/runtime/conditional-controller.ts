/** Owns an optional controller and its cancellable, pre-instantiation boot configuration read. */

interface ConfigurableController<Config> {
  configure(config: Partial<Config>): void
  destroy(): void
}

type ControllerFactory<Config, Controller> = (config: Config) => Controller

/**
 * Create a controller only for an enabled configuration; cancellation invalidates late boot responses.
 * @typeParam Config - Configuration retained between enabled lifetimes.
 * @typeParam Controller - Controller released on disable or owner destruction.
 */
export class ConditionalController<Config extends { enabled: boolean }, Controller extends ConfigurableController<Config>> {
  private instance: Controller | undefined
  private request: { abort: AbortController; edits: Partial<Config> } | undefined
  private disposed = false
  private explicitEnabled = false
  private activation: object | undefined
  private factory: ControllerFactory<Config, Controller> | undefined

  constructor(
    private config: Config,
    private readonly create: ControllerFactory<Config, Controller> | { load: () => Promise<ControllerFactory<Config, Controller>> },
    private readonly options: {
      canActivate?: (config: Config) => boolean
      onUpdate?: (update: Partial<Config>) => void
      /** Must invalidate pending controller work and release its resources exactly once. */
      release?: (controller: Controller) => void
      /** Invoked after a factory instance becomes current, including deferred module arrival. */
      onInstance?: (controller: Controller) => void
      onLoadError?: (error: unknown) => void
    } = {},
  ) {}

  /** Current resource owner; absent while disabled or waiting for configuration or module arrival. */
  get current(): Controller | undefined { return this.instance }

  /**
   * Apply live settings, retaining partial edits across a pending boot read.
   * @param update - New fields; an explicit enabled value supersedes any pending boot response.
   */
  configure(update: Partial<Config>): void {
    if (this.disposed) return
    if (typeof update.enabled === 'boolean') {
      this.explicitEnabled = true
      this.cancelRead()
    } else if (this.request !== undefined) {
      Object.assign(this.request.edits, update)
    }
    this.config = { ...this.config, ...update }
    this.options.onUpdate?.(update)
    if (!this.config.enabled || this.options.canActivate?.(this.config) === false) {
      this.release()
    } else if (this.instance !== undefined) {
      this.instance.configure(this.config)
    } else {
      this.activate()
    }
  }

  /**
   * Read opted-in boot settings without constructing the controller first.
   * @param load - Abort-aware host configuration reader; failed reads leave the feature inactive.
   */
  async hydrate(load: (signal: AbortSignal) => Promise<Partial<Config>>): Promise<void> {
    if (this.disposed || this.explicitEnabled || this.request !== undefined) return
    const request = { abort: new AbortController(), edits: {} as Partial<Config> }
    this.request = request
    let loaded: Partial<Config>
    try {
      loaded = await load(request.abort.signal)
    } catch {
      // A failed optional boot read leaves no controller; explicit settings can still enable it later.
      if (this.request === request) this.request = undefined
      return
    }
    if (this.request !== request) return
    this.request = undefined
    this.configure({ ...loaded, ...request.edits })
  }

  /** Cancel pending activation and release the controller once; subsequent updates are ignored. */
  destroy(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelRead()
    this.release()
  }

  private cancelRead(): void {
    const request = this.request
    this.request = undefined
    request?.abort.abort()
  }

  private activate(): void {
    if (this.factory !== undefined) {
      this.instantiate(this.factory)
      return
    }
    if (typeof this.create === 'function') {
      this.instantiate(this.create)
      return
    }
    if (this.activation !== undefined) return
    const activation = {}
    this.activation = activation
    let loading: Promise<ControllerFactory<Config, Controller>>
    try { loading = this.create.load() }
    catch (error) { this.activation = undefined; this.report(error); return }
    void loading.then((factory) => {
      if (this.activation !== activation) return
      this.factory = factory
      this.activation = undefined
      this.instantiate(factory)
    }).catch((error: unknown) => {
      if (this.activation !== activation) return
      this.activation = undefined
      this.report(error)
    })
  }

  private instantiate(factory: ControllerFactory<Config, Controller>): void {
    try { this.instance = factory(this.config) }
    catch (error) { this.report(error); return }
    try { this.options.onInstance?.(this.instance) }
    catch (error) { this.report(error) }
  }

  private report(error: unknown): void {
    if (this.options.onLoadError !== undefined) this.options.onLoadError(error)
    else console.error('Prism deferred controller could not load', error)
  }

  private release(): void {
    this.activation = undefined
    const instance = this.instance
    this.instance = undefined
    if (instance === undefined) return
    if (this.options.release !== undefined) this.options.release(instance)
    else instance.destroy()
  }
}
