/** Sequential theme acceptance sharing one background Host. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const checks = [], errors = [], evidence = {}
for (const [file, receipt] of [['tests/native-settings-search.mjs', 'settings-search.json'], ['tests/native-browser.mjs', 'browser-smoke.json']]) {
  const child = spawn(process.execPath, [file], { env: process.env, windowsHide: true, stdio: 'inherit' })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  assert.equal(code, 0, file)
  const result = JSON.parse(await readFile(join(output, receipt), 'utf8'))
  checks.push(...result.checks); errors.push(...result.errors); evidence[receipt.replace('.json', '')] = result.evidence
}
await writeFile(join(output, 'theme-followup.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
