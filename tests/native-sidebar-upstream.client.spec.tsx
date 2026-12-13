// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { NativeSidebar, nativeSidebarStatusSource } from '../src/native-sidebar.tsx'
import { nativeTabMarks } from '../src/theme/shared/native-sidebar.ts'

const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const pin = '6a8919dd41ee5db907692d79cbf7094f18787456'
const optional = !existsSync(fixture) && !process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE && process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE !== '1'
function source(name: string) {
  return execFileSync('git', ['-C', fixture, 'show', `${pin}:vendor/side-panel-vtabs/${name}`], { encoding: 'utf8', windowsHide: true })
}

type Upstream = {
  buildRoleIcon(doc: Document, role: string): SVGElement
  buildToggleIcon(doc: Document, collapsed: boolean): { svg: SVGElement }
  resolveSubagentRole(tab: HTMLElement, skip: null, text: string, category: string, id: string): string
}

function loadReference() {
  const api = {} as Upstream
  for (const file of ['vtabs-constants.js', 'vtabs-dom-actions.js']) {
    const module = { exports: {} as (ns: Upstream) => void }
    runInNewContext(source(file), { module }, { timeout: 1000 })
    module.exports(api)
  }
  return api
}

const geometry = (svg: Element) => [...svg.children].map(el => [el.localName, Object.fromEntries([...el.attributes].map(attr => [attr.name, attr.value]))])
const tab = (title: string, id: number, kind = 'subagentchat') => ({ title, id: String(id),
  contentId: `dsh-resource://subagentchat/session/child-${id}?parent=fixture&mode=continuable`, kind })
const roster = { byId: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`child-${i}`, { origin: 'subagent', parentId: 'fixture' }])) }
afterEach(cleanup)

it('keeps user labels out of type inference and numbers only peers of the same role', () => {
  const tabs = ['text', 'plan', 'compaction-summary', 'changes-review', 'files', 'browser', 'terminal', 'plugin', 'unknown']
    .map((kind, i) => tab('subagent visual review ui.tsx', i, kind))
  const rows = nativeTabMarks([...tabs, tab('review ui.tsx', 10), tab('视觉', 11), tab('检查', 12), tab('ui.tsx', 13)], 'fixture', roster)
  expect(rows.slice(0, tabs.length).every(row => !row.role && !row.ordinal)).toBe(true)
  expect(rows.slice(0, 4).map(row => row.light)).toEqual(['#2563EB', '#2563EB', '#2563EB', '#D97706'])
  expect(rows.slice(tabs.length).map(row => [row.role, row.ordinal])).toEqual([
    ['audit', 1], ['director', undefined], ['audit', 2], ['agent', undefined],
  ])
})

it('rejects normal session links, conflicting addresses and unconfirmed children even with identical labels', () => {
  const candidate = tab('review', 1)
  const link = candidate.contentId
  for (const contentId of [link.split('?')[0]!, link + '&parent=other', link + '&mode=external',
    link.replace('fixture', 'other'), link.replace('continuable', 'external'), link.replace('child-1', '%zz'),
    link.replace('child-1', 'missing'), link.replace('subagentchat', 'browser')]) {
    expect(nativeTabMarks([{ ...candidate, contentId }], 'fixture', roster)[0]?.role).toBeUndefined()
  }
  for (const child of [{ parentId: 'fixture' }, { origin: 'subagent', parentId: 'other' }]) {
    expect(nativeTabMarks([candidate], 'fixture', { byId: { 'child-1': { ...child, running: true } } })[0])
      .toMatchObject({ role: undefined, running: false })
  }
})

it('follows the catalog branch to the mounted session and prefers current labels over an adopted title', () => {
  const item = tab('director', 1)
  const nested = { ...item, contentId: item.contentId.replace('fixture', 'branch') }
  const leaf = { origin: 'subagent', parentId: 'branch', title: '工程', running: true }
  const branch = { origin: 'subagent', parentId: 'fixture' }
  const catalog = (mode: string) => ({ subagentCatalog: [{ id: 'child-1', mode, label: '审查' }] })
  const byId = { 'child-1': leaf, branch: { ...branch, projectionValues: catalog('continuable') } }
  expect(nativeTabMarks([nested], 'fixture', { byId })[0]).toMatchObject({ role: 'audit', running: true })
  expect(nativeTabMarks([nested], 'fixture', { byId: { ...byId, branch } })[0]?.role).toBe('eng')
  expect(nativeTabMarks([nested], 'fixture', { byId: { ...byId, 'child-1': { ...leaf,
    projectionValues: { subagent: { label: 'visual' } } } } })[0]?.role).toBe('director')
  for (const invalid of [undefined, { ...branch, origin: 'fork' }, { ...branch, parentId: 'branch' },
    { ...branch, parentId: 'child-1' }, { ...branch, parentId: 'foreign' }, { ...branch, projectionValues: catalog('external') }]) {
    expect(nativeTabMarks([nested], 'fixture', { byId: { ...byId, branch: invalid } })[0]).toMatchObject({ role: undefined, running: false })
  }
})

it('subscribes only while the navigator is open and removes the status when child work ends or moves', () => {
  const tabs = [tab('审查', 1)]
  const listeners = new Set<() => void>()
  const status = nativeSidebarStatusSource()
  const statusListeners = new Set<() => void>()
  let live = new Map([['child-1', { running: false }]])
  const detach = status.attach({ getSnapshot: () => live, subscribe: listener => {
    statusListeners.add(listener); return () => { statusListeners.delete(listener) }
  } })
  const snapshot = (running: boolean, parentId = 'fixture') => ({ byId: { 'child-1': { origin: 'subagent', parentId, running,
    projectionValues: { subagent: { label: '工程' } } } } })
  let current = snapshot(false)
  const update = (next: typeof current) => act(() => { current = next; for (const listener of listeners) listener() })
  const view = render(<NativeSidebar useNativeSidebar={select => select({ sessionId: 'fixture', tabs, activeTabId: '1', expanded: true })}
    useSidebarPreferences={select => select({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '' })} useLanguage={select => select('en')}
    actions={{ activate() {}, toggleExpanded() {}, refresh() {}, sessionStatus: status, sessionList: { getSnapshot: () => current,
      subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } } } }} />)
  expect(listeners.size).toBe(0)
  expect(statusListeners.size).toBe(0)
  fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
  expect(listeners.size).toBe(1)
  expect(statusListeners.size).toBe(1)
  const row = view.getByRole('dialog').querySelector('[data-prism-native-tab]')!
  expect(row.querySelector('[data-prism-tab-role="eng"]')).not.toBeNull()
  update(snapshot(true))
  expect(row.querySelector('[data-prism-tab-running]')).toBeNull()
  update(snapshot(false))
  act(() => { live = new Map([['child-1', { running: true }]]); for (const listener of statusListeners) listener() })
  expect(row.querySelector('[data-prism-tab-running]')).not.toBeNull()
  act(detach)
  expect(statusListeners.size).toBe(0)
  expect(row.querySelector('[data-prism-tab-running]')).toBeNull()
  update(snapshot(true))
  expect(row.getAttribute('aria-description')).toBe('Running')
  expect(row.querySelector('[data-prism-tab-running]')).not.toBeNull()
  update(snapshot(false))
  expect(row.querySelector('[data-prism-tab-running]')).toBeNull()
  update(snapshot(true, 'another'))
  expect(row.querySelector('[data-prism-tab-role], [data-prism-tab-running]')).toBeNull()
  expect(document.activeElement).toBe(row)
  fireEvent.keyDown(row, { key: 'Escape' })
  expect(listeners.size).toBe(0)
})

it.skipIf(optional)('matches upstream role decisions, SVG geometry and both expansion directions on the native navigator', () => {
  const api = loadReference()
  const tabs = ['前端', 'review ui.tsx', '工程', 'misc', 'audit visual', 'review.md build', 'ui-runtime.js'].map((title, i) => tab(title, i))
  const reference = tabs.map(item => api.resolveSubagentRole(document.createElement('div'), null, item.title, 'plugin', `subagent-${item.id}`))
  expect(new Set(reference).size).toBe(4)
  for (const expanded of [true, false]) {
    const view = render(<NativeSidebar useNativeSidebar={select => select({ sessionId: 'fixture', tabs, activeTabId: '1', expanded })}
      useSidebarPreferences={select => select({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '' })} useLanguage={select => select('en')}
      actions={{ activate() {}, toggleExpanded() {}, refresh() {}, sessionList: { getSnapshot: () => roster, subscribe: () => () => {} } }} />)
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    const icons = [...view.getByRole('dialog').querySelectorAll('[data-prism-tab-role]')]
    expect(icons.map(el => el.getAttribute('data-prism-tab-role'))).toEqual(reference)
    for (const [i, icon] of icons.entries()) expect(geometry(icon)).toEqual(geometry(api.buildRoleIcon(document, reference[i]!)))
    const fold = view.getByRole('button', { name: expanded ? 'Collapse native sidebar' : 'Expand native sidebar' })
    expect(geometry(fold.querySelector('svg')!)).toEqual(geometry(api.buildToggleIcon(document, !expanded).svg))
    view.unmount()
  }
})

it.skipIf(optional)('matches every applicable theme token and its wraparound from beta.10', () => {
  const css = source('vtabs-theme.css')
  for (const [kind, prefix] of Object.entries({ terminal: 't', browser: 'w', text: 'd', 'changes-review': 'f', subagentchat: 'p', guide: 'o' })) {
    const tones = [...css.matchAll(new RegExp(`--ag-vtabs-${prefix}\\d: (#[A-F0-9]{6});`, 'g'))].map(match => match[1])
    const size = tones.length / 2
    expect(size).toBe(prefix === 'p' ? 6 : 4)
    const rows = nativeTabMarks(Array.from({ length: size + 1 }, (_, i) => tab('misc', i, kind)), 'fixture', roster)
    expect(rows.map(row => row.dark)).toEqual([...tones.slice(0, size), tones[0]])
    expect(rows.map(row => row.light)).toEqual([...tones.slice(size), tones[size]])
  }
})
