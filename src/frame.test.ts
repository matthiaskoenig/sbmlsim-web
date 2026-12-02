import { describe, expect, it } from 'vitest'

import { SHRINK_BELOW, nextFrame, snap } from './frame'

describe('a nice linear frame', () => {
  it('ends on the multiples of a nice step of its span', () => {
    expect(snap({ low: 0, high: 13.8 })).toEqual({ low: 0, high: 14 })
    expect(snap({ low: 0, high: 52 })).toEqual({ low: 0, high: 60 })
    expect(snap({ low: 0.0004, high: 41.39 })).toEqual({ low: 0, high: 50 })
    expect(snap({ low: -47, high: 53 })).toEqual({ low: -60, high: 60 })
  })

  it('keeps an end which is a multiple already, and an extent of no span', () => {
    expect(snap({ low: 0, high: 20 })).toEqual({ low: 0, high: 20 })
    expect(snap({ low: 5, high: 5 })).toEqual({ low: 5, high: 5 })
  })
})

describe('the frame of a value axis', () => {
  it('fits what is drawn first', () => {
    expect(nextFrame(null, { low: 0, high: 13.8 }, false)).toEqual({ low: 0, high: 14 })
    expect(nextFrame(null, null, false)).toBeNull()
  })

  it('holds still while what is drawn uses at least half of it', () => {
    const held = { low: 0, high: 20 }
    expect(nextFrame(held, { low: 0, high: 12 }, false)).toBe(held)
    expect(nextFrame(held, { low: 0, high: 20 * SHRINK_BELOW }, false)).toBe(held)
    // nothing drawn keeps the frame
    expect(nextFrame(held, null, false)).toBe(held)
  })

  it('shrinks to fit what is drawn where it uses less than half of it', () => {
    // the 5 mg scenario of rapamycin: a curve of 14 ng/ml in the frame of 120 of the largest dose
    expect(nextFrame({ low: 0, high: 120 }, { low: 0, high: 13.8 }, false)).toEqual({
      low: 0,
      high: 14,
    })
  })

  it('grows at once to hold what is drawn, in a nice step', () => {
    expect(nextFrame({ low: 0, high: 14 }, { low: 0, high: 15.5 }, false)).toEqual({
      low: 0,
      high: 20,
    })
    // on both sides
    expect(nextFrame({ low: 0, high: 14 }, { low: -3, high: 10 }, false)).toEqual({
      low: -5,
      high: 15,
    })
  })

  it('fits what is drawn where a grown frame would leave it in a corner', () => {
    // a curve which moves from 0..10 to 50..60 would use a sixth of the union
    expect(nextFrame({ low: 0, high: 10 }, { low: 50, high: 60 }, false)).toEqual({
      low: 50,
      high: 60,
    })
  })

  it('compares the decades of a logarithmic axis', () => {
    // a frame of four decades holds a curve of two and a half
    const held = { low: 0.1, high: 1000 }
    expect(nextFrame(held, { low: 1, high: 300 }, true)).toBe(held)
    // and shrinks for a curve of one and a half
    expect(nextFrame(held, { low: 1, high: 30 }, true)).toEqual({ low: 1, high: 30 })
    // a logarithmic frame is not snapped: data within the decades keeps its limits
    expect(nextFrame(null, { low: 0.04, high: 13.8 }, true)).toEqual({ low: 0.04, high: 13.8 })
  })

  it('compares what a logarithmic axis shows, six decades below the largest value', () => {
    expect(nextFrame(null, { low: 1e-12, high: 100 }, true)).toEqual({ low: 1e-4, high: 100 })
    // a curve whose low end a grown frame cuts away below its decades gets a frame of its own
    expect(nextFrame({ low: 1, high: 1000 }, { low: 1e-6, high: 1e-3 }, true)).toEqual({
      low: 1e-6,
      high: 1e-3,
    })
  })
})
