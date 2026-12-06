import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import upstream from './upstream-custom-css.js'
import { assertNoSymlink, atomicWriteFileExclusiveSync } from './path-guard.ts'

export interface CustomCssState {
  ok: true
  css: string
  revision: string
  status: string
  blockedImports: number
  blockedRemoteUrls: number
  blockedDangerousExprs: number
}

export class CustomCssService {
  readonly root: string

  constructor(root = path.join(process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh'), 'ui-prism')) {
    this.root = path.resolve(root)
  }

  read(): CustomCssState {
    assertNoSymlink(this.root, { expectDir: true })
    const snapshot = upstream.readCustomCssSafe(this.root)
    return { ok: true, css: snapshot.css, status: snapshot.status,
      revision: createHash('sha256').update(JSON.stringify([snapshot.status, snapshot.sha256, snapshot.rawBytes])).digest('hex'),
      blockedImports: snapshot.blockedImports, blockedRemoteUrls: snapshot.blockedRemoteUrls, blockedDangerousExprs: snapshot.blockedDangerousExprs }
  }

  save(payload: Record<string, unknown>): CustomCssState | { ok: false; code: string } {
    if (typeof payload.css !== 'string' || Buffer.byteLength(payload.css) > 262144) return { ok: false, code: 'invalid-css' }
    const current = this.read()
    if (!['active', 'empty', 'missing'].includes(current.status)) return { ok: false, code: 'unsafe-css-file' }
    if (typeof payload.revision !== 'string' || payload.revision !== current.revision) return { ok: false, code: 'settings-conflict' }
    const clean = upstream.sanitizeCustomCssContent(payload.css)
    atomicWriteFileExclusiveSync(path.join(this.root, 'custom.css'), clean.css)
    return { ...this.read(), blockedImports: clean.blockedImports, blockedRemoteUrls: clean.blockedRemoteUrls,
      blockedDangerousExprs: clean.blockedDangerousExprs }
  }
}
