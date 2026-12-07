/** A character-budgeted LRU following upstream beta.7's translation cache limits. */
export class BoundedTextCache<T> {
  private readonly entries = new Map<string, { value: T; cost: number }>()
  private characters = 0
  constructor(private readonly cost: (value: T) => number, private readonly maxCharacters = 4 * 1024 * 1024, private readonly maxEntries = 1500) {}
  get(key: string): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    this.entries.delete(key); this.entries.set(key, entry)
    return entry.value
  }
  set(key: string, value: T): void {
    this.delete(key)
    const cost = key.length + this.cost(value)
    if (!Number.isFinite(cost) || cost < 0 || cost > this.maxCharacters || this.maxEntries <= 0) return
    while (this.entries.size >= this.maxEntries || this.characters + cost > this.maxCharacters) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) return
      this.delete(oldest)
    }
    this.entries.set(key, { value, cost }); this.characters += cost
  }
  delete(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    this.characters -= entry.cost; this.entries.delete(key)
  }
  clear(): void { this.entries.clear(); this.characters = 0 }
}
