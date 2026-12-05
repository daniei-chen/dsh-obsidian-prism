// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { WorkbenchEnhancer, SIDEBAR_FOLD_LIMIT } from '../src/theme/client/runtime/workbench-enhancer.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

const prismCss = readFileSync(resolve(import.meta.dirname, '../src/theme/client/styles/prism-core.css'), 'utf8')

// rc.5 ui-sidebar/SidebarRoot.tsx and ui-workspace/rows/Rows.tsx expose slots,
// treeitems, row keys and aria-selected, without the older Prism row markers.
function mountSidebar(count = 2) {
  const slot = document.createElement('div')
  slot.setAttribute('data-slot', 'sidebar')
  const root = document.createElement('div')
  let width = 280
  root.getBoundingClientRect = () => new DOMRect(0, 0, width, 900)
  const scrollport = document.createElement('div')
  scrollport.setAttribute('data-sidebar-scrollport', '')
  const workspaceSlot = document.createElement('div')
  workspaceSlot.setAttribute('data-slot', 'sidebar.workspaces')
  const workspaces = document.createElement('div')
  const list = document.createElement('div')
  list.setAttribute('data-sidebar-list-area', '')
  const tree = document.createElement('div')
  tree.setAttribute('role', 'tree')
  const rows = Array.from({ length: count }, (_, index) => {
    const row = document.createElement('div')
    row.setAttribute('role', 'treeitem')
    row.setAttribute('data-row-key', `session:s${index}`)
    row.setAttribute('aria-selected', String(index === 0))
    row.tabIndex = 0
    row.textContent = `Session ${index}`
    row.getBoundingClientRect = () => new DOMRect(8, 180 + index * 32, 264, 32)
    tree.appendChild(row)
    return row
  })
  const fade = document.createElement('span')
  fade.className = 'scrollFade_fixture'
  fade.setAttribute('aria-hidden', 'true')
  list.appendChild(tree)
  workspaces.appendChild(list)
  workspaceSlot.appendChild(workspaces)
  scrollport.appendChild(workspaceSlot)
  root.append(scrollport, fade)
  slot.appendChild(root)
  document.body.appendChild(slot)
  return { slot, root, workspaces, workspaceSlot, scrollport, tree, rows, fade, setWidth: (next: number) => { width = next } }
}

describe('workbench sidebar rc.5 adaptation', () => {
  it('folds extra native navigation tools accessibly and restores them without hiding session treeitems', () => {
    document.documentElement.setAttribute('data-ag-prism-native', '1')
    document.body.innerHTML = '<div data-prism-nav-scrollport><nav><div><button>Plugins</button></div><div><button>Automation</button></div><div><button>Other tool</button></div><span><button aria-haspopup="menu">More</button></span></nav></div><div data-row-key="session:a" role="treeitem" tabindex="0">Keep visible</div>'
    try {
      enhancer.update({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on' }, 'en')
      const extra = document.querySelector<HTMLElement>('nav > div:nth-child(3)')!
      expect(extra.hidden).toBe(true)
      expect(extra.inert).toBe(true)
      expect(document.querySelector('[role="treeitem"]')?.hasAttribute('hidden')).toBe(false)
      document.querySelector<HTMLButtonElement>('.ag-cs-sb-more-btn')!.click()
      expect(extra.hidden).toBe(false)
      enhancer.update({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'off' }, 'en')
      expect(document.querySelector('.ag-cs-sb-more-btn')).toBeNull()
      expect(extra.hidden).toBe(false)
      expect(Boolean(extra.inert)).toBe(false)
    } finally { document.documentElement.removeAttribute('data-ag-prism-native') }
  })
  let enhancer: WorkbenchEnhancer
  let style: HTMLStyleElement
  let rules: CSSStyleRule[]

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.setAttribute('data-ag-cs-style', 'prism')
    document.documentElement.setAttribute('data-ag-cs-sidebar', 'on')
    document.documentElement.setAttribute('data-ag-cs-theme', 'light')
    document.documentElement.setAttribute('data-ag-cs-palette', 'obsidian')
    document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
    style = document.createElement('style')
    style.textContent = prismCss
    document.head.appendChild(style)
    rules = [...style.sheet!.cssRules].filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
    enhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
  })

  afterEach(() => {
    enhancer.destroy()
    style.remove()
    for (const attribute of ['style', 'sidebar', 'theme', 'palette', 'motion']) {
      document.documentElement.removeAttribute(`data-ag-cs-${attribute}`)
    }
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const selectedSurface = () => rules.find(rule => rule.style.getPropertyValue('background-image').startsWith('radial-gradient(58% 130%'))!
  const selectedAccent = () => rules.find(rule => rule.selectorText.endsWith('::after') && rule.style.getPropertyValue('background') === 'var(--ag-cs-sb-pill)')!

  it('matches real native selection and keeps the upstream accent after generation becomes idle', () => {
    const { root, rows } = mountSidebar()
    enhancer.attach()
    const selected = rows[0]!
    const other = rows[1]!
    const surface = selectedSurface()
    const accent = selectedAccent()
    const accentSelector = accent.selectorText.replace('::after', '')
    expect(root.hasAttribute('data-sidebar-root')).toBe(true)
    expect(selected.matches(surface.selectorText)).toBe(true)
    expect(selected.matches(accentSelector)).toBe(true)
    expect(other.matches(surface.selectorText)).toBe(false)
    expect(surface.style.getPropertyValue('transform')).toBe('')
    expect(surface.style.getPropertyValue('box-shadow')).toBe('var(--ag-cs-sidebar-row-shadow)')
    expect(accent.style.getPropertyValue('inset')).toBe('6px auto 6px 4px')
    expect(accent.style.getPropertyValue('width')).toBe('2.5px')
    expect(accent.style.getPropertyValue('box-shadow')).toBe('var(--ag-cs-sb-glow)')

    selected.setAttribute('data-streaming', 'true')
    enhancer.syncAll()
    selected.removeAttribute('data-streaming')
    enhancer.syncAll()
    expect(selected.matches(surface.selectorText)).toBe(true)
    expect(selected.matches(accentSelector)).toBe(true)
    selected.setAttribute('aria-selected', 'false')
    other.setAttribute('aria-selected', 'true')
    expect(selected.matches(surface.selectorText)).toBe(false)
    expect(other.matches(surface.selectorText)).toBe(true)
    expect(other.matches(accentSelector)).toBe(true)
  })

  it('scopes native/legacy row paint and sidebar fill aliases to their owning regions', () => {
    const { root, workspaces, rows, fade } = mountSidebar()
    enhancer.attach()
    const outside = rows[0]!.cloneNode(true) as HTMLElement
    document.body.appendChild(outside)
    const surface = selectedSurface()
    const accentSelector = selectedAccent().selectorText.replace('::after', '')
    expect(outside.matches(surface.selectorText)).toBe(false)
    expect(outside.matches(accentSelector)).toBe(false)
    const aliasRules = rules.filter(rule => rule.style.getPropertyValue('--dsw-specific-sidebar-fill') === 'var(--ag-cs-sidebar-surface)')
    expect(aliasRules).toHaveLength(1)
    expect(root.matches(aliasRules[0]!.selectorText)).toBe(true)
    expect(workspaces.matches(aliasRules[0]!.selectorText)).toBe(false)
    expect(fade.closest('[data-sidebar-root]')).toBe(root)
    // The existing host fade inherits the corrected surface alias. Its native
    // placement and height continue to come from SidebarRoot.module.css.
    expect(fade.style.cssText).toBe('')
    expect(root.style.cssText).toBe('')
    document.documentElement.setAttribute('data-ag-cs-palette', 'host')
    expect(root.matches(aliasRules[0]!.selectorText)).toBe(false)
    const hostSurface = rules.find(rule => rule.style.getPropertyValue('background-color') === 'var(--dsw-specific-sidebar-fill)')!
    expect(root.matches(hostSurface.selectorText)).toBe(true)
  })

  it.each(['light', 'dark'])('uses upstream selection surfaces in %s and removes them with sidebar restyling', (theme) => {
    document.documentElement.setAttribute('data-ag-cs-theme', theme)
    const { workspaces, rows } = mountSidebar()
    enhancer.attach()
    const surfaces = rules.filter(rule => rule.style.getPropertyValue('--ag-cs-sidebar-selected-fill') !== '' && workspaces.matches(rule.selectorText))
    expect(surfaces.at(-1)!.style.getPropertyValue('--ag-cs-sidebar-selected-fill').replace(/\s+/g, '')).toBe(theme === 'light' ? '#FFF' : 'rgba(255,255,255,0.068)')
    document.documentElement.setAttribute('data-ag-cs-sidebar', 'off')
    expect(rows[0]!.matches(selectedSurface().selectorText)).toBe(false)
    expect(rows[0]!.matches(selectedAccent().selectorText.replace('::after', ''))).toBe(false)
  })

  it('preserves the native tree, visible rows, focus and event handlers when navigation folding is enabled', () => {
    const { root, tree, rows } = mountSidebar(SIDEBAR_FOLD_LIMIT + 4)
    const click = vi.fn()
    const key = vi.fn()
    const last = rows.at(-1)!
    last.addEventListener('click', click)
    last.addEventListener('keydown', key)
    last.setAttribute('data-ag-sb-more-hidden', '1')
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on' }, 'en')
    enhancer.attach()
    expect([...tree.children]).toEqual(rows)
    expect(root.querySelector('[data-ag-sb-more-hidden]')).toBeNull()
    expect(root.querySelector('.ag-cs-sb-more-btn')).toBeNull()
    expect(rows.every(row => row.tabIndex === 0 && row.getAttribute('role') === 'treeitem')).toBe(true)
    last.focus()
    last.click()
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(document.activeElement).toBe(last)
    expect(click).toHaveBeenCalledOnce()
    expect(key).toHaveBeenCalledOnce()
  })

  it('follows aria selection through observation, keeps one local glide and cancels its timer on disable', async () => {
    const { rows } = mountSidebar(3)
    enhancer.attach()
    await vi.advanceTimersByTimeAsync(120)
    rows[0]!.setAttribute('aria-selected', 'false')
    rows[1]!.setAttribute('aria-selected', 'true')
    await vi.advanceTimersByTimeAsync(65)
    const firstPill = document.querySelector('.ag-cs-sidebar-glide-pill')!
    expect(firstPill.parentElement).toBe(rows[1])
    expect(document.body.querySelector(':scope > .ag-cs-sidebar-glide-pill')).toBeNull()
    const pillRule = rules.find(rule => rule.selectorText.endsWith(' .ag-cs-sidebar-glide-pill'))!
    expect(pillRule.style.getPropertyValue('position')).toBe('absolute')
    expect(pillRule.style.getPropertyValue('inset')).toBe('6px auto 6px 4px')
    rows[1]!.setAttribute('aria-selected', 'false')
    rows[2]!.setAttribute('aria-selected', 'true')
    await vi.advanceTimersByTimeAsync(65)
    expect(firstPill.isConnected).toBe(false)
    expect(document.querySelectorAll('.ag-cs-sidebar-glide-pill')).toHaveLength(1)
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')!.parentElement).toBe(rows[2])
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')).toBeNull()
    await vi.advanceTimersByTimeAsync(500)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('follows native wide state during width transitions and restores prior attributes', async () => {
    const { root, scrollport, setWidth } = mountSidebar()
    root.setAttribute('data-sidebar-collapsed', 'host-value')
    enhancer.attach()
    await vi.advanceTimersByTimeAsync(120)
    expect(root.hasAttribute('data-sidebar-collapsed')).toBe(false)
    scrollport.removeAttribute('data-sidebar-scrollport')
    root.className = 'root_fixture collapsed_fixture'
    await vi.advanceTimersByTimeAsync(120)
    expect(root.getBoundingClientRect().width).toBe(280)
    expect(root.getAttribute('data-sidebar-collapsed')).toBe('true')
    setWidth(52)
    scrollport.setAttribute('data-sidebar-scrollport', '')
    root.style.width = '280px'
    await vi.advanceTimersByTimeAsync(120)
    expect(root.hasAttribute('data-sidebar-collapsed')).toBe(false)
    enhancer.destroy()
    expect(root.getAttribute('data-sidebar-collapsed')).toBe('host-value')
    expect(root.hasAttribute('data-sidebar-root')).toBe(false)
  })

  it('updates legacy slot collapse markers when their root width changes', async () => {
    const { root, workspaces, setWidth } = mountSidebar()
    workspaces.querySelector('[data-sidebar-list-area]')!.removeAttribute('data-sidebar-list-area')
    enhancer.attach()
    await vi.advanceTimersByTimeAsync(120)
    setWidth(52)
    root.style.width = '52px'
    await vi.advanceTimersByTimeAsync(120)
    expect(root.getAttribute('data-sidebar-collapsed')).toBe('true')
    setWidth(280)
    root.className = 'wide_fixture'
    await vi.advanceTimersByTimeAsync(120)
    expect(root.hasAttribute('data-sidebar-collapsed')).toBe(false)
  })

  it('rebinds slot replacements, cleans detached roots and preserves host-owned native markers', () => {
    const previous = mountSidebar()
    enhancer.attach()
    const replacement = mountSidebar()
    previous.slot.replaceWith(replacement.slot)
    enhancer.syncAll()
    expect(previous.root.hasAttribute('data-sidebar-root')).toBe(false)
    expect(previous.workspaces.hasAttribute('data-sidebar-workspaces')).toBe(false)
    expect(replacement.root.hasAttribute('data-sidebar-root')).toBe(true)
    expect(replacement.workspaces.hasAttribute('data-sidebar-workspaces')).toBe(true)
    enhancer.destroy()
    expect(replacement.root.hasAttribute('data-sidebar-root')).toBe(false)
    replacement.root.setAttribute('data-sidebar-root', 'native')
    replacement.root.setAttribute('data-sidebar-collapsed', 'native')
    replacement.workspaces.setAttribute('data-sidebar-workspaces', 'native')
    enhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    enhancer.attach()
    enhancer.destroy()
    expect(replacement.root.getAttribute('data-sidebar-root')).toBe('native')
    expect(replacement.root.getAttribute('data-sidebar-collapsed')).toBe('native')
    expect(replacement.workspaces.getAttribute('data-sidebar-workspaces')).toBe('native')
  })

  it('resets selection history when the native tree disappears and releases pending animation on destroy', async () => {
    const { slot, rows } = mountSidebar()
    enhancer.attach()
    rows[0]!.setAttribute('aria-selected', 'false')
    rows[1]!.setAttribute('aria-selected', 'true')
    enhancer.syncAll()
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')).not.toBeNull()
    slot.remove()
    await vi.advanceTimersByTimeAsync(120)
    expect(slot.querySelector('.ag-cs-sidebar-glide-pill')).toBeNull()
    document.body.appendChild(slot)
    enhancer.syncAll()
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')).toBeNull()
    rows[1]!.setAttribute('aria-selected', 'false')
    rows[0]!.setAttribute('aria-selected', 'true')
    enhancer.syncAll()
    enhancer.destroy()
    await vi.advanceTimersByTimeAsync(500)
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})
