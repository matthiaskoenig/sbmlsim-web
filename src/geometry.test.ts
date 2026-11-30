import { describe, expect, it } from 'vitest'

import {
  contentCentre,
  isPreview,
  readableScale,
  tabReveal,
  tabStep,
  tabStops,
  tabWindow,
} from './geometry'

/** Tabs of the given widths side by side, the first starting at `start`. */
function row(widths: number[], start = 0): { left: number; right: number }[] {
  let left = start
  return widths.map((width) => {
    const one = { left, right: left + width }
    left += width
    return one
  })
}

describe('a row of tabs which scrolls', () => {
  // six tabs of 576 px in a view of 302 px, which scrolls 274 px at most
  const tabs = row([127, 48, 61, 116, 134, 90])
  const width = 302
  const max = 576 - width

  it('comes to rest where a tab begins at the start of the view, or at its end', () => {
    expect(tabStops(tabs, max)).toEqual([0, 127, 175, 236, 274])
  })

  it('steps forward to the first tab which is not wholly in view', () => {
    // in view from 0: the tabs up to 236; the fourth, 236 to 352, is cut
    expect(tabStep(tabs, 0, width, max, true)).toBe(236)
    // from 236 the last tabs fit, so the row steps to its end
    expect(tabStep(tabs, 236, width, max, true)).toBe(274)
    // at its end, nothing lies beyond
    expect(tabStep(tabs, 274, width, max, true)).toBe(274)
  })

  it('steps back by as many whole tabs before the view as fit it, the first at its start', () => {
    // from the end the first whole tab is the fifth, at 352: before it fit the tabs from 127
    expect(tabStep(tabs, 274, width, max, false)).toBe(127)
    expect(tabStep(tabs, 236, width, max, false)).toBe(0)
    expect(tabStep(tabs, 0, width, max, false)).toBe(0)
  })

  it('steps past a tab wider than the view', () => {
    const wide = row([500, 40, 40])
    expect(tabStep(wide, 0, 300, 280, true)).toBe(280)
    expect(tabStep(row([40, 500, 40, 300]), 40, 300, 580, true)).toBe(540)
    expect(tabStep(row([40, 500, 40]), 280, 300, 280, false)).toBe(40)
  })

  it('every step comes to rest at a stop of the row', () => {
    const stops = tabStops(tabs, max)
    let scroll = 0
    for (let step = 0; step < 4; step += 1) {
      scroll = tabStep(tabs, scroll, width, max, true)
      expect(stops).toContain(scroll)
    }
    for (let step = 0; step < 4; step += 1) {
      scroll = tabStep(tabs, scroll, width, max, false)
      expect(stops).toContain(scroll)
    }
    expect(scroll).toBe(0)
  })

  it('shows a tab whole with the least move, at a stop', () => {
    // wholly in view: no move
    expect(tabReveal(tabs, 1, 0, width, max)).toBe(0)
    // the fifth tab ends at 486: the first stop where it ends in view is 236
    expect(tabReveal(tabs, 4, 0, width, max)).toBe(236)
    // the last ends at the end of the row
    expect(tabReveal(tabs, 5, 0, width, max)).toBe(274)
    // a tab before the view begins at its start
    expect(tabReveal(tabs, 1, 274, width, max)).toBe(127)
  })

  it('draws only the tabs wholly in view', () => {
    // at 0 the tabs up to 236 are whole: the 66 px of the cut fourth tab are hidden
    expect(tabWindow(tabs, 0, width)).toEqual({ start: 0, end: 66 })
    // at the end the fifth tab is the first whole one, at 352: the 78 px before it are hidden
    expect(tabWindow(tabs, 274, width)).toEqual({ start: 78, end: 0 })
    // in the middle of a swipe both edges cut a tab
    expect(tabWindow(tabs, 100, width)).toEqual({ start: 27, end: 50 })
    // a tab wider than the view is drawn whole
    expect(tabWindow(row([500]), 100, 300)).toEqual({ start: 0, end: 0 })
  })
})

describe('the centre of what a drawing draws', () => {
  const outer = { left: 0, top: 0, right: 1460, bottom: 818 }

  it('is the centre of its parts, without the backdrop which covers all of it', () => {
    const parts = [
      { ...outer },
      { left: 20, top: 30, right: 120, bottom: 42 },
      { left: 600, top: 300, right: 800, bottom: 500 },
    ]
    expect(contentCentre(parts, outer)).toEqual({ x: 410, y: 265 })
  })

  it('leaves out a part without a size, a definition or a style', () => {
    const parts = [
      { left: 0, top: 0, right: 0, bottom: 0 },
      { left: 600, top: 300, right: 800, bottom: 500 },
    ]
    expect(contentCentre(parts, outer)).toEqual({ x: 700, y: 400 })
  })

  it('is the centre of the drawing where it draws nothing but its backdrop', () => {
    expect(contentCentre([{ ...outer }], outer)).toEqual({ x: 730, y: 409 })
    expect(contentCentre([], outer)).toEqual({ x: 730, y: 409 })
  })

  it('follows the drawing where the window placed it', () => {
    const moved = { left: -500, top: 100, right: 960, bottom: 918 }
    const parts = [{ left: 100, top: 400, right: 300, bottom: 600 }]
    expect(contentCentre(parts, moved)).toEqual({ x: 200, y: 500 })
  })
})

describe('the scale a drawing is read at', () => {
  it('is its own size where its labels are readable', () => {
    // the labels of the whole-body figure of a package: names of 12.5 px, keys of 11 px and
    // annotations of 8.5 and 10 px
    expect(readableScale([12.5, 12.5, 12.5, 11, 11, 10, 8.5], 11)).toBe(1)
    expect(readableScale([11], 11)).toBe(1)
  })

  it('enlarges a drawing until the label of the middle size is readable', () => {
    expect(readableScale([8, 8, 8], 11)).toBe(1.375)
    // the median of an even number of labels is the mean of the two in the middle
    expect(readableScale([4, 6, 10, 30], 11)).toBe(1.375)
  })

  it('never shrinks a drawing, and leaves one without labels at its own size', () => {
    expect(readableScale([24, 30], 11)).toBe(1)
    expect(readableScale([], 11)).toBe(1)
    expect(readableScale([Number.NaN, 0, -3], 11)).toBe(1)
  })
})

describe('a drawing which is a preview of itself', () => {
  it('is a wide drawing in a box of the width of a phone', () => {
    // the whole-body figure of 1460 px in the column of a phone of 390 px
    expect(isPreview(358, 1460, 480, 0.75)).toBe(true)
  })

  it('is no drawing in a wider box, whose parts a pointer aims at', () => {
    expect(isPreview(590, 1460, 480, 0.75)).toBe(false)
  })

  it('is no drawing drawn near its own size, whose labels are read as it is', () => {
    expect(isPreview(358, 400, 480, 0.75)).toBe(false)
  })

  it('is no drawing which is not laid out or states no size', () => {
    expect(isPreview(0, 1460, 480, 0.75)).toBe(false)
    expect(isPreview(358, 0, 480, 0.75)).toBe(false)
  })
})
