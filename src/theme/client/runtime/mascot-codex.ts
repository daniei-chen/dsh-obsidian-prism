/** Small settings entry; the original Codex DOM and CSS load on explicit use. */
import bond from './upstream-mascot-bond-core.cjs'
import i18n from './upstream-mascot-bond-i18n.cjs'
import type { MascotCodexDependencies, MascotCodexStage, MascotCodexStageOptions, MascotCodexUi } from './upstream-mascot-codex-ui.cjs'

export type { MascotCodexDependencies, MascotCodexUi } from './upstream-mascot-codex-ui.cjs'
export type MascotCodexLoader = (dependencies: MascotCodexDependencies) => Promise<MascotCodexUi>

/** Own the pending activation and remove all panel listeners when settings close. */
export function attachDeferredMascotCodex(options: MascotCodexStageOptions & { loadCodex?: MascotCodexLoader }) {
  const { doc, win, hdrRight, getLang, loadCodex } = options
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'ag-cs-codex-toggle'
  button.setAttribute('data-ag-stage-codex-load', '1')
  button.disabled = loadCodex === undefined
  Object.assign(button.style, { borderRadius: '999px', padding: '2px 9px', color: 'inherit', background: 'transparent', cursor: 'pointer' })
  hdrRight.insertBefore(button, hdrRight.firstChild)
  let controller: MascotCodexStage | null = null
  let pending: Promise<MascotCodexUi> | null = null
  let opened = false, disposed = false, generation = 0
  const activeElement = () => {
    let el = doc.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    return el
  }

  const sync = () => {
    if (disposed) return
    if (controller) { controller.sync(); return }
    const snapshot = bond.readSnapshot(win)
    const discovered = bond.CODEX_CATALOG.filter(entry => {
      const record = snapshot.codex[entry.id]
      return record && (record.n > 0 || record.p.length > 0)
    }).length
    button.textContent = `${i18n.t(getLang(), 'mascotCodexBtn')} ${discovered}/${bond.CODEX_CATALOG.length}`
  }
  const activate = async () => {
    if (disposed || !opened || !loadCodex || controller) return
    const ticket = ++generation
    const hadFocus = activeElement() === button
    button.disabled = true
    button.setAttribute('aria-busy', 'true')
    try {
      pending ??= loadCodex({ bond, i18n })
      const ui = await pending
      if (disposed || !opened || ticket !== generation) return
      controller = ui.attachToStage(options)
      if (!controller) throw new Error('Mascot Codex stage could not mount')
      controller.onOpen()
      controller.showCodex()
      win?.removeEventListener(bond.EVENT_NAME, sync)
      const moveFocus = hadFocus && (activeElement() === button || activeElement() === doc.body)
      button.hidden = true
      if (moveFocus) hdrRight.querySelector<HTMLElement>('[data-ag-stage-codex-toggle]')?.focus({ preventScroll: true })
    } catch {
      if (!disposed && ticket === generation) {
        controller?.dispose()
        controller = null
        button.hidden = false
        if (opened) win?.addEventListener(bond.EVENT_NAME, sync)
        sync()
      }
      pending = null // The next explicit click retries a failed chunk load.
    } finally {
      if (!disposed && ticket === generation) {
        button.disabled = loadCodex === undefined
        button.removeAttribute('aria-busy')
      }
    }
  }
  const onClick = () => { void activate() }
  button.addEventListener('click', onClick)
  const onClose = () => {
    opened = false
    generation += 1
    win?.removeEventListener(bond.EVENT_NAME, sync)
    controller?.dispose()
    controller = null
    bond.flushStores(win)
    button.hidden = false
    button.disabled = loadCodex === undefined
    button.removeAttribute('aria-busy')
  }
  sync()
  return {
    sync,
    onOpen() {
      if (disposed || opened) return
      opened = true
      win?.addEventListener(bond.EVENT_NAME, sync)
      sync()
    },
    onClose,
    dispose() {
      if (disposed) return
      onClose()
      disposed = true
      button.removeEventListener('click', onClick)
      button.remove()
    },
  }
}
