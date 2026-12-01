// Modal: controlled full-viewport dialog (create-workspace and similar).
// The overlay portals to this document's body so ancestor stacking contexts
// cannot leave sticky page controls above the mask. This is still an in-page
// WebUI dialog; it never creates or targets another browser/native window.

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { IconCloseOutline16 } from './icons/index.tsx'
import css from './Modal.module.css'

/** Only the front dialog owns document keyboard events, including nested portals. */
function isFrontDialog(dialog: HTMLElement): boolean {
  const dialogs = Array.from(dialog.ownerDocument.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
    .filter(item => item.closest('[hidden], [inert], [aria-hidden="true"]') === null)
  return dialogs.at(-1) === dialog
}

/** Re-read live controls so async directory listings and disabled actions join the Tab cycle. */
function dialogControls(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(
    'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]',
  )).filter(control => control.tabIndex >= 0 && !control.matches(':disabled, [aria-disabled="true"]')
    && control.closest('[hidden], [inert], [aria-hidden="true"]') === null
    && !['hidden', 'collapse'].includes(getComputedStyle(control).visibility)
    && control.getClientRects().length > 0)
}

/**
 * Render a centered modal over a blurred page mask. Opening moves focus inside;
 * Tab stays inside the front dialog and closing returns to its surviving opener.
 * Nested dialogs and portaled menus own their keyboard events independently.
 * @param props.open - whether the dialog is showing.
 * @param props.onClose - Escape or mask click.
 * @param props.title - dialog heading (aria-label in every mode).
 * @param props.closeLabel - accessible close-button label.
 * @param props.description - optional supporting sentence under the title.
 * @param props.children - body (inputs, etc.).
 * @param props.footer - action row (Cancel / Create).
 * @param props.contentClassName - optional class for a scrollable content region.
 * @param props.headless - render children directly in the card (no default
 * header/close/body chrome) for dialogs whose figma frame owns its own
 * header structure; mask, card, Escape, and aria-label remain.
 * @param props.closeLabel - close-button aria label; the owner passes
 * localized copy (this package is cordis-free, so copy arrives via props).
 * @returns null when closed; otherwise the overlay tree.
 */
export function Modal({
  open, onClose, title, closeLabel = 'Close', description, children, footer, className, contentClassName, headless = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  closeLabel?: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  className?: string
  contentClassName?: string
  headless?: boolean
}) {
  const panel = useRef<HTMLDivElement | null>(null)
  const activation = useRef(0)
  const opener = useRef<HTMLElement | null>(null)
  const entering = useRef(true)

  useEffect(() => {
    const dialog = panel.current
    if (!open || dialog === null) return
    const doc = dialog.ownerDocument
    if (!dialog.contains(doc.activeElement)) {
      opener.current = doc.activeElement instanceof HTMLElement ? doc.activeElement : null
    }
    const previous = opener.current
    const lifetime = ++activation.current
    entering.current = false
    if (isFrontDialog(dialog) && !dialog.contains(doc.activeElement)) {
      (dialogControls(dialog)[0] ?? dialog).focus()
    }
    return () => {
      entering.current = true
      // Wait for the close commit; StrictMode replay or a reopened instance retires this return.
      queueMicrotask(() => {
        if (activation.current !== lifetime || previous === null || !previous.isConnected
          || previous.matches(':disabled, [aria-disabled="true"]')
          || previous.closest('[hidden], [inert], [aria-hidden="true"]') !== null) return
        const current = doc.activeElement
        if (current !== doc.body && current !== doc.documentElement && current !== previous
          && !dialog.contains(current)) return
        previous.focus({ preventScroll: true })
      })
    }
  }, [open])

  useEffect(() => {
    const dialog = panel.current
    if (!open || dialog === null) return
    const doc = dialog.ownerDocument
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !isFrontDialog(dialog)) return
      const target = e.target instanceof Element ? e.target : doc.activeElement
      if (target !== null && target.closest('[role="menu"], [role="listbox"]') !== null) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
      if (e.key !== 'Tab') return
      const controls = dialogControls(dialog)
      const first = controls[0]
      const last = controls.at(-1)
      if (first === undefined) {
        e.preventDefault()
        dialog.focus()
      } else if (e.shiftKey && (doc.activeElement === first || !controls.includes(doc.activeElement as HTMLElement))) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && (doc.activeElement === last || !controls.includes(doc.activeElement as HTMLElement))) {
        e.preventDefault()
        first.focus()
      }
    }
    doc.addEventListener('keydown', onKeyDown)
    return () => { doc.removeEventListener('keydown', onKeyDown) }
  }, [open, onClose])

  if (!open) return null

  return createPortal((
    <div className={css.root} role="presentation">
      <div className={css.mask} aria-hidden="true" onClick={onClose} />
      <div
        ref={panel}
        className={clsx(css.dialog, className)}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onFocusCapture={(event) => {
          // React autoFocus runs before effects; retain the element it displaced.
          if (entering.current && event.currentTarget.contains(event.target)
            && event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) {
            opener.current = event.relatedTarget
          }
        }}
      >
        {headless
          ? children
          : (
            <>
              <div className={clsx(css.content, contentClassName)}>
                <div className={css.header}>
                  <h2 className={css.title}>{title}</h2>
                  <button type="button" className={css.close} aria-label={closeLabel} onClick={onClose}>
                    <IconCloseOutline16 size={14} />
                  </button>
                </div>
                {description !== undefined && description !== '' && (
                  <p className={css.description}>{description}</p>
                )}
                {children !== undefined && <div className={css.body}>{children}</div>}
              </div>
              {footer !== undefined && <div className={css.footer}>{footer}</div>}
            </>
          )}
      </div>
    </div>
  ), document.body)
}
