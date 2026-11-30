import { describe, expect, it } from 'vitest'

import { contentCentre, tabStep } from './geometry'

/** Tabs of the given widths side by side, the first starting at `start`. */
function row(widths: number[], start = 0): { left: number; right: number }[] {
  let left = start
  return widths.map((width) => {
    const one = { left, right: left + width }
    left += width
    return one
  })
}

describe('the step of a row of tabs which scrolls', () => {
  // six tabs in a view of 300 px with fades of 32 px: the third tab ends under the fade of the end
  const tabs = row([127, 48, 61, 116, 134, 90])
  const view = { left: 0, right: 300 }

  it('brings the first tab which is not wholly in view to the start, clear of the fade', () => {
    // the fourth tab, 236 to 352, lies beyond the end of 268 and is cut
    expect(tabStep(tabs, view, 32, true)).toBe(236 - 32)
  })

  it('brings the last tab which is not wholly in view at the start to the end, clear of the fade', () => {
    // scrolled by 204: the fourth tab starts at the fade, the third ends under it
    const scrolled = tabs.map((one) => ({ left: one.left - 204, right: one.right - 204 }))
    expect(tabStep(scrolled, view, 32, false)).toBe(32 - (300 - 32))
  })

  it('does nothing where no tab lies beyond the edge it steps towards', () => {
    expect(tabStep(tabs, view, 32, false)).toBe(0)
    const end = tabs.map((one) => ({ left: one.left - 276, right: one.right - 276 }))
    expect(tabStep(end, view, 32, true)).toBe(0)
  })

  it('steps past a tab wider than the view by the view less its fades', () => {
    // a tab which starts at the fade and ends beyond the view, and one which covers all of it
    expect(tabStep(row([500, 40], 32), view, 32, true)).toBe(300 - 64)
    expect(tabStep(row([500], -200), view, 32, false)).toBe(-(300 - 64))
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
