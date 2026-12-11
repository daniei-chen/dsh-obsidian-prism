import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { recordSceneWindow, recoverSceneWindows } from '../src/theme/host/wallpaper-scene-ledger.ts'

vi.mock('node:child_process', () => ({ execFile: vi.fn() }))

const cleanups: (() => Promise<void>)[] = []
const deadPid = 123456789
const livePid = 123456790
const unknownPid = 123456791
const title = (digit: string) => 'PrismScene_' + digit.repeat(32)
const stubChild = () => new EventEmitter() as ReturnType<typeof execFile>

async function fixture() {
  const temp = await fs.realpath(os.tmpdir())
  const root = await fs.mkdtemp(path.join(temp, 'prism-scene-ledger-'))
  cleanups.push(async () => {
    if (path.dirname(await fs.realpath(root)) !== temp) throw new Error('Unexpected fixture location')
    await fs.rm(root, { recursive: true })
  })
  const directory = path.join(root, 'scene-windows')
  const engine = path.join(root, 'wallpaper64.exe')
  await fs.mkdir(directory)
  vi.spyOn(process, 'kill').mockImplementation(pid => {
    if (pid === livePid) return true
    const code = pid === deadPid ? 'ESRCH' : 'EPERM'
    throw Object.assign(new Error(code), { code })
  })
  const write = async (name: string, pid = deadPid, executable = engine) => {
    const file = path.join(directory, `${name}.${pid}.json`)
    await fs.writeFile(file, JSON.stringify({ engine: executable }))
    return path.basename(file)
  }
  return { root, directory, engine, write }
}

afterEach(async () => {
  vi.mocked(execFile).mockReset()
  vi.restoreAllMocks()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

it('recovers only expired ownership records for the configured engine and profile', async () => {
  const { root, directory, engine, write } = await fixture()
  const abandoned = title('a')
  await write(abandoned)
  const live = await write(title('b'), livePid)
  const unknown = await write(title('c'), unknownPid)
  const otherEngine = await write(title('d'), deadPid, path.join(root, 'other', 'wallpaper64.exe'))
  const unowned = await write('Wallpaper Engine')
  const own = path.basename(recordSceneWindow(directory, engine, title('e')))
  const malformed = await write(title('f'))
  await fs.writeFile(path.join(directory, malformed), '{')
  const linked = await write(title('0'))
  const linkAlias = `${title('1')}.${deadPid}.json`
  await fs.link(path.join(directory, linked), path.join(directory, linkAlias))
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, '', '')
    return stubChild()
  })
  await recoverSceneWindows(directory, engine, new AbortController().signal)
  expect(execFile).toHaveBeenCalledExactlyOnceWith(engine,
    ['-control', 'closeWallpaper', '-location', abandoned], expect.objectContaining({ windowsHide: true }), expect.any(Function))
  expect((await fs.readdir(directory)).sort()).toEqual([live, unknown, otherEngine, unowned, own, malformed, linked, linkAlias].sort())
})

it('retains failed close records and allows only one concurrent claimant', async () => {
  const { directory, engine, write } = await fixture()
  const name = title('a')
  const record = await write(name)
  const ready = Promise.withResolvers<() => void>()
  vi.mocked(execFile).mockImplementationOnce((_file, _args, _options, callback) => {
    ready.resolve(() => callback?.(new Error('fixture close failed'), '', ''))
    return stubChild()
  })
  const signal = new AbortController().signal
  const first = recoverSceneWindows(directory, engine, signal)
  const failClose = await ready.promise
  expect(await fs.readdir(directory)).toEqual([`${name}.${process.pid}.json`])
  await recoverSceneWindows(directory, engine, signal)
  expect(execFile).toHaveBeenCalledTimes(1)
  failClose()
  await first
  expect(await fs.readdir(directory)).toEqual([record])
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, '', '')
    return stubChild()
  })
  await recoverSceneWindows(directory, engine, AbortSignal.abort())
  expect(execFile).toHaveBeenCalledTimes(1)
  await recoverSceneWindows(directory, engine, signal)
  expect(execFile).toHaveBeenCalledTimes(2)
  expect(await fs.readdir(directory)).toEqual([])
})

it('recovers a durable record left by a real exited process with no desktop process', async () => {
  const { directory, engine } = await fixture()
  vi.mocked(process.kill).mockRestore()
  const { spawnSync } = await vi.importActual<typeof import('node:child_process')>('node:child_process')
  const name = title('a')
  const ledger = new URL('../src/theme/host/wallpaper-scene-ledger.ts', import.meta.url)
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { recordSceneWindow } from ${JSON.stringify(ledger.href)}
     recordSceneWindow(...process.argv.slice(1))
     process.exit(19)`, directory, engine, name], { windowsHide: true, encoding: 'utf8', timeout: 5000 })
  expect(child.status, child.stderr).toBe(19)
  expect(await fs.readdir(directory)).toEqual([`${name}.${child.pid}.json`])
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, '', '')
    return stubChild()
  })
  await recoverSceneWindows(directory, engine, new AbortController().signal)
  expect(execFile).toHaveBeenCalledOnce()
  expect(await fs.readdir(directory)).toEqual([])
})
