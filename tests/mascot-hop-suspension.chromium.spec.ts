/** Real CSS animation timelines on about:blank; no Host or OS coverage fixture. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import type * as RigModule from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'

const source = readFileSync(new URL('../src/theme/client/runtime/upstream-mascot-hop-transition.cjs', import.meta.url), 'utf8')
let browser: Browser, page: Page
beforeAll(async () => { browser = await chromium.launch({ headless: true }) })
beforeEach(async () => { page = await browser.newPage() })
afterEach(async () => { await page?.close() })
afterAll(async () => { await browser?.close() })

it.each(['initially-covered', 'mid-dive', 'hidden'] as const)('keeps real delayed CSS, pseudo-elements and anchor logic aligned when %s', async mode => {
  const result = await page.evaluate(async ({ source, mode }) => {
    const module = { exports: undefined as any }; new Function('module', source)(module)
    const api = module.exports()
    let hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    document.body.innerHTML = '<div id="from" style="width:400px;height:100px"></div><div id="to" style="margin-left:450px;width:400px;height:100px"></div>'
    const from = document.getElementById('from')!, to = document.getElementById('to')!
    const stage = document.createElement('div'); stage.className = 'ag-cs-dual-stage'
    stage.innerHTML = '<div class="ag-v2-mascot-actor"><canvas class="ag-v2-mascot-canvas"></canvas></div>'.repeat(2)
      + '<canvas class="ag-v2-mini-crab-canvas"></canvas><div class="ag-v2-habitat-prop"></div>'
    from.append(stage)
    const css = document.createElement('style'); css.textContent = '.ag-v2-mascot-actor::after{content:"";display:block;width:20px;height:4px;background:black}'; document.head.append(css)
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    const settleCss = async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) }
    const suspend = (on: boolean) => {
      if (mode === 'hidden') {
        hidden = on; document.dispatchEvent(new Event('visibilitychange'))
      } else {
        if (on) document.documentElement.setAttribute('data-prism-motion-occluded', '1')
        else document.documentElement.removeAttribute('data-prism-motion-occluded')
        window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
      }
    }
    const snapshot = () => stage.getAnimations({ subtree: true }).map(a => ({ name: (a as CSSAnimation).animationName,
      time: Number(a.currentTime), playState: a.playState, animation: a }))
    let commits = 0, completes = 0
    try {
      if (mode === 'initially-covered') suspend(true)
      const hop = api.runMascotHopTransition({ stageEl: stage, fromAnchor: from, toAnchor: to, reducedMotion: false,
        onCommitAnchor() { commits++; to.append(stage) }, onComplete() { completes++ } })
      if (mode !== 'initially-covered') { await settleCss(); await wait(40); suspend(true) }
      await settleCss()
      const paused = snapshot(), phase = api.getTransitionState().phase
      await wait(650)
      const frozen = snapshot(), held = { commits, completes, phase: api.getTransitionState().phase, sameParent: stage.parentElement === from }
      suspend(false)
      // Chromium can spend a frame applying the pending CSS play operation
      // at time zero. Require actual progress on the same dive before commit.
      const resumedAt = performance.now()
      let resumed = snapshot()
      while (!commits && performance.now() - resumedAt < hop.diveMs
        && !resumed.some((a, i) => a.playState === 'running' && a.time > paused[i]?.time)) {
        await new Promise(requestAnimationFrame)
        resumed = snapshot()
      }
      const immediate = { commits, phase: api.getTransitionState().phase }
      await wait(hop.diveMs + hop.popMs + 400)
      const completed = { commits, completes, active: api.getTransitionState().active, sameParent: stage.parentElement === to }
      return { mode, phase, paused: paused.map(({ animation, ...rest }) => rest), frozen: frozen.map(({ animation, ...rest }) => rest),
        resumed: resumed.map(({ animation, ...rest }) => rest), sameAnimationObjects: paused.every((a, i) => a.animation === resumed[i]?.animation), held, immediate, completed }
    } finally { api.dispose(document); css.remove(); stage.remove() }
  }, { source, mode })
  expect(result.phase).toBe('dive-flip-out')
  expect(result.paused.length).toBeGreaterThanOrEqual(6)
  expect(result.paused.some(a => a.name === 'ag-prism-hop-shadow-out')).toBe(true)
  for (let i = 0; i < result.paused.length; i++) {
    expect(result.paused[i].playState).toBe('paused')
    expect(result.frozen[i].playState).toBe('paused')
    expect(Math.abs(result.frozen[i].time - result.paused[i].time)).toBeLessThan(1)
  }
  expect(result.held).toEqual({ commits: 0, completes: 0, phase: 'dive-flip-out', sameParent: true })
  expect(result.sameAnimationObjects).toBe(true)
  expect(result.resumed.some((a, i) => a.playState === 'running' && a.time > result.paused[i].time)).toBe(true)
  expect(result.immediate).toEqual({ commits: 0, phase: 'dive-flip-out' })
  expect(result.completed).toEqual({ commits: 1, completes: 1, active: false, sameParent: true })
})

async function loadRig() {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/theme/client/runtime/upstream-dual-mascot-rig.js', import.meta.url))],
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'rigModule',
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
}

it('holds all 14 animations when a covered new-session dive reparents the lit stage to body', async () => {
  await loadRig()
  await page.addStyleTag({ path: fileURLToPath(new URL('../src/theme/client/styles/prism-core.css', import.meta.url)) })
  const result = await page.evaluate(async () => {
    const { mountDualMascotStage } = (window as typeof window & { rigModule: typeof RigModule }).rigModule
    document.documentElement.setAttribute('data-ag-cs-style', 'prism')
    document.body.innerHTML = '<div data-composer-card style="position:relative;width:760px;height:100px;margin-top:300px"><div class="ag-cs-mascot-stage ag-cs-dual-stage" data-prism-upstream-mascot></div></div>'
    const stage = document.querySelector<HTMLElement>('.ag-cs-dual-stage')!, oldCard = stage.parentElement!
    const rig = mountDualMascotStage(stage, { mascot: 'quad-minis', reducedMotion: false, pauseOnBlur: false })!
    const hop = rig.getHopBridge()
    const settle = async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) }
    const snapshot = () => stage.getAnimations({ subtree: true }).filter((a): a is CSSAnimation =>
      a instanceof CSSAnimation && a.animationName.startsWith('ag-prism-'))
      .map(a => ({ name: a.animationName, state: a.playState, time: Number(a.currentTime) }))
    try {
      rig.setHabitatPreview('lamp'); await settle()
      document.documentElement.setAttribute('data-prism-motion-occluded', '1')
      window.dispatchEvent(new Event('dsh:prism:motion-visibility')); await settle()
      const fromRect = oldCard.getBoundingClientRect(), draws = rig.getLayoutSnapshot().perf.canvasDraws
      const newCard = document.createElement('div')
      newCard.style.cssText = 'position:relative;width:760px;height:100px;margin-top:500px'
      oldCard.replaceWith(newCard)
      stage.style.position = 'fixed'; document.body.append(stage)
      hop.runMascotHopTransition({ stageEl: stage, fromAnchor: oldCard, fromRect, toAnchor: newCard, reducedMotion: false })
      await settle()
      const initial = snapshot()
      await new Promise(resolve => setTimeout(resolve, 650))
      const held = snapshot(), phase = stage.getAttribute('data-ag-mascot-hop')
      const noDraw = rig.getLayoutSnapshot().perf.canvasDraws === draws
      document.documentElement.removeAttribute('data-prism-motion-occluded')
      window.dispatchEvent(new Event('dsh:prism:motion-visibility')); await settle(); await settle()
      const resumed = snapshot().filter(a => a.name === 'ag-prism-hab-breath')
      return { initial, held, phase, noDraw, resumed }
    } finally { rig.destroy() }
  })
  expect(result.initial).toHaveLength(14)
  expect(result.initial.filter(a => a.name === 'ag-prism-hab-breath')).toHaveLength(2)
  expect(result.initial.filter(a => a.state !== 'paused')).toEqual([])
  expect(result.held).toEqual(result.initial)
  expect(result.phase).toBe('dive-out')
  expect(result.noDraw).toBe(true)
  expect(result.resumed).toHaveLength(2)
  expect(result.resumed.every(a => a.state === 'running' && a.time > 0)).toBe(true)
})

it('continues habitat light on blur and resumes the same rig and roof animations without starting paused content', async () => {
  await loadRig()
  const result = await page.evaluate(async () => {
    const { mountDualMascotStage } = (window as typeof window & { rigModule: typeof RigModule }).rigModule
    const stage = document.createElement('div'); stage.className = 'ag-cs-dual-stage'
    document.body.append(stage)
    const rig = mountDualMascotStage(stage, { mascot: 'quad-minis', reducedMotion: false })!
    const hop = rig.getHopBridge()
    const waitFrames = async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) }
    const cover = (on: boolean) => {
      if (on) document.documentElement.setAttribute('data-prism-motion-occluded', '1')
      else document.documentElement.removeAttribute('data-prism-motion-occluded')
      window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    }
    try {
      rig.setHabitatPreview('lamp')
      const css = document.createElement('style')
      css.textContent = '@keyframes hold {from{opacity:0}to{opacity:1}} .hold{animation:hold 2s infinite paused}'
      document.head.append(css)
      const held = document.createElement('span'); held.className = 'hold'; stage.append(held)
      const animations = () => stage.getAnimations({ subtree: true }) as CSSAnimation[]
      await waitFrames()
      const lights = animations().filter(a => a.animationName === 'ag-prism-hab-breath')
      // A compositor animation may still be pending after two callbacks under load.
      // Observe the running objects, then measure actual progress while blurred.
      await Promise.all(lights.map(a => a.ready))
      const before = lights.map(a => Number(a.currentTime))
      document.documentElement.setAttribute('data-ag-cs-win-blur', '1'); window.dispatchEvent(new Event('blur'))
      const deadline = performance.now() + 500
      const advancing = () => lights.length === 2 && lights.every((a, i) => a.playState === 'running' && Number(a.currentTime) > before[i])
      do { await waitFrames() } while (!advancing() && performance.now() < deadline)
      const continued = advancing()
      hop.runVerticalRoofTransition({ stageEl: stage, direction: 'hop-up', reducedMotion: false })
      await waitFrames(); cover(true); await waitFrames()
      const motion = animations().filter(a => a.animationName !== 'hold')
      const times = motion.map(a => Number(a.currentTime))
      const draws = rig.getLayoutSnapshot().perf.canvasDraws
      await new Promise(resolve => setTimeout(resolve, 600))
      const frozen = motion.every((a, i) => a.playState === 'paused' && Number(a.currentTime) === times[i])
      const phase = hop.getTransitionState().phase, noDraw = draws === rig.getLayoutSnapshot().perf.canvasDraws
      cover(false); await waitFrames(); await waitFrames()
      const resumed = motion.every((a, i) => a.playState === 'running' && Number(a.currentTime) > times[i])
      return { continued, phase, frozen, noDraw, resumed, hasLights: lights.every(a => motion.includes(a)),
        hasRoof: motion.some(a => a.animationName === 'ag-prism-mascot-hop-up'), held: held.getAnimations()[0].playState }
    } finally { rig.destroy() }
  })
  expect(result).toEqual({ continued: true, phase: 'hop-up', frozen: true, noDraw: true, resumed: true,
    hasLights: true, hasRoof: true, held: 'paused' })
})
