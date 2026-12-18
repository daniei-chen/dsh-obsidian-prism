/** Own an isolated native Host for the real browser/sidebar acceptance. No external provider. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

const boundary = await realpath(resolve('.artifacts'))
function within(parent, target) {
  const suffix = relative(parent, target)
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`)
}
function confined(value) {
  const path = resolve(value), suffix = relative(boundary, path)
  assert.ok(suffix && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`), 'Use a stopped synthetic profile/output strictly under .artifacts')
  return path
}
assert.ok(process.env.PRISM_BROWSER_TEST_HOME, 'Set PRISM_BROWSER_TEST_HOME; never use the daily application')
const home = await realpath(confined(process.env.PRISM_BROWSER_TEST_HOME)); confined(home)
const output = confined(process.env.PRISM_BROWSER_OUTPUT ?? '.artifacts/native-browser-isolated')
const suite = {
  '--settings-search': ['tests/native-settings-search.mjs', 'settings-search.json'],
  '--motion-foundation': ['tests/native-motion-foundation.mjs', 'motion-foundation.json'],
  '--horizon': ['tests/native-horizon.mjs', 'horizon.json'],
  '--settings-readiness': ['tests/native-settings-readiness.mjs', 'settings-readiness.json'],
  '--sidebar-followup': ['tests/native-port-followup.mjs', 'port-followup.json', '--sidebar-only'],
  '--compat-followup': ['tests/native-compat-followup.mjs', 'compat-followup.json'],
  '--settings-compat': ['tests/native-settings-compat.mjs', 'settings-compat.json'],
  '--suggester-settings': ['tests/native-suggester-settings.mjs', 'suggester-settings.json'],
  '--partitions': ['tests/native-partitions.mjs', 'native-partitions.json'],
  '--custom-css': ['tests/native-custom-css.mjs', 'native-custom-css.json'],
  '--typography': ['tests/native-typography.mjs', 'native-typography.json'],
  '--runtime-adaptation': ['tests/native-runtime-adaptation.mjs', 'native-runtime-adaptation.json'],
  '--studio-runtime-followup': ['tests/native-port-followup.mjs', 'port-followup.json', '--studio-runtime'],
  '--home-studio-followup': ['tests/native-home-studio-followup.mjs', 'home-studio-followup.json'],
  '--periodic-followup': ['tests/native-periodic-followup.mjs', 'periodic-followup.json'],
  '--port-followup': ['tests/native-port-followup.mjs', 'port-followup.json'],
  '--workbench-code': ['tests/native-workbench-code.mjs', 'workbench-code.json'],
  '--foundation-review': ['tests/native-foundation-review.mjs', 'foundation-review.json'],
  '--runtime-review': ['tests/native-runtime-review.mjs', 'runtime-review.json'],
  '--theme-followup': ['tests/native-theme-followup.mjs', 'theme-followup.json'],
  '--theme-tokens': ['tests/native-theme-tokens.mjs', 'theme-tokens.json'],
  '--model-trigger': ['tests/native-model-trigger.mjs', 'model-trigger.json'],
  '--next-version': ['tests/native-next-version.mjs', 'next-version.json'],
  '--live-dna': ['tests/native-wallpaper-live-dna.mjs', 'live-dna.json'],
  '--effort-settings': ['tests/native-effort-settings.mjs', 'effort-settings.json'],
  '--ripple-workers': ['tests/native-ripple-workers.mjs', 'ripple-workers.json'],
  '--mascot-queue': ['tests/native-mascot-queue.mjs', 'mascot-queue.json'],
  '--telemetry-preferences': ['tests/native-telemetry-preferences.mjs', 'telemetry-preferences.json'],
  '--update-check': ['tests/native-update-check.mjs', 'update-check.json'],
  '--config-reset': ['tests/native-config-reset.mjs', 'config-reset.json'],
  '--v011-regressions': ['tests/native-v011-regressions.mjs', 'v011-regressions.json'],
}[process.argv[2] ?? ''] ?? ['tests/native-browser.mjs', 'browser-smoke.json']
const [runner, receipt, ...runnerArgs] = suite
const isolatedEnv = { ...process.env }
for (const key of Object.keys(isolatedEnv)) {
  if (/^PRISM_(?:WALLPAPER_(?:ENGINE|SCENE_BRIDGE|FFMPEG)|ALLOW_VISIBLE_SCENE_TEST)/i.test(key)) delete isolatedEnv[key]
}
await mkdir(output, { recursive: true }); confined(await realpath(output))
assert.ok(!within(home, output) && !within(output, home), 'Keep output and the test profile separate')
const patchPath = join(home, 'profiles/web/cordis.patch.yml')
const original = await readFile(patchPath)
const patch = original.toString('utf8')
const providers = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)].map(match => new URL(match[1]))
assert.ok(providers.length && providers.every(url => url.origin === 'http://127.0.0.1:5192'), 'Only the synthetic loopback provider is allowed')
assert.match(patch, /id: ui-sidebar-browser[\s\S]*?disabled: false/, 'Enable the shipped native browser in this test fixture')
const requestedLinkOpening = process.env.PRISM_BROWSER_LINK_OPENING
if (requestedLinkOpening !== undefined) {
  assert.ok(['sidebar', 'new-tab'].includes(requestedLinkOpening), 'PRISM_BROWSER_LINK_OPENING must be sidebar or new-tab')
  const linkPreference = /(- id: ui-chat[\s\S]*?\n\s+linkOpening:\s*)(?:sidebar|new-tab)/
  assert.match(patch, linkPreference, 'The isolated profile must expose ui-chat.linkOpening')
  await writeFile(patchPath, patch.replace(linkPreference, `$1${requestedLinkOpening}`))
}
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const installed = join(home, 'profiles/web/node_modules', manifest.name)
const installedFiles = []
for (const file of (await readdir('lib')).filter(file => file.endsWith('.js')).sort()) {
  const built = await readFile(join('lib', file)), actual = await readFile(join(installed, 'lib', file))
  assert.ok(actual.equals(built), `Install the current build: ${file}`)
  installedFiles.push({ file: `lib/${file}`, bytes: actual.length, sha256: createHash('sha256').update(actual).digest('hex') })
}
assert.ok(installedFiles.length > 2, 'Build and install the complete plugin first')

const port = 5193
const probe = createServer()
try {
  await new Promise((resolveProbe, reject) => { probe.once('error', reject); probe.listen({ host: '127.0.0.1', port, exclusive: true }, resolveProbe) })
} finally {
  if (probe.listening) await new Promise((resolveProbe, reject) => probe.close(error => error ? reject(error) : resolveProbe()))
}
let host, hostClosed, startupTimer, logs = ''
const sanitize = text => String(text).replace(/([?&]token=)[^&\s"'<>]+/g, '$1[redacted]')
try {
  host = spawn(process.env.PRISM_DESKTOP_EXECUTABLE ?? 'D:/应用/DeepSeek harness/DeepSeek Harness.exe', [
    '--expose-internals', process.env.PRISM_DESKTOP_CLI ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
    'web', '--no-open', '--port', String(port),
  ], { env: { ...isolatedEnv, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  hostClosed = new Promise(resolveClosed => host.once('close', (code, signal) => resolveClosed({ code, signal })))
  const url = await new Promise((resolveHost, reject) => {
    let boot = ''
    startupTimer = setTimeout(() => reject(new Error('Isolated browser Host startup timed out')), 30_000)
    const receive = chunk => {
      const text = chunk.toString(); logs = (logs + text).slice(-2 * 1024 * 1024); boot += text
      const match = boot.match(/http:\/\/127\.0\.0\.1:5193\/[^\s\x1b]+/)
      if (match) { clearTimeout(startupTimer); resolveHost(match[0]) }
    }
    host.stdout.on('data', receive); host.stderr.on('data', receive)
    host.once('error', reject)
    host.once('exit', code => reject(new Error(`Isolated browser Host exited before ready (${code})`)))
  })
  const child = spawn(process.execPath, [runner, ...runnerArgs], {
    env: { ...isolatedEnv, PRISM_PROBE_URL: url, PRISM_PROBE_OUTPUT: output, PRISM_CONTENT_HOME: home,
      ...(requestedLinkOpening === undefined ? {} : { PRISM_EXPECT_LINK_OPENING: requestedLinkOpening }) },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', chunk => process.stdout.write(sanitize(chunk.toString())))
  child.stderr.on('data', chunk => process.stderr.write(sanitize(chunk.toString())))
  const code = await new Promise((resolveChild, reject) => { child.once('error', reject); child.once('close', resolveChild) })
  assert.equal(code, 0, 'Native acceptance failed; inspect the isolated output')
  const result = JSON.parse(await readFile(join(output, receipt), 'utf8'))
  await writeFile(join(output, 'result.json'), JSON.stringify({ ...result, installedFiles }, null, 2))
} finally {
  clearTimeout(startupTimer)
  if (host) {
    if (host.exitCode === null && host.signalCode === null) host.kill()
    await hostClosed
  }
  await writeFile(patchPath, original)
  await writeFile(join(output, 'host.log'), sanitize(logs))
}
