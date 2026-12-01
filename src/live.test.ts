import { describe, expect, it } from 'vitest'

import type { FigureSpec, LiveDeclaration } from './contract'
import liveFixture from './fixtures/livefigure.json'
import { filledSpec, fittedSpec } from './live'

const LIVE = liveFixture as unknown as LiveDeclaration

/** The elements of a spec by their ids. */
function elements(spec: FigureSpec): Map<string, Record<string, unknown>> {
  const plots = spec.plots as { elements: Record<string, unknown>[] }[]
  return new Map(plots.flatMap((plot) => plot.elements.map((one) => [one.id as string, one])))
}

describe('the spec of a live figure', () => {
  it('fills the curves of a run into its bound elements and nothing else', () => {
    const filled = filledSpec(LIVE.spec, {
      e0: { simulation: 's', x: [0, 1], y: [2, Number.NaN], x_unit: 'min', unit: 'µM' },
    })
    expect(elements(filled).get('e0')).toMatchObject({ x: [0, 1], y: [2, null] })
    expect(elements(filled).get('e1')).toMatchObject({ x: [], y: [] })
    expect(elements(filled).get('e6')).toEqual(elements(LIVE.spec).get('e6'))
    // the declaration is not changed
    expect(elements(LIVE.spec).get('e0')).toMatchObject({ x: [], y: [] })
  })

  it('keeps the grid of a wide box and shrinks its fonts no smaller than 11 px', () => {
    const fitted = fittedSpec(LIVE.spec, 1008)
    expect(fitted.grid).toEqual(LIVE.spec.grid)
    expect(fitted.height).toBe(LIVE.spec.height)
    const narrow = fittedSpec(LIVE.spec, 700)
    expect(narrow.grid).toMatchObject({ rows: 1, columns: 2 })
    for (const size of Object.values(narrow.fonts as Record<string, unknown>)) {
      if (typeof size === 'number') {
        expect(size).toBeGreaterThanOrEqual(11)
      }
    }
  })

  it('draws the plots one below the other on a phone', () => {
    const fitted = fittedSpec(LIVE.spec, 358)
    expect(fitted.width).toBe(358)
    expect(fitted.grid).toMatchObject({ rows: 2, columns: 1 })
    const plots = fitted.plots as { row: number; column: number; id: string }[]
    expect(plots.map((one) => [one.id, one.row, one.column])).toEqual([
      ['p0', 0, 0],
      ['p1', 1, 0],
    ])
  })
})
