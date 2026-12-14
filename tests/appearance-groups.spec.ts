// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest'
import { createAppearanceGroups, readAssets } from '../src/theme/client/runtime/appearance-groups.ts'
import { DEFAULT_PRISM_SETTINGS, type PrismSettings } from '../src/theme/shared/schema.ts'

function fixture() {
  const state: PrismSettings = { ...DEFAULT_PRISM_SETTINGS, userBubbleStyle:'aura', permissionIconTone:'duotone', customCss:'on' }
  const fontFamilies = { text:'"Inter", system-ui', terminal:'Courier New' }
  const patch = vi.fn(async (next:Partial<PrismSettings>) => { Object.assign(state, next) })
  const setFontFamily = vi.fn((role:'text' | 'terminal', family:string) => { fontFamilies[role] = family })
  const apply = createAppearanceGroups({getSettings:()=>state, patch}, {getTheme:()=>({fontFamilies}), setFontFamily})
  const assets = () => apply({group:'customAssets',before:readAssets(state.customCss,fontFamilies)})
  const accents = () => apply({group:'visualAccents',before:{...state}})
  return {state, fontFamilies, apply, assets, accents, patch, setFontFamily}
}

describe('appearance group settings ownership', () => {
  it('commits the visual pair in a single patch, and does not remember a refused change', async () => {
    const {state, accents, patch} = fixture()
    patch.mockRejectedValueOnce(new Error('refused'))
    await expect(accents()).rejects.toThrow('refused')
    expect(state).toMatchObject({userBubbleStyle:'aura', permissionIconTone:'duotone'})
    Object.assign(state, {userBubbleStyle:'classic',permissionIconTone:'off'})
    await accents()
    expect(state).toMatchObject({userBubbleStyle:'prism',permissionIconTone:'off'})
    state.permissionIconTone='duotone'
    await accents()
    expect(patch).toHaveBeenLastCalledWith({userBubbleStyle:'classic',permissionIconTone:'off'})
    await accents()
    expect(patch).toHaveBeenLastCalledWith({userBubbleStyle:'prism',permissionIconTone:'duotone'})
  })

  it('leaves newer peer edits intact if families change while the native form is saving', async () => {
    const {state, fontFamilies, assets, patch, setFontFamily} = fixture()
    let finish!: () => void
    patch.mockImplementationOnce(next => new Promise<void>(resolve => { finish = () => { Object.assign(state,next); resolve() } }))
    const pending = assets()
    await expect(assets()).rejects.toThrow('changed')
    fontFamilies.text = 'Changed by peer'
    finish()
    await expect(pending).rejects.toThrow('changed')
    expect(setFontFamily).not.toHaveBeenCalled()
    expect(state.customCss).toBe('on')
    expect(fontFamilies.text).toBe('Changed by peer')
  })

  it('does not clobber a terminal edit triggered by a native text-family notification', async () => {
    const {state, fontFamilies, assets, setFontFamily} = fixture()
    const text = fontFamilies.text
    setFontFamily.mockImplementationOnce((role, family) => {
      fontFamilies[role] = family
      fontFamilies.terminal = 'Peer terminal'
    })
    await expect(assets()).rejects.toThrow('changed')
    expect(fontFamilies).toEqual({text, terminal:'Peer terminal'})
    expect(state.customCss).toBe('on')
  })

  it('restores other owners even when a native setter throws after applying the change', async () => {
    const {state, fontFamilies, assets, setFontFamily} = fixture()
    const original = {...fontFamilies}
    setFontFamily.mockImplementation((role, family) => {
      fontFamilies[role] = family
      if (role === 'terminal') throw new Error('notification failed')
    })
    await expect(assets()).rejects.toThrow('notification failed')
    expect(fontFamilies).toEqual(original)
    expect(state.customCss).toBe('on')
  })

  it('compensates a failed terminal setter, and restores exact font strings on a later successful cycle', async () => {
    const {state, fontFamilies, assets, setFontFamily} = fixture()
    const original = {...fontFamilies}
    setFontFamily.mockImplementationOnce((role, value) => {fontFamilies[role] = value})
      .mockImplementationOnce(() => {throw new Error('terminal refused')})
    await expect(assets()).rejects.toThrow('terminal refused')
    expect(fontFamilies).toEqual(original)
    expect(state.customCss).toBe('on')
    await assets()
    expect(fontFamilies).toEqual({text:'',terminal:''})
    expect(state.customCss).toBe('off')
    await assets()
    expect(fontFamilies).toEqual(original)
    expect(state.customCss).toBe('on')
  })
})
