/** Reuse one hidden Host for the new boundaries, native telemetry and sidebar acceptance. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const suites = [
  ['tests/omni-sandbox.browser.mjs', 'omni-security.json'],
  ['tests/native-telemetry-preferences.mjs', 'telemetry-preferences.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
  ['tests/native-config-protection.mjs', 'config-protection.json'],
]
const checks = [], errors = [], evidence = {}
for (const [runner, receipt] of suites) {
  const process = spawn(globalThis.process.execPath, [runner], { env: globalThis.process.env, windowsHide: true, stdio: 'inherit' })
  const code = await new Promise((resolve, reject) => { process.once('error', reject); process.once('close', resolve) })
  assert.equal(code, 0, `${runner} failed`)
  const result = JSON.parse(await readFile(join(output, receipt), 'utf8'))
  checks.push(...result.checks); errors.push(...result.errors)
  evidence[receipt.replace('.json', '')] = result.evidence
}
await writeFile(join(output, 'next-version.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
