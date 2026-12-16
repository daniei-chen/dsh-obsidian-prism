// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import {
  ANIMATED_ICON_NAMES,
  createAnimatedIconSvg,
  ICON_ALIASES,
  ICON_SPECS,
  resolveAnimatedIconName,
} from '../src/theme/client/runtime/animated-icons.ts'
import { AnimatedIcon } from '../src/theme/client/ui/AnimatedIcon.tsx'
import {
  bindMicroInteractions,
  drawStroke,
  getMotionTier,
  glideIndicator,
  hasLinearCss,
  invalidateExclusionCache,
  isThoughtExcluded,
  prefersReducedMotion,
  resolveMotionTier,
  SPRING_PRESETS,
  spring,
  springLinear,
  stagger,
  syncSpringCssVars,
  triggerIcon,
} from '../src/theme/client/runtime/motion-engine.ts'
import {
  CAUSTIC_RUN_MIN_MS,
  MotionChoreographyController,
} from '../src/theme/client/runtime/motion-choreography.ts'

describe('Feature #21b-1 & #21b-2: 4-Tier Motion Engine, Choreography & 22 Animated Icons', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.head.replaceChildren()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-motion')
    document.documentElement.style.cssText = ''
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('settles while the native stop button is present and still observes real stop/send transitions', async () => {
    document.body.innerHTML = '<div data-composer-card><button aria-label="停止"><svg></svg></button></div>'
    const controller = new MotionChoreographyController(document)
    const config = { enabled: true, effectiveMotion: 'standard', performanceMode: 'balanced', composerRestyle: true } as const
    try {
      controller.configure(config)
      controller.attach()
      const button = document.querySelector('button')!
      expect(button.hasAttribute('data-composer-stop')).toBe(true)
      const pass = vi.spyOn(controller, 'syncPass')
      await vi.advanceTimersByTimeAsync(100)
      pass.mockClear()
      await vi.advanceTimersByTimeAsync(1000)
      expect(pass).not.toHaveBeenCalled()

      button.setAttribute('aria-label', '发送')
      await vi.advanceTimersByTimeAsync(100)
      expect(button.hasAttribute('data-composer-stop')).toBe(false)
      button.setAttribute('aria-label', '停止')
      await vi.advanceTimersByTimeAsync(100)
      expect(button.hasAttribute('data-composer-stop')).toBe(true)
      pass.mockClear()
      await vi.advanceTimersByTimeAsync(1000)
      expect(pass).not.toHaveBeenCalled()
    } finally { controller.destroy() }
  })

  it('solves analytical damped spring curves across underdamped, overdamped, critically damped, and LRU eviction', () => {
    expect(Object.keys(SPRING_PRESETS)).toEqual([
      'snappy',
      'bouncy',
      'default',
      'gentle',
      'micro',
      'indicator',
    ])

    const under = springLinear('snappy')
    expect(under.easing.startsWith('linear(0,')).toBe(true)
    expect(under.samples).toHaveLength(40)
    expect(under.samples[0]).toBe(0)
    expect(under.samples[39]).toBe(1)
    expect(under.solveAt(0)).toBe(0)
    expect(springLinear('snappy')).toBe(under) // cache hit

    const over = springLinear({ stiffness: 100, damping: 300, mass: 1, velocity: 2, sampleCount: 16 })
    expect(over.samples).toHaveLength(16)
    expect(over.solveAt(-1)).toBe(0)
    expect(over.solveAt(0.1)).toBeGreaterThan(0)

    const critical = springLinear({ stiffness: 100, damping: 20, mass: 1, velocity: 0 })
    expect(critical.solveAt(0)).toBe(0)
    expect(critical.solveAt(0.2)).toBeGreaterThan(0)

    const nanCurve = springLinear({ stiffness: Number.NaN, damping: Number.NaN, mass: Number.NaN, velocity: Number.NaN })
    expect(nanCurve.samples.every(n => Number.isFinite(n))).toBe(true)
    expect(nanCurve.easing).not.toContain('NaN')

    const infCurve = springLinear({ stiffness: Infinity, damping: -Infinity, mass: Infinity })
    expect(infCurve.samples.every(n => Number.isFinite(n))).toBe(true)
    expect(infCurve.easing.startsWith('linear(0,')).toBe(true)

    // Exceed 64-entry LRU bound
    for (let i = 0; i < 70; i += 1) {
      springLinear({ stiffness: 200 + i, damping: 25, mass: 1 })
    }

    const origCss = globalThis.CSS
    try {
      Object.defineProperty(globalThis, 'CSS', {
        configurable: true,
        value: { supports: vi.fn(() => false) },
      })
      expect(hasLinearCss()).toBe(false)
      syncSpringCssVars(document.documentElement)
      expect(document.documentElement.style.getPropertyValue('--ag-spring-snappy')).toBe(
        'cubic-bezier(0.22, 1.25, 0.36, 1)',
      )

      Object.defineProperty(globalThis, 'CSS', {
        configurable: true,
        value: undefined,
      })
      expect(hasLinearCss()).toBe(true)
      syncSpringCssVars()
      expect(document.documentElement.style.getPropertyValue('--ag-spring-indicator')).toContain('linear(')
    } finally {
      Object.defineProperty(globalThis, 'CSS', { configurable: true, value: origCss })
    }
  })

  it('resolves 4 motion tiers with data-ag-cs-motion priority and off always winning', () => {
    const origMatchMedia = globalThis.matchMedia
    try {
      Object.defineProperty(globalThis, 'matchMedia', {
        configurable: true,
        value: vi.fn(() => ({ matches: true })),
      })
      expect(prefersReducedMotion()).toBe(true)
      expect(prefersReducedMotion(false)).toBe(false)

      // No attribute -> falls back to OS reduced motion -> off; explicit false overrides OS reduced motion
      expect(getMotionTier()).toBe('off')
      expect(getMotionTier(false)).toBe('ultra')

      // ignoreReducedMotion=true stamps standard on root -> must win over OS reduced motion
      document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
      expect(getMotionTier()).toBe('standard')

      // motionLevel='off' ALWAYS wins
      document.documentElement.setAttribute('data-ag-cs-motion', 'off')
      expect(getMotionTier()).toBe('off')
      expect(getMotionTier(false)).toBe('off')
      expect(getMotionTier(true)).toBe('off')
      expect(getMotionTier('subtle')).toBe('subtle')

      expect(resolveMotionTier({ reducedMotion: true })).toBe('off')
      expect(resolveMotionTier({ reducedMotion: false, motionTier: 'bouncy' as never })).toBe('off')
      expect(resolveMotionTier({ reducedMotion: false, motionTier: 'standard' })).toBe('standard')
      expect(resolveMotionTier()).toBe('off')

      Object.defineProperty(globalThis, 'matchMedia', {
        configurable: true,
        value: vi.fn(() => ({ matches: false })),
      })
      document.documentElement.removeAttribute('data-ag-cs-motion')
      expect(getMotionTier()).toBe('ultra')
    } finally {
      Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: origMatchMedia })
    }
  })

  it('handles thought exclusion cache, WAAPI spring, stagger, glideIndicator, drawStroke, triggerIcon, and micro-interactions', async () => {
    // Thought exclusion cache
    expect(isThoughtExcluded(null)).toBe(false)
    const wrap = document.createElement('div')
    wrap.className = 'ag-prism-thought-overlay'
    const inner = document.createElement('button')
    wrap.appendChild(inner)
    document.body.appendChild(wrap)
    expect(isThoughtExcluded(inner)).toBe(true)
    expect(isThoughtExcluded(inner)).toBe(true) // cache hit
    invalidateExclusionCache()
    const ignored = document.createElement('div')
    ignored.setAttribute('data-prism-ignore', '')
    const ignoredChild = document.createElement('span')
    ignored.appendChild(ignoredChild)
    document.body.appendChild(ignored)
    expect(isThoughtExcluded(ignoredChild)).toBe(true)
    expect(isThoughtExcluded(ignoredChild)).toBe(true)

    const plainBox = document.createElement('div')
    const plainChild = document.createElement('span')
    plainBox.appendChild(plainChild)
    document.body.appendChild(plainBox)
    expect(isThoughtExcluded(plainChild)).toBe(false)
    expect(isThoughtExcluded(plainBox)).toBe(false)

    // spring() edge paths: null, excluded, off commitFinal, subtle 2-frame collapse, WAAPI mock
    expect(spring(null, [{ opacity: 0 }, { opacity: 1 }]).durationMs).toBe(0)
    expect(spring(ignoredChild, [{ opacity: 0 }, { opacity: 1 }]).durationMs).toBe(0)

    const box = document.createElement('div')
    document.body.appendChild(box)
    spring(box, { opacity: [0, 1], transform: ['scale(0.9)', 'scale(1)'] }, {
      motionTier: 'off',
      applyReducedFinal: true,
      transformBox: 'view-box',
      transformOrigin: '50% 50%',
    })
    expect(box.style.opacity).toBe('1')
    expect(box.style.transform).toBe('scale(1)')

    // No el.animate fallback
    spring(box, [{ opacity: 0 }, { opacity: 0.5 }, { opacity: 1 }], {
      motionTier: 'subtle',
      fill: 'forwards',
    })
    expect(box.style.opacity).toBe('1')

    // Mock el.animate
    let resolveFin!: () => void
    const mockAnim = {
      finished: new Promise<void>((r) => { resolveFin = r }),
      cancel: vi.fn(),
      commitStyles: vi.fn(),
    } as unknown as Animation
    box.animate = vi.fn(() => mockAnim)
    const h1 = spring(box, [{ opacity: 0 }, { opacity: 1 }], {
      motionTier: 'ultra',
      commitOnFinish: true,
      slot: 's1',
    })
    // Interrupt with commit
    const h2 = spring(box, [{ opacity: 0 }, { opacity: 1 }], {
      motionTier: 'ultra',
      interrupt: 'commit',
      slot: 's1',
      durationMs: 100,
    })
    resolveFin()
    await h2.finished
    h1.cancel()

    // el.animate throws once -> retry succeeds; throws twice -> commitFinal
    box.animate = vi.fn()
      .mockImplementationOnce(() => { throw new Error('linear unsupported') })
      .mockImplementationOnce(() => mockAnim)
    spring(box, [{ opacity: 0 }, { opacity: 1 }], { motionTier: 'ultra', slot: 's2' })

    box.animate = vi.fn(() => { throw new Error('animate failed') })
    spring(box, [{ opacity: '0.2' }, { opacity: '0.9' }], {
      motionTier: 'ultra',
      fill: 'both',
      slot: 's3',
    })
    expect(box.style.opacity).toBe('0.9')

    // stagger()
    const items = [document.createElement('div'), document.createElement('div')]
    items.forEach((it) => {
      it.className = 'stagger-it'
      it.animate = vi.fn(() => mockAnim)
      document.body.appendChild(it)
    })
    const sg = stagger('.stagger-it', (_el, i) => [{ opacity: 0 }, { opacity: 1 / (i + 1) }], {
      motionTier: 'subtle',
      delayStep: 40,
      maxDelay: 120,
    })
    sg.cancelAll()
    await sg.finished
    stagger(items[0], [{ opacity: 0 }, { opacity: 1 }], { motionTier: 'off' })
    stagger(items, [{ opacity: 0 }, { opacity: 1 }], { motionTier: 'ultra' })

    // glideIndicator()
    expect(glideIndicator(null).durationMs).toBe(0)
    expect(glideIndicator(box, null, null, { motionTier: 'off' }).durationMs).toBe(0)
    expect(glideIndicator(box, { left: 0, top: 0, width: 10, height: 10 }, { left: 0, top: 0, width: 0, height: 0 }, { motionTier: 'ultra' }).durationMs).toBe(0)
    // Missing fromRect -> fade scale
    glideIndicator(box, null, { left: 10, top: 10, width: 40, height: 20 }, { motionTier: 'ultra' })
    // Same rect -> noop
    expect(glideIndicator(box, { left: 10, top: 10, width: 40, height: 20 }, { left: 10, top: 10, width: 40, height: 20 }, { motionTier: 'ultra' }).durationMs).toBe(0)
    // Scale + translate
    glideIndicator(box, { left: 0, top: 0, width: 20, height: 10 }, { left: 10, top: 30, width: 40, height: 20 }, { motionTier: 'ultra' })
    // 2-element overload + scaleAxis: false
    const fromEl = document.createElement('div')
    const toEl = document.createElement('div')
    fromEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 20, height: 10, right: 20, bottom: 10, x: 0, y: 0, toJSON: () => ({}) })
    toEl.getBoundingClientRect = () => ({ left: 0, top: 50, width: 40, height: 20, right: 40, bottom: 70, x: 0, y: 50, toJSON: () => ({}) })
    toEl.animate = vi.fn(() => mockAnim)
    glideIndicator(fromEl, toEl, { scaleAxis: false, motionTier: 'ultra' })

    // drawStroke()
    expect(drawStroke(null)).toHaveLength(0)
    const svg = createAnimatedIconSvg(document, 'copy-check')!
    const path = svg.querySelector('.ai-part-check') as SVGPathElement
    path.getTotalLength = () => 22
    path.animate = vi.fn(() => mockAnim)
    document.body.appendChild(svg)
    drawStroke(path, { motionTier: 'off' })
    expect(path.style.strokeDashoffset).toBe('0')
    drawStroke(svg, { motionTier: 'subtle', fadeIn: false })

    // triggerIcon()
    expect(triggerIcon(null).iconName).toBe('')
    const copyBtn = document.createElement('button')
    copyBtn.appendChild(svg)
    document.body.appendChild(copyBtn)
    const trig = triggerIcon(copyBtn, 'check', { motionTier: 'ultra', revertAfterMs: 1600 })
    expect(trig.iconName).toBe('copy-check')
    expect(svg.getAttribute('data-icon-state')).toBe('check')
    vi.advanceTimersByTime(1600)
    expect(svg.getAttribute('data-icon-state')).toBe('copy')
    trig.cancel()
    expect(triggerIcon(copyBtn, 'hover', { motionTier: 'subtle' }).handles).toHaveLength(0)

    const unknownHost = document.createElement('button')
    const unknownIcon = document.createElement('span')
    unknownIcon.setAttribute('data-anim-icon', 'custom-unknown')
    unknownHost.appendChild(unknownIcon)
    document.body.appendChild(unknownHost)
    expect(triggerIcon(unknownHost, 'trigger', { motionTier: 'ultra' }).iconName).toBe('custom-unknown')

    // bindMicroInteractions()
    expect(bindMicroInteractions(null).root).toBe(document)
    const noopBinding = bindMicroInteractions({} as Document)
    expect(noopBinding.unbind).toBeTypeOf('function')
    noopBinding.unbind()
    const binding1 = bindMicroInteractions(document, { motionTier: 'ultra', cooldownMs: 50 })
    const binding2 = bindMicroInteractions(document, { motionTier: 'ultra' })
    expect(binding2).toBe(binding1)

    const gearBtn = document.createElement('button')
    const gearSvg = createAnimatedIconSvg(document, 'settings-gear')!
    gearBtn.appendChild(gearSvg)
    gearBtn.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 32, height: 32, right: 32, bottom: 32, x: 0, y: 0, toJSON: () => ({}),
    })
    document.body.appendChild(gearBtn)
    gearBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    gearBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })) // cooldown hit
    ;(gearBtn as unknown as { matches: () => boolean }).matches = () => true
    gearBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    gearBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    gearBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 })) // non-left ignored
    gearBtn.style.transform = 'translateX(4px)'
    gearBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    // Excluded targets: oversized button, disabled button, editable textarea, composer card
    const bigBtn = document.createElement('button')
    bigBtn.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 500, height: 30, right: 500, bottom: 30, x: 0, y: 0, toJSON: () => ({}),
    })
    document.body.appendChild(bigBtn)
    bigBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    const disBtn = document.createElement('button')
    disBtn.disabled = true
    document.body.appendChild(disBtn)
    disBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    const edBtn = document.createElement('button')
    const ta = document.createElement('textarea')
    edBtn.appendChild(ta)
    document.body.appendChild(edBtn)
    ta.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    edBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    const noSpringBtn = document.createElement('button')
    noSpringBtn.setAttribute('data-no-press-spring', '')
    document.body.appendChild(noSpringBtn)
    noSpringBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    const compBtn = document.createElement('div')
    compBtn.setAttribute('role', 'button')
    compBtn.setAttribute('data-composer-card', '')
    document.body.appendChild(compBtn)
    compBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    // Overdamped (z > 1), critically damped (z == 1), CSS.supports fallback, PropertyIndexedKeyframes scalar & array, 64+ LRU cache
    for (let k = 100; k <= 170; k += 1) {
      springLinear({ stiffness: k, damping: 24, mass: 1 })
    }
    const over = springLinear({ stiffness: 40, damping: 200, mass: 1, velocity: 1 })
    expect(over.durationMs).toBeGreaterThan(0)
    expect(over.solveAt(-0.1)).toBe(0)
    const crit = springLinear({ stiffness: 100, damping: 20, mass: 1, velocity: -1 })
    expect(crit.durationMs).toBeGreaterThan(0)
    expect(crit.solveAt(-0.1)).toBe(0)
    vi.stubGlobal('CSS', { supports: () => false })
    syncSpringCssVars()
    const boxFallback = document.createElement('div')
    document.body.appendChild(boxFallback)
    spring(boxFallback, [{ opacity: 0 }, { opacity: 1 }], { motionTier: 'ultra' })
    boxFallback.animate = vi.fn()
      .mockImplementationOnce(() => { throw new Error('sub err') })
      .mockImplementationOnce(() => ({ finished: undefined, cancel: vi.fn() }))
    spring(boxFallback, [{ opacity: 0 }, { opacity: 1 }], { motionTier: 'subtle' })
    boxFallback.animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation)
    spring(boxFallback, [{ opacity: 0 }, { opacity: 1 }], { motionTier: 'ultra' })
    vi.unstubAllGlobals()
    spring(boxFallback, [undefined] as unknown as Keyframe[], { motionTier: 'off', fill: 'forwards' })
    spring(
      boxFallback,
      { opacity: [0.2, 0.77], offset: [0, 1] },
      { motionTier: 'off', fill: 'forwards', delay: 20 },
    )
    spring(
      boxFallback,
      { opacity: 0.88 },
      { motionTier: 'off', fill: 'forwards', delay: 20 },
    )
    expect(boxFallback.style.opacity).toBe('0.88')
    spring(boxFallback, 'invalid-kf' as unknown as Keyframe[], { motionTier: 'off', fill: 'forwards' })
    spring(null, [{ opacity: 0 }, { opacity: 1 }]).cancel()

    // Thought exclusion plain object without getAttribute (uses className fallback)
    const plainNode = { className: 'ag-prism-thought-overlay', parentElement: null, parentNode: null }
    expect(isThoughtExcluded(plainNode)).toBe(true)

    // Subtle / off skips micro interactions
    binding1.unbind()
    const subBind = bindMicroInteractions(document, { motionTier: 'subtle' })
    gearBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    gearBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    gearBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    subBind.unbind()

    // Extra coverage for bindMicroInteractions, triggerIcon, drawStroke, glideIndicator, stagger
    const bExtra = bindMicroInteractions(document, { motionTier: 'ultra', cooldownMs: 50 })
    const excludedBtn = document.createElement('button')
    excludedBtn.className = 'ag-prism-thought-raw-toggle'
    const excludedIcon = createAnimatedIconSvg(document, 'copy-check')!
    excludedBtn.appendChild(excludedIcon)
    document.body.appendChild(excludedBtn)
    excludedBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    excludedBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    excludedBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))

    const focusMissBtn = document.createElement('button')
    focusMissBtn.appendChild(createAnimatedIconSvg(document, 'search')!)
    ;(focusMissBtn as unknown as { matches: () => boolean }).matches = () => false
    document.body.appendChild(focusMissBtn)
    focusMissBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))

    const relBtn = document.createElement('button')
    const relInner = document.createElement('span')
    relBtn.append(createAnimatedIconSvg(document, 'pin')!, relInner)
    relBtn.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 24, height: 24, right: 24, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
    })
    document.body.appendChild(relBtn)
    relBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: relInner }))
    relBtn.style.transform = 'scale(1.05)'
    relBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    // Non-matching button without animated icon -> findTarget walks up to button without icon
    const plainRoleBtn = document.createElement('div')
    plainRoleBtn.setAttribute('role', 'button')
    const plainSpan = document.createElement('span')
    plainRoleBtn.appendChild(plainSpan)
    plainRoleBtn.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 32, height: 32, right: 32, bottom: 32, x: 0, y: 0, toJSON: () => ({}),
    })
    document.body.appendChild(plainRoleBtn)
    plainSpan.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    // Disabled button with animated icon skipped by onFocus & onDown, tall button skipped by findPressBtn, div[role="button"] no style
    const disIconBtn = document.createElement('button')
    disIconBtn.disabled = true
    ;(disIconBtn as unknown as { matches: () => boolean }).matches = () => true
    disIconBtn.appendChild(createAnimatedIconSvg(document, 'search')!)
    document.body.appendChild(disIconBtn)
    disIconBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    disIconBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    const tallBtn = document.createElement('button')
    tallBtn.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 40, height: 150, right: 40, bottom: 150, x: 0, y: 0, toJSON: () => ({}),
    })
    document.body.appendChild(tallBtn)
    tallBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    const divBtnNoStyle = {
      tagName: 'DIV',
      getAttribute: (k: string) => (k === 'role' ? 'button' : null),
      hasAttribute: () => false,
      querySelector: () => null,
      parentElement: null,
    } as unknown as Element
    expect(triggerIcon(divBtnNoStyle).iconName).toBe('')
    const bareIconNoClosest = {
      tagName: 'svg',
      getAttribute: (k: string) => (k === 'data-anim-icon' ? 'pin' : null),
      querySelectorAll: () => [],
    } as unknown as Element
    expect(triggerIcon(bareIconNoClosest, 'hover', { motionTier: 'ultra' }).iconName).toBe('pin')
    // focusin when target is directly on SVG inside button with focus-visible
    const focusSvgBtn = document.createElement('button')
    const focusSvg = createAnimatedIconSvg(document, 'pin')!
    ;(focusSvg as unknown as { matches: () => boolean }).matches = () => true
    focusSvgBtn.appendChild(focusSvg)
    document.body.appendChild(focusSvgBtn)
    focusSvg.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    // Editor-class button skipped by findPressBtn + bare span (non-button) + button without getBoundingClientRect/style
    const edClsBtn = document.createElement('button')
    edClsBtn.className = 'cm-editor'
    document.body.appendChild(edClsBtn)
    edClsBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    const bareDiv = document.createElement('div')
    document.body.appendChild(bareDiv)
    bareDiv.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    triggerIcon(bareDiv)
    const emptyBtn = document.createElement('button')
    const emptyBtnChild = document.createElement('span')
    emptyBtn.appendChild(emptyBtnChild)
    document.body.appendChild(emptyBtn)
    triggerIcon(emptyBtnChild)
    // Sibling child inside button containing animated icon + button wrapping excluded icon
    const sibBtn = document.createElement('button')
    const sibSpan = document.createElement('span')
    sibBtn.append(sibSpan, createAnimatedIconSvg(document, 'pin')!)
    document.body.appendChild(sibBtn)
    triggerIcon(sibSpan, 'hover')
    const hostWithExcludedChild = document.createElement('div')
    const excludedIc = createAnimatedIconSvg(document, 'pin')!
    excludedIc.setAttribute('data-prism-ignore', '')
    hostWithExcludedChild.appendChild(excludedIc)
    document.body.appendChild(hostWithExcludedChild)
    expect(triggerIcon(hostWithExcludedChild).iconName).toBe('')
    const noRectStyleBtn = document.createElement('button')
    Object.defineProperty(noRectStyleBtn, 'getBoundingClientRect', { configurable: true, value: undefined })
    Object.defineProperty(noRectStyleBtn, 'style', { configurable: true, value: undefined })
    document.body.appendChild(noRectStyleBtn)
    noRectStyleBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    bExtra.unbind()

    // triggerIcon: bare icon outside button, child inside bare icon, custom registry drawStroke defaults
    const bareIcon = document.createElement('span')
    bareIcon.setAttribute('data-anim-icon', 'search')
    const bareIconChild = document.createElement('span')
    bareIcon.appendChild(bareIconChild)
    document.body.appendChild(bareIcon)
    triggerIcon(bareIcon, 'open', { motionTier: 'ultra' })
    triggerIcon(bareIconChild, 'open', { motionTier: 'ultra' })
    triggerIcon(bareIcon, 'trigger', {
      motionTier: 'ultra',
      iconRegistry: {
        search: {
          hover: [],
          trigger: [{ keyframes: [{ opacity: 0 }, { opacity: 1 }], origin: '', drawStroke: true }],
        },
      },
    })
    const pathTrig = triggerIcon(gearSvg.firstElementChild, 'open', { motionTier: 'ultra' })
    pathTrig.cancel()
    triggerIcon(null, 'open').cancel()
    triggerIcon(copyBtn, 'hover', { motionTier: 'subtle' }).cancel()
    const spanWrapHost = document.createElement('button')
    const spanWrap = document.createElement('span')
    spanWrap.setAttribute('data-anim-icon', 'search')
    spanWrap.appendChild(createAnimatedIconSvg(document, 'search')!)
    spanWrapHost.appendChild(spanWrap)
    document.body.appendChild(spanWrapHost)
    triggerIcon(spanWrapHost, 'search', { motionTier: 'ultra' }).cancel()
    const excludedWrapBtn = document.createElement('button')
    excludedWrapBtn.className = 'ag-prism-thought-overlay'
    excludedWrapBtn.appendChild(createAnimatedIconSvg(document, 'pin')!)
    document.body.appendChild(excludedWrapBtn)
    // Trigger directly on child when button itself is excluded
    const excludedInner = document.createElement('span')
    excludedInner.appendChild(createAnimatedIconSvg(document, 'pin')!)
    excludedWrapBtn.appendChild(excludedInner)
    triggerIcon(excludedWrapBtn, 'hover')
    // Non-button div host wrapping [data-anim-icon] where div is excluded
    const excludedDivHost = document.createElement('div')
    excludedDivHost.setAttribute('data-prism-ignore', '')
    const nonExclIc = document.createElement('span')
    nonExclIc.setAttribute('data-anim-icon', 'pin')
    excludedDivHost.appendChild(nonExclIc)
    document.body.appendChild(excludedDivHost)
    triggerIcon(excludedDivHost, 'hover')

    const copyNoParts = document.createElement('button')
    const copySpanIcon = document.createElement('span')
    copySpanIcon.setAttribute('data-anim-icon', 'copy-check')
    copyNoParts.appendChild(copySpanIcon)
    document.body.appendChild(copyNoParts)
    triggerIcon(copyNoParts, 'check', { motionTier: 'ultra', revertAfterMs: 500 })
    triggerIcon(copyNoParts, 'copy', { motionTier: 'ultra', revertAfterMs: 500 })
    triggerIcon(copySpanIcon, 'check', { motionTier: 'ultra' })

    // drawStroke with getTotalLength() => 0, data-path-length fallback, and fadeIn: false + off
    const zeroLenLine = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    ;(zeroLenLine as unknown as { getTotalLength: () => number }).getTotalLength = () => 0
    document.body.appendChild(zeroLenLine)
    drawStroke(zeroLenLine, { motionTier: 'off', fadeIn: false })
    drawStroke(zeroLenLine, { motionTier: 'off', fadeIn: true })
    const attrSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const attrLine = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    attrLine.setAttribute('data-path-length', '44')
    const badAttrLine = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    badAttrLine.setAttribute('data-path-length', 'not-a-num')
    attrSvg.append(attrLine, badAttrLine)
    document.body.appendChild(attrSvg)
    drawStroke(attrSvg, { motionTier: 'ultra', fadeIn: true })
    drawStroke({ matches: () => true, getAttribute: () => null } as unknown as Element, { motionTier: 'ultra' })

    // glideIndicator without options on 2-element overload + empty rect
    glideIndicator(fromEl, toEl)
    const zeroEl = document.createElement('div')
    zeroEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    expect(glideIndicator(fromEl, zeroEl).durationMs).toBe(0)
    const zeroHeightEl = document.createElement('div')
    zeroHeightEl.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 20, height: 0, right: 20, bottom: 0, x: 0, y: 0, toJSON: () => ({}),
    })
    expect(glideIndicator(fromEl, zeroHeightEl).durationMs).toBe(0)
    expect(glideIndicator({} as Element, null, null).durationMs).toBe(0)
    expect(glideIndicator(zeroEl, fromEl).durationMs).toBeGreaterThanOrEqual(0)

    // stagger root without querySelectorAll & null input
    expect(stagger('.none', [], { root: {} as Element })).toHaveLength(0)
    expect(stagger(null, [])).toHaveLength(0)
  })

  it('builds all 22 animated SVG icons via createElementNS and React AnimatedIcon cleanly', () => {
    expect(ANIMATED_ICON_NAMES).toHaveLength(22)
    const specNames = Object.keys(ICON_SPECS)
    expect(specNames).toHaveLength(22)
    expect(specNames).toContain('panel-right')
    expect(specNames).not.toContain('google-spark-orbit')
    for (const [alias, target] of Object.entries(ICON_ALIASES)) {
      expect(resolveAnimatedIconName(alias)).toBe(target)
    }
    expect(resolveAnimatedIconName('does-not-exist')).toBeNull()
    expect(createAnimatedIconSvg(document, 'does-not-exist')).toBeNull()

    for (const name of ANIMATED_ICON_NAMES) {
      const svg = createAnimatedIconSvg(document, name, {
        size: 18,
        strokeWidth: 2,
        active: true,
        className: 'custom-ic',
        attrs: { 'data-test': '1', 'data-flag': true, 'data-skip': false },
      })
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('data-anim-icon')).toBe(name)
      expect(svg?.getAttribute('width')).toBe('18')
    }

    const copyOff = createAnimatedIconSvg(document, 'copy', { active: false })
    expect(copyOff?.getAttribute('data-icon-state')).toBe('copy')

    const { container, rerender } = render(
      <>
        {ANIMATED_ICON_NAMES.map(name => (
          <AnimatedIcon key={name} name={name} active={name === 'copy-check' || name === 'radar-pulse'} className="rx-ic" />
        ))}
        <AnimatedIcon name="unknown-icon" />
      </>,
    )
    expect(container.querySelectorAll('svg.ag-anim-icon')).toHaveLength(22)
    expect(container.querySelector('[data-anim-icon="copy-check"]')?.getAttribute('data-icon-state')).toBe('check')

    rerender(<AnimatedIcon name="copy-check" active={false} motionLevel="off" />)
    const offSvg = container.querySelector('svg.ag-anim-icon')!
    expect(offSvg.hasAttribute('data-anim-icon')).toBe(false)
    expect(offSvg.getAttribute('data-icon-state')).toBe('copy')
  })

  it('orchestrates liftoff, caustic, R2 fiber-camp, row stagger, offscreen IO, and host animated icon injection/restoration', () => {
    let ioCallback: IntersectionObserverCallback | undefined
    const origIO = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class MockIO {
      constructor(cb: IntersectionObserverCallback) { ioCallback = cb }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return [] }
      root = null
      rootMargin = ''
      thresholds = []
    } as unknown as typeof IntersectionObserver

    try {
      const phaseEl = document.createElement('div')
      phaseEl.setAttribute('data-phase', 'hero')
      const card = document.createElement('div')
      card.setAttribute('data-composer-card', '')
      card.getBoundingClientRect = () => ({
        left: 100, top: 200, width: 400, height: 80, right: 500, bottom: 280, x: 100, y: 200, toJSON: () => ({}),
      })
      const submitBtn = document.createElement('button')
      submitBtn.setAttribute('data-composer-submit', '')
      const origSendSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      submitBtn.appendChild(origSendSvg)
      card.appendChild(submitBtn)
      phaseEl.appendChild(card)

      const newSessionBtn = document.createElement('button')
      newSessionBtn.setAttribute('data-sidebar-new-session', '')
      const copyBtn = document.createElement('button')
      copyBtn.setAttribute('data-message-copy', '')
      const homePanel = document.createElement('div')
      homePanel.className = 'ag-cs-home-panel'
      const opt1 = document.createElement('div')
      opt1.setAttribute('role', 'option')
      const modelRoot = document.createElement('div')
      modelRoot.setAttribute('data-model-selector-root', '')
      const glyph = document.createElement('span')
      glyph.className = 'ag-cs-model-glyph'
      modelRoot.appendChild(glyph)

      document.body.append(phaseEl, newSessionBtn, copyBtn, homePanel, opt1, modelRoot)

      const ctrl = new MotionChoreographyController(document)
      ctrl.attach()
      ctrl.configure({
        enabled: true,
        effectiveMotion: 'ultra',
        performanceMode: 'balanced',
        composerRestyle: true,
      })

      // Host animated icons injected + original SVG preserved hidden
      expect(origSendSvg.getAttribute('data-ag-cs-orig-svg')).toBe('1')
      expect(submitBtn.getAttribute('data-ag-cs-icon-injected')).toBe('arrow-up-launch')
      expect(newSessionBtn.getAttribute('data-ag-cs-icon-injected')).toBe('sparkles-pen')
      expect(opt1.getAttribute('data-ag-row-stagger')).toBe('1')

      // Click handlers trigger launch & check
      submitBtn.click()
      copyBtn.click()
      expect(copyBtn.querySelector('[data-anim-icon="copy-check"]')?.getAttribute('data-icon-state')).toBe('check')

      // Offscreen IO callback
      ioCallback?.([{ target: homePanel, isIntersecting: false } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)
      expect(homePanel.getAttribute('data-ag-offscreen')).toBe('1')
      ioCallback?.([{ target: homePanel, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)
      expect(homePanel.hasAttribute('data-ag-offscreen')).toBe(false)

      // Transition hero -> active triggers liftoff veil + ring + bubble
      phaseEl.setAttribute('data-phase', 'active')
      const userMsg = document.createElement('div')
      userMsg.setAttribute('data-user-message', '')
      phaseEl.appendChild(userMsg)
      ctrl.syncPass()
      expect(document.querySelector('.ag-cs-liftoff-veil .ag-cs-liftoff-ring')).not.toBeNull()
      expect(userMsg.getAttribute('data-ag-cs-liftoff-bubble')).toBe('1')
      vi.advanceTimersByTime(600)
      expect(document.querySelector('.ag-cs-liftoff-veil')).toBeNull()

      // Diff header & >=6000ms run completion trigger caustic
      const diffHdr = document.createElement('div')
      diffHdr.className = 'ag-cs-inline-diff-card'
      document.body.appendChild(diffHdr)
      submitBtn.setAttribute('data-composer-stop', '')
      ctrl.syncPass()
      expect(diffHdr.getAttribute('data-ag-cs-caustic')).toBe('1')
      expect(card.getAttribute('data-ag-cs-sent')).toBe('1')
      expect(userMsg.getAttribute('data-ag-cs-sent')).toBe('1')
      const liveUserMsg = document.createElement('div')
      liveUserMsg.setAttribute('data-user-message', '')
      phaseEl.appendChild(liveUserMsg)
      ctrl.syncPass()
      expect(liveUserMsg.getAttribute('data-ag-cs-sent')).toBe('1')
      vi.advanceTimersByTime(900)
      expect(card.hasAttribute('data-ag-cs-sent')).toBe(false)
      expect(liveUserMsg.hasAttribute('data-ag-cs-sent')).toBe(false)
      vi.advanceTimersByTime(CAUSTIC_RUN_MIN_MS + 100)
      submitBtn.removeAttribute('data-composer-stop')
      ctrl.syncPass()
      expect(card.getAttribute('data-ag-cs-caustic')).toBe('1')
      vi.advanceTimersByTime(1000)
      expect(card.hasAttribute('data-ag-cs-caustic')).toBe(false)

      // Model switch triggers R2-compliant fiber-camp pulse (never claude)
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: { current: { provider: 'deepseek', model: 'deepseek-chat' } },
      }))
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: { current: { provider: 'openai', model: 'gpt-4o' } },
      }))
      expect(card.getAttribute('data-ag-cs-fiber-camp')).toBe('openai')
      vi.advanceTimersByTime(500)
      expect(card.hasAttribute('data-ag-cs-fiber-camp')).toBe(false)

      // Subtle disables micro-interactions & restores host icons
      ctrl.configure({
        enabled: true,
        effectiveMotion: 'subtle',
        performanceMode: 'balanced',
        composerRestyle: true,
      })
      expect(submitBtn.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
      expect(origSendSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)

      // Standard re-injects host icons, off restores cleanly
      ctrl.configure({
        enabled: true,
        effectiveMotion: 'standard',
        performanceMode: 'balanced',
        composerRestyle: true,
      })
      expect(submitBtn.getAttribute('data-ag-cs-icon-injected')).toBe('arrow-up-launch')

      ctrl.configure({
        enabled: false,
        effectiveMotion: 'off',
        performanceMode: 'balanced',
        composerRestyle: true,
      })
      expect(submitBtn.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
      expect(homePanel.hasAttribute('data-ag-offscreen')).toBe(false)

      ctrl.destroy()
    } finally {
      globalThis.IntersectionObserver = origIO
    }
  })

  it('adapts the shipped composer primary button to Prism submit and stop markers', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', 'true')
    const submit = document.createElement('button')
    submit.className = 'GRgSLq_primary'
    submit.setAttribute('aria-label', '发送消息')
    card.appendChild(submit)
    document.body.appendChild(card)

    const ctrl = new MotionChoreographyController(document)
    ctrl.configure({
      enabled: true,
      effectiveMotion: 'standard',
      performanceMode: 'balanced',
      composerRestyle: true,
    })

    expect(submit.hasAttribute('data-composer-submit')).toBe(true)
    expect(submit.getAttribute('data-ag-cs-own-submit')).toBe('1')
    expect(submit.hasAttribute('data-composer-stop')).toBe(false)

    submit.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(card.getAttribute('data-ag-cs-sent')).toBe('1')
    vi.advanceTimersByTime(900)
    expect(card.hasAttribute('data-ag-cs-sent')).toBe(false)

    submit.setAttribute('aria-label', '停止生成')
    ctrl.syncPass()
    expect(submit.hasAttribute('data-composer-stop')).toBe(true)

    ctrl.configure({
      enabled: false,
      effectiveMotion: 'off',
      performanceMode: 'balanced',
      composerRestyle: true,
    })
    expect(submit.hasAttribute('data-composer-submit')).toBe(false)
    expect(submit.hasAttribute('data-composer-stop')).toBe(false)
    expect(submit.hasAttribute('data-ag-cs-own-submit')).toBe(false)
  })

  it('handles choreography edge cases: MutationObserver, standard mode, missing heroRect, >12 row stagger, excludeSelector, and timers', async () => {
    const ctrl = new MotionChoreographyController(document)
    ctrl.attach()
    ctrl.configure({
      enabled: true,
      effectiveMotion: 'standard',
      performanceMode: 'balanced',
      composerRestyle: true,
    })
    // Standard ignores model-state and diff header caustics
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: {} }))
    const hdr = document.createElement('div')
    hdr.setAttribute('data-diff-header', '')
    document.body.appendChild(hdr)
    // Exclude selector + wide whale emblem protection + collapsed rail whale mark + [data-ag-prism-root] + duplicate injected icon check
    const sbToggleNew = document.createElement('button')
    sbToggleNew.setAttribute('data-sidebar-toggle', '')
    sbToggleNew.setAttribute('data-sidebar-new-session', '')
    const sbBrandBtn = document.createElement('button')
    const sbBrandWhale = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    sbBrandWhale.setAttribute('data-ag-prism-whale-emblem', '')
    sbBrandBtn.appendChild(sbBrandWhale)
    const sbCollapsedToggle = document.createElement('button')
    sbCollapsedToggle.setAttribute('data-sidebar-toggle', '')
    const railMarkSlot = document.createElement('span')
    railMarkSlot.setAttribute('data-slot', 'sidebar.brand.mark')
    const railWhaleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    railWhaleSvg.setAttribute('data-ag-prism-whale-emblem', '')
    const railInnerSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    railMarkSlot.append(railWhaleSvg, railInnerSvg)
    const panelOrigSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    sbCollapsedToggle.append(railMarkSlot, panelOrigSvg)
    const sbHeader = document.createElement('div')
    sbHeader.setAttribute('data-sidebar-header', '')
    sbHeader.append(sbBrandBtn, sbCollapsedToggle, sbToggleNew)
    const prismOwned = document.createElement('div')
    prismOwned.setAttribute('data-ag-prism-root', 'panel')
    const prismCopyBtn = document.createElement('button')
    prismCopyBtn.setAttribute('data-message-copy', '')
    prismOwned.appendChild(prismCopyBtn)
    const preInjectedBtn = document.createElement('button')
    preInjectedBtn.setAttribute('data-details-close', '')
    const fakeInjected = document.createElement('span')
    fakeInjected.setAttribute('data-ag-cs-injected-icon', '1')
    preInjectedBtn.appendChild(fakeInjected)
    // 14 stagger rows (> 12 limit)
    for (let i = 0; i < 14; i += 1) {
      const r = document.createElement('div')
      r.setAttribute('role', 'option')
      document.body.appendChild(r)
    }
    document.body.append(sbHeader, prismOwned, preInjectedBtn)
    ctrl.syncPass()
    expect(sbToggleNew.getAttribute('data-ag-cs-icon-injected')).toBe('sparkles-pen')
    expect(sbBrandBtn.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(sbBrandWhale.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(sbCollapsedToggle.getAttribute('data-ag-cs-icon-injected')).toBe('panel-left')
    expect(railWhaleSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(railInnerSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(panelOrigSvg.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    expect(hdr.hasAttribute('data-ag-cs-caustic')).toBe(false)
    expect(prismCopyBtn.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(preInjectedBtn.hasAttribute('data-ag-cs-icon-injected')).toBe(false)

    // Switch to ultra, then directly ultra -> standard (verifies microBinding unbinds cleanly before re-binding)
    ctrl.configure({
      enabled: true,
      effectiveMotion: 'ultra',
      performanceMode: 'balanced',
      composerRestyle: true,
    })
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    ctrl.configure({
      enabled: true,
      effectiveMotion: 'standard',
      performanceMode: 'balanced',
      composerRestyle: true,
    })
    expect(removeSpy).toHaveBeenCalledWith('pointerover', expect.any(Function))
    removeSpy.mockRestore()
    // Re-enter ultra so MutationObserver / caustic tests continue in ultra
    ctrl.configure({
      enabled: true,
      effectiveMotion: 'ultra',
      performanceMode: 'balanced',
      composerRestyle: true,
    })
    // Trigger MutationObserver callback directly with a new DOM element
    const mutEl = document.createElement('div')
    document.body.appendChild(mutEl)
    await Promise.resolve()

    // Model-state with empty provider/model + valid switch without card/glyph
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { current: {} } }))
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { current: { provider: 'deepseek', model: 'deepseek-r1' } } }))
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { current: { provider: 'gemini', model: 'gemini-2.5' } } }))

    // Hero without composer -> active without composer/userMsg + stale veil cleanup
    const staleVeil = document.createElement('div')
    staleVeil.className = 'ag-cs-liftoff-veil'
    document.body.appendChild(staleVeil)
    const heroNoCard = document.createElement('div')
    heroNoCard.setAttribute('data-phase', 'hero')
    document.body.appendChild(heroNoCard)
    ctrl.syncPass()
    heroNoCard.setAttribute('data-phase', 'active')
    ctrl.syncPass()
    expect(document.querySelectorAll('.ag-cs-liftoff-veil')).toHaveLength(1)

    // Clicking non-launch/non-copy injected icon (sparkles-pen) safely passes onDocClick else-if
    sbToggleNew.click()

    // runStartAt = 0 fallback (Date.now === 0) + disconnected diffHeader caustic expiry
    const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(0)
    const stopEl = document.createElement('button')
    stopEl.setAttribute('data-composer-stop', '')
    document.body.appendChild(stopEl)
    ctrl.syncPass()
    stopEl.remove()
    ctrl.syncPass()
    dateSpy.mockRestore()

    const hdrTemp = document.createElement('div')
    hdrTemp.setAttribute('data-diff-header', '')
    document.body.appendChild(hdrTemp)
    ctrl.syncPass()
    hdrTemp.remove()
    vi.advanceTimersByTime(1000)

    stopEl.setAttribute('data-state', 'running')
    document.body.appendChild(stopEl)
    ctrl.syncPass()
    vi.advanceTimersByTime(CAUSTIC_RUN_MIN_MS + 100)
    stopEl.remove()
    ctrl.syncPass()

    // Disconnected card/bubble before transient timers expire + destroy() clearing pending caustic/fiber-camp/offscreen
    const card2 = document.createElement('div')
    card2.setAttribute('data-composer-card', '')
    card2.setAttribute('data-ag-offscreen', '1')
    document.body.appendChild(card2)
    const userMsg2 = document.createElement('div')
    userMsg2.setAttribute('data-user-message', '')
    heroNoCard.appendChild(userMsg2)
    heroNoCard.setAttribute('data-phase', 'hero')
    ctrl.syncPass()
    heroNoCard.setAttribute('data-phase', 'active')
    ctrl.syncPass()
    ctrl.triggerFiberCampPulse('deepseek')
    card2.remove()
    userMsg2.remove()
    vi.advanceTimersByTime(1000)

    // Schedule another liftoff + bubble + caustic + fiber-camp & destroy() immediately
    card2.setAttribute('data-ag-offscreen', '1')
    card2.setAttribute('data-ag-cs-caustic', '1')
    card2.setAttribute('data-ag-cs-fiber-camp', 'openai')
    card2.setAttribute('data-ag-cs-liftoff-bubble', '1')
    document.body.appendChild(card2)
    heroNoCard.setAttribute('data-phase', 'hero')
    ctrl.syncPass()
    heroNoCard.setAttribute('data-phase', 'active')
    ctrl.syncPass()
    // Null target click safely ignored
    document.dispatchEvent(new MouseEvent('click', { bubbles: false }))
    ctrl.destroy()
    expect(sbCollapsedToggle.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(panelOrigSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(card2.hasAttribute('data-ag-offscreen')).toBe(false)
    expect(card2.hasAttribute('data-ag-cs-caustic')).toBe(false)
    expect(card2.hasAttribute('data-ag-cs-fiber-camp')).toBe(false)
    expect(card2.hasAttribute('data-ag-cs-sent')).toBe(false)
    expect(card2.hasAttribute('data-ag-cs-liftoff-bubble')).toBe(false)
  })
})
