/** One hidden Host, serialized acceptance, no model service or prompt submission. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const cases = process.argv.includes('--sidebar-only') ? [
  ['tests/native-sidebar-flip.mjs', 'sidebar-flip.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
] : process.argv.includes('--studio-runtime') ? [
  ['tests/native-home-studio-followup.mjs', 'home-studio-followup.json'],
  ['tests/native-ripple-workers.mjs', 'ripple-workers.json'],
  ['tests/native-periodic-followup.mjs', 'periodic-followup.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
] : [
  ['tests/native-periodic-followup.mjs', 'periodic-followup.json'],
  ['tests/native-prompt-followup.mjs', 'prompt-followup.json'],
  ['tests/native-sidebar-flip.mjs', 'sidebar-flip.json'],
  ['tests/native-workbench-code.mjs', 'workbench-code.json'],
  ['tests/native-effort-settings.mjs', 'effort-settings.json'],
  ['tests/native-telemetry-preferences.mjs', 'telemetry-preferences.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
]
const evidence = {}, attempts = [], counts = new Map()
let checks = [], errors = []
async function save() {
  checks = Object.values(evidence).flatMap(result => result.checks)
  errors = Object.values(evidence).flatMap(result => result.errors)
  await writeFile(join(output, 'port-followup.json'), JSON.stringify({ checks, errors, evidence, attempts }, null, 2))
}
async function run([runner, receipt]) {
  const name = receipt.replace('.json', ''), attempt = (counts.get(name) ?? 0) + 1
  counts.set(name, attempt)
  const childOutput = join(output, `${name}-attempt-${attempt}`)
  await mkdir(childOutput)
  console.log(`Native group ${name}, attempt ${attempt}`)
  const child = spawn(process.execPath, [runner], { env: { ...process.env, PRISM_PROBE_OUTPUT: childOutput }, windowsHide: true, stdio: 'inherit' })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  const result = await readFile(join(childOutput, receipt), 'utf8').then(JSON.parse).catch(() => null)
  const accepted = code === 0 && result?.checks.length > 0 && result.errors.length === 0
    && (name !== 'home-studio-followup' || result.status === 'passed')
  attempts.push({ name, attempt, code, accepted: Boolean(accepted), directory: `${name}-attempt-${attempt}` })
  evidence[name] = result ?? { checks: [], errors: [`${runner}: exit ${code}, missing receipt`] }
  if (!accepted && !evidence[name].errors.length) evidence[name].errors.push(`${runner}: exit ${code}`)
  await save()
}
for (const entry of cases) await run(entry)
// Optional diagnostic queue reuses this hidden Host while the caller repairs a
// failed test. Each attempt keeps its own receipt; only the final attempt counts.
if (process.env.PRISM_PORT_FOLLOWUP_CONTROL === '1' && errors.length) {
  const deadline = Date.now() + 20 * 60_000
  console.log('Native groups finished; hidden Host is available for explicit diagnostic commands')
  let sequence = 1
  while (Date.now() < deadline && errors.length) {
    const control = join(output, `diagnostic-${sequence}.json`)
    const command = await readFile(control, 'utf8').then(JSON.parse).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!command) { await delay(500); continue }
    sequence++
    for (const name of command.run ?? []) {
      const entry = cases.find(([, receipt]) => receipt === `${name}.json`)
      assert.ok(entry, `Unknown native group: ${name}`)
      await run(entry)
    }
    if (command.finish === true) break
  }
}
await save()
assert.deepEqual(errors, [], 'Inspect each runner receipt; failed suites are never accepted')
