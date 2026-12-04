// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { NativeGuide, createNativeWebHistory, guideWebsite } from '../src/native-guide.tsx'

afterEach(cleanup)
describe('native browser start page', () => {
  it('opens actual native tools and a submitted URL in the current guide position', () => {
    const openTab = vi.fn()
    const entries = ['侧边聊天', '终端', '浏览器', '文件'].map((title, index) => ({ id: `${index}`, kind: ['chat', 'terminal', 'browser', 'files'][index]!, providerId: `${index}`, title: () => title }))
    const history = createNativeWebHistory()
    const ui = render(<NativeGuide useTabInfo={() => ({ tab: { actions: { openTab } } })} useGuideEntries={select => select(entries)} useLanguage={select => select('zh-CN')} history={history} onVisit={history.record} />)
    fireEvent.click(ui.getByRole('button', { name: '终端' }))
    expect(openTab).toHaveBeenLastCalledWith('terminal', { replaceTab: true })
    const input = ui.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'http://localhost:5189/example' } })
    fireEvent.submit(input.closest('form')!)
    expect(openTab).toHaveBeenLastCalledWith('browser', { params: { url: 'http://localhost:5189/example' }, replaceTab: true })
    fireEvent.change(input, { target: { value: '' } })
    expect(ui.getByText('最近打开')).toBeTruthy()
  })

  it('validates schemes and records only visited origins/paths without tokens', () => {
    expect(guideWebsite('javascript:alert(1)')).toBeUndefined()
    expect(guideWebsite('not a website')).toBeUndefined()
    expect(guideWebsite('localhost:5189')).toBe('http://localhost:5189/')
    const history = createNativeWebHistory()
    history.record('https://example.test/docs?token=private#secret')
    history.record('https://example.test/docs?other=private')
    expect(history.getSnapshot()).toEqual([{ url: 'https://example.test/docs', title: 'example.test/docs' }])
  })
})
