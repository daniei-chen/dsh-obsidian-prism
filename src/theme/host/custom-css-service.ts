import { prismPrivateDirectory } from './private-config-paths.ts'
import path from 'node:path'
import fs from 'node:fs'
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

  constructor(root = prismPrivateDirectory()) {
    this.root = path.resolve(root)
  }

  read(): CustomCssState {
    assertNoSymlink(this.root, { expectDir: true })
    const snapshot = upstream.readCustomCssSafe(this.root)
    return { ok: true, css: snapshot.css, status: snapshot.status,
      revision: createHash('sha256').update(JSON.stringify([snapshot.status, snapshot.sha256, snapshot.rawBytes])).digest('hex'),
      blockedImports: snapshot.blockedImports, blockedRemoteUrls: snapshot.blockedRemoteUrls, blockedDangerousExprs: snapshot.blockedDangerousExprs }
  }

  private readWriteExpectation(): { content: Buffer | null; revision: string } | null {
    const target = path.join(this.root, 'custom.css')
    try { assertNoSymlink(target) } catch { return null }
    let content: Buffer | null = null
    try {
      content = fs.readFileSync(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') return null
    }
    const sanitized = upstream.sanitizeCustomCssContent(content?.toString('utf8') ?? '')
    const executable = sanitized.css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').trim().length > 0
    const status = content === null ? 'missing' : executable ? 'active' : 'empty'
    const sanitizedHash = content === null ? '' : createHash('sha256').update(sanitized.css).digest('hex')
    const revision = createHash('sha256').update(JSON.stringify([status, sanitizedHash, content?.length ?? 0])).digest('hex')
    return { content, revision }
  }

  save(payload: Record<string, unknown>): CustomCssState | { ok: false; code: string } {
    if (typeof payload.css !== 'string' || Buffer.byteLength(payload.css) > 262144) return { ok: false, code: 'invalid-css' }
    const current = this.read()
    if (!['active', 'empty', 'missing'].includes(current.status)) return { ok: false, code: 'unsafe-css-file' }
    if (typeof payload.revision !== 'string' || payload.revision !== current.revision) return { ok: false, code: 'settings-conflict' }
    // Reconstruct the exact revision from the bytes that will participate in
    // the write. This closes the read-check/write race across Host processes:
    // the atomic writer then verifies those bytes again immediately before
    // replacing the target, and a concurrent writer becomes a settings conflict.
    const expected = this.readWriteExpectation()
    if (expected === null || expected.revision !== current.revision) return { ok: false, code: 'settings-conflict' }
    const clean = upstream.sanitizeCustomCssContent(payload.css)
    atomicWriteFileExclusiveSync(path.join(this.root, 'custom.css'), clean.css, 0o600, expected.content)
    return { ...this.read(), blockedImports: clean.blockedImports, blockedRemoteUrls: clean.blockedRemoteUrls,
      blockedDangerousExprs: clean.blockedDangerousExprs }
  }
}
