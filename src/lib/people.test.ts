import { describe, it, expect } from 'vitest'
import { firstName } from './people'

describe('firstName', () => {
  it('takes the first word of a full name', () => {
    expect(firstName('Nena  Santos')).toBe('Nena')
    expect(firstName('  Jun ')).toBe('Jun')
  })
  it('falls back to the email before @', () => {
    expect(firstName(null, 'staff@example.com')).toBe('staff')
    expect(firstName('   ', 'jun.reyes@x.ph')).toBe('jun.reyes')
  })
  it('says Someone when nothing is known', () => {
    expect(firstName(null, null)).toBe('Someone')
  })
})
