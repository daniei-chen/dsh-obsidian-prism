// SPDX-License-Identifier: GPL-3.0-only
// Keyboard intent adapted from RMvdesi/obsidian-prism beta.10
// vendor/side-panel-vtabs/vtabs-collapsed-ux.js.

import { SIDE_PANEL_VTABS_KEY_INTENT_MS } from './side-panel-vtabs-constants.ts'

export interface VtabsKeyboardEventLike {
  readonly key: string
  readonly isComposing?: boolean
  readonly keyCode?: number
}

export interface VtabsFocusTiming {
  readonly lastKeyDownAt?: number
  readonly lastPointerDownAt?: number
  readonly now?: number
}

export function isVtabsComposingKey(event: VtabsKeyboardEventLike): boolean {
  return event.isComposing === true || event.keyCode === 229
}

/** vtabs-collapsed-ux.js treats Tab, arrows, Home, End and F6 as keyboard navigation. */
export function isVtabsKeyboardNavigationKey(key: string): boolean {
  return /^(?:Tab$|Arrow|Home$|End$|F6$)/.test(key)
}

export function isVtabsFocusVisible(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object'
    || typeof (target as Element).matches !== 'function') return false
  try {
    const element = target as Element
    return element.matches(':focus-visible') && !element.matches(':not(:focus-visible)')
  } catch {
    return false
  }
}

/**
 * A pointer focus inside the previous 400 ms wins. Otherwise recent keyboard
 * navigation or a browser focus-visible match permits keyboard preview.
 */
export function isVtabsKeyboardFocusIntent(target: EventTarget | null, timing: VtabsFocusTiming = {}): boolean {
  const now = timing.now ?? Date.now()
  const pointer = timing.lastPointerDownAt ?? 0
  if (pointer > 0 && now - pointer < SIDE_PANEL_VTABS_KEY_INTENT_MS) return false
  const keyboard = timing.lastKeyDownAt ?? 0
  if (keyboard > 0 && now - keyboard < SIDE_PANEL_VTABS_KEY_INTENT_MS) return true
  return isVtabsFocusVisible(target)
}
