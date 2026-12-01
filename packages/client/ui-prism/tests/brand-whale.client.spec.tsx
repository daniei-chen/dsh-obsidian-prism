// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { createPrismStore } from '../src/client/store.ts'
import { PrismBrandMark } from '../src/client/ui/PrismBrandMark.tsx'
import { PrismWhaleEmblem } from '../src/client/ui/PrismWhaleEmblem.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'

afterEach(() => {
  cleanup()
})

describe('Feature #13: DeepSeek Whale Brand Emblem & Slot Shadowing', () => {
  it('renders PrismWhaleEmblem across logoInk (accent/foreground) and accentTone (mono/follow)', () => {
    const { container, rerender } = render(
      <PrismWhaleEmblem size={34} className="hero-swim" logoInk="accent" accentTone="follow" />,
    )
    const svg = container.querySelector<SVGSVGElement>('[data-ag-prism-whale-emblem]')!
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('width')).toBe('34')
    expect(svg.getAttribute('data-logo-ink')).toBe('accent')
    expect(svg.querySelector('defs linearGradient')).not.toBeNull()
    expect(svg.style.filter).toBe('')

    rerender(<PrismWhaleEmblem logoInk="foreground" accentTone="mono" />)
    const svgMono = container.querySelector<SVGSVGElement>('[data-ag-prism-whale-emblem]')!
    expect(svgMono.getAttribute('data-logo-ink')).toBe('foreground')
    expect(svgMono.querySelector('defs')).toBeNull()
    expect(svgMono.style.filter).toBe('grayscale(1)')
    expect(svgMono.querySelector('path')?.getAttribute('fill')).toBe('currentColor')
  })

  it('delegates PrismBrandMark to FishLogo when disabled and PrismWhaleEmblem when enabled', () => {
    const handle = createPrismStore()
    const instance = handle.create()
    instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    const useStore = (<T,>(selector: (s: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      selector(instance.store.getSnapshot())) as never

    const runtime = {
      useSessions: (() => undefined) as never,
      useWorkspaces: (() => undefined) as never,
      useStore,
      actions: instance.actions as never,
      size: 24,
      className: 'mark-cls',
    }

    const { container, rerender } = render(<PrismBrandMark {...runtime} />)
    expect(container.querySelector('[data-ag-prism-whale-emblem]')).not.toBeNull()
    const seat = container.querySelector<HTMLElement>('[data-prism-brand-seat]')!
    expect(seat.style.width).toBe('24px')
    expect(parseFloat(seat.style.height)).toBeCloseTo(24 * 17.04 / 23.16)

    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 1)
    rerender(<PrismBrandMark {...runtime} />)
    expect(container.querySelector('[data-ag-prism-whale-emblem]')).toBeNull()
    expect(container.querySelector('[data-prism-brand-seat]')).toBeNull()
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 23.16 17.04')
  })

  it('shadows priority-0 official brand registrations cleanly at priority -10', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    const slots = ctx.get('slots') as SlotRegistry
    const store = createPrismStore()

    slots.register(
      {
        name: 'root',
        children: {
          'sidebar.brand.mark': { kind: 'single', scope: 'root' },
          'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
        },
      } as never,
      () => null,
    )

    const FakeOfficial = () => null
    slots.register({ name: 'sidebar.brand.mark' } as never, FakeOfficial as never)
    slots.register({ name: 'conversation.hero.brand.mark' } as never, FakeOfficial as never)

    expect(() => {
      slots.register({ name: 'sidebar.brand.mark', priority: -10, store } as never, PrismBrandMark as never)
      slots.register({ name: 'conversation.hero.brand.mark', priority: -10, store } as never, PrismBrandMark as never)
    }).not.toThrow()

    expect(slots.entries('sidebar.brand.mark')[0]?.options.priority).toBe(-10)
    expect(slots.entries('conversation.hero.brand.mark')[0]?.options.priority).toBe(-10)
  })
})
