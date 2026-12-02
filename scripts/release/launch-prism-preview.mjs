// SPDX-License-Identifier: GPL-3.0-only
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

const root = realpathSync(import.meta.dirname)
const versions = join(root, '.prism-versions')
const selectionFile = join(root, '.prism-selected.json')
const cliPath = ['node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js']
const flags = process.argv.slice(2)
const baseRequested = flags[0] === '--base-install'
if (baseRequested) flags.shift()

let active = root
if (!baseRequested && existsSync(selectionFile)) {
  try {
    const selected = JSON.parse(readFileSync(selectionFile, 'utf8'))
    const directory = selected?.directory
    if (typeof directory !== 'string' || !/^v\d{1,6}\.\d{1,6}\.\d{1,6}(?:-rc\.\d{1,6})?-[A-Za-z0-9]{6}$/u.test(directory)
      || !directory.startsWith(`${String(selected.version)}-`)) throw new Error('Invalid update selection')
    const next = join(versions, directory)
    if (realpathSync(next) !== next || !existsSync(join(next, ...cliPath))) throw new Error('Missing selected installation')
    active = next
  } catch {
    console.error('The selected Prism update could not be read. Starting the base installation.')
  }
}

const cli = join(active, ...cliPath)
if (!existsSync(cli)) {
  console.error('Run npm install --no-audit --no-fund before starting DSH Obsidian Prism.')
  process.exit(1)
}
const args = flags[0] === '--version' ? ['--version'] : ['web', '--host', '127.0.0.1', '--port', '0', ...flags]
const child = spawn(process.execPath, [cli, ...args], {
  cwd: active,
  env: {
    ...process.env,
    DSH_PRISM_MANAGED_ROOT: root,
    DSH_HOME: join(root, '.prism-home'),
    DSH_AGENTS_HOME: join(root, '.prism-agents'),
  },
  stdio: 'inherit',
})
child.on('error', error => {
  console.error(error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1)
})
