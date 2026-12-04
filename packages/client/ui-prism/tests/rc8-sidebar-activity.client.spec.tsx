// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { NativeSessionActivity } from '../src/client/ui/NativeSessionActivity.tsx'
import { createPrismStore } from '../src/client/store.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'

afterEach(cleanup)

describe('native sidebar activity', () => {
  it('ignores selection, follows each session run and removes the ring after stop or disable', () => {
    const prism = createPrismStore().create()
    prism.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    prism.actions.syncEnvironment('zh-CN', 'light')
    const list = createSnapshotStore({ byId: { a: { running: false }, b: { running: true } } })
    const props = { useSessionList: bindSnapshotSelector(list), useStore: bindSnapshotSelector(prism.store), actions: prism.actions }
    const view = render(<div role="treeitem" aria-selected="true"><NativeSessionActivity {...props} sessionId={'a' as never} /></div>)
    expect(view.queryByRole('status')).toBeNull()
    act(() =>{  list.update((state) => { state.byId.a.running = true }) })
    expect(view.getByRole('status', { name: '运行中' })).toBeTruthy()
    view.rerender(<div role="treeitem" aria-selected="false"><NativeSessionActivity {...props} sessionId={'a' as never} /></div>)
    expect(view.getByRole('status', { name: '运行中' })).toBeTruthy()
    act(() =>{  list.update((state) => { state.byId.a.running = false }) })
    expect(view.queryByRole('status')).toBeNull()
    view.rerender(<NativeSessionActivity {...props} sessionId={'b' as never} />)
    expect(view.getByRole('status', { name: '运行中' })).toBeTruthy()
    act(() =>{  prism.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 2) })
    expect(view.queryByRole('status')).toBeNull()
  })
})
