import { describe, it, expect } from 'vitest'
import { authErrorMessage, isNetworkError, linkErrorFromUrl, NETWORK_MESSAGE } from './auth-errors'

describe('authErrorMessage', () => {
  it('explains a network failure instead of "Failed to fetch"', () => {
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 })).toBe(NETWORK_MESSAGE)
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toBe(NETWORK_MESSAGE)
    expect(authErrorMessage({ message: 'Load failed' })).toBe(NETWORK_MESSAGE) // Safari
  })
  it('maps known messages', () => {
    expect(authErrorMessage({ message: 'Invalid login credentials', status: 400 })).toBe('Incorrect email or password.')
  })
  it('maps rate limits', () => {
    expect(authErrorMessage({ message: 'email rate limit exceeded', status: 429 })).toMatch(/Too many tries/)
    expect(authErrorMessage({ message: 'For security purposes, you can only request this after 42 seconds.', status: 429 })).toMatch(/Too many tries|just sent/)
  })
  it('passes other messages through and never returns blank', () => {
    expect(authErrorMessage({ message: 'Something odd' })).toBe('Something odd')
    expect(authErrorMessage(null)).toMatch(/Something went wrong/)
  })
  it('does not treat ordinary errors as network errors', () => {
    expect(isNetworkError({ message: 'Invalid login credentials', status: 400 })).toBe(false)
  })
})

describe('linkErrorFromUrl', () => {
  it('reads an expired link from the hash', () => {
    expect(linkErrorFromUrl('', '#error=access_denied&error_code=otp_expired&error_description=x')).toMatch(/expired/)
  })
  it('reads an error from the query', () => {
    expect(linkErrorFromUrl('?error=server_error', '')).toMatch(/no longer valid/)
  })
  it('returns null on a clean link', () => {
    expect(linkErrorFromUrl('?code=abc', '')).toBeNull()
  })
})
