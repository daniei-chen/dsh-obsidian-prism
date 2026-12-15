// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import {
  buildWeApplyPropertiesPayload, evaluateWeCondition, normalizePropertyValues, parseWeProjectProperties,
  type SceneProperty, type ScenePropertyValues,
} from '../src/theme/shared/wallpaper-scene-properties.mjs'

it('keeps project keys authoritative and cleans explicit labels, fallback text and option labels', () => {
  const project = { general: { properties: {
    effect: { key: 'other', label: '<b>Glow&#X21;</b>\u2003  Level<br>辉光<script>drop</script>', text: 'Old',
      value: 1, options: [{ value: 1, label: '<i>On</i><br>开启' }] },
    note: { type: 'group', label: 'Settings<!--hidden--><object>drop</object>' },
    name: { type: 'textinput', label: '<script>drop</script>', text: '1 < 2 &amp; 3' },
    banner: { type: 'bool', label: '<img src="example">' },
    scheme: { type: 'color', text: 'ui_browse_properties_scheme_color' },
  } } }
  const en = parseWeProjectProperties(project, { lang: 'en' })
  expect(en.properties.map(p => [p.key, p.label])).toEqual([
    ['effect', 'Glow! Level'], ['note', 'Settings'], ['name', '1 < 2 & 3'], ['scheme', 'Scheme Color'],
  ])
  expect(en.properties[1].text).toBe('Settings')
  const zh = parseWeProjectProperties(project, { lang: 'zh-TW' })
  expect(zh.properties[0]).toMatchObject({ label: '辉光', options: [{ label: '开启', value: 1 }] })
})

it('accepts ordered descriptor arrays without merging unrelated project data or redefining keys', () => {
  const rows = [null, {}, { key: 1 }, { key: '__proto__' }, { key: '__lookupGetter__' },
    { key: 'x'.repeat(65), value: 1 }, { key: '<img>', value: 1 }, { key: 'tail', value: 'plain' },
    { key: 'show-clock', type: 'Boolean', order: '1', value: false },
    { key: 'show-clock', type: 'file', order: 0, value: 'other' },
    { key: 'size', value: 25, min: 10, max: 20, order: 1, condition: '  show-clock.value  ' }]
  for (const input of [rows, { properties: rows }, { general: { properties: rows }, properties: { other: { value: 1 } } }]) {
    const schema = parseWeProjectProperties(input)
    expect(schema.properties.map(p => p.key)).toEqual(['show-clock', 'size', 'tail'])
    expect(schema.properties[1].condition).toBe('show-clock.value')
    expect(schema.defaults).toEqual({ 'show-clock': false, size: 20, tail: 'plain' })
  }
  expect(parseWeProjectProperties({ general: {}, properties: rows }).properties).toEqual([])
  expect(parseWeProjectProperties({ title: 'Scene', metadata: { value: 1 } }).properties).toEqual([])
})

it('excludes every display row from defaults, saved values and engine payloads', () => {
  const schema = parseWeProjectProperties({ properties: {
    rule: { type: 'bool', text: '<hr>', value: true },
    line: { type: 'slider', label: 'Line', isDivider: true, value: 7 },
    info: { type: 'textinput', label: 'Info', isDisplayOnly: true },
    title: { type: 'group', text: 'Title' }, description: { type: 'text', text: 'About' },
    shortcut: { type: 'usershortcut', text: 'Shortcut' }, visible: { value: false },
  } })
  expect(schema.properties.map(p => p.isDisplayOnly)).toEqual([true, true, true, true, true, true, false])
  expect(schema.defaults).toEqual({ visible: false })
  const props = schema.properties.map(p => p.isDivider ? { ...p, isDisplayOnly: false } : p)
  const patch = { rule: true, line: 9, info: 'new', title: 'title', shortcut: 'key', visible: true, extra: 4 }
  expect(normalizePropertyValues(props, patch)).toEqual({ visible: true })
  expect(buildWeApplyPropertiesPayload(props, patch)).toEqual({ visible: true })
})

it('preserves scalar option identity and prevents malformed choices from entering engine values', () => {
  const schema = parseWeProjectProperties({ properties: {
    mode: { type: 'combo', value: '1', options: [null, {}, { value: {} }, { value: [] }, { value: Infinity },
      { value: 1 }, { value: '1' }, { value: false, label: '<script>drop</script>' }] },
    empty: { type: 'combo', value: { nested: true }, options: [] },
  } })
  expect(schema.properties[0].options?.map(o => [o.label, o.value])).toEqual([['1', 1], ['1', '1'], ['false', false]])
  expect(schema.defaults).toEqual({ mode: '1', empty: '' })
  expect(normalizePropertyValues(schema, { mode: 1 })).toEqual({ mode: 1, empty: '' })
  expect(buildWeApplyPropertiesPayload(schema, { mode: [1], empty: { nested: true } })).toEqual(schema.defaults)
})

it('keeps only declared data and own scalar overrides, leaving project paths and metadata opaque', () => {
  const schema = parseWeProjectProperties({ properties: [
    { key: 'image', type: 'file', value: 'images/pic.png', privateMetadata: 'unused' },
    { key: 'caption', type: 'textinput', value: 'Title' },
    { key: 'opacity', type: 'slider', min: 0, max: 1, precision: 2, value: 0.1 },
  ], defaults: { image: 'other.png' } })
  expect(schema.properties[0]).not.toHaveProperty('privateMetadata')
  const patch = Object.assign(Object.create({ image: 'inherited.png' }), { caption: ['other'], opacity: 0.236 })
  expect(buildWeApplyPropertiesPayload(schema, patch)).toEqual({ image: 'images/pic.png', caption: 'Title', opacity: 0.24 })
  expect(parseWeProjectProperties('project.json').properties).toEqual([])
})

it('reads wrapped values only from own fields and uses Boolean logical results and numeric ordering', () => {
  const values = JSON.parse('{"show-clock":{"value":false},"mode":{"value":"1"},"other":{"label":"Other"}}')
  expect(evaluateWeCondition('show-clock || show-clock.value || other.value', values)).toBe(false)
  expect(evaluateWeCondition('(show-clock || mode.value) === true', values)).toBe(true)
  expect(evaluateWeCondition('(mode && mode.value) === "1"', values)).toBe(false)
  expect(evaluateWeCondition('"day" < "night"', values)).toBe(false)
  expect(evaluateWeCondition('mode.value < "10" && mode == 1 && mode !== 1', values)).toBe(true)
})

it('evaluates hyphenated conditions and keeps local path, complexity and syntax guards', () => {
  const values = { 'show-clock': false, 'clock-size': 3 }
  expect(evaluateWeCondition('show-clock.value || clock-size < -1', values)).toBe(false)
  expect(evaluateWeCondition('!show-clock && clock-size.value >= +3', values, { fallbackOnSyntaxError: false })).toBe(true)
  expect(evaluateWeCondition('show-clock', Object.create({ 'show-clock': true }))).toBe(false)
  for (const rejected of ['true || show-clock.constructor', 'show-clock.__defineGetter__', 'a.b.c.d.e.f.g.h.i',
    'x'.repeat(513), '!'.repeat(257) + 'true', '('.repeat(33) + 'true' + ')'.repeat(33)]) {
    expect(evaluateWeCondition(rejected, values), rejected).toBe(false)
  }
  expect(evaluateWeCondition('show-clock &&', values)).toBe(true)
  expect(evaluateWeCondition('show-clock &&', values, { fallbackOnSyntaxError: false })).toBe(false)
})

const fixtureOverride = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE
const fixture = resolve(fixtureOverride ?? '.artifacts/upstream-prism-audit')
const fixtureRequired = fixtureOverride !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'

it.skipIf(!fixtureRequired && !existsSync(resolve(fixture, '.git')))('matches the pinned beta.10 Dock parser on shared WE inputs', () => {
  const pin = '6a8919dd41ee5db907692d79cbf7094f18787456'
  const bytes = execFileSync('git', ['-C', fixture, 'cat-file', 'blob', `${pin}:vendor/prism-dock/dock-we-props-parser.js`])
  expect(createHash('sha256').update(bytes).digest('hex')).toBe('28267894c15606043d7545451e10ec44ac9283d2533b347d2c6441a15d3610a3')
  const dock = runInNewContext(`${bytes.toString('utf8')}\n;globalThis.__agPrismDockWePropsParser`, {}, { timeout: 1000 }) as {
    evalWeCondition(expr: string, values: ScenePropertyValues): boolean
    normSchema(raw: unknown, defaults: ScenePropertyValues, lang: string): SceneProperty[]
    isDisp(property: SceneProperty): boolean
    weRgbToHex(color: string): string
    hexToWeRgb(color: string): string
  }
  const rows = [
    { key: 'mode', value: '1', text: '<p>Mode</p>模式', options: [{ value: 1, label: 'One<br>一' }, { value: '1' }], condition: ' show-clock.value ' },
    { key: 'show-clock', type: 'boolean', value: true, label: 'Clock', order: 1 },
    { key: 'line', type: 'bool', value: true, text: '<hr>', order: 1 },
    { key: 'speed', value: 2, text: 'Speed&#X21;<!--hidden--><svg>ignore</svg>' },
  ]
  const values = { 'show-clock': false, mode: '1', speed: 3 }
  for (const lang of ['en', 'zh-CN']) {
    const native = parseWeProjectProperties({ properties: rows }, { lang })
    const reference = dock.normSchema({ properties: rows }, values, lang)
    const fields = (p: SceneProperty) => [p.key, p.type, p.label, p.condition, p.options?.map(o => [o.value, o.label])]
    expect(native.properties.map(fields)).toEqual(reference.map(fields))
    expect(native.properties.map(p => p.isDisplayOnly)).toEqual(reference.map(p => dock.isDisp(p)))
    expect(normalizePropertyValues(native, values)).toEqual(Object.fromEntries(reference.filter(p => !dock.isDisp(p)).map(p => [p.key, p.value])))
  }
  for (const expr of ['show-clock.value', '!show-clock && speed >= 3', 'mode == 1', 'mode === 1',
    '"day" < "night"', '(mode || speed) === true', '(speed && mode) === "1"', 'speed > -2 || false && true']) {
    expect(evaluateWeCondition(expr, values), expr).toBe(dock.evalWeCondition(expr, values))
  }
  for (const value of ['#AbC', '9031ef', '-1, .5, 2', '0 1 0', 'invalid color']) {
    const schema = parseWeProjectProperties({ properties: { tint: { type: 'color', value } } })
    const hex = dock.weRgbToHex(value)
    expect(schema.defaults.tint).toBe(hex)
    expect(buildWeApplyPropertiesPayload(schema).tint).toBe(dock.hexToWeRgb(hex))
  }
})
