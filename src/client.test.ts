import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  BUSY_ATTEMPTS,
  DEFAULT_TIMEOUT,
  FAILURE_MESSAGES,
  PanelClient,
  PanelRequestError,
  REASON_LENGTH,
  SEED_PATTERN,
  failureDetail,
  failureText,
  plainReason,
  registerEndpoint,
} from './client'
import type { EndpointFetch, FailureKind } from './client'
import { figureOf, shownPanels, showsFigure } from './contract'
import type {
  LiveDeclaration,
  MapDeclaration,
  PanelDeclaration,
  PopulationDeclaration,
  PopulationResponse,
  SimulateResponse,
} from './contract'
import liveFixture from './fixtures/livefigure.json'
import mapFixture from './fixtures/mappanel.json'
import populationFixture from './fixtures/populationpanel.json'

// Every id below is a neutral one: a model, a panel, a knob, a curve and a
// series are data of a payload and never of this library.

const ENDPOINT = 'https://endpoint.example.org'

/** Build the answer of a route which carries a body. */
function json(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response
}

/** The smallest declaration which passes the shape check of the client. */
function declaration(contract = 'panel/2'): PanelDeclaration {
  return {
    contract,
    panel: {
      id: 'panelA',
      title: 'Panel A',
      subtitle: '',
      x_label: 'time',
      y_label: '',
      y_min: null,
      y_max: null,
      x_max: null,
      pk: false,
    },
    axes: [],
    curves: [],
    data: [],
    simulation: {
      variant: null,
      end: 10,
      points: 2,
      x_unit: null,
      preinit: {},
      derived: {},
      uncertainty: null,
      dosing: [],
    },
    limits: { end: 10000, points: 2000, knobs: 8, grid: 64, curves: 16 },
    bands: [],
  }
}

/** The smallest answer of a run which passes the shape check of the client. */
function run(): SimulateResponse {
  return {
    contract: 'panel/2',
    spec_hash: 'a'.repeat(64),
    x: [0, 1],
    dims: [],
    curves: { curveA: [[1, 2]] },
    units: { x: null, curveA: 'uM' },
    provenance: {
      model: 'modelA',
      panel: 'panelA',
      model_sha256: 'b'.repeat(64),
      variant: null,
      engine: 'engineA',
      sbmlsim: '0.0.0',
      seconds: 0.5,
      created: '2026-11-12T22:41:35.090689+00:00',
    },
    status: { ok: true, points: 1, failed: [] },
  }
}

/** Serve every request with one answer, or with one failure. */
function serve(answer: (url: string, init: RequestInit | undefined) => Promise<Response>): void {
  globalThis.fetch = vi.fn(answer) as unknown as typeof fetch
}

/** Get the one item of a list, which the test knows has one. */
function only<T>(items: T[]): T {
  const [item] = items
  if (item === undefined) throw new Error('the list has no item, the test expects one')
  return item
}

/** Get the kind of the failure a call ends in. */
async function kindOf(call: Promise<unknown>): Promise<FailureKind | 'none'> {
  try {
    await call
    return 'none'
  } catch (error) {
    return error instanceof PanelRequestError ? error.kind : 'none'
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the client of an endpoint', () => {
  it('reads the declaration of a panel off the route of its ids', async () => {
    const seen: string[] = []
    serve((url) => {
      seen.push(url)
      return Promise.resolve(json(declaration()))
    })
    const client = new PanelClient(`${ENDPOINT}/`, DEFAULT_TIMEOUT)
    const answer = await client.panel('model a', 'panel/a')
    expect(answer.panel.id).toBe('panelA')
    expect(seen).toEqual([`${ENDPOINT}/api/models/model%20a/panels/panel%2Fa`])
  })

  it('posts the values and the grid of a simulation', async () => {
    const bodies: unknown[] = []
    serve((url, init) => {
      bodies.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as unknown)
      expect(init?.method).toBe('POST')
      expect(url.endsWith('/simulate')).toBe(true)
      return Promise.resolve(json(run()))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const answer = await client.simulate('modelA', 'panelA', {
      values: { knobA: 2 },
      grid: { knobB: 3 },
    })
    expect(answer.spec_hash).toBe('a'.repeat(64))
    expect(bodies).toEqual([{ values: { knobA: 2 }, grid: { knobB: 3 } }])
  })

  it('reads the series of the study data', async () => {
    serve(() => Promise.resolve(json({ contract: 'paneldata/1', series: [{ id: 'seriesA' }] })))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const series = await client.data('modelA', 'panelA')
    expect(series).toHaveLength(1)
  })

  it('reads an app with the knobs its pages share and the heads of its panels, and refuses one without them', async () => {
    const knob = {
      id: 'knobA',
      label: 'knob A',
      target: 'targetA',
      unit: null,
      kind: 'range',
      min: 0,
      max: 1,
      steps: 3,
      choices: [],
      default: 1,
    }
    const app = {
      contract: 'app/1',
      title: 'Model A',
      subtitle: '',
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA', 'panelB'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
      variants: [],
      variant: '',
      citation: '',
      doi: '',
      licenses: [],
      shared: {
        pageA: [
          {
            knob,
            panels: [
              { id: 'panelA', title: 'Panel A' },
              { id: 'panelB', title: 'Panel B' },
            ],
          },
        ],
      },
      heads: {
        pageA: [
          { id: 'panelA', title: 'Panel A', subtitle: 'what A answers', kind: 'panel' },
          { id: 'panelB', title: 'Panel B', subtitle: '', kind: 'panel' },
        ],
      },
      figure: null,
    }
    let body: unknown = app
    serve(() => Promise.resolve(json(body)))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    expect((await client.app('modelA')).shared.pageA?.[0]?.knob.id).toBe('knobA')
    // a shell which read an app without them would give every panel its own
    // controls, which is a page of two states for a knob its panels share
    for (const broken of [
      { ...app, shared: undefined },
      { ...app, shared: [] },
      {
        ...app,
        shared: { pageA: [{ knob: { ...knob, default: '1' }, panels: [] }] },
      },
      { ...app, shared: { pageA: [{ knob, panels: [{ id: 'panelA' }] }] } },
      // nor the heads, without which every card moves when its panel draws its head
      { ...app, heads: undefined },
      { ...app, heads: [] },
      { ...app, heads: { pageA: [{ id: 'panelA', title: 'Panel A' }] } },
      // a head without its kind, of a service before sbmlsim 0.60
      {
        ...app,
        heads: { pageA: [{ id: 'panelA', title: 'Panel A', subtitle: 'what A answers' }] },
      },
    ]) {
      body = broken
      expect(await kindOf(client.app('modelA'))).toBe('body')
    }
  })

  it('reads the figure of an app, and refuses an app of a service before the figure', async () => {
    const page = {
      id: 'pageA',
      title: 'Page A',
      panels: ['li_gli'],
      scenarios: [],
      size: 'regular',
      figure: false,
      shown: [],
    }
    const app = {
      contract: 'app/1',
      title: 'Model A',
      subtitle: '',
      pages: [page],
      variants: [],
      variant: '',
      citation: '',
      doi: '',
      licenses: [],
      shared: {},
      heads: {},
      figure: null,
    }
    const figure = {
      svg: '<svg/>',
      title: 'The model',
      credit: '',
      panels: { 'li/sub:gli': ['li_gli'] },
      knobs: {},
      values: {},
    }
    let body: unknown = app
    serve(() => Promise.resolve(json(body)))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    // an app without a figure spells it null
    const plain = await client.app('modelA')
    expect(figureOf(plain)).toBeNull()
    expect(showsFigure(only(plain.pages))).toBe(false)
    expect(shownPanels(only(plain.pages))).toEqual([])
    body = {
      ...app,
      pages: [{ ...page, figure: true, shown: ['li_gli'] }],
      figure,
    }
    const read = await client.app('modelA')
    expect(read.figure?.panels['li/sub:gli']).toEqual(['li_gli'])
    expect(read.pages[0]?.figure).toBe(true)
    expect(read.pages[0]?.shown).toEqual(['li_gli'])
    expect(figureOf(read)?.title).toBe('The model')
    expect(showsFigure(only(read.pages))).toBe(true)
    // a drawing of decoration alone selects nothing and is still a figure
    body = { ...app, figure: { ...figure, panels: {} } }
    expect((await client.app('modelA')).figure?.panels).toEqual({})
    // the client reads the ids as they come: the service checks them against the model
    body = {
      ...app,
      pages: [{ ...page, figure: true, shown: ['nowhere'] }],
      figure: { ...figure, panels: { li: ['nowhere_else'] } },
    }
    const unchecked = await client.app('modelA')
    expect(shownPanels(only(unchecked.pages))).toEqual(['nowhere'])
    expect(figureOf(unchecked)?.panels.li).toEqual(['nowhere_else'])
    const without = (value: Record<string, unknown>, ...keys: string[]): Record<string, unknown> =>
      Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))
    const withoutFigure = without(app, 'figure')
    const olderPage = without(page, 'size', 'figure', 'shown')
    const olderFigure = without(figure, 'knobs', 'values')
    for (const broken of [
      // the payloads of a service before the figure, the size of a page and the knobs of a
      // figure (sbmlsim before 0.28 and 0.60) are refused
      withoutFigure,
      { ...app, pages: [olderPage] },
      { ...app, pages: [{ ...page, size: undefined }] },
      { ...app, pages: [{ ...page, figure: undefined }] },
      { ...app, pages: [{ ...page, shown: undefined }] },
      { ...app, figure: olderFigure },
      { ...app, figure: { ...figure, knobs: undefined } },
      { ...app, figure: { ...figure, values: undefined } },
      { ...app, figure: [] },
      { ...app, figure: { ...figure, panels: [] } },
      { ...app, figure: { ...figure, svg: '' } },
      { ...app, figure: { ...figure, svg: '  \n' } },
      { ...app, figure: { ...figure, title: undefined } },
      { ...app, figure: { ...figure, title: '' } },
      { ...app, figure: { ...figure, title: ' \t\n' } },
      { ...app, figure: { ...figure, credit: undefined } },
      { ...app, figure: { ...figure, panels: { li: [1] } } },
      { ...app, figure: { ...figure, svg: 1 } },
      { ...app, figure: { ...figure, panels: { li: 'li_gli' } } },
      { ...app, pages: [{ ...page, figure: 'yes' }] },
      { ...app, pages: [{ ...page, shown: 'li_gli' }] },
      { ...app, pages: [{ ...page, size: 'large' }] },
    ]) {
      body = broken
      expect(await kindOf(client.app('modelA'))).toBe('body')
    }
  })

  it('reads the stops, the targetless knobs, the limits and the derived values of a declaration', async () => {
    const stops = [
      { label: 'normal', value: 110 },
      { label: 'severe impairment', value: 20 },
    ]
    const knobs = Array.from({ length: 8 }, (_, index) => ({
      id: `knob${String(index)}`,
      label: `knob ${String(index)}`,
      // a knob the derived values read sets no entity of the model
      target: index === 0 ? null : `target${String(index)}`,
      unit: 'ml/min',
      kind: 'range',
      min: 10,
      max: 150,
      steps: 8,
      choices: index === 0 ? stops : [],
      default: 110,
    }))
    const declared = {
      ...declaration(),
      panel: { ...declaration().panel, y_min: 0, y_max: 2, x_max: 24 },
      axes: knobs,
      simulation: { ...declaration().simulation, derived: { targetZ: 'min(knob0 / 110, 1)' } },
    }
    serve(() => Promise.resolve(json(declared)))
    const answer = await new PanelClient(ENDPOINT, DEFAULT_TIMEOUT).panel('modelA', 'panelA')
    expect(answer.axes).toHaveLength(8)
    expect(answer.axes[0]?.target).toBeNull()
    expect(answer.axes[0]?.choices).toEqual(stops)
    expect([answer.panel.y_min, answer.panel.y_max, answer.panel.x_max]).toEqual([0, 2, 24])
    expect(answer.simulation.derived).toEqual({ targetZ: 'min(knob0 / 110, 1)' })
  })

  it('refuses a declaration without the limits of its axes or its derived values', async () => {
    // they are fields of `panel/1` like every other, which every endpoint of
    // the version serves
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    for (const field of ['y_min', 'y_max', 'x_max']) {
      const panel = Object.fromEntries(
        Object.entries(declaration().panel).filter(([key]) => key !== field),
      )
      serve(() => Promise.resolve(json({ ...declaration(), panel })))
      expect(await kindOf(client.panel('modelA', 'panelA')), field).toBe('body')
    }
    // and so are `uncertainty` and `dosing` of the simulation and `pk` of the panel, which a
    // service before sbmlsim 0.28, 0.30 and 0.35 left out
    for (const field of ['derived', 'uncertainty', 'dosing']) {
      const simulation = Object.fromEntries(
        Object.entries(declaration().simulation).filter(([key]) => key !== field),
      )
      serve(() => Promise.resolve(json({ ...declaration(), simulation })))
      expect(await kindOf(client.panel('modelA', 'panelA')), field).toBe('body')
    }
    const panel: Record<string, unknown> = { ...declaration().panel }
    delete panel.pk
    serve(() => Promise.resolve(json({ ...declaration(), panel })))
    expect(await kindOf(client.panel('modelA', 'panelA')), 'pk').toBe('body')
  })

  it('reads the reference bands of panel/2 and refuses a declaration of panel/1', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const bands = [{ low: 5, high: 15, label: 'Therapeutic range' }]
    // a declaration of panel/1, of a service or a bundle of sbmlsim 0.65.1 or earlier, is no
    // declaration without bands but a failure of the contract, its answers alike
    serve(() => Promise.resolve(json({ ...declaration('panel/1'), bands: undefined })))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('contract')
    serve(() => Promise.resolve(json({ ...run(), contract: 'panel/1' })))
    expect(await kindOf(client.simulate('modelA', 'panelA', {}))).toBe('contract')
    // a declaration of panel/2 carries its bands, none of them an empty list
    serve(() => Promise.resolve(json({ ...declaration('panel/2'), bands: undefined })))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('body')
    serve(() => Promise.resolve(json({ ...declaration('panel/2'), bands })))
    expect((await client.panel('modelA', 'panelA')).bands).toEqual(bands)
    serve(() => Promise.resolve(json({ ...declaration('panel/2'), bands: [] })))
    expect((await client.panel('modelA', 'panelA')).bands).toEqual([])
    for (const broken of [
      {},
      null,
      [{ low: 5, high: 15 }],
      [{ low: '5', high: 15, label: 'a' }],
      [{ low: 5, high: null, label: 'a' }],
      [null],
    ]) {
      serve(() => Promise.resolve(json({ ...declaration('panel/2'), bands: broken })))
      expect(await kindOf(client.panel('modelA', 'panelA')), JSON.stringify(broken)).toBe('body')
    }
  })

  it('refuses a declaration whose limits or derived values are of another type', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    for (const broken of [
      { ...declaration(), panel: { ...declaration().panel, y_max: '2' } },
      { ...declaration(), panel: { ...declaration().panel, x_max: Number.NaN } },
      { ...declaration(), simulation: { ...declaration().simulation, derived: { a: 1 } } },
    ]) {
      serve(() => Promise.resolve(json(broken)))
      expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('body')
    }
  })

  it('reads the scenarios of a page and the variant of an app, and refuses an app without them', async () => {
    const app = {
      contract: 'app/1',
      title: 'Model A',
      subtitle: '',
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA'],
          scenarios: [
            { id: 'healthy', label: 'healthy, 25 mg', values: { knobA: 110, knobB: 25 } },
          ],
          size: 'regular',
          figure: false,
          shown: [],
        },
        {
          id: 'pageB',
          title: 'Page B',
          panels: ['panelA'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
      variants: [],
      variant: '',
      citation: '',
      doi: '',
      licenses: [],
      shared: {},
      heads: {},
      figure: null,
    }
    let body: unknown = app
    serve(() => Promise.resolve(json(body)))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const read = await client.app('modelA')
    expect(read.pages[0]?.scenarios[0]?.values).toEqual({ knobA: 110, knobB: 25 })
    expect(read.variant).toBe('')
    expect(read.pages[1]?.scenarios).toEqual([])
    body = { ...app, variant: 'female' }
    expect((await client.app('modelA')).variant).toBe('female')
    for (const variant of [1, undefined]) {
      body = { ...app, variant }
      expect(await kindOf(client.app('modelA'))).toBe('body')
    }
    // the figure of the information view: a data URL, none, or left out by a service before
    // sbmlsim 0.64, and nothing else
    const drawing = 'data:image/svg+xml;base64,PHN2Zy8+'
    body = { ...app, information_figure: drawing }
    expect((await client.app('modelA')).information_figure).toBe(drawing)
    body = { ...app, information_figure: null }
    expect((await client.app('modelA')).information_figure).toBeNull()
    for (const information_figure of [1, {}, ['data:image/svg+xml;base64,PHN2Zy8+']]) {
      body = { ...app, information_figure }
      expect(await kindOf(client.app('modelA'))).toBe('body')
    }
    for (const scenarios of [
      undefined,
      {},
      [{ id: 'a', label: 'a', values: { knobA: '1' } }],
      [{ id: 'a' }],
      // the empty id is the value of the entry of no scenario
      [{ id: '', label: 'a', values: { knobA: 1 } }],
    ]) {
      body = { ...app, pages: [{ ...app.pages[0], scenarios }] }
      expect(await kindOf(client.app('modelA'))).toBe('body')
    }
  })

  it('reads the scans of a page, and refuses a scan it cannot read', async () => {
    const app = {
      contract: 'app/1',
      title: 'Model A',
      subtitle: '',
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
          scan: [
            { knob: 'knobA', values: [1, 2], on: true },
            { knob: 'knobB', values: [3, 4] },
          ],
        },
      ],
      variants: [],
      variant: '',
      citation: '',
      doi: '',
      licenses: [],
      shared: {},
      heads: {},
      figure: null,
    }
    let body: unknown = app
    serve(() => Promise.resolve(json(body)))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    expect((await client.app('modelA')).pages[0]?.scan).toEqual(app.pages[0]?.scan)
    for (const scan of [
      {},
      [{ values: [1, 2] }],
      [{ knob: '', values: [1, 2] }],
      [{ knob: 'knobA', values: [1, '2'] }],
      [{ knob: 'knobA', values: [1, 2], on: 'yes' }],
    ]) {
      body = { ...app, pages: [{ ...app.pages[0], scan }] }
      expect(await kindOf(client.app('modelA'))).toBe('body')
    }
  })

  it('reads the app, a declaration and the study data in the variant it is asked for', async () => {
    const seen: string[] = []
    serve((url) => {
      seen.push(url)
      if (url.includes('/data')) {
        return Promise.resolve(json({ contract: 'paneldata/1', series: [] }))
      }
      return Promise.resolve(json(declaration()))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    await client.panel('modelA', 'panelA', undefined, 'low reference')
    await client.data('modelA', 'panelA', undefined, 'low reference')
    await client.panel('modelA', 'panelA')
    await client.data('modelA', 'panelA', undefined, '')
    expect(seen).toEqual([
      `${ENDPOINT}/api/models/modelA/panels/panelA?variant=low%20reference`,
      `${ENDPOINT}/api/models/modelA/panels/panelA/data?variant=low%20reference`,
      `${ENDPOINT}/api/models/modelA/panels/panelA`,
      `${ENDPOINT}/api/models/modelA/panels/panelA/data`,
    ])
    seen.length = 0
    await kindOf(client.app('modelA', undefined, 'female'))
    await kindOf(client.app('modelA'))
    expect(seen).toEqual([
      `${ENDPOINT}/api/models/modelA/app?variant=female`,
      `${ENDPOINT}/api/models/modelA/app`,
    ])
  })

  it('reads a stored answer off a url of its own', async () => {
    const seen: string[] = []
    serve((url) => {
      seen.push(url)
      return Promise.resolve(json(run()))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    await client.stored('./stored.json')
    expect(seen).toEqual(['./stored.json'])
  })

  it('fails with the kind of what went wrong and with nothing else', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)

    serve(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('network')

    serve(() => Promise.resolve(json({ detail: 'nope' }, 404)))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('http')

    serve(() => Promise.resolve(json(declaration('panel/3'))))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('contract')

    serve(() => Promise.resolve(json({ contract: 'panel/2', panel: {} })))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('body')

    serve(() => Promise.resolve(json({ contract: 'panel/2', x: [0], dims: [] })))
    expect(await kindOf(client.simulate('modelA', 'panelA', {}))).toBe('body')
  })

  it('stops a request which is not answered in time', async () => {
    serve(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            reject(error)
          })
        }),
    )
    const client = new PanelClient(ENDPOINT, 5)
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('timeout')
  })

  it('stops a request its caller stopped, which is no failure of the endpoint', async () => {
    serve(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            reject(error)
          })
        }),
    )
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const controller = new AbortController()
    const call = client.panel('modelA', 'panelA', controller.signal)
    controller.abort()
    expect(await kindOf(call)).toBe('aborted')
  })

  /** The 503 of an endpoint which sheds a request and asks for it again. */
  function shed(retryAfter: string | null = '2'): Response {
    const headers = new Headers(retryAfter === null ? {} : { 'retry-after': retryAfter })
    return {
      ok: false,
      status: 503,
      headers,
      json: () => Promise.resolve({}),
    } as unknown as Response
  }

  it('sends a request the endpoint shed again after the time it asks for', async () => {
    vi.useFakeTimers()
    // the jitter, which spreads the panels of a page, at its least
    vi.spyOn(Math, 'random').mockReturnValue(0)
    let sent = 0
    serve(() => {
      sent += 1
      return Promise.resolve(sent < 3 ? shed('2') : json(run()))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const call = client.simulate('modelA', 'panelA', {})
    await vi.advanceTimersByTimeAsync(1900)
    // the first try and nothing before the time the endpoint asked for
    expect(sent).toBe(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(sent).toBe(2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(sent).toBe(3)
    expect((await call).spec_hash).toBe('a'.repeat(64))
  })

  it('gives a request up which the endpoint sheds every time, and a 503 which asks for nothing at once', async () => {
    vi.useFakeTimers()
    let sent = 0
    serve(() => {
      sent += 1
      return Promise.resolve(shed('3600'))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const call = kindOf(client.simulate('modelA', 'panelA', {}))
    // the wait is bounded whatever the endpoint asks for
    await vi.advanceTimersByTimeAsync(BUSY_ATTEMPTS * 15_000)
    expect(await call).toBe('busy')
    expect(sent).toBe(BUSY_ATTEMPTS)
    sent = 0
    serve(() => {
      sent += 1
      return Promise.resolve(shed(null))
    })
    expect(await kindOf(client.simulate('modelA', 'panelA', {}))).toBe('http')
    expect(sent).toBe(1)
  })

  it('waits for its next try also where the endpoint asks for no wait', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    let sent = 0
    serve(() => {
      sent += 1
      return Promise.resolve(
        sent < 3 ? shed(sent === 1 ? '0' : 'Thu, 01 Jan 1970 00:00:00 GMT') : json(run()),
      )
    })
    const call = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT).simulate('modelA', 'panelA', {})
    await vi.advanceTimersByTimeAsync(400)
    // no try back to back, neither after a wait of none nor after a past date
    expect(sent).toBe(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(sent).toBe(2)
    await vi.advanceTimersByTimeAsync(300)
    expect(sent).toBe(2)
    await vi.advanceTimersByTimeAsync(200)
    expect(sent).toBe(3)
    expect((await call).spec_hash).toBe('a'.repeat(64))
  })

  it('stops the wait for the next try when its caller stops the request', async () => {
    vi.useFakeTimers()
    let sent = 0
    serve(() => {
      sent += 1
      return Promise.resolve(shed('2'))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const controller = new AbortController()
    const call = kindOf(client.simulate('modelA', 'panelA', {}, controller.signal))
    await vi.advanceTimersByTimeAsync(100)
    controller.abort()
    expect(await call).toBe('aborted')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sent).toBe(1)
  })

  it('takes the default timeout for one which is no positive number', () => {
    expect(new PanelClient(ENDPOINT, 0).timeoutMs).toBe(DEFAULT_TIMEOUT)
    expect(new PanelClient(ENDPOINT, Number.NaN).timeoutMs).toBe(DEFAULT_TIMEOUT)
    expect(new PanelClient(ENDPOINT, 250).timeoutMs).toBe(250)
  })

  it('tells a reader what failed without naming a url or a host', () => {
    for (const message of Object.values(FAILURE_MESSAGES)) {
      expect(message).not.toMatch(/https?:|\/\/|localhost|\d{1,3}(\.\d{1,3}){3}/)
      expect(message.endsWith('.')).toBe(true)
    }
  })
})

describe('an endpoint inside the page', () => {
  // The registry of the endpoints of the page is one per page, which is one
  // per test file here: every test registers a name of its own.

  /** Build the answer of a function of the page, a real `Response` as a fetch gives. */
  function answer(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    })
  }

  /** A function of the page which never answers, whatever its signal says. */
  function deaf(): Promise<Response> {
    return new Promise(() => undefined)
  }

  /** Make the network fail the test where it is asked, which a local endpoint never is. */
  function noNetwork(): ReturnType<typeof vi.fn> {
    const network = vi.fn(() => Promise.reject(new Error('the network was asked')))
    globalThis.fetch = network
    return network
  }

  it('hands the function of the page the url and the init it would hand fetch', async () => {
    const network = noNetwork()
    const seen: { url: string; init: RequestInit }[] = []
    registerEndpoint('local:hands', (url, init) => {
      seen.push({ url, init })
      return Promise.resolve(answer(url.endsWith('/simulate') ? run() : declaration()))
    })
    const client = new PanelClient('local:hands/', DEFAULT_TIMEOUT)
    expect((await client.panel('model a', 'panelA', undefined, 'male')).panel.id).toBe('panelA')
    const ran = await client.simulate('modelA', 'panelA', { values: { knobA: 2 } })
    expect(ran.spec_hash).toBe('a'.repeat(64))
    expect(network).not.toHaveBeenCalled()
    expect(seen.map((one) => one.url)).toEqual([
      'local:hands/api/models/model%20a/panels/panelA?variant=male',
      'local:hands/api/models/modelA/panels/panelA/simulate',
    ])
    const [get, post] = seen.map((one) => one.init)
    expect(get?.method).toBe('GET')
    expect(get?.body).toBeUndefined()
    expect(get?.headers).toEqual({ accept: 'application/json' })
    expect(get?.signal).toBeInstanceOf(AbortSignal)
    expect(post?.method).toBe('POST')
    expect(post?.body).toBe(JSON.stringify({ values: { knobA: 2 } }))
    expect(post?.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
    })
  })

  it('reads the app and the study data off the function of the page', async () => {
    noNetwork()
    const app = {
      contract: 'app/1',
      title: 'App',
      subtitle: '',
      citation: '',
      doi: '',
      licenses: [],
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
      variants: [],
      shared: { pageA: [] },
      heads: { pageA: [{ id: 'panelA', title: 'Panel A', subtitle: '', kind: 'panel' }] },
      variant: 'male',
      figure: null,
    }
    registerEndpoint('local:reads', (url) =>
      Promise.resolve(answer(url.includes('/app') ? app : { contract: 'paneldata/1', series: [] })),
    )
    const client = new PanelClient('local:reads', DEFAULT_TIMEOUT)
    expect((await client.app('modelA')).variant).toBe('male')
    expect(await client.data('modelA', 'panelA')).toEqual([])
  })

  it('waits for the registration of its endpoint, which a page may make after the elements started', async () => {
    noNetwork()
    const client = new PanelClient('local:late', DEFAULT_TIMEOUT)
    const call = client.panel('modelA', 'panelA')
    await new Promise((resolve) => setTimeout(resolve, 10))
    const late = vi.fn<EndpointFetch>(() => Promise.resolve(answer(declaration())))
    registerEndpoint('local:late', late)
    expect((await call).panel.id).toBe('panelA')
    expect(late).toHaveBeenCalledTimes(1)
  })

  it('waits for its registration no longer than its timeout and its signal allow', async () => {
    noNetwork()
    expect(await kindOf(new PanelClient('local:never', 5).panel('modelA', 'panelA'))).toBe(
      'timeout',
    )
    const controller = new AbortController()
    const call = kindOf(
      new PanelClient('local:stopped', DEFAULT_TIMEOUT).panel(
        'modelA',
        'panelA',
        controller.signal,
      ),
    )
    controller.abort()
    expect(await call).toBe('aborted')
    // a request which stopped waiting is not sent when the endpoint comes after all
    const after = vi.fn<EndpointFetch>(() => Promise.resolve(answer(declaration())))
    registerEndpoint('local:stopped', after)
    registerEndpoint('local:never', after)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(after).not.toHaveBeenCalled()
  })

  /**
   * A pool of the page of one worker, as the one of sbmlsim-core: its jobs run one at a time in
   * the order they came, each given `deadline` ms from when the worker takes it, and a job which
   * runs past it is answered as the endpoint of sbmlsim-core answers it, a 500 which names it.
   */
  function pool(work: (url: string) => number, deadline: number): EndpointFetch {
    let queue = Promise.resolve()
    return (url) => {
      const turn = queue.then(
        () =>
          new Promise<Response>((resolve) => {
            const ms = work(url)
            if (ms > deadline) {
              setTimeout(() => {
                resolve(
                  json(
                    {
                      detail:
                        "The panel 'panelA' of the model 'modelA' did not run: worker deadline exceeded (100 ms)",
                    },
                    500,
                  ),
                )
              }, deadline)
            } else {
              setTimeout(() => {
                resolve(answer(declaration()))
              }, ms)
            }
          }),
      )
      queue = turn.then(() => undefined)
      return turn
    }
  }

  it('counts no wait in the queue of the pool of the page against a request', async () => {
    noNetwork()
    // ten requests of 30 ms each on one worker: the tenth waits 270 ms, past the timeout of 50 ms
    // of the client, which counts only the time a worker runs a job, as the pool does
    registerEndpoint(
      'local:queue',
      pool(() => 30, 100),
    )
    const client = new PanelClient('local:queue', 50)
    const kinds = await Promise.all(
      Array.from({ length: 10 }, () =>
        client.panel('modelA', 'panelA').then(
          () => 'answered',
          (error: unknown) => (error instanceof PanelRequestError ? error.kind : 'other'),
        ),
      ),
    )
    expect(kinds).toEqual(Array.from({ length: 10 }, () => 'answered'))
  })

  it('fails a request whose job runs past the deadline of the pool of the page as a timeout', async () => {
    noNetwork()
    registerEndpoint(
      'local:late-job',
      pool((url) => (url.includes('slow') ? 300 : 20), 100),
    )
    const client = new PanelClient('local:late-job', DEFAULT_TIMEOUT)
    const [quick, slow, after] = await Promise.all([
      kindOf(client.panel('modelA', 'quick')),
      kindOf(client.panel('modelA', 'slow')),
      kindOf(client.panel('modelA', 'after')),
    ])
    expect(quick).toBe('none')
    expect(slow).toBe('timeout')
    // the job after it runs once the worker is free
    expect(after).toBe('none')
    // another failure of the function of the page stays a failure of http
    registerEndpoint('local:failing', () =>
      Promise.resolve(json({ detail: 'The endpoint failed: no bundle' }, 500)),
    )
    expect(await kindOf(new PanelClient('local:failing').panel('modelA', 'panelA'))).toBe('http')
  })

  it('stops a function of the page which does not listen to its signal when its caller does', async () => {
    registerEndpoint('local:deaf', deaf)
    // the client sets no time limit of its own on a job of the page, whose pool limits it
    const unbounded = kindOf(new PanelClient('local:deaf', 5).panel('modelA', 'panelA'))
    const settled = await Promise.race([
      unbounded.then(() => 'settled'),
      new Promise((resolve) =>
        setTimeout(() => {
          resolve('pending')
        }, 50),
      ),
    ])
    expect(settled).toBe('pending')
    const controller = new AbortController()
    const call = kindOf(
      new PanelClient('local:deaf', DEFAULT_TIMEOUT).panel('modelA', 'panelA', controller.signal),
    )
    controller.abort()
    expect(await call).toBe('aborted')
    // and one its caller stopped before it was sent at once
    expect(
      await kindOf(
        new PanelClient('local:deaf', DEFAULT_TIMEOUT).panel(
          'modelA',
          'panelA',
          AbortSignal.abort(),
        ),
      ),
    ).toBe('aborted')
  })

  it('fails with the kinds a request of the network fails with', async () => {
    noNetwork()
    let reply: () => Promise<Response> = () => Promise.resolve(answer(declaration()))
    registerEndpoint('local:kinds', () => reply())
    const client = new PanelClient('local:kinds', DEFAULT_TIMEOUT)

    reply = () => Promise.reject(new Error('the worker died'))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('network')

    registerEndpoint('local:throws', () => {
      throw new Error('thrown before a promise')
    })
    expect(
      await kindOf(new PanelClient('local:throws', DEFAULT_TIMEOUT).panel('modelA', 'panelA')),
    ).toBe('network')

    reply = () => Promise.resolve(answer({ detail: 'no such panel' }, 404))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('http')

    reply = () => Promise.resolve(answer({ detail: 'no such knob' }, 422))
    expect(await kindOf(client.simulate('modelA', 'panelA', { values: { knobZ: 1 } }))).toBe('http')

    reply = () => Promise.resolve(answer(declaration('panel/3')))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('contract')

    reply = () => Promise.resolve(new Response('no json', { status: 200 }))
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('body')

    reply = () => Promise.resolve(answer({ contract: 'panel/2', x: [0], dims: [] }))
    expect(await kindOf(client.simulate('modelA', 'panelA', {}))).toBe('body')
  })

  it('sends a request the function of the page shed again after the time it asks for', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    let sent = 0
    registerEndpoint('local:busy', () => {
      sent += 1
      return Promise.resolve(
        sent < 2 ? answer({ detail: 'busy' }, 503, { 'retry-after': '2' }) : answer(run()),
      )
    })
    const call = new PanelClient('local:busy', DEFAULT_TIMEOUT).simulate('modelA', 'panelA', {})
    await vi.advanceTimersByTimeAsync(1900)
    expect(sent).toBe(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(sent).toBe(2)
    expect((await call).spec_hash).toBe('a'.repeat(64))
  })

  it('takes a second registration of an endpoint for the requests after it', async () => {
    noNetwork()
    registerEndpoint('local:again', () => Promise.resolve(answer(declaration('panel/3'))))
    const client = new PanelClient('local:again', DEFAULT_TIMEOUT)
    expect(await kindOf(client.panel('modelA', 'panelA'))).toBe('contract')
    registerEndpoint('local:again/', () => Promise.resolve(answer(declaration())))
    expect((await client.panel('modelA', 'panelA')).panel.id).toBe('panelA')
  })

  it('reads a stored answer off the network also for an endpoint of the page', async () => {
    const seen: string[] = []
    serve((url) => {
      seen.push(url)
      return Promise.resolve(json(run()))
    })
    registerEndpoint('local:stored', deaf)
    await new PanelClient('local:stored', DEFAULT_TIMEOUT).stored('./stored.json')
    expect(seen).toEqual(['./stored.json'])
  })

  it('registers endpoints of the page and nothing else', () => {
    const fetcher: EndpointFetch = () => Promise.resolve(answer(declaration()))
    expect(() => {
      registerEndpoint(ENDPOINT, fetcher)
    }).toThrow(TypeError)
    expect(() => {
      registerEndpoint('', fetcher)
    }).toThrow(TypeError)
    expect(() => {
      registerEndpoint('LOCAL:upper', fetcher)
    }).toThrow(TypeError)
    expect(() => {
      registerEndpoint('local:nofunction', 'fetch' as unknown as EndpointFetch)
    }).toThrow(TypeError)
  })
})

describe('the map panels and live figures of an endpoint', () => {
  const MAP = mapFixture as unknown as MapDeclaration
  const LIVE = liveFixture as unknown as LiveDeclaration

  it('reads a map panel and runs it off the routes of its ids', async () => {
    const seen: { url: string; body: unknown }[] = []
    serve((url, init) => {
      seen.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
      return Promise.resolve(json(url.endsWith('/simulate') ? run() : MAP))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const declared = await client.map('modelA', 'lobule', undefined, 'male')
    expect(declared.readouts.map((one) => one.id)).toEqual(['o2', 'atp'])
    const answer = await client.simulateMap('modelA', 'lobule', { values: { flow: 2 } })
    expect(answer.curves.curveA).toEqual([[1, 2]])
    expect(seen).toEqual([
      { url: `${ENDPOINT}/api/models/modelA/maps/lobule?variant=male`, body: null },
      { url: `${ENDPOINT}/api/models/modelA/maps/lobule/simulate`, body: { values: { flow: 2 } } },
    ])
  })

  it('refuses a map whose readouts have not one target per polygon', async () => {
    const broken = { ...MAP, readouts: [{ ...MAP.readouts[0], targets: ['[O2_z1]'] }] }
    serve(() => Promise.resolve(json(broken)))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    expect(await kindOf(client.map('modelA', 'lobule'))).toBe('body')
    serve(() => Promise.resolve(json({ ...MAP, contract: 'mappanel/2' })))
    expect(await kindOf(client.map('modelA', 'lobule'))).toBe('contract')
  })

  it('reads a live figure and runs it off the routes of its ids', async () => {
    const seen: string[] = []
    const elements = { e0: { simulation: 's', x: [0], y: [1], x_unit: 'min', unit: 'uM' } }
    serve((url) => {
      seen.push(url)
      return Promise.resolve(
        json(
          url.endsWith('/simulate')
            ? {
                contract: 'livefigure/2',
                spec_hash: 'c'.repeat(64),
                elements,
                provenance: run().provenance,
                status: { ok: true, simulations: 3, failed: [] },
              }
            : LIVE,
        ),
      )
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const declared = await client.live('modelA', 'flow_figure')
    expect(declared.bindings).toHaveLength(7)
    const answer = await client.simulateLive('modelA', 'flow_figure', { values: { o2_in: 0.3 } })
    expect(answer.elements).toEqual(elements)
    expect(seen).toEqual([
      `${ENDPOINT}/api/models/modelA/figures/flow_figure`,
      `${ENDPOINT}/api/models/modelA/figures/flow_figure/simulate`,
    ])
  })

  it('refuses a live figure without a spec of plots, and an answer without its elements', async () => {
    serve(() => Promise.resolve(json({ ...LIVE, spec: { contract: 'figure/1' } })))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    expect(await kindOf(client.live('modelA', 'flow_figure'))).toBe('body')
    serve(() => Promise.resolve(json({ contract: 'livefigure/2', spec_hash: 'x' })))
    expect(await kindOf(client.simulateLive('modelA', 'flow_figure', {}))).toBe('body')
  })
})

describe('the population panels of an endpoint', () => {
  const DECLARATION = populationFixture.declaration as unknown as PopulationDeclaration
  const ANSWER = only((populationFixture.answers as unknown as PopulationResponse[]).slice(0, 1))

  it('reads a population panel and runs it off the routes of its ids', async () => {
    const seen: { url: string; method: string; body: unknown }[] = []
    serve((url, init) => {
      seen.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
      })
      return Promise.resolve(json(url.endsWith('/simulate') ? ANSWER : DECLARATION))
    })
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    const declared = await client.population('modelA', 'risk', undefined, 'male')
    expect(declared.scan).toEqual({ knob: 'resection', values: [0.1, 0.5, 0.9] })
    expect(declared.axes.filter((one) => one.optional === true).map((one) => one.id)).toEqual([
      'liver_volume',
    ])
    const body = { values: { bw: 75, age: 50, liver_volume: null }, scan: 0.1 }
    const answer = await client.simulatePopulation('modelA', 'risk', body)
    expect(answer.status).toEqual({ ok: true, patients: 16, failed: [] })
    expect(answer.scalars.R15).toHaveLength(16)
    // an optional knob which is unknown goes over the wire as null and is not left out
    expect(seen).toEqual([
      {
        url: `${ENDPOINT}/api/models/modelA/populations/risk?variant=male`,
        method: 'GET',
        body: null,
      },
      { url: `${ENDPOINT}/api/models/modelA/populations/risk/simulate`, method: 'POST', body },
    ])
  })

  it('refuses another version of either contract, naming both', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    serve(() => Promise.resolve(json({ ...DECLARATION, contract: 'populationpanel/2' })))
    expect(await kindOf(client.population('modelA', 'risk'))).toBe('contract')
    // an answer of a run is of the contract of the result and not of the declaration
    serve(() => Promise.resolve(json({ ...ANSWER, contract: 'populationpanel/1' })))
    try {
      await client.simulatePopulation('modelA', 'risk', { scan: 0.1 })
      throw new Error('the request did not fail')
    } catch (error) {
      expect(error).toBeInstanceOf(PanelRequestError)
      expect((error as PanelRequestError).kind).toBe('contract')
      expect(String((error as PanelRequestError).cause)).toMatch(
        /populationpanel\/1.*populationresult\/1/,
      )
    }
  })

  it('refuses a declaration or an answer which is not the one of its route', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    for (const broken of [
      { ...DECLARATION, scan: { knob: 'resection', values: [] } },
      { ...DECLARATION, plots: [{ kind: 'violin', scalar: 'R15' }] },
      { ...DECLARATION, population: { ...DECLARATION.population, draws: null } },
    ]) {
      serve(() => Promise.resolve(json(broken)))
      expect(await kindOf(client.population('modelA', 'risk')), JSON.stringify(broken)).toBe('body')
    }
    for (const broken of [
      { ...ANSWER, scalars: { R15: ['NaN'] } },
      { ...ANSWER, status: { ok: false, patients: 16 } },
      { ...ANSWER, scan: null },
      // a scalar or a draw of fewer patients than the status names, and a unit which is no text
      { ...ANSWER, scalars: { ...ANSWER.scalars, R15: ANSWER.scalars.R15?.slice(1) } },
      { ...ANSWER, draws: { ...ANSWER.draws, FUPTAKE: [...(ANSWER.draws.FUPTAKE ?? []), 1] } },
      { ...ANSWER, units: { ...ANSWER.units, R15: 1 } },
      { ...ANSWER, status: { ...ANSWER.status, patients: 1.5 } },
    ]) {
      serve(() => Promise.resolve(json(broken)))
      expect(
        await kindOf(client.simulatePopulation('modelA', 'risk', { scan: 0.1 })),
        JSON.stringify(broken),
      ).toBe('body')
    }
  })

  it('keeps the reason the endpoint refuses a run with', async () => {
    const reason = "The knob 'bw' of the population panel 'risk' is not optional."
    serve(() => Promise.resolve(json({ detail: reason }, 422)))
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    try {
      await client.simulatePopulation('modelA', 'risk', { values: { bw: null }, scan: 0.1 })
      throw new Error('the request did not fail')
    } catch (error) {
      expect((error as PanelRequestError).kind).toBe('http')
      expect((error as PanelRequestError).reason).toBe(reason)
    }
  })
})

describe('the reason of a refusal', () => {
  /** Get the error a request fails with. */
  async function errorOf(request: Promise<unknown>): Promise<PanelRequestError> {
    try {
      await request
    } catch (error) {
      if (error instanceof PanelRequestError) {
        return error
      }
      throw error
    }
    throw new Error('the request did not fail')
  }

  it('keeps the detail of a 422 and of a 500 on the error, in the line of its kind', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    serve(() =>
      Promise.resolve(
        json({ detail: "The value 900 of the knob 'dose' is outside of its bounds 0 to 50." }, 422),
      ),
    )
    const refused = await errorOf(client.simulate('modelA', 'panelA', { values: { dose: 900 } }))
    expect(refused.kind).toBe('http')
    expect(refused.reason).toBe(
      "The value 900 of the knob 'dose' is outside of its bounds 0 to 50.",
    )
    expect(refused.message).toBe(
      "The simulation endpoint refused the request: The value 900 of the knob 'dose' is outside of its bounds 0 to 50.",
    )
    serve(() => Promise.resolve(json({ detail: 'the simulation did not converge' }, 500)))
    const failed = await errorOf(client.simulate('modelA', 'panelA', {}))
    expect(failed.kind).toBe('http')
    expect(failed.reason).toBe('the simulation did not converge')
    expect(failureDetail(failed.kind, failed.reason)).toEqual({
      kind: 'http',
      message: 'The simulation endpoint refused the request: the simulation did not converge.',
      reason: 'the simulation did not converge',
    })
  })

  it('has no reason for a body without a detail, and none for another failure', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    serve(() => Promise.resolve(json({ message: 'no detail' }, 500)))
    expect((await errorOf(client.panel('modelA', 'panelA'))).reason).toBeNull()
    serve(() => Promise.resolve(new Response('not json', { status: 502 })))
    expect((await errorOf(client.panel('modelA', 'panelA'))).reason).toBeNull()
    serve(() => Promise.reject(new TypeError('Failed to fetch')))
    const unreachable = await errorOf(client.panel('modelA', 'panelA'))
    expect(unreachable.reason).toBeNull()
    expect(unreachable.message).toBe(FAILURE_MESSAGES.network)
  })

  it('shows a reason as one short plain line, never a stack', () => {
    expect(plainReason('  the knob   dose\n is unknown ')).toBe('the knob dose')
    // the message of a traceback of python and not its stack
    expect(
      plainReason(
        'Traceback (most recent call last):\n  File "x.py", line 1, in <module>\nValueError: bad dose',
      ),
    ).toBe('bad dose')
    // the class of an exception names the code and not what went wrong
    expect(plainReason('numpy.linalg.LinAlgError: singular matrix')).toBe('singular matrix')
    expect(plainReason('ValueError:')).toBe('ValueError:')
    expect(plainReason('The error: none')).toBe('The error: none')
    expect(plainReason('Traceback (most recent call last):')).toBeNull()
    // the errors of a request fastapi refuses as invalid
    expect(
      plainReason([
        { loc: ['body', 'values'], msg: 'Input should be a valid number', type: 'float' },
        { loc: ['body', 'draws'], msg: 'Input should be greater than 0', type: 'gt' },
      ]),
    ).toBe('Input should be a valid number; Input should be greater than 0')
    const long = plainReason('x'.repeat(500)) ?? ''
    expect(long).toHaveLength(REASON_LENGTH)
    expect(long.endsWith('\u2026')).toBe(true)
    for (const none of [undefined, null, 3, {}, '', '   ', []]) {
      expect(plainReason(none)).toBeNull()
    }
  })

  it('fails the refusal of a panel which declares no seed for the draws of its model as a seed', async () => {
    const client = new PanelClient(ENDPOINT, DEFAULT_TIMEOUT)
    // the refusal of the service and of the endpoint of sbmlsim-core of a model of many draws,
    // whose words of the seed come after the cut of the line a reader is shown
    const draws = Array.from({ length: 20 }, (_, index) => `k__${String(index)}`).join(', ')
    const panel =
      `The panel 'panelA' runs a model which draws ${draws} of distrib in its initial ` +
      'assignments, which every simulation draws from its seed: the panel declares no seed, give ' +
      'it one, `PanelSimulation(seed=...)` or the attribute `seed` of its `simulation`.'
    expect(panel.indexOf('declares no seed')).toBeGreaterThan(REASON_LENGTH)
    serve(() => Promise.resolve(json({ detail: panel }, 422)))
    const refused = await errorOf(client.simulate('modelA', 'panelA', {}))
    expect(refused.kind).toBe('seed')
    // the reason whole, which ends in its fix, for the author of the page
    expect(refused.reason).toBe(panel)
    expect(refused.reason?.endsWith('`seed` of its `simulation`.')).toBe(true)
    expect(refused.message).toBe(FAILURE_MESSAGES.seed)
    expect(failureDetail(refused.kind, refused.reason)).toEqual({
      kind: 'seed',
      message: FAILURE_MESSAGES.seed,
      reason: panel,
    })
    // the refusal of a live figure of the endpoint of sbmlsim-core, of the panel of its simulation
    const live =
      "The panel 'timecourse/task_decay' runs a model which draws k__0 of distrib in its initial " +
      'assignments, which every simulation draws from its seed: the panel declares no seed, give ' +
      'it one, `PanelSimulation(seed=...)` or the attribute `seed` of its `simulation`.'
    serve(() => Promise.resolve(json({ detail: live }, 422)))
    expect((await errorOf(client.simulate('modelA', 'panelA', {}))).kind).toBe('seed')
    // a refusal which speaks of a seed and of no draw stays one of http
    for (const other of [
      'The seed of the run is no integer of [0, 2^64).',
      'the panel declares no seed',
      'k of distrib is unknown',
    ]) {
      serve(() => Promise.resolve(json({ detail: other }, 422)))
      expect((await errorOf(client.simulate('modelA', 'panelA', {}))).kind).toBe('http')
    }
    expect(SEED_PATTERN.test(panel)).toBe(true)
  })

  it('ends the line of a reason with one mark', () => {
    expect(failureText('http', 'bad dose')).toBe(
      'The simulation endpoint refused the request: bad dose.',
    )
    expect(failureText('http', 'bad dose.')).toBe(
      'The simulation endpoint refused the request: bad dose.',
    )
    expect(failureText('http', null)).toBe(FAILURE_MESSAGES.http)
  })
})
