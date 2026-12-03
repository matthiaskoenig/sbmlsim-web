// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import { opaqueColour, surfaceColour } from './part'

afterEach(() => {
  document.body.replaceChildren()
})

describe('the surface a part is drawn on', () => {
  it('reads an opaque colour in every form a browser computes', () => {
    expect(opaqueColour('rgb(20, 23, 28)')).toBe('#14171c')
    expect(opaqueColour('rgb(20 23 28)')).toBe('#14171c')
    expect(opaqueColour('rgba(20, 23, 28, 1)')).toBe('#14171c')
    expect(opaqueColour('color(srgb 1 0 0)')).toBe('#ff0000')
    expect(opaqueColour('color(srgb 1 0 0 / 1)')).toBe('#ff0000')
    expect(opaqueColour('rgb(20 23 28 / 100%)')).toBe('#14171c')
  })

  it('takes no transparent or translucent colour', () => {
    for (const colour of [
      '',
      'transparent',
      'rgba(0, 0, 0, 0)',
      'rgba(20, 23, 28, 0.5)',
      'rgb(20 23 28 / 0.5)',
      'rgb(20 23 28 / 50%)',
      'color(srgb 1 0 0 / 0.5)',
      'color(srgb 1 0 0 / 0)',
    ]) {
      expect(opaqueColour(colour)).toBeNull()
    }
  })

  it('finds the nearest opaque background, across a shadow root', () => {
    const card = document.createElement('div')
    card.style.backgroundColor = 'rgb(26, 30, 36)'
    const host = document.createElement('div')
    host.style.backgroundColor = 'rgba(255, 255, 255, 0.5)'
    card.append(host)
    document.body.append(card)
    const shadow = host.attachShadow({ mode: 'open' })
    const panel = document.createElement('div')
    shadow.append(panel)
    const inner = document.createElement('span')
    panel.append(inner)
    // a transparent panel in a translucent host on a card: the card
    expect(surfaceColour(inner)).toBe('#1a1e24')
    // a panel which paints its own background: the panel
    panel.style.backgroundColor = 'rgb(20, 23, 28)'
    expect(surfaceColour(inner)).toBe('#14171c')
    expect(surfaceColour(null)).toBeUndefined()
  })
})
