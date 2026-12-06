import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CustomCssService } from '../src/theme/host/custom-css-service.ts'

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-css-'))
  return { root, service: new CustomCssService(root) }
}

describe('upstream custom CSS service', () => {
  it('retains local rules and applies the original lexical sanitizer to escaped imports, URLs and expressions', () => {
    const { service } = fixture()
    const state = service.read()
    expect(state.status).toBe('missing')
    const saved = service.save({ revision: state.revision, css: String.raw`@im\70 ort "https://example.test/a.css";
      [data-composer-card] { border-radius: 20px; background: u\72 l("https://example.test/image.png"); }
      .local { color: #9280e8; width: expression(alert(1)); --safe-text: "url(https://example.test)"; }` })
    expect(saved.ok).toBe(true)
    if (!saved.ok) throw new Error(saved.code)
    expect(saved).toMatchObject({ blockedImports: 1, blockedRemoteUrls: 1, blockedDangerousExprs: 1 })
    expect(saved.css).toContain('border-radius: 20px')
    expect(saved.css).toContain('--safe-text: "url(https://example.test)"')
    expect(saved.css).not.toContain('expression(alert')
    expect(new CustomCssService(service.root).read().css).toBe(saved.css)
  })

  it('rejects stale writes, oversized CSS and non-file targets without overwriting the last confirmed content', () => {
    const { root, service } = fixture()
    const first = service.read()
    expect(service.save({ revision: first.revision, css: '.x { color: red }' }).ok).toBe(true)
    expect(service.save({ revision: first.revision, css: '.x { color: blue }' })).toMatchObject({ ok: false, code: 'settings-conflict' })
    expect(service.read().css).toContain('red')
    expect(service.save({ revision: service.read().revision, css: 'a'.repeat(262145) })).toMatchObject({ ok: false, code: 'invalid-css' })
    fs.unlinkSync(path.join(root, 'custom.css'))
    fs.mkdirSync(path.join(root, 'custom.css'))
    expect(service.save({ revision: service.read().revision, css: '.x{}' })).toMatchObject({ ok: false, code: 'unsafe-css-file' })
  })
})
