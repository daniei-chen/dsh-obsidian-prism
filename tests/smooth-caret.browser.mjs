// SPDX-License-Identifier: GPL-3.0-only
// Modified 2026-12-15: sample overlay visibility through the full blink cycle.
/** Chromium geometry regressions for native reference chips and trailing whitespace. No model requests. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const output = resolve(process.env.PRISM_CARET_OUTPUT ?? '.artifacts/caret-browser')
await mkdir(output, { recursive: true })
const compiled = await build({ stdin: {
  contents: `export { SmoothCaretController } from './src/theme/client/runtime/smooth-caret.ts'
    export { createPrismDomObserver } from './src/theme/client/runtime/dom-observation.ts'`,
  resolveDir: process.cwd(),
}, bundle: true, write: false,
  format: 'iife', globalName: 'PrismCaret', platform: 'browser', target: 'chrome120' })
const css = await readFile('src/theme/client/styles/prism-core.css', 'utf8')
const browser = await chromium.launch({ headless: true })
const errors = [], cases = []
try {
  for (const density of [1, 1.25, 1.5, 2]) {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 }, deviceScaleFactor: density })
    page.on('pageerror', error => errors.push(error.message))
    await page.setContent(`<!doctype html><html data-ag-cs-style="1"><head><style>${css}</style><style>
      body{margin:40px;font:14px/22px "Segoe UI",sans-serif;color:#202123;background:#fff}
      [data-composer-card]{position:relative;box-sizing:border-box;padding:12px;width:420px;border:1px solid #eaeaea;border-radius:12px}
      .editor-host{position:relative}[contenteditable=true]{box-sizing:border-box;min-height:48px;padding:0;outline:0;white-space:pre-wrap;overflow-wrap:anywhere}
      [data-ref-chip]{display:inline-block;padding:1px 8px;border-radius:5px;background:#eef1fa}
      </style></head><body><div data-composer-card><div class="editor-host"><div contenteditable="true" role="textbox" aria-label="Geometry editor"></div></div></div></body></html>`)
    await page.addScriptTag({ content: compiled.outputFiles[0].text })
    await page.evaluate(() => {
      window.caretObservation = PrismCaret.createPrismDomObserver(document)
      window.caretController = new PrismCaret.SmoothCaretController(document, window.caretObservation)
      window.caretController.attach()
    })
    const editor = page.getByRole('textbox', { name: 'Geometry editor' })
    await editor.fill(' '.repeat(300))
    await editor.press('End')
    await page.evaluate(() => window.caretController.syncNow(true))
    const spaces = await page.evaluate(() => {
      const editor = document.querySelector('[contenteditable=true]'), caret = document.querySelector('.ag-cs-smooth-caret')
      const bounds = editor.getBoundingClientRect(), rect = caret.getBoundingClientRect()
      return { left: rect.left, right: rect.right, editorLeft: bounds.left, editorRight: bounds.right, visible: caret.getAttribute('data-ag-cs-caret-visible') }
    })
    assert.equal(spaces.visible, '1')
    assert.ok(spaces.left >= spaces.editorLeft - 1 && spaces.right <= spaces.editorRight + 1, `Whitespace caret leaves its editor at ${density} DPR: ${JSON.stringify(spaces)}`)
    await page.evaluate(() => {
      const editor = document.querySelector('[contenteditable=true]')
      const chip = document.createElement('span'); chip.contentEditable = 'false'; chip.dataset.refChip = ''; chip.textContent = 'Quoted reference'
      editor.replaceChildren(chip)
      const range = document.createRange(); range.setStart(editor, 1); range.collapse(true)
      const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range)
      window.caretController.syncNow(true)
    })
    await page.waitForFunction(() => {
      const chip = document.querySelector('[data-ref-chip]'), caret = document.querySelector('.ag-cs-smooth-caret')
      return chip && caret && Math.abs(caret.getBoundingClientRect().left - chip.getBoundingClientRect().right) <= 1
    }, undefined, { timeout: 3000 }).catch(async error => {
      const geometry = await page.evaluate(() => {
        const range = getSelection()?.rangeCount ? getSelection().getRangeAt(0) : null
        const caret = document.querySelector('.ag-cs-smooth-caret'), editor = document.querySelector('[contenteditable=true]')
        const selected = range?.cloneRange(); if (selected) selected.selectNode(document.querySelector('[data-ref-chip]'))
        return { active: document.activeElement?.outerHTML, start: range?.startContainer.nodeName, offset: range?.startOffset,
          range: range?.getBoundingClientRect().toJSON(), adjacent: selected ? [...selected.getClientRects()].map(rect => rect.toJSON()) : [],
          caret: caret?.getBoundingClientRect().toJSON(), style: caret?.getAttribute('style'),
          measured: window.caretController.measureCaretBox(editor, document), editor: editor.getBoundingClientRect().toJSON() }
      })
      await writeFile(join(output, `caret-failure-${density}.json`), JSON.stringify(geometry, null, 2))
      await page.screenshot({ path: join(output, `caret-failure-${density}.png`) })
      console.error(JSON.stringify(geometry, null, 2))
      throw error
    })
    const quote = await page.evaluate(() => {
      const editor = document.querySelector('[contenteditable=true]'), chip = editor.querySelector('[data-ref-chip]')
      const caret = document.querySelector('.ag-cs-smooth-caret'), box = chip.getBoundingClientRect(), rect = caret.getBoundingClientRect()
      return { chipRight: box.right, caretLeft: rect.left, visible: caret.getAttribute('data-ag-cs-caret-visible'), children: editor.childNodes.length }
    })
    assert.equal(quote.visible, '1'); assert.equal(quote.children, 1)
    // Allow the device-grid snap; no marker node or editor content is introduced.
    assert.ok(Math.abs(quote.caretLeft - quote.chipRight) <= 1, `Reference caret precedes its chip at ${density} DPR: ${JSON.stringify(quote)}`)
    await page.screenshot({ path: join(output, `caret-dpr-${density}.png`) })
    await editor.fill('native text')
    const visibility = await page.evaluate(async () => {
      const editor = document.querySelector('[contenteditable=true]'), text = editor.firstChild
      const caret = document.querySelector('.ag-cs-smooth-caret'), selection = getSelection()
      const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
      const samples = {}
      const restore = async () => {
        editor.focus(); selection.collapse(text, 3)
        await nextFrame(); await nextFrame()
        if (!caret.getClientRects().length || getComputedStyle(editor).caretColor !== 'rgba(0, 0, 0, 0)') {
          throw new Error('Collapsed selection did not restore the smooth caret')
        }
      }
      await restore()
      for (const state of ['expanded', 'blurred', 'composing']) {
        if (state === 'expanded') selection.extend(text, 6)
        if (state === 'blurred') editor.blur()
        if (state === 'composing') editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        await nextFrame(); await nextFrame()
        const start = performance.now()
        samples[state] = 0
        do {
          const style = getComputedStyle(caret), native = getComputedStyle(editor)
          if (caret.getClientRects().length || style.opacity !== '0' || native.caretColor !== native.color) {
            throw new Error(`${state}: display=${style.display}, opacity=${style.opacity}, caret=${native.caretColor}`)
          }
          samples[state]++
          await nextFrame()
        } while (performance.now() - start < 1050)
        if (editor.textContent !== 'native text' || editor.firstChild !== text || (state !== 'blurred'
          && (selection.anchorNode !== text || selection.anchorOffset !== 3 || selection.focusOffset !== (state === 'expanded' ? 6 : 3)))) {
          throw new Error(`Native text or selection changed while ${state}`)
        }
        if (state === 'composing') editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
        await restore()
      }
      return samples
    })
    await page.evaluate(() => {
      window.caretController.destroy()
      window.caretObservation.dispose()
    })
    assert.equal(await page.locator('.ag-cs-smooth-caret').count(), 0)
    cases.push({ density, spaces, quote, visibility })
    await page.close()
  }
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'caret-browser.json'), JSON.stringify({ cases, errors }, null, 2))
  console.log(`Chromium caret geometry and visibility: ${cases.length} DPI cases passed; no editor mutation or page errors.`)
} finally { await browser.close() }
