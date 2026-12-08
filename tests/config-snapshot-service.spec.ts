import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CONFIG_SNAPSHOT_MAX_BYTES, CONFIG_SNAPSHOT_MAX_COUNT, ConfigSnapshotService } from '../src/theme/host/config-snapshot-service.ts'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }) })

function createService() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-config-snapshots-'))
  directories.push(directory)
  return { directory, service: new ConfigSnapshotService({ directory }) }
}

describe('Prism configuration snapshots', () => {
  it('stores only bounded redacted settings and exposes preview plus a stable diff', () => {
    const { directory, service } = createService()
    const first = service.create({ reason: 'manual\ncheckpoint', settings: {
      palette: 'obsidian', nested: { token: 'hidden-token', mode: 'balanced' }, endpoint: 'https://user:password@api.example.test/?token=secret',
    } })
    expect(first).toMatchObject({ ok: true, reason: 'manual checkpoint' })
    const preview = service.preview(first.id)
    expect(preview).toMatchObject({ ok: true, settings: {
      palette: 'obsidian', nested: { mode: 'balanced' }, endpoint: 'https://***@api.example.test/?token=[REDACTED]',
    } })
    expect(JSON.stringify(preview)).not.toContain('hidden-token')
    const diff = service.diff({ id: first.id, settings: { palette: 'warm', addedFlag: true, endpoint: 'https://***@api.example.test/?token=[REDACTED]' } })
    expect(diff).toMatchObject({ ok: true, hasChanges: true, changed: [{ key: 'palette' }], added: [{ key: 'addedFlag' }], removed: [{ key: 'nested' }] })
    const file = path.join(directory, `snapshot-${String(first.id)}.json`)
    expect(fs.statSync(file).size).toBeLessThan(CONFIG_SNAPSHOT_MAX_BYTES)
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
  })

  it('retains only the newest five snapshots and rejects oversized entries', () => {
    const { service } = createService()
    const ids: string[] = []
    for (let index = 0; index < CONFIG_SNAPSHOT_MAX_COUNT + 2; index++) {
      const result = service.create({ settings: { sequence: index } })
      expect(result.ok).toBe(true)
      ids.push(String(result.id))
    }
    const listed = service.list().snapshots as Array<{ id: string }>
    expect(listed).toHaveLength(CONFIG_SNAPSHOT_MAX_COUNT)
    expect(listed.map(record => record.id)).not.toContain(ids[0])
    expect(service.preview(ids[0])).toMatchObject({ ok: false })
    expect(service.create({ settings: { oversized: 'x'.repeat(CONFIG_SNAPSHOT_MAX_BYTES) } })).toMatchObject({ ok: false })
  })
})
