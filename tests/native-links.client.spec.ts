// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OmniController } from '../src/theme/client/runtime/omni-client.ts'
import { openNativeWebLink } from '../src/native-links.ts'

let controller: OmniController | undefined
afterEach(() => { controller?.destroy(); document.body.replaceChildren(); vi.restoreAllMocks() })

describe('native website routing without the empty Omni URL preview', () => {
  it('reads the current Harness preference each time and falls back when the native browser is unavailable', () => {
    let preference = 'sidebar'
    const sidebar = vi.fn(), external = vi.fn()
    const services = { preference: () => preference, browserAvailable: () => true, openSidebar: sidebar, openExternal: external }
    openNativeWebLink('https://example.test/docs', services)
    expect(sidebar).toHaveBeenCalledWith('https://example.test/docs')
    preference = 'new-tab'
    openNativeWebLink('https://example.test/docs', services)
    expect(external).toHaveBeenCalledOnce()
    openNativeWebLink('https://example.test/docs', { ...services, browserAvailable: () => false }, 'builtin')
    expect(external).toHaveBeenCalledTimes(2)
    openNativeWebLink('javascript:alert(1)', services)
    expect(sidebar).toHaveBeenCalledOnce()
    expect(external).toHaveBeenCalledTimes(2)
  })

  it('routes regular release links and keyboard-activated bare websites while keeping file previews', () => {
    vi.stubGlobal('Highlight', undefined)
    document.body.innerHTML = '<a href="https://example.test/releases">Release notes</a><p data-message-id="m">localhost:5189/docs /workspace/file.ts</p>'
    const onOpenWeb = vi.fn(), onOpenPane = vi.fn()
    controller = new OmniController({ enabled: true, localeCode: 'en', linkTarget: 'builtin', getWorkspaceRoot: () => '/workspace', onOpenWeb, onOpenPane })
    document.querySelector('a')!.click()
    expect(onOpenWeb).toHaveBeenLastCalledWith('https://example.test/releases', undefined)
    const bare = document.querySelector<HTMLElement>('.ag-omni-autolink')!
    bare.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(onOpenWeb).toHaveBeenLastCalledWith('http://localhost:5189/docs', undefined)
    document.querySelector<HTMLElement>('[data-omni-target="/workspace/file.ts"]')!.click()
    expect(onOpenPane).toHaveBeenCalledWith(expect.objectContaining({ target: '/workspace/file.ts' }))
    expect(onOpenPane).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  it('leaves modified anchors, editing and internal hash navigation with the native owner', () => {
    document.body.innerHTML = '<a href="https://example.test">site</a><a href="#heading">heading</a><div contenteditable="true"><a href="https://example.test">draft</a></div>'
    const onOpenWeb = vi.fn()
    controller = new OmniController({ enabled: true, localeCode: 'en', linkTarget: 'builtin', getWorkspaceRoot: () => undefined, onOpenWeb })
    const anchors = document.querySelectorAll('a')
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers })
      anchors[0]!.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    anchors[1]!.click(); anchors[2]!.click()
    expect(onOpenWeb).not.toHaveBeenCalled()
  })
})
