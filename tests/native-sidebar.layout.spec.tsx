// @vitest-environment jsdom
/** Offline Chromium checks against the actual React markup and module styles; no Host or server. */
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { NativeGuide } from '../src/native-guide.tsx'
import { NativeSidebar } from '../src/native-sidebar.tsx'
import sidebarClasses from '../src/native-sidebar.module.css'
import guideClasses from '../src/native-guide.module.css'

const executablePath = [process.env.PRISM_CSS_BROWSER, chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((path): path is string => !!path && existsSync(path))

function moduleStyle(file: string, classes: Record<string, string>) {
  return readFileSync(new URL(file, import.meta.url), 'utf8')
    .replace(/\.([a-zA-Z_][\w-]*)/g, (selector, name: string) => classes[name] ? `.${classes[name]}` : selector)
}

afterEach(cleanup)

it.skipIf(!executablePath)('keeps real navigation/management within 390px and 240px, scrolls vertically and paints a keyboard focus ring', async () => {
  const preferences = { sidePanelVerticalTabs: 'on' as const, hiddenDockTabs: '["@missing/provider:very-long-entry-id"]' }
  const tabs = Array.from({ length: 40 }, (_, index) => ({ id: `native-${index}`, kind: 'terminal', contentId: `shell-${index}`, title: `Shell ${index} ${'very-long-title'.repeat(15)}` }))
  const sessions = { byId: { child1: { origin: 'subagent', parentId: 's1', running: true }, child2: { origin: 'subagent', parentId: 's1' } } }
  for (const id of ['child1', 'child2']) tabs.push({ id, title: 'Review ui.tsx', kind: 'subagentchat', contentId: `dsh-resource://subagentchat/session/${id}?parent=s1&mode=one-shot` })
  const view = render(<>
    <NativeSidebar useNativeSidebar={select => select({ sessionId: 's1', tabs, activeTabId: tabs[0]!.id, expanded: true })}
      useSidebarPreferences={select => select(preferences)} useLanguage={select => select('en')}
      actions={{ activate() {}, toggleExpanded() {}, refresh() {}, sessionList: { getSnapshot: () => sessions, subscribe: () => () => {} } }} />
    <NativeGuide useTabInfo={() => ({ tab: { actions: { openTab() {}, close() {} } } })}
      useGuideEntries={select => select(Array.from({ length: 4 }, (_, index) => ({ id: `tool-${index}`, kind: `kind-${index}`, providerId: `@very-long-provider/${'long'.repeat(50)}`, title: () => 'A very long tool name '.repeat(15) })))}
      useLanguage={select => select('en')} useSidebarPreferences={select => select(preferences)} setHiddenDockTabs={() => {}} />
  </>)
  fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
  view.container.querySelector('details')!.open = true
  const styles = moduleStyle('../src/native-sidebar.module.css', sidebarClasses) + moduleStyle('../src/native-guide.module.css', guideClasses)
  const markup = document.body.innerHTML
  const browser = await chromium.launch({ executablePath, headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.setContent(`<style>body { margin: 0; font: 13px system-ui; } body > div:first-child { height: 844px; } ${styles}</style>${markup}`)
    const stripes = (theme: string) => page.evaluate(value => {
      document.documentElement.dataset.agCsTheme = value
      return [...document.querySelectorAll('[data-prism-native-tab]')].slice(0, 2).map(row => getComputedStyle(row, '::before').backgroundColor)
    }, theme)
    expect(await stripes('light')).toEqual(['rgb(5, 150, 105)', 'rgb(21, 128, 61)'])
    expect(await stripes('dark')).toEqual(['rgb(76, 195, 154)', 'rgb(52, 211, 153)'])
    const motion = await page.evaluate(async () => {
      const dots = document.querySelectorAll('[data-prism-tab-running]')
      const dot = dots[0]!
      const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const animation = dot.getAnimations()[0]!
      await animation.ready
      const start = Number(animation.currentTime)
      window.dispatchEvent(new Event('blur'))
      await frame(); await frame()
      const afterBlur = animation.playState
      const advanced = Number(animation.currentTime) > start
      document.documentElement.setAttribute('data-prism-motion-occluded', '1')
      await frame(); await animation.ready
      const covered = animation.playState
      const heldAt = animation.currentTime
      await frame(); await frame()
      const held = heldAt === animation.currentTime
      document.documentElement.removeAttribute('data-prism-motion-occluded')
      await frame(); await animation.ready; await frame()
      return { count: dots.length, duration: getComputedStyle(dot).animationDuration, afterBlur, advanced, covered, held,
        resumed: animation.playState, same: dot.getAnimations()[0] === animation, progressed: Number(animation.currentTime) > Number(heldAt) }
    })
    expect(motion).toEqual({ count: 1, duration: '2.4s', afterBlur: 'running', advanced: true, covered: 'paused', held: true,
      resumed: 'running', same: true, progressed: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-prism-tab-running]')!).animationName)).toBe('none')
    for (const width of [390, 240]) {
      await page.setViewportSize({ width, height: 844 })
      const geometry = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>('[data-prism-native-sidebar]')!
        const guide = document.querySelector<HTMLElement>('[data-prism-native-guide]')!
        const nav = panel.querySelector('nav')!
        const rect = panel.getBoundingClientRect()
        const buttons = [...panel.querySelectorAll<HTMLElement>('[data-prism-native-tab]')]
        return {
          left: rect.left, right: rect.right, bottom: rect.bottom, viewport: innerWidth,
          panelOverflow: panel.scrollWidth - panel.clientWidth, guideOverflow: guide.scrollWidth - guide.clientWidth,
          verticalScroll: nav.scrollHeight > nav.clientHeight,
          verticalOrder: buttons[1]!.getBoundingClientRect().top >= buttons[0]!.getBoundingClientRect().bottom,
          badgesFit: buttons.every(button => {
            const badge = button.querySelector('[data-prism-tab-ordinal]')!.getBoundingClientRect()
            return badge.width > 0 && badge.right <= button.getBoundingClientRect().right && badge.left > button.firstElementChild!.getBoundingClientRect().right
          }),
        }
      })
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport)
      expect(geometry.bottom).toBeLessThanOrEqual(844)
      expect(geometry.panelOverflow).toBeLessThanOrEqual(1)
      expect(geometry.guideOverflow).toBeLessThanOrEqual(1)
      expect(geometry.verticalScroll).toBe(true)
      expect(geometry.verticalOrder).toBe(true)
      expect(geometry.badgesFit).toBe(true)
    }
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.matches('[data-prism-native-sidebar-toggle]')
      && getComputedStyle(document.activeElement).outlineStyle)).toBe('solid')
  } finally { await browser.close() }
})
