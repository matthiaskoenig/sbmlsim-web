import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { beforeAll, describe, expect, it } from 'vitest'
import { loadPlot } from 'sbmlsim-core/plot'
import { boxStats, histogram } from 'sbmlsim-core/summary'

import { PanelRequestError } from './client'
import type {
  DrawHistogram,
  PanelAxis,
  PopulationDeclaration,
  PopulationResponse,
  ScalarBoxPlot,
} from './contract'
import fixture from './fixtures/populationpanel.json'
import { NARROW, fontsOf } from './map'
import {
  COUNT_LABEL,
  boxTitle,
  countTitle,
  histogramTitle,
  MARK_GLYPH,
  ROOM_TEXT,
  TWO_COLUMNS,
  WAITING,
  countTicks,
  drawnAxes,
  enclosingTicks,
  histogramRange,
  labelWidth,
  plotRooms,
  roomsExact,
  failedValues,
  markId,
  valueTicks,
  DARK_COLORS,
  LIGHT_COLORS,
  NO_SUMMARIES,
  POPULATION_CONCURRENCY,
  drawsPopulations,
  populationProgress,
  populationRequest,
  populationSpec,
  requestValues,
  runQueue,
  scanTicks,
} from './population'
import type { PopulationSlot, PopulationState, QueueSlot } from './population'
import type { Plot, Renderer } from './renderer'

// The declaration and the answers are the ones the service of sbmlsim gives for the toy population
// of `examples.panels.population` (`src/fixtures/populationpanel.json`); the summaries are the
// real ones of `sbmlsim-core/summary` and the spec is drawn by the real renderer, so a spec the
// renderer refuses fails here.

const DECLARATION = fixture.declaration as unknown as PopulationDeclaration
const ANSWERS = fixture.answers as unknown as PopulationResponse[]

let plot: Plot

beforeAll(async () => {
  const path = fileURLToPath(import.meta.resolve('sbmlsim-core/runtime/plot.wasm'))
  plot = await loadPlot(new Uint8Array(readFileSync(path)))
})

/** The renderer of a page which registered the summaries of sbmlsim-core. */
function summaries(): Renderer {
  return {
    plot,
    attachFigure: () => ({ update: () => undefined, dispose: () => undefined }),
    boxStats,
    histogram,
  }
}

/** The slot of an answer, `null` for a value which has not answered. */
function slotOf(answer: PopulationResponse | null | undefined): PopulationSlot | null {
  return answer === null || answer === undefined ? null : { kind: 'answer', answer }
}

/** The state of the panel with the answers of some of its scan values. */
function state(
  answers: (PopulationResponse | PopulationSlot | null)[],
  width = 720,
): PopulationState {
  const slots = answers.map((one) => (one !== null && 'kind' in one ? one : slotOf(one)))
  return { declaration: DECLARATION, slots, width }
}

/** Wait for every pending promise and timer of a test. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** The plots of a spec. */
function plotsOf(spec: object): Record<string, unknown>[] {
  return (spec as { plots: Record<string, unknown>[] }).plots
}

/** The ticks of an axis, every one of which is labelled. */
function visibleTicks(axis: unknown): number[] {
  return ((axis ?? {}) as { ticks?: number[] }).ticks ?? []
}

/** The lines of the axes of every plot of a spec as the renderer draws them. */
function axisLines(spec: object): string[] {
  const svg = plot.render(spec)
  return [...svg.matchAll(/data-axis="(x|y)"><g class="charton-axis-line"><path d="([^"]+)"/g)].map(
    (match) => `${match[1] ?? ''} ${match[2] ?? ''}`,
  )
}

/** The elements of a plot of a spec, by its position. */
function elementsOf(spec: object, index: number): Record<string, unknown>[] {
  return (plotsOf(spec)[index]?.elements ?? []) as Record<string, unknown>[]
}

/** An answer of the fixture with the scalars and draws of some patients replaced. */
function answerWith(
  base: PopulationResponse,
  scalars: Record<string, (number | null)[]>,
  failed: number[],
): PopulationResponse {
  return {
    ...base,
    scalars: { ...base.scalars, ...scalars },
    status: { ok: failed.length === 0, patients: base.status.patients, failed },
  }
}

describe('the queue of the requests of a population', () => {
  it('at most four population requests are in flight', async () => {
    const values = Array.from({ length: 16 }, (_, index) => index / 10)
    let flying = 0
    let most = 0
    const answered: number[] = []
    await runQueue(
      values,
      async (value) => {
        flying += 1
        most = Math.max(most, flying)
        await new Promise((resolve) => setTimeout(resolve, 1 + ((value * 37) % 5)))
        flying -= 1
        return value * 2
      },
      POPULATION_CONCURRENCY,
      undefined,
      (slot, value) => {
        expect(slot).toEqual({ kind: 'answer', answer: value * 2 })
        answered.push(value)
      },
    )
    expect(POPULATION_CONCURRENCY).toBe(4)
    expect(most).toBe(4)
    expect(answered.sort((a, b) => a - b)).toEqual(values)
  })

  it('starts no request and calls back no answer once it is stopped', async () => {
    const controller = new AbortController()
    const started: number[] = []
    const answered: number[] = []
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const queue = runQueue(
      [1, 2, 3, 4, 5, 6],
      async (value) => {
        started.push(value)
        await gate
        return value
      },
      2,
      controller.signal,
      (_, value) => answered.push(value),
    )
    await Promise.resolve()
    controller.abort()
    release()
    await expect(queue).rejects.toBeDefined()
    expect(started).toEqual([1, 2])
    expect(answered).toEqual([])
  })

  it('one failing request among four marks its slot with its reason, the others draw', async () => {
    const drawn = new Map<number, QueueSlot<PopulationResponse>>()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const reason = 'The value 0.5 of the scan of the knob resection is refused.'
    const values = [0.1, 0.5, 0.9, 0.7]
    const slots = runQueue(
      values,
      async (value, index) => {
        if (value === 0.5) {
          throw new PanelRequestError('http', undefined, reason)
        }
        // the answers after the failure arrive later, and still draw
        await gate
        return ANSWERS[index % ANSWERS.length] ?? Promise.reject(new Error('no answer'))
      },
      POPULATION_CONCURRENCY,
      undefined,
      (slot, value) => drawn.set(value, slot),
    )
    await settle()
    expect([...drawn.keys()]).toEqual([0.5])
    release()
    const settled = await slots
    expect(settled.map((one) => one?.kind)).toEqual(['answer', 'failure', 'answer', 'answer'])
    expect(settled[1]).toEqual({ kind: 'failure', failure: 'http', reason })
    expect(drawn.get(0.5)).toEqual(settled[1])
    expect([...drawn.keys()].sort()).toEqual([0.1, 0.5, 0.7, 0.9])
    // the spec draws the three answered values and leaves the failed slot empty
    const declaration = { ...DECLARATION, scan: { knob: 'resection', values } }
    const spec = populationSpec({ declaration, slots: settled, width: 720 }, summaries())
    expect(elementsOf(spec, 0)[0]?.positions).toEqual([0.1, 0.9, 0.7])
    expect(populationProgress(settled)).toMatchObject({ answered: 3, total: 4 })
    expect(failedValues(declaration, settled).map((one) => one.value)).toEqual([0.5])
  })

  it('a knob change mid-flight draws nothing of the old state', async () => {
    const drawn: { state: string; value: number }[] = []
    const releases: (() => void)[] = []
    const run = (state: string) => (value: number) =>
      new Promise<string>((resolve) => {
        releases.push(() => {
          resolve(`${state}:${String(value)}`)
        })
      })
    const old = new AbortController()
    const first = runQueue([1, 2, 3], run('old'), POPULATION_CONCURRENCY, old.signal, (_, value) =>
      drawn.push({ state: 'old', value }),
    )
    await settle()
    // the knob moves: the state of before is stopped and the new one starts
    old.abort()
    const current = new AbortController()
    const second = runQueue(
      [1, 2, 3],
      run('new'),
      POPULATION_CONCURRENCY,
      current.signal,
      (_, value) => drawn.push({ state: 'new', value }),
    )
    await settle()
    // the answers of both states arrive, the old ones last
    for (const release of [...releases].reverse()) {
      release()
    }
    await expect(first).rejects.toBeDefined()
    const slots = await second
    expect(drawn.every((one) => one.state === 'new')).toBe(true)
    expect(drawn.map((one) => one.value).sort()).toEqual([1, 2, 3])
    expect(slots.map((one) => (one?.kind === 'answer' ? one.answer : null))).toEqual([
      'new:1',
      'new:2',
      'new:3',
    ])
  })

  it('takes a request which ends as aborted for a stop and not a failure', async () => {
    const slots = await runQueue(
      [1, 2],
      (value) =>
        value === 1 ? Promise.reject(new PanelRequestError('aborted')) : Promise.resolve(value),
      1,
    )
    expect(slots).toEqual([null, { kind: 'answer', answer: 2 }])
  })
})

describe('the request of a population', () => {
  const optional: PanelAxis = {
    id: 'volume',
    label: 'volume',
    target: null,
    unit: 'ml',
    kind: 'range',
    min: 500,
    max: 3000,
    steps: 5,
    choices: [],
    default: 1500,
    optional: true,
  }
  const required: PanelAxis = {
    id: 'weight',
    label: 'weight',
    target: 'targetA',
    unit: 'kg',
    kind: 'range',
    min: 30,
    max: 140,
    steps: 5,
    choices: [],
    default: 75,
  }

  it('an unknown optional knob is null', () => {
    expect(requestValues([optional, required], {})).toEqual({ volume: null, weight: 75 })
    expect(requestValues([optional, required], { volume: null, weight: null })).toEqual({
      volume: null,
      weight: 75,
    })
    // a known value at the lower bound is known and not unknown
    expect(requestValues([optional, required], { volume: 500, weight: 80 })).toEqual({
      volume: 500,
      weight: 80,
    })
  })

  it('sends every knob but the knob of the scan, and the value of the scan', () => {
    expect(populationRequest(DECLARATION, { bw: 80 }, 0.5, '')).toEqual({
      values: { bw: 80, age: 50, liver_volume: null },
      scan: 0.5,
    })
    expect(populationRequest(DECLARATION, {}, 0.9, 'male')).toEqual({
      values: { bw: 75, age: 50, liver_volume: null },
      scan: 0.9,
      variant: 'male',
    })
  })
})

describe('the drawing of a population', () => {
  it('the spec has a box per answered scan value', () => {
    const answers = [ANSWERS[0] ?? null, null, ANSWERS[2] ?? null]
    const spec = populationSpec(state(answers), summaries())
    // one plot per declared plot, in their order
    expect(plotsOf(spec).map((one) => one.id)).toEqual([
      'box-R15',
      'box-p',
      'histogram-FUPTAKE',
      'histogram-LIVVOLKG',
      'histogram-LIVBFKG',
    ])
    const [box] = elementsOf(spec, 0)
    expect(box?.kind).toBe('box')
    expect(box?.positions).toEqual([0.1, 0.9])
    expect(box?.stats).toEqual([
      boxStats(ANSWERS[0]?.scalars.R15 ?? []),
      boxStats(ANSWERS[2]?.scalars.R15 ?? []),
    ])
    // the axis of the scan is the same whichever values have answered, so a slot stays where it is
    const all = populationSpec(state(ANSWERS), summaries())
    expect(plotsOf(spec)[0]?.x).toEqual(plotsOf(all)[0]?.x)
    expect(elementsOf(all, 0)[0]?.positions).toEqual([0.1, 0.5, 0.9])
    // the limits a box plot declares are its axis
    expect(plotsOf(all)[1]?.y).toMatchObject({ label: 'risk of an outcome', min: 0, max: 1 })
    // a histogram of the draws of the last answered scan value
    const [bins] = elementsOf(spec, 2)
    expect(bins).toMatchObject({
      kind: 'histogram',
      ...histogram(ANSWERS[2]?.draws.FUPTAKE ?? [], 20),
    })
    expect(plot.render(spec)).toContain('<svg')
    expect(plot.render(all)).toContain('<svg')
  })

  it('draws the axes and no box before an answer', () => {
    const spec = populationSpec(state([null, null, null]), summaries())
    expect(elementsOf(spec, 0)).toEqual([])
    expect(elementsOf(spec, 2)).toEqual([])
    expect(plot.render(spec)).toContain('<svg')
  })

  it('a scan value without a finite scalar leaves its slot empty', () => {
    const [first, second, third] = ANSWERS
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('the fixture has three answers')
    }
    const patients = first.status.patients
    const everyone = Array.from({ length: patients }, (_, index) => index)
    const failed = answerWith(
      second,
      Object.fromEntries(Object.keys(second.scalars).map((id) => [id, everyone.map(() => null)])),
      everyone,
    )
    // a patient which integrated and whose reduction is undefined is null and not failed
    const undefinedOne = answerWith(
      third,
      { R15: third.scalars.R15?.map((value, index) => (index === 0 ? null : value)) ?? [] },
      [],
    )
    const spec = populationSpec(state([first, failed, undefinedOne]), summaries())
    const [box] = elementsOf(spec, 0)
    expect(box?.positions).toEqual([0.1, 0.9])
    expect(box?.stats).toEqual([
      boxStats(first.scalars.R15 ?? []),
      boxStats((third.scalars.R15 ?? []).slice(1)),
    ])
    expect(populationProgress([first, failed, undefinedOne].map(slotOf))).toEqual({
      answered: 3,
      total: 3,
      patients: 3 * patients,
      failed: patients,
    })
    expect(populationProgress([null, failed, null].map(slotOf))).toEqual({
      answered: 1,
      total: 3,
      patients,
      failed: patients,
    })
    expect(plot.render(spec)).toContain('<svg')
  })

  it('one plot per row below 700 px and two from it on', () => {
    const narrow = populationSpec(state(ANSWERS, 390), summaries())
    expect(390).toBeLessThan(NARROW)
    expect((narrow as { width: number }).width).toBe(390)
    expect(plotsOf(narrow).map((one) => [one.row, one.column])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 0],
    ])
    expect((narrow as { grid: unknown }).grid).toMatchObject({ rows: 5, columns: 1 })
    // a tablet or a card of half a page: one plot per row, each wider than on a phone
    const tablet = populationSpec(state(ANSWERS, TWO_COLUMNS - 1), summaries())
    expect((tablet as { grid: unknown }).grid).toMatchObject({ rows: 5, columns: 1 })
    const wide = populationSpec(state(ANSWERS, TWO_COLUMNS), summaries())
    expect(plotsOf(wide).map((one) => [one.row, one.column])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
      [2, 0],
    ])
    expect(plot.render(narrow)).toContain('<svg')
  })

  it('takes the colours of the theme, light and dark', () => {
    const light = populationSpec(state(ANSWERS), summaries())
    const dark = populationSpec({ ...state(ANSWERS), colors: DARK_COLORS }, summaries())
    expect(elementsOf(light, 0)[0]?.style).toMatchObject({ color: LIGHT_COLORS.box })
    expect(elementsOf(dark, 0)[0]?.style).toMatchObject({ color: DARK_COLORS.box })
    expect(elementsOf(dark, 2)[0]).toMatchObject({
      style: { color: DARK_COLORS.histogram },
      edge_color: DARK_COLORS.canvas,
    })
    expect(DARK_COLORS).not.toEqual(LIGHT_COLORS)
  })

  it('lays a scan over decades out in equal slots', () => {
    const declaration = { ...DECLARATION, scan: { knob: 'resection', values: [0.5, 0.05, 0.005] } }
    const slots = [slotOf(ANSWERS[0]), null, slotOf(ANSWERS[2])]
    const spec = populationSpec({ declaration, slots, width: 720 }, summaries())
    expect(plotsOf(spec)[0]?.x).toMatchObject({
      scale: 'category',
      categories: ['0.005', '0.05', '0.5'],
    })
    // the slots are the values in increasing order, whatever the order of the scan
    expect(elementsOf(spec, 0)[0]).toMatchObject({ positions: [2, 0], width: 0.5 })
    expect(plot.render(spec)).toContain('<svg')
    // a scan within a decade keeps its linear axis
    expect(plotsOf(populationSpec(state(ANSWERS), summaries()))[0]?.x).not.toHaveProperty('scale')
  })

  it('names the counts of a histogram as the page asks', () => {
    expect(plotsOf(populationSpec(state(ANSWERS), summaries()))[2]?.y).toMatchObject({
      label: COUNT_LABEL,
    })
    const named = populationSpec({ ...state(ANSWERS), countLabel: 'Patienten' }, summaries())
    expect(plotsOf(named)[2]?.y).toMatchObject({ label: 'Patienten' })
  })

  it('titles every axis, also when an endpoint sends empty labels', () => {
    // an endpoint which is not sbmlsim may send `label: ""` and labels of white space
    const declaration: PopulationDeclaration = {
      ...DECLARATION,
      scalars: DECLARATION.scalars.map((one) => ({ ...one, label: one.id === 'R15' ? '' : ' ' })),
      plots: DECLARATION.plots.map((one) =>
        one.kind === 'box' ? { ...one, y_label: '  ' } : { ...one, x_label: ' ' },
      ),
    }
    const spec = populationSpec({ ...state(ANSWERS), declaration, countLabel: ' ' }, summaries())
    const plots = plotsOf(spec)
    expect(plots[0]?.y).toMatchObject({ label: 'R15' })
    expect(plots[1]?.y).toMatchObject({ label: 'p' })
    expect(plots[2]?.x).toMatchObject({ label: 'FUPTAKE' })
    expect(plots[2]?.y).toMatchObject({ label: COUNT_LABEL })
    expect(countTitle('')).toBe(COUNT_LABEL)
    expect(countTitle(undefined)).toBe(COUNT_LABEL)
    // a label of its own wins, without the white space around it
    const box = DECLARATION.plots[0] as ScalarBoxPlot
    expect(boxTitle({ ...box, y_label: ' retention ' }, DECLARATION.scalars)).toBe('retention')
    const unlabelled = { ...box, y_label: '' }
    expect(boxTitle(DECLARATION.plots[0] as ScalarBoxPlot, DECLARATION.scalars)).toBe(
      'retention after 15 min',
    )
    expect(
      boxTitle(unlabelled, [{ id: 'R15', formula: '', unit: null, label: ' retention ' }]),
    ).toBe('retention')
    expect(boxTitle(unlabelled, [{ id: 'R15', formula: '', unit: null, label: null }])).toBe('R15')
    const bins = DECLARATION.plots[2] as DrawHistogram
    expect(histogramTitle({ ...bins, x_label: ' uptake ' })).toBe('uptake')
  })

  it('draws an empty frame before the first answer, without the axes of no data', () => {
    const spec = populationSpec({ ...state([]), running: true }, summaries())
    const plots = plotsOf(spec)
    // a box plot: the slots of the scan on x, an axis of values without a visible tick, and a soft
    // `simulating`
    expect(plots[0]?.x).toMatchObject({ label: 'resection', ticks: DECLARATION.scan.values })
    expect(plots[0]?.y).toMatchObject({ label: 'retention after 15 min', min: 0, max: 1 })
    expect(visibleTicks(plots[0]?.y)).toEqual([])
    expect(elementsOf(spec, 0)).toEqual([
      expect.objectContaining({ kind: 'text', text: WAITING, coordinates: 'axes' }),
    ])
    // a histogram: its draw named on x, no visible tick on either axis
    expect(plots[2]?.x).toMatchObject({ label: 'uptake factor' })
    expect(visibleTicks(plots[2]?.x)).toEqual([])
    expect(plots[2]?.y).toMatchObject({ label: COUNT_LABEL })
    expect(visibleTicks(plots[2]?.y)).toEqual([])
    expect(elementsOf(spec, 2)).toEqual([expect.objectContaining({ text: WAITING })])
    // settled without an answer, it says nothing
    expect(elementsOf(populationSpec(state([null, null, null]), summaries()), 2)).toEqual([])
    // the declared limits of the values are its axis before any box
    const limited = {
      ...DECLARATION,
      plots: DECLARATION.plots.map((one) =>
        one.kind === 'box' ? { ...one, y_min: 0, y_max: 1 } : one,
      ),
    }
    const declared = populationSpec({ declaration: limited, slots: [], width: 720 }, summaries())
    expect(plotsOf(declared)[0]?.y).toMatchObject({ min: 0, max: 1 })
    expect(visibleTicks(plotsOf(declared)[0]?.y)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(plot.render(spec)).toContain('<svg')
    expect(plot.render(declared)).toContain('<svg')
  })

  it('keeps the area of every plot from the empty frame to the answers', () => {
    for (const width of [390, 768, 1440]) {
      const empty = populationSpec({ ...state([], width), running: true }, summaries())
      const running = populationSpec(
        { ...state([ANSWERS[0] ?? null, null, null], width), running: true },
        summaries(),
      )
      const done = populationSpec(state(ANSWERS, width), summaries())
      // the first state: no previous axes, the reserved margins
      expect(axisLines(empty)).toEqual(axisLines(done))
      expect(axisLines(running)).toEqual(axisLines(done))
      // the next state while it runs: the axes of the state before, its marks cleared
      const next = populationSpec(
        { ...state([], width), running: true, previous: drawnAxes(done) },
        summaries(),
      )
      const plots = plotsOf(next)
      plotsOf(done).forEach((one, index) => {
        expect(plots[index]?.y).toEqual(one.y)
        expect(plots[index]?.x).toEqual(one.x)
      })
      expect(axisLines(next)).toEqual(axisLines(done))
      expect(elementsOf(next, 0)).toEqual([expect.objectContaining({ text: WAITING })])
    }
  })

  it('pads the draws of a histogram by half a bin beyond its edges', () => {
    expect(histogramRange([0, 1, 2, 3, 4])).toEqual({ min: -0.5, max: 4.5 })
    expect(histogramRange([10, 30])).toEqual({ min: 0, max: 40 })
    const spec = populationSpec(state(ANSWERS), summaries())
    const bins = elementsOf(spec, 2)[0] as { edges: number[] }
    const x = plotsOf(spec)[2]?.x as { min: number; max: number; ticks: number[] }
    const half = ((bins.edges.at(-1) ?? 0) - (bins.edges[0] ?? 0)) / (bins.edges.length - 1) / 2
    expect(x.min).toBeCloseTo((bins.edges[0] ?? 0) - half, 12)
    expect(x.max).toBeCloseTo((bins.edges.at(-1) ?? 0) + half, 12)
    // the ticks stay within the bins
    expect(
      x.ticks.every((tick) => tick >= (bins.edges[0] ?? 0) && tick <= (bins.edges.at(-1) ?? 0)),
    ).toBe(true)
    // a function of the bins: the same answers give the same range
    expect(plotsOf(populationSpec(state(ANSWERS), summaries()))[2]?.x).toEqual(x)
    expect(plot.render(spec)).toContain('<svg')
  })

  it('draws no tick mark without a visible label', () => {
    // an empty frame: no visible tick and no mark
    const empty = populationSpec({ ...state([]), running: true }, summaries())
    for (const one of plotsOf(empty)) {
      if (visibleTicks(one.y).length === 0) {
        expect(one.y).toMatchObject({ tick_marks_visible: false })
      }
    }
    expect(plotsOf(empty)[2]?.x).toMatchObject({ tick_marks_visible: false })
    // a declared limit which is no tick carries no reserved label, so no mark without a label
    const limited = {
      ...DECLARATION,
      plots: DECLARATION.plots.map((one) => (one.kind === 'box' ? { ...one, y_max: 0.95 } : one)),
    }
    const spec = populationSpec({ ...state(ANSWERS), declaration: limited }, summaries())
    const y = plotsOf(spec)[0]?.y as { ticks: number[]; max: number; tick_marks_visible?: boolean }
    expect(y.max).toBe(0.95)
    expect(y.ticks).not.toContain(0.95)
    const visible = visibleTicks(y)
    expect(visible.length).toBeGreaterThanOrEqual(3)
    // every tick is labelled, so every mark has its label
    expect((y as { tick_labels?: string[] }).tick_labels).toHaveLength(y.ticks.length)
    expect(y.tick_marks_visible).toBeUndefined()
  })

  it('draws no invisible text: every label of the figure is one a reader sees', () => {
    for (const colors of [LIGHT_COLORS, DARK_COLORS]) {
      const done = populationSpec({ ...state(ANSWERS), colors }, summaries())
      const empty = populationSpec({ ...state([]), running: true, colors }, summaries())
      const next = populationSpec(
        { ...state([]), running: true, colors, previous: drawnAxes(done), rooms: plotRooms(done) },
        summaries(),
      )
      for (const spec of [done, empty, next]) {
        const svg = plot.render(spec)
        const texts = [...svg.matchAll(/<text[^>]*fill="([^"]+)"[^>]*>([^<]*)</g)]
        expect(texts.length).toBeGreaterThan(0)
        // no text in the colour of the canvas, which no reader sees and a copy of the figure gives
        expect(texts.filter((one) => one[1] === colors.canvas).map((one) => one[2])).toEqual([])
        expect(texts.some((one) => one[2] === ROOM_TEXT)).toBe(false)
        for (const one of plotsOf(spec)) {
          for (const part of ['x', 'y'] as const) {
            expect(one[part]).not.toHaveProperty('tick_label_color')
          }
        }
      }
    }
  })

  it('keeps the area of plots of labels of six characters, of a declared range and grown', () => {
    // a scalar of a thousandth, whose ticks are labelled `0.0005`, six characters
    const small = ANSWERS.map((answer) => ({
      ...answer,
      scalars: {
        ...answer.scalars,
        R15: (answer.scalars.R15 ?? []).map((one) => (one === null ? null : one * 0.003 - 0.0005)),
      },
    }))
    const labelsOf = (spec: object): string[] =>
      ((plotsOf(spec)[0]?.y ?? {}) as { tick_labels?: string[] }).tick_labels ?? []
    for (const width of [390, 768, 1440]) {
      const done = populationSpec(state(small, width), summaries())
      expect(Math.max(...labelsOf(done).map((one) => one.length))).toBeGreaterThanOrEqual(6)
      // a range the plot declares: its labels are the room from the first frame on
      const declared = {
        ...DECLARATION,
        plots: DECLARATION.plots.map((one) =>
          one.kind === 'box' && one.scalar === 'R15'
            ? { ...one, y_min: -0.0025, y_max: 0.0025 }
            : one,
        ),
      }
      const frames = [
        populationSpec({ declaration: declared, slots: [], width, running: true }, summaries()),
        populationSpec(
          {
            declaration: declared,
            slots: state([small[0] ?? null, null, null]).slots,
            width,
            running: true,
          },
          summaries(),
        ),
        populationSpec({ declaration: declared, slots: state(small).slots, width }, summaries()),
      ]
      // the room holds a label of the declared limits, seven characters
      expect(plotRooms(frames[0] ?? {})['box-R15']?.y).toBeCloseTo(
        labelWidth(plot, '-0.0025', fontsOf(width).tick),
        9,
      )
      for (const frame of frames) {
        expect(axisLines(frame)).toEqual(axisLines(frames[2] ?? {}))
      }
      // no range declared: the room grows to the widest label drawn and never shrinks, so every
      // state after the first keeps the area from idle through running to done
      const rooms = plotRooms(done)
      const later = [
        populationSpec(
          { ...state([], width), running: true, previous: drawnAxes(done), rooms },
          summaries(),
        ),
        populationSpec(
          {
            ...state([small[1] ?? null, null, null], width),
            running: true,
            previous: drawnAxes(done),
            rooms,
          },
          summaries(),
        ),
        populationSpec({ ...state(small, width), rooms }, summaries()),
        // a state of short labels keeps the room of the long ones
        populationSpec({ ...state(ANSWERS, width), rooms }, summaries()),
      ]
      for (const frame of later) {
        expect(axisLines(frame)).toEqual(axisLines(done))
      }
      expect(plotRooms(later[3] ?? {}).R15 ?? plotRooms(later[3] ?? {})['box-R15']).toEqual(
        rooms['box-R15'],
      )
    }
  })

  it('keeps the area and the panel of plots of five-digit labels on both axes', () => {
    // a scalar of thousands, ticked `0` to `20000`, and draws of thousands on the axis x
    const big = ANSWERS.map((answer) => ({
      ...answer,
      scalars: {
        ...answer.scalars,
        R15: (answer.scalars.R15 ?? []).map((one) => (one === null ? null : one * 20000)),
      },
      draws: Object.fromEntries(
        Object.entries(answer.draws).map(([name, values]) => [
          name,
          values.map((one) => (one === null ? null : one * 1000)),
        ]),
      ),
    }))
    const rects = (spec: object): string[] =>
      (plot.geometry?.(spec).plots ?? []).map((one) => JSON.stringify(one.rect))
    for (const width of [390, 768, 1440]) {
      const empty = populationSpec({ ...state([], width), running: true }, summaries())
      const running = populationSpec(
        { ...state([big[0] ?? null, null, null], width), running: true },
        summaries(),
      )
      const done = populationSpec(state(big, width), summaries())
      const labels = ((plotsOf(done)[0]?.y ?? {}) as { tick_labels?: string[] }).tick_labels ?? []
      expect(labels).toContain('20000')
      const drawsLabels = ((plotsOf(done)[2]?.x ?? {}) as { tick_labels?: string[] }).tick_labels
      expect(drawsLabels?.some((one) => one.length >= 4)).toBe(true)
      const next = populationSpec(
        {
          ...state([], width),
          running: true,
          previous: drawnAxes(done),
          rooms: plotRooms(done),
        },
        summaries(),
      )
      for (const frame of [empty, running, next]) {
        expect(axisLines(frame)).toEqual(axisLines(done))
        expect(rects(frame)).toEqual(rects(done))
      }
    }
  })

  it('draws no population with a renderer whose room of the tick labels is not exact', () => {
    expect(roomsExact(plot)).toBe(true)
    expect(drawsPopulations(summaries())).toBe(true)
    // a renderer before 0.66.0 refuses the room, the one of 0.66.0 lays it out 4 px short
    const refusing = {
      ...plot,
      colors: plot.colors.bind(plot),
      render: plot.render.bind(plot),
      geometry: () => {
        throw new Error('plots[0].y.tick_label_room: unknown field')
      },
    }
    const short = {
      colors: plot.colors.bind(plot),
      render: plot.render.bind(plot),
      geometry: (spec: object) => {
        const y = (spec as { plots: { y: { tick_label_room?: number } }[] }).plots[0]?.y
        const room = y?.tick_label_room
        return {
          plots: [
            { id: 'm', rect: { x: room === undefined ? 20 : Math.max(20, 16 + room), width: 300 } },
          ],
        }
      },
    }
    const without = { colors: plot.colors.bind(plot), render: plot.render.bind(plot) }
    for (const old of [refusing, short, without]) {
      expect(roomsExact(old)).toBe(false)
      expect(drawsPopulations({ ...summaries(), plot: old })).toBe(false)
      expect(() => populationSpec(state(ANSWERS), { ...summaries(), plot: old })).toThrow(
        NO_SUMMARIES,
      )
    }
    expect(NO_SUMMARIES).toContain('sbmlsim-core 0.66.1')
  })

  it('keeps the area of a plot of one declared limit which is no tick', () => {
    const limited = {
      ...DECLARATION,
      plots: DECLARATION.plots.map((one) => (one.kind === 'box' ? { ...one, y_max: 0.95 } : one)),
    }
    for (const width of [390, 768, 1440]) {
      const empty = populationSpec(
        { declaration: limited, slots: [], width, running: true },
        summaries(),
      )
      const running = populationSpec(
        {
          declaration: limited,
          slots: state([ANSWERS[0] ?? null, null, null]).slots,
          width,
          running: true,
        },
        summaries(),
      )
      const done = populationSpec(
        { declaration: limited, slots: state(ANSWERS).slots, width },
        summaries(),
      )
      expect(axisLines(empty)).toEqual(axisLines(done))
      expect(axisLines(running)).toEqual(axisLines(done))
    }
  })

  it('marks a failed value of a dense scan with a glyph, and of a sparse one with its word', () => {
    const values = Array.from({ length: 12 }, (_, index) => 0.1 + index * 0.05)
    const declaration = { ...DECLARATION, scan: { knob: 'resection', values } }
    const refusal: PopulationSlot = { kind: 'failure', failure: 'http', reason: 'too little liver' }
    const slots = values.map((_, index) => (index % 2 === 0 ? refusal : null))
    const dense = populationSpec({ declaration, slots, width: 390 }, summaries())
    const words = elementsOf(dense, 0).filter((one) => one.kind === 'text')
    expect(words).toHaveLength(6)
    expect(words.every((one) => one.text === MARK_GLYPH)).toBe(true)
    // the slots of three values have room for the word
    const sparse = populationSpec(state([null, null, refusal], 390), summaries())
    expect(elementsOf(sparse, 0).find((one) => one.kind === 'text')?.text).toBe('refused')
    expect(plot.render(dense)).toContain(MARK_GLYPH)
  })

  it('labels every value of a scan where the labels fit, else every second, third, ...', () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90]
    const width = (label: string): number => label.length * 6.6
    // nine labels of two figures over 240 px of data, 26.7 px apart: every one
    expect(scanTicks(values, 5, 95, 240, width, 5.5)).toEqual(values)
    // 120 px: every second, from the first, each at a box
    expect(scanTicks(values, 5, 95, 120, width, 5.5)).toEqual([10, 30, 50, 70, 90])
    // a width of no room keeps the first value
    expect(scanTicks(values, 5, 95, 10, width, 5.5)).toEqual([10])
    // uneven values are thinned where two of them crowd
    expect(scanTicks([1, 2, 10], 0.5, 10.5, 60, width, 2)).toEqual([1, 10])
    expect(scanTicks([0.5], 0.25, 0.75, 100, width, 2)).toEqual([0.5])
  })

  it('draws a box plot of nine values with a label at every box at the width of a phone', () => {
    const nine = {
      ...DECLARATION,
      scan: { ...DECLARATION.scan, values: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] },
    }
    const answers = nine.scan.values.map((_, index) => slotOf(ANSWERS[index % ANSWERS.length]))
    const spec = populationSpec({ declaration: nine, slots: answers, width: 358 }, summaries())
    const x = plotsOf(spec)[0]?.x as { ticks: number[]; tick_labels: string[] }
    expect(x.ticks).toEqual(nine.scan.values)
    expect(x.tick_labels).toEqual(['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9'])
    // every label is drawn, none on another
    const svg = plot.render(spec)
    for (const label of x.tick_labels) {
      expect(svg).toContain(`>${label}<`)
    }
  })

  it('ticks the values of a box plot at least three times, from tick to tick', () => {
    expect(valueTicks(0.05, 0.9)).toEqual([0.2, 0.4, 0.6, 0.8])
    expect(valueTicks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(valueTicks(12, 13)).toEqual([12, 12.2, 12.4, 12.6, 12.8, 13])
    expect(valueTicks(-3, 7)).toEqual([-2, 0, 2, 4, 6])
    expect(valueTicks(5, 5)).toEqual([5])
    expect(enclosingTicks(0.05, 0.9)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(enclosingTicks(0.27, 0.62)).toEqual([0.2, 0.3, 0.4, 0.5, 0.6, 0.7])
    expect(enclosingTicks(-3, 7)).toEqual([-5, 0, 5, 10])
    expect(enclosingTicks(5, 5)).toEqual([4, 4.5, 5, 5.5, 6])
    // the axis of a scan of every answer runs from the tick below the boxes to the one above
    const spec = populationSpec(state(ANSWERS, 360), summaries())
    const y = plotsOf(spec)[0]?.y as { min: number; max: number }
    const ticks = visibleTicks(y)
    const boxes = elementsOf(spec, 0).find((one) => one.kind === 'box') as {
      stats: { low_whisker: number; high_whisker: number; outliers: number[] }[]
    }
    const low = Math.min(...boxes.stats.flatMap((one) => [one.low_whisker, ...one.outliers]))
    const high = Math.max(...boxes.stats.flatMap((one) => [one.high_whisker, ...one.outliers]))
    expect(ticks.length).toBeGreaterThanOrEqual(3)
    expect(ticks.length).toBeLessThanOrEqual(6)
    expect(y.min).toBe(ticks[0])
    expect(y.max).toBe(ticks.at(-1))
    expect(y.min).toBeLessThanOrEqual(low)
    expect(y.max).toBeGreaterThanOrEqual(high)
    // one declared limit is the end of the axis and the boxes the other
    const limited = {
      ...DECLARATION,
      plots: DECLARATION.plots.map((one) => (one.kind === 'box' ? { ...one, y_min: 0 } : one)),
    }
    const fixed = populationSpec({ ...state(ANSWERS), declaration: limited }, summaries())
    const fixedTicks = visibleTicks(plotsOf(fixed)[0]?.y)
    expect(fixedTicks[0]).toBe(0)
    expect(fixedTicks.length).toBeGreaterThanOrEqual(3)
    expect(fixedTicks.at(-1)).toBeGreaterThanOrEqual(high)
    expect(plotsOf(fixed)[0]?.y).toMatchObject({ min: 0 })
    // every axis of values keeps the room of a label of five characters at least
    expect(
      (plotsOf(spec)[0]?.y as { tick_label_room: number }).tick_label_room,
    ).toBeGreaterThanOrEqual(labelWidth(plot, ROOM_TEXT, 11) - 1e-9)
    expect(visibleTicks(plotsOf(populationSpec(state([]), summaries()))[0]?.y)).toEqual([])
    expect(plot.render(spec)).toContain('<svg')
  })

  it('counts a histogram in whole patients', () => {
    expect(countTicks(2)).toEqual([0, 1, 2])
    expect(countTicks(5)).toEqual([0, 1, 2, 3, 4, 5])
    expect(countTicks(7)).toEqual([0, 2, 4, 6, 8])
    expect(countTicks(23)).toEqual([0, 5, 10, 15, 20, 25])
    expect(countTicks(256)).toEqual([0, 100, 200, 300])
    expect(countTicks(0)).toEqual([0, 1])
    const spec = populationSpec(state(ANSWERS), summaries())
    const y = plotsOf(spec)[2]?.y as { min: number; max: number; ticks: number[] }
    expect(y.min).toBe(0)
    expect(y.ticks.every((one) => Number.isInteger(one))).toBe(true)
    expect(y.max).toBe(y.ticks.at(-1))
    const counts = (elementsOf(spec, 2)[0] as { counts: number[] }).counts
    expect(y.max).toBeGreaterThanOrEqual(Math.max(...counts))
    expect(plot.render(spec)).toContain('<svg')
    // the draws are ticked at least three times on a phone, and more often in a wide plot
    const phone = (plotsOf(populationSpec(state(ANSWERS, 390), summaries()))[2]?.x ?? {}) as {
      ticks: number[]
    }
    const wide = (plotsOf(populationSpec(state(ANSWERS, 1440), summaries()))[2]?.x ?? {}) as {
      ticks: number[]
    }
    expect(phone.ticks.length).toBeGreaterThanOrEqual(3)
    expect(wide.ticks.length).toBeGreaterThan(phone.ticks.length)
  })

  it('reports a refusal of every value once', () => {
    const refusal: PopulationSlot = { kind: 'failure', failure: 'http', reason: 'bad knob' }
    const silent: PopulationSlot = { kind: 'failure', failure: 'network', reason: null }
    const spec = populationSpec(state([refusal, refusal, silent]), summaries())
    // every failed value is marked in every box plot; a histogram has nothing to draw
    expect(elementsOf(spec, 0).map((one) => one.id)).toEqual([
      'box-R15-failed-0-line',
      'box-R15-failed-0',
      'box-R15-failed-1-line',
      'box-R15-failed-1',
      'box-R15-failed-2-line',
      'box-R15-failed-2',
    ])
    expect(elementsOf(spec, 2)).toEqual([])
    expect(failedValues(DECLARATION, [refusal, refusal, silent])).toEqual([
      expect.objectContaining({ index: 0, value: 0.1, label: 'resection 0.1', word: 'refused' }),
      expect.objectContaining({ index: 1, value: 0.5, word: 'refused' }),
      expect.objectContaining({ index: 2, value: 0.9, word: 'failed' }),
    ])
    expect(populationProgress([refusal, refusal, silent])).toEqual({
      answered: 0,
      total: 3,
      patients: 0,
      failed: 0,
    })
  })

  it('marks a refused value apart from a value on its way, in both box plots', () => {
    const refusal: PopulationSlot = { kind: 'failure', failure: 'http', reason: 'too little liver' }
    const spec = populationSpec(
      { ...state([ANSWERS[0] ?? null, null, refusal]), running: true },
      summaries(),
    )
    for (const index of [0, 1]) {
      const elements = elementsOf(spec, index)
      const scalar = (DECLARATION.plots[index] as { scalar: string }).scalar
      // the value on its way has no element at all, the refused one a line and its word
      expect(elements.map((one) => one.id)).toEqual([
        `box-${scalar}-boxes`,
        `${markId(scalar, 2)}-line`,
        markId(scalar, 2),
      ])
      expect(elements[1]).toMatchObject({ kind: 'rule', orientation: 'vertical', value: 0.9 })
      expect(elements[2]).toMatchObject({ kind: 'text', text: 'refused' })
      expect(elements[2]?.style).toMatchObject({ color: LIGHT_COLORS.refused })
    }
    expect(failedValues(DECLARATION, [null, null, refusal])[0]?.line).toBe(
      'The simulation endpoint refused the request: too little liver.',
    )
    expect(plot.render(spec)).toContain('refused')
  })

  it('refuses a renderer registered without the summaries', () => {
    const bare: Renderer = { plot, attachFigure: summaries().attachFigure }
    expect(drawsPopulations(bare)).toBe(false)
    expect(drawsPopulations(summaries())).toBe(true)
    expect(() => populationSpec(state(ANSWERS), bare)).toThrow(NO_SUMMARIES)
  })
})
