// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { addressWithPage, keepPageInAddress, pageOfAddress } from './address'

describe('the page the query of an address names', () => {
  it('reads the parameter page, with or without the question mark', () => {
    expect(pageOfAddress('?page=body')).toBe('body')
    expect(pageOfAddress('page=body')).toBe('body')
    expect(pageOfAddress('?theme=dark&page=information')).toBe('information')
    expect(pageOfAddress('?page=renal%20impairment')).toBe('renal impairment')
  })

  it('names no page for a query without one or with an empty one', () => {
    expect(pageOfAddress('')).toBeNull()
    expect(pageOfAddress('?theme=dark')).toBeNull()
    expect(pageOfAddress('?page=')).toBeNull()
  })
})

describe('an address with the page in its query', () => {
  it('sets the parameter and keeps the rest of the query and the fragment', () => {
    expect(addressWithPage('https://example.org/app.html', 'body')).toBe(
      'https://example.org/app.html?page=body',
    )
    expect(addressWithPage('https://example.org/app.html?theme=dark&page=a#top', 'b')).toBe(
      'https://example.org/app.html?theme=dark&page=b#top',
    )
    expect(addressWithPage('file:///slides/model_app.html?page=a', 'b')).toBe(
      'file:///slides/model_app.html?page=b',
    )
  })

  it('takes the parameter out for no page', () => {
    expect(addressWithPage('https://example.org/app.html?page=a&theme=dark', '')).toBe(
      'https://example.org/app.html?theme=dark',
    )
  })
})

describe('the page kept in the address of the document', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
  })

  it('rewrites the address in place, without an entry of the history', () => {
    window.history.replaceState(null, '', '/app.html?theme=dark#top')
    const entries = window.history.length
    keepPageInAddress('body')
    expect(window.location.pathname).toBe('/app.html')
    expect(window.location.search).toBe('?theme=dark&page=body')
    expect(window.location.hash).toBe('#top')
    expect(window.history.length).toBe(entries)
  })

  it('leaves an address which names the page already alone', () => {
    window.history.replaceState(null, '', '/app.html?page=body')
    const replace = vi.spyOn(window.history, 'replaceState')
    keepPageInAddress('body')
    expect(replace).not.toHaveBeenCalled()
  })

  it('leaves a document whose address cannot be rewritten as it is', () => {
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('the address cannot be rewritten', 'SecurityError')
    })
    expect(() => {
      keepPageInAddress('body')
    }).not.toThrow()
  })
})
