// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism behavior comparison; native regressions added 2026-12-12.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InkStreamController, STREAM_BATCH_MS } from '../src/theme/client/runtime/ink-stream.ts'
import { MotionChoreographyController } from '../src/theme/client/runtime/motion-choreography.ts'
import nativeStream from '../src/theme/client/runtime/upstream-stream-choreography.cjs'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SHA = 'cf887a221d1bb1aa9186922c611c34750a47eccd2a4a585b6472585e0e571341'
const sourcePath = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit', 'stream-choreography.js')
const sourcePresent = existsSync(sourcePath)
const requireSource = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  document.documentElement.setAttribute('data-ag-prism-native', '1')
  document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
  document.documentElement.removeAttribute('data-ag-cs-perf-mode')
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  document.documentElement.removeAttribute('data-ag-prism-native')
  document.documentElement.removeAttribute('data-ag-cs-motion')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function highlights() {
  class Bucket extends Set<Range> {}
  const registry = new Map<string, Bucket>()
  vi.stubGlobal('Highlight', Bucket)
  vi.stubGlobal('CSS', { highlights: registry })
  return registry
}
function ink() {
  const controller = new InkStreamController(document)
  cleanups.push(() => controller.destroy())
  return controller
}
function retained(api = nativeStream, running = () => false) {
  const notify = vi.fn()
  const controller = api.createStreamChoreographyController({
    isDestroyed: () => false, isMotionStandardOrUltra: () => true, isMotionUltra: () => true,
    isConvRunning: running, isThoughtIsolatedNode: () => false, isThoughtMutationRecord: () => false,
    isManagedThoughtPanel: () => false,
    setAttrIfChanged: (el: Element, key: string, value: string) => { if (el.getAttribute(key) !== value) el.setAttribute(key, value) },
    runGuardedMut: (fn: () => void) => fn(), notifyMascot: notify,
  })
  cleanups.push(() => { controller.disconnectStreamObserver(); controller.cancelDeferredHydration(); controller.clearTransientTimers() })
  return { controller, notify }
}

describe('live native stream admission and ink lifetime', () => {
  it('observes actual rc.5 response markup, including a newly mounted response subtree', async () => {
    const registry = highlights()
    const controller = ink()
    controller.attach()
    document.body.innerHTML = '<section data-conversation-content data-content-phase="active"><div data-chat-group-part="response"><div data-streaming="true"><div><p>Native reply</p></div></div></div></section>'
    await vi.advanceTimersByTimeAsync(STREAM_BATCH_MS + 1)
    expect(controller.activeCount()).toBe(1)
    const range = [...registry.get('ag-stream-f0')!][0]
    expect(range.toString()).toBe('Native reply')
    expect(range.startContainer).toBe(document.querySelector('p')!.firstChild)
  })

  it('snapshots existing native prose to fade only new text in an already mounted response', async () => {
    const registry = highlights()
    document.body.innerHTML = '<div data-chat-group-part="response"><div data-streaming="true"><p>Existing history</p></div></div>'
    const controller = ink()
    controller.attach()
    const text = document.querySelector('p')!.firstChild as Text
    text.appendData(' + new')
    text.appendData(' tokens')
    await vi.advanceTimersByTimeAsync(STREAM_BATCH_MS + 1)
    expect([...registry.get('ag-stream-f0')!].map(range => range.toString())).toEqual([' + new tokens'])
    expect(document.querySelector('p')!.firstChild).toBe(text)
  })

  it('excludes completed responses, process/reasoning, code, native controls and composer drafts', () => {
    highlights()
    document.body.innerHTML = `<section data-conversation-content data-content-phase="active">
      <div data-chat-group-part="response"><div data-streaming="true"><p id="ok">answer</p>
        <pre>code</pre><code>inline code</code><button>Copy</button><span data-reasoning-content>reasoning</span>
        <div data-composer-card contenteditable="true">draft</div></div></div>
      <div data-chat-group-part="process"><div data-streaming="true">process</div></div>
      <div data-chat-group-part="response"><div>settled</div></div></section>
      <section data-conversation-content data-content-phase="inactive"><div data-chat-group-part="response"><div data-streaming="true">inactive</div></div></section>
      <div hidden data-chat-group-part="response"><div data-streaming="true">hidden</div></div>`
    const controller = ink()
    controller.processNodes([document.body])
    expect(controller.activeCount()).toBe(1)
    expect(document.querySelector('[contenteditable]')!.textContent).toBe('draft')
  })

  it('expires fallback classes after the upstream 310ms prose window without changing native nodes', () => {
    vi.stubGlobal('CSS', undefined)
    document.body.innerHTML = '<div data-assistant-markdown data-streaming="true"><p>fallback</p></div>'
    const text = document.querySelector('p')!.firstChild!
    const controller = ink()
    controller.processNodes([text])
    expect(text.parentElement!.classList.contains('ag-cs-stream-chunk')).toBe(true)
    vi.advanceTimersByTime(309)
    expect(text.parentElement!.classList.contains('ag-cs-stream-chunk')).toBe(true)
    vi.advanceTimersByTime(1)
    expect(text.parentElement!.classList.contains('ag-cs-stream-chunk')).toBe(false)
    expect(document.querySelector('p')!.firstChild).toBe(text)
  })

  it('limits a large mounted native response to four new fallback blocks per batch', () => {
    vi.stubGlobal('CSS', undefined)
    document.body.innerHTML = `<div data-chat-group-part="response"><div data-streaming="true">${Array.from({ length: 100 }, (_, i) => `<p>line ${i}</p>`).join('')}</div></div>`
    ink().processNodes([document.body])
    expect(document.querySelectorAll('.ag-cs-stream-chunk')).toHaveLength(4)
    expect(vi.getTimerCount()).toBe(4)
    vi.advanceTimersByTime(310)
    expect(document.querySelectorAll('.ag-cs-stream-chunk')).toHaveLength(0)
  })

  it.each(['disable', 'detach', 'destroy'] as const)('retires pending batches, owned fallback and highlights on %s', async (action) => {
    vi.stubGlobal('CSS', undefined)
    document.body.innerHTML = '<div data-assistant-markdown data-streaming="true"><p>first</p><p class="ag-cs-stream-chunk" id="other">foreign marker</p></div>'
    const controller = ink()
    controller.attach()
    const first = document.querySelector('p')!
    controller.processNodes([first])
    first.append(' pending')
    await Promise.resolve()
    if (action === 'disable') controller.setEnabled(false)
    else controller[action]()
    expect(first.classList.contains('ag-cs-stream-chunk')).toBe(false)
    expect(document.getElementById('other')!.classList.contains('ag-cs-stream-chunk')).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(first.classList.contains('ag-cs-stream-chunk')).toBe(false)
    expect(controller.activeCount()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    if (action === 'disable') {
      controller.processNodes([first])
      expect(first.classList.contains('ag-cs-stream-chunk')).toBe(false)
      controller.setEnabled(true)
      first.append(' resumed')
      await vi.advanceTimersByTimeAsync(STREAM_BATCH_MS + 1)
      expect(first.classList.contains('ag-cs-stream-chunk')).toBe(true)
    }
  })

  it('does not allocate highlight ranges for upstream zero-width whitespace', () => {
    highlights()
    const controller = ink()
    const text = document.createTextNode('\u200b\ufeff\u00a0 ')
    document.body.append(text)
    expect(controller.enqueueFadeRange(text, 0, text.length)).toBe(false)
    expect(controller.activeCount()).toBe(0)
  })

  it.each(['disable', 'detach', 'destroy'] as const)('removes only its ranges on %s and preserves another highlight owner', (action) => {
    const registry = highlights()
    document.body.innerHTML = '<div data-assistant-markdown data-streaming="true"><p>answer</p></div>'
    const controller = ink()
    const text = document.querySelector('p')!.firstChild as Text
    controller.processNodes([text])
    const bucket = registry.get('ag-stream-f0')!
    const foreign = document.createRange()
    foreign.selectNodeContents(text)
    bucket.add(foreign)
    expect(bucket.size).toBe(2)
    if (action === 'disable') controller.setEnabled(false)
    else controller[action]()
    expect([...bucket]).toEqual([foreign])
    expect(controller.activeCount()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('retained choreography on native composer and session nodes', () => {
  function hostIcons() {
    const controller = new MotionChoreographyController(document)
    const config = { enabled: true, effectiveMotion: 'standard', composerRestyle: true, performanceMode: 'balanced' } as const
    cleanups.push(() => controller.destroy())
    controller.configure(config)
    controller.attach()
    return { controller, config }
  }

  it('injects panel-right into the real native expand control and restores its original SVG on disable', () => {
    document.body.innerHTML = '<button data-sidebar-right-expand aria-label="Open details"><svg width="15"><path d="M1 1" /></svg></button>'
    const button = document.querySelector('button')!, original = button.querySelector('svg')!
    const click = vi.fn()
    button.addEventListener('click', click)
    const { controller, config } = hostIcons()
    expect(button.getAttribute('data-ag-cs-icon-injected')).toBe('panel-right')
    expect(button.querySelector('[data-anim-icon="panel-right"]')).not.toBeNull()
    expect(original.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    button.click()
    expect(click).toHaveBeenCalledOnce()
    controller.configure({ ...config, enabled: false })
    expect(button.querySelector('svg')).toBe(original)
    expect(button.querySelectorAll('svg')).toHaveLength(1)
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(button.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
  })

  it('repairs a removed injected icon instead of leaving the native original hidden', async () => {
    document.body.innerHTML = '<aside data-sidebar-root><button data-sidebar-toggle><svg /></button></aside>'
    const button = document.querySelector('button')!, original = button.querySelector('svg')!
    const { controller } = hostIcons()
    button.querySelector('[data-ag-cs-injected-icon]')!.remove()
    await vi.advanceTimersByTimeAsync(40)
    expect(button.querySelectorAll('[data-anim-icon="panel-left"]')).toHaveLength(1)
    expect(button.querySelectorAll('svg')).toHaveLength(2)
    expect(original.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    controller.destroy()
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
  })

  it('reconciles a native replacement SVG and restores detached originals and foreign markers exactly', async () => {
    document.body.innerHTML = '<aside data-sidebar-root><button data-sidebar-toggle><svg /></button></aside><div id="foreign" data-ag-cs-icon-injected="foreign"><svg data-ag-cs-orig-svg="foreign" /><span data-ag-cs-injected-icon="1"></span></div>'
    const button = document.querySelector('button')!, oldOriginal = button.querySelector('svg')!
    const foreign = document.getElementById('foreign')!, foreignHtml = foreign.outerHTML
    const { controller } = hostIcons()
    const replacement = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    button.replaceChildren(replacement)
    await vi.advanceTimersByTimeAsync(40)
    expect(button.querySelector('[data-anim-icon="panel-left"]')).not.toBeNull()
    expect(replacement.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    expect(oldOriginal.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    button.remove()
    await vi.advanceTimersByTimeAsync(40)
    expect(button.querySelector('svg')).toBe(replacement)
    expect(button.querySelectorAll('svg')).toHaveLength(1)
    expect(replacement.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    controller.destroy()
    expect(foreign.outerHTML).toBe(foreignHtml)
  })

  it('observes native diff headers once and preserves their disclosure controls', () => {
    document.body.innerHTML = '<article class="ag-cs-inline-diff-card"><button aria-expanded="false">native files</button></article><header data-diff-header>other diff</header>'
    const { controller, notify } = retained()
    const button = document.querySelector('button')!
    controller.syncHeroCCaustics()
    expect(document.querySelector('[data-diff-header]')!.getAttribute('data-ag-cs-caustic')).toBe('1')
    expect(document.querySelector('article')!.getAttribute('data-ag-cs-caustic')).toBe('1')
    expect(notify).toHaveBeenCalledExactlyOnceWith('files-changed')
    controller.syncHeroCCaustics()
    expect(notify).toHaveBeenCalledTimes(1)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('button')).toBe(button)
  })

  it('retires pending first-send intent before disable and re-enable', () => {
    document.body.innerHTML = '<main data-phase="hero"><div data-composer-card><button aria-label="Send"></button></div></main>'
    const signals = { homeBurst: vi.fn(), homeReturn: vi.fn(), conversationEbb: vi.fn(), conversationStart: vi.fn(), notifyMascot: vi.fn() }
    const controller = new MotionChoreographyController(document, undefined, signals)
    cleanups.push(() => controller.destroy())
    const config = { enabled: true, effectiveMotion: 'ultra', composerRestyle: true, performanceMode: 'balanced' } as const
    controller.configure(config)
    document.querySelector('button')!.click()
    expect(signals.conversationStart).toHaveBeenCalledOnce()
    controller.configure({ ...config, enabled: false })
    controller.configure(config)
    document.body.innerHTML = '<section data-conversation-content data-content-phase="active"><div data-composer-card><button aria-label="Send"></button></div></section>'
    controller.syncPass()
    expect(signals.conversationEbb).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-cs-liftoff-veil')).toBeNull()
  })
  it('releases the held chat on an existing composer send without replaying home liftoff', () => {
    document.body.innerHTML = '<section data-conversation-content data-content-phase="active"><div data-composer-card><button aria-label="Send"></button></div></section>'
    const signals = { homeBurst: vi.fn(), homeReturn: vi.fn(), conversationEbb: vi.fn(), conversationStart: vi.fn(), notifyMascot: vi.fn() }
    const controller = new MotionChoreographyController(document, undefined, signals)
    cleanups.push(() => controller.destroy())
    controller.configure({ enabled: true, effectiveMotion: 'ultra', composerRestyle: true, performanceMode: 'balanced' })
    controller.syncPass()
    expect(signals.conversationStart).not.toHaveBeenCalled()
    const button = document.querySelector('button')!
    button.click()
    button.setAttribute('data-composer-stop', '')
    button.click()
    controller.syncPass()
    expect(signals.conversationStart).toHaveBeenCalledOnce()
    expect(signals.conversationEbb).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-cs-liftoff-veil')).toBeNull()
  })

  it('reaches the actual single native composer card after a six-second completion', () => {
    document.body.innerHTML = '<section data-conversation-content data-content-phase="active"><div data-composer-card><textarea>keep draft</textarea><button aria-label="Stop"></button></div></section>'
    const card = document.querySelector('[data-composer-card]')!
    const signals = { homeBurst: vi.fn(), homeReturn: vi.fn(), conversationEbb: vi.fn(), conversationStart: vi.fn(), notifyMascot: vi.fn() }
    const controller = new MotionChoreographyController(document, undefined, signals)
    cleanups.push(() => controller.destroy())
    controller.configure({ enabled: true, effectiveMotion: 'ultra', composerRestyle: true, performanceMode: 'balanced' })
    vi.advanceTimersByTime(6001)
    document.querySelector('button')!.setAttribute('aria-label', 'Send')
    controller.syncPass()
    expect(card.getAttribute('data-ag-cs-caustic')).toBe('1')
    expect(signals.notifyMascot).toHaveBeenCalledWith('complete', expect.objectContaining({ durationMs: 6001 }))
    expect(document.querySelector('textarea')!.value).toBe('keep draft')
    vi.advanceTimersByTime(920)
    expect(card.hasAttribute('data-ag-cs-caustic')).toBe(false)
  })

  it('retains native session/composer/pet identity and scroll position during sidebar selection', () => {
    document.body.innerHTML = '<div><div role="treeitem" data-row-key="session:a" aria-selected="true"></div><div role="treeitem" data-row-key="session:b" aria-selected="false"></div></div><section data-conversation-content data-content-phase="active"><div data-conversation-scroll><div data-mascot-stage><canvas></canvas></div><div data-composer-card><textarea>draft</textarea></div></div></section>'
    const { controller } = retained()
    const roots = [...document.querySelectorAll('[data-conversation-content], [data-composer-card], [data-mascot-stage], canvas, textarea')]
    const viewport = document.querySelector<HTMLElement>('[data-conversation-scroll]')!
    viewport.scrollTop = 123
    const animate = vi.fn()
    viewport.animate = animate
    const rows = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    for (const [i, row] of rows.entries()) row.getBoundingClientRect = () => new DOMRect(0, i * 30, 100, 30)
    controller.syncSidebarSelectionGlide(controller.measureSidebarSelectionSnapshot())
    rows[0].setAttribute('aria-selected', 'false'); rows[1].setAttribute('aria-selected', 'true')
    controller.syncSidebarSelectionGlide(controller.measureSidebarSelectionSnapshot())
    expect(animate).not.toHaveBeenCalled()
    expect(viewport.scrollTop).toBe(123)
    expect([...document.querySelectorAll('[data-conversation-content], [data-composer-card], [data-mascot-stage], canvas, textarea')]).toEqual(roots)
    expect(document.querySelector('textarea')!.value).toBe('draft')
  })
})

describe.skipIf(!sourcePresent && !requireSource)('pinned beta.10 full-file identity and behavioral oracle', () => {
  function upstream() {
    const source = readFileSync(sourcePath)
    expect(createHash('sha256').update(source).digest('hex')).toBe(SHA)
    const module = { exports: {} as typeof nativeStream }
    runInNewContext(source.toString(), { module, document, window, performance, setTimeout, clearTimeout,
      requestAnimationFrame, cancelAnimationFrame, CSS: (globalThis as any).CSS, Highlight: (globalThis as any).Highlight }, { timeout: 1000 })
    return module.exports
  }

  it('matches upstream highlight suffix coalescing, buckets and retirement through actual mutation APIs', () => {
    for (const original of [false, true]) {
      const registry = highlights()
      const current = original ? upstream() : nativeStream
      document.body.innerHTML = '<div data-testid="planner-response-text"><p>first</p></div>'
      const p = document.querySelector('p')!, text = p.firstChild as Text
      const { controller } = retained(current)
      const record = { type: 'characterData', target: text } as MutationRecord
      controller.onStreamMutations([record])
      text.appendData(' second'); controller.onStreamMutations([record])
      expect(controller.getHighlightFadeState().activeCount).toBe(1)
      expect([...registry.get('ag-stream-f0')!][0].toString()).toBe('first second')
      controller.stepHighlightFade(Date.now() + 60)
      expect(registry.get('ag-stream-f1')!.size).toBe(1)
      controller.stepHighlightFade(Date.now() + 300)
      expect(controller.getHighlightFadeState().activeCount).toBe(0)
    }
  })

  it('matches upstream completion timing with the native single-card structure substituted', () => {
    for (const original of [false, true]) {
      let running = true
      document.body.innerHTML = original
        ? '<div data-testid="conversation-view"><div data-testid="agent-input-box"><div class="surface-composer-card"></div></div></div>'
        : '<section data-conversation-content data-content-phase="active"><div data-composer-card></div></section>'
      const { controller, notify } = retained(original ? upstream() : nativeStream, () => running)
      controller.syncHeroCCaustics()
      vi.advanceTimersByTime(6001)
      running = false
      controller.syncHeroCCaustics()
      expect(document.querySelector(original ? '.surface-composer-card' : '[data-composer-card]')!.getAttribute('data-ag-cs-caustic')).toBe('1')
      expect(notify).toHaveBeenCalledWith('complete', { durationMs: 6001 })
      vi.advanceTimersByTime(920)
      expect(document.querySelector('[data-ag-cs-caustic]')).toBeNull()
    }
  })

  it('checks the complete continuous sourceFiles partition and exact pinned identity', () => {
    upstream()
    const bytes = readFileSync(sourcePath)
    const lines = bytes.toString().split('\n')
    if (lines.at(-1) === '') lines.pop()
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/stream-runtime-review.json'), 'utf8'))
    expect(review.upstreamCommit).toBe(PIN)
    expect(review.completeParity).toBe(false)
    const file = review.sourceFiles[0]
    expect(file).toMatchObject({ file: 'stream-choreography.js', bytes: 66424, lines: 1340, sha256: SHA })
    let next = 1
    for (const segment of file.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      expect(['adapted', 'adapted-with-differences', 'native-owned', 'no-active-consumer', 'partial']).toContain(segment.status)
      expect(segment.behavior.length).toBeGreaterThan(15)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const path of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(path)), path).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(1341)
  })
})
