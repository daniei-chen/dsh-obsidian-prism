/** Installed native model-trigger acceptance. No provider or model prompt is used. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(url && output)
assert.equal(new URL(url).hostname, '127.0.0.1')
assert.equal(new URL(url).port, '5193')

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 1000 } })
const checks = []
const errors = []
const evidence = {}
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
page.setDefaultTimeout(15_000)

try {
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await revealDemonstrationChats(page)
  const session = page.locator('[data-sidebar-root] [data-row-key^="session:"]').filter({ hasText: /RC8/ }).first()
  assert.ok(await session.count(), 'The isolated fixture must expose an RC8 conversation')
  await session.click()
  await page.locator('[data-conversation-scroll]').waitFor()

  const trigger = page.locator('[data-slot="conversation.input.model"] button').first()
  await trigger.waitFor()
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-slot="conversation.input.model"] button')
    return button?.querySelector('.ag-cs-model-glyph') !== null
  })

  evidence.compact = await trigger.evaluate(button => {
    const glyph = button.querySelector(':scope > .ag-cs-model-glyph')
    const icons = [...button.querySelectorAll(':scope > svg')].filter(svg =>
      !/chevron/i.test(svg.getAttribute('data-icon') ?? '') && !/chevron/i.test(typeof svg.className === 'string' ? svg.className : svg.className.baseVal),
    )
    const label = [...button.children].find(child =>
      child.matches('span') && child.querySelector('[data-provider-id][data-model-id]') !== null,
    )
    const metric = element => {
      if (!(element instanceof Element)) return null
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      return {
        display: style.display,
        visibility: style.visibility,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        text: element.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      }
    }
    return {
      trigger: metric(button),
      glyph: metric(glyph),
      icons: icons.map(metric),
      label: metric(label),
      ariaLabel: button.getAttribute('aria-label'),
    }
  })

  assert.match(evidence.compact.ariaLabel ?? '', /DeepSeek-V4\.1-Flash/)
  assert.match(evidence.compact.trigger.text, /DeepSeek-V4\.1-Flash/)
  assert.ok(evidence.compact.trigger.width >= 150, 'The native model name must keep its full-width seat')
  assert.notEqual(evidence.compact.label.display, 'none')
  assert.ok(evidence.compact.label.width >= 80, 'The native model name must remain visibly laid out')
  assert.equal(evidence.compact.glyph.display, 'none', 'The decorative Prism trigger glyph must not consume layout')
  for (const icon of evidence.compact.icons) {
    assert.ok(icon.display === 'none' || icon.width === 0, 'No additional icon may compete with the visible native model name')
  }
  checks.push('At 1280px the native model trigger shows the full model name instead of collapsing to a Prism or host icon')

  await trigger.click()
  const panel = page.locator('[data-model-selector-panel]:visible').first()
  await panel.waitFor()
  evidence.menu = {
    visible: await panel.isVisible(),
    options: await panel.locator('[data-model-option]').count(),
  }
  assert.equal(evidence.menu.visible, true)
  assert.ok(evidence.menu.options > 0, 'The native model menu must remain usable')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' }).catch(() => {})
  checks.push('Opening the native model menu still works and exposes selectable model rows')

  await page.screenshot({ path: join(output, 'model-trigger.png') })
  assert.deepEqual(errors, [])
} catch (error) {
  errors.push(error.message)
  await page.screenshot({ path: join(output, 'model-trigger-failure.png') }).catch(() => {})
  throw error
} finally {
  await writeFile(join(output, 'model-trigger.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  await browser.close()
}
