// SPDX-License-Identifier: GPL-3.0-only
/** Pulse speed rows adapted from RMvdesi/obsidian-prism beta.10,
 * vendor/pulse-dashboard/telemetry-speed-card.js. The bounded window uses
 * the existing native rate classifier (AG Pulse contributors, MIT). */
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { classifyNativeRateSamples, type DeriveTelemetryInput, type NativeRateSample } from './telemetry-core.ts'

/** The two speed-specific labels absent from the shared card dictionary. */
export const TELEMETRY_SPEED_LABELS: Record<PrismLocaleCode, { window: string; session: string }> = {
  'zh-CN': { window: '5 步滑窗速率', session: '全程速率' },
  'zh-TW': { window: '5 步滑窗速率', session: '全程速率' },
  en: { window: '5-Step Window', session: 'Session TPS' },
  ja: { window: '5ステップ速度', session: 'セッション平均' },
  ko: { window: '5단계 이동 속도', session: '세션 평균 속도' },
  es: { window: 'Ventana 5 pasos', session: 'TPS sesión' },
  fr: { window: 'Fenêtre 5 étapes', session: 'Débit session' },
  de: { window: '5-Schritt-Rate', session: 'Sitzungsrate' },
  tr: { window: '5 Adım Hızı', session: 'Oturum Hızı' },
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Only needed while the independent speed card is open. The bar's derived
 * `tps` may fall back to a single step, and `latestTps` to a session mean.
 * Neither fallback identifies the scope of a labelled detail row. */
export function deriveTelemetrySpeedDetails({ nodes, sessionStats, modelSelection }: Pick<DeriveTelemetryInput, 'nodes' | 'sessionStats' | 'modelSelection'>) {
  const retries = new Set(nodes.flatMap(node => node.kind === 'model-retry' && node.retryState === 'started'
    ? [JSON.stringify([node.turn, node.step])] : []))
  const samples: NativeRateSample[] = []
  const identities = new Map<string, { signature: string; sample: NativeRateSample }>()
  let latest = -1
  for (const node of nodes) {
    if (node.kind !== 'assistant') continue
    const previousLatest = latest
    latest = -1
    const timing = node.timing
    if (!timing || timing.firstTokenTime === null) continue
    const durationSeconds = (timing.completedTime - timing.firstTokenTime) / 1000
    if (!(durationSeconds > 0)) continue
    const usage = node.usage as { outputTokens?: unknown; reasoningTokens?: unknown } | undefined
    const output = usage?.outputTokens, reasoning = usage?.reasoningTokens
    const tokens = count(output) ? output : null
    const initialReasons: ('retry-scope' | 'token-scope')[] = []
    if ((output !== undefined && tokens === null) || (reasoning !== undefined && (!count(reasoning) || (tokens !== null && reasoning > tokens)))) initialReasons.push('token-scope')
    if (retries.has(JSON.stringify([node.turn, node.step]))) initialReasons.push('retry-scope')
    if (tokens === null && !initialReasons.length) continue
    const provider = node.providerMetadata?.provider ?? node.requestConfig?.provider
    const model = node.providerMetadata?.model ?? node.requestConfig?.model
    const signature = JSON.stringify([
      output === undefined ? null : typeof output === 'number' && Number.isFinite(output) ? output : 'invalid',
      reasoning === undefined ? null : typeof reasoning === 'number' && Number.isFinite(reasoning) ? reasoning : 'invalid',
      durationSeconds,
      timing.stepStartTime === null ? null : Math.max(0, timing.firstTokenTime - timing.stepStartTime),
      provider ?? null, model ?? null,
    ])
    if (node.identity !== undefined) {
      const previous = identities.get(node.identity)
      if (previous !== undefined) {
        if (previous.signature !== signature && previous.sample.initialReasons !== undefined
          && !previous.sample.initialReasons.includes('duplicate-scope')) {
          ;(previous.sample.initialReasons as ('token-scope' | 'duplicate-scope' | 'retry-scope')[]).push('duplicate-scope')
        }
        latest = previousLatest
        continue
      }
    }
    latest = samples.length
    const sample: NativeRateSample = {
      durationSeconds, tokens, initialReasons,
      tps: tokens === null ? null : tokens / durationSeconds,
      ttftSeconds: timing.stepStartTime === null ? null : Math.max(0, timing.firstTokenTime - timing.stepStartTime) / 1000,
      profile: provider && model ? JSON.stringify([provider, model]) : null,
      toolOnly: !!node.blocks?.some(block => block.kind === 'tool-call')
        && !node.blocks.some(block => block.kind === 'text' && typeof block.text === 'string' && block.text.trim() !== ''),
    }
    samples.push(sample)
    if (node.identity !== undefined) identities.set(node.identity, { signature, sample })
  }

  // Classify before truncation so older sustained samples still warm the
  // model-specific MAD guard and rejected steps never enter the window.
  const quality = classifyNativeRateSamples(samples)
  const accepted = samples.filter((sample, index) => !quality[index]!.reasons.length && sample.tps !== null && sample.tps > 0)
  const active = modelSelection?.lastUsed
  const profile = active ? JSON.stringify([active.provider, active.model]) : samples.at(-1)?.profile
  const sameModel = accepted.filter(sample => !profile || !sample.profile || sample.profile === profile)
  const candidates = sameModel.length ? sameModel : accepted
  const representative = candidates.filter(sample => sample.tokens! >= 25)
  const window = (representative.length ? representative : candidates).slice(-5)
  const seconds = window.reduce((sum, sample) => sum + sample.durationSeconds, 0)
  const tokens = window.reduce((sum, sample) => sum + sample.tokens!, 0)
  const clean = quality.every(sample => !sample.reasons.length)
  return {
    latestTps: latest >= 0 && !quality[latest]!.reasons.length ? samples[latest]!.tps : null,
    windowTps: seconds > 0 && count(tokens) ? tokens / seconds : null,
    sessionTps: clean && sessionStats && count(sessionStats.decodeTokens) && sessionStats.decodeTokens > 0
      && Number.isFinite(sessionStats.decodeMs) && sessionStats.decodeMs > 0
      ? sessionStats.decodeTokens / (sessionStats.decodeMs / 1000) : null,
  }
}
