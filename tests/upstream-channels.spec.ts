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
  it('maps the supplemental base runtime independently of the addon counts', () => {
    const expected = ['battery-power-guard', 'dom-bus', 'font-customizer', 'holiday-snow-enhancer',
      'reduced-motion-guard', 'ripple-worker', 'strict-input-focus', 'titlebar-overlay']
    expect(ledger.baseRuntime.flatMap(item => item.upstreamFiles)).toEqual([
      ...expected.map(name => `src/runtime/${name}.js`),
      'motion-engine.js', 'animated-icons.js', 'stream-choreography.js',
      'ripple-core.js', 'home-ripple-host.js', 'conv-aura.js', 'prism-rim-canvas.js', 'smooth-caret.js',
    ])
    for (const item of ledger.baseRuntime) {
      expect(states, item.id).toContain(item.status)
      for (const file of item.nativeFiles) nativeFile(file)
      for (const id of item.evidence) expect(ledger.evidence[id], id).toBeDefined()
      if (fixturePresent) for (const file of item.upstreamFiles) expect(readFixture(file).length, file).toBeGreaterThan(0)
    }
  })

  it('pins the portable beta.10 snow coverage shed to its source and owned native canvas', () => {
    const source = ledger.evidence['snow-shed-source']
    expect(source.upstreamFile).toBe('src/runtime/holiday-snow-enhancer.js')
    expect(source.sha256).toBe('c4b6e67040d1cb3e96b87dc8716380668a0e9290098788524be9ada1c1c0d14c')
    const port = fs.readFileSync(path.join(root, 'src/theme/client/runtime/upstream-snow-shed.cjs'), 'utf8')
    expect(port).toContain(source.sha256)
    expect(port).toContain('measureSnowCoverage')
    expect(port).toContain('MIN_SNOW_LOAD = 0.04')
    expect(port).not.toContain('W.requestAnimationFrame = wR')
    const review = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/snow-enhancer-source-review.json'), 'utf8'))
    expect(review.completeParity).toBe(false)
    expect(review.upstream.sha256).toBe(source.sha256)
    expect(review.upstream.lines).toBe(797)
    let next = 1
    const lines = fixturePresent ? readFixture(source.upstreamFile).toString('utf8').split('\n') : []
    if (lines.at(-1) === '') lines.pop()
    for (const segment of review.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const file of segment.nativeFiles) nativeFile(file)
      if (fixturePresent) expect(sha256(Buffer.from(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))).toBe(segment.sha256)
      next = segment.endLine + 1
    }
    expect(next).toBe(review.upstream.lines + 1)
    expect(review.segments.find((segment: { id: string }) => segment.id === 'activity-pacing-and-geometry').mapping)
      .toContain('200ms wheel/scroll window')
    if (fixturePresent) expect(sha256(readFixture(source.upstreamFile))).toBe(source.sha256)
  })

  it('pins all DOM bus source segments and keeps unscheduled behavior visible in the audit', () => {
    const file = 'src/runtime/dom-bus.js'
    const review = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/dom-bus-source-review.json'), 'utf8'))
    expect(review.completeParity).toBe(false)
    expect(review.upstream).toMatchObject({
      file, lines: 632, sha256: '15c82435c6847c3c0b1c08c3788231abd126d2e854709248aca22018365db8b7',
    })
    const source = fixturePresent ? readFixture(file) : undefined
    if (source) expect(sha256(source)).toBe(review.upstream.sha256)
    const lines = source?.toString('utf8').split('\n')
    let next = 1
    for (const segment of review.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
      for (const file of segment.nativeFiles) nativeFile(file)
      if (lines) expect(sha256(Buffer.from(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))).toBe(segment.sha256)
      next = segment.endLine + 1
    }
    expect(next).toBe(633)
    expect(review.segments.find((segment: { id: string }) => segment.id === 'priority-task-and-chunk-scheduler'))
      .toMatchObject({ status: 'adapted-with-differences', nativeFiles: expect.arrayContaining(['src/theme/client/runtime/dom-tasks.ts']) })
    expect(review.segments.find((segment: { id: string }) => segment.id === 'mutation-subscriptions').status).toBe('adapted-with-differences')
  })

  it('records source segments and native differences without claiming all-upstream parity', () => {
    for (const [evidenceId, expectedCount] of [
      ['wallpaper-optics-director-review', 29],
      ['wallpaper-legacy-config-review', 11],
    ] as const) {
      const evidence = ledger.evidence[evidenceId]
      const review = JSON.parse(fs.readFileSync(path.join(root, evidence.files[0]!), 'utf8'))
      expect(review.completeParity).toBe(false)
      expect(review.upstream.commit).toBe(COMMIT)
      expect(review.coverage).toMatchObject({ declared: expectedCount, mapped: true, missing: [] })
      expect(review.sourceFiles).toHaveLength(expectedCount)
      for (const source of review.sourceFiles) {
        const bytes = readFixture(source.file)
        expect(sha256(bytes)).toBe(source.sha256)
        expect(source.bytes).toBe(bytes.length)
        expect(source.nativeFiles.length).toBeGreaterThan(0)
        for (const file of source.nativeFiles) nativeFile(file)
        expect(review.kind).toBe('source-behavior-review')
        expect(source.status).not.toBe('mapped-for-review')
        if (source.status === 'retained-asset') {
          expect(source.assetByteMatch).toBe(true)
          expect(sha256(fs.readFileSync(path.join(root, source.nativeFiles[0])))).toBe(source.sha256)
        } else {
          let next = 1
          const lines = bytes.toString('utf8').split('\n')
          for (const segment of source.segments) {
            expect(segment.startLine).toBe(next)
            expect(segment.mapping.length).toBeGreaterThan(50)
            expect(segment.status).toBe('adapted-with-differences')
            expect(sha256(Buffer.from(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))).toBe(segment.sha256)
            next = segment.endLine + 1
          }
          expect(next).toBe(source.lines + 1)
        }
      }
    }
    expect(requirement('wallpaper', 'optics-runtime-and-director').evidence)
      .toContain('wallpaper-optics-director-review')
    expect(requirement('wallpaper', 'legacy-config-import-and-recipe-contracts').evidence)
      .toContain('wallpaper-legacy-config-review')
    expect(ledger.baseRuntime.find(item => item.id === 'dom-observation')?.evidence).toContain('dom-observation')
    expect(ledger.completeParity).toBe(false)
  })

  it('covers the fixed 26 registry identities, fractional channel numbers, order and declared source paths', () => {
    expect(ledger.upstream.commit).toBe(COMMIT)
    expect(ledger.completeParity).toBe(false)
    expect(ledger.channels).toHaveLength(26)
    expect(new Set(ledger.channels.map(channel => channel.id)).size).toBe(26)
    expect(ledger.channels.flatMap(channel => channel.upstreamFiles)).toHaveLength(120)
    const requirements = ledger.channels.flatMap(channel => channel.requirements)
    expect(requirements).toHaveLength(59)
    expect(Object.fromEntries(states.map(state => [state, requirements.filter(item => item.status === state).length])))
      .toEqual({
        'portable-implemented': 45,
        'native-owned': 4,
        'host-boundary': 10,
        'portable-gap': 0,
        'pending-validation': 0,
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
    expect(requirement('telemetry', 'vial-popovers-and-speed-card').upstreamFiles)
      .toContain('vendor/pulse-dashboard/sidecars/panel/rate-quality.mjs')
    expect(requirement('telemetry', 'vial-popovers-and-speed-card').nativeFiles)
      .toContain('src/theme/client/runtime/telemetry-core.ts')
    expect(requirement('telemetry', 'vial-popovers-and-speed-card').limitation)
      .toContain('five-sample MAD classifier')
    expect(requirement('telemetry', 'vial-popovers-and-speed-card').nativeFiles)
      .toContain('src/theme/client/runtime/native-rate-source.ts')
    const taskUsage = requirement('telemetry', 'native-quota-and-subagents')
    expect(taskUsage.status).toBe('native-owned')
    expect(taskUsage.upstreamFiles).toContain('vendor/pulse-dashboard/sidecars/panel/task-usage.mjs')
    expect(taskUsage.upstreamFiles).toContain('vendor/pulse-dashboard/sidecars/panel/delegated-usage.mjs')
    expect(taskUsage.nativeFiles).toContain('src/theme/client/runtime/native-task-usage.ts')
    expect(taskUsage.evidence).toContain('pulse-task-usage-unit-specs')
    expect(ledger.evidence['pulse-task-usage-unit-specs'].limit).toContain('no installed test fabricates a native subagent tree')
    const taskUsageEvidence = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/native-task-usage.json'), 'utf8'))
    expect(taskUsageEvidence.upstream.taskUsage.sha256).toBe('a0dfc191e6f811375e4a2a728db866cd9598c2ab2038d965c00857238cbcbb11')
    expect(taskUsageEvidence.upstream.delegatedUsage.sha256).toBe('101692c4461998976fc38829d93538b9ce882264501ce1dc4604225bb680dcd7')
    expect(taskUsageEvidence.mapping.coverage).toContain('cycle protection')
    if (fixturePresent) {
      expect(sha256(readFixture(taskUsageEvidence.upstream.taskUsage.file))).toBe(taskUsageEvidence.upstream.taskUsage.sha256)
      expect(sha256(readFixture(taskUsageEvidence.upstream.delegatedUsage.file))).toBe(taskUsageEvidence.upstream.delegatedUsage.sha256)
    }
    const notice = fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8')
    expect(notice).toContain('native-task-usage.ts')
    expect(fs.readFileSync(path.join(root, 'NOTICE'), 'utf8')).toContain('Task-usage and delegated-usage behavior adapted')
    for (const [channel, id] of [
      ['prismDock', 'circular-theme-transition'], ['prismDock', 'wallpaper-gallery-and-filters'],
      ['wallpaper', 'floating-hud'],
      ['wallpaper', 'authorized-workshop-media'],
    ]) {
      expect(requirement(channel, id).status).toBe('portable-implemented')
      expect(requirement(channel, id).evidence).toContain('native-wallpaper')
    }
    for (const [channel, id] of [
      ['mascot', 'hop-and-winter'],
      ['mascotBond', 'bond-and-codex'], ['prismDock', 'beta10-lazy-casting-panel'],
    ]) {
      expect(requirement(channel, id).status).toBe('portable-implemented')
      expect(requirement(channel, id).evidence).toContain('native-mascot')
    }
    expect(requirement('wallpaper', 'optics-runtime-and-director').status).toBe('portable-implemented')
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
    expect(ledger.evidence['native-wallpaper'].kind).toBe('native-runtime')
    expect(ledger.evidence['native-wallpaper'].files).toContain('docs/upstream-evidence/native-wallpaper.json')
    expect(ledger.evidence['native-wallpaper'].scope).toContain('Thirty-four installed Windows Harness checks')
    const wallpaperRecord = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/native-wallpaper.json'), 'utf8'))
    expect(wallpaperRecord.checks).toHaveLength(34)
    expect(wallpaperRecord.errors).toEqual([])
    expect(wallpaperRecord.evidence.seasonalIdle).toMatchObject({
      heldFrame: true, pointerResumed: true, keyboardResumed: true, sameCanvas: true,
    })
    expect(wallpaperRecord.evidence.snowShed.released).toBe(true)
    expect(wallpaperRecord.evidence.snowShed.painted).toBeGreaterThan(0)
    expect(wallpaperRecord.evidence.snowShed.coverage.coverage).toBeGreaterThanOrEqual(.04)
    expect(wallpaperRecord.evidence.inactiveRecipeImport).toMatchObject({
      selectedFromGallery: true, sourceWasInactiveAtStartup: true,
      recipeRestored: true, framingRestored: true, decoded: true,
    })
    const optics = requirement('wallpaper', 'optics-runtime-and-director')
    expect(optics.status).toBe('portable-implemented')
    expect(optics.nativeFiles).toContain('src/theme/shared/wallpaper-optical-presets.ts')
    expect(optics.limitation).toContain('distinct from recipe-store PRESET_PROFILES')
    const runtimeDom = ledger.evidence['wallpaper-runtime-dom-review']
    expect(optics.evidence).toContain('wallpaper-runtime-dom-review')
    const runtimeDomReview = JSON.parse(fs.readFileSync(path.join(root, runtimeDom.files[0]!), 'utf8'))
    expect(runtimeDomReview).toMatchObject({ lineCount: 482, completeParity: false, sha256: runtimeDom.sha256 })
    if (fixturePresent) {
      const source = readFixture('vendor/wallpaper/runtime-dom.js')
      const lines = source.toString('utf8').trimEnd().split('\n')
      expect(sha256(source)).toBe(runtimeDom.sha256)
      expect(lines).toHaveLength(runtimeDomReview.lineCount)
      let nextLine = 1
      for (const segment of runtimeDomReview.segments) {
        expect(segment.startLine).toBe(nextLine)
        expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
        expect(sha256(Buffer.from(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))).toBe(segment.sha256)
        for (const file of segment.nativeFiles) nativeFile(file)
        nextLine = segment.endLine + 1
      }
      expect(nextLine).toBe(lines.length + 1)
    }
    const atmosphere = JSON.parse(fs.readFileSync(path.join(root, ledger.evidence['native-wallpaper-atmosphere'].files[0]!), 'utf8'))
    expect(optics.evidence).toContain('native-wallpaper-atmosphere')
    expect(atmosphere.installedFiles).toHaveLength(18)
    expect(atmosphere.wallpaper.evidence.proceduralAtmosphere.paintedPixels).toBeGreaterThan(0)
    expect(atmosphere.live.evidence.switched.sameCanvas).toBe(true)
    const slots = requirement('wallpaper', 'legacy-config-import-and-recipe-contracts')
    expect(slots.status).toBe('portable-implemented')
    expect(slots.upstreamFiles).toContain('vendor/wallpaper/recipe-store.mjs')
    expect(slots.nativeFiles).toContain('src/theme/shared/wallpaper-recipes.ts')
    expect(ledger.evidence['wallpaper-recipe-store-review'].sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(ledger.evidence['wallpaper-recipe-store-review'].scope).toContain('actual renderer/service/Dock consumers')
    expect(ledger.evidence['wallpaper-recipe-store-review'].scope).toContain('not active automatic theme switching')
    expect(ledger.evidence['wallpaper-recipe-store-review'].nativeFiles).toContain('src/theme/host/wallpaper-config-file.ts')
    if (fixturePresent) {
      expect(sha256(readFixture('vendor/wallpaper/recipe-store.mjs')))
        .toBe(ledger.evidence['wallpaper-recipe-store-review'].sha256)
      const review = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/wallpaper-recipe-store-review.json'), 'utf8'))
      const source = readFixture('vendor/wallpaper/recipe-store.mjs').toString('utf8')
      const lines = source.split('\n').slice(0, -1)
      expect(review.lineCount).toBe(573)
      expect(lines).toHaveLength(review.lineCount)
      let nextLine = 1
      for (const segment of review.segments) {
        expect(segment.startLine).toBe(nextLine)
        expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
        expect(sha256(Buffer.from(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))).toBe(segment.sha256)
        for (const file of segment.nativeFiles) nativeFile(file)
        nextLine = segment.endLine + 1
      }
      expect(nextLine).toBe(lines.length + 1)
      const directExports = [...source.matchAll(/^export (?:const|function) (\w+)/gm)].map(match => match[1])
      const forwarded = source.match(/export \{([^}]+)\};/s)?.[1].split(',').map(value => value.trim()).filter(Boolean) ?? []
      expect(review.exports.flatMap((group: { exports: string[] }) => group.exports).sort())
        .toEqual([...directExports, ...forwarded].sort())
      expect(review.exports).toHaveLength(11)
      for (const consumer of review.consumers) {
        expect(sha256(readFixture(consumer.file))).toBe(consumer.sha256)
        for (const anchor of consumer.anchors) expect(readFixture(consumer.file).toString('utf8')).toContain(anchor)
      }
      expect(review.artworkLifecycle.map((entry: { file: string }) => entry.file)).toEqual([
        'vendor/wallpaper/media-recipe-store.mjs',
        'vendor/wallpaper/media-preset-store.mjs',
        'vendor/wallpaper/media-preset-lifecycle.mjs',
      ])
      for (const entry of review.artworkLifecycle) {
        const bytes = readFixture(entry.file)
        const sourceLines = bytes.toString('utf8').split('\n').slice(0, -1)
        expect(sha256(bytes)).toBe(entry.sha256)
        expect(sourceLines).toHaveLength(entry.lines)
        let startLine = 1
        for (const segment of entry.segments) {
          expect(segment.startLine).toBe(startLine)
          expect(segment.endLine).toBeGreaterThanOrEqual(startLine)
          expect(sha256(Buffer.from(sourceLines.slice(startLine - 1, segment.endLine).join('\n')))).toBe(segment.sha256)
          for (const file of segment.nativeFiles) nativeFile(file)
          startLine = segment.endLine + 1
        }
        expect(startLine).toBe(sourceLines.length + 1)
      }
    }
  })

  it('pins the beta.10 wallpaper preset fields that have no runtime renderer consumer', () => {
    const review = ledger.evidence['wallpaper-dormant-preset-fields']
    expect(review.kind).toBe('source-review')
    expect(review.upstreamFiles).toEqual([
      'vendor/wallpaper/media-preset-store.mjs',
      'vendor/wallpaper/media-preset-lifecycle.mjs',
      'vendor/wallpaper/optics-vars-applier.js',
      'vendor/wallpaper/wallpaper-runtime.js',
      'vendor/wallpaper/stage-bridge.js',
    ])
    expect(Object.keys(review.sha256)).toEqual(review.upstreamFiles)
    for (const file of review.upstreamFiles) expect(review.sha256[file]).toMatch(/^[a-f0-9]{64}$/)
    expect(review.scope).toContain('no runtime renderer consumes')
    expect(review.limit).toContain('not native UI acceptance')
    if (fixturePresent) {
      for (const file of review.upstreamFiles) expect(sha256(readFixture(file))).toBe(review.sha256[file])
    }
  })

  it('states newly identified feasible gaps separately from missing native host surfaces', () => {
    const requirements = ledger.channels.flatMap(channel => channel.requirements)
    const gaps = requirements.filter(item => item.status === 'portable-gap')
    const boundaries = requirements.filter(item => item.status === 'host-boundary')
    const pending = requirements.filter(item => item.status === 'pending-validation')
    expect(gaps).toHaveLength(0)
    expect(boundaries.length).toBeGreaterThan(0)
    expect(pending).toHaveLength(0)
    expect(ledger.channels.find(channel => channel.id === 'swarmI18n')?.requirements.every(item => item.status === 'host-boundary')).toBe(true)
    expect(ledger.channels.find(channel => channel.id === 'mascotBond')?.requirements.every(item => item.status === 'portable-implemented')).toBe(true)
    expect(ledger.baseRuntime.find(item => item.id === 'seasonal-snow')?.status).toBe('portable-implemented')
    expect(ledger.baseRuntime.find(item => item.id === 'dom-observation')?.status).toBe('portable-implemented')
    expect(ledger.baseRuntime.find(item => item.id === 'seasonal-snow')?.limitation).toContain('snow-coverage sampling')
    const current = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/native-v0.0.16.json'), 'utf8'))
    expect(current).toMatchObject({ version: '0.0.16', completeParity: false, nativeFunctionalChecks: 86,
      unit: { files: 152, tests: 1520, pinnedFixtureRequired: true } })
    expect(current.installedFiles).toHaveLength(18)
    const groups = ['wallpaper', 'mascot', 'boundaries', 'queue', 'live', 'browser', 'perf']
    expect(groups.map(id => current[id].checks.length)).toEqual([45, 8, 12, 7, 3, 6, 5])
    for (const id of groups) expect(current[id].errors).toEqual([])
    expect(current.wallpaper.evidence.seasonalIdle).toMatchObject({ continuedAfterIdle: true,
      continuedAfterBlur: true, sameCanvas: true, coverageFixture: { continuedAt79: true, pausedAt80: true, resumedAt20: true } })
    const geometry = JSON.parse(fs.readFileSync(path.join(root, 'docs/upstream-evidence/window-motion-policy.json'), 'utf8'))
    expect(geometry.win32.errors).toEqual([])
    expect(geometry.win32.samples.foregroundUnchanged).toBe(true)
    expect(geometry.threshold).toBe(.8)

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
