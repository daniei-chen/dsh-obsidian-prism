/** Serialize settings/effort/sidebar checks on one hidden native Host. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const groups = [
  ['tests/native-settings-compat.mjs', 'settings-compat.json'],
  ['tests/native-effort-settings.mjs', 'effort-settings.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
]
const evidence = {}, checks = [], errors = []
for (const [runner, receipt] of groups) {
  const name = receipt.slice(0, -5), directory = join(output, name)
  await mkdir(directory)
  const child = spawn(process.execPath, [runner], {
    env: { ...process.env, PRISM_PROBE_OUTPUT: directory }, windowsHide: true, stdio: 'inherit',
  })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  const result = await readFile(join(directory, receipt), 'utf8').then(JSON.parse)
    .catch(error => ({ checks: [], errors: [`Missing ${receipt}: ${error.message}`] }))
  evidence[name] = result
  checks.push(...result.checks); errors.push(...result.errors)
  if (code !== 0) errors.push(`${runner}: exit ${code}`)
  await writeFile(join(output, 'compat-followup.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
  assert.equal(code, 0, `${runner} failed; inspect its receipt before rerunning`)
  assert.deepEqual(errors, [])
}
