// SPDX-License-Identifier: GPL-3.0-only
// Upstream behavior: RMvdesi / Obsidian Prism. Shared suggester contract review, 2026-12-17.
import { describe, expect, it } from 'vitest'
import {
  createSuggesterRequestId,
  normalizeSuggesterModelId,
  normalizeSuggesterProfileId,
  normalizeSuggesterRequestId,
  normalizeSuggesterTtlMinutes,
  readSuggesterRuntimeConfig,
  sanitizeSuggesterConfig,
  SUGGESTER_MODEL_ID_MAX_LENGTH,
  SUGGESTER_PROFILE_ID_MAX_LENGTH,
  SUGGESTER_REQUEST_ID_MAX_LENGTH,
  SUGGESTER_TTL_LIMITS,
} from '../src/theme/shared/suggester-contract.ts'

describe('shared prompt suggester contract', () => {
  it('bounds TTL values and falls back safely for malformed input', () => {
    expect(normalizeSuggesterTtlMinutes(undefined)).toBe(SUGGESTER_TTL_LIMITS.defaultMinutes)
    expect(normalizeSuggesterTtlMinutes('not-a-number')).toBe(SUGGESTER_TTL_LIMITS.defaultMinutes)
    expect(normalizeSuggesterTtlMinutes(0)).toBe(SUGGESTER_TTL_LIMITS.minMinutes)
    expect(normalizeSuggesterTtlMinutes(999)).toBe(SUGGESTER_TTL_LIMITS.maxMinutes)
    expect(normalizeSuggesterTtlMinutes(42.6)).toBe(43)
    expect(normalizeSuggesterTtlMinutes(undefined, 37)).toBe(37)
  })

  it('bounds native profile/model identifiers and allocates non-secret request IDs', () => {
    expect(normalizeSuggesterProfileId('  profile  ')).toBe('profile')
    expect(normalizeSuggesterProfileId('p'.repeat(SUGGESTER_PROFILE_ID_MAX_LENGTH + 20)))
      .toHaveLength(SUGGESTER_PROFILE_ID_MAX_LENGTH)
    expect(normalizeSuggesterModelId('  model  ')).toBe('model')
    expect(normalizeSuggesterModelId('m'.repeat(SUGGESTER_MODEL_ID_MAX_LENGTH + 20)))
      .toHaveLength(SUGGESTER_MODEL_ID_MAX_LENGTH)
    expect(normalizeSuggesterRequestId('  request  ')).toBe('request')
    expect(normalizeSuggesterRequestId('r'.repeat(SUGGESTER_REQUEST_ID_MAX_LENGTH + 20)))
      .toHaveLength(SUGGESTER_REQUEST_ID_MAX_LENGTH)
    expect(normalizeSuggesterRequestId('   ')).toBeUndefined()

    const ids = Array.from({ length: 64 }, () => createSuggesterRequestId())
    expect(new Set(ids)).toHaveLength(ids.length)
    for (const id of ids) expect(id).toMatch(/^sg_[a-z0-9]+_[a-z0-9]+$/)
  })

  it('reads both current flat Host state and the upstream config envelope', () => {
    expect(readSuggesterRuntimeConfig({ ok: true, enabled: true, ttlMinutes: 30 }))
      .toEqual({ enabled: true, ttlMinutes: 30 })
    expect(readSuggesterRuntimeConfig({ ok: true, config: { enabled: false, ttlMinutes: 0 } }))
      .toEqual({ enabled: false, ttlMinutes: SUGGESTER_TTL_LIMITS.minMinutes })
    expect(readSuggesterRuntimeConfig({ enabled: 'yes', ttlMinutes: '30' })).toEqual({})
    expect(readSuggesterRuntimeConfig({ ok: false, enabled: true, ttlMinutes: 30 })).toEqual({})
  })

  it('sanitizes persisted settings without inventing native profiles or model choices', () => {
    const models = JSON.parse('{"__proto__":"bad","constructor":"bad","prototype":"bad"," ok ":"  model  ","blank":"   "}')
    const sanitized = sanitizeSuggesterConfig({
      enabled: true,
      ttlMinutes: '45.4',
      profileId: `  ${'p'.repeat(SUGGESTER_PROFILE_ID_MAX_LENGTH + 5)}  `,
      pausedNeedsProfile: true,
      modelsByProfile: models,
    })
    expect(sanitized).toEqual({
      version: 1,
      enabled: true,
      ttlMinutes: 45,
      activeProfileId: `${'p'.repeat(SUGGESTER_PROFILE_ID_MAX_LENGTH)}`,
      pausedNeedsProfile: true,
      modelsByProfile: { ok: 'model' },
    })
    expect(sanitizeSuggesterConfig({ enabled: 'true', ttlMinutes: 'bad' })).toEqual({
      version: 1,
      enabled: false,
      ttlMinutes: SUGGESTER_TTL_LIMITS.defaultMinutes,
      activeProfileId: '',
      modelsByProfile: {},
    })
  })
})
