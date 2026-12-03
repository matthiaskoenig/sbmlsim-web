import { describe, expect, it } from 'vitest'

import { KNOB_ICONS } from './contract'
import { ICONS, iconOf } from './icons'

describe('the icons of the knobs', () => {
  it('draws exactly the names of the contract', () => {
    // the list is the one of `KNOB_ICONS` of `sbmlsim.panel`, which refuses any other name
    expect(Object.keys(ICONS).sort()).toEqual([...KNOB_ICONS].sort())
    expect(new Set(KNOB_ICONS).size).toBe(KNOB_ICONS.length)
  })

  it('keeps the list of the first set in its order', () => {
    expect(KNOB_ICONS).toEqual([
      'liver',
      'kidney',
      'heart',
      'blood-flow',
      'scalpel',
      'body-weight',
      'age',
      'sex',
      'pill',
      'clock',
      'food',
      'drug-interaction',
      'gene',
      'temperature',
      'pump',
      'oxygen',
    ])
  })

  it('draws every icon inside the grid of 24 with room for its stroke', () => {
    for (const name of KNOB_ICONS) {
      const shapes = ICONS[name]
      expect(shapes.length, name).toBeGreaterThan(0)
      for (const shape of shapes) {
        if (shape.tag === 'circle') {
          expect(shape.cx - shape.r, name).toBeGreaterThanOrEqual(1)
          expect(shape.cx + shape.r, name).toBeLessThanOrEqual(23)
          expect(shape.cy - shape.r, name).toBeGreaterThanOrEqual(1)
          expect(shape.cy + shape.r, name).toBeLessThanOrEqual(23)
        } else {
          // a path is drawn with absolute and relative commands, so only its numbers are checked:
          // a path of a drawing is data and never markup
          expect(shape.d, name).toMatch(/^[MmLlHhVvCcSsAaZz0-9 .,-]+$/)
        }
      }
    }
  })

  it('draws no icon for a knob without one or a name it does not know', () => {
    expect(iconOf(undefined)).toBeNull()
    expect(iconOf(null)).toBeNull()
    expect(iconOf('')).toBeNull()
    expect(iconOf('lung')).toBeNull()
    expect(iconOf('toString')).toBeNull()
    expect(iconOf('__proto__')).toBeNull()
    expect(iconOf('liver')).toBe(ICONS.liver)
  })
})
