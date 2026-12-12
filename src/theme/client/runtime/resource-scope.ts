/** Register resources as they are acquired, including partially completed startup. */
export class PrismResourceScope {
  private cleanups: Array<() => void> = []
  private disposed = false

  constructor(private readonly report: (error: unknown) => void) {}

  add(cleanup: () => void): void {
    if (this.disposed) this.release(cleanup)
    else this.cleanups.push(cleanup)
  }

  own<T extends { destroy(): void }>(resource: T): T {
    this.add(() => resource.destroy())
    return resource
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const cleanup of this.cleanups.splice(0).reverse()) this.release(cleanup)
  }

  private release(cleanup: () => void): void {
    try { cleanup() } catch (error) { this.report(error) }
  }
}
