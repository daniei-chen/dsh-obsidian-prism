/** Ensure large native project lists never scroll the persistent app navigation. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port))
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-sidebar-scroll'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await revealDemonstrationChats(page, 4)
  const root = page.locator('[data-sidebar-root]')
  const directory = root.locator('[data-sidebar-scrollport]')
  const list = root.locator('[data-sidebar-list-area]')
  await root.waitFor()
  await root.locator('[data-prism-sidebar-fixed-navigation]').waitFor()
  await root.locator('[data-prism-sidebar-project-root]').waitFor()
  const rows = root.locator('[data-row-key^="session:"]')
  const rowCount = await rows.count()
  assert.ok(rowCount > 0, 'isolated profile should contain native demonstration sessions')

  const appLink = root.getByText('插件', { exact: true }).first()
  const workspaceHeader = root.locator('[data-sidebar-workspace-header]')
  const firstRow = rows.first()
  const projectControls = workspaceHeader.locator(':scope > [data-prism-project-controls]')
  assert.equal(await projectControls.count(), 2, 'native search and action groups keep their original seats')
  await page.mouse.move(1000, 100)
  await page.waitForFunction(() => [...document.querySelectorAll('[data-prism-project-controls]')].every(e => getComputedStyle(e).opacity === '0'))
  const newChat = await root.locator('[data-sidebar-new-session]').evaluate(button => {
    const style = getComputedStyle(button), r = button.getBoundingClientRect()
    const icon = [...button.querySelectorAll('svg')].find(e => getComputedStyle(e).display !== 'none')?.getBoundingClientRect()
    const label = [...button.querySelectorAll('span')].find(e => !e.children.length && e.textContent?.trim() === '新会话')?.getBoundingClientRect()
    return { background: style.backgroundColor, border: style.borderTopWidth, height: r.height, iconOffset: icon ? icon.left - r.left : null, labelGap: label && icon ? label.left - icon.right : null, labelOffset: label ? label.left - r.left : null, width: r.width }
  })
  assert.equal(newChat.background, 'rgba(0, 0, 0, 0)')
  assert.equal(newChat.border, '0px')
  assert.ok(newChat.height <= 34 && newChat.iconOffset >= 0 && newChat.iconOffset <= 14, 'new chat is a compact left-aligned native row')
  assert.ok(newChat.labelGap >= 6 && newChat.labelGap <= 12 && newChat.labelOffset < newChat.width / 3)
  const actionBounds = await projectControls.evaluateAll(elements => elements.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width } }))
  await page.screenshot({ path: output + '/01-sidebar-actions-resting.png' })
  await workspaceHeader.hover()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-prism-project-controls]')].every(e => getComputedStyle(e).opacity === '1'))
  assert.deepEqual(await projectControls.evaluateAll(elements => elements.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width } })), actionBounds, 'revealing actions never shifts the heading or tree')
  await page.screenshot({ path: output + '/02-sidebar-actions-hover.png' })
  await page.mouse.move(1000, 100)
  const search = workspaceHeader.getByRole('button', { name: '搜索会话', exact: true })
  await search.focus()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-prism-project-controls]')].every(e => getComputedStyle(e).opacity === '1'))
  await page.keyboard.press('Enter')
  const searchInput = workspaceHeader.getByRole('textbox')
  await searchInput.fill('RC8')
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('[data-sidebar-list-area] [role="treeitem"]')]
    return rows.length > 0 && rows.every(e => e.textContent?.includes('RC8'))
  })
  await searchInput.press('Escape')
  await search.blur()
  await page.mouse.move(1000, 100)
  await rows.first().waitFor()
  const before = await page.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
    const app = [...document.querySelectorAll('[data-sidebar-root] *')].find(e => e.children.length === 0 && e.textContent?.trim() === '插件')
    const header = document.querySelector('[data-sidebar-workspace-header]')
    return { app: box(app), header: box(header), viewport: { width: innerWidth, height: innerHeight } }
  })
  await page.screenshot({ path: output + '/01-sidebar-fixed-before-scroll.png' })

  await list.evaluate(element => {
    const group = element.querySelector('[data-row-key^="session:"]')?.parentElement
    const originals = [...element.querySelectorAll('[data-row-key^="session:"]')]
    if (!group || originals.length === 0) throw new Error('project session group is unavailable')
    for (let i = 0; i < 42; i++) group.append(originals[i % originals.length].cloneNode(true))
  })
  const areaBox = await list.boundingBox()
  assert.ok(areaBox && areaBox.height > 0)
  await page.mouse.move(areaBox.x + areaBox.width / 2, areaBox.y + Math.min(110, areaBox.height / 2))
  await page.mouse.wheel(0, 520)
  await page.waitForFunction(() => document.querySelector('[data-sidebar-list-area]')?.scrollTop > 0)
  const after = await page.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
    const root = document.querySelector('[data-sidebar-root]')
    const app = [...root.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent?.trim() === '插件')
    const header = root.querySelector('[data-sidebar-workspace-header]')
    return {
      app: box(app), header: box(header),
      directoryScrollTop: root.querySelector('[data-sidebar-scrollport]').scrollTop,
      listScrollTop: root.querySelector('[data-sidebar-list-area]').scrollTop,
      navScrollTop: root.querySelector('[data-prism-nav-scrollport]').scrollTop,
    }
  })
  assert.ok(after.listScrollTop > 0, 'project tree receives the wheel')
  assert.equal(after.directoryScrollTop, 0, 'outer grid remains stationary')
  assert.equal(after.navScrollTop, 0, 'app navigation remains stationary')
  assert.deepEqual(after.app, before.app, 'plugin navigation stays at its original screen position')
  assert.deepEqual(after.header, before.header, 'project heading remains pinned above its scrolling tree')
  await page.screenshot({ path: output + '/02-project-tree-scrolled.png' })
  assert.deepEqual(errors, [])
  const result = { before, after, newChat, checks: ['compact left-aligned new chat', 'project actions hidden at rest', 'hover/focus reveal without layout shift', 'native keyboard search still works', 'native app navigation fixed', 'project heading fixed', 'only the project/session tree scrolls'], errors }
  await writeFile(output + '/native-sidebar-scroll.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  await page.screenshot({ path: output + '/failure.png' }).catch(() => {})
  throw error
} finally { await browser.close() }
