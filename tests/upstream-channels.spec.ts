import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import ledger from '../docs/upstream-channels.json'

// Independently transcribed from beta.10 specs/registry at this commit; never derive
// the expected IDs, numbers or source paths from the ledger being tested.
const COMMIT = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SPEC_SHA256 = 'b81f7b26a032c8e14003d4fd9dabcf03a28cdb84b7033780b40bbf31e145dd66'
const REGISTRY_SHA256 = 'b6d59bbd04fde03223fd1731ba4e64089b2bba794e1d143206d0f43e0045a3d6'
const SOURCES_SHA256 = '4488069a54960bc9c6a39460b82a2a473db3e37fd53554584f4a02127023f123'
const PINNED = [
  {
    "id": "omni",
    "channelNumber": 2,
    "order": 20,
    "tier": "core",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/omni-viewer/omni-client.js"
    ]
  },
  {
    "id": "sidebar",
    "channelNumber": 3,
    "order": 30,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/sidebar-studio/sidebar-client.js",
      "vendor/sidebar-studio/sidebar-i18n.json"
    ]
  },
  {
    "id": "hostI18n",
    "channelNumber": 4,
    "order": 40,
    "tier": "i18n",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/host-i18n/reverse-patterns.js",
      "vendor/host-i18n/host-i18n-runtime.js",
      "vendor/host-i18n/zh-CN.json",
      "vendor/host-i18n/tr.json"
    ]
  },
  {
    "id": "swarmI18n",
    "channelNumber": 4.5,
    "order": 45,
    "tier": "i18n",
    "injectMode": "oopif-swarm",
    "files": [
      "vendor/host-i18n/swarm-i18n-runtime.js",
      "vendor/host-i18n/swarm-zh-CN.json",
      "vendor/host-i18n/swarm-tr.json"
    ]
  },
  {
    "id": "thought",
    "channelNumber": 5,
    "order": 50,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/thought-translator/tool-step-verbs.js",
      "vendor/thought-translator/thought-client.js",
      "vendor/thought-translator/thought-settings-ui.js"
    ]
  },
  {
    "id": "inlineDiff",
    "channelNumber": 6,
    "order": 60,
    "tier": "core",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/inline-diff/inline-diff-client.js"
    ]
  },
  {
    "id": "wallpaper",
    "channelNumber": 7,
    "order": 70,
    "tier": "studio",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/wallpaper/wallpaper-client.js",
      "vendor/wallpaper/settings-ui-i18n.js",
      "vendor/wallpaper/wallpaper-settings-ui.js"
    ]
  },
  {
    "id": "periodicPicker",
    "channelNumber": 8,
    "order": 80,
    "tier": "studio",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/periodic-picker/periodic-picker-stub.js",
      "vendor/periodic-picker/periodic-i18n-9loc.js",
      "vendor/periodic-picker/pbr-grain-assets.js",
      "vendor/periodic-picker/audio-fx.js",
      "vendor/periodic-picker/model-catalog.js",
      "vendor/periodic-picker/host-bridge.js",
      "vendor/periodic-picker/orch-live-badge.js",
      "vendor/periodic-picker/oled-cyber-screen.js",
      "vendor/periodic-picker/keyboard-3d-gl.js",
      "vendor/periodic-picker/bento-ui.js",
      "vendor/periodic-picker/periodic-picker.js",
      "vendor/periodic-picker/periodic-2d-style.js",
      "vendor/periodic-picker/periodic-2d-view.js",
      "vendor/periodic-picker/periodic-2d-sync.js",
      "vendor/periodic-picker/periodic-2d-picker.js"
    ]
  },
  {
    "id": "settings",
    "channelNumber": 9,
    "order": 90,
    "tier": "addon",
    "injectMode": "on-demand-rpc",
    "files": [
      "src/runtime/i18n-tr-locale.js",
      "i18n-locales.js",
      "assets/brand-mark-svg.js",
      "vendor/clawd-mascot/tavern-atlas-data.js",
      "vendor/clawd-mascot/octopath-stage-webgl.js",
      "src/runtime/i18n-ext-beta4.js",
      "settings-panel.js",
      "src/runtime/settings-ext-beta4.js"
    ]
  },
  {
    "id": "mascot",
    "channelNumber": 10,
    "order": 100,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "src/runtime/mascot-hop-transition.js",
      "src/runtime/mascot-winter-decor.js",
      "dual-mascot-rig.js"
    ]
  },
  {
    "id": "mascotBond",
    "channelNumber": 10.5,
    "order": 105,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "src/runtime/mascot-bond-core.js",
      "src/runtime/mascot-bond-i18n.js",
      "src/runtime/mascot-codex-ui.js"
    ]
  },
  {
    "id": "suggester",
    "channelNumber": 11,
    "order": 110,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/prompt-suggester/suggester-client.js",
      "vendor/prompt-suggester/suggester-settings-ui.js"
    ]
  },
  {
    "id": "homeStudio",
    "channelNumber": 12,
    "order": 120,
    "tier": "studio",
    "injectMode": "main-page-persistent",
    "files": [
      "usage-core.js",
      "src/runtime/home-studio-storage.js",
      "src/runtime/home-studio-expand.js",
      "home-studio-panel.js"
    ]
  },
  {
    "id": "telemetry",
    "channelNumber": 13,
    "order": 130,
    "tier": "runtime",
    "injectMode": "main-page-persistent",
    "files": [
      "vial-core.js",
      "vendor/pulse-dashboard/capsule-skin.js",
      "vendor/pulse-dashboard/telemetry-popover-layout.js",
      "vendor/pulse-dashboard/telemetry-speed-card.js",
      "pulse-vial-bridge.js",
      "vendor/pulse-dashboard/inline-fallback.js"
    ]
  },
  {
    "id": "effortSlider",
    "channelNumber": 14,
    "order": 140,
    "tier": "runtime",
    "injectMode": "main-page-persistent",
    "files": [
      "crystal-prism-core.js",
      "src/runtime/orch-crystal-panel.js",
      "vendor/effort-slider/model-sync-helper.js",
      "vendor/effort-slider/upstream-client.js",
      "vendor/effort-slider/slider-coexist.js"
    ]
  },
  {
    "id": "workbenchEnhancer",
    "channelNumber": 15,
    "order": 150,
    "tier": "runtime",
    "injectMode": "main-page-persistent",
    "files": [
      "src/runtime/host-style-index.js",
      "src/runtime/sidebar-motion.js",
      "src/runtime/middle-autoscroll.js",
      "host-workbench-enhancer.js"
    ]
  },
  {
    "id": "contextMenu",
    "channelNumber": 16,
    "order": 160,
    "tier": "runtime",
    "injectMode": "main-page-persistent",
    "files": [
      "context-menu-btw.js"
    ]
  },
  {
    "id": "projectPartitions",
    "channelNumber": 17,
    "order": 170,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/project-partitions/partitions-ui.js",
      "vendor/project-partitions/partitions-host.js",
      "vendor/project-partitions/partitions-client.js"
    ]
  },
  {
    "id": "sidePanelVtabs",
    "channelNumber": 18,
    "order": 180,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/side-panel-vtabs/vtabs-constants.js",
      "vendor/side-panel-vtabs/vtabs-dom.js",
      "vendor/side-panel-vtabs/vtabs-dom-actions.js",
      "vendor/side-panel-vtabs/vtabs-fiber.js",
      "vendor/side-panel-vtabs/vtabs-sash.js",
      "vendor/side-panel-vtabs/vtabs-collapsed-ux.js",
      "vendor/side-panel-vtabs/vtabs-motion.js",
      "vendor/side-panel-vtabs/vtabs-controller.js",
      "vendor/side-panel-vtabs/vtabs-layout.css",
      "vendor/side-panel-vtabs/vtabs-layout-cluster.css",
      "vendor/side-panel-vtabs/vtabs-theme.css",
      "vendor/side-panel-vtabs/vtabs-theme-light.css"
    ]
  },
  {
    "id": "customAssets",
    "channelNumber": 19,
    "order": 190,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/custom-assets/custom-assets-i18n.js",
      "vendor/custom-assets/terminal-font-sync.js",
      "vendor/custom-assets/custom-assets-client.js"
    ]
  },
  {
    "id": "prismDock",
    "channelNumber": 20,
    "order": 200,
    "tier": "core",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/prism-dock/dock-shell.js",
      "vendor/prism-dock/dock-tokens.css",
      "vendor/prism-dock/dock-layout.css",
      "vendor/prism-dock/dock-components.css",
      "vendor/prism-dock/dock-i18n-cjk.js",
      "vendor/prism-dock/dock-i18n-latin.js",
      "vendor/prism-dock/dock-i18n-v2-cjk.js",
      "vendor/prism-dock/dock-i18n-v2-latin.js",
      "vendor/prism-dock/dock-bridges.js",
      "vendor/prism-dock/dock-store.js",
      "vendor/prism-dock/dock-ui-kit.js",
      "vendor/prism-dock/dock-tab-appearance.js",
      "vendor/prism-dock/dock-tab-wallpaper-optics.js",
      "vendor/prism-dock/dock-tab-wallpaper.js",
      "vendor/prism-dock/dock-tab-workspace.js",
      "vendor/prism-dock/dock-tab-mascot.js",
      "vendor/prism-dock/dock-tab-ai-profiles.js",
      "vendor/prism-dock/dock-tab-ai.js",
      "vendor/prism-dock/dock-tab-system-modules.js",
      "vendor/prism-dock/dock-tab-system-about.js",
      "vendor/prism-dock/dock-tab-system.js",
      "src/runtime/theme-toggle.js",
      "vendor/prism-dock/dock-host-trigger.js"
    ]
  },
  {
    "id": "visualAccents",
    "channelNumber": 22,
    "order": 220,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "src/runtime/visual-accents.js"
    ]
  },
  {
    "id": "promptEnhancer",
    "channelNumber": 23,
    "order": 230,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/prompt-enhancer/prompt-enhancer-i18n.js",
      "vendor/prompt-enhancer/prompt-enhancer-panel.js",
      "vendor/prompt-enhancer/prompt-enhancer-client.js"
    ]
  },
  {
    "id": "contextGuard",
    "channelNumber": 24,
    "order": 240,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/context-guard/context-guard-i18n.js",
      "vendor/context-guard/context-guard-shield.js",
      "vendor/context-guard/context-guard-client.js"
    ]
  },
  {
    "id": "composerDrafts",
    "channelNumber": 25,
    "order": 250,
    "tier": "addon",
    "injectMode": "main-page-persistent",
    "files": [
      "vendor/composer-drafts/composer-drafts-dom.js",
      "vendor/composer-drafts/composer-drafts-client.js"
    ]
  },
  {
    "id": "hostPerf",
    "channelNumber": 26,
    "order": 260,
    "tier": "runtime",
    "injectMode": "main-page-persistent",
    "files": [
      "src/runtime/host-perf-accelerator.js",
      "src/runtime/host-media-reclaim.js"
    ]
  }
] as const

// These lazy bundles are outside channel-specs.files; retaining only 120 declared
// files would miss actual behavior. Full auxiliary service traversal is not implied.
const EXTRA_SOURCES = {
  "wallpaper": [
    "vendor/wallpaper/optics-color.js",
    "vendor/wallpaper/optics-vision.js",
    "vendor/wallpaper/optics-dna.js",
    "vendor/wallpaper/optics-tokens.js",
    "vendor/wallpaper/optics-css-stages.js",
    "vendor/wallpaper/optics-css-theater.js",
    "vendor/wallpaper/optics-css-surfaces.js",
    "vendor/wallpaper/optics-css-secondary.js",
    "vendor/wallpaper/optics-css.js",
    "vendor/wallpaper/optics-layout.js",
    "vendor/wallpaper/mica-sampler.js",
    "vendor/wallpaper/living-stage.js",
    "vendor/wallpaper/home-plaque.js",
    "vendor/wallpaper/webgl-stage.js",
    "vendor/wallpaper/master-shaders.js",
    "vendor/wallpaper/wallpaper-procedural.js",
    "vendor/wallpaper/runtime-curator.js",
    "vendor/wallpaper/stage-bridge.js",
    "vendor/wallpaper/optics-vars-applier.js",
    "vendor/wallpaper/runtime-dom.js",
    "vendor/wallpaper/live-scene-worker-src.js",
    "vendor/wallpaper/live-scene-stage.js",
    "vendor/wallpaper/wallpaper-admire.js",
    "vendor/wallpaper/wallpaper-runtime.js",
    "vendor/wallpaper/hud-i18n.js",
    "vendor/wallpaper/hud-styles.js",
    "vendor/wallpaper/wallpaper-hud.js"
  ],
  "workbenchEnhancer": [
    "vendor/workbench/overlay-scrollbar-clip.js"
  ],
  "prismDock": [
    "vendor/prism-dock/dock-mascot-stage.js",
    "vendor/prism-dock/dock-wp-gallery-filter.js",
    "vendor/prism-dock/dock-wp-gallery.js",
    "vendor/prism-dock/dock-we-props-parser.js",
    "vendor/prism-dock/dock-we-props.js",
    "src/daemon/config-snapshot-service.mjs",
    "src/daemon/llm-profiles-service.mjs",
    "src/daemon/llm-profiles-ops.mjs",
    "src/daemon/llm-legacy-sync.mjs",
    "vendor/thought-translator/translator-service.mjs"
  ]
} as const

const root = fileURLToPath(new URL('..', import.meta.url))
const fixture = path.resolve(root, process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = fs.existsSync(path.join(fixture, 'src/channels/channel-specs.cjs'))
const explicitFixture = process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE !== undefined
const requireFixture = explicitFixture || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const require = createRequire(import.meta.url)
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const readFixture = (file: string) => fs.readFileSync(path.join(fixture, file))
const get = (id: string) => ledger.channels.find(channel => channel.id === id)!
const requirement = (channel: string, id: string) => get(channel).requirements.find(item => item.id === id)!
const safeRelative = (file: string) => {
  expect(path.isAbsolute(file), file).toBe(false)
  expect(file, file).not.toMatch(/\\|(?:^|\/)\.\.(?:\/|$)/)
  expect(file.length).toBeGreaterThan(0)
}
const nativeFile = (file: string) => {
  safeRelative(file)
  expect(fs.statSync(path.join(root, file)).isFile(), file).toBe(true)
}
const states = ['portable-implemented', 'native-owned', 'host-boundary', 'portable-gap', 'pending-validation']

describe('beta.10 upstream channel coverage contract', () => {
  it('covers the fixed 26 registry identities, fractional channel numbers, order and declared source paths', () => {
    expect(ledger.upstream.commit).toBe(COMMIT)
    expect(ledger.completeParity).toBe(false)
    expect(ledger.channels).toHaveLength(26)
    expect(new Set(ledger.channels.map(channel => channel.id)).size).toBe(26)
    expect(ledger.channels.flatMap(channel => channel.upstreamFiles)).toHaveLength(120)
    const requirements = ledger.channels.flatMap(channel => channel.requirements)
    expect(requirements).toHaveLength(57)
    expect(Object.fromEntries(states.map(state => [state, requirements.filter(item => item.status === state).length])))
      .toEqual({
        'portable-implemented': 36,
        'native-owned': 4,
        'host-boundary': 10,
        'portable-gap': 0,
        'pending-validation': 7,
      })
    expect(ledger.channels.map(channel => channel.id)).toEqual(PINNED.map(channel => channel.id))
    expect(ledger.channels.map(channel => [channel.id, channel.channelNumber, channel.order, channel.tier, channel.injectMode]))
      .toEqual(PINNED.map(channel => [channel.id, channel.channelNumber, channel.order, channel.tier, channel.injectMode]))
    expect(get('swarmI18n').channelNumber).toBe(4.5)
    expect(get('mascotBond').channelNumber).toBe(10.5)
    expect(ledger.channels.some(channel => channel.channelNumber === 21)).toBe(false)
    for (let index = 1; index < ledger.channels.length; index++) {
      expect(ledger.channels[index].order).toBeGreaterThan(ledger.channels[index - 1].order)
    }
    for (const [channel, source] of ledger.channels.map((item, index) => [item, PINNED[index]] as const)) {
      expect(channel.upstreamFiles).toEqual(source.files)
      expect(new Set(channel.upstreamFiles).size).toBe(channel.upstreamFiles.length)
      expect(channel.builder).toMatch(/^src\/channels\/.+\.cjs$/)
      for (const file of [channel.builder, ...channel.upstreamFiles, ...channel.supportFiles,
        ...channel.requirements.flatMap(item => item.upstreamFiles)]) safeRelative(file)
      expect(channel.requirements.length, channel.id).toBeGreaterThan(0)
      expect(new Set(channel.requirements.map(item => item.id)).size).toBe(channel.requirements.length)
      for (const item of channel.requirements) {
        expect(states, item.status).toContain(item.status)
        expect(item.behavior.length, item.id).toBeGreaterThan(25)
        expect(item.limitation.length, item.id).toBeGreaterThan(25)
        expect(item.evidence.length, item.id).toBeGreaterThan(0)
        for (const file of item.nativeFiles) nativeFile(file)
        for (const evidenceId of item.evidence) expect(ledger.evidence[evidenceId], evidenceId).toBeDefined()
      }
    }
  })

  it('keeps the directly inspected builder-discovered lazy submodules in scope', () => {
    for (const file of EXTRA_SOURCES.wallpaper) expect(get('wallpaper').supportFiles).toContain(file)
    expect(EXTRA_SOURCES.wallpaper).toHaveLength(27)
    expect(EXTRA_SOURCES.workbenchEnhancer).toEqual(['vendor/workbench/overlay-scrollbar-clip.js'])
    for (const file of EXTRA_SOURCES.workbenchEnhancer) expect(get('workbenchEnhancer').supportFiles).toContain(file)
    for (const file of EXTRA_SOURCES.prismDock) expect(get('prismDock').supportFiles).toContain(file)
    for (const channel of ['sidebar', 'periodicPicker', 'prismDock']) {
      const fileCount = get(channel).requirements.flatMap(item => item.upstreamFiles).length
      expect(fileCount, channel).toBeGreaterThan(get(channel).upstreamFiles.length)
    }
  })

  it('pins requirement-level gaps and host limits so names cannot imply feature completeness', () => {
    expect(requirement('swarmI18n', 'swarm-board-surface').status).toBe('host-boundary')
    expect(requirement('swarmI18n', 'swarm-board-surface').nativeFiles).toEqual([])
    expect(requirement('periodicPicker', 'extended-detail-nine-locales').status).toBe('portable-implemented')
    expect(requirement('periodicPicker', 'real-telemetry-binding').status).toBe('portable-implemented')
    expect(requirement('sidebar', 'chat-row-placement').status).toBe('portable-implemented')
    expect(requirement('contextMenu', 'native-command-availability').status).toBe('portable-implemented')
    expect(requirement('prismDock', 'field-search-and-modified-view').status).toBe('portable-implemented')
    expect(requirement('prismDock', 'bounded-config-snapshots').status).toBe('portable-implemented')
    expect(requirement('prismDock', 'auxiliary-provider-protocols').status).toBe('portable-implemented')
    expect(requirement('hostI18n', 'turkish-chrome').status).toBe('portable-implemented')
    for (const [channel, id] of [
      ['mascot', 'hop-and-winter'], ['mascotBond', 'bond-and-codex'],
      ['prismDock', 'circular-theme-transition'], ['prismDock', 'beta10-lazy-casting-panel'],
      ['prismDock', 'wallpaper-gallery-and-filters'], ['wallpaper', 'optics-runtime-and-director'],
      ['wallpaper', 'floating-hud'],
    ]) expect(requirement(channel, id).status).toBe('pending-validation')
    expect(requirement('composerDrafts', 'native-semantic-drafts').status).toBe('native-owned')
    expect(requirement('effortSlider', 'orchestrator-auto-panel').nativeFiles).toEqual([])
  })

  it('uses native-runtime, unit and actual-record evidence as distinct evidence types', () => {
    for (const record of ['native-chat', 'native-studio', 'native-middle', 'native-boundaries', 'native-thought']) {
      const item = ledger.evidence[record]
      expect(item.kind, record).toBe('historical-native-record')
      expect(item.files).toHaveLength(1)
      expect(item.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(item.limit).toContain('not rerun')
      for (const file of item.files) nativeFile(file)
    }
    for (const id of Object.keys(ledger.evidence)) {
      const item = ledger.evidence[id]
      const files: string[] = item.files ?? []
      for (const file of files) nativeFile(file)
      if (item.kind === 'unit-spec') expect(item.limit.length).toBeGreaterThan(20)
    }
    expect(ledger.evidence['native-draft-contract'].kind).toBe('installed-interface')
    expect(ledger.evidence['native-draft-contract'].anchors).toContain('persist:CONVERSATION_STORE_KEY')
    expect(ledger.evidence['command-review'].installedPackages).toHaveLength(2)
    expect(ledger.evidence['settings-search-specs'].files).toContain('tests/settings-accessibility.client.spec.tsx')
    expect(ledger.evidence['periodic-native-gap-specs'].files).toContain('tests/native-periodic.client.spec.ts')
    expect(ledger.evidence['native-prism-gaps'].files).toContain('tests/native-prism-gaps.mjs')
  })

  it('states newly identified feasible gaps separately from missing native host surfaces', () => {
    const requirements = ledger.channels.flatMap(channel => channel.requirements)
    const gaps = requirements.filter(item => item.status === 'portable-gap')
    const boundaries = requirements.filter(item => item.status === 'host-boundary')
    const pending = requirements.filter(item => item.status === 'pending-validation')
    expect(gaps).toHaveLength(0)
    expect(boundaries.length).toBeGreaterThan(0)
    expect(pending.length).toBeGreaterThan(0)
    expect(ledger.channels.find(channel => channel.id === 'swarmI18n')?.requirements.every(item => item.status === 'host-boundary')).toBe(true)
    expect(ledger.channels.find(channel => channel.id === 'mascotBond')?.requirements.every(item => item.status === 'pending-validation')).toBe(true)
  })

  it('matches beta.10 source bytes and real metadata registry when the ignored fixture is present', () => {
    if (!fixturePresent) {
      if (requireFixture) throw new Error('Pinned fixture required; set PRISM_UPSTREAM_CHANNEL_FIXTURE or restore .artifacts/upstream-prism-audit.')
      return
    }
    expect(execFileSync('git', ['-C', fixture, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()).toBe(COMMIT)
    expect(sha256(readFixture('src/channels/channel-specs.cjs'))).toBe(SPEC_SHA256)
    expect(sha256(readFixture('src/channels/registry.cjs'))).toBe(REGISTRY_SHA256)
    expect(ledger.upstream.specs.sha256).toBe(SPEC_SHA256)
    expect(ledger.upstream.registry.sha256).toBe(REGISTRY_SHA256)
    const sourceDigests = PINNED.flatMap(channel => channel.files.map(file => [file, sha256(readFixture(file))] as const))
      .sort(([a], [b]) => a.localeCompare(b))
    const digest = sha256(sourceDigests.map(([file, hash]) => file + '\0' + hash).join('\n'))
    expect(sourceDigests).toHaveLength(120)
    expect(digest).toBe(SOURCES_SHA256)
    expect(ledger.upstream.declaredSourceFiles).toBe(120)
    expect(ledger.upstream.declaredSourcesSha256).toBe(SOURCES_SHA256)
    for (const file of Object.values(EXTRA_SOURCES).flat()) {
      expect(fs.statSync(path.join(fixture, file)).isFile(), file).toBe(true)
    }
    const upstreamRequire = createRequire(path.join(fixture, 'package.json'))
    const realSpecs = upstreamRequire('./src/channels/channel-specs.cjs').CHANNEL_STATIC_SPECS
    expect(realSpecs.map((item: { id: string; channelNumber: number; order: number; tier: string; injectMode: string; files: string[] }) =>
      [item.id, item.channelNumber, item.order, item.tier, item.injectMode, [...item.files]])).toEqual(PINNED.map(item =>
      [item.id, item.channelNumber, item.order, item.tier, item.injectMode, [...item.files]]))
    const registryText = readFixture('src/channels/registry.cjs').toString('utf8')
    const boundIds = [...registryText.matchAll(/bindEntry\(\s*'([^']+)'/g)].map(match => match[1])
    expect(boundIds).toEqual(PINNED.map(item => item.id))
    expect(ledger.channels.flatMap(channel => channel.upstreamFiles)).toHaveLength(120)
  })
})
