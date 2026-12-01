import { useEffect, useRef, useState } from 'react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposerBarProps } from '../contract/slots.ts'
import css from './SpeechInputButton.module.css'

interface RecognitionResult {
  readonly isFinal: boolean
  readonly 0: { readonly transcript: string }
}

/** Browser-owned Web Speech API; audio never enters the Harness transport. */
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { readonly error: string }) => void) | null
  onresult: ((event: { readonly resultIndex: number; readonly results: ArrayLike<RecognitionResult> }) => void) | null
  start(): void
  stop(): void
  abort(): void
}

type RecognitionConstructor = new () => Recognition
type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor
  webkitSpeechRecognition?: RecognitionConstructor
}

interface SpeechInputButtonProps {
  readonly disabled: boolean
  readonly t: ComposerBarProps['t']
  readonly onTranscript: (text: string) => void
  readonly onError: (text: string) => void
}

/** Explicit, cancellable dictation: finalized phrases become editable draft text, never sends. */
export function SpeechInputButton({ disabled, t, onTranscript, onError }: SpeechInputButtonProps) {
  const [active, setActive] = useState(false)
  const [interim, setInterim] = useState('')
  const recognition = useRef<Recognition | null>(null)
  const latest = useRef({ onTranscript, onError, t, disabled })
  latest.current = { onTranscript, onError, t, disabled }
  const supported = typeof window !== 'undefined'
    && ((window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition) !== undefined

  useEffect(() => {
    if (!disabled) return
    const current = recognition.current
    recognition.current = null
    if (current !== null) {
      current.onstart = current.onend = current.onerror = current.onresult = null
      current.abort()
    }
    setActive(false)
    setInterim('')
  }, [disabled])

  useEffect(() => () => {
    const current = recognition.current
    recognition.current = null
    if (current === null) return
    current.onstart = current.onend = current.onerror = current.onresult = null
    current.abort()
  }, [])

  const toggle = (): void => {
    if (disabled) return
    if (recognition.current !== null) {
      recognition.current.stop()
      return
    }
    const Constructor = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition
    if (Constructor === undefined) {
      onError(t('speech.unsupported'))
      return
    }
    let current: Recognition
    try {
      current = new Constructor()
    } catch {
      onError(t('speech.failed'))
      return
    }
    recognition.current = current
    current.lang = document.documentElement.lang || navigator.language || 'zh-CN'
    current.continuous = true
    current.interimResults = true
    current.onstart = () => {
      if (recognition.current === current) setActive(true)
    }
    current.onresult = (event) => {
      if (recognition.current !== current || latest.current.disabled) return
      let pending = ''
      let finalized = ''
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index]
        if (result === undefined) continue
        if (result.isFinal) finalized += result[0].transcript
        else pending += result[0].transcript
      }
      if (finalized !== '') latest.current.onTranscript(finalized)
      setInterim(pending)
    }
    current.onerror = (event) => {
      if (recognition.current !== current || event.error === 'aborted') return
      const key = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'speech.denied'
        : event.error === 'no-speech' ? 'speech.empty' : 'speech.failed'
      latest.current.onError(latest.current.t(key))
    }
    current.onend = () => {
      if (recognition.current !== current) return
      recognition.current = null
      setActive(false)
      setInterim('')
    }
    setActive(true)
    try {
      current.start()
    } catch {
      recognition.current = null
      current.onstart = current.onend = current.onerror = current.onresult = null
      setActive(false)
      onError(t('speech.failed'))
    }
  }

  const label = active ? t('speech.stop') : t('speech.start')
  return (
    <div className={css.root}>
      <Tooltip label={supported ? (active ? label : t('speech.hint')) : t('speech.unsupported')} side="top" delayMs={400}>
        <button
          type="button"
          className={css.button}
          data-composer-voice=""
          data-supported={supported ? 'true' : 'false'}
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(event) => { event.preventDefault() }}
          onClick={toggle}
        >
          <span className={css.microphone} aria-hidden="true" />
        </button>
      </Tooltip>
      {active && <span className={css.status} role="status">{interim || t('speech.listening')}</span>}
    </div>
  )
}
