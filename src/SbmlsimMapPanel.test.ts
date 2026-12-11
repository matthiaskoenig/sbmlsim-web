// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { attachFigure } from 'sbmlsim-core/figure'
import { loadPlot } from 'sbmlsim-core/plot'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { registerEndpoint } from './client'
import type {
  LiveDeclaration,
  LiveSimulateResponse,
  MapDeclaration,
  SimulateResponse,
} from './contract'
import liveFixture from './fixtures/livefigure.json'
import mapFixture from './fixtures/mappanel.json'
import { LIVE_TAG, MAP_TAG } from './index'
import type { SbmlsimPartHTMLElement } from './index'
import { MISSING, playStep } from './map'
import { registerRenderer, resetRenderer } from './renderer'
import type { Plot } from './renderer'

const MAP = mapFixture as unknown as MapDeclaration
const LIVE = liveFixture as unknown as LiveDeclaration

/** The rows of a run of the tests, 0 to 10 minutes. */
const TIMES = Array.from({ length: 11 }, (_, row) => row)

let plot: Plot

beforeAll(async () => {
  const path = fileURLToPath(import.meta.resolve('sbmlsim-core/runtime/plot.wasm'))
  plot = await loadPlot(new Uint8Array(readFileSync(path)))
})

/** A value of the run of a test: of a target of index `k`, at a row, at the flow of a request. */
function valueOf(k: number, row: number, flow: number): number | null {
  return (k + 1) * (row + 1) * flow
}

/**
 * The answer of a map run of the tests: the value of the zone `k` of a readout at `row` is
 * `valueOf(k, row, flow)`, a target of `missing` is no number, and a run of a flow of
 * `failingFlows` did not integrate, a point without a number in `status.failed`.
 */
function mapAnswer(flow: number, missing: string[] = []): SimulateResponse {
  const failed = failingFlows.includes(flow)
  const curves: Record<string, (number | null)[][]> = {}
  for (const readout of MAP.readouts) {
    readout.targets.forEach((target, k) => {
      curves[target] = [
        TIMES.map((row) => (failed || missing.includes(target) ? null : valueOf(k, row, flow))),
      ]
    })
  }
  return {
    contract: 'panel/2',
    spec_hash: `hash-${String(flow)}`,
    x: TIMES,
    dims: [],
    curves,
    units: { x: 'min' },
    provenance: {
      model: 'lobule',
      panel: 'lobule',
      model_sha256: 'abc',
      variant: 'lobule',
      engine: 'sbmlsim-core 0.53.0',
      sbmlsim: '0.60.0',
      seconds: 0.25,
      created: '2026-12-01T00:00:00Z',
    },
    status: failed ? { ok: false, points: 1, failed: [0] } : { ok: true, points: 1, failed: [] },
  }
}

/** The answer of a map run over a grid of flows: a row of every flow, as `mapAnswer` of each. */
function gridAnswer(flows: number[]): SimulateResponse {
  const rows = flows.map((flow) => mapAnswer(flow, missingTargets))
  const first = rows[0] ?? mapAnswer(1)
  return {
    ...first,
    spec_hash: `hash-${flows.join('-')}`,
    dims: [{ id: 'flow', label: 'flow', unit: 'ml/min', values: flows }],
    curves: Object.fromEntries(
      Object.keys(first.curves).map((id) => [id, rows.map((one) => one.curves[id]?.[0] ?? [])]),
    ),
    status: {
      ok: !rows.some((one) => !one.status.ok),
      points: flows.length,
      failed: flows.flatMap((flow, index) => (failingFlows.includes(flow) ? [index] : [])),
    },
  }
}

/** The answer of a live figure of the tests: every element a line of the inflow oxygen. */
function liveAnswer(o2: number): LiveSimulateResponse {
  const elements: LiveSimulateResponse['elements'] = {}
  LIVE.bindings.forEach((binding, k) => {
    elements[binding.element] = {
      simulation: binding.simulation,
      x: [0, 60, 120],
      y: [o2 * 1000, o2 * 500 + k, k === 1 ? null : o2 * 250],
      x_unit: 'min',
      unit: 'µM',
    }
  })
  return {
    contract: 'livefigure/2',
    spec_hash: `live-${String(o2)}`,
    elements,
    provenance: { ...mapAnswer(1).provenance, panel: 'flow_figure' },
    status: { ok: true, simulations: 3, failed: [] },
  }
}

interface Pending {
  body: Record<string, unknown>
  resolve: () => void
}

/** The requests of simulations the endpoint of a test got. */
const simulations: Record<string, unknown>[] = []
/** The simulations held back until a test releases them. */
let held: Pending[] = []
/** Whether the endpoint holds the simulations back. */
let holding = false
/** The targets the map runs leave without a number. */
let missingTargets: string[] = []
/** The flows whose map runs do not integrate. */
let failingFlows: number[] = []
/** The flows whose map runs the endpoint refuses, a run which does not answer. */
let refusedFlows: number[] = []
/** The declaration held back until a test releases it, `null` for one answered at once. */
let heldDeclaration: (() => void) | null = null
/** Whether the endpoint holds the declaration back. */
let holdingDeclaration = false

/** Answer a request of the endpoint `local:maps`. */
function answer(url: string, init: RequestInit): Promise<Response> {
  const path = url.slice(url.indexOf('/api/'))
  const respond = (body: unknown): Response =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  if (path.startsWith('/api/models/lobule/maps/lobule/simulate')) {
    const body = JSON.parse(init.body as string) as {
      values: Record<string, number>
      grid?: Record<string, number[]>
    }
    simulations.push(body)
    const flow = body.values.flow ?? 1
    if (refusedFlows.includes(flow)) {
      return Promise.resolve(
        new Response(JSON.stringify({ detail: 'refused' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        }),
      )
    }
    // a grid of the flow is a row of every value, as the endpoint answers a scan of the page
    const flows = body.grid?.flow
    const reply = (): Response =>
      respond(flows === undefined ? mapAnswer(flow, missingTargets) : gridAnswer(flows))
    if (!holding) {
      return Promise.resolve(reply())
    }
    return new Promise((resolve) => {
      held.push({
        body,
        resolve: () => {
          resolve(reply())
        },
      })
    })
  }
  if (path.startsWith('/api/models/lobule/maps/lobule')) {
    if (holdingDeclaration) {
      return new Promise((resolve) => {
        heldDeclaration = () => {
          resolve(respond(MAP))
        }
      })
    }
    return Promise.resolve(respond(MAP))
  }
  if (path.startsWith('/api/models/lobule/figures/flow_figure/simulate')) {
    const body = JSON.parse(init.body as string) as { values: Record<string, number> }
    simulations.push(body)
    return Promise.resolve(respond(liveAnswer(body.values.o2_in ?? 0.2)))
  }
  if (path.startsWith('/api/models/lobule/figures/flow_figure')) {
    return Promise.resolve(respond(LIVE))
  }
  return Promise.resolve(new Response('{}', { status: 404 }))
}

registerEndpoint('local:maps', answer)

/** Let the element read, run and draw. */
async function settled(): Promise<void> {
  for (let round = 0; round < 12; round += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/** Put a map panel or a live figure in the page and let it draw. */
async function part(
  tag: string,
  id: string,
  values?: string,
  more: Record<string, string> = {},
): Promise<SbmlsimPartHTMLElement> {
  registerRenderer({ plot, attachFigure })
  const element = document.createElement(tag) as SbmlsimPartHTMLElement
  for (const [name, value] of Object.entries(more)) {
    element.setAttribute(name, value)
  }
  element.setAttribute('endpoint', 'local:maps')
  element.setAttribute('model', 'lobule')
  element.setAttribute('panel', id)
  element.setAttribute('auto', '')
  if (values !== undefined) {
    element.setAttribute('values', values)
  }
  document.body.append(element)
  await settled()
  return element
}

/** The shadow root of an element. */
function root(element: HTMLElement): ShadowRoot {
  if (element.shadowRoot === null) {
    throw new Error('the element has no shadow root')
  }
  return element.shadowRoot
}

/** The fills of the polygons of a readout as drawn. */
function fills(element: HTMLElement, readout: string): string[] {
  return [...root(element).querySelectorAll(`[data-element="${readout}-map"] [data-index]`)].map(
    (one) => one.getAttribute('fill') ?? '',
  )
}

/** The colours the renderer gives the polygons of a readout at a row of a run. */
function expectedFills(readout: string, row: number, flow: number, low = 0, high = 0): string[] {
  const declared = MAP.readouts.find((one) => one.id === readout)
  if (declared === undefined) {
    throw new Error(`no readout ${readout}`)
  }
  const values = declared.targets.map((target, k) =>
    missingTargets.includes(target) ? null : valueOf(k, row, flow),
  )
  const finite = declared.targets.flatMap((target, k) =>
    missingTargets.includes(target) ? [] : TIMES.map((r) => valueOf(k, r, flow) ?? 0),
  )
  const scale =
    declared.scale === null
      ? {
          name: 'viridis',
          low: low || Math.min(...finite),
          high: high || Math.max(...finite),
          start: 0,
          end: 1,
        }
      : {
          name: declared.scale.name,
          low: declared.scale.low,
          high: declared.scale.high,
          start: 0,
          end: 1,
        }
  return plot.colors({ scale, values, missing: MISSING })
}

/** Move the slider of the time to a frame. */
async function slide(element: HTMLElement, frame: number): Promise<void> {
  const slider = root(element).querySelector<HTMLInputElement>('input.slider')
  if (slider === null) {
    throw new Error('no slider')
  }
  slider.value = String(frame)
  slider.dispatchEvent(new Event('input', { bubbles: true }))
  await settled()
}

/** Click a polygon of a map. */
async function clickZone(element: HTMLElement, zone: string, map = 'o2'): Promise<void> {
  const polygon = root(element).querySelector(
    `[data-element="${map}-map"] [data-polygon="${zone}"]`,
  )
  if (polygon === null) {
    throw new Error(`no polygon ${zone}`)
  }
  polygon.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settled()
}

/** The time the element shows. */
function shownTime(element: HTMLElement): string {
  return root(element).querySelector('output.now')?.textContent.trim() ?? ''
}

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
  simulations.length = 0
  held = []
  holding = false
  missingTargets = []
  failingFlows = []
  refusedFlows = []
  heldDeclaration = null
  holdingDeclaration = false
  resetRenderer()
})

describe('the map panel', () => {
  it('draws one map per readout with a colour bar each, at the end of the run first', async () => {
    const element = await part(MAP_TAG, 'lobule')
    expect(root(element).querySelector('.title')?.textContent.trim()).toBe(MAP.map.title)
    for (const readout of MAP.readouts) {
      expect(fills(element, readout.id)).toHaveLength(MAP.geometry.ids.length)
    }
    expect(root(element).querySelectorAll('.sbmlsim-colorbar')).toHaveLength(2)
    expect(shownTime(element)).toBe('10 min')
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 10, 1))
    expect(fills(element, 'atp')).toEqual(expectedFills('atp', 10, 1))
  })

  it('a map panel recolours on the time slider without a new simulation', async () => {
    const element = await part(MAP_TAG, 'lobule')
    expect(simulations).toHaveLength(1)
    const paths = [...root(element).querySelectorAll('[data-element="o2-map"] [data-index]')]
    await slide(element, 3)
    expect(shownTime(element)).toBe('3 min')
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 3, 1))
    // recoloured in place: the same paths, and no run
    expect([...root(element).querySelectorAll('[data-element="o2-map"] [data-index]')]).toEqual(
      paths,
    )
    expect(simulations).toHaveLength(1)
  })

  it('play redraws at the frames of the results', async () => {
    const element = await part(MAP_TAG, 'lobule')
    await slide(element, 0)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    root(element).querySelector<HTMLButtonElement>('button.play')?.click()
    await nextTick()
    const { interval } = playStep(TIMES.length, 1)
    for (let frame = 1; frame < TIMES.length; frame += 1) {
      vi.advanceTimersByTime(interval)
      await nextTick()
      await nextTick()
      expect(shownTime(element)).toBe(`${String(frame)} min`)
      expect(fills(element, 'o2')).toEqual(expectedFills('o2', frame, 1))
    }
    // the last frame ends play
    expect(root(element).querySelector('button.play')?.getAttribute('aria-pressed')).toBe('false')
    expect(simulations).toHaveLength(1)
  })

  it('a value which is not finite is drawn missing', async () => {
    missingTargets = ['[O2_z3]']
    const element = await part(MAP_TAG, 'lobule')
    const drawn = fills(element, 'o2')
    expect(drawn[2]).toBe(MISSING)
    expect(drawn).toEqual(expectedFills('o2', 10, 1))
    expect(drawn.filter((one) => one === MISSING)).toHaveLength(1)
  })

  it('says that nothing ran at the settings of its knobs where its run did not integrate', async () => {
    failingFlows = [2]
    const element = await part(MAP_TAG, 'lobule', JSON.stringify({ flow: 2 }))
    // every polygon is drawn without a value, the line says why, and the run is still named
    expect(fills(element, 'o2').every((one) => one === MISSING)).toBe(true)
    const line = root(element).querySelector('.foot .error')
    expect(line?.textContent).toBe(
      'The simulation did not run at these settings; the maps show no value.',
    )
    // a status and no alert, which is for a run which did not answer
    expect(line?.getAttribute('role')).toBe('status')
    expect(root(element).querySelector('.foot .provenance')).not.toBeNull()
    // a setting which runs draws its maps, and the line is gone
    element.setAttribute('values', JSON.stringify({ flow: 1 }))
    await settled()
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 10, 1))
    expect(root(element).querySelector('.foot .error')).toBeNull()
  })

  it('says that its run did not answer rather than that its points did not integrate', async () => {
    failingFlows = [2]
    refusedFlows = [1]
    const element = await part(MAP_TAG, 'lobule', JSON.stringify({ flow: 2 }))
    expect(root(element).querySelector('.foot [role="status"]')).not.toBeNull()
    // a run which does not answer keeps the maps of the last one, and says so alone
    element.setAttribute('values', JSON.stringify({ flow: 1 }))
    await settled()
    expect(root(element).querySelector('.foot [role="alert"]')).not.toBeNull()
    expect(root(element).querySelector('.foot [role="status"]')).toBeNull()
    expect(root(element).querySelector('.foot .provenance')).toBeNull()
  })

  it('keeps the line of a failed run in the foot of a compact panel', async () => {
    failingFlows = [2]
    const element = await part(MAP_TAG, 'lobule', JSON.stringify({ flow: 2 }), { compact: '' })
    expect(root(element).querySelector('.foot .error')?.textContent).toBe(
      'The simulation did not run at these settings; the maps show no value.',
    )
    expect(root(element).querySelector('.foot .provenance')).toBeNull()
  })

  /** Lay the figure of a map panel out as wide as given. */
  function laidOut(width: number): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, 0, this.classList.contains('figure') ? width : 0, 0)
    })
  }

  it('draws its maps in one row and the card of a zone only once one is picked when compact', async () => {
    laidOut(1000)
    const element = await part(MAP_TAG, 'lobule', undefined, { compact: '' })
    // the maps of its two readouts at most 300px each, a row of them, and the card of a zone,
    // once a reader picks one, beside them in the room they leave
    const svg = root(element).querySelector('.maps svg')
    expect(Number(svg?.getAttribute('width'))).toBe(600)
    expect(root(element).querySelector('.figure')?.classList.contains('beside')).toBe(true)
    const plot = root(element).querySelector<HTMLElement>('.zone-plot')
    expect(plot?.style.display).toBe('none')
    expect(root(element).querySelector('.zone-line')?.textContent).toContain('Select a zone')
    await clickZone(element, 'z3')
    expect(plot?.style.display).toBe('')
    expect(root(element).querySelector('.zone-line')).toBeNull()
    expect(root(element).querySelector('.provenance')).toBeNull()
    vi.restoreAllMocks()
    // a panel which is no card of a wall keeps the card of a zone and the line of its run
    const plain = await part(MAP_TAG, 'lobule')
    expect(root(plain).querySelector('.figure')?.classList.contains('beside')).toBe(false)
    expect(root(plain).querySelector<HTMLElement>('.zone-plot')?.style.display).toBe('')
    expect(root(plain).querySelector('.provenance')).not.toBeNull()
  })

  it('puts the card of a zone below maps which leave no room beside them', async () => {
    laidOut(700)
    const element = await part(MAP_TAG, 'lobule', undefined, { compact: '' })
    expect(root(element).querySelector('.figure')?.classList.contains('beside')).toBe(false)
  })

  it('keeps the room of its figure before its declaration is read', async () => {
    holdingDeclaration = true
    const element = await part(MAP_TAG, 'lobule')
    const figure = root(element).querySelector<HTMLElement>('.figure')
    // the maps of two readouts side by side, the slider and the card of a zone, at 640 px
    expect(Number.parseFloat(figure?.style.minHeight ?? '0')).toBeGreaterThan(400)
    expect(root(element).querySelector('.time')).toBeNull()
    heldDeclaration?.()
    await settled()
    expect(figure?.style.minHeight).toBe('0px')
    expect(root(element).querySelector('.time')).not.toBeNull()
  })

  it('draws the geometry before the first run, every polygon missing', async () => {
    holding = true
    const element = await part(MAP_TAG, 'lobule')
    expect(fills(element, 'o2').every((one) => one === MISSING)).toBe(true)
    held[0]?.resolve()
    await settled()
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 10, 1))
  })

  it('a click on a zone shows its curves', async () => {
    const element = await part(MAP_TAG, 'lobule')
    await clickZone(element, 'z3')
    expect(root(element).querySelector('.zone-title')?.textContent).toBe('Zone z3')
    // the zone is outlined on every map
    for (const readout of MAP.readouts) {
      expect(root(element).querySelector(`[data-element="${readout.id}-selected"]`)).not.toBeNull()
    }
    const zone = root(element).querySelector('.zone-plot')
    for (const target of ['[O2_z3]', '[ATP_z3]']) {
      const curve = zone?.querySelector(`[data-element="zone-${target}"]`)
      expect(curve).not.toBeNull()
      expect(curve?.querySelector('path')?.getAttribute('d') ?? '').not.toBe('')
    }
    // the legend names the readout and the zone, as the templates fill them
    expect(zone?.textContent).toContain('oxygen, z3')
    expect(zone?.textContent).toContain('ATP, z3')
  })

  it('a zone clicked during a run fills in when the result arrives', async () => {
    holding = true
    const element = await part(MAP_TAG, 'lobule')
    expect(held).toHaveLength(1)
    await clickZone(element, 'z5')
    expect(root(element).querySelector('.zone-title')?.textContent).toBe('Zone z5')
    expect(root(element).querySelector('.zone-state')?.textContent).toContain('waiting')
    expect(root(element).querySelector('[role="alert"]')).toBeNull()
    held[0]?.resolve()
    await settled()
    expect(root(element).querySelector('.zone-state')).toBeNull()
    const curve = root(element).querySelector('.zone-plot [data-element="zone-[O2_z5]"] path')
    expect(curve?.getAttribute('d') ?? '').not.toBe('')
    // the zone stays selected over a change of the knobs
    element.setAttribute('values', JSON.stringify({ flow: 2 }))
    await settled()
    held[1]?.resolve()
    await settled()
    expect(root(element).querySelector('.zone-title')?.textContent).toBe('Zone z5')
    expect(root(element).querySelector('[data-element="o2-selected"]')).not.toBeNull()
  })

  it('a scenario change during play restarts at t = 0', async () => {
    const element = await part(MAP_TAG, 'lobule', JSON.stringify({ flow: 1, o2_in: 0.2 }))
    await slide(element, 0)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    root(element).querySelector<HTMLButtonElement>('button.play')?.click()
    await nextTick()
    const { interval } = playStep(TIMES.length, 1)
    vi.advanceTimersByTime(interval * 4)
    await nextTick()
    expect(shownTime(element)).toBe('4 min')
    holding = true
    // the shell sets the knobs of a scenario
    element.setAttribute('values', JSON.stringify({ flow: 2, o2_in: 0.2 }))
    for (let round = 0; round < 6; round += 1) {
      await Promise.resolve()
      await nextTick()
    }
    expect(held).toHaveLength(1)
    const before = fills(element, 'o2')
    // no frame of the run before is drawn while the new one is on its way
    vi.advanceTimersByTime(interval * 3)
    await nextTick()
    expect(shownTime(element)).toBe('4 min')
    expect(fills(element, 'o2')).toEqual(before)
    held[0]?.resolve()
    for (let round = 0; round < 12; round += 1) {
      await Promise.resolve()
      await nextTick()
    }
    // the new run plays from its first frame
    expect(shownTime(element)).toBe('0 min')
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 0, 2))
    vi.advanceTimersByTime(interval)
    await nextTick()
    await nextTick()
    expect(shownTime(element)).toBe('1 min')
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 1, 2))
  })

  it('plays the run a change of the knobs started when play is pressed while it is on its way', async () => {
    const element = await part(MAP_TAG, 'lobule', JSON.stringify({ flow: 1, o2_in: 0.2 }))
    holding = true
    element.setAttribute('values', JSON.stringify({ flow: 2, o2_in: 0.2 }))
    for (let round = 0; round < 6; round += 1) {
      await Promise.resolve()
      await nextTick()
    }
    expect(held).toHaveLength(1)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    root(element).querySelector<HTMLButtonElement>('button.play')?.click()
    await nextTick()
    const { interval } = playStep(TIMES.length, 1)
    vi.advanceTimersByTime(interval * 3)
    await nextTick()
    // nothing of the run before moves while the new one is on its way
    expect(shownTime(element)).toBe('10 min')
    held[0]?.resolve()
    for (let round = 0; round < 12; round += 1) {
      await Promise.resolve()
      await nextTick()
    }
    expect(shownTime(element)).toBe('0 min')
    expect(root(element).querySelector('button.play')?.getAttribute('aria-pressed')).toBe('true')
    vi.advanceTimersByTime(interval)
    await nextTick()
    await nextTick()
    expect(shownTime(element)).toBe('1 min')
    expect(fills(element, 'o2')).toEqual(expectedFills('o2', 1, 2))
  })

  it('a constant readout draws the middle colour with one tick of its colour bar', async () => {
    const element = await part(MAP_TAG, 'lobule')
    // every value of every zone and time one number
    const constant = mapAnswer(1)
    for (const target of MAP.readouts[0]?.targets ?? []) {
      constant.curves[target] = [TIMES.map(() => 0.5)]
    }
    const spec = (await import('./map')).mapSpec({
      declaration: MAP,
      run: constant,
      scales: MAP.readouts.map((one) => ({
        ...(one.scale ?? {
          name: 'viridis',
          stops: [],
          low: null,
          high: null,
          center: null,
          log: false,
          gamma: null,
          start: 0,
          end: 1,
        }),
        low: one.scale?.low ?? 0.5,
        high: one.scale?.high ?? 0.5,
      })),
      row: 0,
      selected: null,
      width: 640,
      units: ['mM', 'mM'],
    })
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = plot.render(spec)
    const middle = plot.colors({
      scale: { name: 'viridis', low: 0, high: 1 },
      values: [0.5],
    })[0]
    const paths = [...host.querySelectorAll('[data-element="o2-map"] [data-index]')]
    expect(paths.every((one) => one.getAttribute('fill') === middle)).toBe(true)
    const bar = host.querySelector('.sbmlsim-colorbar')
    expect(bar?.querySelectorAll('.sbmlsim-colorbar-tick-labels text')).toHaveLength(1)
    expect(element).toBeTruthy()
  })
})

describe('a map of a scan of the page', () => {
  /** The scan of the flow over two values, the second shown. */
  const SCAN = JSON.stringify({
    knob: 'flow',
    values: [0.5, 2],
    shares: [0, 1],
    labels: ['0.5 ml/min', '2 ml/min'],
    shown: 2,
  })

  /** A scan of the flow over five values, more than a phone draws side by side. */
  const LONG = JSON.stringify({
    knob: 'flow',
    values: [0.5, 1, 1.25, 1.5, 2],
    shares: [0, 0.25, 0.5, 0.75, 1],
    labels: ['0.5 ml/min', '1 ml/min', '1.25 ml/min', '1.5 ml/min', '2 ml/min'],
    shown: 1.5,
  })

  it('names the values of the scan whose maps show no value', async () => {
    failingFlows = [2]
    const element = await part(MAP_TAG, 'lobule', undefined, { scan: SCAN })
    // the map of the value which ran is drawn, the one of the value which did not is not
    expect(fills(element, 'o2-0').includes(MISSING)).toBe(false)
    expect(fills(element, 'o2-1').every((one) => one === MISSING)).toBe(true)
    const line = 'One of the 2 values of the scan did not run (2 ml/min); its maps show no value.'
    expect(root(element).querySelector('.foot .error')?.textContent).toBe(line)
    // the value shown, the failed one here, picks no run and leaves the line as it is
    element.setAttribute('scan', SCAN.replace('"shown":2', '"shown":0.5'))
    await settled()
    expect(simulations).toHaveLength(1)
    expect(root(element).querySelector('.foot .error')?.textContent).toBe(line)
    failingFlows = [0.5, 2]
    element.setAttribute('values', JSON.stringify({ o2_in: 0.1 }))
    await settled()
    expect(root(element).querySelector('.foot .error')?.textContent).toBe(
      'None of the 2 values of the scan ran; no map shows a value.',
    )
  })

  /** Lay the figure of a map panel out as wide as given. */
  function laidOut(width: number): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, 0, this.classList.contains('figure') ? width : 0, 0)
    })
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** The values of the oxygen of every zone at every time of a flow. */
  function oxygen(flow: number): number[] {
    return (
      MAP.readouts[0]?.targets.flatMap((_, k) => TIMES.map((row) => valueOf(k, row, flow) ?? 0)) ??
      []
    )
  }

  it('draws a map of every value, on one scale of the readout over every value, and the zone at every value', async () => {
    const element = await part(MAP_TAG, 'lobule', undefined, { scan: SCAN })
    // one request of a grid of the values of the scan, every other knob at its value
    expect(simulations).toEqual([{ values: { o2_in: 0.2 }, grid: { flow: [0.5, 2] } }])
    // a map per value, each of the run of its value, on a scale over the runs of both
    const all = [...oxygen(0.5), ...oxygen(2)]
    const [low, high] = [Math.min(...all), Math.max(...all)]
    expect(fills(element, 'o2-0')).toEqual(expectedFills('o2', 10, 0.5, low, high))
    expect(fills(element, 'o2-1')).toEqual(expectedFills('o2', 10, 2, low, high))
    expect(fills(element, 'o2')).toEqual([])
    // the figure is titled with the knob and its unit and the maps with their values alone, and
    // no select picks one
    const svg = root(element).querySelector('.maps svg')
    const texts = [...(svg?.querySelectorAll('text') ?? [])].map((one) => one.textContent.trim())
    expect(texts).toContain('perfusate flow [ml/min]')
    expect(texts).toContain('0.5')
    expect(texts).toContain('2')
    expect(texts).not.toContain('0.5 ml/min')
    // one colour bar of every readout, a strip under its maps, and no bar right of a map
    expect(svg?.querySelector('[data-element="o2-bar"]')).not.toBeNull()
    expect(svg?.querySelector('[data-element="atp-bar"]')).not.toBeNull()
    expect(svg?.querySelectorAll('.sbmlsim-colorbar')).toHaveLength(0)
    expect(root(element).querySelector('.scan-at')).toBeNull()
    expect(root(element).querySelector('.scan-values')).toBeNull()
    await clickZone(element, 'z3', 'o2-1')
    const zone = root(element).querySelector('.zone-plot')
    for (const index of [0, 1]) {
      expect(zone?.querySelector(`[data-element="zone-[O2_z3]-${String(index)}"]`)).not.toBeNull()
    }
    // the legend of the zone names the values with their units
    expect(zone?.textContent).toContain('0.5 ml/min')
    // another value shown is no run, and the multiples stay
    element.setAttribute('scan', SCAN.replace('"shown":2', '"shown":0.5'))
    await settled()
    expect(simulations).toHaveLength(1)
    expect(fills(element, 'o2-1')).toEqual(expectedFills('o2', 10, 2, low, high))
  })

  it('draws the maps of a phone side by side, two columns of up to four values', async () => {
    laidOut(360)
    const element = await part(MAP_TAG, 'lobule', undefined, { scan: SCAN })
    expect(fills(element, 'o2-0')).toHaveLength(MAP.geometry.ids.length)
    expect(fills(element, 'o2-1')).toHaveLength(MAP.geometry.ids.length)
    expect(root(element).querySelector('.scan-values')).toBeNull()
  })

  it('shows one value of a long scan on a phone, picked in a segmented control, and says it to its page', async () => {
    laidOut(360)
    const element = await part(MAP_TAG, 'lobule', undefined, { scan: LONG })
    const said: unknown[] = []
    element.addEventListener('sbmlsim-scan-show', (event) => {
      said.push((event as CustomEvent<{ value: number }>).detail.value)
    })
    expect(fills(element, 'o2-0')).toEqual([])
    const before = fills(element, 'o2')
    expect(before).toHaveLength(MAP.geometry.ids.length)
    const group = root(element).querySelector('.scan-values')
    expect(group?.getAttribute('role')).toBe('group')
    expect(group?.getAttribute('aria-label')).toBe('maps at perfusate flow [ml/min]')
    const segments = [...(group?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    expect(segments.map((one) => one.textContent.trim())).toEqual(
      (JSON.parse(LONG) as { labels: string[] }).labels,
    )
    expect(segments.map((one) => one.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
      'true',
      'false',
    ])
    segments[0]?.click()
    await settled()
    expect(said).toEqual([0.5])
    expect(segments[0]?.getAttribute('aria-pressed')).toBe('true')
    expect(fills(element, 'o2')).not.toEqual(before)
    // from the runs it has
    expect(simulations).toHaveLength(1)
  })

  it('keeps the value a reader picked while a run of the same scan was on its way', async () => {
    laidOut(360)
    const element = await part(MAP_TAG, 'lobule', '{"o2_in":0.2}', { scan: LONG })
    holding = true
    element.setAttribute('values', '{"o2_in":0.3}')
    await settled()
    expect(held).toHaveLength(1)
    // a pick on the maps alone, which no page gives back in `scan`
    root(element).querySelector<HTMLButtonElement>('.scan-value')?.click()
    await settled()
    held.shift()?.resolve()
    await settled()
    expect(
      root(element).querySelector<HTMLButtonElement>('.scan-value')?.getAttribute('aria-pressed'),
    ).toBe('true')
  })
})

describe('the live figure', () => {
  it('draws the spec with its study data before and its bound curves after a run', async () => {
    const element = await part(LIVE_TAG, 'flow_figure')
    expect(root(element).querySelector('.title')?.textContent.trim()).toBe(LIVE.figure.title)
    // the study data of the experiment, which no simulation draws
    expect(root(element).querySelector('[data-element="e6"]')).not.toBeNull()
    expect(root(element).querySelector('[data-element="e0"] path')?.getAttribute('d')).toBeTruthy()
  })

  it('says the columns of plots of its declaration to its page', async () => {
    const said: unknown[] = []
    const hear = (event: Event): void => {
      said.push((event as CustomEvent<unknown>).detail)
    }
    document.addEventListener('sbmlsim-layout', hear)
    await part(LIVE_TAG, 'flow_figure')
    document.removeEventListener('sbmlsim-layout', hear)
    const columns = (LIVE.spec as { grid?: { columns?: number } }).grid?.columns ?? 1
    expect(said).toEqual([{ panel: 'flow_figure', columns }])
    expect(columns).toBe(2)
  })

  it('a live figure updates its bound curves after a knob change', async () => {
    const element = await part(LIVE_TAG, 'flow_figure')
    expect(simulations).toEqual([{ values: { o2_in: 0.2 } }])
    const before = root(element).querySelector('[data-element="e0"] path')?.getAttribute('d')
    const slider = root(element).querySelector<HTMLInputElement>('input[type="range"]')
    if (slider === null) {
      throw new Error('no control of the knob')
    }
    slider.value = '0.4'
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    await settled()
    expect(simulations).toEqual([{ values: { o2_in: 0.2 } }, { values: { o2_in: 0.4 } }])
    const after = root(element).querySelector('[data-element="e0"] path')?.getAttribute('d')
    expect(after).toBeTruthy()
    expect(after).not.toBe(before)
  })

  it('draws a value which is not finite as a gap of its curve', async () => {
    const element = await part(LIVE_TAG, 'flow_figure')
    // the element e1 of the answer has no number at its last time: its line ends before it
    const drawn = root(element).querySelector('[data-element="e1"] path')?.getAttribute('d') ?? ''
    const full = root(element).querySelector('[data-element="e0"] path')?.getAttribute('d') ?? ''
    expect(drawn.split(/[ML]/).length).toBeLessThan(full.split(/[ML]/).length)
  })

  it('says the figure cannot be drawn in a page which registers no renderer', async () => {
    resetRenderer()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const element = document.createElement(LIVE_TAG)
    element.setAttribute('endpoint', 'local:maps')
    element.setAttribute('model', 'lobule')
    element.setAttribute('panel', 'flow_figure')
    element.setAttribute('auto', '')
    document.body.append(element)
    for (let round = 0; round < 6; round += 1) {
      await Promise.resolve()
      await nextTick()
    }
    vi.advanceTimersByTime(10_000)
    vi.useRealTimers()
    await settled()
    expect(root(element).querySelector('[role="alert"]')?.textContent).toBe(
      'The figure cannot be drawn in this page.',
    )
  })
})
