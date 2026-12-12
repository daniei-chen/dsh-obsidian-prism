// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativePrismLayout } from '../src/native-layout.ts'
import { NativePermissionIcons } from '../src/native-permission-icons.ts'

const readOnly = '<svg viewBox="0 0 16 16" width="16"><path d="M5.08545 8.13775L7.18455 10.2368" /></svg>'
const fullAccess = '<svg viewBox="0 0 16 16" width="16"><path d="M6.59624 2.14853C7.50155 1.80917" /><path d="M8 4.39209V9.89209" /></svg>'

afterEach(() => document.body.replaceChildren())

describe('native upstream permission artwork', () => {
  it('keeps original native nodes, handlers and full-access confirmation; restores all icon attributes on disable', () => {
    document.body.innerHTML = `<div data-slot="conversation.input.permission"><button aria-label="read only">${readOnly}</button></div><div role="menu" data-anchor-side="top"><button role="menuitem">${fullAccess}<span>Full access</span></button><button role="menuitem"><svg viewBox="0 0 16 16"><path d="custom" /></svg>Custom</button></div>`
    const trigger = document.querySelector<HTMLButtonElement>('button')!
    const nativeSvg = trigger.querySelector('svg')!
    const nativeMenuItem = document.querySelector<HTMLButtonElement>('[role="menuitem"]')!
    const select = vi.fn(), confirm = vi.fn()
    trigger.addEventListener('click', select)
    nativeMenuItem.addEventListener('click', confirm)
    const originalMarkup = document.body.innerHTML
    const icons = new NativePermissionIcons(document)
    icons.sync(true)
    const originalOwned = document.querySelector('.ag-prism-va-svg')!
    expect(originalOwned.getAttribute('data-kind')).toBe('request_review')
    expect(nativeMenuItem.querySelector('.ag-prism-va-svg')?.getAttribute('data-kind')).toBe('turbo')
    expect(document.querySelectorAll('[data-ag-prism-va-icon]')).toHaveLength(2)
    expect(nativeSvg.isConnected).toBe(true)
    expect(nativeMenuItem.querySelector('span')?.textContent).toBe('Full access')
    expect(document.querySelectorAll('linearGradient[id]')).toHaveLength(2)
    expect(new Set([...document.querySelectorAll('linearGradient')].map(node => node.id)).size).toBe(2)
    icons.sync(true)
    expect(document.querySelector('.ag-prism-va-svg')).toBe(originalOwned)
    trigger.click(); nativeMenuItem.click()
    expect(select).toHaveBeenCalledOnce()
    expect(confirm).toHaveBeenCalledOnce()
    icons.sync(false)
    expect(document.body.innerHTML).toBe(originalMarkup)
    icons.destroy()
  })

  it('updates the artwork when React reuses a native icon for a different permission and releases detached menus', () => {
    document.body.innerHTML = `<div data-slot="conversation.input.permission"><button>${readOnly}</button></div>`
    const icons = new NativePermissionIcons(document)
    icons.sync(true)
    const original = document.querySelector('svg:not([data-ag-prism-va-icon])')!
    original.innerHTML = '<path d="M6.59624 2.14853C7.50155 1.80917" /><path d="M8 4.39209V9.89209" />'
    icons.sync(true)
    expect(document.querySelector('[data-prism-permission-trigger]')?.getAttribute('data-ag-prism-perm-preset')).toBe('turbo')
    expect(document.querySelectorAll('[data-ag-prism-va-icon]')).toHaveLength(1)
    const button = original.parentElement!
    button.remove()
    icons.sync(true)
    expect(button.querySelector('[data-ag-prism-va-icon]')).toBeNull()
    expect(original.hasAttribute('data-ag-prism-va-orig-svg')).toBe(false)
    expect(button.hasAttribute('data-prism-permission-trigger')).toBe(false)
    icons.destroy()
  })

  it('is opt in and follows the theme lifetime through the native adapter', () => {
    document.body.innerHTML = `<div data-slot="conversation.input.permission"><button>${readOnly}</button></div>`
    const layout = new NativePrismLayout(document)
    layout.configure(true)
    expect(document.querySelector('[data-ag-prism-va-icon]')).toBeNull()
    layout.configure(true, 12, 'en', 'duotone')
    expect(document.querySelector('[data-ag-prism-va-icon]')).not.toBeNull()
    layout.configure(false)
    expect(document.querySelector('[data-ag-prism-va-icon]')).toBeNull()
    layout.destroy()
  })

  it('transfers decoration ownership when a native SVG moves from a trigger to a menu option', () => {
    document.body.innerHTML = `<div data-slot="conversation.input.permission"><button data-ag-prism-perm-preset="host">${readOnly}</button></div><div role="menu" data-anchor-side="top"><button role="menuitem"></button></div>`
    const trigger = document.querySelector('button')!
    const option = document.querySelector('[role="menuitem"]')!
    const original = trigger.querySelector('svg')!
    const icons = new NativePermissionIcons(document)
    icons.sync(true)
    option.append(original)
    icons.sync(true)
    expect(trigger.getAttribute('data-ag-prism-perm-preset')).toBe('host')
    expect(trigger.hasAttribute('data-prism-permission-trigger')).toBe(false)
    expect(trigger.querySelector('[data-ag-prism-va-icon]')).toBeNull()
    expect(option.getAttribute('data-ag-prism-perm-preset')).toBe('request_review')
    expect(option.hasAttribute('data-prism-permission-option')).toBe(true)
    expect(option.querySelector('[data-ag-prism-va-icon]')).not.toBeNull()
    expect(document.querySelectorAll('[data-ag-prism-va-icon]')).toHaveLength(1)
    icons.destroy()
    expect(option.querySelector('svg')).toBe(original)
    expect(option.hasAttribute('data-prism-permission-option')).toBe(false)
    expect(trigger.getAttribute('data-ag-prism-perm-preset')).toBe('host')
  })

  it('releases still-connected icons when their native SVG leaves a permission control', () => {
    document.body.innerHTML = `<div data-slot="conversation.input.permission"><button>${readOnly}</button></div><main></main>`
    const trigger = document.querySelector('button')!
    const original = trigger.querySelector('svg')!
    const icons = new NativePermissionIcons(document)
    icons.sync(true)
    document.querySelector('main')!.append(original)
    icons.sync(true)
    expect(original.isConnected).toBe(true)
    expect(original.hasAttribute('data-ag-prism-va-orig-svg')).toBe(false)
    expect(document.querySelector('[data-ag-prism-va-icon]')).toBeNull()
    expect(trigger.hasAttribute('data-prism-permission-trigger')).toBe(false)
    expect(trigger.hasAttribute('data-ag-prism-perm-preset')).toBe(false)
    icons.destroy()
  })

  it('repairs a replaced icon seat without recreating artwork or touching native selection attributes', () => {
    document.body.innerHTML = `<div role="menu" data-anchor-side="top"><button role="menuitem" aria-checked="true"><span>${fullAccess}</span></button></div>`
    const option = document.querySelector('button')!
    const original = option.querySelector('svg')!
    const icons = new NativePermissionIcons(document)
    icons.sync(true)
    const artwork = option.querySelector('[data-ag-prism-va-icon]')!
    const newSeat = document.createElement('span')
    option.append(newSeat)
    newSeat.append(original)
    icons.sync(true)
    expect(artwork.parentElement).toBe(newSeat)
    artwork.remove()
    icons.sync(true)
    expect(option.querySelector('[data-ag-prism-va-icon]')).toBe(artwork)
    expect(option.getAttribute('aria-checked')).toBe('true')
    expect(option.hasAttribute('data-ag-prism-va-selected')).toBe(false)
    icons.destroy()
    expect(option.getAttribute('aria-checked')).toBe('true')
  })
})
