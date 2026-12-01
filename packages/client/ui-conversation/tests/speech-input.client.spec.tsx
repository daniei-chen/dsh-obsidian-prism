// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { SpeechInputButton } from '../src/client/skeleton/SpeechInputButton.tsx'
import { zh } from '../src/client/locales.ts'

class FakeRecognition {
  static instances: FakeRecognition[] = []
  lang = ''
  continuous = false
  interimResults = false
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onresult: ((event: { resultIndex: number; results: { isFinal: boolean; 0: { transcript: string } }[] }) => void) | null = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()
  constructor() { FakeRecognition.instances.push(this) }
}

beforeEach(() => {
  FakeRecognition.instances = []
  vi.stubGlobal('SpeechRecognition', FakeRecognition)
  vi.stubGlobal('webkitSpeechRecognition', undefined)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function setup(disabled = false) {
  const onTranscript = vi.fn()
  const onError = vi.fn()
  const props = { disabled, onTranscript, onError, t: makeTranslate(zh) }
  const view = render(<SpeechInputButton {...props} />)
  return { view, props, onTranscript, onError }
}

describe('explicit voice dictation', () => {
  it('requests recognition only after a click and commits final phrases together', () => {
    const { view, onTranscript } = setup()
    expect(FakeRecognition.instances).toHaveLength(0)
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    const recognition = FakeRecognition.instances[0]!
    expect(recognition.start).toHaveBeenCalledOnce()
    expect(recognition.continuous).toBe(true)
    act(() => { recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: '临时转写' } }] }) })
    expect(onTranscript).not.toHaveBeenCalled()
    expect(view.getByRole('status').textContent).toBe('临时转写')
    act(() => { recognition.onresult?.({ resultIndex: 0, results: [
      { isFinal: true, 0: { transcript: '第一句。' } },
      { isFinal: true, 0: { transcript: '第二句。' } },
    ] }) })
    expect(onTranscript).toHaveBeenCalledExactlyOnceWith('第一句。第二句。')
    fireEvent.click(view.getByRole('button', { name: '停止语音输入' }))
    expect(recognition.stop).toHaveBeenCalledOnce()
    act(() => { recognition.onend?.() })
    expect(view.getByRole('button', { name: '语音输入' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('cancels recognition and detaches late callbacks when the session unmounts', () => {
    const { view, onTranscript } = setup()
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    const recognition = FakeRecognition.instances[0]!
    const lateResult = recognition.onresult
    view.unmount()
    expect(recognition.abort).toHaveBeenCalledOnce()
    expect(recognition.onresult).toBeNull()
    act(() => { lateResult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: '迟到结果' } }] }) })
    expect(onTranscript).not.toHaveBeenCalled()
  })

  it('revokes capture when sending locks the composer', () => {
    const { view, props } = setup()
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    const recognition = FakeRecognition.instances[0]!
    view.rerender(<SpeechInputButton {...props} disabled />)
    expect(recognition.abort).toHaveBeenCalledOnce()
    expect((view.getByRole('button', { name: '语音输入' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('explains unsupported browsers without requesting microphone access', () => {
    vi.stubGlobal('SpeechRecognition', undefined)
    const { view, onError } = setup()
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    expect(onError).toHaveBeenCalledWith(zh['speech.unsupported'])
    expect(FakeRecognition.instances).toHaveLength(0)
  })

  it('announces denied microphone access and allows retry after recognition ends', () => {
    const { view, onError } = setup()
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    const recognition = FakeRecognition.instances[0]!
    act(() => { recognition.onerror?.({ error: 'not-allowed' }); recognition.onend?.() })
    expect(onError).toHaveBeenCalledWith(zh['speech.denied'])
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    expect(FakeRecognition.instances).toHaveLength(2)
  })

  it.each(['no-speech', 'network'])('reports %s without changing the draft', (error) => {
    const { view, onError, onTranscript } = setup()
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    act(() => { FakeRecognition.instances[0]!.onerror?.({ error }) })
    expect(onError).toHaveBeenCalledWith(zh[error === 'no-speech' ? 'speech.empty' : 'speech.failed'])
    expect(onTranscript).not.toHaveBeenCalled()
  })

  it.each(['construct', 'start'])('handles a browser that refuses recognition during %s', (phase) => {
    class UnavailableRecognition extends FakeRecognition {
      constructor() {
        super()
        if (phase === 'construct') throw new Error('Unavailable')
        this.start.mockImplementation(() => { throw new Error('Unavailable') })
      }
    }
    vi.stubGlobal('SpeechRecognition', UnavailableRecognition)
    const { view, onError, onTranscript } = setup()
    fireEvent.click(view.getByRole('button', { name: '语音输入' }))
    expect(onError).toHaveBeenCalledWith(zh['speech.failed'])
    expect(view.getByRole('button', { name: '语音输入' }).getAttribute('aria-pressed')).toBe('false')
    expect(onTranscript).not.toHaveBeenCalled()
  })
})
