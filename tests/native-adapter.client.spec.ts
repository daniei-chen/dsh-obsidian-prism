// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativePrismLayout } from '../src/native-layout.ts'
import { NativeChromeCopy } from '../src/native-copy.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks() })

describe('native shell adapter', () => {
  it('localizes only changed native controls, ignores draft/response churn and restores the latest host wording', async () => {
    document.body.innerHTML = '<aside data-sidebar-root><button title="添加工作区">工作区</button></aside><main data-conversation-content><div data-chat-group-part="response"><div data-streaming="true"><p>工作区</p></div></div><div data-composer-card><div data-composer-input contenteditable="true">工作区</div></div></main>'
    const copy = new NativeChromeCopy(document)
    const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    try {
      copy.configure(true)
      await settle()
      const walk = vi.spyOn(document, 'createTreeWalker')
      document.querySelector('p')!.firstChild!.textContent = 'streamed 工作区'
      document.querySelector('[data-composer-input]')!.firstChild!.textContent = 'draft 工作区'
      await settle()
      // jsdom's selector engine may walk its own index; the adapter uses mask 5.
      expect(walk.mock.calls.filter(([, mask]) => mask === 5)).toEqual([])
      const button = document.querySelector('button')!
      button.firstChild!.textContent = '默认工作区'
      button.setAttribute('title', '新建工作区')
      await settle()
      expect(button.textContent).toBe('默认项目')
      expect(button.title).toBe('新建项目')
      copy.destroy()
      expect(button.textContent).toBe('默认工作区')
      expect(button.title).toBe('新建工作区')
      expect(document.querySelector('p')!.textContent).toBe('streamed 工作区')
      expect(document.querySelector('[data-composer-input]')!.textContent).toBe('draft 工作区')
    } finally { copy.destroy() }
  })

  it('marks the native return-to-tail control without changing its event owner or matching message arrows', () => {
    document.body.innerHTML = '<main data-conversation-scroll><div><div><div><div data-chat-flow><button aria-label="Other"><svg data-icon="dsw-icon-chevron-down-outline-regular"></svg></button></div></div></div><div><button aria-label="Retour en bas"><svg data-icon="dsw-icon-chevron-down-outline-regular"></svg></button></div></div></main>'
    const native = document.querySelector<HTMLButtonElement>('button[aria-label="Retour en bas"]')!
    const clicked = vi.fn()
    native.addEventListener('click', clicked)
    const layout = new NativePrismLayout(document)
    try {
      layout.configure(true)
      expect(document.querySelectorAll('[data-scroll-to-bottom]')).toHaveLength(1)
      expect(native.hasAttribute('data-prism-scroll-native')).toBe(true)
      native.click()
      expect(clicked).toHaveBeenCalledOnce()
      layout.configure(false)
      expect(document.querySelector('[data-scroll-to-bottom]')).toBeNull()
      expect(native.querySelector('svg')).not.toBeNull()
    } finally { layout.destroy() }
  })
  it('does not walk each line of a large code preview when updating chrome copy', () => {
    const preview = document.createElement('pre')
    for (let line = 0; line < 1200; line++) {
      const span = document.createElement('span'); span.textContent = `工作区 line ${line}`; preview.append(span)
    }
    document.body.append(preview)
    const aside = document.createElement('aside'); aside.setAttribute('data-sidebar-root', ''); aside.textContent = '工作区'
    document.body.append(aside)
    const closest = vi.spyOn(Element.prototype, 'closest')
    const copy = new NativeChromeCopy(document)
    copy.configure(true)
    try {
      expect(aside.textContent).toBe('项目')
      expect(closest.mock.calls.length).toBeLessThan(100)
      expect(preview.firstElementChild?.textContent).toBe('工作区 line 0')
    } finally { copy.destroy() }
  })
  it('removes the duplicate leading activity seat without changing native title/trailing owners, and restores it on unload', () => {
    document.body.innerHTML = '<aside data-sidebar-root><div data-row-key="session:a"><span><i data-native-spinner></i></span><span>Native title</span><span data-slot="sidebar.session.row.trailing"><span data-prism-session-ring></span></span></div></aside>'
    const title = document.querySelector('[data-row-key] > span:nth-child(2)')!
    const trailing = document.querySelector('[data-slot]')!
    const layout = new NativePrismLayout(document)
    layout.configure(true)
    expect(document.querySelector('[data-prism-session-leading]')?.querySelector('[data-native-spinner]')).not.toBeNull()
    expect(document.querySelector('[data-row-key] > span:nth-child(2)')).toBe(title)
    expect(document.querySelector('[data-slot]')).toBe(trailing)
    layout.destroy()
    expect(document.querySelector('[data-prism-session-leading]')).toBeNull()
    expect(document.querySelector('[data-native-spinner]')).not.toBeNull()
  })

  it('marks the original new-chat control and command menu without replacing their native events', () => {
    document.body.innerHTML = '<aside data-sidebar-root><button aria-keyshortcuts="Control+Alt+N"><span data-slot="sidebar.brand.mark"></span></button><button aria-keyshortcuts="Control+Alt+N">新会话</button></aside><div data-trigger-menu><div role="listbox"><button role="option" id="dsh-slash-option-command-0"><span></span><span>文件</span><span>file</span></button></div></div>'
    const layout = new NativePrismLayout(document)
    const nativeClick = vi.fn()
    const button = document.querySelectorAll('aside button')[1]!
    button.addEventListener('click', nativeClick)
    layout.configure(true)
    expect(document.querySelectorAll('[data-sidebar-new-session]')).toHaveLength(1)
    expect(document.querySelector('[data-prism-command-alias]')?.textContent).toBe('file')
    button.dispatchEvent(new MouseEvent('click'))
    expect(nativeClick).toHaveBeenCalledOnce()
    layout.destroy()
    expect(document.querySelector('[data-prism-trigger-menu]')).toBeNull()
    expect(document.querySelectorAll('aside button')).toHaveLength(2)
    expect(document.querySelector('[role="option"]')?.textContent).toBe('文件file')
  })

  it('keeps app navigation pinned and gives scrolling exclusively to the native project tree', () => {
    document.body.innerHTML = '<aside data-sidebar-root><button aria-keyshortcuts="Control+Alt+N">新会话</button><div data-sidebar-scrollport><nav><button>插件</button><button>自动化任务</button></nav><div><div data-slot="sidebar.workspaces"><div data-sidebar-workspaces><header data-sidebar-workspace-header>项目</header><div data-sidebar-list-area></div></div></div></div></div></aside>'
    const layout = new NativePrismLayout(document)
    layout.configure(true)
    expect(document.querySelector('[data-prism-sidebar-pane-layout]')).toBe(document.querySelector('[data-sidebar-scrollport]'))
    expect(document.querySelector('[data-prism-sidebar-fixed-navigation]')?.textContent).toContain('插件')
    expect(document.querySelector('[data-prism-sidebar-project-pane]')).not.toBeNull()
    expect(document.querySelector('[data-prism-sidebar-project-root] [data-sidebar-list-area]')).not.toBeNull()
    layout.configure(false)
    expect(document.querySelector('[data-prism-sidebar-pane-layout]')).toBeNull()
    expect(document.querySelector('[data-prism-sidebar-fixed-navigation]')).toBeNull()
    expect(document.querySelector('[data-prism-sidebar-project-pane]')).toBeNull()
    expect(document.querySelector('[data-prism-sidebar-project-root]')).toBeNull()
    layout.destroy()
  })

  it('marks only native project action seats and restores their attributes without replacing events or slot contributions', () => {
    document.body.innerHTML = '<aside data-sidebar-root><div data-sidebar-workspaces><header data-sidebar-workspace-header><span>项目</span><div data-search-seat><button aria-expanded="false">搜索会话</button><input></div><div data-actions-seat><span><button>视图选项</button></span><button>添加项目</button></div><span data-native-picker></span><div data-slot="sidebar.workspaces.directoryFlow"><button>插件项目工具</button></div></header></div></aside>'
    const search = document.querySelector('[data-search-seat]')!
    const actions = document.querySelector('[data-actions-seat]')!
    const nativeClick = vi.fn()
    const searchButton = search.querySelector('button')!
    searchButton.addEventListener('click', nativeClick)
    const layout = new NativePrismLayout(document)
    try {
      layout.configure(true)
      expect([...document.querySelectorAll('[data-prism-project-controls]')]).toEqual([search, actions])
      expect(document.querySelector('[data-slot]')?.hasAttribute('data-prism-project-controls')).toBe(false)
      expect(document.querySelector('[data-native-picker]')?.hasAttribute('data-prism-project-controls')).toBe(false)
      searchButton.click()
      expect(nativeClick).toHaveBeenCalledOnce()
      layout.configure(false)
      expect(document.querySelector('[data-prism-project-controls]')).toBeNull()
      expect(document.querySelector('[data-search-seat] button')).toBe(searchButton)
    } finally { layout.destroy() }
  })

  it('restores markers before a cached native tab leaves the document so it can return without Prism', () => {
    const header = document.createElement('header')
    header.innerHTML = '<div><div data-conversation-tabs><button role="tab" tabindex="0">对话</button></div></div>'
    document.body.append(header)
    const tab = header.querySelector('[role="tab"]')!
    const layout = new NativePrismLayout(document)
    try {
      layout.configure(true)
      expect(tab.getAttribute('aria-hidden')).toBe('true')
      header.remove()
      layout.configure(true)
      expect(tab.hasAttribute('aria-hidden')).toBe(false)
      expect(tab.getAttribute('tabindex')).toBe('0')
      layout.configure(false)
      document.body.append(header)
      expect(tab.hasAttribute('aria-hidden')).toBe(false)
    } finally { layout.destroy() }
  })

  it('returns cached detached chrome to the latest native copy before dropping its snapshots', async () => {
    const aside = document.createElement('aside'); aside.setAttribute('data-sidebar-root', '')
    aside.innerHTML = '<button title="添加工作区">工作区</button>'
    document.body.append(aside)
    const copy = new NativeChromeCopy(document)
    copy.configure(true)
    expect(aside.textContent).toBe('项目')
    aside.remove()
    // Configure alone keeps its observer, so drain the queued native change.
    try {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => { resolve() })))
      expect(aside.textContent).toBe('工作区')
      expect(aside.querySelector('button')?.title).toBe('添加工作区')
      copy.destroy(); document.body.append(aside)
      expect(aside.textContent).toBe('工作区')
    } finally { copy.destroy() }
  })

  it('retains clickable native view owners and right sidebar controls and restores their attributes on disable', () => {
    document.body.innerHTML = '<header><div><div data-conversation-tabs><button role="tab" tabindex="0">对话</button><button role="tab">轨迹</button></div></div><button data-sidebar-right-expand>浏览器</button></header><main data-conversation-content><div data-chat-flow-kind="user" data-chat-turn="1"></div></main>'
    const layout = new NativePrismLayout(document)
    const trace = document.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]!
    const navigate = vi.fn()
    trace.addEventListener('click', navigate)
    layout.configure(true, 2)
    trace.click()
    expect(navigate).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-sidebar-right-expand]')?.textContent).toBe('浏览器')
    expect(document.querySelector('[data-prism-turn-mark]')?.getAttribute('aria-label')).toBe('跳转到第 1 轮')
    expect(trace.getAttribute('aria-hidden')).toBe('true')
    layout.configure(false)
    expect(trace.hasAttribute('aria-hidden')).toBe(false)
    expect(trace.hasAttribute('tabindex')).toBe(false)
    expect(document.querySelector('[role="tab"]')?.getAttribute('tabindex')).toBe('0')
    expect(document.querySelector('[data-prism-turn-mark]')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-prism-native')).toBe(false)
    layout.destroy()
  })

  it('uses native marks for multiple rounds and reverts every marker on teardown', () => {
    document.body.innerHTML = '<main data-conversation-content><div data-chat-flow-kind="user" data-chat-turn="1"></div><nav><button data-index="0" aria-label="跳转到第 1 轮"></button><button data-index="1" aria-label="跳转到第 2 轮"></button></nav></main>'
    const layout = new NativePrismLayout(document)
    layout.configure(true)
    expect(document.querySelectorAll('[data-prism-turn-mark]')).toHaveLength(2)
    expect(document.querySelector('.prism-round-rail')).toBeNull()
    layout.destroy()
    expect(document.querySelectorAll('button[data-index]')).toHaveLength(2)
    expect(document.querySelector('[data-prism-turn-rail]')).toBeNull()
  })

  it('maps Harness message bubbles to the upstream user-bubble marker and restores native attributes', () => {
    document.body.innerHTML = '<main data-conversation-content><div data-chat-flow-kind="user" data-chat-turn="1"><div data-message-bubble>Local fixture</div></div></main>'
    const user = document.querySelector<HTMLElement>('[data-chat-flow-kind="user"]')!
    const bubble = user.querySelector<HTMLElement>('[data-message-bubble]')!
    const layout = new NativePrismLayout(document)
    try {
      layout.configure(true)
      expect(user.hasAttribute('data-user-message')).toBe(true)
      expect(bubble.hasAttribute('data-user-bubble')).toBe(true)
      layout.configure(false)
      expect(user.hasAttribute('data-user-message')).toBe(false)
      expect(bubble.hasAttribute('data-user-bubble')).toBe(false)
    } finally { layout.destroy() }
  })

  it('renames Chinese chrome while preserving messages, session titles, paths, drafts, and native rollback', () => {
    document.body.innerHTML = '<aside data-sidebar-root><span>工作区</span><button title="添加工作区">默认工作区</button><button>自动化任务</button><span data-file-path>D:\\工作区</span><div data-row-key="session:a">我的工作区笔记</div></aside><div role="dialog">按工作区数<input value="工作区"></div><main data-chat-flow>工作区</main>'
    const copy = new NativeChromeCopy(document)
    copy.configure(true)
    expect(document.querySelector('aside > span')?.textContent).toBe('项目')
    expect(document.querySelector('button')?.textContent).toBe('默认项目')
    expect(document.querySelector('button')?.title).toBe('添加项目')
    expect(document.querySelector('[role="dialog"]')?.textContent).toBe('按项目数')
    expect(document.querySelector('[data-file-path]')?.textContent).toBe('D:\\工作区')
    expect(document.querySelector('[data-row-key]')?.textContent).toBe('我的工作区笔记')
    expect(document.querySelector('[data-chat-flow]')?.textContent).toBe('工作区')
    expect(document.querySelector('input')?.value).toBe('工作区')
    copy.destroy()
    expect(document.querySelector('button')?.textContent).toBe('默认工作区')
    expect(document.querySelector('button')?.title).toBe('添加工作区')
  })

  it('formats process duration, turn tokens and sidebar ages without changing reply text or session titles', () => {
    document.body.innerHTML = '<aside data-sidebar-root><div data-row-key="session:a"><span></span><span>工作区 5分钟</span><span><span>5分钟</span></span></div></aside><main data-chat-flow><button data-turn-process="1"><span>已完成，用时 <span>4</span>分<span>39</span>秒</span></button><div data-turn-tail="1"><button aria-haspopup="dialog"><span>用量 2.4K tok</span></button></div><p data-assistant-markdown>已完成，用时 4分39秒，用量 2.4K tok</p></main>'
    const copy = new NativeChromeCopy(document)
    copy.configure(true)
    expect(document.querySelector('[data-turn-process]')?.textContent).toBe('用时 4m 39s')
    expect(document.querySelector('[data-turn-tail] button')?.textContent).toBe('2.4k toks')
    expect(document.querySelector('[data-row-key] > span:nth-child(3)')?.textContent).toBe('5M')
    expect(document.querySelector('[data-row-key] > span:nth-child(2)')?.textContent).toBe('工作区 5分钟')
    expect(document.querySelector('p')?.textContent).toBe('已完成，用时 4分39秒，用量 2.4K tok')
    copy.destroy()
    expect(document.querySelector('[data-turn-process]')?.textContent).toBe('已完成，用时 4分39秒')
    expect(document.querySelector('[data-turn-tail] button')?.textContent).toBe('用量 2.4K tok')
  })
})
