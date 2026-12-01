/** Real Host owner disposal/re-registration and production browser settings feedback. */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

describe('native registration identity through Host API, Mirror, Scope and Prism', () => {
  it.each(['native', 'prism', 'retired-native', 'aba-native', 'aba-prism'])(
    '%s rejects cross-registration feedback or writes without retaining a revision ceiling', (kind) => {
      const result = spawnSync(process.execPath, [
        '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/settings-registration.mjs', import.meta.url)), kind,
      ], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, TSX_DISABLE_CACHE: '1' } })
      expect(result.error, result.stderr).toBeUndefined()
      expect(result.signal, result.stderr).toBeNull()
      expect(result.status, result.stderr).toBe(0)
      const report = JSON.parse(result.stdout.trim()) as { kind: string; oldAckIgnored?: boolean; oldRegistrationRejected?: boolean }
      expect(report.kind).toBe(kind)
      expect(report.oldAckIgnored === true || report.oldRegistrationRejected === true).toBe(true)
    }, 25_000,
  )
})
