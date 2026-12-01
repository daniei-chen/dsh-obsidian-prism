/** Local acknowledgements may advance queued saves; peer observations may not rebase drafts. */
import { describe, expect, it } from 'vitest'
import { PrismServiceSettingsRevisions } from '../src/client/runtime/service-settings-revisions.ts'

describe('service settings revision ordering', () => {
  it('advances queued local successors and remains finite when values return to an earlier revision', () => {
    const revisions = new PrismServiceSettingsRevisions()
    expect(revisions.capture('thought').revision).toBe('')
    revisions.acceptRead('thought', revisions.beginRead('thought'), 'a')
    const baseline = revisions.capture('thought')
    expect(revisions.beginWrite('thought', baseline)).toBe('a')
    revisions.commit('thought', 'b')
    expect(revisions.beginWrite('thought', baseline)).toBe('b')
    const second = revisions.capture('thought')
    revisions.commit('thought', 'c')
    expect(revisions.beginWrite('thought', baseline)).toBe('c')
    revisions.commit('thought', 'a')
    expect(revisions.beginWrite('thought', baseline)).toBe('a')
    expect(revisions.beginWrite('thought', second)).toBe('a')
    revisions.commit('thought', 'a')
    expect(revisions.capture('thought').revision).toBe('a')
  })

  it('retains a dirty draft precondition after a peer refresh and retires local succession', () => {
    const revisions = new PrismServiceSettingsRevisions()
    const initial = revisions.capture('wallpaper')
    revisions.commit('wallpaper', 'b')
    const draft = revisions.capture('wallpaper')
    revisions.acceptRead('wallpaper', revisions.beginRead('wallpaper'), 'peer')
    expect(revisions.capture('wallpaper').revision).toBe('peer')
    expect(revisions.beginWrite('wallpaper', draft)).toBe('b')
    expect(revisions.beginWrite('wallpaper', initial)).toBe('')
    expect(revisions.capture('thought').revision).toBe('')
  })

  it('retires reads superseded by a newer read or an attempted write', () => {
    const revisions = new PrismServiceSettingsRevisions()
    const oldRead = revisions.beginRead('suggester')
    const read = revisions.beginRead('suggester')
    expect(revisions.acceptRead('suggester', oldRead, 'old')).toBe(false)
    expect(revisions.acceptRead('suggester', read, 'current')).toBe(true)
    const inFlight = revisions.beginRead('suggester')
    revisions.beginWrite('suggester', revisions.capture('suggester'))
    expect(revisions.acceptRead('suggester', inFlight, 'old')).toBe(false)
    revisions.commit('suggester', 'saved')
    expect(revisions.capture('suggester').revision).toBe('saved')
  })

  it('uses a rejected write snapshot only for a new gesture and never advances an already queued stale baseline', () => {
    const revisions = new PrismServiceSettingsRevisions()
    revisions.acceptRead('suggester', revisions.beginRead('suggester'), 'a')
    const queued = revisions.capture('suggester')
    revisions.commit('suggester', 'b')
    const read = revisions.beginRead('suggester')
    revisions.conflict('suggester', 'peer')
    expect(revisions.acceptRead('suggester', read, 'b')).toBe(false)
    expect(revisions.beginWrite('suggester', queued)).toBe('a')
    expect(revisions.beginWrite('suggester', revisions.capture('suggester'))).toBe('peer')
  })
})
