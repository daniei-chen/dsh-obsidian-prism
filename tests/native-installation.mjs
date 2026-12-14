/** First install / missing-directory recovery through the actual native Add Plugin UI. */
import assert from 'node:assert/strict'
import { readFile, mkdir, realpath, writeFile } from 'node:fs/promises'
import { resolve, relative, isAbsolute, join } from 'node:path'
import { chromium } from 'playwright'
import { inspectPrismArchive } from '../scripts/verify-archive.mjs'

const base = await realpath(resolve('.artifacts'))
function confined(value) {
  const path = resolve(value), suffix = relative(base, path)
  assert.ok(suffix && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('../') && !suffix.startsWith('..\\'), 'Installation fixtures must stay inside .artifacts')
  return path
}
assert.ok(process.env.PRISM_INSTALL_HOME && process.env.PRISM_INSTALL_ARCHIVE)
const home = await realpath(confined(process.env.PRISM_INSTALL_HOME))
confined(home)
const archive = confined(process.env.PRISM_INSTALL_ARCHIVE)
const { manifest, files } = inspectPrismArchive(await readFile(archive))
const output = confined(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-installation')
await mkdir(output, { recursive: true }); confined(await realpath(output))
const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.hostname, '127.0.0.1')
assert.ok(['5189', '5193'].includes(url.port))
const spec = process.env.PRISM_INSTALL_SPEC ?? archive
if (/^https?:/.test(spec)) assert.equal(spec, `https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v${manifest.version}/dsh-obsidian-prism-${manifest.version}.tgz`)
else confined(spec)
const profilePath = join(home, 'profiles/web/package.json')
const configurationPath = join(home, 'profiles/web/cordis.patch.yml')
const beforeConfiguration = await readFile(configurationPath)
const before = JSON.parse(await readFile(profilePath, 'utf8'))
const verifyOnly = process.argv.includes('--verify')
const enhancerHost = verifyOnly && process.argv.includes('--enhancer-host')
assert.ok(!enhancerHost || !process.argv.includes('--suggester-host'), 'Run each Host check on its own fresh installation')
if (!verifyOnly) assert.ok(!before.dependencies?.[manifest.name] || /^(?:link|file):/.test(before.dependencies[manifest.name]), 'Use a fresh or intentionally broken local-directory fixture')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' })
let promptAttempts = 0
await page.route(/\/api\/session\/prompt\/?(?:\?.*)?$/, route => { promptAttempts++; return route.abort() })
page.setDefaultTimeout(20000)
const welcome = page.getByText('开始使用', { exact: true })
await page.addLocatorHandler(welcome, async () => {
  await page.getByRole('presentation').filter({ has: welcome }).getByRole('button', { name: '关闭', exact: true }).click()
}, { times: 1 })
const errors = [], checks = [], navigation = []
const redact = value => String(value).replace(/([?&]token=)[^&\s"'<>\x1b]+/g, '$1[redacted]')
page.on('response', response => {
  if (response.request().isNavigationRequest()) navigation.push(response.status())
})
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.getByRole('button', { name: '插件', exact: true }).first().click()
  if (!verifyOnly) {
    await page.getByRole('button', { name: '添加插件', exact: true }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill(spec)
    await dialog.getByRole('button', { name: '安装', exact: true }).click()
    await page.getByRole('button', { name: '立即启用', exact: true }).waitFor({ timeout: 120000 })
    checks.push('Native Add Plugin installs the complete archive without manual extraction')
    await page.getByRole('button', { name: '立即启用', exact: true }).click()
    // A process that already resolved an incomplete directory can retain its old
    // metadata cache. Disk integrity is checked now; --verify checks a cold restart.
    await page.locator('html[data-ag-cs-palette]').waitFor({ state: 'attached' })
  } else {
    await page.locator('html[data-ag-cs-palette]').waitFor({ state: 'attached' })
    await page.getByRole('button', { name: '查看 Prism 主题', exact: true }).waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /包元信息错误|ENOENT|failed to import/)
    checks.push('Cold restart activates the package with no stale path or locale diagnostic')
  }
  const after = JSON.parse(await readFile(profilePath, 'utf8'))
  assert.ok(after.dsh.profile.bundles.includes(manifest.name))
  assert.ok(!after.dependencies[manifest.name].startsWith('link:'))
  assert.deepEqual(await readFile(configurationPath), beforeConfiguration)
  const installed = join(home, 'profiles/web/node_modules', manifest.name)
  for (const [name, expected] of files) assert.deepEqual(await readFile(join(installed, name.slice('package/'.length))), expected, name)
  checks.push(`All ${files.size} installed files match the inspected archive; configuration is unchanged`)
  if (verifyOnly && process.argv.includes('--suggester-host')) {
    const { checkInstalledSuggester } = await import('./native-suggester-host.mjs')
    await checkInstalledSuggester(page, home, checks)
    assert.deepEqual(await readFile(configurationPath), beforeConfiguration)
  }
  if (enhancerHost) {
    const { checkInstalledEnhancer } = await import('./native-enhancer-host.mjs')
    await checkInstalledEnhancer(page, home, checks)
    assert.equal(promptAttempts, 0, 'Enhancer verification must never submit a session prompt')
  }
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(output, 'native-installation.png') })
  const result = { version: manifest.version, source: after.dependencies[manifest.name], verifyOnly,
    checks, errors, installedPath: await realpath(installed) }
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  await writeFile(join(output, 'failure.json'), JSON.stringify({ message: redact(error.message), errors: errors.map(redact), navigation }, null, 2))
  throw new Error(redact(error.message))
} finally { await browser.close() }
