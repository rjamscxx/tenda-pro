import { describe, it, expect } from 'vitest'
import { canSeeFinancials, isOwner, ownerOnlyError, OWNER_ONLY } from './permissions'

describe('canSeeFinancials', () => {
  it('returns true for owner', () => {
    expect(canSeeFinancials({ role: 'owner' })).toBe(true)
  })

  it('returns false for staff', () => {
    expect(canSeeFinancials({ role: 'staff' })).toBe(false)
  })
})

describe('isOwner', () => {
  it('returns true for owner', () => {
    expect(isOwner({ role: 'owner' })).toBe(true)
  })

  it('returns false for staff', () => {
    expect(isOwner({ role: 'staff' })).toBe(false)
  })
})

describe('ownerOnlyError', () => {
  it('lets the owner through', () => {
    expect(ownerOnlyError({ role: 'owner' })).toBeNull()
  })
  it('stops staff with a plain message', () => {
    expect(ownerOnlyError({ role: 'staff' })).toBe(OWNER_ONLY)
  })
})
