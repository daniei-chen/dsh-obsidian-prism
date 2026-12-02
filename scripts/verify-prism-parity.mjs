#!/usr/bin/env node
/**
 * Parity assertions for the Prism port.
 *
 * These guard the specific divergences this port was fixed for, so a later edit cannot
 * silently reintroduce them. Each check names the upstream behaviour it protects and
 * fails the process with a concrete message.
 *
 * Run: node scripts/verify-prism-parity.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(root, rel), 'utf8')

const failures = []
const passes = []

/**
 * Record one assertion outcome.
 * @param {boolean} ok - Whether the assertion holds.
 * @param {string} name - Stable identifier reported to the caller.
 * @param {string} detail - What failed, or what was proven.
 */
function check(ok, name, detail) {
  if (ok) passes.push(`${name}: ${detail}`)
  else failures.push(`${name}: ${detail}`)
}

const css = read('packages/client/ui-prism/src/client/styles/prism-core.css')
const engine = read('packages/client/ui-prism/src/client/runtime/ripple-engine.ts')
const enhancer = read('packages/client/ui-prism/src/client/runtime/workbench-enhancer.ts')
const pluginManifest = JSON.parse(read('plugin/package.json'))

// 1. Window blur must never freeze the host. Upstream pauses listed elements with
//    `animation-play-state`, and only inside the performance/eco tiers.
const blurGlobalFreeze = /\[data-ag-cs-win-blur="1"\][^{]*\*/.test(css)
check(
  !blurGlobalFreeze,
  'win-blur-no-global-freeze',
  blurGlobalFreeze
    ? 'a win-blur selector still reaches `*`; window blur would freeze host animation'
    : 'no win-blur selector reaches `*`',
)

const blurInBackdropRule = /\[data-ag-cs-win-blur="1"\][\s\S]{0,200}?backdrop-filter\s*:\s*none/.test(css)
check(
  !blurInBackdropRule,
  'win-blur-keeps-material',
  blurInBackdropRule
    ? 'window blur still disables backdrop-filter'
    : 'window blur leaves backdrop-filter intact',
)

// 2. Upstream ships zero step-timed animations; every stepped keyframe reads as judder.
const steppedAnimations = [...css.matchAll(/\bsteps\(/g)]
check(
  steppedAnimations.length === 0,
  'no-stepped-animations',
  steppedAnimations.length === 0
    ? '0 `steps()` timing functions'
    : `${steppedAnimations.length} \`steps()\` timing function(s) remain`,
)

// 3. The idle glyph field must be shaped by the cloud mask and the per-cell breath.
//    Without both factors the field renders as a uniform wall of characters.
check(
  /cloudClearAt/.test(engine) && /breathAt/.test(engine),
  'idle-field-modulation',
  /cloudClearAt/.test(engine) && /breathAt/.test(engine)
    ? 'cloud mask and breath modulation are present'
    : 'cloud mask or breath modulation is missing',
)

const alphaUsesModulation = /alpha[\s\S]{0,240}?cloudMul[\s\S]{0,120}?breathMul/.test(engine)
check(
  alphaUsesModulation,
  'idle-alpha-uses-modulation',
  alphaUsesModulation
    ? 'glyph alpha is multiplied by both modulation factors'
    : 'glyph alpha bypasses the cloud/breath product',
)

// `nebBoost` is a colour contribution upstream; adding it to alpha brightens the
// whole field and breaks the pale idle look.
const nebulaInAlpha = /\(baseAlpha \+ hVal \* RIPPLE_CONFIG\.waveAlpha \+ nebBoost\)/.test(engine)
check(
  !nebulaInAlpha,
  'nebula-not-in-alpha',
  nebulaInAlpha
    ? 'nebula boost is still added to glyph alpha'
    : 'nebula light stays out of the alpha product',
)

// 4. The published plugin must target the Harness generation it was verified against.
const engineRange = pluginManifest.dsh?.engines?.dsh ?? ''
check(
  /0\.2\.2-rc\.5/.test(engineRange),
  'plugin-targets-verified-harness',
  engineRange === ''
    ? 'plugin manifest declares no dsh engine range'
    : `dsh engine range pins ${engineRange}`,
)

const injectEdges = pluginManifest.dsh?.client?.inject ?? []
check(
  injectEdges.length > 0,
  'plugin-declares-client-edges',
  `${injectEdges.length} client package edges declared`,
)

// 5. The blur attribute is still published for the runtime controllers, which use it to
//    pause Prism's own canvases; only its CSS side effects were removed.
const blurStillPublished = /win-blur/.test(enhancer)
check(
  blurStillPublished,
  'blur-attribute-still-driven',
  blurStillPublished
    ? 'the runtime still owns the blur attribute for its own canvas pausing'
    : 'the runtime no longer publishes the blur attribute',
)

// 6. Host anchors must stay on the shipped `data-slot` contract. The Antigravity
//    attributes this port inherited (`data-model-selector-root`, `data-session-row`)
//    appear zero times in the official bundle, so losing these selectors silently
//    disables a whole channel without any error.
const modelGlyphs = read('packages/client/ui-prism/src/client/runtime/model-glyphs.ts')
const usesModelSeat = /\[data-slot="conversation\.input\.model"\]/.test(modelGlyphs)
check(
  usesModelSeat,
  'model-glyph-uses-host-seat',
  usesModelSeat
    ? 'model glyphs resolve the button through the host model seat'
    : 'model glyphs no longer query the host model seat; the Antigravity selector is empty there',
)

const usesRowKeys = /\[role="treeitem"\]\[data-row-key\]/u.test(enhancer)
check(
  usesRowKeys,
  'sidebar-rows-use-host-markers',
  usesRowKeys
    ? 'sidebar rows are resolved through role + data-row-key'
    : 'sidebar rows fall back to [data-session-row], which the shipped shell never sets',
)

// Selection moves through `aria-selected`; without it in the filter the observer cannot
// retrigger, so the glide indicator would stay stale even with correct selectors.
const observesHostSelection = /attributeFilter:\s*\[[^\]]*'aria-selected'/u.test(enhancer)
check(
  observesHostSelection,
  'selection-observer-follows-host',
  observesHostSelection
    ? 'the observer watches aria-selected'
    : 'the observer ignores aria-selected, so host selection changes go unseen',
)

for (const line of passes) console.log(`ok   ${line}`)
for (const line of failures) console.error(`FAIL ${line}`)
console.log(`\n${passes.length} passed, ${failures.length} failed`)
if (failures.length > 0) process.exitCode = 1
