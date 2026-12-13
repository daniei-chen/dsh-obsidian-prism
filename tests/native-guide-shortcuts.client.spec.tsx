// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NativeGuide, type NativeGuideEntry, type NativeGuideProps } from '../src/native-guide.tsx'

const files = { providerId: '@deepseek-ai/dsh-client-ui-sidebar-files', kind: 'files', id: 'workspace', commandId: 'workspace.files', title: () => 'Files' }
const terminal = { providerId: '@deepseek-ai/dsh-client-ui-sidebar-terminal', kind: 'terminal', id: 'new', title: () => 'Terminal' }

function guide(entries: NativeGuideEntry[]) {
  const actions = { openTab: vi.fn(), close: vi.fn() }
  const props: NativeGuideProps = {
    useTabInfo: () => ({ tab: { actions } }), useGuideEntries: select => select(entries), useLanguage: select => select('en'),
  }
  return { props, actions }
}

const keys = (button: HTMLElement) => Array.from(button.querySelectorAll('kbd'), key => key.textContent)

afterEach(cleanup)
describe('native tool shortcuts on the custom guide', () => {
  it('follows the exact command through rebinding, a two-step sequence and unbinding without replacing the launcher', () => {
    const { props, actions } = guide([files])
    const listeners = new Set<() => void>()
    let binding: { id: string; keys: string[]; aria?: string } = { id: 'workspace.files', keys: ['Ctrl', '+', 'Shift', '+', 'F'], aria: 'Control+Shift+F' }
    props.useShortcuts = select => select([
      { id: 'files', keys: ['F1'], aria: 'F1' },
      useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => binding),
    ])
    const ui = render(<NativeGuide {...props} />)
    const launch = screen.getByRole('button', { name: 'Files' })
    expect(keys(launch)).toEqual(binding.keys)
    expect(launch.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+F')
    binding = { id: 'workspace.files', keys: ['⌘', 'K', 'F'] }
    act(() => { listeners.forEach(listener => listener()) })
    expect(keys(launch)).toEqual(['⌘', 'K', 'F'])
    expect(launch.hasAttribute('aria-keyshortcuts')).toBe(false)
    binding = { id: 'workspace.files', keys: [] }
    act(() => { listeners.forEach(listener => listener()) })
    expect(launch.querySelector('[data-prism-guide-shortcut]')).toBeNull()
    fireEvent.click(launch)
    expect(actions.openTab).toHaveBeenCalledExactlyOnceWith('files', { replaceTab: true })
    ui.unmount()
    expect(listeners.size).toBe(0)
  })

  it('leaves shortcuts absent without the hook, a matching command or an explicit provider association', () => {
    const { props } = guide([files, { ...terminal, providerId: '@other/terminal' }, { ...terminal, id: 'other' }])
    const ui = render(<NativeGuide {...props} />)
    expect(ui.container.querySelector('[aria-keyshortcuts], kbd')).toBeNull()
    ui.rerender(<NativeGuide {...props} useShortcuts={select => select([{ id: 'terminal.new', keys: ['F9'], aria: 'F9' }])} />)
    expect(ui.container.querySelector('[aria-keyshortcuts], kbd')).toBeNull()
  })

  it('shows the provider’s terminal.new shortcut on the launcher while preserving the separate shell menu', async () => {
    const { props, actions } = guide([terminal])
    const terminals = { launchShells: vi.fn(async () => ({ shells: [{ name: 'Bash', path: '/bin/bash' }] })), selectShell: vi.fn() }
    render(<NativeGuide {...props} sessionId="s1" t={key => key} getWebTerminals={() => terminals}
      useShortcuts={select => select([{ id: 'terminal.new', keys: ['⌥', 'T'], aria: 'Alt+T' }])} />)
    const launch = screen.getByRole('button', { name: 'Terminal' })
    const trigger = screen.getByRole('button', { name: 'shell' })
    expect(launch.getAttribute('aria-keyshortcuts')).toBe('Alt+T')
    expect(keys(launch)).toEqual(['⌥', 'T'])
    expect(launch.nextElementSibling).toBe(trigger)
    expect(trigger.hasAttribute('aria-keyshortcuts')).toBe(false)
    expect(terminals.launchShells).not.toHaveBeenCalled()
    fireEvent.click(trigger)
    fireEvent.keyDown(await screen.findByRole('menuitemradio', { name: 'Bash' }), { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
    expect(actions.openTab).not.toHaveBeenCalled()
    expect(terminals.selectShell).not.toHaveBeenCalled()
  })
})
