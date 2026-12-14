// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, readFileSync } from 'node:fs'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { chromium } from 'playwright'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MascotLiteStage } from '../src/theme/client/ui/MascotLiteStage.tsx'
import styles from '../src/theme/client/ui/MascotLiteStage.module.css'
import { PRISM_LOCALE_CODES } from '../src/theme/shared/i18n.ts'
import type { PrismSettings } from '../src/theme/shared/schema.ts'

afterEach(cleanup)

it('builds a roster from off one switch at a time, preserving the other slots', () => {
  function Fixture() {
    const [value, setValue] = useState<PrismSettings['mascot']>('off')
    return <><MascotLiteStage value={value} onChange={setValue} locale="en" /><output>{value}</output></>
  }
  const view = render(<Fixture />)
  const buttons = view.getAllByRole('button', { pressed: false })
  const values = ['r:c1', 'crab', 'r:c1,k1,d1', 'quad', 'quad-minis']
  for (const [index, value] of values.entries()) {
    fireEvent.click(buttons[index]!)
    expect(view.getByRole('status').textContent).toBe(value)
    expect(view.getAllByRole('button', { pressed: true })).toHaveLength(index + 1)
  }
})

it('keeps localized toggle names stable and follows the parent on acceptance or rollback', () => {
  const onChange = vi.fn()
  const stage = (value: PrismSettings['mascot']) => <MascotLiteStage value={value} onChange={onChange} locale="zh_CN" />
  const view = render(stage('crew'))
  const names = ['Claude 蟹', 'Gemini 猫', 'GPT 白龙', 'DeepSeek 蓝鲸', '+3 迷你蟹']
  expect(view.getByRole('group', { name: '桌宠伙伴' })).toBeTruthy()
  expect(view.getAllByRole('button')).toEqual(names.map(name => view.getByRole('button', { name })))
  const dragon = view.getByRole('button', { name: 'GPT 白龙', pressed: false })
  fireEvent.click(dragon)
  expect(onChange.mock.calls).toEqual([['quad-minis']])
  expect(dragon.getAttribute('aria-pressed')).toBe('false')
  view.rerender(stage('quad-minis'))
  expect(view.getAllByRole('button', { pressed: true })).toHaveLength(5)
  view.rerender(stage('crew'))
  expect(view.getByRole('button', { name: 'GPT 白龙', pressed: false })).toBe(dragon)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it('edits mixed and minis-only rosters without submitting or clicking the surrounding panel', () => {
  const onChange = vi.fn()
  const onParent = vi.fn()
  const form = (value: PrismSettings['mascot']) => (
    <form onClick={onParent} onSubmit={onParent}>
      <MascotLiteStage value={value} onChange={onChange} locale="en-US" />
    </form>
  )
  const view = render(form('r:d1,w1+m'))
  fireEvent.click(view.getByRole('button', { name: 'DeepSeek Whale', pressed: true }))
  view.rerender(form('r:d1+m'))
  fireEvent.click(view.getByRole('button', { name: 'GPT Dragon', pressed: true }))
  view.rerender(form('r:+m'))
  fireEvent.click(view.getByRole('button', { name: '+3 Mini Crabs', pressed: true }))
  expect(onChange.mock.calls).toEqual([['r:d1+m'], ['r:+m'], ['off']])
  expect(onParent).not.toHaveBeenCalled()
})

const executablePath = [process.env.PRISM_CSS_BROWSER, chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((path): path is string => !!path && existsSync(path))

it.skipIf(!executablePath)('fits every locale at 390px and exposes five Tab, Enter and Space targets', async () => {
  const css = readFileSync('src/theme/client/ui/MascotLiteStage.module.css', 'utf8')
    .replace(/\.([a-zA-Z_][\w-]*)/g, (selector, name: string) => styles[name] ? `.${styles[name]}` : selector)
  const view = render(<>{PRISM_LOCALE_CODES.map(locale => (
    <MascotLiteStage key={locale} value="quad-minis" onChange={() => {}} locale={locale} />
  ))}</>)
  const browser = await chromium.launch({ executablePath, headless: true })
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
    // 12px outer margin + 1px border + 16px padding on either side of the dialog.
    await page.setContent(`<style>body { margin: 29px; --prism-panel-font-size: 16px } ${css}</style>${view.container.innerHTML}`)
    const buttons = page.getByRole('button')
    expect(await buttons.count()).toBe(5 * PRISM_LOCALE_CODES.length)
    expect(await buttons.evaluateAll(elements => elements.filter(el => {
      const rect = el.getBoundingClientRect()
      return rect.left < 29 || rect.right > innerWidth - 29 || rect.width < 44 || rect.height < 44
        || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight
    }).map(el => el.textContent))).toEqual([])
    await page.evaluate(() => document.addEventListener('click', event => {
      document.body.dataset.clicked = (event.target as HTMLElement).dataset.tavernSlot
    }))
    for (const [index, key] of ['c', 'k', 'd', 'w', 'm'].entries()) {
      await page.keyboard.press('Tab')
      expect(await buttons.nth(index).evaluate(el =>
        el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none')).toBe(true)
      await page.keyboard.press(index % 2 ? 'Space' : 'Enter')
      expect(await page.locator('body').getAttribute('data-clicked')).toBe(key)
    }
  } finally {
    await browser.close()
  }
})
