// @vitest-environment jsdom
/** Peer messages invalidate public settings; the plugin owns their complete lifetime. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPrismSettingsWindowSync } from '../src/theme/client/runtime/settings-window-sync.ts'

class Channel extends EventTarget {
  static instances: Channel[] = []
  readonly postMessage = vi.fn()
  readonly close = vi.fn()
  constructor(readonly name: string) { super(); Channel.instances.push(this) }
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); Channel.instances = [] })

describe('Prism settings window invalidation', () => {
  it('exchanges only service names and deduplicates valid incoming areas', () => {
    vi.stubGlobal('BroadcastChannel', Channel)
    const invalidate = vi.fn()
    const sync = createPrismSettingsWindowSync(window, invalidate)
    const channel = Channel.instances[0]!
    sync.publish(['suggester', 'suggester', 'wallpaper'])
    expect(channel.postMessage).toHaveBeenCalledWith(['suggester', 'wallpaper'])
    channel.dispatchEvent(new MessageEvent('message', { data: ['thought', 'thought', 'unknown', 42] }))
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(['thought'])
    channel.dispatchEvent(new MessageEvent('message', { data: { token: 'not-a-configuration-message' } }))
    channel.dispatchEvent(new MessageEvent('message', { data: ['unknown'] }))
    expect(invalidate).toHaveBeenCalledOnce()
    sync.dispose()
    expect(channel.close).toHaveBeenCalledOnce()
    channel.dispatchEvent(new MessageEvent('message', { data: ['wallpaper'] }))
    sync.publish(['thought'])
    expect(invalidate).toHaveBeenCalledOnce()
    expect(channel.postMessage).toHaveBeenCalledOnce()
  })

  it('refreshes visible foreground returns without a channel and removes the listener on disposal', () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const invalidate = vi.fn()
    const sync = createPrismSettingsWindowSync(window, invalidate)
    expect(invalidate).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('focus'))
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(undefined)
    visibility.mockReturnValue('hidden')
    window.dispatchEvent(new Event('focus'))
    expect(invalidate).toHaveBeenCalledOnce()
    sync.dispose()
    visibility.mockReturnValue('visible')
    window.dispatchEvent(new Event('focus'))
    expect(invalidate).toHaveBeenCalledOnce()
  })

  it('retains foreground recovery when channel construction is forbidden', () => {
    vi.stubGlobal('BroadcastChannel', function ForbiddenChannel() { throw new Error('Storage policy') })
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const invalidate = vi.fn()
    const sync = createPrismSettingsWindowSync(window, invalidate)
    expect(() => { sync.publish(['thought']) }).not.toThrow()
    window.dispatchEvent(new Event('focus'))
    expect(invalidate).toHaveBeenCalledOnce()
    sync.dispose()
  })

  it('does not reject a committed save when peer delivery fails', () => {
    vi.stubGlobal('BroadcastChannel', Channel)
    const sync = createPrismSettingsWindowSync(window, vi.fn())
    Channel.instances[0]!.postMessage.mockImplementation(() => { throw new Error('Closed transport') })
    expect(() => { sync.publish(['suggester']) }).not.toThrow()
    sync.dispose()
  })
})
