import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/invariant.ts'

describe('ui-prism invariant companion', () => {
  it('registers @deepseek-ai/dsh-client-ui-prism ownership on invariants service', async () => {
    expect(name).toBe('client-ui-prism-invariant')
    expect(inject).toEqual(['invariants'])

    const dispose = vi.fn()
    const register = vi.fn((_pkg: string, installer: () => void) => {
      installer()
      return dispose
    })
    const ctx = new Context()
    ctx.provide('invariants', { register } as never)

    const result = await apply(ctx)
    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0]?.[0]).toBe('@deepseek-ai/dsh-client-ui-prism')
    expect(result).toBe(dispose)
  })
})
