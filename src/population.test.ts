import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { beforeAll, describe, expect, it } from 'vitest'
import { loadPlot } from 'sbmlsim-core/plot'
import { boxStats, histogram } from 'sbmlsim-core/summary'

import type { PanelAxis, PopulationDeclaration, PopulationResponse } from './contract'
import fixture from './fixtures/populationpanel.json'
import { NARROW } from './map'
import {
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
} from './population'
import type { PopulationState } from './population'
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

/** The state of the panel with the answers of some of its scan values. */
function state(answers: (PopulationResponse | null)[], width = 720): PopulationState {
  return { declaration: DECLARATION, answers, width }
}

/** The plots of a spec. */
function plotsOf(spec: object): Record<string, unknown>[] {
  return (spec as { plots: Record<string, unknown>[] }).plots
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
      (answer, value) => {
        expect(answer).toBe(value * 2)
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
      (answer) => answered.push(answer),
    )
    await Promise.resolve()
    controller.abort()
    release()
    await expect(queue).rejects.toBeDefined()
    expect(started).toEqual([1, 2])
    expect(answered).toEqual([])
  })

  it('ends in the first failure, starting no request after it', async () => {
    const started: number[] = []
    const queue = runQueue(
      [1, 2, 3, 4],
      (value) => {
        started.push(value)
        return value === 1 ? Promise.reject(new Error('refused')) : Promise.resolve(value)
      },
      1,
    )
    await expect(queue).rejects.toThrow('refused')
    expect(started).toEqual([1])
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
    expect(plotsOf(all)[1]?.y).toMatchObject({ label: 'risk', min: 0, max: 1 })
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
    expect(populationProgress([first, failed, undefinedOne])).toEqual({
      answered: 3,
      total: 3,
      patients: 3 * patients,
      failed: patients,
    })
    expect(populationProgress([null, failed, null])).toEqual({
      answered: 1,
      total: 3,
      patients,
      failed: patients,
    })
    expect(plot.render(spec)).toContain('<svg')
  })

  it('one plot per row at 390 px', () => {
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
    const wide = populationSpec(state(ANSWERS, NARROW), summaries())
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

  it('refuses a renderer registered without the summaries', () => {
    const bare: Renderer = { plot, attachFigure: summaries().attachFigure }
    expect(drawsPopulations(bare)).toBe(false)
    expect(drawsPopulations(summaries())).toBe(true)
    expect(() => populationSpec(state(ANSWERS), bare)).toThrow(NO_SUMMARIES)
  })
})
