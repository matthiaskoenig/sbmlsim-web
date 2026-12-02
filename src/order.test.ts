import { describe, expect, it } from 'vitest'

import { rowOrder } from './order'

/** Whether a card is wide: the map. */
const wide = (id: string): boolean => id === 'map'

describe('the order of the cards of a page of small panels', () => {
  it('keeps the declared order where a wide card starts a row', () => {
    expect(rowOrder(['map', 'a', 'b', 'c'], wide, 2)).toEqual(['map', 'a', 'b', 'c'])
    expect(rowOrder(['a', 'b', 'map', 'c'], wide, 2)).toEqual(['a', 'b', 'map', 'c'])
  })

  it('puts a wide card after the small cards which fill the row it was declared in', () => {
    expect(rowOrder(['a', 'map', 'b', 'c', 'd'], wide, 3)).toEqual(['a', 'b', 'c', 'map', 'd'])
    expect(rowOrder(['a', 'b', 'map', 'c', 'd', 'e'], wide, 4)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'map',
      'e',
    ])
  })

  it('puts a wide card at the end where the cards after it do not fill its row', () => {
    expect(rowOrder(['a', 'map', 'b'], wide, 4)).toEqual(['a', 'b', 'map'])
  })

  it('keeps the declared order in one column', () => {
    expect(rowOrder(['a', 'map', 'b'], wide, 1)).toEqual(['a', 'map', 'b'])
  })
})
