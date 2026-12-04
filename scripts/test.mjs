/** Keep filesystem fixtures outside the repository and protected OS directories. */
import { existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const temp = resolve(process.env.PRISM_TEST_TMP ?? join(dirname(root), '.dsh-prism-test-temp'))
for (let parent = temp; ; parent = dirname(parent)) {
  if (existsSync(join(parent, '.git'))) throw new Error('PRISM_TEST_TMP must be outside a Git checkout')
  if (dirname(parent) === parent) break
}
mkdirSync(temp, { recursive: true })
const require = createRequire(import.meta.url)
const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs')
const child = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
})
if (child.error) throw child.error
process.exitCode = child.status ?? 1
