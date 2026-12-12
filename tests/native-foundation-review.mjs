/** Reuse one hidden Host for installed theme/input and native-resource checks. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const output = process.env.PRISM_PROBE_OUTPUT
assert.ok(output)
const checks = [], errors = [], evidence = {}
let provider
async function run(runner, receipt) {
  const child = spawn(process.execPath, [runner], { env: process.env, windowsHide: true, stdio: 'inherit' })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  assert.equal(code, 0, runner)
  const result = JSON.parse(await readFile(join(output, receipt), 'utf8'))
  assert.deepEqual(result.errors, [], runner)
  checks.push(...result.checks)
  evidence[receipt.replace('.json', '')] = result.evidence
}
for (const [runner, receipt] of (process.env.PRISM_FOUNDATION_STREAM_ONLY === '1' ? [] : [
  ['tests/native-motion-foundation.mjs', 'motion-foundation.json'],
  ['tests/native-runtime-adaptation.mjs', 'native-runtime-adaptation.json'],
  ['tests/native-browser.mjs', 'browser-smoke.json'],
])) {
  await run(runner, receipt)
}
try {
  provider = spawn(process.execPath, ['tests/fixtures/native-messages.mjs'], {
    env: { ...process.env, PRISM_MESSAGES_PORT: '5192' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Local streaming fixture startup timeout')), 10000)
    provider.stdout.on('data', chunk => {
      if (chunk.toString().includes('listening on 5192')) { clearTimeout(timer); resolve() }
    })
    provider.once('error', error => { clearTimeout(timer); reject(error) })
    provider.once('exit', code => { clearTimeout(timer); reject(new Error('Local fixture quit: ' + code)) })
  })
  await run('tests/native-stream-foundation.mjs', 'stream-foundation.json')
} finally {
  if (provider && provider.exitCode === null && provider.signalCode === null) {
    const ended = new Promise(resolve => provider.once('close', resolve))
    provider.kill()
    await ended
  }
}
await writeFile(join(output, 'foundation-review.json'), JSON.stringify({ checks, errors, evidence }, null, 2))
