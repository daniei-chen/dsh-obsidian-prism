// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PRISM_RELEASE, PRISM_RELEASES_URL } from '../../packages/client/ui-prism/src/shared/prism-release.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const { zipSync } = createRequire(join(root, 'apps/web/package.json'))('fflate')
const { values } = parseArgs({ options: {
  platform: { type: 'string' }, from: { type: 'string', multiple: true }, out: { type: 'string' },
} })
if (!['windows-x64', 'linux-x64'].includes(values.platform) || !values.from?.length || !values.out) {
  throw new Error('usage: node scripts/release/assemble-prism-preview.mjs --platform windows-x64|linux-x64 --from <dir> [--from <dir>] --out <zip>')
}

const assets = {}
const dependencies = {}
for (const directory of values.from) {
  for (const name of readdirSync(directory).filter(file => file.endsWith('.tgz')).sort()) {
    const packed = resolve(directory, name)
    const manifest = JSON.parse(execFileSync('tar', ['-xOf', packed, 'package/package.json'], { encoding: 'utf8' }))
    if (Object.hasOwn(dependencies, manifest.name) || Object.hasOwn(assets, `packages/${name}`)) {
      throw new Error(`Duplicate packed package ${manifest.name}`)
    }
    dependencies[manifest.name] = `file:./packages/${name}`
    assets[`packages/${name}`] = readFileSync(packed)
  }
}
if (!Object.hasOwn(dependencies, '@deepseek-ai/dsh') || !Object.hasOwn(dependencies, '@deepseek-ai/dsh-client-ui-prism')) {
  throw new Error('Prism and the Harness CLI must both be present')
}

for (const notice of ['LICENSE', 'LICENSE.harness', 'NOTICE', 'NOTICE.upstream', 'THIRD_PARTY_NOTICES.md']) {
  assets[notice] = readFileSync(join(root, notice))
}
assets['launch.mjs'] = readFileSync(new URL('launch-prism-preview.mjs', import.meta.url))
assets['package.json'] = Buffer.from(`${JSON.stringify({
  name: 'dsh-obsidian-prism-preview', version: PRISM_RELEASE.slice(1), private: true, license: 'GPL-3.0-only',
  engines: { node: '>=24 <25' }, scripts: { start: 'node launch.mjs' }, dependencies,
}, null, 2)}\n`)
assets['README.md'] = Buffer.from(`# DSH Obsidian Prism ${PRISM_RELEASE}

安装 Node.js 24，解压后在目录中运行 \`npm install --no-audit --no-fund\` 和 \`npm start\`。打开终端中的本地地址。在 **设置 → 模型** 配置 DeepSeek，在 **设置 → Prism 主题** 管理主题和安装更新。更新安装后，退出并重新启动应用。

从旧版手动迁移时，先退出旧版，再把旧目录的 \`.prism-home\` 和 \`.prism-agents\` 复制到新目录。原有版本可用 \`npm start -- --base-install\` 启动。

Install Node.js 24, then run \`npm install --no-audit --no-fund\` and \`npm start\` in the extracted folder. Manage Prism and updates in **Settings → Prism Theme**. Exiting and launching the app again activates an installed update. Use \`npm start -- --base-install\` to start the original package in that folder.

[Project releases](${PRISM_RELEASES_URL}) · [Obsidian Prism upstream](https://github.com/RMvdesi/obsidian-prism)
`)
writeFileSync(values.out, zipSync(assets, { level: 0 }), { flag: 'wx' })
console.log(`Packed ${Object.keys(dependencies).length} tarballs for ${values.platform}: ${values.out}`)
