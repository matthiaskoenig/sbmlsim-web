import { describe, expect, it } from 'vitest'

import type { MapDeclaration, MapReadout } from './contract'
import mapFixture from './fixtures/mappanel.json'
import {
  MAX_FPS,
  PLAY_SECONDS,
  barLabel,
  fittedTitle,
  frameAt,
  framesOf,
  mapSpec,
  multipleLayout,
  multipleWidth,
  playStep,
  scaleOf,
  valuesAt,
  zoneCurves,
  zoneSpec,
} from './map'

const MAP = mapFixture as unknown as MapDeclaration

/** A readout of three polygons. */
function readout(more: Partial<MapReadout> = {}): MapReadout {
  return { id: 'r', label: 'R', unit: 'mM', targets: ['a', 'b', 'c'], scale: null, ...more }
}

describe('the curves of a zone', () => {
  it('fill the templates per readout as sbmlsim fills them', () => {
    expect(zoneCurves(MAP, 'z7')).toEqual([
      { id: '[O2_z7]', label: 'oxygen, z7', unit: 'mM', scale: 'linear' },
      { id: '[ATP_z7]', label: 'ATP, z7', unit: 'mM', scale: 'linear' },
    ])
  })

  it('take a curve once, the unit of its readout without one of its own, none for no polygon', () => {
    const declared: MapDeclaration = {
      ...MAP,
      readouts: [
        { ...readout(), id: 'x', label: 'X', unit: 'mM', targets: MAP.geometry.ids.map(() => 's') },
        { ...readout(), id: 'y', label: 'Y', unit: 'h', targets: MAP.geometry.ids.map((id) => id) },
      ],
      curves_of_zone: [
        { id: '{target}', label: '{readout} of {zone} {zone}', unit: null, scale: 'log' },
      ],
    }
    expect(zoneCurves(declared, 'z2')).toEqual([
      { id: 's', label: 'X of z2 z2', unit: 'mM', scale: 'log' },
      { id: 'z2', label: 'Y of z2 z2', unit: 'h', scale: 'log' },
    ])
    expect(zoneCurves(declared, 'nowhere')).toEqual([])
  })
})

describe('the frames of a run', () => {
  it('take the state after a change of two rows of one time', () => {
    expect(framesOf([0, 1, 1, 2, 3, 3])).toEqual([0, 2, 3, 5])
    expect(framesOf([])).toEqual([])
  })

  it('find the frame nearest to a time, the last for the end', () => {
    const x = [0, 1, 1, 2, 3]
    const frames = framesOf(x)
    expect(frameAt(frames, x, null)).toBe(3)
    expect(frameAt(frames, x, 1.2)).toBe(1)
    expect(frameAt(frames, x, -5)).toBe(0)
    expect(frameAt([], [], 2)).toBe(0)
  })
})

describe('the values and the scale of a readout', () => {
  const run = {
    x: [0, 1],
    curves: { a: [[1, 2]], b: [[null, 4]], c: [[Number.NaN, -1]] },
  }

  it('give a value which is no finite number as a gap', () => {
    expect(valuesAt(readout(), run, 0)).toEqual([1, null, null])
    expect(valuesAt(readout(), null, 0)).toEqual([null, null, null])
  })

  it('take the ends the declaration leaves to the data over every zone and time', () => {
    expect(scaleOf(readout(), run)).toMatchObject({ name: 'viridis', low: -1, high: 4 })
    expect(
      scaleOf(readout({ scale: { ...scaleOf(readout(), null), low: 0, high: null } }), run),
    ).toMatchObject({ low: 0, high: 4 })
    // a log scale takes the positive values alone
    const log = scaleOf(readout(), null)
    expect(
      scaleOf(readout({ scale: { ...log, low: null, high: null, log: true } }), run),
    ).toMatchObject({ low: 1, high: 4, log: true })
  })

  it('keep a readout of one value as a scale of one value, and stops as they are', () => {
    const flat = { x: [0], curves: { a: [[2]], b: [[2]], c: [[2]] } }
    expect(scaleOf(readout(), flat)).toMatchObject({ low: 2, high: 2 })
    const stops: [number, string][] = [
      [0, '#000000'],
      [1, '#ffffff'],
    ]
    const given = { ...scaleOf(readout(), null), name: null, stops }
    expect(scaleOf(readout({ scale: given }), flat)).toMatchObject({ name: null, stops })
  })
})

describe('the spec of the maps', () => {
  const run = { x: [0, 1], curves: {} }
  const state = (width: number, selected: string | null = null) => ({
    declaration: MAP,
    run,
    scales: MAP.readouts.map((one) => scaleOf(one, run)),
    row: 1,
    selected,
    width,
    units: ['mM', 'mM'],
  })

  it('draws a map per readout side by side, each with its bar, pickable and of no axes', () => {
    const spec = mapSpec(state(700)) as { plots: Record<string, unknown>[]; grid: unknown }
    expect(spec.grid).toMatchObject({ rows: 1, columns: 2 })
    expect(spec.plots.map((one) => one.title)).toEqual(['oxygen', 'ATP'])
    for (const plot of spec.plots) {
      expect(plot.aspect).toBe('equal')
      expect(plot.colorbar).toBeDefined()
      const map = (plot.elements as Record<string, unknown>[])[0]
      expect(map).toMatchObject({ kind: 'polygons', pickable: true, missing: '#d3d3d3' })
    }
  })

  it('lays the maps out one below the other on a phone, no text under 11 px', () => {
    const spec = mapSpec(state(358)) as { grid: unknown; fonts: Record<string, unknown> }
    expect(spec.grid).toMatchObject({ rows: 2, columns: 1 })
    for (const size of Object.values(spec.fonts).filter((one) => typeof one === 'number')) {
      expect(size).toBeGreaterThanOrEqual(11)
    }
  })

  it('draws one bar for maps of one scale and unit in a row', () => {
    const shared = { ...state(700), scales: MAP.readouts.map(() => scaleOf(readout(), null)) }
    const spec = mapSpec(shared) as { plots: Record<string, unknown>[] }
    expect(spec.plots.map((one) => one.colorbar !== undefined)).toEqual([false, true])
  })

  it('closes the seams between polygons by an outline of each in its own fill', () => {
    const spec = mapSpec(state(700)) as { plots: { elements: Record<string, unknown>[] }[] }
    const map = spec.plots[0]?.elements[0]
    expect(map?.stroke).toBeUndefined()
    expect(map?.stroke_width).toBeGreaterThan(0)
  })

  it('draws the marks in the colours of the scheme it is given', () => {
    const marks = (given?: { fill: string; edge: string }): unknown => {
      const spec = mapSpec({ ...state(700), ...(given === undefined ? {} : { marks: given }) }) as {
        plots: { elements: { id: string; style?: { marker?: unknown } }[] }[]
      }
      return spec.plots[0]?.elements.find((one) => one.id.endsWith('-marks'))?.style?.marker
    }
    // the canvas and the axes of the light theme, which a light page restyles
    expect(marks()).toMatchObject({ fill: '#ffffff', edge: '#3b424d' })
    // a dark page resolves its surface and its soft text
    expect(marks({ fill: '#1a1e24', edge: '#9aa4b2' })).toMatchObject({
      fill: '#1a1e24',
      edge: '#9aa4b2',
    })
  })

  it('outlines the selected zone on every map', () => {
    const spec = mapSpec(state(700, 'z3')) as { plots: { elements: { id: string }[] }[] }
    for (const plot of spec.plots) {
      expect(plot.elements.some((one) => one.id.endsWith('-selected'))).toBe(true)
    }
  })

  it('draws the curves of a zone per unit with the time of the slider', () => {
    const spec = zoneSpec({
      curves: zoneCurves(MAP, 'z1'),
      run: { x: [0, 1], curves: { '[O2_z1]': [[0.2, null]], '[ATP_z1]': [[1, 2]] } },
      time: 1,
      xUnit: 'min',
      width: 600,
    }) as { plots: { elements: Record<string, unknown>[] }[] }
    expect(spec.plots).toHaveLength(1)
    const elements = spec.plots[0]?.elements ?? []
    expect(elements.map((one) => one.kind)).toEqual(['curve', 'curve', 'rule'])
    expect(elements[0]).toMatchObject({ x: [0, 1], y: [0.2, null] })
  })
})

describe('the label of a colour bar', () => {
  const scale = (low: number, high: number) => ({
    ...scaleOf(readout(), null),
    low,
    high,
  })
  const readouts = [readout({ id: 'a', label: 'A' }), readout({ id: 'b', label: 'B' })]

  it('names the readouts of a bar the maps of a row share, with their unit', () => {
    const shared = [scale(0, 1), scale(0, 1)]
    expect(barLabel(readouts, shared, ['mmol/l', 'mmol/l'], 1, 2)).toBe('A, B [mmol/l]')
  })

  it('is the unit alone for a map with a bar of its own', () => {
    const own = [scale(0, 1), scale(0, 2)]
    expect(barLabel(readouts, own, ['mmol/l', 'mmol/l'], 0, 2)).toBe('[mmol/l]')
    expect(barLabel(readouts, own, ['mmol/l', 'mmol/l'], 1, 2)).toBe('[mmol/l]')
    // another unit, or a map of the next row, has its own bar as well
    const shared = [scale(0, 1), scale(0, 1)]
    expect(barLabel(readouts, shared, ['mmol/l', 'h'], 1, 2)).toBe('[h]')
    expect(barLabel(readouts, shared, ['mmol/l', 'mmol/l'], 1, 1)).toBe('[mmol/l]')
    expect(barLabel(readouts, shared, [null, null], 0, 1)).toBe('')
  })

  it('compares the scales of the data, not the ones declared, which both leave to the data', () => {
    // both readouts declare no scale: their data give them other ends, so each has its own bar
    const run = { x: [0], curves: { a: [[1]], b: [[1]], c: [[1]], d: [[5]], e: [[5]], f: [[5]] } }
    const auto = [
      readout({ id: 'a', label: 'A' }),
      readout({ id: 'b', label: 'B', targets: ['d', 'e', 'f'] }),
    ]
    const resolved = auto.map((one) => scaleOf(one, run))
    expect(barLabel(auto, resolved, ['mmol/l', 'mmol/l'], 1, 2)).toBe('[mmol/l]')
  })
})

describe('play', () => {
  it('draws every frame of a short run, at its speed', () => {
    expect(playStep(81, 1)).toEqual({ interval: (1000 * PLAY_SECONDS) / 81, stride: 1 })
    expect(playStep(81, 2).interval).toBeCloseTo((1000 * PLAY_SECONDS) / 162)
  })

  it('steps over frames of a long run, never faster than its frames per second', () => {
    const { interval, stride } = playStep(2000, 1)
    expect(interval).toBeCloseTo(1000 / MAX_FPS)
    expect(stride).toBe(Math.ceil(2000 / PLAY_SECONDS / MAX_FPS))
  })
})

describe('a map of a scan of the page', () => {
  it('takes the ends of a scale over the runs of every value of the scan', () => {
    const first = { x: [0, 1], curves: { a: [[1, 2]], b: [[1, 2]], c: [[1, 2]] } }
    const second = { x: [0, 1], curves: { a: [[3, 9]], b: [[3, 9]], c: [[3, 9]] } }
    expect(scaleOf(readout(), first)).toMatchObject({ low: 1, high: 2 })
    expect(scaleOf(readout(), first, [second, null])).toMatchObject({ low: 1, high: 9 })
  })

  it('draws the curves of a zone once per value, one entry of the legend per curve', () => {
    const curves = zoneCurves(MAP, 'z7')
    const runOf = (factor: number) => ({
      x: [0, 1],
      curves: Object.fromEntries(curves.map((curve) => [curve.id, [[factor, 2 * factor]]])),
    })
    const spec = zoneSpec({
      curves,
      run: runOf(1),
      time: 0,
      xUnit: 'min',
      width: 640,
      scan: { runs: [runOf(1), runOf(2), null], colors: ['#440154', '#21918c', '#fde725'] },
    }) as { plots: { elements: Record<string, unknown>[] }[] }
    const lines = spec.plots.flatMap((plot) => plot.elements).filter((one) => one.kind === 'curve')
    expect(lines).toHaveLength(curves.length * 3)
    const oxygen = lines.filter((one) => one.legend === 'zone-[O2_z7]')
    expect(oxygen.map((one) => (one.style as { color: string }).color)).toEqual([
      '#440154',
      '#21918c',
      '#fde725',
    ])
    expect(oxygen.map((one) => one.y)).toEqual([[1, 2], [2, 4], []])
    // the curves differ by their line type, every value of a curve by its colour alone
    const types = lines.map((one) => (one.style as { line: { type: string } }).line.type)
    expect(new Set(types)).toEqual(new Set(['solid', 'dashed']))
  })

  it('puts the legend of the curves of a zone of a scan below the plot on a phone', () => {
    const curves = zoneCurves(MAP, 'z7')
    const run = { x: [0, 1], curves: Object.fromEntries(curves.map((c) => [c.id, [[1, 2]]])) }
    const of = (width: number, scan: boolean) =>
      (
        zoneSpec({
          curves,
          run,
          time: 0,
          xUnit: 'min',
          width,
          ...(scan ? { scan: { runs: [run, run], colors: ['#440154', '#fde725'] } } : {}),
        }) as { legend: { position: string } }
      ).legend.position
    expect(of(300, true)).toBe('bottom')
    expect(of(640, true)).toBe('inside')
    expect(of(300, false)).toBe('inside')
  })
})

describe('the small multiples of a scan', () => {
  it('take two columns on a phone, more where every map keeps its least width', () => {
    expect(multipleLayout(340, 4)).toEqual({ columns: 2, centred: false })
    // three values on a phone: two columns and the third map centred under them
    expect(multipleLayout(340, 3)).toEqual({ columns: 2, centred: true })
    // three values on a wide screen are one row
    expect(multipleLayout(1000, 3)).toEqual({ columns: 3, centred: false })
    expect(multipleLayout(1000, 5)).toEqual({ columns: 5, centred: false })
    expect(multipleLayout(600, 5)).toEqual({ columns: 4, centred: true })
    expect(multipleWidth(340, 2)).toBe(140)
  })

  it('draw every map as wide as its cell, a centred last row and one bar of a readout under them', () => {
    const run = { x: [0], curves: {} }
    const spec = mapSpec({
      declaration: MAP,
      run,
      scales: MAP.readouts.map(() => scaleOf(readout(), null)),
      row: 0,
      selected: null,
      width: 340,
      units: MAP.readouts.map(() => 'mM'),
      multiples: {
        runs: [run, run, run],
        labels: ['1 ml/min', '2 ml/min', '3 ml/min'],
        titles: ['1', '2', '3'],
        title: 'flow [ml/min]',
      },
    }) as { title: string; plots: Record<string, unknown>[]; grid: { columns: number } }
    expect(spec.title).toBe('flow [ml/min]')
    expect(spec.grid.columns).toBe(4)
    const maps = spec.plots.filter((one) =>
      String(one.id).startsWith(`map-${MAP.readouts[0]?.id ?? ''}-`),
    )
    expect(maps.map((one) => [one.column, one.column_span, one.title])).toEqual([
      [0, 2, '1'],
      [2, 2, '2'],
      [1, 2, '3'],
    ])
    // no bar right of a map, one bar of every readout under its maps
    expect(spec.plots.filter((one) => 'colorbar' in one)).toEqual([])
    const bars = spec.plots.filter((one) => String(one.id).startsWith('bar-'))
    expect(bars).toHaveLength(MAP.readouts.length)
    expect(bars[0]).toMatchObject({ column: 0, column_span: 4, x: { label: 'oxygen [mM]' } })
  })

  it('shorten a title which is wider than its map with an ellipsis', () => {
    expect(fittedTitle('2', 100, 13)).toBe('2')
    const cut = fittedTitle('medium change at 40 and 80 min', 100, 13)
    expect(cut.endsWith('…')).toBe(true)
    expect(Array.from(cut).length * 13 * 0.6).toBeLessThanOrEqual(100)
  })
})
