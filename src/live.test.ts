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

  it('fills a curve over points from the answer of its binding', () => {
    const binding = LIVE.bindings.find((one) => one.simulation === null)
    expect(binding?.points).toHaveLength(3)
    const filled = filledSpec(LIVE.spec, {
      e7: {
        simulation: null,
        points: binding?.points ?? [],
        x: [1, 2, 3],
        y: [4, null, 6],
        x_unit: null,
        unit: 'µM',
      },
    })
    expect(elements(filled).get('e7')).toMatchObject({ x: [1, 2, 3], y: [4, null, 6] })
  })

  it('draws the fonts of an experiment on the type scale of the app, keeping their weights', () => {
    // the experiment draws a title of 20 px, labels of 18 px and ticks of 15 px, bold
    const fitted = fittedSpec(LIVE.spec, 1008)
    expect(fitted.fonts).toMatchObject({
      title: 14,
      plot_title: 13,
      label: 12,
      tick: 11,
      tick_y: 11,
      legend: 11,
      title_weight: 'bold',
      label_weight: 'bold',
    })
    // a size below the scale is kept
    const small = fittedSpec({ ...LIVE.spec, fonts: { title: 12, label: 11 } }, 1008)
    expect(small.fonts).toMatchObject({ title: 12, plot_title: 11, label: 11 })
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

  it('puts the legends below a figure which fills its box where the caller asks for it', () => {
    // a figure of one column in a card of half a page: its legend beside the plot would leave a
    // figure narrower than a phone, so it is drawn at the width of the card with its legend below
    const one = {
      ...LIVE.spec,
      width: 504,
      height: 360,
      grid: { rows: 1, columns: 1 },
      plots: (LIVE.spec.plots as { row: number; column: number }[]).slice(0, 1),
      legend: { scope: 'plot', position: 'outside' },
    }
    const beside = fittedSpec(one, 546)
    expect(beside.legend).toEqual({ scope: 'plot', position: 'outside' })
    const below = fittedSpec(one, 546, true)
    expect(below.width).toBe(546)
    expect(below.legend).toEqual({ scope: 'plot', position: 'bottom' })
    // at the aspect of the declaration, and with its fonts at their sizes, never scaled up
    expect(below.height).toBe(Math.round(360 * (546 / 504)))
    expect(below.fonts).toEqual(fittedSpec(one, 546).fonts)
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

describe('the axes of a live figure', () => {
  it('name no unit for a quantity without one', () => {
    const spec = {
      contract: 'figure/1',
      plots: [
        { id: 'p', x: { label: 'time', unit: 'h' }, y: { label: 'pH', unit: 'dimensionless' } },
      ],
    }
    const filled = filledSpec(spec as unknown as Parameters<typeof filledSpec>[0], null)
    const plot = (filled.plots as { x: { unit?: string }; y: { unit?: string } }[])[0]
    expect(plot?.x.unit).toBe('h')
    expect(plot?.y.unit).toBeUndefined()
  })
})
