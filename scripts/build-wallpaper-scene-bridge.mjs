/** Build the optional beta.10 Windows scene companion from the pinned GPL source. */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isAbsolute, join, relative, resolve } from 'node:path'

assert.equal(process.platform, 'win32', 'The scene bridge targets Windows x64')
assert.equal(process.arch, 'x64', 'Build the scene bridge on Windows x64')
const root = fileURLToPath(new URL('..', import.meta.url))
const artifacts = await realpath(resolve(root, '.artifacts'))
const ledger = JSON.parse(await readFile(join(root, 'docs/upstream-channels.json'), 'utf8'))
const { commit, fixtureRoot, version } = ledger.upstream
const fixture = await realpath(resolve(root, process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? fixtureRoot))
const projectRoot = 'tools/wgc-scene-bridge'
const git = args => execFileSync('git', ['-C', fixture, ...args])
assert.equal(git(['rev-parse', 'HEAD']).toString().trim(), commit)

const destinationName = process.argv[2] ?? 'wallpaper-scene-bridge'
assert.match(destinationName, /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, 'Use a new directory name under .artifacts')
const output = join(artifacts, destinationName)
await mkdir(output)
const suffix = relative(artifacts, await realpath(output))
assert.ok(suffix && !suffix.startsWith('..') && !isAbsolute(suffix))
const source = join(output, 'source')
await mkdir(source)
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const tracked = git(['ls-tree', '-r', '-z', '--name-only', commit, '--', projectRoot]).toString().split('\0').filter(Boolean)
assert.ok(tracked.includes(`${projectRoot}/ObsidianPrismWgcBridge.csproj`))
const sourceFiles = []
for (const file of [...tracked, 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) {
  const name = file.startsWith(`${projectRoot}/`) ? file.slice(projectRoot.length + 1) : file
  assert.match(name, /^[A-Za-z0-9._-]+$/)
  const bytes = git(['show', `${commit}:${file}`])
  await writeFile(join(source, name), bytes, { flag: 'wx' })
  sourceFiles.push({ file, sha256: sha256(bytes) })
}

const dotnet = process.env.PRISM_WGC_DOTNET
  ? await realpath(resolve(process.env.PRISM_WGC_DOTNET))
  : 'dotnet.exe'
const env = {
  ...process.env,
  DOTNET_CLI_HOME: join(output, 'dotnet-state'),
  DOTNET_CLI_TELEMETRY_OPTOUT: '1',
  DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false',
  NUGET_PACKAGES: join(output, 'nuget'),
}
const sdk = execFileSync(dotnet, ['--version'], { cwd: source, env, windowsHide: true, timeout: 15000 }).toString().trim()
assert.match(sdk, /^8\./, 'Select a .NET 8 SDK with PRISM_WGC_DOTNET')
const binaryName = 'obsidian-prism-wgc-bridge.exe'
const publish = spawnSync(dotnet, ['publish', 'ObsidianPrismWgcBridge.csproj', '-c', 'Release',
  '-r', 'win-x64', '--self-contained', 'false', '-o', join(output, 'bin')], {
  cwd: source, env, windowsHide: true, stdio: 'inherit', timeout: 180000,
})
if (publish.error) throw publish.error
assert.equal(publish.status, 0, 'Scene bridge build failed')
const file = `bin/${binaryName}`
const binary = await readFile(join(output, file))
const receipt = {
  kind: 'local-source-build',
  upstream: { version, commit },
  sdk,
  platform: 'win-x64',
  protocolVersion: 2,
  capabilities: { controlToken: true },
  binary: { file, bytes: binary.length, sha256: sha256(binary) },
  sourceFiles,
}
await writeFile(join(output, 'build-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' })
console.log(`${receipt.binary.sha256}  ${join(output, file)}`)
