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
  const view = render(<>
    <NativeSidebar useNativeSidebar={select => select({ sessionId: 's1', tabs, activeTabId: tabs[0]!.id, expanded: true })}
      useSidebarPreferences={select => select(preferences)} useLanguage={select => select('en')}
      actions={{ activate() {}, toggleExpanded() {}, refresh() {} }} />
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
        }
      })
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport)
      expect(geometry.bottom).toBeLessThanOrEqual(844)
      expect(geometry.panelOverflow).toBeLessThanOrEqual(1)
      expect(geometry.guideOverflow).toBeLessThanOrEqual(1)
      expect(geometry.verticalScroll).toBe(true)
      expect(geometry.verticalOrder).toBe(true)
    }
    await page.keyboard.press('Tab')
    expect(await page.locator('[data-prism-native-sidebar-toggle]').evaluate(button => getComputedStyle(button).outlineStyle)).toBe('solid')
  } finally { await browser.close() }
})
