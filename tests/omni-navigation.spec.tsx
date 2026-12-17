// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OmniController } from '../src/theme/client/runtime/omni-client.ts'
import { OmniSidePane } from '../src/theme/client/ui/OmniSidePane.tsx'

describe('Omni file navigation and preview controls', () => {
  let controller: OmniController | null = null

  beforeEach(() => {
    document.head.replaceChildren()
    document.body.replaceChildren()
    const token = document.createElement('meta')
    token.name = 'dsh-prism-api-token'
    token.content = 'omni-token'
    document.head.append(token)
  })

  afterEach(() => {
    controller?.destroy()
    controller = null
    cleanup()
    vi.restoreAllMocks()
  })

  it('carries line ranges from relative anchors into the pane and strips them for external open', async () => {
    const anchor = document.createElement('a')
    anchor.setAttribute('href', './src/main.ts#L4-L8')
    anchor.textContent = 'main.ts'
    const prose = document.createElement('div')
    prose.setAttribute('data-message-id', 'navigation')
    prose.append(anchor)
    document.body.append(prose)
    const opened = vi.fn()
    controller = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace/project',
      onOpenPane: opened,
    })

    anchor.click()
    expect(opened).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      target: '/workspace/project/src/main.ts',
      lineStart: 4,
      lineEnd: 8,
    }))

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    controller.configure({ linkTarget: 'external' })
    anchor.setAttribute('href', '../shared/util.ts:12:3')
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await waitFor(() => { expect(fetchSpy).toHaveBeenCalled() })
    const body = JSON.parse(String((fetchSpy.mock.calls.at(-1)?.[1] as RequestInit).body)) as {
      action: string
      target: string
    }
    expect(body).toEqual({ action: 'openExternal', target: '/workspace/shared/util.ts' })
  })

  it('renders a requested source range, appends the next slice, and exposes media/image/frame controls', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : input.href
      const request = new URL(url, 'http://127.0.0.1')
      if (request.pathname === '/prism-api/omni/meta') {
        const target = request.searchParams.get('path') ?? ''
        if (target.endsWith('/lines.ts')) {
          return request.searchParams.has('offset')
            ? new Response(JSON.stringify({ ok: true, textSlice: '\nfive', truncated: false, nextOffset: null }), { status: 200 })
            : new Response(JSON.stringify({
              ok: true, kind: 'text', resolvedPath: target, size: 20,
              textSlice: 'one\ntwo\nthree\nfour', truncated: true, nextOffset: 20,
            }), { status: 200 })
        }
        if (target.endsWith('/image.png')) {
          return new Response(JSON.stringify({ ok: true, kind: 'image', resolvedPath: target, size: 10 }), { status: 200 })
        }
        if (target.endsWith('/clip.mp4')) {
          return new Response(JSON.stringify({ ok: true, kind: 'video', resolvedPath: target, size: 10 }), { status: 200 })
        }
        if (target.endsWith('/doc.pdf')) {
          return new Response(JSON.stringify({
            ok: true, kind: 'pdf', resolvedPath: target, mime: 'application/pdf', size: 10,
          }), { status: 200 })
        }
      }
      return new Response(JSON.stringify({ ok: false, error: 'unexpected request' }), { status: 200 })
    })
    render(<OmniSidePane enabled localeCode="en" />)
    const open = (detail: Record<string, unknown>): void => {
      act(() => { window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail })) })
    }

    open({ target: '/workspace/lines.ts', lineStart: 2, lineEnd: 3 })
    const source = await screen.findByTestId('prism-omni-text-pre')
    expect(source.querySelector('[data-line-number="2"]')?.getAttribute('data-line-active')).toBe('true')
    expect(source.querySelector('[data-line-number="3"]')?.getAttribute('data-line-active')).toBe('true')
    fireEvent.click(screen.getByTestId('prism-omni-load-more'))
    await waitFor(() => { expect(screen.getByTestId('prism-omni-text-pre').textContent).toContain('five') })
    expect(screen.queryByTestId('prism-omni-load-more')).toBeNull()

    open({ target: '/workspace/image.png' })
    await screen.findByTestId('prism-omni-image')
    fireEvent.click(screen.getByLabelText('Zoom in'))
    expect(screen.getByText('125%')).toBeTruthy()

    open({ target: '/workspace/clip.mp4' })
    await screen.findByTestId('prism-omni-media-region')
    const video = screen.getByTestId('prism-omni-media-region').querySelector('video')!
    fireEvent.change(screen.getByTestId('prism-omni-media-rate'), { target: { value: '1.5' } })
    expect(video.playbackRate).toBe(1.5)
    fireEvent.click(screen.getByTestId('prism-omni-media-loop'))
    expect(video.loop).toBe(true)

    open({ target: '/workspace/doc.pdf' })
    const frame = await screen.findByTestId('prism-omni-pdf-iframe')
    const firstSource = frame.getAttribute('src')
    fireEvent.click(screen.getByTestId('prism-omni-frame-reload'))
    expect(frame.getAttribute('src')).not.toBe(firstSource)
    expect(frame.getAttribute('src')).toContain('_t=1')
  })
})
