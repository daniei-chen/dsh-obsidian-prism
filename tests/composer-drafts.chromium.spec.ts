// SPDX-License-Identifier: GPL-3.0-only
// Optional, offline comparison against pinned Harness editor builds. No application startup.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'

const modules = process.env.PRISM_DRAFTS_HARNESS_MODULES

it.skipIf(!modules)('compares Backspace and the reloaded native document with and without the draft guard', async () => {
  const bundle = readFileSync(join(modules!, '@deepseek-ai/dsh-client-ui-conversation/lib/client.js'), 'utf8')
  expect([
    '23765fd319d4e8fe35c1b98b603c11068e3e334a467a3ebd0f980bf4ce930b27', // 0.2.2-rc.5
    'd1d427a7d8012fca7f5f6757a1ecaa0d3547576217cbbf8903b2f7010591481b', // 0.3.0-rc.1
  ]).toContain(createHash('sha256').update(bundle).digest('hex'))
  // Expose the package-private shell on the in-memory copy only. The store engine is the
  // plugin's test dependency. The application services, slots and React UI never mount.
  const fixture = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import * as store from '@deepseek-ai/dsh-client-store'
      import * as zod from 'zod'
      import * as react from 'react'
      import * as dom from 'react-dom'
      import * as jsx from 'react/jsx-runtime'
      import { ComposerDraftsController } from './src/theme/client/runtime/composer-drafts.ts'
      window.ComposerDraftsController = ComposerDraftsController
      const deps = { '@deepseek-ai/dsh-client-store': store, zod, react, 'react/jsx-runtime': jsx,
        'react-dom': dom, '@deepseek-ai/cordis': { Service: class {} },
        '@deepseek-ai/dsh-client-ui-primitives': {}, '@deepseek-ai/dsh-client-ui-slots': {} }
      window.__ModuleLoader__ = { load({factory}) { window.drafts = factory(id => deps[id]).drafts } }
    ` }, nodePaths: [modules!], bundle: true, write: false, platform: 'browser',
  })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ offline: true })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setContent(`<section data-conversation-content data-conversation-session="test" data-content-phase="active">
      <div data-composer-card><div data-composer-input data-phase="plain" role="textbox" contenteditable="true"></div></div></section>`)
    await page.addScriptTag({ content: fixture.outputFiles[0]!.text })
    await page.addScriptTag({ content: bundle.replace('exports.apply=apply;',
      'exports.drafts={SessionInputShell,createConversationStore,readConversationDraft};exports.apply=apply;') })
    await page.evaluate(() => {
      const storage = new Map<string, string>()
      Object.defineProperty(window, 'localStorage', { value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      } })
      const { SessionInputShell, createConversationStore, readConversationDraft } = (window as any).drafts
      const shell = new SessionInputShell({})
      const editor = document.querySelector<HTMLElement>('[data-composer-input]')!
      shell.editor.setRootElement(editor)
      shell.bindDraftPersistence(createConversationStore().create('test').actions.setDraft)
      editor.focus()
      Object.assign(window, {
        seed: () => shell.actions.setDraft('\u200bx'),
        read: () => ({ sessionId: 'test', input: shell.snapshot, inputActions: shell.actions }),
        report: () => ({ draft: shell.snapshot.draft, restored: readConversationDraft('test').text,
          keys: [...storage.keys()], focused: document.activeElement === editor,
          caret: shell.actions.captureInsertion().end }),
      })
    })
    const report = () => page.evaluate(() => (window as any).report())
    const eraseLast = async () => {
      await page.evaluate(() => (window as any).seed())
      await expect.poll(report).toMatchObject({ draft: '\u200bx', restored: '\u200bx', focused: true, caret: 2 })
      await page.keyboard.press('Backspace')
    }
    await eraseLast()
    await expect.poll(report).toMatchObject({ draft: '\u200b', restored: '\u200b' })
    await page.evaluate(() => {
      const client = window as any
      client.guard = new client.ComposerDraftsController(document, client.read)
      client.guard.setEnabled(true)
    })
    await eraseLast()
    await expect.poll(report).toEqual({ draft: '', restored: '', keys: ['dsh.conversation.test'], focused: true, caret: 0 })
    await page.keyboard.press('Control+z')
    await expect.poll(report).toMatchObject({ draft: '\u200b', restored: '\u200b' })
    await page.keyboard.press('Control+z')
    await expect.poll(report).toMatchObject({ draft: '\u200bx', restored: '\u200bx' })
    await page.evaluate(() => (window as any).guard.destroy())
    expect(errors).toEqual([])
  } finally { await browser.close() }
})
