// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { allowZoom, zoomableViewport } from './viewport'

describe('a meta viewport which allows the zoom', () => {
  it('keeps a viewport which allows it', () => {
    expect(zoomableViewport('width=device-width, initial-scale=1')).toBeNull()
    expect(zoomableViewport('width=device-width, maximum-scale=5, user-scalable=yes')).toBeNull()
    expect(zoomableViewport('')).toBeNull()
  })

  it('drops what forbids it and keeps the rest in its order', () => {
    expect(zoomableViewport('width=device-width, initial-scale=1, user-scalable=no')).toBe(
      'width=device-width, initial-scale=1',
    )
    expect(zoomableViewport('width=device-width,maximum-scale=1.0,user-scalable=0')).toBe(
      'width=device-width',
    )
    expect(zoomableViewport('initial-scale=1; maximum-scale=1; viewport-fit=cover')).toBe(
      'initial-scale=1, viewport-fit=cover',
    )
    expect(zoomableViewport('width=device-width, USER-SCALABLE = NO')).toBe('width=device-width')
  })
})

describe('the zoom of a document while a drawing is open', () => {
  it('relaxes a viewport which forbids it and gives the page its own back', () => {
    document.head.innerHTML =
      '<meta name="viewport" content="width=device-width, user-scalable=no">' +
      '<meta name="description" content="user-scalable=no">'
    const [viewport, other] = [...document.head.querySelectorAll('meta')]
    const restore = allowZoom(document)
    expect(viewport?.getAttribute('content')).toBe('width=device-width')
    expect(other?.getAttribute('content')).toBe('user-scalable=no')
    restore()
    expect(viewport?.getAttribute('content')).toBe('width=device-width, user-scalable=no')
  })

  it('changes nothing where the page allows it', () => {
    document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1">'
    const restore = allowZoom(document)
    restore()
    expect(document.head.querySelector('meta')?.getAttribute('content')).toBe(
      'width=device-width, initial-scale=1',
    )
  })
})
