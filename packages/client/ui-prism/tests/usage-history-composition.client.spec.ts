/** Production log pagination and projection progress through the real Loader composition. */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('preserves paginated history and matches native usage after same-turn calls, failures and retry settlement', () => {
  const result = spawnSync(process.execPath, [
    '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/usage-history.mjs', import.meta.url)),
  ], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, TSX_DISABLE_CACHE: '1' } })
  expect(result.error, result.stderr).toBeUndefined()
  expect(result.signal, result.stderr).toBeNull()
  expect(result.status, result.stderr).toBe(0)
  expect(JSON.parse(result.stdout.trim())).toEqual({
    turns: 101, initialTokens: 11110, latestTokens: 11220, calls: 102,
    cacheHitRate: 0.4, pageRequests: 6, promptTimestampUnchanged: true,
    failedTokens: 11230, settledTokens: 11250, settledCalls: 104, nativeTokens: 11250,
  })
}, 25_000)
