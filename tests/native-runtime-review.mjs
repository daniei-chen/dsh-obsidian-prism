/** Sequential runtime acceptance sharing one hidden, isolated native Host. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const checks = [], errors = [], evidence = {}
// A completed settings receipt can be kept separately when only later suites
// need another run against the same verified installed bytes.
const remainingOnly = process.env.PRISM_RUNTIME_REMAINING_ONLY === '1'
for (const [runner, receipt] of [
  ['tests/native-settings.mjs', 'native-settings.json'],
  ['tests/native-controls.mjs', 'native-controls.json'],
  ['tests/native-power.mjs', 'native-power.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
]) {
  if (remainingOnly && receipt === 'native-settings.json') continue
  const child = spawn(process.execPath, [runner], { env: process.env, windowsHide: true, stdio: 'inherit' })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  assert.equal(code, 0, runner)
  const result = JSON.parse(await readFile(join(output, receipt), 'utf8'))
  assert.deepEqual(result.errors, [], runner)
  checks.push(...result.checks); errors.push(...result.errors)
  evidence[receipt.replace('.json', '')] = result.evidence ?? { checks: result.checks }
}
await writeFile(join(output, 'runtime-review.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
