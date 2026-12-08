import type * as Bond from './upstream-mascot-bond-core.cjs'
import type * as I18n from './upstream-mascot-bond-i18n.cjs'

export interface MascotCodexPanel {
  el: HTMLElement
  sync(snapshot?: Bond.BondSnapshot): void
  getSelectedPet(): Bond.BondSpecies | null
  setSelectedPet(pet: string | null): Bond.BondSpecies | null
  dispose(): void
}
export interface MascotCodexStageOptions {
  doc: Document
  win: Window | null
  view: HTMLElement
  hdrRight: HTMLElement
  api: { setPaused(paused: boolean): void; sync(): void }
  getLang(): string
  uiText?(locale: string): Readonly<Record<string, string>>
}
export interface MascotCodexStage {
  sync(snapshot?: Bond.BondSnapshot): void
  onOpen(): void
  onClose(): void
  dispose(): void
  getMode(): 'stage' | 'codex'
  showCodex(): void
}
export interface MascotCodexOptions {
  doc?: Document
  win?: Window | null
  container?: HTMLElement
  inlineHost?: HTMLElement
  getLang?(): string
  uiText?(locale: string): Readonly<Record<string, string>>
  selectedPet?: string | null
  onClose?(): void
  showClose?: boolean
  showHint?: boolean
  title?: string
  openModal?(options: {
    title: string
    content: HTMLElement
    actions: { label: string; variant: string; onClick(close?: (result: boolean) => void): void }[]
    onClose(): void
    onCancel(): void
  }): { close?(): void } | null
}
export interface MascotCodexHandle {
  ok: boolean
  mode?: 'dialog' | 'inline' | 'modal-callback'
  el?: HTMLElement
  dialog?: HTMLElement
  panel: MascotCodexPanel | null
  close(): void
  dispose(): void
}
export interface MascotCodexUi {
  readonly STYLE_ID: string
  readonly STORAGE_KEY: string
  readonly EVENT_NAME: string
  attachToStage(options: MascotCodexStageOptions): MascotCodexStage | null
  mountCodexPanel(options: MascotCodexOptions & { container: HTMLElement }): MascotCodexPanel | null
  openCodex(options?: MascotCodexOptions): MascotCodexHandle
  dispose(doc?: Document): void
}
export interface MascotCodexDependencies { bond: typeof Bond; i18n: typeof I18n }
/** A factory prevents global export lookup and keeps panel ownership explicit. */
export default function createMascotCodexUi(dependencies: MascotCodexDependencies): MascotCodexUi
