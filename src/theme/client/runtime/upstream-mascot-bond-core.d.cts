/** Private port of the pinned upstream Mascot Bond state channel. */
export type BondSpecies = 'clawd' | 'cat' | 'dragon' | 'whale'
export type CodexEntryId = 'poke' | 'pet' | 'feed_donut' | 'feed_coffee' | 'sleep_wake' | 'tower_stack' | 'toss_angry' | 'chroma_cat'
  | 'typing_punct' | 'send_salute' | 'slash_theater' | 'camp_handoff' | 'code_copied' | 'ripple_gaze'
  | 'task_complete' | 'files_changed' | 'drag_social' | 'mini_crabs'
export interface BondSnapshot {
  v: 1
  pets: Record<BondSpecies, { xp: number }>
  codex: Partial<Record<CodexEntryId, { n: number; p: BondSpecies[] }>>
}
export interface BondLevel {
  lv: number
  titleKey: string
  minXp: number
  nextMinXp: number | null
  xp: number
  progress: number
}
export interface CodexEntry {
  readonly id: CodexEntryId
  readonly cat: 'direct' | 'workflow' | 'ecosystem'
  readonly xp: number
  readonly cdMs: number
  readonly titleKey: string
  readonly hintKey: string
  readonly secret?: boolean
  readonly species?: readonly BondSpecies[]
}
export interface BondRecordResult {
  ok: boolean
  entryId: string
  xpGained: number
  discoveredNew: boolean
  leveledUpSpecies: BondSpecies[]
  grantedBySpecies: Partial<Record<BondSpecies, number>>
}
export interface BondStore {
  record(id: string, species?: string | readonly string[], nowMs?: number): BondRecordResult
  getSnapshot(): BondSnapshot
  flush(): boolean
  dispose(): void
}
export interface BondStoreOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
  nowFn?: () => number
  document?: Document
  onChange?: (change: BondRecordResult & { snapshot: BondSnapshot }) => void
}
export interface BondActor { kind: BondSpecies; sym?: string | null; symUntil: number }
export interface RigBond {
  rb(id: CodexEntryId, species?: 0 | 1 | string | readonly string[], now?: number): BondRecordResult
  ri(type: string, pair: string, now: number): BondRecordResult | null
  state(): BondSnapshot
  flush(): boolean
  dispose(): void
}
export const STORAGE_KEY: 'ag-prism:mascot-bond-v1'
export const EVENT_NAME: 'ag-prism:mascot-bond-updated'
export const PET_SPECIES: readonly BondSpecies[]
export const BOND_LEVELS: readonly Readonly<{ lv: number; minXp: number; titleKey: string }>[]
export const CODEX_CATALOG: readonly CodexEntry[]
export function normalizeSpecies(species: unknown): BondSpecies | null
export function resolveBondLevel(xp: unknown): BondLevel
export function readSnapshot(win?: Window | null, options?: BondStoreOptions): BondSnapshot
export function flushStores(win?: Window | null, options?: BondStoreOptions): boolean
export function createBondStore(win?: Window | null, options?: BondStoreOptions): BondStore
export function mountRigBond(win: Window | null, config: {
  storage?: BondStoreOptions['storage']
  nowFn(): number
  mains(): BondActor[]
  workers(): BondActor[]
  tower(id: string): string[]
  ent(id: string): BondActor | null
  isMini(actor: BondActor): boolean
}): RigBond
export function openCodex<T>(options: T, ui?: { openCodex(options: T): unknown }): unknown
