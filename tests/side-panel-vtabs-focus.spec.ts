// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import {
  isVtabsComposingKey,
  isVtabsFocusVisible,
  isVtabsKeyboardFocusIntent,
  isVtabsKeyboardNavigationKey,
} from '../src/theme/shared/side-panel-vtabs-focus.ts'

it('separates recent pointer focus from keyboard navigation and composition', () => {
  expect(isVtabsKeyboardFocusIntent(document.body, {
    now: 1000, lastKeyDownAt: 850, lastPointerDownAt: 0,
  })).toBe(true)
  expect(isVtabsKeyboardFocusIntent(document.body, {
    now: 1000, lastKeyDownAt: 850, lastPointerDownAt: 700,
  })).toBe(false)
  expect(isVtabsKeyboardFocusIntent(document.body, {
    now: 2000, lastKeyDownAt: 1000, lastPointerDownAt: 500,
  })).toBe(false)

  expect(isVtabsKeyboardNavigationKey('Tab')).toBe(true)
  expect(isVtabsKeyboardNavigationKey('ArrowDown')).toBe(true)
  expect(isVtabsKeyboardNavigationKey('PageDown')).toBe(false)
  expect(isVtabsKeyboardNavigationKey('Enter')).toBe(false)
  expect(isVtabsComposingKey({ key: 'Tab', isComposing: true })).toBe(true)
  expect(isVtabsComposingKey({ key: 'Tab', keyCode: 229 })).toBe(true)
  expect(isVtabsComposingKey({ key: 'Tab' })).toBe(false)
})

it('uses focus-visible only when no recent input intent is available', () => {
  const button = document.createElement('button')
  document.body.append(button)
  const matches = vi.spyOn(button, 'matches').mockImplementation(selector => selector === ':focus-visible')
  expect(isVtabsFocusVisible(button)).toBe(true)
  expect(isVtabsKeyboardFocusIntent(button, { now: 1000 })).toBe(true)
  matches.mockReturnValue(false)
  expect(isVtabsKeyboardFocusIntent(button, { now: 1000 })).toBe(false)
  expect(isVtabsFocusVisible(document)).toBe(false)
  button.remove()
})
