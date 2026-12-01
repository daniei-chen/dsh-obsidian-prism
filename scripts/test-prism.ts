/** Run Prism and native integration tests with isolated fixtures outside the Git checkout and protected OS paths. */
import { existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const temp = resolve(process.env['PRISM_TEST_TMP'] ?? join(root, '..', '.dsh-prism-test-temp'))
for (let parent = temp; ; parent = dirname(parent)) {
  if (existsSync(join(parent, '.git'))) {
    throw new Error('PRISM_TEST_TMP must be outside a Git working tree so non-repository fixtures stay isolated')
  }
  if (dirname(parent) === parent) break
}
mkdirSync(temp, { recursive: true })
const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const requested = process.argv.slice(2)
const paths = requested.length === 0
  ? [
    'packages/client/ui-prism',
    'packages/client/modules',
    'packages/client/hmr',
    'packages/client/ui-model-selection',
    'packages/client/ui-conversation/tests/input-bar.client.spec.tsx',
    'packages/client/ui-conversation/tests/skeleton.client.spec.tsx',
    'packages/client/ui-conversation/tests/speech-input.client.spec.tsx',
    'packages/client/ui-primitives/tests/atoms.client.spec.tsx',
    'packages/client/ui-primitives/tests/modal-keyboard.client.spec.tsx',
    'packages/client/ui-primitives/tests/json-tree.client.spec.tsx',
    'packages/client/ui-workspace/tests/workspace-picker.client.spec.tsx',
    'packages/client/ui-settings-general/tests/settings-root.client.spec.tsx',
    'packages/client/ui-settings-general/tests/components.client.spec.tsx',
    'scripts/client-bundle-deferred.client.spec.ts',
    'scripts/client-bundle-purity.spec.ts',
    'scripts/client-bundle-css.spec.ts',
    'scripts/client-build-environment.client.spec.ts',
  ]
  : requested
const result = spawnSync(process.execPath, [vitest, 'run', ...paths, '--maxWorkers=4'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp,
  },
})
if (result.error !== undefined) throw result.error
process.exitCode = result.status ?? 1
