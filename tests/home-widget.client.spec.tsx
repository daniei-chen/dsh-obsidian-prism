// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { PrismHomeWidget, type PrismHomeWidgetProps } from '../src/theme/client/ui/PrismHomeWidget.tsx'

vi.mock('../src/theme/client/ui/HomeStudioPanel.tsx', () => ({
  HomeStudioPanel: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Close Studio</button>,
}))
afterEach(() => { cleanup(); document.body.replaceChildren() })

it('returns focus to the resident native Lexical composer after the confirmed Studio close', async () => {
  document.body.innerHTML = '<div data-composer-card><div contenteditable="true" role="textbox" data-composer-input><p>Keep this draft</p></div></div>'
  const composer = document.querySelector<HTMLElement>('[data-composer-input]')!
  const draft = composer.firstChild
  const state = { settings: { ...DEFAULT_PRISM_SETTINGS, homeLayout: 'studio' as 'studio' | 'classic' }, localeCode: 'en' as const, osReducedMotion: false }
  const props = { useStore: (select: (state: unknown) => unknown) => select(state), useUsage: () => ({}), refreshQuotas: async () => {},
    closeDashboard: async () => { state.settings = { ...state.settings, homeLayout: 'classic' } } } as unknown as PrismHomeWidgetProps
  const view = render(<PrismHomeWidget {...props} />)
  const close = view.getByRole('button', { name: 'Close Studio' })
  close.focus()
  await act(async () => { fireEvent.click(close) })
  view.rerender(<PrismHomeWidget {...props} />)
  expect(document.activeElement).toBe(composer)
  expect(composer.firstChild).toBe(draft)
  expect(composer.textContent).toBe('Keep this draft')
})
