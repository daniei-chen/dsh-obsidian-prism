// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TelemetrySettings } from '../src/theme/client/ui/TelemetrySettings.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { PRISM_LOCALE_CODES } from '../src/theme/shared/i18n.ts'
import { minimumMetricHint } from '../src/theme/client/ui/telemetry-settings-copy.ts'

afterEach(cleanup)

function choice(key: string) {
  return document.querySelector<HTMLInputElement>(`[data-prism-metric-choice="${key}"]`)!
}

describe('telemetry metric selection', () => {
  it.each(PRISM_LOCALE_CODES)('protects the last visible metric and announces the warning in %s', locale => {
    const save = vi.fn()
    render(<TelemetrySettings settings={{ ...DEFAULT_PRISM_SETTINGS, telemetryMetrics: 'five,week,context' }}
      locale={locale} nativeHost setField={save} />)
    const last = choice('context')
    last.focus()
    fireEvent.click(last)
    expect(last.checked).toBe(true)
    expect(document.activeElement).toBe(last)
    expect(screen.getByRole('alert').textContent).toBe(minimumMetricHint[locale])
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(choice('speed'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(save).toHaveBeenCalledExactlyOnceWith('telemetryMetrics', 'five,week,context,speed')
  })

  it.each(['auto,speed', 'speed'])('rejects deselection from %s and permits reset', telemetryMetrics => {
    const save = vi.fn()
    render(<TelemetrySettings settings={{ ...DEFAULT_PRISM_SETTINGS, telemetryMetrics }}
      locale="en" nativeHost setField={save} />)
    fireEvent.click(choice('speed'))
    expect(screen.getByRole('alert').textContent).toBe('Keep at least 1 visible metric')
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button'))
    expect(save).toHaveBeenCalledExactlyOnceWith('telemetryMetrics', '')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('preserves imported quota-only selections and counts quota when the host exposes it', () => {
    const save = vi.fn()
    const view = (telemetryMetrics: string, nativeHost: boolean) => <TelemetrySettings
      settings={{ ...DEFAULT_PRISM_SETTINGS, telemetryMetrics }} locale="en" nativeHost={nativeHost} setField={save} />
    const { rerender } = render(view('auto', true))
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(choice('cache'))
    expect(save).toHaveBeenCalledWith('telemetryMetrics', 'auto,cache')
    rerender(view('auto,cache', true))
    fireEvent.click(choice('cache'))
    expect(save).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toBeTruthy()
    rerender(view('auto,cache', false))
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(choice('cache'))
    expect(save).toHaveBeenLastCalledWith('telemetryMetrics', 'auto')
    rerender(view('auto', false))
    fireEvent.click(choice('auto'))
    expect(choice('auto').checked).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
  })
})
