import assert from 'node:assert/strict'

/** These fixtures contain saved chats. The rc.2 sidebar shell mounts before
 * the initial session list, which can replace a just-opened settings sheet. */
export async function waitForNativeSettingsBoot(page) {
  await page.locator('[data-sidebar-root] [data-row-key^="session:"], [data-sidebar-root] [data-prism-org-session]')
    .filter({ hasText: /RC8|Prism queue fixture|Prism · 原生对话与工作区/ }).first().waitFor({ state: 'attached' })
  await page.locator('[data-composer-card]').first().waitFor({ state: 'attached' })
}

/** Open Prism through a hit-tested mouse click without waiting for layout stability. */
export async function clickNativePrismSettings(page, dialog, { timeout = 10000 } = {}) {
  const navigation = dialog.getByRole('button', { name: /^(Prism 主题|Prism Theme)$/ })
  // Delegate to the document so replacing the navigation button during reflow
  // does not discard the event evidence. Keep it scoped to this settings dialog.
  const observation = await dialog.evaluateHandle(root => {
    const state = { root, armed: false, events: [], buttonIds: new WeakMap(), nextButtonId: 1 }
    const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim()
    const labelOf = button => {
      const labelledBy = normalize(button.getAttribute('aria-labelledby'))
      if (labelledBy) {
        const name = normalize(labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '))
        if (name) return name
      }
      return normalize(button.getAttribute('aria-label')) || normalize(button.innerText ?? button.textContent)
    }
    const visible = button => {
      if (!button.isConnected || !state.root.contains(button) || button.closest('[hidden], [inert], [aria-hidden="true"]')) return false
      const rect = button.getBoundingClientRect()
      const style = getComputedStyle(button)
      return rect.width > 0 && rect.height > 0 && style.visibility === 'visible' && Number(style.opacity) !== 0
    }
    const buttonId = button => {
      if (!button) return null
      let id = state.buttonIds.get(button)
      if (!id) {
        id = state.nextButtonId++
        state.buttonIds.set(button, id)
      }
      return id
    }
    const record = event => {
      if (!state.armed) return
      const button = event.composedPath().find(node => node instanceof HTMLButtonElement)
      const name = button ? labelOf(button) : ''
      const intended = /^(Prism 主题|Prism Theme)$/.test(name)
      const matching = intended ? [...state.root.querySelectorAll('button')].filter(candidate =>
        visible(candidate) && labelOf(candidate) === name) : []
      state.events.push({
        type: event.type, trusted: event.isTrusted, button: event.button, pointerType: event.pointerType,
        expected: !!button && visible(button) && intended && matching.length === 1 && matching[0] === button,
        buttonId: buttonId(button), name, x: event.clientX, y: event.clientY,
      })
    }
    document.addEventListener('pointerdown', record, true)
    document.addEventListener('click', record, true)
    state.cleanup = () => {
      document.removeEventListener('pointerdown', record, true)
      document.removeEventListener('click', record, true)
    }
    return state
  }, undefined, { timeout })
  let sample
  try {
    const deadline = performance.now() + timeout
    do {
      // Locator evaluation resolves the current element without click actionability
      // checks. Sample its current geometry even while the sheet is reflowing.
      sample = await navigation.evaluate((button, state) => {
        button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        const rect = button.getBoundingClientRect()
        const style = getComputedStyle(button)
        const result = { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, point: null, covering: null }
        if (button.matches(':disabled') || button.closest('[hidden], [inert], [aria-hidden="true"]')
          || style.visibility !== 'visible' || Number(style.opacity) === 0 || !rect.width || !rect.height) return result
        for (const fy of [.5, .25, .75]) {
          for (const fx of [.5, .25, .75]) {
            const x = rect.left + rect.width * fx, y = rect.top + rect.height * fy
            if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
            const hit = document.elementFromPoint(x, y)
            if (hit && (hit === button || button.contains(hit))) {
              const currentRoot = button.closest('[role="dialog"], dialog')
              if (!currentRoot) return result
              state.root = currentRoot
              state.events.length = 0
              state.armed = true
              result.point = { x, y }
              return result
            }
            result.covering = hit ? { tag: hit.localName, className: hit.getAttribute('class') } : null
          }
        }
        return result
      }, observation, { timeout: Math.max(1, deadline - performance.now()) })
      if (sample.point) break
      if (performance.now() < deadline) await page.waitForTimeout(16)
    } while (performance.now() < deadline)
    assert.ok(sample?.point, `Prism settings navigation has no hittable point. Last sample ${JSON.stringify(sample)}`)
    await page.mouse.click(sample.point.x, sample.point.y)
    const events = await observation.evaluate(state => state.events)
    const pointerdown = events.find(event => event.type === 'pointerdown')
    const click = events.find(event => event.type === 'click')
    const details = JSON.stringify({ point: sample.point, events })
    assert.ok(pointerdown?.expected && pointerdown.trusted && pointerdown.button === 0 && pointerdown.pointerType === 'mouse',
      `Prism settings must receive a trusted primary mouse pointerdown. ${details}`)
    assert.ok(click?.expected && click.trusted && click.button === 0,
      `Prism settings must receive a trusted primary mouse click. ${details}`)
    assert.equal(pointerdown.buttonId, click.buttonId, 'Prism settings pointerdown and click must target the same button. ' + details)
    const withinOneCssPixel = (a, b) => Number.isFinite(a.x) && Number.isFinite(a.y)
      && Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1
    assert.ok(withinOneCssPixel(pointerdown, sample.point) && withinOneCssPixel(click, sample.point)
      && withinOneCssPixel(pointerdown, click),
    'Prism settings pointerdown and click must remain within 1 CSS pixel of the sampled point and each other. ' + details)
    return { point: sample.point, pointerdown, click }
  } finally {
    try { await observation.evaluate(state => state.cleanup()) } finally { await observation.dispose() }
  }
}
