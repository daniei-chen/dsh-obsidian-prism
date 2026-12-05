// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { NativeGuide, guideWebsite } from '../src/native-guide.tsx'

afterEach(cleanup)
describe('native browser start page', () => {
  it('opens actual native tools and a submitted URL in the current guide position', () => {
    const openTab = vi.fn()
    const entries = ['侧边聊天', '终端', '浏览器', '文件'].map((title, index) => ({ id: `${index}`, kind: ['chat', 'terminal', 'browser', 'files'][index]!, providerId: `${index}`, title: () => title }))
    const ui = render(<NativeGuide useTabInfo={() => ({ tab: { actions: { openTab } } })} useGuideEntries={select => select(entries)} useLanguage={select => select('zh-CN')} />)
    fireEvent.click(ui.getByRole('button', { name: '终端' }))
    expect(openTab).toHaveBeenLastCalledWith('terminal', { replaceTab: true })
    const input = ui.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'http://localhost:5189/example' } })
    fireEvent.submit(input.closest('form')!)
    expect(openTab).toHaveBeenLastCalledWith('browser', { params: { url: 'http://localhost:5189/example' }, replaceTab: true })
    fireEvent.change(input, { target: { value: '' } })
    expect(ui.queryByText('最近打开')).toBeNull()
    expect(ui.queryByText('localhost:5189/example')).toBeNull()
  })

  it('validates website schemes without inventing a search destination', () => {
    expect(guideWebsite('javascript:alert(1)')).toBeUndefined()
    expect(guideWebsite('not a website')).toBeUndefined()
    expect(guideWebsite('localhost:5189')).toBe('http://localhost:5189/')
  })

  it('uses the default browser when the host does not provide a browser tab', () => {
    const openTab = vi.fn(), openExternal = vi.fn()
    const ui = render(<NativeGuide useTabInfo={() => ({ tab: { actions: { openTab } } })} useGuideEntries={select => select([])} useLanguage={select => select('zh-CN')} canBrowse={() => false} openExternal={openExternal} />)
    fireEvent.change(ui.getByRole('textbox'), { target: { value: 'https://example.test/docs' } })
    fireEvent.click(ui.getByRole('button', { name: /在默认浏览器打开/ }))
    expect(openExternal).toHaveBeenCalledWith('https://example.test/docs')
    expect(openTab).not.toHaveBeenCalled()
  })
})
