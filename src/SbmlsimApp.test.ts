// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { loadPlot } from 'sbmlsim-core/plot'
import { boxStats, histogram } from 'sbmlsim-core/summary'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { FAILURE_MESSAGES } from './client'
import type {
  AppDeclaration,
  AppPage,
  PanelAxis,
  PanelDeclaration,
  Provenance,
  SimulateRequest,
  SimulateResponse,
} from './contract'
import populationFixture from './fixtures/populationpanel.json'
import { APP_TAG, POPULATION_TAG, register } from './index'
import { version } from '../package.json'
import { FROZEN_RUNS } from './plot'
import { registerRenderer, resetRenderer } from './renderer'
import type { Plot } from './renderer'

// The shell runs in a dom, which is `happy-dom` for this file alone. Nothing
// here reaches the network: `fetch` is a stub which answers the routes of an
// app and of its panels, and every id below is a neutral one. The panels the
// shell places are the real elements, so a test sees what a page would.

/** The shell as a page uses it. */
interface AppElement extends HTMLElement {
  /** The root of its shadow tree. */
  shadowRoot: ShadowRoot
}

/** A panel which the shell placed. */
type PlacedPanel = HTMLElement

/** One request the shell and its panels made. */
interface Call {
  /** The url it asked for. */
  url: string
  /** The body of a POST, `null` for a GET. */
  body: SimulateRequest | null
}

/** The app as a test gives it, without what the service derives from the panels. */
type Given = Omit<AppDeclaration, 'shared' | 'heads' | 'variant'>

/** The app every test starts from: two pages, two variants and the texts of the footer. */
function app(more: Partial<AppDeclaration> = {}): Given {
  return {
    contract: 'app/1',
    title: 'Model A',
    subtitle: 'what model A is',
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
      {
        id: 'pageB',
        title: 'Page B',
        panels: ['panelB', 'panelC'],
        scenarios: [],
        size: 'regular',
        figure: false,
        shown: [],
      },
    ],
    variants: [
      { id: 'variantA', label: 'Variant A' },
      { id: 'variantB', label: 'Variant B' },
    ],
    citation: 'Author et al. (2026)',
    doi: '10.5281/zenodo.0000000',
    licenses: ['CC BY-SA 4.0', 'MIT'],
    figure: null,
    ...more,
  }
}

/** The declaration of a panel of the app: one range knob and one curve. */
function panelDeclaration(id: string): PanelDeclaration {
  return {
    contract: 'panel/2',
    panel: {
      id,
      title: `Title of ${id}`,
      subtitle: subtitlesOf[id] ?? '',
      x_label: 'time',
      y_label: '',
      y_min: null,
      y_max: null,
      x_max: null,
      pk: false,
    },
    axes: [
      {
        id: 'knobA',
        label: 'knob A',
        target: 'targetA',
        unit: 'mg',
        kind: 'range',
        min: 0,
        max: 1,
        steps: 3,
        choices: [],
        default: 1,
      },
    ],
    curves: (scalesOf[id] ?? ['linear']).map((scale, index) => ({
      id: index === 0 ? 'curveA' : `curve${String(index)}`,
      label: 'curve A',
      unit: 'uM',
      scale,
    })),
    data: [],
    simulation: {
      variant: null,
      end: 120,
      points: 2,
      x_unit: 'h',
      preinit: {},
      derived: {},
      uncertainty: null,
      dosing: [],
    },
    limits: { end: 10000, points: 2000, knobs: 8, grid: 64, curves: 16 },
    bands: [],
  }
}

/** A choice knob, which no grid covers unless a run asks for it. */
function choiceKnob(id: string): PanelAxis {
  return {
    id,
    label: `knob ${id}`,
    target: `target${id}`,
    unit: 'mg',
    kind: 'choice',
    min: null,
    max: null,
    steps: 5,
    choices: [
      { label: 'low', value: 12.5 },
      { label: 'high', value: 25 },
    ],
    default: 25,
  }
}

/** A range knob of its own id, which a run grids over by default. */
function rangeKnob(id: string): PanelAxis {
  const declared = panelDeclaration('panelA').axes[0]
  if (declared === undefined) {
    throw new Error('the declaration has no knob')
  }
  return { ...declared, id, label: `knob ${id}`, target: `target${id}` }
}

/** The answer of a run of a panel. */
function run(request: SimulateRequest): SimulateResponse {
  return {
    contract: 'panel/2',
    spec_hash: 'a'.repeat(64),
    x: [0, 1, 2],
    // the axis of the answer is the knob the request gridded over
    dims: [
      {
        id: Object.keys(request.grid ?? {})[0] ?? 'knobA',
        label: 'knob',
        unit: null,
        values: [0, 0.5, 1],
      },
    ],
    curves: { curveA: [0, 0.5, 1].map((one) => [0, one, 2 * one]) },
    units: { x: 'h', curveA: 'uM' },
    provenance: {
      model: 'modelA',
      panel: 'panelA',
      model_sha256: (request.variant === 'variantB' ? 'b' : 'c').repeat(64),
      variant: request.variant ?? null,
      engine: 'engineA',
      sbmlsim: '1.2.3',
      seconds: 0.05,
      created: '2026-11-12T22:41:35.090689+00:00',
    },
    status: { ok: true, points: 3, failed: [] },
  }
}

/**
 * Work the shared knobs of an app out of the knobs of its panels, as the
 * service does: the ids more than one panel of a page declares, in the order
 * the first panel which declares one lists them.
 */
function sharedOf(given: Given, variant: string | null = null): AppDeclaration['shared'] {
  return Object.fromEntries(
    given.pages.map((page) => {
      const first = new Map<string, PanelAxis>()
      const declaring = new Map<string, string[]>()
      for (const id of page.panels) {
        // a population panel owns its knobs, which no other part of a page shares
        if (kindsOf[id] === 'population' && !populationsShared) {
          continue
        }
        const own = variant === null ? undefined : variantKnobs[variant]?.[id]
        for (const knob of own ?? knobsOf[id] ?? panelDeclaration(id).axes) {
          if (!first.has(knob.id)) {
            first.set(knob.id, knob)
          }
          declaring.set(knob.id, [...(declaring.get(knob.id) ?? []), id])
        }
      }
      const shared = [...first.values()]
        .filter((knob) => (declaring.get(knob.id) ?? []).length > 1)
        .map((knob) => ({
          knob,
          panels: (declaring.get(knob.id) ?? []).map((id) => ({ id, title: `Title of ${id}` })),
        }))
      return [page.id, shared]
    }),
  )
}

/** Work the heads of the panels of an app out of their declarations, as the service does. */
function headsOf(given: Given): AppDeclaration['heads'] {
  return Object.fromEntries(
    given.pages.map((page) => [
      page.id,
      page.panels.map((id) => {
        const { title, subtitle } = panelDeclaration(id).panel
        const kind = kindsOf[id]
        const columns = columnsOf[id]
        return {
          id,
          title,
          subtitle,
          kind: kind ?? 'panel',
          ...(columns === undefined ? {} : { columns }),
        }
      }),
    ]),
  )
}

/** The renderer of sbmlsim-core, which a population panel measures its tick labels with. */
let realPlot: Plot

beforeAll(async () => {
  const path = fileURLToPath(import.meta.resolve('sbmlsim-core/runtime/plot.wasm'))
  realPlot = await loadPlot(new Uint8Array(readFileSync(path)))
})

/** The app the stub answers, `null` for a request which cannot reach it. */
let declared: Given | null = app()

/** The subtitle of a panel by its id, for a panel which declares one. */
let subtitlesOf: Record<string, string> = {}

/** The columns of plots the heads name a live figure with, by its id, where they name them. */
let columnsOf: Record<string, number> = {}

/** The kind the heads name a part by its id, for a map panel, a live figure or a population. */
let kindsOf: Record<string, 'panel' | 'map' | 'figure' | 'population'> = {}

/** The values of the scan of a population the stub refuses, with the detail of the refusal. */
let populationRefusing = new Map<number, string>()

/** Whether the stub names a population among the panels of a shared knob, which no service does. */
let populationsShared = false

/** The knobs of a panel by its id, for a panel which declares others than `knobA`. */
let knobsOf: Record<string, PanelAxis[]> = {}
/** The scales of the curves of the panels which declare other than one linear curve. */
let scalesOf: Record<string, ('linear' | 'log')[]> = {}

/** The app of a variant by its id, for one which differs from `declared`; `null` for one the app does not name. */
let variantApps: Record<string, Given | null> = {}

/** The knobs of a panel by its id in a variant, for a variant whose panels declare others. */
let variantKnobs: Record<string, Record<string, PanelAxis[]>> = {}

/** A gate the app of a variant waits for before it answers, `null` for one which answers at once. */
let appGate: Promise<void> | null = null

/** Whether the simulations hang until they are stopped, with the signals they were given. */
let hang: AbortSignal[] | null = null

/** The requests since the test started. */
let calls: Call[] = []

/** Build the answer of a route which carries a body. */
function json(body: unknown): Response {
  return { ok: true, status: 200, json: () => Promise.resolve(body) } as unknown as Response
}

/** Get the path of a request, without the query which names its variant. */
function pathOf(call: Call): string {
  return call.url.split('?')[0] ?? ''
}

/** The requests of the app, which the shell makes once per variant it is read in. */
function appCalls(): Call[] {
  return calls.filter((one) => (one.url.split('?')[0] ?? '').endsWith('/app'))
}

/** The bodies of the simulations of the panels. */
function simulations(): SimulateRequest[] {
  return calls.filter((one) => one.url.endsWith('/simulate')).map((one) => one.body ?? {})
}

/** Let the requests of the shell and of its panels settle. */
async function settled(): Promise<void> {
  for (let round = 0; round < 8; round += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/** Put the shell in the page and wait for it to read its app. */
async function shell(attributes: Record<string, string> = {}): Promise<AppElement> {
  const element = document.createElement(APP_TAG) as AppElement
  for (const [name, value] of Object.entries({
    endpoint: '/api-root',
    model: 'modelA',
    ...attributes,
  })) {
    element.setAttribute(name, value)
  }
  document.body.append(element)
  await settled()
  return element
}

/** Get one element of the shadow tree of the shell, which the test expects. */
function part(element: AppElement, selector: string): Element {
  const found = element.shadowRoot.querySelector(selector)
  if (found === null) {
    throw new Error(`the shell has no '${selector}'`)
  }
  return found
}

/** Get the first element under another one which matches a selector. */
function inside(element: Element, selector: string): Element {
  const found = element.querySelector(selector)
  if (found === null) {
    throw new Error(`the element has no '${selector}'`)
  }
  return found
}

/**
 * Get the versions which simulated what the shell shows, which the information view names: the
 * test opens it, which stops the panels, so it reads them last.
 */
async function versions(element: AppElement): Promise<string> {
  ;(part(element, '.information-tab') as HTMLButtonElement).click()
  await settled()
  return element.shadowRoot.querySelector('.information .simulated')?.textContent ?? ''
}

/** Get the line of the last run of the settings card, which a switch of the variant dims. */
function runLine(element: AppElement): Element {
  return part(element, '[part=settings-run]')
}

/** Get the panels the shell placed, by their `panel` attribute. */
function panels(element: AppElement): string[] {
  return [...element.shadowRoot.querySelectorAll('sbmlsim-panel')].map(
    (one) => one.getAttribute('panel') ?? '',
  )
}

/** Get the tabs of the navigation. */
function tabs(element: AppElement): HTMLButtonElement[] {
  return [...element.shadowRoot.querySelectorAll<HTMLButtonElement>('.nav .tab')]
}

/** The axis every panel last reported, by its id, from its `sbmlsim-scale`. */
const axes = new Map<string, boolean>()

/** Record the axis a panel reports, which is the probe of the scale a panel drew. */
function noteScale(event: Event): void {
  const detail = (event as CustomEvent<{ panel: string; log: boolean }>).detail
  axes.set(detail.panel, detail.log)
}

beforeEach(() => {
  axes.clear()
  document.addEventListener('sbmlsim-scale', noteScale)
  declared = app()
  knobsOf = {}
  scalesOf = {}
  variantApps = {}
  variantKnobs = {}
  appGate = null
  subtitlesOf = {}
  kindsOf = {}
  populationsShared = false
  populationRefusing = new Map()
  columnsOf = {}
  calls = []
  hang = null
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as SimulateRequest) : null
    calls.push({ url, body })
    if (declared === null) {
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    // a route is read in a variant with the query `variant`
    const [path = '', query = ''] = url.split('?')
    const variant = new URLSearchParams(query).get('variant')
    if (path.endsWith('/app')) {
      const given =
        variant !== null && Object.hasOwn(variantApps, variant)
          ? (variantApps[variant] ?? null)
          : declared
      const answer =
        given === null
          ? ({ ok: false, status: 422 } as unknown as Response)
          : json({
              ...given,
              shared: sharedOf(given, variant),
              heads: headsOf(given),
              // the variant the app answers: the one asked for, else the
              // default variant, the first of the stub
              variant: variant ?? given.variants[0]?.id ?? 'variantA',
            })
      const gate = variant === null ? null : appGate
      return gate === null ? Promise.resolve(answer) : gate.then(() => answer)
    }
    // a population panel: the declaration and the answers of the fixture of the service
    if (path.includes('/populations/')) {
      const answers = populationFixture.answers as { scan: number }[]
      const scan = (body as { scan?: number } | null)?.scan
      if (path.endsWith('/simulate') && scan !== undefined && populationRefusing.has(scan)) {
        return Promise.resolve({
          ok: false,
          status: 422,
          json: () => Promise.resolve({ detail: populationRefusing.get(scan) }),
        } as unknown as Response)
      }
      return Promise.resolve(
        json(
          path.endsWith('/simulate')
            ? (answers.find((one) => one.scan === (body as { scan?: number } | null)?.scan) ??
                answers[0])
            : populationFixture.declaration,
        ),
      )
    }
    if (path.endsWith('/simulate')) {
      if (hang !== null && init?.signal) {
        hang.push(init.signal)
        return new Promise<never>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('stopped', 'AbortError'))
          })
        })
      }
      return Promise.resolve(json(run(body ?? {})))
    }
    const id = path.split('/panels/')[1] ?? 'panelA'
    const declaredKnobs =
      (variant === null ? undefined : variantKnobs[variant]?.[id]) ?? knobsOf[id]
    const answer = panelDeclaration(id)
    return Promise.resolve(
      json(declaredKnobs === undefined ? answer : { ...answer, axes: declaredKnobs }),
    )
  })
  class Observing {
    observe(): void {
      // nothing is measured in this dom
    }
    unobserve(): void {
      // nothing is measured, so nothing has to stop
    }
    disconnect(): void {
      // nothing is measured, so nothing has to stop
    }
  }
  vi.stubGlobal('ResizeObserver', Observing)
})

afterEach(() => {
  document.removeEventListener('sbmlsim-scale', noteScale)
  vi.useRealTimers()
  document.body.innerHTML = ''
  resetRenderer()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the shell of an app', () => {
  it('is registered once under its tag', () => {
    expect(customElements.get(APP_TAG)).toBeDefined()
    expect(register()).toBe(false)
  })

  it('renders a nav entry per page and the panels of the current page', async () => {
    const element = await shell()
    expect(tabs(element).map((one) => one.textContent.trim())).toEqual([
      'Page A',
      'Page B',
      'Information',
    ])
    expect(tabs(element)[0]?.getAttribute('aria-current')).toBe('page')
    expect(tabs(element)[1]?.hasAttribute('aria-current')).toBe(false)
    expect(panels(element)).toEqual(['panelA'])
    expect(part(element, '.title').textContent.trim()).toBe('Model A')
    expect(part(element, '.title').tagName).toBe('H1')
    // the panels sit one level below the title of the app and start themselves
    const placed = part(element, 'sbmlsim-panel')
    expect(placed.getAttribute('heading-level')).toBe('2')
    expect(placed.hasAttribute('auto')).toBe(true)
    expect(appCalls()).toHaveLength(1)
  })

  it('opens on the page the attribute names and on the first page for an unknown one', async () => {
    expect(panels(await shell({ page: 'pageB' }))).toEqual(['panelB', 'panelC'])
    document.body.innerHTML = ''
    expect(panels(await shell({ page: 'nowhere' }))).toEqual(['panelA'])
  })

  it('switches the page without reading the declaration again and freezes what it leaves', async () => {
    // the panel of the first page is waiting for its simulation when it is left
    hang = []
    const element = await shell()
    const left = part(element, 'sbmlsim-panel') as PlacedPanel
    const connectedAtStop: boolean[] = []
    hang[0]?.addEventListener('abort', () => connectedAtStop.push(left.isConnected))
    hang = null
    tabs(element)[1]?.click()
    await settled()
    expect(panels(element)).toEqual(['panelB', 'panelC'])
    expect(tabs(element)[1]?.getAttribute('aria-current')).toBe('page')
    expect(element.getAttribute('page')).toBe('pageB')
    // its work was stopped by `freeze()` while it was still in the page, and
    // not only by its removal, which stops it after it left
    expect(connectedAtStop).toEqual([true])
    expect(left.isConnected).toBe(false)
    expect(appCalls()).toHaveLength(1)
    // the new panels asked for themselves
    expect(calls.some((one) => pathOf(one).endsWith('/panels/panelB'))).toBe(true)
    expect(calls.some((one) => pathOf(one).endsWith('/panels/panelC'))).toBe(true)
  })

  it('passes the chosen variant to every panel of the page', async () => {
    const element = await shell({ page: 'pageB' })
    expect(simulations().map((one) => one.variant)).toEqual(['variantA', 'variantA'])
    const read = calls.filter((one) => pathOf(one).endsWith('/panels/panelB')).length
    const select = part(element, '.variant-select') as HTMLSelectElement
    expect([...select.options].map((one) => one.value)).toEqual(['variantA', 'variantB'])
    select.value = 'variantB'
    select.dispatchEvent(new Event('change'))
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    const after = simulations().slice(2)
    expect(after.map((one) => one.variant)).toEqual(['variantB', 'variantB'])
    // the app and the declarations are read again in the variant, which they may differ by
    expect(appCalls().map((one) => one.url.split('?')[1])).toEqual([undefined, 'variant=variantB'])
    expect(
      calls
        .filter((one) => pathOf(one).endsWith('/panels/panelB'))
        .slice(read)
        .map((one) => one.url.split('?')[1]),
    ).toEqual(['variant=variantB'])
    // and the choice stays while the page changes
    tabs(element)[0]?.click()
    await settled()
    expect(simulations().at(-1)?.variant).toBe('variantB')
  })

  it('has no switcher for an app of one variant or none, and a tab row of the page and the information for one page', async () => {
    declared = app({ variants: [{ id: 'variantA', label: 'Variant A' }] })
    const one = await shell()
    expect(one.shadowRoot.querySelector('.variant')).toBeNull()
    expect(simulations().map((body) => body.variant)).toEqual([undefined])
    document.body.innerHTML = ''
    declared = app({
      variants: [],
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
    })
    const none = await shell()
    expect(none.shadowRoot.querySelector('.variant')).toBeNull()
    expect(tabs(none).map((tab) => tab.textContent.trim())).toEqual(['Page A', 'Information'])
    expect(panels(none)).toEqual(['panelA'])
  })

  it('shows the citation, the DOI and the licenses, and the versions which simulated in the information', async () => {
    const element = await shell()
    const footer = part(element, '.footer')
    expect(footer.textContent).toContain('Author et al. (2026)')
    expect(footer.textContent).toContain('CC BY-SA 4.0, MIT')
    const link = part(element, '.footer a')
    expect(link.getAttribute('href')).toBe('https://doi.org/10.5281/zenodo.0000000')
    expect(link.textContent).toBe('10.5281/zenodo.0000000')
    // the footer does not repeat the versions, which the run lines and the page around the app
    // name, so it does not grow under the citation with the first run (#38)
    expect(footer.textContent).not.toContain('sbmlsim 1.2.3')
    expect(footer.querySelector('.simulated')).toBeNull()
    const simulated = await versions(element)
    expect(simulated).toContain('sbmlsim 1.2.3')
    expect(simulated).toContain('engineA')
    expect(simulated).toContain('model cccccccc')
  })

  it('breaks the url of a citation and the DOI only after a slash or a dot, never inside a number (#62)', async () => {
    declared = app({
      citation: 'Author (2026). Model. Zenodo. https://doi.org/10.5281/zenodo.15427418.',
      doi: '10.5281/zenodo.15427418',
    })
    const element = await shell()
    /** The segments of every url of a part, the text between two of its break opportunities. */
    const segments = (selector: string): string[][] =>
      [...element.shadowRoot.querySelectorAll(`${selector} .url`)].map((url) => {
        const cut: string[] = []
        let segment = ''
        for (const node of url.childNodes) {
          if (node.nodeName === 'WBR') {
            cut.push(segment)
            segment = ''
          } else if (node.nodeType === Node.TEXT_NODE) {
            segment += node.textContent ?? ''
          }
        }
        return [...cut, segment]
      })
    const cut = ['https://doi.org/', '10.5281/', 'zenodo.', '15427418']
    const doi = ['10.5281/', 'zenodo.', '15427418']
    expect(segments('.footer .citation')).toEqual([cut])
    expect(segments('.footer .facts')).toEqual([doi])
    // the text reads as it is declared, the full stop after the url included
    expect(part(element, '.footer .citation').textContent).toBe(
      'Author (2026). Model. Zenodo. https://doi.org/10.5281/zenodo.15427418.',
    )
    expect(part(element, '.footer a').textContent).toBe('10.5281/zenodo.15427418')
    expect(part(element, '.footer a').getAttribute('aria-label')).toBe('10.5281/zenodo.15427418')
    // a url breaks inside a segment only where the segment alone is longer than the line
    expect(getComputedStyle(part(element, '.footer .url')).overflowWrap).toBe('break-word')
    expect(getComputedStyle(part(element, '.footer .citation')).overflowWrap).toBe('break-word')
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    expect(segments('.information .citation')).toEqual([cut])
    expect(segments('.information-facts')).toEqual([doi])
  })

  it('keeps the name of every license whole, its hyphen included, and its scope as text', async () => {
    declared = app({ licenses: ['Source Code: MIT', 'Models: CC BY-SA 4.0'] })
    const element = await shell()
    /** The names of the licenses of a part and the words of each, which never break inside. */
    const names = (selector: string): string[][] =>
      [...element.shadowRoot.querySelectorAll(`${selector} .license`)].map((one) =>
        [...one.querySelectorAll('.word')].map((word) => word.textContent),
      )
    expect(names('.footer .facts')).toEqual([['MIT'], ['CC', 'BY-SA', '4.0']])
    expect(part(element, '.footer .facts').textContent).toContain(
      'Source Code: MIT, Models: CC BY-SA 4.0',
    )
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    expect(names('.information-facts')).toEqual([['MIT'], ['CC', 'BY-SA', '4.0']])
    expect(
      [...element.shadowRoot.querySelectorAll('[part="information-licenses"] dd')].map((one) =>
        one.textContent.trim(),
      ),
    ).toEqual(['Source Code: MIT', 'Models: CC BY-SA 4.0'])
  })

  it('draws every tab title as one line which breaks nowhere, a hyphen included (#63)', async () => {
    const [page] = app().pages
    if (page === undefined) {
      throw new Error('the app of the tests has no page')
    }
    declared = app({
      pages: [
        { ...page, id: 'pageA', title: 'Renal impairment' },
        { ...page, id: 'pageB', title: 'Whole-body model', panels: ['panelB', 'panelC'] },
      ],
    })
    const element = await shell()
    expect(tabs(element).map((tab) => tab.textContent.trim())).toEqual([
      'Renal impairment',
      'Whole-body model',
      'Information',
    ])
    // the title is the one text of its tab, which is named by it, and no line breaks it
    for (const tab of tabs(element)) {
      expect(tab.children).toHaveLength(0)
      expect(tab.getAttribute('aria-label')).toBeNull()
      expect(getComputedStyle(tab).whiteSpace).toBe('nowrap')
    }
    expect(part(element, '.nav').classList.contains('wrap')).toBe(false)
  })

  it('takes a DOI written as a url and links nothing for a script', async () => {
    declared = app({ doi: 'https://doi.org/10.1000/xyz 1' })
    const element = await shell()
    expect(part(element, '.footer a').getAttribute('href')).toBe('https://doi.org/10.1000/xyz%201')
    document.body.innerHTML = ''
    declared = app({ doi: 'javascript:alert(1)' })
    const hostile = await shell()
    expect(part(hostile, '.footer a').getAttribute('href')).toMatch(/^https:\/\/doi\.org\//)
  })

  it('shows a readable error and no empty frame when the endpoint is unreachable', async () => {
    declared = null
    const heard: unknown[] = []
    document.addEventListener('sbmlsim-error', (event) => heard.push((event as CustomEvent).detail))
    const element = await shell({ endpoint: 'https://models.example.org' })
    expect(part(element, '[role=alert]').textContent).toBe(FAILURE_MESSAGES.network)
    for (const gone of ['.head', '.bar', '.nav', '.grid', '.footer', 'sbmlsim-panel']) {
      expect(element.shadowRoot.querySelector(gone)).toBeNull()
    }
    expect(element.shadowRoot.textContent).not.toContain('example.org')
    expect(heard).toEqual([{ kind: 'network', message: FAILURE_MESSAGES.network, reason: null }])
  })

  it('shows the error of a model without an app in the voice of the panel', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: false, status: 404 } as Response))
    const element = await shell()
    expect(part(element, '[role=alert]').textContent).toBe(FAILURE_MESSAGES.http)
    expect(element.shadowRoot.querySelector('.grid')).toBeNull()
  })

  it('lays its panels out in as many columns as fit 480px and collapses an empty track', async () => {
    const element = await shell()
    const style = [...element.shadowRoot.querySelectorAll('style')]
      .map((one) => one.textContent)
      .join('\n')
    // one column below about 976px of the width of the shell, two above, and a
    // lone panel takes the row, which `auto-fit` is for and `auto-fill` is not
    const grid = /\n\.grid \{[^}]*\}/.exec(style)?.[0] ?? ''
    expect(grid).toMatch(/repeat\(auto-fit,\s*minmax\(min\(100%,\s*480px\),\s*1fr\)\)/)
    expect(grid).not.toMatch(/auto-fill/)
  })

  it('lays itself out in px and never in rem, which the root font of a host changes', async () => {
    const element = await shell()
    const style = [...element.shadowRoot.querySelectorAll('style')]
      .map((one) => one.textContent)
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(style).not.toMatch(/\d\s*rem\b/)
  })

  it('reserves the head of every card with the heads of the app, laid out and never shown', async () => {
    subtitlesOf = { panelC: 'what panel C answers' }
    const element = await shell({ page: 'pageB' })
    const reserves = [...element.shadowRoot.querySelectorAll('.cell')].map((cell) => {
      const reserve = cell.querySelector(':scope > .reserve')
      return {
        hidden: reserve?.getAttribute('aria-hidden'),
        title: reserve?.querySelector('.reserve-title')?.textContent.trim() ?? null,
        subtitle: reserve?.querySelector('.reserve-subtitle')?.textContent.trim() ?? null,
      }
    })
    // the texts the panels will draw in their heads, a subtitle only where one is declared
    expect(reserves).toEqual([
      { hidden: 'true', title: 'Title of panelB', subtitle: null },
      { hidden: 'true', title: 'Title of panelC', subtitle: 'what panel C answers' },
    ])
    const style = [...element.shadowRoot.querySelectorAll('style')]
      .map((one) => one.textContent)
      .join('\n')
    expect(style).toMatch(/\.cell > \.reserve \{[^}]*visibility: hidden/)
  })

  it('reserves no head for a panel which declares neither a title nor a subtitle', async () => {
    declared = app({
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
    })
    const element = await shell()
    expect(element.shadowRoot.querySelector('.reserve-head')).not.toBeNull()
    // the stub derives the heads from the declarations; an empty head is none
    const answered = {
      ...declared,
      shared: {},
      heads: { pageA: [{ id: 'panelA', title: '', subtitle: '', kind: 'panel' }] },
      variant: 'variantA',
    }
    vi.stubGlobal('fetch', (url: string) =>
      url.endsWith('/app')
        ? Promise.resolve(json(answered))
        : Promise.reject(new TypeError('Failed to fetch')),
    )
    element.remove()
    const empty = await shell()
    expect(empty.shadowRoot.querySelector('.reserve')).not.toBeNull()
    expect(empty.shadowRoot.querySelector('.reserve-head')).toBeNull()
  })

  it('paints its own surface and declares the scheme of its controls', async () => {
    const element = await shell()
    const style = [...element.shadowRoot.querySelectorAll('style')]
      .map((one) => one.textContent)
      .join('\n')
    expect(style).toMatch(/:host\s*{[^}]*background:\s*var\(--_bg\)/)
    // the scheme is the one the page declares, or the one `theme` names
    expect(style).not.toMatch(/:host\s*{[^}]*color-scheme/)
    expect(style).not.toContain('prefers-color-scheme')
    expect(style).toMatch(/:host\(\[theme='dark'\]\)\s*{[^}]*color-scheme:\s*dark/)
    // a panel of the app sits on its card, which is its surface
    expect(style).toMatch(/\.cell > ::part\(panel\)\s*{[^}]*background:\s*transparent/)
  })

  it('has no landmark of its own, a named region for the grid and a live region', async () => {
    const element = await shell()
    expect(element.shadowRoot.querySelector('main')).toBeNull()
    expect(part(element, '.grid').getAttribute('aria-label')).toBe('Page A')
    const live = part(element, '.live')
    expect(live.getAttribute('aria-live')).toBe('polite')
    expect(live.textContent).toBe('')
    tabs(element)[1]?.click()
    await settled()
    expect(live.textContent).toBe('Showing Page B')
    expect(part(element, '.grid').getAttribute('aria-label')).toBe('Page B')
  })

  it('tells the page which page a reader switched to, once per switch', async () => {
    const element = await shell()
    const heard: unknown[] = []
    element.addEventListener('sbmlsim-page', (event) => heard.push((event as CustomEvent).detail))
    tabs(element)[1]?.click()
    await settled()
    tabs(element)[1]?.click()
    await settled()
    tabs(element)[0]?.click()
    await settled()
    expect(heard).toEqual([{ page: 'pageB' }, { page: 'pageA' }])
  })

  describe('with the page in the address', () => {
    afterEach(() => {
      window.history.replaceState(null, '', '/')
    })

    it('opens on the page the query names, which wins over the attribute', async () => {
      window.history.replaceState(null, '', '/model_app.html?page=pageB')
      const element = await shell({ address: '' })
      expect(panels(element)).toEqual(['panelB', 'panelC'])
      expect(element.getAttribute('page')).toBe('pageB')
      document.body.innerHTML = ''
      expect(panels(await shell({ address: '', page: 'pageA' }))).toEqual(['panelB', 'panelC'])
      document.body.innerHTML = ''
      window.history.replaceState(null, '', '/model_app.html?page=information')
      expect(
        tabs(await shell({ address: '' }))
          .at(-1)
          ?.getAttribute('aria-current'),
      ).toBe('page')
    })

    it('opens on the first page for an unknown id and at the attribute for none', async () => {
      window.history.replaceState(null, '', '/model_app.html?page=nowhere')
      expect(panels(await shell({ address: '' }))).toEqual(['panelA'])
      document.body.innerHTML = ''
      window.history.replaceState(null, '', '/model_app.html')
      expect(panels(await shell({ address: '', page: 'pageB' }))).toEqual(['panelB', 'panelC'])
      // the address changes with the page and not before: the page an app opens at is its own
      expect(window.location.search).toBe('')
    })

    it('keeps the page a reader switches to in the address, without an entry of the history', async () => {
      window.history.replaceState(null, '', '/model_app.html?theme=dark#top')
      const element = await shell({ address: '' })
      const entries = window.history.length
      expect(window.location.search).toBe('?theme=dark')
      tabs(element)[1]?.click()
      await settled()
      expect(window.location.search).toBe('?theme=dark&page=pageB')
      expect(window.location.hash).toBe('#top')
      tabs(element).at(-1)?.click()
      await settled()
      expect(window.location.search).toBe('?theme=dark&page=information')
      tabs(element)[0]?.click()
      await settled()
      expect(window.location.search).toBe('?theme=dark&page=pageA')
      expect(window.history.length).toBe(entries)
    })

    it('reads and writes no address without the attribute', async () => {
      window.history.replaceState(null, '', '/model_app.html?page=pageB')
      const element = await shell()
      expect(panels(element)).toEqual(['panelA'])
      tabs(element)[1]?.click()
      await settled()
      tabs(element)[0]?.click()
      await settled()
      expect(window.location.search).toBe('?page=pageB')
    })
  })

  it('keeps one answer per panel for the versions however many simulations ran', async () => {
    const element = await shell()
    const panel = part(element, 'sbmlsim-panel')
    const answer = (sha: string): CustomEvent =>
      new CustomEvent('sbmlsim-result', {
        detail: { provenance: { ...run({}).provenance, panel: 'panelA', model_sha256: sha } },
        bubbles: true,
        composed: true,
      })
    for (let move = 0; move < 50; move += 1) {
      panel.dispatchEvent(answer('d'.repeat(64)))
    }
    panel.dispatchEvent(answer('e'.repeat(64)))
    await settled()
    // the latest answer of the panel is what the information names, and the first ones are gone
    const text = await versions(element)
    expect(text).toContain('model eeeeeeee')
    expect(text).not.toContain('dddddddd')
    expect(text).not.toContain('cccccccc')
  })

  it('names no model of an answer which simulated none, a live figure of study data alone', async () => {
    const element = await shell()
    // a live figure without simulations answers with an empty `model_sha256`, the endpoint of
    // the service and the inline endpoint alike, since no SBML ran
    part(element, '.grid').dispatchEvent(
      new CustomEvent('sbmlsim-result', {
        detail: { provenance: { ...run({}).provenance, panel: 'dataOnly', model_sha256: '' } },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    const text = await versions(element)
    expect(text.trim()).toMatch(/model cccccccc$/)
  })

  it('names no model at all when no answer simulated one', async () => {
    const element = await shell()
    const empty = (panel: string): CustomEvent =>
      new CustomEvent('sbmlsim-result', {
        detail: { provenance: { ...run({}).provenance, panel, model_sha256: '' } },
        bubbles: true,
        composed: true,
      })
    const panels = [...element.shadowRoot.querySelectorAll('sbmlsim-panel')]
    expect(panels.length).toBeGreaterThan(0)
    for (const one of panels) {
      one.dispatchEvent(empty(one.getAttribute('panel') ?? ''))
    }
    await settled()
    const text = await versions(element)
    expect(text).toContain('sbmlsim 1.2.3')
    expect(text).not.toContain('model')
  })

  it('places the panels under the tag register was called with', async () => {
    try {
      expect(register('x-panel', 'x-app')).toBe(true)
      const element = document.createElement('x-app') as AppElement
      element.setAttribute('endpoint', '/api-root')
      element.setAttribute('model', 'modelA')
      document.body.append(element)
      await settled()
      expect([...element.shadowRoot.querySelectorAll('x-panel')]).toHaveLength(1)
      expect(element.shadowRoot.querySelector('sbmlsim-panel')).toBeNull()
      expect(element.shadowRoot.querySelector('x-panel')?.getAttribute('heading-level')).toBe('2')
    } finally {
      // the default call puts the shells back on the default panel tag
      register()
    }
    expect(panels(await shell())).toEqual(['panelA'])
  })

  it('keeps the tag it was built with when the elements are registered again', async () => {
    const before = await shell()
    try {
      expect(register('y-panel', 'y-app')).toBe(true)
      // a page change rebuilds the grid, which is when a tag read on every
      // render rather than once would change under the shell
      tabs(before)[1]?.click()
      await settled()
      expect(before.shadowRoot.querySelector('y-panel')).toBeNull()
      expect(panels(before)).toEqual(['panelB', 'panelC'])
    } finally {
      register()
    }
  })

  it('declares no colour of its own, only the tokens of the design', async () => {
    const element = await shell()
    const style = [...element.shadowRoot.querySelectorAll('style')]
      .map((one) => one.textContent)
      .join('\n')
    expect(style).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    // the stylesheet of the shell itself is the last one, after the tokens
    const own = element.shadowRoot.querySelectorAll('style')
    expect((own[own.length - 1]?.textContent ?? '').replace(/\/\*[^]*?\*\//g, '')).not.toMatch(
      /rgb\(|hsl\(|--sbmlsim-/,
    )
  })
})

describe('the knobs the panels of a page share', () => {
  /** Get the shadow root of a panel the shell placed. */
  function inside(panel: Element): ShadowRoot {
    if (panel.shadowRoot === null) {
      throw new Error('the panel has no shadow root')
    }
    return panel.shadowRoot
  }

  /** Get a panel the shell placed by its id. */
  function placed(element: AppElement, id: string): Element {
    return part(element, `sbmlsim-panel[panel="${id}"]`)
  }

  /** Get the ids of the knobs a panel draws a control of. */
  function panelKnobs(element: AppElement, id: string): string[] {
    return [...inside(placed(element, id)).querySelectorAll('.knob select, .knob input')].map(
      (one) => one.id,
    )
  }

  /** Get the ids of the knobs the shell draws a control of. */
  function shellKnobs(element: AppElement): string[] {
    return [...element.shadowRoot.querySelectorAll('.knobs .knob select, .knobs .knob input')].map(
      (one) => one.id,
    )
  }

  /** The simulations one panel asked for. */
  function simulationsOf(id: string): SimulateRequest[] {
    return calls
      .filter((one) => one.url.endsWith(`/panels/${id}/simulate`))
      .map((one) => one.body ?? {})
  }

  it('draws one control of a knob two panels of the page declare, and none in the panels', async () => {
    const element = await shell({ page: 'pageB' })
    expect(shellKnobs(element)).toEqual(['knob-knobA'])
    expect(panelKnobs(element, 'panelB')).toEqual([])
    expect(panelKnobs(element, 'panelC')).toEqual([])
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobA":1}')
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobA":1}')
    // the control is the one the panel draws, with its label, its unit and its value
    expect(part(element, '.knobs .knob-label').textContent.trim()).toBe('knob A [mg]')
    expect(part(element, '.knobs .knob-value').textContent.trim()).toBe('1')
    const slider = part(element, '#knob-knobA') as HTMLInputElement
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['0', '1', 'any', '1'])
    // the page of one panel keeps its knob in its panel
    tabs(element)[0]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('.knobs')).toBeNull()
    expect(panelKnobs(element, 'panelA')).toEqual(['knob-knobA'])
    expect(placed(element, 'panelA').hasAttribute('values')).toBe(false)
  })

  it('draws the select of the stops of a shared range knob, which moves every panel', async () => {
    const stopped = {
      ...rangeKnob('knobA'),
      choices: [
        { label: 'full', value: 1 },
        { label: 'half', value: 0.5 },
      ],
    }
    knobsOf = { panelB: [stopped], panelC: [stopped] }
    const element = await shell({ page: 'pageB' })
    // the control a panel draws: one label, the select of the stops and the slider
    expect(shellKnobs(element)).toEqual(['knob-knobA-stops', 'knob-knobA'])
    expect(element.shadowRoot.querySelectorAll('.knobs label')).toHaveLength(1)
    const stops = part(element, '#knob-knobA-stops') as HTMLSelectElement
    expect(stops.value).toBe('1')
    stops.value = '0.5'
    stops.dispatchEvent(new Event('change'))
    await settled()
    expect((part(element, '#knob-knobA') as HTMLInputElement).value).toBe('0.5')
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobA":0.5}')
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobA":0.5}')
    const slider = part(element, '#knob-knobA') as HTMLInputElement
    slider.value = '0.7'
    slider.dispatchEvent(new Event('input'))
    await settled()
    expect(stops.value).toBe('custom')
  })

  it('moves every panel which declares the knob to one value', async () => {
    knobsOf = {
      panelB: [rangeKnob('knobB'), choiceKnob('knobS')],
      panelC: [choiceKnob('knobS'), rangeKnob('knobC')],
    }
    const element = await shell({ page: 'pageB' })
    expect(shellKnobs(element)).toEqual(['knob-knobS'])
    const select = part(element, '#knob-knobS') as HTMLSelectElement
    select.value = '12.5'
    select.dispatchEvent(new Event('change'))
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobS":12.5}')
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobS":12.5}')
    // neither panel grids over the shared knob, so each runs once over it, and
    // what each drew is the state the one control is at
    expect(simulationsOf('panelB')).toEqual([
      { values: { knobS: 25 }, grid: { knobB: 3 }, variant: 'variantA' },
      { values: { knobB: 1 }, grid: { knobS: 2 }, variant: 'variantA' },
    ])
    expect(simulationsOf('panelC')).toEqual([
      { values: { knobS: 25 }, grid: { knobC: 3 }, variant: 'variantA' },
      { values: { knobC: 1 }, grid: { knobS: 2 }, variant: 'variantA' },
    ])
    expect(panelKnobs(element, 'panelB')).toEqual(['knob-knobB'])
    expect(panelKnobs(element, 'panelC')).toEqual(['knob-knobC'])
  })

  it('leaves a panel which declares no shared knob alone when one moves', async () => {
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelB', 'panelC', 'panelD'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
    })
    knobsOf = {
      panelB: [rangeKnob('knobB'), choiceKnob('knobS')],
      panelC: [rangeKnob('knobC'), choiceKnob('knobS')],
      panelD: [rangeKnob('knobD'), choiceKnob('knobT')],
    }
    const element = await shell()
    expect(shellKnobs(element)).toEqual(['knob-knobS'])
    expect(placed(element, 'panelD').hasAttribute('values')).toBe(false)
    expect(panelKnobs(element, 'panelD')).toEqual(['knob-knobD', 'knob-knobT'])
    const select = part(element, '#knob-knobS') as HTMLSelectElement
    select.value = '12.5'
    select.dispatchEvent(new Event('change'))
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(simulationsOf('panelB')).toHaveLength(2)
    expect(simulationsOf('panelD')).toHaveLength(1)
    expect(placed(element, 'panelD').hasAttribute('values')).toBe(false)
  })

  it('lists the shared knobs in the order the first panel which declares one lists them', async () => {
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelB', 'panelC', 'panelD'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
    })
    knobsOf = {
      panelB: [choiceKnob('knobT'), choiceKnob('knobOwn')],
      panelC: [choiceKnob('knobS'), choiceKnob('knobT')],
      panelD: [choiceKnob('knobS')],
    }
    const element = await shell()
    expect(shellKnobs(element)).toEqual(['knob-knobT', 'knob-knobS'])
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobT":25}')
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobT":25,"knobS":25}')
    expect(placed(element, 'panelD').getAttribute('values')).toBe('{"knobS":25}')
    expect(panelKnobs(element, 'panelB')).toEqual(['knob-knobOwn'])
  })

  it('starts the shared knobs at their defaults when the page is shown again', async () => {
    const element = await shell({ page: 'pageB' })
    const slider = part(element, '#knob-knobA') as HTMLInputElement
    slider.value = '0.5'
    slider.dispatchEvent(new Event('input'))
    await settled()
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobA":0.5}')
    tabs(element)[0]?.click()
    await settled()
    tabs(element)[1]?.click()
    await settled()
    expect((part(element, '#knob-knobA') as HTMLInputElement).value).toBe('1')
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobA":1}')
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobA":1}')
    // the shell reads no declaration of a panel, the panel reads its own on every visit
    expect(calls.filter((one) => pathOf(one).endsWith('/panels/panelB'))).toHaveLength(2)
  })

  it('reads which knobs a page shares from the app and no declaration of a panel', async () => {
    const element = await shell({ page: 'pageB' })
    expect(shellKnobs(element)).toEqual(['knob-knobA'])
    // the only request of the shell is the app; each panel reads itself once
    expect(calls.filter((one) => pathOf(one).endsWith('/panels/panelB'))).toHaveLength(1)
    expect(calls.filter((one) => pathOf(one).endsWith('/panels/panelC'))).toHaveLength(1)
    expect(calls.filter((one) => !one.url.includes('/panels/')).map((one) => one.url)).toEqual([
      '/api-root/api/models/modelA/app',
    ])
  })

  it('draws every panel at the state of the shared controls whatever knob it grids over', async () => {
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelB', 'panelC', 'panelD'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
    })
    // panelB and panelD grid over their range knob, panelC over the choice
    knobsOf = {
      panelB: [rangeKnob('knobR'), choiceKnob('knobS')],
      panelC: [choiceKnob('knobS'), choiceKnob('knobT')],
      panelD: [rangeKnob('knobR'), choiceKnob('knobS'), choiceKnob('knobT')],
    }
    const element = await shell()
    vi.useFakeTimers()
    expect(shellKnobs(element)).toEqual(['knob-knobR', 'knob-knobS', 'knob-knobT'])
    const select = (id: string): HTMLSelectElement =>
      part(element, `#knob-${id}`) as HTMLSelectElement
    const slider = part(element, '#knob-knobR') as HTMLInputElement
    const moves: [HTMLInputElement | HTMLSelectElement, string, string][] = [
      [select('knobS'), '12.5', 'change'],
      [slider, '0.4', 'input'],
      [slider, '0.3', 'input'],
      [select('knobT'), '12.5', 'change'],
      [slider, '0.3', 'change'],
      [select('knobS'), '25', 'change'],
      [select('knobT'), '25', 'change'],
      [select('knobS'), '12.5', 'change'],
    ]
    for (const [control, value, kind] of moves) {
      control.value = value
      control.dispatchEvent(new Event(kind))
      await vi.advanceTimersByTimeAsync(30)
    }
    await vi.advanceTimersByTimeAsync(500)
    const state = { knobR: 0.3, knobS: 12.5, knobT: 25 }
    for (const id of ['panelB', 'panelC', 'panelD']) {
      const declares = (knobsOf[id] ?? []).map((one) => one.id)
      const given = JSON.parse(placed(element, id).getAttribute('values') ?? '{}') as Record<
        string,
        number
      >
      expect(given, id).toEqual(
        Object.fromEntries(declares.map((knob) => [knob, state[knob as keyof typeof state]])),
      )
      // the last run of the panel is at the state of the controls: a knob it
      // grids over is read out of its answer, every other one was sent
      const last = simulationsOf(id).at(-1) ?? {}
      for (const knob of declares) {
        const sent = last.values?.[knob]
        const gridded = last.grid?.[knob] !== undefined
        expect(gridded || sent === state[knob as keyof typeof state], `${id} ${knob}`).toBe(true)
      }
      expect(inside(placed(element, id)).querySelector('.error'), id).toBeNull()
    }
  })

  it('resets the shared knobs of the page, and only where they moved', async () => {
    const element = await shell({ page: 'pageB' })
    // the one Reset of the page is the card's, which has nothing to do at the defaults, as the
    // own Reset of a panel there
    const button = part(element, '.settings button.reset') as HTMLButtonElement
    expect(element.shadowRoot.querySelectorAll('.knobs .reset')).toHaveLength(0)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    const slider = part(element, '#knob-knobA') as HTMLInputElement
    slider.value = '0.5'
    slider.dispatchEvent(new Event('input'))
    await settled()
    expect(button.getAttribute('aria-disabled')).toBeNull()
    button.click()
    await settled()
    expect((part(element, '#knob-knobA') as HTMLInputElement).value).toBe('1')
    expect(placed(element, 'panelB').getAttribute('values')).toBe('{"knobA":1}')
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobA":1}')
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  it('tells a screen reader which panels a shared control sets', async () => {
    const element = await shell({ page: 'pageB' })
    const slider = part(element, '#knob-knobA')
    const described = slider.getAttribute('aria-describedby') ?? ''
    const description = part(element, `#${described}`)
    expect(description.textContent.trim()).toBe('Sets Title of panelB, Title of panelC')
    // hidden, so the text is heard once as the description of its control and not
    // again in the reading order of the page
    expect(description.hasAttribute('hidden')).toBe(true)
  })

  it('shares a knob whose id is a name every object has', async () => {
    knobsOf = {
      panelB: [choiceKnob('constructor'), choiceKnob('__proto__')],
      panelC: [choiceKnob('constructor'), choiceKnob('__proto__')],
    }
    const element = await shell({ page: 'pageB' })
    expect(shellKnobs(element)).toEqual(['knob-constructor', 'knob-__proto__'])
    expect((part(element, '#knob-constructor') as HTMLSelectElement).value).toBe('25')
    expect(placed(element, 'panelB').getAttribute('values')).toBe(
      '{"constructor":25,"__proto__":25}',
    )
    const select = part(element, '#knob-__proto__') as HTMLSelectElement
    select.value = '12.5'
    select.dispatchEvent(new Event('change'))
    await settled()
    expect(placed(element, 'panelC').getAttribute('values')).toBe(
      '{"constructor":25,"__proto__":12.5}',
    )
    expect(panelKnobs(element, 'panelB')).toEqual([])
  })

  it('keeps the keys a shared knob uses from the page', async () => {
    const element = await shell({ page: 'pageB' })
    const seen: string[] = []
    document.addEventListener('keydown', (event) => seen.push(event.key))
    const slider = part(element, '#knob-knobA')
    for (const key of ['ArrowLeft', 'End', 'n']) {
      slider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))
    }
    expect(seen).toEqual(['n'])
  })

  it('keeps a shared knob of a page whose panel cannot be read', async () => {
    let refused = true
    const stub = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if ((url.split('?')[0] ?? '').endsWith('/panels/panelC') && refused) {
        refused = false
        return Promise.resolve({ ok: false, status: 500 } as Response)
      }
      return stub(url, init)
    })
    const element = await shell({ page: 'pageB' })
    // the panel which could not be read says so, and the page keeps one control
    expect(shellKnobs(element)).toEqual(['knob-knobA'])
    expect(panelKnobs(element, 'panelB')).toEqual([])
    expect(inside(placed(element, 'panelC')).querySelector('.error')?.textContent).toBe(
      FAILURE_MESSAGES.http,
    )
    expect(placed(element, 'panelC').getAttribute('values')).toBe('{"knobA":1}')
  })
})

describe('the scenarios of a page', () => {
  /** The scenarios of page B: two states of its two shared knobs, and one of one knob. */
  const SCENARIOS = [
    { id: 'one', label: 'Scenario one', values: { knobR: 0.5, knobS: 12.5 } },
    { id: 'two', label: 'Scenario two', values: { knobR: 1, knobS: 25 } },
    { id: 'half', label: 'Half', values: { knobR: 0.5 } },
  ]

  /** The app whose page B lists the scenarios, and whose panels share both knobs. */
  function withScenarios(): void {
    const given = app()
    declared = {
      ...given,
      pages: given.pages.map((page) =>
        page.id === 'pageB' ? { ...page, scenarios: SCENARIOS } : page,
      ),
    }
    knobsOf = {
      panelB: [rangeKnob('knobR'), choiceKnob('knobS')],
      panelC: [rangeKnob('knobR'), choiceKnob('knobS')],
    }
  }

  /** Get the select of the scenarios. */
  function select(element: AppElement): HTMLSelectElement {
    return part(element, '#scenario') as HTMLSelectElement
  }

  /** The simulations one panel asked for. */
  function simulationsOf(id: string): SimulateRequest[] {
    return calls
      .filter((one) => one.url.endsWith(`/panels/${id}/simulate`))
      .map((one) => one.body ?? {})
  }

  /** Let a release of a knob reach its run, past the debounce of the panel. */
  async function released(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
  }

  it('draws a select of them above the shared controls, at the one the knobs are at', async () => {
    withScenarios()
    const element = await shell({ page: 'pageB' })
    const labels = [...element.shadowRoot.querySelectorAll('.knobs label')].map((one) =>
      one.textContent.trim(),
    )
    expect(labels).toEqual(['Example', 'knob knobR [mg]', 'knob knobS'])
    expect(part(element, 'label[for="scenario"]').textContent.trim()).toBe('Example')
    expect([...select(element).options].map((one) => one.textContent.trim())).toEqual([
      'Scenario one',
      'Scenario two',
      'Half',
    ])
    // the defaults are the state of the second scenario
    expect(select(element).value).toBe('two')
    // a page without scenarios draws no select of them
    tabs(element)[0]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('#scenario')).toBeNull()
  })

  it('sets every knob a scenario names in one state, one run per panel', async () => {
    withScenarios()
    const element = await shell({ page: 'pageB' })
    const select = part(element, '#scenario') as HTMLSelectElement
    select.value = 'one'
    select.dispatchEvent(new Event('change'))
    await released()
    for (const id of ['panelB', 'panelC']) {
      expect(part(element, `sbmlsim-panel[panel="${id}"]`).getAttribute('values')).toBe(
        '{"knobR":0.5,"knobS":12.5}',
      )
      // the first run grids over the range knob, which the pick reads out of
      // it, and the choice knob is one run, whatever else moved with it
      expect(simulationsOf(id)).toHaveLength(2)
    }
    expect((part(element, '#knob-knobR') as HTMLInputElement).value).toBe('0.5')
    expect((part(element, '#knob-knobS') as HTMLSelectElement).value).toBe('12.5')
    expect(select.value).toBe('one')
  })

  it('leaves a knob a scenario does not name where it is', async () => {
    withScenarios()
    const element = await shell({ page: 'pageB' })
    const choice = part(element, '#knob-knobS') as HTMLSelectElement
    choice.value = '12.5'
    choice.dispatchEvent(new Event('change'))
    await settled()
    select(element).value = 'half'
    select(element).dispatchEvent(new Event('change'))
    await settled()
    expect(part(element, 'sbmlsim-panel[panel="panelB"]').getAttribute('values')).toBe(
      '{"knobR":0.5,"knobS":12.5}',
    )
    // that state is the one of the first scenario as well, which the select
    // shows, since it lists it first
    expect(select(element).value).toBe('one')
  })

  it('picks a scenario of any id, the id custom among them', async () => {
    withScenarios()
    const given = declared ?? app()
    declared = {
      ...given,
      pages: given.pages.map((page) =>
        page.id === 'pageB'
          ? { ...page, scenarios: [{ id: 'custom', label: 'Custom', values: { knobR: 0.5 } }] }
          : page,
      ),
    }
    const element = await shell({ page: 'pageB' })
    select(element).value = 'custom'
    select(element).dispatchEvent(new Event('change'))
    await settled()
    expect(part(element, 'sbmlsim-panel[panel="panelB"]').getAttribute('values')).toBe(
      '{"knobR":0.5,"knobS":25}',
    )
    expect(select(element).value).toBe('custom')
  })

  it('shows an entry which cannot be picked where the knobs are at no scenario, and follows a reset', async () => {
    withScenarios()
    const element = await shell({ page: 'pageB' })
    const choice = part(element, '#knob-knobS') as HTMLSelectElement
    choice.value = '12.5'
    choice.dispatchEvent(new Event('change'))
    await settled()
    expect(select(element).value).toBe('')
    const custom = [...select(element).options].find((one) => one.value === '')
    expect(custom?.textContent.trim()).toBe('custom')
    expect(custom?.disabled).toBe(true)
    ;(part(element, '.settings .reset') as HTMLButtonElement).click()
    await settled()
    expect(select(element).value).toBe('two')
    expect([...select(element).options].map((one) => one.value)).toEqual(['one', 'two', 'half'])
  })
})

describe('the variant of the app', () => {
  /** The shared knob of page B in a variant, a range knob of other bounds and another label. */
  function narrowed(max: number, label: string): PanelAxis {
    return { ...rangeKnob('knobA'), label, max, default: max / 2 }
  }

  /** Switch the variant with the switcher, as a reader does. */
  async function choose(element: AppElement, variant: string): Promise<void> {
    const select = part(element, '.variant-select') as HTMLSelectElement
    select.value = variant
    select.dispatchEvent(new Event('change'))
    await settled()
  }

  /** Get the attribute of a placed panel. */
  function attributeOf(element: AppElement, id: string, name: string): string | null {
    return part(element, `sbmlsim-panel[panel="${id}"]`).getAttribute(name)
  }

  it('draws the controls of the variant it is switched to, read in that variant', async () => {
    variantKnobs = {
      variantB: { panelB: [narrowed(2, 'knob of B')], panelC: [narrowed(2, 'knob of B')] },
    }
    const element = await shell({ page: 'pageB' })
    expect(part(element, '.knobs .knob-label').textContent.trim()).toBe('knob A [mg]')
    await choose(element, 'variantB')
    expect(appCalls().map((one) => one.url)).toEqual([
      '/api-root/api/models/modelA/app',
      '/api-root/api/models/modelA/app?variant=variantB',
    ])
    expect(part(element, '.knobs .knob-label').textContent.trim()).toBe('knob of B [mg]')
    expect((part(element, '#knob-knobA') as HTMLInputElement).max).toBe('2')
    expect(attributeOf(element, 'panelB', 'variant')).toBe('variantB')
    // and back, and to B again: the app of each variant was read and is drawn
    // without a request, the first one too, since it names its variant
    await choose(element, 'variantA')
    expect(part(element, '.knobs .knob-label').textContent.trim()).toBe('knob A [mg]')
    expect(appCalls()).toHaveLength(2)
    await choose(element, 'variantB')
    expect(part(element, '.knobs .knob-label').textContent.trim()).toBe('knob of B [mg]')
    expect(appCalls()).toHaveLength(2)
  })

  it('keeps the value of a shared knob the variant takes, and starts any other at its default', async () => {
    variantKnobs = {
      variantB: { panelB: [narrowed(2, 'knob of B')], panelC: [narrowed(2, 'knob of B')] },
      variantC: { panelB: [narrowed(0.4, 'knob of C')], panelC: [narrowed(0.4, 'knob of C')] },
    }
    declared = {
      ...app(),
      variants: [
        { id: 'variantA', label: 'Variant A' },
        { id: 'variantB', label: 'Variant B' },
        { id: 'variantC', label: 'Variant C' },
      ],
    }
    const element = await shell({ page: 'pageB' })
    const slider = part(element, '#knob-knobA') as HTMLInputElement
    slider.value = '0.6'
    slider.dispatchEvent(new Event('change'))
    await settled()
    // 0.6 is a value of the knob of B, from 0 to 2
    await choose(element, 'variantB')
    expect(attributeOf(element, 'panelB', 'values')).toBe('{"knobA":0.6}')
    expect(attributeOf(element, 'panelC', 'values')).toBe('{"knobA":0.6}')
    // and none of the knob of C, from 0 to 0.4, which starts at its default
    await choose(element, 'variantC')
    expect(attributeOf(element, 'panelB', 'values')).toBe('{"knobA":0.2}')
    expect((part(element, '#knob-knobA') as HTMLInputElement).value).toBe('0.2')
  })

  it('holds the panels inert under a caption while it reads the app of a variant, and gives every panel the variant with its values at once', async () => {
    let open: (() => void) | null = null
    appGate = new Promise((resolve) => {
      open = () => {
        resolve()
      }
    })
    const element = await shell({ page: 'pageB' })
    const before = calls.length
    await choose(element, 'variantB')
    const grid = part(element, '.grid')
    expect(grid.classList.contains('switching')).toBe(true)
    expect(grid.getAttribute('aria-busy')).toBe('true')
    // the panels keep the variant they draw, inert and hidden from a reader,
    // under a caption which names the variant, and the controls and the tabs
    // take no movement
    expect(part(element, '.variant .caption').textContent.trim()).toBe('Switching to Variant B …')
    // the caption keeps the room of the longest caption of every variant, laid out and not drawn
    expect(
      [...element.shadowRoot.querySelectorAll('.variant .switching-copy')].map((one) =>
        one.textContent.trim(),
      ),
    ).toEqual(['Switching to Variant A …', 'Switching to Variant B …'])
    // the run line of the answers of the variant before stays, dimmed
    expect(runLine(element).classList.contains('held')).toBe(true)
    for (const id of ['panelB', 'panelC']) {
      const placed = part(element, `sbmlsim-panel[panel="${id}"]`) as HTMLElement
      expect(placed.inert).toBe(true)
      expect(placed.getAttribute('aria-hidden')).toBe('true')
    }
    expect(attributeOf(element, 'panelB', 'variant')).toBe('variantA')
    expect((part(element, '#knob-knobA') as HTMLInputElement).disabled).toBe(true)
    expect(tabs(element).every((one) => one.disabled)).toBe(true)
    expect(calls.slice(before).filter((one) => pathOf(one).includes('/panels/'))).toEqual([])
    ;(open as unknown as () => void)()
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(grid.classList.contains('switching')).toBe(false)
    expect(attributeOf(element, 'panelB', 'variant')).toBe('variantB')
    expect((part(element, '#knob-knobA') as HTMLInputElement).disabled).toBe(false)
    expect(tabs(element).some((one) => one.disabled)).toBe(false)
    expect((part(element, 'sbmlsim-panel[panel="panelB"]') as HTMLElement).inert).toBe(false)
    // every panel drew its figure of the variant, so the caption is gone, and
    // the provenance line names the answers of the variant, no longer dimmed
    expect(part(element, '.variant .caption').textContent.trim()).toBe('')
    expect(runLine(element).classList.contains('held')).toBe(false)
    expect(grid.getAttribute('aria-busy')).toBe('false')
    // one declaration and one run per panel, both of the variant
    for (const id of ['panelB', 'panelC']) {
      const asked = calls.slice(before).filter((one) => pathOf(one).includes(`/panels/${id}`))
      expect(asked.map((one) => one.url.split('?')[1] ?? 'none')).toEqual([
        'variant=variantB',
        'none',
      ])
      expect(asked[1]?.body?.variant).toBe('variantB')
    }
    const named = await versions(element)
    expect(named).toContain(`model ${'b'.repeat(8)}`)
    expect(named).not.toContain(`model ${'c'.repeat(8)}`)
  })

  it('keeps the provenance line of the variant before, dimmed, while the runs of the new one are pending', async () => {
    const element = await shell({ page: 'pageB' })
    // the runs of the variant switched to do not answer while the test looks
    hang = []
    await choose(element, 'variantB')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(attributeOf(element, 'panelB', 'variant')).toBe('variantB')
    expect(runLine(element).classList.contains('held')).toBe(true)
    expect(await versions(element)).toContain(`model ${'c'.repeat(8)}`)
  })

  it('drops the answer of a panel whose run of the variant fails from the provenance line', async () => {
    const element = await shell({ page: 'pageB' })
    const fetched = globalThis.fetch
    // the runs of variant B answer for panel C and fail for panel B, whose
    // answers name their model by the panel, so the line tells them apart
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as SimulateRequest) : null
      if (url.endsWith('/simulate') && body?.variant === 'variantB') {
        if (url.includes('/panels/panelB/')) {
          return Promise.reject(new TypeError('Failed to fetch'))
        }
        const answer = run(body)
        return json({
          ...answer,
          provenance: { ...answer.provenance, panel: 'panelC', model_sha256: 'd'.repeat(64) },
        })
      }
      return fetched(url, init)
    })
    await choose(element, 'variantB')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    // the switch is done: panel C answered, panel B failed and holds no answer
    expect(part(element, '.variant .caption').textContent.trim()).toBe('')
    expect(runLine(element).classList.contains('held')).toBe(false)
    const named = await versions(element)
    expect(named).toContain(`model ${'d'.repeat(8)}`)
    expect(named).not.toContain(`model ${'c'.repeat(8)}`)
  })

  it('draws no panel of the variant before when the app of a variant cannot be read', async () => {
    variantApps = { variantB: null }
    const element = await shell({ page: 'pageB' })
    await choose(element, 'variantB')
    const line = part(element, '.error[role="alert"]')
    expect(line.textContent.trim()).toBe(
      `${FAILURE_MESSAGES.http} The panels of the variant shown cannot be drawn.`,
    )
    expect(part(element, '.grid').classList.contains('switching')).toBe(true)
    expect(attributeOf(element, 'panelB', 'variant')).toBe('variantA')
    // the figures of the variant before are cleared
    // back on the variant which is drawn, it is drawn again as it was
    const before = calls.length
    await choose(element, 'variantA')
    expect(element.shadowRoot.querySelector('.error')).toBeNull()
    expect(part(element, '.grid').classList.contains('switching')).toBe(false)
    expect(calls.slice(before)).toEqual([])
  })
})

describe('the variant an app answers', () => {
  it('keeps the first app it read and asks for no app of the variant it is of', async () => {
    const element = await shell({ page: 'pageB' })
    const select = part(element, '.variant-select') as HTMLSelectElement
    select.value = 'variantB'
    select.dispatchEvent(new Event('change'))
    await settled()
    select.value = 'variantA'
    select.dispatchEvent(new Event('change'))
    await settled()
    // the app read without a variant said it is of variant A
    expect(appCalls().map((one) => one.url.split('?')[1])).toEqual([undefined, 'variant=variantB'])
  })

  it('refuses an app of another variant than the one it asked for', async () => {
    variantApps = { variantB: { ...app(), title: 'Model A of B' } }
    const element = await shell({ page: 'pageB' })
    // the stub answers every app of a variant as of the variant asked for, so
    // the answer is changed to say another one
    const fetched = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = await fetched(url, init)
      if (!url.includes('/app?variant=')) {
        return answer
      }
      const body = (await answer.json()) as Record<string, unknown>
      return json({ ...body, variant: 'variantA' })
    })
    const select = part(element, '.variant-select') as HTMLSelectElement
    select.value = 'variantB'
    select.dispatchEvent(new Event('change'))
    await settled()
    expect(part(element, '.error[role="alert"]').textContent.trim()).toBe(
      `${FAILURE_MESSAGES.body} The panels of the variant shown cannot be drawn.`,
    )
    expect(part(element, 'h1').textContent.trim()).toBe('Model A')
    expect(part(element, 'sbmlsim-panel[panel="panelB"]').getAttribute('variant')).toBe('variantA')
  })

  it('refuses an app of several variants which does not say which it is of', async () => {
    const fetched = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = await fetched(url, init)
      if (!url.endsWith('/app')) {
        return answer
      }
      const body = (await answer.json()) as Record<string, unknown>
      body.variant = ''
      return json(body)
    })
    const element = await shell()
    expect(part(element, '[role="alert"]').textContent.trim()).toBe(FAILURE_MESSAGES.body)
    // an app of one variant needs no switcher, so it may say nothing of its variant
    document.body.innerHTML = ''
    declared = app({ variants: [{ id: 'variantA', label: 'Variant A' }] })
    const one = await shell()
    expect(one.shadowRoot.querySelector('[role="alert"]')).toBeNull()
  })

  it('leaves out a shared knob whose control cannot be built, as a panel leaves it out', async () => {
    const broken = { ...choiceKnob('knobS'), choices: [{ label: 'low', value: 'x' }] }
    knobsOf = {
      panelB: [rangeKnob('knobA'), broken as unknown as PanelAxis],
      panelC: [rangeKnob('knobA'), broken as unknown as PanelAxis],
    }
    const element = await shell({ page: 'pageB' })
    expect(element.shadowRoot.querySelector('[role="alert"]')).toBeNull()
    expect(
      [...element.shadowRoot.querySelectorAll('.knobs .knob select, .knobs .knob input')].map(
        (one) => one.id,
      ),
    ).toEqual(['knob-knobA'])
  })
})

describe('the return paths of a switch of the variant', () => {
  /** Switch the variant with the switcher, as a reader does. */
  async function choose(element: AppElement, variant: string): Promise<void> {
    const select = part(element, '.variant-select') as HTMLSelectElement
    select.value = variant
    select.dispatchEvent(new Event('change'))
    await settled()
  }

  it('gives every panel the head the app names for it', async () => {
    subtitlesOf = { panelC: 'what panel C answers' }
    const element = await shell({ page: 'pageB' })
    expect(part(element, 'sbmlsim-panel[panel="panelC"]').getAttribute('head')).toBe(
      JSON.stringify({ title: 'Title of panelC', subtitle: 'what panel C answers' }),
    )
  })

  it('shows the provenance of the variant shown again after a failed switch and a return', async () => {
    variantApps = { variantB: null }
    const element = await shell({ page: 'pageB' })
    await choose(element, 'variantB')
    await choose(element, 'variantA')
    expect(runLine(element).classList.contains('held')).toBe(false)
    expect(await versions(element)).toContain(`model ${'c'.repeat(8)}`)
  })

  it('keeps the caption of a switch whose runs are pending when the reader returns to it from a third variant', async () => {
    declared = {
      ...app(),
      variants: [
        { id: 'variantA', label: 'Variant A' },
        { id: 'variantB', label: 'Variant B' },
        { id: 'variantC', label: 'Variant C' },
      ],
    }
    const element = await shell({ page: 'pageB' })
    // the runs of B do not answer while the test looks
    hang = []
    await choose(element, 'variantB')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(part(element, '.variant .caption').textContent.trim()).toBe('Switching to Variant B …')
    // on to C, whose app is still read, and back to B
    appGate = new Promise<void>(() => undefined)
    await choose(element, 'variantC')
    expect(part(element, '.variant .caption').textContent.trim()).toBe('Switching to Variant C …')
    await choose(element, 'variantB')
    // B is still not drawn: the caption names it and the provenance stays dimmed
    expect(part(element, '.variant .caption').textContent.trim()).toBe('Switching to Variant B …')
    expect(runLine(element).classList.contains('held')).toBe(true)
  })

  it('keeps a shared value of the variant before as the number the new variant declares', async () => {
    const slightly = {
      ...choiceKnob('knobS'),
      choices: [
        { label: 'low', value: 12.500000000000002 },
        { label: 'high', value: 25 },
      ],
    }
    knobsOf = { panelB: [choiceKnob('knobS')], panelC: [choiceKnob('knobS')] }
    variantKnobs = { variantB: { panelB: [slightly], panelC: [slightly] } }
    const element = await shell({ page: 'pageB' })
    const select = part(element, '#knob-knobS') as HTMLSelectElement
    select.value = '12.5'
    select.dispatchEvent(new Event('change'))
    await settled()
    await choose(element, 'variantB')
    expect(part(element, 'sbmlsim-panel[panel="panelB"]').getAttribute('values')).toBe(
      '{"knobS":12.500000000000002}',
    )
  })
})

describe('a page of small panels', () => {
  it('lays out small panels and gives each panel the size of its page', async () => {
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA', 'panelB'],
          scenarios: [],
          size: 'small',
          figure: false,
          shown: [],
        },
        {
          id: 'pageB',
          title: 'Page B',
          panels: ['panelB'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
    })
    const element = await shell()
    const grid = part(element, '.grid')
    expect(grid.classList.contains('small')).toBe(true)
    for (const placed of element.shadowRoot.querySelectorAll('sbmlsim-panel')) {
      expect(placed.getAttribute('size')).toBe('small')
    }
    // a page of the size regular
    ;(tabs(element)[1] as HTMLElement).click()
    await settled()
    expect(part(element, '.grid').classList.contains('small')).toBe(false)
    expect(part(element, 'sbmlsim-panel').getAttribute('size')).toBe('regular')
  })

  it('draws its cards compact, the settings card saying the run of every card', async () => {
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA', 'panelB'],
          scenarios: [],
          size: 'small',
          figure: false,
          shown: [],
        },
        {
          id: 'pageB',
          title: 'Page B',
          panels: ['panelB'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
    })
    const element = await shell()
    const cards = [...element.shadowRoot.querySelectorAll('sbmlsim-panel')]
    expect(cards).toHaveLength(2)
    for (const one of cards) {
      const root = (one as unknown as AppElement).shadowRoot
      expect(root.querySelector('.panel.compact')).not.toBeNull()
      expect(root.querySelector('.options')).toBeNull()
      expect(root.querySelector('.provenance')).toBeNull()
    }
    // the switch of the axes and the Reset are the card's of the settings
    expect(part(element, '[part=settings-log]')).toBeTruthy()
    expect(part(element, '[part=settings-reset]')).toBeTruthy()
    ;(tabs(element)[1] as HTMLElement).click()
    await settled()
    const regular = (part(element, 'sbmlsim-panel') as unknown as AppElement).shadowRoot
    expect(regular.querySelector('.panel.compact')).toBeNull()
    expect(regular.querySelector('.options')).not.toBeNull()
  })

  it('gives a map panel and a live figure a row of their own', async () => {
    kindsOf = { panelB: 'map', panelC: 'figure' }
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelA', 'panelB', 'panelC'],
          scenarios: [],
          size: 'small',
          figure: false,
          shown: [],
        },
      ],
    })
    const element = await shell()
    const cells = [...element.shadowRoot.querySelectorAll('.cell')]
    expect(cells.map((one) => one.classList.contains('wide'))).toEqual([false, true, true])
    const map = part(element, 'sbmlsim-map-panel') as HTMLElement & { compact: boolean }
    const live = part(element, 'sbmlsim-live-figure') as HTMLElement & { compact: boolean }
    expect(map.compact).toBe(true)
    expect(live.compact).toBe(true)
  })
})

describe('the draws of the uncertainty of a page', () => {
  it('gives every panel of the page the number the app is given', async () => {
    const element = await shell({ draws: '16' })
    const placed = element.shadowRoot.querySelectorAll('sbmlsim-panel')
    expect(placed.length).toBeGreaterThan(0)
    for (const panel of placed) {
      expect(panel.getAttribute('draws')).toBe('16')
    }
  })

  it('writes no attribute at all without one, so every panel keeps what it declares', async () => {
    const element = await shell()
    for (const panel of element.shadowRoot.querySelectorAll('sbmlsim-panel')) {
      expect(panel.hasAttribute('draws')).toBe(false)
    }
  })
})

describe('the figure of an app', () => {
  /** An app whose page shows the figure, with a panel for the liver and one for the kidney. */
  function appWithFigure(more: Partial<AppDeclaration> = {}): Given {
    return app({
      variants: [],
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['glimepiride', 'm1', 'li_gli', 'ki_gli', 'ki_m1'],
          scenarios: [],
          figure: true,
          shown: ['glimepiride', 'm1'],
          size: 'regular',
        },
      ],
      figure: {
        svg: '<svg viewBox="0 0 10 10"><g data-k="li"></g></svg>',
        title: 'The body',
        credit: '',
        panels: {
          'li/sub:gli': ['li_gli'],
          ki: ['ki_gli', 'ki_m1'],
          'ki/sub:gli': ['ki_gli'],
          frame: [],
        },
        knobs: {},
        values: {},
      },
      ...more,
    })
  }

  /** The figure element of the shell. */
  function figureOf(element: AppElement): HTMLElement & {
    marked: string[]
    labels: Record<string, string>
  } {
    return part(element, 'sbmlsim-figure') as never
  }

  /** Click a key path of the figure, as the element reports it. */
  async function clickKey(element: AppElement, key: string): Promise<void> {
    figureOf(element).dispatchEvent(
      new CustomEvent('sbmlsim-figure-select', { detail: { key }, bubbles: true, composed: true }),
    )
    await settled()
  }

  it('places the panels the page shows before anything is clicked', async () => {
    declared = appWithFigure()
    const element = await shell()
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
  })

  it('adds the panels of a clicked key and removes them when it is clicked again', async () => {
    declared = appWithFigure()
    const element = await shell()
    await clickKey(element, 'li/sub:gli')
    expect(panels(element)).toEqual(['glimepiride', 'm1', 'li_gli'])
    expect(element.getAttribute('selection')).toBe('glimepiride,m1,li_gli')
    await clickKey(element, 'li/sub:gli')
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
  })

  it('places the panels in the order the page declares them, whatever order they were clicked in', async () => {
    declared = appWithFigure()
    const element = await shell()
    await clickKey(element, 'ki')
    await clickKey(element, 'li/sub:gli')
    expect(panels(element)).toEqual(['glimepiride', 'm1', 'li_gli', 'ki_gli', 'ki_m1'])
  })

  it('tells the page the selection with the panels in page order', async () => {
    declared = appWithFigure()
    const element = await shell()
    const heard: string[][] = []
    element.addEventListener('sbmlsim-selection', (event) => {
      heard.push((event as CustomEvent<{ panels: string[] }>).detail.panels)
    })
    await clickKey(element, 'ki')
    expect(heard).toEqual([['glimepiride', 'm1', 'ki_gli', 'ki_m1']])
  })

  it('reads the attribute selection, which the page may set', async () => {
    declared = appWithFigure()
    const element = await shell({ selection: 'li_gli' })
    expect(panels(element)).toEqual(['li_gli'])
    element.setAttribute('selection', '')
    await settled()
    expect(panels(element)).toEqual([])
  })

  it('marks the keys every panel of which is shown and names them by their panels', async () => {
    declared = appWithFigure()
    const element = await shell()
    expect(figureOf(element).marked).toEqual([])
    await clickKey(element, 'ki')
    expect(figureOf(element).marked).toEqual(['ki', 'ki/sub:gli'])
    expect(figureOf(element).labels.ki).toBe('Title of ki_gli')
    expect(figureOf(element).labels.frame).toBeUndefined()
  })

  it('removes exactly the panels of the key clicked when another shown key shares one', async () => {
    declared = appWithFigure()
    const element = await shell()
    await clickKey(element, 'ki')
    await clickKey(element, 'ki/sub:gli')
    expect(panels(element)).toEqual(['glimepiride', 'm1', 'ki_m1'])
    expect(figureOf(element).marked).toEqual([])
  })

  it('ignores a decoration and a key whose panels the page does not list', async () => {
    declared = appWithFigure()
    const element = await shell()
    await clickKey(element, 'frame')
    await clickKey(element, 'nowhere')
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
    expect(element.getAttribute('selection')).toBeNull()
  })

  it('draws a key which opens nothing on this page as a decoration, not as a control', async () => {
    const given = appWithFigure()
    const first = given.pages[0]
    if (first === undefined || given.figure === null) {
      throw new Error('no page')
    }
    declared = {
      ...given,
      pages: [
        first,
        {
          id: 'pageB',
          title: 'Page B',
          panels: ['panelB'],
          scenarios: [],
          figure: true,
          shown: ['panelB'],
          size: 'regular',
        },
      ],
      figure: { ...given.figure, panels: { ...given.figure.panels, elsewhere: ['panelB'] } },
    }
    const element = await shell()
    const handed = (
      figureOf(element) as unknown as { figure: { panels: Record<string, string[]> } }
    ).figure.panels
    expect(handed.elsewhere).toEqual([])
    expect(handed.ki).toEqual(['ki_gli', 'ki_m1'])
    expect(figureOf(element).labels.elsewhere).toBeUndefined()
    await clickKey(element, 'elsewhere')
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
    expect(element.getAttribute('selection')).toBeNull()
  })

  it('tells the selection of a page without the figure, where one was set', async () => {
    declared = appWithFigure(twoPages())
    const element = await shell({ selection: 'li_gli' })
    const heard: string[][] = []
    element.addEventListener('sbmlsim-selection', (event) => {
      heard.push((event as CustomEvent<{ panels: string[] }>).detail.panels)
    })
    element.setAttribute('page', 'pageB')
    await settled()
    expect(element.getAttribute('selection')).toBeNull()
    expect(heard).toEqual([['panelB']])
  })

  it('starts from the shown panels when a switch of the variant leaves a selection no page lists', async () => {
    const given = appWithFigure({ variants: VARIANTS })
    const page = given.pages[0]
    if (page === undefined) {
      throw new Error('no page')
    }
    variantApps.variantB = {
      ...given,
      pages: [{ ...page, panels: ['x1', 'x2'], shown: ['x1'] }],
      figure: given.figure === null ? null : { ...given.figure, panels: { x: ['x1'] } },
    }
    declared = given
    const element = await shell({ selection: 'li_gli' })
    const heard: string[][] = []
    element.addEventListener('sbmlsim-selection', (event) => {
      heard.push((event as CustomEvent<{ panels: string[] }>).detail.panels)
    })
    await choose(element, 'variantB')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(element.getAttribute('selection')).toBeNull()
    expect(panels(element)).toEqual(['x1'])
    expect(heard).toEqual([['x1']])
  })

  it('renders a page without a figure as it did', async () => {
    const element = await shell()
    expect(panels(element)).toEqual(['panelA'])
    expect(element.shadowRoot.querySelector('sbmlsim-figure')).toBeNull()
  })

  /** Switch the variant, as a reader does. */
  async function choose(element: AppElement, variant: string): Promise<void> {
    const select = part(element, '.variant-select') as HTMLSelectElement
    select.value = variant
    select.dispatchEvent(new Event('change'))
    await settled()
  }

  /** The two variants a figured app may be switched between. */
  const VARIANTS = [
    { id: 'variantA', label: 'Variant A' },
    { id: 'variantB', label: 'Variant B' },
  ]

  /** A second page, with no figure, for the tests which move between pages. */
  const PLAIN: AppPage = {
    id: 'pageB',
    title: 'Page B',
    panels: ['panelB'],
    scenarios: [],
    size: 'regular',
    figure: false,
    shown: [],
  }

  /** Get the page the figured app shows, with the second page after it. */
  function twoPages(): Partial<AppDeclaration> {
    const first = appWithFigure().pages[0]
    if (first === undefined) {
      throw new Error('no page')
    }
    return { pages: [first, PLAIN] }
  }

  it('adds only the missing panels of a key which is shown in part', async () => {
    declared = appWithFigure()
    const element = await shell({ selection: 'ki_m1' })
    await clickKey(element, 'ki')
    expect(panels(element)).toEqual(['ki_gli', 'ki_m1'])
    expect(figureOf(element).marked).toEqual(['ki', 'ki/sub:gli'])
  })

  it('places no panel of a shown list which the page does not list', async () => {
    const given = appWithFigure()
    const page = given.pages[0]
    if (page === undefined) {
      throw new Error('no page')
    }
    declared = { ...given, pages: [{ ...page, shown: ['glimepiride', 'ghost'] }] }
    const element = await shell()
    expect(panels(element)).toEqual(['glimepiride'])
  })

  it('keeps the selection through a switch of the variant and clears the caption', async () => {
    declared = appWithFigure({ variants: VARIANTS })
    const element = await shell()
    await clickKey(element, 'li/sub:gli')
    await choose(element, 'variantB')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(panels(element)).toEqual(['glimepiride', 'm1', 'li_gli'])
    expect(part(element, '.variant .caption').textContent.trim()).toBe('')
    expect(runLine(element).classList.contains('held')).toBe(false)
    expect(part(element, '.grid').classList.contains('switching')).toBe(false)
  })

  it('does not await a panel which was deselected while a switch awaited it', async () => {
    declared = appWithFigure({ variants: VARIANTS })
    const element = await shell()
    await clickKey(element, 'li/sub:gli')
    let open: (() => void) | null = null
    appGate = new Promise((resolve) => {
      open = () => {
        resolve()
      }
    })
    await choose(element, 'variantB')
    await clickKey(element, 'li/sub:gli')
    ;(open as unknown as () => void)()
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    expect(part(element, '.variant .caption').textContent.trim()).toBe('')
    expect(runLine(element).classList.contains('held')).toBe(false)
  })

  it('names no version of a panel which left the screen', async () => {
    declared = appWithFigure()
    const element = await shell({ selection: 'glimepiride,li_gli' })
    for (const [id, sha] of [
      ['glimepiride', 'd'],
      ['li_gli', 'e'],
    ] as const) {
      part(element, `sbmlsim-panel[panel="${id}"]`).dispatchEvent(
        new CustomEvent('sbmlsim-result', {
          detail: {
            provenance: { ...run({}).provenance, panel: id, model_sha256: sha.repeat(64) },
          },
          bubbles: true,
          composed: true,
        }),
      )
    }
    await settled()
    await clickKey(element, 'li/sub:gli')
    const named = await versions(element)
    expect(named).not.toContain('eeeeeeee')
    expect(named).toContain('dddddddd')
  })

  it('keeps an empty selection at load as nothing shown and the listed ids of a stale one', async () => {
    declared = appWithFigure(twoPages())
    const empty = await shell({ selection: '' })
    expect(panels(empty)).toEqual([])
    expect(empty.getAttribute('selection')).toBe('')
    const stale = await shell({ selection: 'li_gli,ghost' })
    expect(panels(stale)).toEqual(['li_gli'])
    expect(stale.getAttribute('selection')).toBe('li_gli,ghost')
  })

  it('keeps a selection through the page attribute when it names panels of the page', async () => {
    declared = appWithFigure(twoPages())
    const element = await shell({ page: 'pageB' })
    element.setAttribute('selection', 'li_gli,ghost')
    element.setAttribute('page', 'pageA')
    await settled()
    expect(panels(element)).toEqual(['li_gli'])
    element.setAttribute('selection', 'ghost')
    element.setAttribute('page', 'pageB')
    await settled()
    element.setAttribute('page', 'pageA')
    await settled()
    expect(element.getAttribute('selection')).toBeNull()
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
  })

  it('stops awaiting a panel which is deselected after the switch adopted the variant', async () => {
    declared = appWithFigure({ variants: VARIANTS })
    const element = await shell()
    await clickKey(element, 'li/sub:gli')
    hang = []
    await choose(element, 'variantB')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()
    // the panels of the variant answer, except the one which stays out
    for (const id of ['glimepiride', 'm1']) {
      part(element, `sbmlsim-panel[panel="${id}"]`).dispatchEvent(
        new CustomEvent('sbmlsim-result', {
          detail: { provenance: { ...run({}).provenance, panel: id } },
          bubbles: true,
          composed: true,
        }),
      )
    }
    await settled()
    expect(runLine(element).classList.contains('held')).toBe(true)
    expect(part(element, '.variant .caption').textContent.trim()).toBe('Switching to Variant B …')
    await clickKey(element, 'li/sub:gli')
    expect(runLine(element).classList.contains('held')).toBe(false)
    expect(part(element, '.variant .caption').textContent.trim()).toBe('')
  })

  it('starts the other page from its own panels when a reader clicks its tab', async () => {
    declared = appWithFigure(twoPages())
    const element = await shell()
    await clickKey(element, 'li/sub:gli')
    const heard: string[][] = []
    element.addEventListener('sbmlsim-selection', (event) => {
      heard.push((event as CustomEvent<{ panels: string[] }>).detail.panels)
    })
    tabs(element)[1]?.click()
    await settled()
    expect(element.getAttribute('selection')).toBeNull()
    expect(panels(element)).toEqual(['panelB'])
    tabs(element)[0]?.click()
    await settled()
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
    expect(figureOf(element)).toBeDefined()
    expect(heard.at(-1)).toEqual(['glimepiride', 'm1'])
  })

  it('starts the page from its own panels when the page attribute is set from outside', async () => {
    declared = appWithFigure(twoPages())
    const element = await shell({ selection: 'li_gli' })
    const heard: string[][] = []
    element.addEventListener('sbmlsim-selection', (event) => {
      heard.push((event as CustomEvent<{ panels: string[] }>).detail.panels)
    })
    element.setAttribute('page', 'pageB')
    await settled()
    element.setAttribute('page', 'pageA')
    await settled()
    expect(element.getAttribute('selection')).toBeNull()
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
    expect(heard.at(-1)).toEqual(['glimepiride', 'm1'])
  })

  it('draws the figure on the page which shows it and on no other', async () => {
    declared = appWithFigure(twoPages())
    const element = await shell({ page: 'pageB' })
    expect(element.shadowRoot.querySelector('sbmlsim-figure')).toBeNull()
    expect(panels(element)).toEqual(['panelB'])
    element.setAttribute('page', 'pageA')
    await settled()
    expect(figureOf(element)).not.toBeNull()
    element.setAttribute('page', 'pageB')
    await settled()
    expect(element.shadowRoot.querySelector('sbmlsim-figure')).toBeNull()
  })

  it('reaches the panels under a renamed tag with the page reset and the information view', async () => {
    expect(register('w-panel', 'w-app')).toBe(true)
    try {
      declared = appWithFigure()
      hang = []
      const element = document.createElement('w-app') as AppElement
      element.setAttribute('endpoint', '/api-root')
      element.setAttribute('model', 'modelA')
      document.body.append(element)
      await settled()
      const signals = hang
      hang = null
      expect(element.shadowRoot.querySelectorAll('w-panel')).toHaveLength(2)
      expect(signals.length).toBeGreaterThan(0)
      // the information view freezes the panels, which stops their runs ...
      tabs(element).at(-1)?.click()
      await settled()
      expect(signals.every((one) => one.aborted)).toBe(true)
      const before = simulations().length
      // ... and the page starts them again where they are still on screen
      tabs(element)[0]?.click()
      await settled()
      expect(simulations().length).toBeGreaterThan(before)
      // the page switch of the scale and the Reset reach the panels as well, which the panels
      // report as the axis they draw
      ;(part(element, '.settings input[type=checkbox]') as HTMLInputElement).click()
      await settled()
      expect(axes.get('glimepiride')).toBe(true)
      ;(part(element, '.settings button.reset') as HTMLButtonElement).click()
      await settled()
      expect(axes.get('glimepiride')).toBe(false)
    } finally {
      register()
    }
  })

  it('places the figure under the tag register was given', async () => {
    expect(register('sbmlsim-panel', 'sbmlsim-app', 'x-body')).toBe(true)
    try {
      declared = appWithFigure()
      const element = await shell()
      expect(element.shadowRoot.querySelector('x-body')).not.toBeNull()
    } finally {
      register('sbmlsim-panel', 'sbmlsim-app', 'sbmlsim-figure')
    }
  })
})

describe('the settings and the information of an app', () => {
  /** An app of two pages, the first of which shows the figure, in two variants. */
  function figured(): Given {
    return app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['glimepiride', 'm1', 'li_gli'],
          scenarios: [],
          figure: true,
          shown: ['glimepiride', 'm1'],
          size: 'regular',
        },
        {
          id: 'pageB',
          title: 'Page B',
          panels: ['panelB'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
      figure: {
        svg: '<svg viewBox="0 0 10 10"><g data-k="li"></g></svg>',
        title: 'The body',
        credit: '',
        panels: { 'li/sub:gli': ['li_gli'] },
        knobs: {},
        values: {},
      },
    })
  }

  /** The panels the shell placed, as elements. */
  function placed(element: AppElement): PlacedPanel[] {
    return [...element.shadowRoot.querySelectorAll<PlacedPanel>('sbmlsim-panel')]
  }

  /** Announce an answer of a panel, as the panel does, with the draws its sample holds. */
  function answer(
    element: AppElement,
    panel: string,
    more: Partial<Provenance>,
    draws = 0,
    maxDraws = draws,
  ): void {
    const provenance = { ...run({}).provenance, panel, ...more }
    placed(element)
      .find((one) => one.getAttribute('panel') === panel)
      ?.dispatchEvent(
        new CustomEvent('sbmlsim-result', {
          detail: {
            panel,
            provenance,
            draws,
            max_draws: maxDraws,
            spec_hash: 'a'.repeat(64),
            values: {},
          },
          bubbles: true,
          composed: true,
        }),
      )
  }

  it('sets the logarithmic axis of every placed panel, and of the panels placed after it', async () => {
    declared = figured()
    const element = await shell({ variant: 'variantA' })
    const box = part(element, '.settings input[type=checkbox]') as HTMLInputElement
    box.checked = true
    box.dispatchEvent(new Event('change'))
    await settled()
    expect(placed(element).every((one) => one.getAttribute('log') === 'true')).toBe(true)
    element.setAttribute('selection', 'glimepiride,m1,li_gli')
    await settled()
    expect(placed(element)).toHaveLength(3)
    expect(placed(element).every((one) => one.getAttribute('log') === 'true')).toBe(true)
  })

  /**
   * Whether a placed panel draws its y axis logarithmic.
   *
   * The probe is the `sbmlsim-scale` every panel dispatches whenever its axis changes, which is
   * what the shell reads too (`collectScale`).
   */
  function logarithmic(element: AppElement, id: string): boolean {
    if (placed(element).find((one) => one.getAttribute('panel') === id) === undefined) {
      throw new Error(`no panel '${id}' is placed`)
    }
    const log = axes.get(id)
    if (log === undefined) {
      throw new Error(`the panel '${id}' reported no axis`)
    }
    return log
  }

  /** Set the axis of one panel as its own switch does. */
  async function ownLog(panel: PlacedPanel | undefined, on: boolean): Promise<void> {
    const found = panel as unknown as { setLog?: (on: boolean) => void } | undefined
    if (found?.setLog === undefined) {
      throw new Error('the panel takes no scale')
    }
    found.setLog(on)
    await settled()
  }

  /** The figure element of the shell. */
  function figureIn(element: AppElement): Element {
    return part(element, 'sbmlsim-figure')
  }

  /** Click the page switch. */
  async function clickSwitch(element: AppElement): Promise<HTMLInputElement> {
    const box = part(element, '.settings input[type=checkbox]') as HTMLInputElement
    box.click()
    await settled()
    return box
  }

  it('shows the scale the plots are in, and one click turns a logarithmic page linear', async () => {
    scalesOf = { glimepiride: ['log'], m1: ['log'], li_gli: ['log'] }
    declared = figured()
    const element = await shell()
    const box = part(element, '.settings input[type=checkbox]') as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(box.indeterminate).toBe(false)
    await clickSwitch(element)
    expect(box.checked).toBe(false)
    expect(logarithmic(element, 'glimepiride')).toBe(false)
    expect(logarithmic(element, 'm1')).toBe(false)
    // a panel on an axis of its own is shown as a mixed page, and the click sets all
    await ownLog(placed(element)[0], true)
    expect(box.indeterminate).toBe(true)
    await clickSwitch(element)
    expect(logarithmic(element, 'glimepiride')).toBe(true)
    expect(logarithmic(element, 'm1')).toBe(true)
    expect(box.checked).toBe(true)
  })

  it('leaves a panel of two scales on its own axis and shows the page as mixed', async () => {
    scalesOf = { m1: ['log', 'linear'] }
    declared = figured()
    const element = await shell()
    const box = await clickSwitch(element)
    expect(logarithmic(element, 'glimepiride')).toBe(true)
    expect(logarithmic(element, 'm1')).toBe(false)
    expect(box.indeterminate).toBe(true)
    // the second click turns the plots which follow the page off
    await clickSwitch(element)
    expect(logarithmic(element, 'glimepiride')).toBe(false)
  })

  it('draws a panel added by the select event of the figure on the logarithmic axis', async () => {
    declared = figured()
    const element = await shell()
    await clickSwitch(element)
    figureIn(element).dispatchEvent(
      new CustomEvent('sbmlsim-figure-select', {
        detail: { key: 'li/sub:gli' },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    expect(panels(element)).toEqual(['glimepiride', 'm1', 'li_gli'])
    expect(logarithmic(element, 'li_gli')).toBe(true)
  })

  it('passes the draws of the card on and shows the one of the attribute', async () => {
    declared = figured()
    const element = await shell({ draws: '20' })
    const input = part(element, '.settings input[type=number]') as HTMLInputElement
    // the panels of the stub declare no uncertainty and ran no draw, which the field says
    expect(input.value).toBe('0')
    expect(placed(element)[0]?.getAttribute('draws')).toBe('20')
    input.value = '5'
    input.dispatchEvent(new Event('change'))
    await settled()
    expect(placed(element).every((one) => one.getAttribute('draws') === '5')).toBe(true)
    expect(input.title).toContain('draws')
    // a negative number is no band, a decimal is cut, an empty or invalid text is the attribute
    for (const [typed, attribute] of [
      ['-3', '0'],
      ['2.9', '2'],
      ['', '20'],
      ['abc', '20'],
    ] as const) {
      input.value = typed
      input.dispatchEvent(new Event('change'))
      await settled()
      expect(placed(element)[0]?.getAttribute('draws'), typed).toBe(attribute)
    }
  })

  it('keeps the room of the draws control where no panel ran a draw and shows it where one did', async () => {
    declared = figured()
    const element = await shell()
    const label = part(element, '.settings [part=settings-draws]') as HTMLElement
    // the panels of the stub declare no uncertainty and ran no draw: on a page with a figure the
    // control is laid out unseen, so the Reset after it does not move (#36)
    expect(label.style.display).toBe('')
    expect(label.classList.contains('absent')).toBe(true)
    answer(element, 'glimepiride', { created: '2999-01-01T00:00:00+00:00' }, 16)
    await settled()
    expect(label.style.display).toBe('')
    expect(label.classList.contains('absent')).toBe(false)
  })

  it('shows the draws a panel ran with when it holds the number asked for to its sample', async () => {
    declared = figured()
    const element = await shell()
    const input = part(element, '.settings input[type=number]') as HTMLInputElement
    input.value = '999'
    input.dispatchEvent(new Event('change'))
    await settled()
    expect(placed(element)[0]?.getAttribute('draws')).toBe('999')
    for (const id of ['glimepiride', 'm1']) {
      answer(element, id, { created: '2999-01-01T00:00:00+00:00' }, 64)
    }
    await settled()
    expect(input.value).toBe('64')
  })

  it('bounds the draws control by the sample of the panels and states its range to a reader', async () => {
    declared = figured()
    const element = await shell()
    const input = part(element, '.settings input[type=number]') as HTMLInputElement
    // the panels of the stub declare no uncertainty, whose sample holds no draw
    expect(input.getAttribute('min')).toBe('0')
    expect(input.getAttribute('max')).toBe('0')
    answer(element, 'glimepiride', { created: '2999-01-01T00:00:00+00:00' }, 16, 64)
    answer(element, 'm1', { created: '2999-01-01T00:00:01+00:00' }, 16, 32)
    await settled()
    // the largest sample of the panels, which the most draws of the page may ask for
    expect(input.getAttribute('min')).toBe('0')
    expect(input.getAttribute('max')).toBe('64')
    expect(input.value).toBe('16')
    // a panel which leaves the page takes its sample with it
    element.setAttribute('selection', 'm1')
    await settled()
    expect(input.getAttribute('max')).toBe('32')
  })

  it('shows the draws of the runs where nothing sets them', async () => {
    declared = figured()
    const element = await shell()
    answer(element, 'glimepiride', { created: '2999-01-01T00:00:00+00:00' }, 16)
    await settled()
    expect((part(element, '.settings input[type=number]') as HTMLInputElement).value).toBe('16')
  })

  it('reports the seconds and the engine of the last run, once, from the collected provenance', async () => {
    declared = figured()
    const element = await shell()
    answer(element, 'glimepiride', {
      seconds: 0.042,
      engine: 'sbmlsim-core 0.12.0',
      created: '2999-01-01T00:00:00+00:00',
    })
    await settled()
    expect(part(element, '.settings .run').textContent).toContain('0.042 s')
    expect(part(element, '.settings .run').textContent).toContain('sbmlsim-core 0.12.0')
  })

  it('keeps the selection when the page is reset, and resets the card and the own controls of the panels', async () => {
    declared = figured()
    const element = await shell()
    element.setAttribute('selection', 'li_gli')
    await settled()
    const box = await clickSwitch(element)
    expect(logarithmic(element, 'li_gli')).toBe(true)
    // a change of the own switch of a panel is put back as well, with the page still at its defaults
    const draws = part(element, '.settings input[type=number]') as HTMLInputElement
    draws.value = '3'
    draws.dispatchEvent(new Event('change'))
    await settled()
    expect(placed(element)[0]?.getAttribute('draws')).toBe('3')
    ;(part(element, '.settings button.reset') as HTMLButtonElement).click()
    await settled()
    expect(panels(element)).toEqual(['li_gli'])
    expect(element.getAttribute('selection')).toBe('li_gli')
    expect(placed(element)[0]?.getAttribute('log')).toBeNull()
    // the axis of the panel is linear again and not only its attribute gone, and the draws of the
    // page are the attribute's again, which the stub panels run as none
    expect(logarithmic(element, 'li_gli')).toBe(false)
    expect(placed(element)[0]?.hasAttribute('draws')).toBe(false)
    expect(draws.value).toBe('0')
    expect(box.checked).toBe(false)
    await ownLog(placed(element)[0], true)
    expect(logarithmic(element, 'li_gli')).toBe(true)
    ;(part(element, '.settings button.reset') as HTMLButtonElement).click()
    await settled()
    expect(logarithmic(element, 'li_gli')).toBe(false)
  })

  it('draws its Reset as one with nothing to do exactly where nothing differs from the defaults', async () => {
    declared = figured()
    const element = await shell()
    const button = part(element, '.settings button.reset') as HTMLButtonElement
    const idle = (): boolean => button.getAttribute('aria-disabled') === 'true'
    // every panel at its declaration and the card at the attributes: nothing to put back
    expect(placed(element)).toHaveLength(2)
    expect(idle()).toBe(true)
    // the switch of the page draws every axis logarithmic, which the Reset puts back
    const box = await clickSwitch(element)
    expect(idle()).toBe(false)
    button.click()
    await settled()
    expect(box.checked).toBe(false)
    expect(idle()).toBe(true)
    // the switch turned on and off again leaves every axis as declared, so nothing differs
    await clickSwitch(element)
    await clickSwitch(element)
    expect(idle()).toBe(true)
    // the own switch of one panel differs as well, and the own Reset of a panel puts it back
    await ownLog(placed(element)[1], true)
    expect(idle()).toBe(false)
    await ownLog(placed(element)[1], false)
    expect(idle()).toBe(true)
    // the draws of the page differ from the attribute until they are the attribute's again
    const draws = part(element, '.settings input[type=number]') as HTMLInputElement
    draws.value = '3'
    draws.dispatchEvent(new Event('change'))
    await settled()
    expect(idle()).toBe(false)
    button.click()
    await settled()
    expect(idle()).toBe(true)
    // a panel which leaves the page takes what differs in it along
    await ownLog(placed(element)[1], true)
    expect(idle()).toBe(false)
    element.setAttribute('selection', 'glimepiride')
    await settled()
    expect(idle()).toBe(true)
  })

  it('draws the Freeze of a page which shows no panel as one with nothing to do', async () => {
    declared = figured()
    const element = await shell({ selection: '' })
    const freeze = part(element, '.settings [part=settings-freeze]') as HTMLButtonElement
    expect(placed(element)).toHaveLength(0)
    expect(freeze.getAttribute('aria-disabled')).toBe('true')
    freeze.click()
    await settled()
    expect(element.shadowRoot.querySelectorAll('.chip')).toHaveLength(0)
    element.setAttribute('selection', 'glimepiride')
    await settled()
    expect(freeze.getAttribute('aria-disabled')).toBeNull()
  })

  it('measures its comparison controls on the line of the settings with the room of the draws counted', async () => {
    declared = figured()
    const element = await shell({ selection: '' })
    const card = part(element, '.settings') as HTMLElement
    const group = part(element, '.compare') as HTMLElement
    const first = card.firstElementChild as HTMLElement
    // a layout of the card as a browser makes it: the group is on the first line where the room
    // the line has left fits it, with the 104 px of the draws control where they are counted
    let room = 400
    const counted = (): boolean => card.classList.contains('measure')
    first.getBoundingClientRect = () => new DOMRect(0, 0, 100, 24)
    group.getBoundingClientRect = () =>
      new DOMRect(0, (counted() ? 104 : 0) + 120 > room ? 32 : 0, 100, 24)
    const show = async (selection: string): Promise<void> => {
      element.setAttribute('selection', selection)
      await settled()
    }
    // a card which fits the group with the room of the draws keeps it on its line
    await show('glimepiride')
    expect(card.classList.contains('compare-line')).toBe(false)
    // one which fits it without the draws and not with them gives it a line of its own, which a
    // model without uncertainty, whose answers hide the draws, keeps
    await show('')
    room = 200
    await show('glimepiride')
    expect(card.classList.contains('compare-line')).toBe(true)
    // the measure leaves no mark on the card
    expect(counted()).toBe(false)
    // a page which shows no panel has no draws to count
    await show('')
    expect(card.classList.contains('compare-line')).toBe(false)
  })

  it('steps a row of tabs which scrolls by whole tabs, with buttons the keyboard skips', async () => {
    declared = app({
      pages: ['A', 'B', 'C', 'D', 'E'].map((one) => ({
        id: `page${one}`,
        title: `Page ${one}`,
        panels: ['panelA'],
        scenarios: [],
        size: 'regular' as const,
        figure: false,
        shown: [],
      })),
    })
    const element = await shell()
    const steps = [...element.shadowRoot.querySelectorAll<HTMLButtonElement>('.nav-step')]
    expect(steps).toHaveLength(2)
    for (const one of steps) {
      expect(one.getAttribute('tabindex')).toBe('-1')
      expect(one.getAttribute('aria-hidden')).toBe('true')
    }
    // a row of 300 px of six tabs of 100 px, as a browser lays it out, which scrolls
    const nav = part(element, '.nav') as HTMLElement
    let scrolled = 0
    Object.defineProperty(nav, 'scrollLeft', { get: () => scrolled, configurable: true })
    Object.defineProperty(nav, 'clientWidth', { value: 300, configurable: true })
    Object.defineProperty(nav, 'scrollWidth', { value: 600, configurable: true })
    nav.getBoundingClientRect = () => new DOMRect(0, 0, 300, 40)
    tabs(element).forEach((tab, index) => {
      tab.getBoundingClientRect = () => new DOMRect(index * 100 - scrolled, 0, 100, 40)
    })
    const to: number[] = []
    nav.scrollTo = ((options: ScrollToOptions) => {
      scrolled = options.left ?? 0
      to.push(scrolled)
    }) as typeof nav.scrollTo
    steps[1]?.click()
    expect(to).toEqual([300])
    steps[1]?.click()
    // at the end of the row nothing lies beyond
    expect(to).toEqual([300])
    steps[0]?.click()
    expect(to).toEqual([300, 0])
  })

  it('draws the panels of a page which shows a figure as the panels of every other page', async () => {
    declared = figured()
    const element = await shell()
    const shadows = placed(element).map((one) => (one as unknown as AppElement).shadowRoot)
    expect(shadows).toHaveLength(2)
    // every card of an app has its own switch, its Reset and the line of its run, the ones of a
    // page with a figure as well, so the pages of one app look alike and no foot row of a card
    // is left empty (#37)
    expect(shadows.every((one) => one.querySelector('.options') !== null)).toBe(true)
    expect(shadows.every((one) => one.querySelector('.provenance') !== null)).toBe(true)
    expect(shadows.every((one) => one.querySelector('.panel.compact') === null)).toBe(true)
    tabs(element)[1]?.click()
    await settled()
    const plain = (placed(element)[0] as unknown as AppElement).shadowRoot
    expect(plain.querySelector('.options')).not.toBeNull()
    expect(plain.querySelector('.provenance')).not.toBeNull()
  })

  it('freezes the curves of every panel of the page and says what it kept', async () => {
    declared = figured()
    const element = await shell()
    const freeze = part(element, 'button[part="settings-freeze"]') as HTMLButtonElement
    freeze.click()
    await settled()
    const chips = [...element.shadowRoot.querySelectorAll('.frozen .chip')]
    expect(chips).toHaveLength(1)
    // the chip is the state of the shared knobs the run was frozen at, each in its unit
    expect(chips[0]?.textContent).toContain('knob A 1 mg')
    expect(chips[0]?.querySelector('.chip-dash line')?.getAttribute('stroke-dasharray')).toBe('5 3')
    // every panel of the page draws it, dashed and under its live curves
    const shadows = placed(element).map((one) => (one as unknown as AppElement).shadowRoot)
    expect(shadows).toHaveLength(2)
    expect(shadows.every((one) => one.innerHTML.includes('class="curve frozen"'))).toBe(true)
  })

  it('drops one run a reader froze and all of them', async () => {
    declared = figured()
    const element = await shell()
    const freeze = part(element, 'button[part="settings-freeze"]') as HTMLButtonElement
    freeze.click()
    await settled()
    freeze.click()
    await settled()
    const dashes = [...element.shadowRoot.querySelectorAll('.chip-dash line')].map((one) =>
      one.getAttribute('stroke-dasharray'),
    )
    expect(dashes).toEqual(['5 3', '1.5 2.5'])
    const drop = element.shadowRoot.querySelectorAll<HTMLButtonElement>('.chip-drop')
    drop[0]?.click()
    await settled()
    expect([...element.shadowRoot.querySelectorAll('.chip-dash line')]).toHaveLength(1)
    const shadow = (placed(element)[0] as unknown as AppElement).shadowRoot
    expect(shadow.innerHTML.match(/class="curve frozen"/g) ?? []).toHaveLength(1)
    ;(part(element, '.chip-all') as HTMLButtonElement).click()
    await settled()
    expect(element.shadowRoot.querySelector('.frozen')).toBeNull()
    expect(shadow.innerHTML).not.toContain('class="curve frozen"')
  })

  it('freezes no more runs than a plot keeps apart', async () => {
    declared = figured()
    const element = await shell()
    const freeze = part(element, 'button[part="settings-freeze"]') as HTMLButtonElement
    for (let round = 0; round < FROZEN_RUNS + 2; round += 1) {
      freeze.click()
      await settled()
    }
    expect([...element.shadowRoot.querySelectorAll('.chip-dash')]).toHaveLength(FROZEN_RUNS)
    expect(freeze.getAttribute('aria-disabled')).toBe('true')
  })

  it('drops the runs of a page when another page is shown', async () => {
    declared = figured()
    const element = await shell()
    ;(part(element, 'button[part="settings-freeze"]') as HTMLButtonElement).click()
    await settled()
    expect(element.shadowRoot.querySelector('.chip')).not.toBeNull()
    tabs(element)[1]?.click()
    await settled()
    tabs(element)[0]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('.chip')).toBeNull()
    const shadows = placed(element).map((one) => (one as unknown as AppElement).shadowRoot)
    expect(shadows.every((one) => !one.innerHTML.includes('class="curve frozen"'))).toBe(true)
  })

  it('shows in its information what the page slots into it', async () => {
    declared = figured()
    const element = await shell()
    const notices = document.createElement('div')
    notices.setAttribute('slot', 'licenses')
    notices.textContent = 'Third-party notices'
    element.append(notices)
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const slot = part(element, '.information-host slot') as HTMLSlotElement
    expect(slot.getAttribute('name')).toBe('licenses')
    expect(slot.assignedNodes()).toEqual([notices])
  })

  it('draws what the page slots below it in its column, on every page and the information', async () => {
    declared = figured()
    const element = await shell()
    const note = document.createElement('footer')
    note.setAttribute('slot', 'footer')
    note.textContent = 'A research tool'
    element.append(note)
    await settled()
    const slot = part(element, 'slot[name="footer"]') as HTMLSlotElement
    // the last block of the column of the shell, after the provenance footer, which lays it out
    // as an item of the column, and before the footer of the lab, which ends the column
    const block = slot.parentElement
    expect(block?.classList.contains('page-foot')).toBe(true)
    expect(block?.parentElement?.classList.contains('shell')).toBe(true)
    expect(block?.parentElement?.lastElementChild).toBe(block)
    expect(getComputedStyle(block as Element).display).toBe('contents')
    expect(block?.firstElementChild).toBe(slot)
    expect(block?.lastElementChild?.classList.contains('lab')).toBe(true)
    expect(slot.assignedNodes()).toEqual([note])
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    expect((part(element, 'slot[name="footer"]') as HTMLSlotElement).assignedNodes()).toEqual([
      note,
    ])
  })

  it('ends in the footer of the lab, which names the release of sbmlsim-web it is built from', async () => {
    const element = await shell()
    const lab = part(element, '.page-foot > footer.lab')
    expect(lab.getAttribute('part')).toBe('lab-footer')
    expect(lab.querySelector('.lab-disclaimer')?.textContent).toBe(
      'A research tool, provided as is.',
    )
    const [built, credit] = [...lab.querySelectorAll('.lab-part')].map((one) =>
      one.textContent.replace(/\s+/g, ' ').trim(),
    )
    expect(built).toBe(`built with sbmlsim-web ${version}, sbmlsim · GitHub (MIT)`)
    expect(credit).toBe('© 2026 Matthias König · livermetabolism.com')
    const links = Object.fromEntries(
      [...lab.querySelectorAll('a')].map((one) => [one.textContent, one.getAttribute('href')]),
    )
    expect(links).toEqual({
      'sbmlsim-web': 'https://matthiaskoenig.github.io/sbmlsim-web/',
      [version]: `https://github.com/matthiaskoenig/sbmlsim-web/releases/tag/v${version}`,
      sbmlsim: 'https://matthiaskoenig.github.io/sbmlsim/',
      GitHub: 'https://github.com/matthiaskoenig/sbmlsim-web',
      'livermetabolism.com': 'https://livermetabolism.com',
    })
    for (const link of lab.querySelectorAll('a')) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener')
    }
  })

  it('takes the name, the libraries, the repository and the authors of an app into its lab line', async () => {
    const element = await shell()
    const slotted = (slot: string, html: string): Element => {
      const template = document.createElement('template')
      template.innerHTML = html
      const node = template.content.firstElementChild
      if (node === null) {
        throw new Error(`no element in ${html}`)
      }
      node.setAttribute('slot', slot)
      element.append(node)
      return node
    }
    const name = slotted('footer-app', '<a href="https://example.org/model">Glimepiride model</a>')
    const library = slotted(
      'footer-libraries',
      '<a href="https://example.org/core">sbmlsim-core</a>',
    )
    const repository = slotted('footer-repository', '<a href="https://example.org/repo">GitHub</a>')
    const license = slotted('footer-license', '<span>CC BY-SA 4.0, MIT</span>')
    const authors = slotted(
      'footer-copyright',
      '<span>2026 Michelle Elias &amp; Matthias König</span>',
    )
    await settled()
    const assigned = (slot: string): Node[] =>
      (part(element, `slot[name="${slot}"]`) as HTMLSlotElement).assignedNodes()
    expect(assigned('footer-app')).toEqual([name])
    expect(assigned('footer-libraries')).toEqual([library])
    expect(assigned('footer-repository')).toEqual([repository])
    expect(assigned('footer-license')).toEqual([license])
    expect(assigned('footer-copyright')).toEqual([authors])
    // the slots stand in the line of the lab, which keeps sbmlsim-web, its release and the lab
    const line = part(element, '.lab-line')
    const order = [...line.querySelectorAll('slot, a')].map(
      (one) => one.getAttribute('name') ?? one.textContent,
    )
    expect(order).toEqual([
      'footer-app',
      'sbmlsim-web',
      version,
      'sbmlsim',
      'footer-libraries',
      'footer-repository',
      'GitHub',
      'footer-license',
      'footer-copyright',
      'livermetabolism.com',
    ])
    // the separators of what a page slots are the line's
    const style = [...element.shadowRoot.querySelectorAll('style')]
      .map((one) => one.textContent)
      .join('\n')
    expect(style).toMatch(/::slotted\(\[slot='footer-app'\]\)::after\s*\{\s*content: ' · ';/)
    expect(style).toMatch(/::slotted\(\[slot='footer-libraries'\]\)::before\s*\{\s*content: ', ';/)
  })

  it('draws no provenance footer for an app which names no citation, DOI or license', async () => {
    declared = app({ citation: '', doi: '', licenses: [] })
    const element = await shell()
    // its rule would stand alone over the rule of the footer of the lab
    expect(getComputedStyle(part(element, '.footer')).display).toBe('none')
    expect(getComputedStyle(part(element, '.lab')).display).not.toBe('none')
  })

  it('keeps the footer of the lab on the information and under a failure', async () => {
    const element = await shell()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    expect(getComputedStyle(part(element, '.lab')).display).not.toBe('none')
    declared = null
    const failed = await shell({ endpoint: 'https://models.example.org' })
    expect(failed.shadowRoot.querySelector('[role=alert]')).not.toBeNull()
    expect(failed.shadowRoot.querySelector('.lab')).not.toBeNull()
  })

  it('keeps one width on every page, the one which draws a figure and the information', async () => {
    declared = figured()
    const element = await shell()
    // the shell is drawn alike on every page, so its head and its tabs do not move on a switch
    const classes = (): string => part(element, '.shell').className
    const first = classes()
    expect(first).toBe('shell')
    tabs(element)[1]?.click()
    await settled()
    expect(classes()).toBe(first)
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    expect(classes()).toBe(first)
  })

  it('keeps no line of a run but the room of the draws in the card of a page which shows no panel', async () => {
    declared = figured()
    const element = await shell()
    const line = part(element, '.settings .run') as HTMLElement
    const draws = part(element, '.settings [part=settings-draws]') as HTMLElement
    const field = part(element, '.settings input[type=number]') as HTMLInputElement
    answer(element, 'glimepiride', { created: '2999-01-01T00:00:00+00:00' }, 16)
    await settled()
    expect(line.style.display).toBe('')
    expect(draws.style.display).toBe('')
    expect(field.disabled).toBe(false)
    // nothing selected on the drawing: no panel runs, so the card has no line for a run, and the
    // draws are drawn idle in their place, so a pick moves neither the Reset nor the buttons
    // after it (#36)
    element.setAttribute('selection', '')
    await settled()
    expect(placed(element)).toHaveLength(0)
    expect(line.style.display).toBe('none')
    expect(draws.style.display).toBe('')
    expect(draws.classList.contains('idle')).toBe(true)
    expect(draws.classList.contains('unread')).toBe(false)
    expect(field.disabled).toBe(true)
    element.setAttribute('selection', 'li_gli')
    await settled()
    // the pick waits for its first run: the field keeps its room, and is not taken out of the
    // line on a phone as an unread field of a page without a figure is
    expect(draws.classList.contains('idle')).toBe(false)
    expect(draws.classList.contains('unread')).toBe(false)
    answer(element, 'li_gli', { created: '2999-01-01T00:00:01+00:00' }, 16)
    await settled()
    expect(line.style.display).toBe('')
    expect(draws.style.display).toBe('')
    expect(field.disabled).toBe(false)
    expect(field.value).toBe('16')
  })

  it('links the DOI of the information in the accent, with one space after its word', async () => {
    declared = figured()
    const element = await shell()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const doi = part(element, '[part="information-doi"]')
    // a label and its value, the label in a column of its own
    expect(inside(doi, 'dt').textContent.trim()).toBe('DOI')
    expect(inside(doi, 'dd').textContent.trim()).toBe('10.5281/zenodo.0000000')
    expect(getComputedStyle(inside(doi, 'dd a')).color).not.toBe('')
    // the link is named by the DOI, which Chrome names with a space at every break of the url
    // ("10.5281/ zenodo. 0000000") without it, and so is the one of the footer
    expect(inside(doi, 'dd a').getAttribute('aria-label')).toBe('10.5281/zenodo.0000000')
  })

  it('lists the licenses under a label of their own, which never runs into a value (#44)', async () => {
    declared = { ...figured(), licenses: ['Models: CC BY-SA 4.0', 'Source code: MIT'] }
    const element = await shell()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const licenses = part(element, '[part="information-licenses"]')
    expect(inside(licenses, 'dt').textContent.trim()).toBe('Licenses')
    expect([...licenses.querySelectorAll('dd')].map((one) => one.textContent.trim())).toEqual([
      'Models: CC BY-SA 4.0',
      'Source code: MIT',
    ])
    // the labels are a column of the grid of the facts, which the browser tests measure
    expect(getComputedStyle(part(element, '.information-facts')).display).toBe('grid')
  })

  it('shows the drawing of the information view as an image of its data URL, named by the title', async () => {
    // a drawing of a whole body is close to the 1 MiB sbmlsim allows, so it is carried as large
    const drawing = `data:image/svg+xml;base64,${'PHN2Zy8+'.repeat(120_000)}`
    declared = { ...figured(), information_figure: drawing }
    const element = await shell()
    // the view exists only while it is shown, so no image of the drawing is made, let alone
    // decoded, before a reader opens it, and the panels of the first page are drawn without it
    expect(element.shadowRoot.querySelector('img')).toBeNull()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const figure = part(element, '[part="information-figure"]')
    expect(figure.tagName).toBe('FIGURE')
    // the first item of the view, before the citation
    expect(part(element, '.information').firstElementChild).toBe(figure)
    const image = inside(figure, 'img') as HTMLImageElement
    expect(image.getAttribute('src')).toBe(drawing)
    expect(image.alt).toBe('Model A')
    expect(image.getAttribute('loading')).toBe('lazy')
    expect(image.getAttribute('decoding')).toBe('async')
    // an image and never markup: nothing of the drawing is a node of the shell, beside it only
    // the button which opens it at full size
    expect(figure.querySelector(':scope > img + button svg')).not.toBeNull()
    expect(figure.querySelectorAll('img')).toHaveLength(1)
    expect([...figure.children].map((one) => one.tagName)).toEqual(['IMG', 'BUTTON'])
    // as wide as the view at its aspect, on a phone as on a desktop
    const style = getComputedStyle(image)
    expect(style.width).toBe('100%')
    expect(style.height).toBe('auto')
    expect(style.objectFit).toBe('contain')
    // on the plate of a drawing, a token of the design and no colour of its own, which is the
    // surface of the view in a light scheme
    const own = [...element.shadowRoot.querySelectorAll('style')].at(-1)?.textContent ?? ''
    expect(own).toMatch(/\.information-figure > img \{[^}]*background: var\(--_drawing-bg\);/)
    expect(style.backgroundColor).toBe('transparent')
  })

  it('opens the drawing at full size in a dialog, by a click on it or its button, and closes it', async () => {
    const drawing = `data:image/svg+xml;base64,${'PHN2Zy8+'.repeat(10)}`
    declared = { ...figured(), information_figure: drawing }
    document.head.innerHTML =
      '<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">'
    const viewport = document.head.querySelector('meta')
    const element = await shell()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const figure = part(element, '[part="information-figure"]')
    const button = part(element, '[part="information-figure-open"]') as HTMLButtonElement
    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('aria-label')).toBe('Open the drawing at full size')
    // no dialog and no second image before a reader opens it
    expect(element.shadowRoot.querySelector('[part="information-overlay"]')).toBeNull()
    button.focus()
    button.click()
    await settled()
    const dialog = part(element, '[part="information-overlay"]') as HTMLDialogElement
    expect(dialog.tagName).toBe('DIALOG')
    expect(dialog.open).toBe(true)
    expect(dialog.getAttribute('aria-label')).toBe('Model A')
    // the drawing of the data URL, in a stage which pans in both directions and lets two fingers
    // zoom, and the page lets the zoom happen meanwhile
    const stage = inside(dialog, '[part="information-overlay-stage"]')
    expect((inside(stage, 'img') as HTMLImageElement).getAttribute('src')).toBe(drawing)
    const own = [...element.shadowRoot.querySelectorAll('style')].at(-1)?.textContent ?? ''
    expect(own).toMatch(
      /\.drawing-stage \{[^}]*overflow: auto;[^}]*touch-action: pan-x pan-y pinch-zoom;/,
    )
    expect(viewport?.getAttribute('content')).toBe('width=device-width, initial-scale=1')
    // the focus is on its close button, which has a name
    const close = part(element, '[part="information-overlay-close"]') as HTMLButtonElement
    expect(close.getAttribute('aria-label')).toBe('Close the drawing')
    expect(element.shadowRoot.activeElement).toBe(close)
    // closed by its button: gone, the viewport of the page its own and the focus back
    close.click()
    await settled()
    expect(element.shadowRoot.querySelector('[part="information-overlay"]')).toBeNull()
    expect(viewport?.getAttribute('content')).toBe(
      'width=device-width, initial-scale=1, user-scalable=no',
    )
    expect(element.shadowRoot.activeElement).toBe(button)
    // a click on the drawing opens it as well, and Escape (the cancel of the dialog) closes it
    ;(inside(figure, ':scope > img') as HTMLImageElement).click()
    await settled()
    const again = part(element, '[part="information-overlay"]') as HTMLDialogElement
    expect(again.open).toBe(true)
    again.close()
    await settled()
    expect(element.shadowRoot.querySelector('[part="information-overlay"]')).toBeNull()
    document.head.innerHTML = ''
  })

  it('shows no drawing in the information of an app without one', async () => {
    // `null`, and left out by a service before sbmlsim 0.64
    const without: Given = { ...figured() }
    delete without.information_figure
    for (const given of [{ ...figured(), information_figure: null }, without]) {
      declared = given
      const element = await shell()
      ;(part(element, '.information-tab') as HTMLButtonElement).click()
      await settled()
      expect(element.shadowRoot.querySelector('[part="information-figure"]')).toBeNull()
      expect(element.shadowRoot.querySelector('.information img')).toBeNull()
      element.remove()
    }
  })

  it('shows no drawing of a text which is no data URL of an image, which would load from the network', async () => {
    for (const information_figure of [
      'https://example.org/overview.svg',
      'javascript:alert(1)',
      'data:text/html;base64,PHN2Zy8+',
      '',
    ]) {
      declared = { ...figured(), information_figure }
      const element = await shell()
      ;(part(element, '.information-tab') as HTMLButtonElement).click()
      await settled()
      expect(element.shadowRoot.querySelector('.information img'), information_figure).toBeNull()
      element.remove()
    }
  })

  it('names one license in the singular', async () => {
    declared = { ...figured(), licenses: ['CC BY 4.0'] }
    const element = await shell()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    expect(part(element, '[part="information-licenses"] dt').textContent.trim()).toBe('License')
  })

  it('repeats neither the title nor the subtitle of the head, and names no last run (#45, #42)', async () => {
    declared = figured()
    const element = await shell({ variant: 'variantA' })
    answer(element, 'glimepiride', { created: '2999-01-01T00:00:01+00:00' })
    await settled()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const information = part(element, '.information')
    expect(part(element, '.head').textContent).toContain('Model A')
    expect(information.textContent).not.toContain('Model A')
    expect(information.textContent).not.toContain('what model A is')
    expect(information.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull()
    expect(information.textContent).not.toContain('Last run')
    expect(information.querySelector('[part="information-run"]')).toBeNull()
  })

  it('names the versions which simulated in the body font of the secondary text (#43)', async () => {
    declared = figured()
    const element = await shell({ variant: 'variantA' })
    answer(element, 'glimepiride', { created: '2999-01-01T00:00:01+00:00' })
    await settled()
    ;(part(element, '.information-tab') as HTMLButtonElement).click()
    await settled()
    const simulated = part(element, '[part="information-simulated"]')
    const style = getComputedStyle(simulated)
    expect(style.fontFamily).not.toContain('monospace')
    expect(style.fontSize).toBe(getComputedStyle(part(element, '.information-host')).fontSize)
  })

  it('names every form field it draws, by an id or a name, and by no reference into its root', async () => {
    declared = figured()
    const element = await shell({ variant: 'variantA' })
    const fields = [
      ...element.shadowRoot.querySelectorAll<HTMLElement>('input, select, textarea'),
    ].filter((one) => one.getAttribute('type') !== 'checkbox')
    expect(fields.length).toBeGreaterThan(0)
    // a browser autofills by the id or the name of a field and resolves aria-labelledby in the
    // document, so a field in a shadow root needs the first and must not use the second
    for (const field of fields) {
      expect(field.id !== '' || field.getAttribute('name') !== null, field.outerHTML).toBe(true)
      expect(field.getAttribute('aria-labelledby'), field.outerHTML).toBeNull()
    }
  })

  it('clears the panels a reader picked from the drawing', async () => {
    declared = figured()
    const element = await shell()
    const told: string[][] = []
    element.addEventListener('sbmlsim-selection', (event) => {
      told.push((event as CustomEvent<{ panels: string[] }>).detail.panels)
    })
    const clear = part(element, 'button[part="settings-clear"]') as HTMLButtonElement
    // nothing was picked, so the button says it has nothing to do and keeps its focus
    expect(clear.getAttribute('aria-disabled')).toBe('true')
    clear.click()
    await settled()
    expect(told).toEqual([])
    figureIn(element).dispatchEvent(
      new CustomEvent('sbmlsim-figure-select', {
        detail: { key: 'li/sub:gli' },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    expect(panels(element)).toEqual(['glimepiride', 'm1', 'li_gli'])
    expect(clear.getAttribute('aria-disabled')).toBeNull()
    clear.click()
    await settled()
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
    expect(element.getAttribute('selection')).toBeNull()
    expect(told.at(-1)).toEqual(['glimepiride', 'm1'])
  })

  it('says what the controls of the card wait for while the figure shows no panel', async () => {
    declared = figured()
    const element = await shell({ selection: '' })
    expect(panels(element)).toEqual([])
    const hint = part(element, '.settings [part="settings-hint"]')
    expect(hint.textContent.trim()).toBe('Select a part of the figure to see its curves.')
    // in the line of the run, which a page of no panel does not show
    expect((part(element, '.settings [part="settings-run"]') as HTMLElement).style.display).toBe(
      'none',
    )
    // a part picked from the drawing shows its panel, and its run replaces the hint
    figureIn(element).dispatchEvent(
      new CustomEvent('sbmlsim-figure-select', {
        detail: { key: 'li/sub:gli' },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    expect(panels(element)).toEqual(['li_gli'])
    expect(element.shadowRoot.querySelector('[part="settings-hint"]')).toBeNull()
    expect((part(element, '.settings [part="settings-run"]') as HTMLElement).style.display).toBe('')
    // a page without the figure shows every panel it lists and has no hint
    tabs(element)[1]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('[part="settings-hint"]')).toBeNull()
  })

  it('has no hint on a page of the figure which shows panels', async () => {
    declared = figured()
    const element = await shell()
    expect(panels(element)).toEqual(['glimepiride', 'm1'])
    expect(element.shadowRoot.querySelector('[part="settings-hint"]')).toBeNull()
  })

  it('has no clear of the selection on a page without a figure', async () => {
    declared = figured()
    const element = await shell()
    tabs(element)[1]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('button[part="settings-clear"]')).toBeNull()
  })

  it('reports the latest of two answers by their time', async () => {
    declared = figured()
    const element = await shell()
    answer(element, 'glimepiride', { seconds: 1.5, created: '2999-01-01T00:00:00+00:00' })
    answer(element, 'm1', { seconds: 9, created: '2998-12-31T23:00:00-05:00' })
    await settled()
    // 2998-12-31 at 23:00 in the west is after 2999-01-01 at 00:00 universal time
    expect(part(element, '.settings .run').textContent).toContain('9 s')
  })

  it('builds an information tab from the declaration', async () => {
    declared = figured()
    const element = await shell({ variant: 'variantA' })
    const tab = part(element, '.nav .information-tab') as HTMLButtonElement
    expect(element.shadowRoot.querySelector('.information')).toBeNull()
    tab.click()
    await settled()
    const text = part(element, '.information').textContent
    for (const wanted of [
      'Author et al. (2026)',
      'CC BY-SA 4.0',
      '10.5281/zenodo.0000000',
      'Variant B',
    ]) {
      expect(text).toContain(wanted)
    }
    expect(tab.getAttribute('aria-current')).toBe('page')
    // the grid is hidden, not removed, and a page tab leaves the information
    expect((part(element, '.stage') as HTMLElement).style.display).toBe('none')
    tabs(element)[0]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('.information')).toBeNull()
    expect((part(element, '.stage') as HTMLElement).style.display).toBe('')
  })

  it('has the information tab on an app of one page and hides the footer while it is shown', async () => {
    declared = app({
      variants: [],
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
    })
    const element = await shell()
    expect(tabs(element).map((one) => one.textContent.trim())).toEqual(['Page A', 'Information'])
    const footer = part(element, '.footer') as HTMLElement
    expect(footer.style.display).toBe('')
    tabs(element)[1]?.click()
    await settled()
    expect(part(element, '.information').textContent).toContain('CC BY-SA 4.0')
    expect(footer.style.display).toBe('none')
  })

  it('leaves the information for the page of a tab and draws that page', async () => {
    declared = figured()
    const element = await shell()
    tabs(element)[2]?.click()
    await settled()
    tabs(element)[1]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('.information')).toBeNull()
    expect(panels(element)).toEqual(['panelB'])
  })

  it('makes the information a value of the page: the attribute, the event and the selection kept', async () => {
    declared = figured()
    const element = await shell({ selection: 'li_gli' })
    const heard: string[] = []
    element.addEventListener('sbmlsim-page', (event) => {
      heard.push((event as CustomEvent<{ page: string }>).detail.page)
    })
    tabs(element)[2]?.click()
    await settled()
    expect(element.getAttribute('page')).toBe('information')
    expect(heard).toEqual(['information'])
    expect(element.shadowRoot.querySelector('.information')).not.toBeNull()
    // the page under it stays, with its selection, and the tab of that page brings it back
    expect(panels(element)).toEqual(['li_gli'])
    tabs(element)[0]?.click()
    await settled()
    expect(element.getAttribute('page')).toBe('pageA')
    expect(heard).toEqual(['information', 'pageA'])
    expect(element.getAttribute('selection')).toBe('li_gli')
    expect(panels(element)).toEqual(['li_gli'])
    // the attribute set from outside is the same view, and the back button's value leaves it
    element.setAttribute('page', 'information')
    await settled()
    expect(element.shadowRoot.querySelector('.information')).not.toBeNull()
    element.setAttribute('page', 'pageB')
    await settled()
    expect(element.shadowRoot.querySelector('.information')).toBeNull()
    expect(panels(element)).toEqual(['panelB'])
  })
})

describe('the map panels and live figures of a page', () => {
  it('places a map panel and a live figure by the kind the heads name', async () => {
    kindsOf = { panelB: 'map', panelC: 'figure' }
    const element = await shell({ page: 'pageB' })
    const map = element.shadowRoot.querySelector('sbmlsim-map-panel')
    const live = element.shadowRoot.querySelector('sbmlsim-live-figure')
    expect(map?.getAttribute('panel')).toBe('panelB')
    expect(live?.getAttribute('panel')).toBe('panelC')
    expect(element.shadowRoot.querySelector('sbmlsim-panel')).toBeNull()
    // each with the attributes of a panel of the page, the knobs it shares among them
    expect(JSON.parse(map?.getAttribute('values') ?? '{}')).toEqual({ knobA: 1 })
    expect(map?.getAttribute('head')).toContain('Title of panelB')
    // a head of the kind panel is a panel
    kindsOf = {}
    const before = await shell({ page: 'pageA' })
    expect(before.shadowRoot.querySelector('sbmlsim-panel')?.getAttribute('panel')).toBe('panelA')
  })

  it('a population part is placed and its knobs are not shared', async () => {
    kindsOf = { panelB: 'population' }
    // the renderer of the page with the summaries of a sample, which a population is drawn with
    registerRenderer({
      plot: realPlot,
      attachFigure: () => ({ update: () => undefined, dispose: () => undefined }),
      boxStats,
      histogram,
    })
    const element = await shell({ page: 'pageB' })
    const placed = element.shadowRoot.querySelector(POPULATION_TAG)
    expect(placed?.getAttribute('panel')).toBe('panelB')
    expect(element.shadowRoot.querySelector('sbmlsim-panel')?.getAttribute('panel')).toBe('panelC')
    // the knobs of a population are its own: no value and no scan of the shell reach it, and the
    // shell draws no control of them
    expect(placed?.hasAttribute('values')).toBe(false)
    expect(placed?.hasAttribute('scan')).toBe(false)
    expect(element.shadowRoot.querySelector('[part=settings] #knob-knobA')).toBeNull()
    expect(placed?.getAttribute('head')).toContain('Title of panelB')
    // the population draws its own knobs and runs a request per value of its scan
    expect(placed?.shadowRoot?.querySelector('#knob-bw')).not.toBeNull()
    expect(calls.filter((one) => one.url.includes('/populations/panelB/simulate'))).toHaveLength(
      populationFixture.declaration.scan.values.length,
    )
    // Space on a focused unknown switch stops at the element (only its propagation is checked: a
    // synthetic key flips no switch), and every other key reaches the page
    const seen: string[] = []
    document.addEventListener('keydown', (event) => seen.push(event.key))
    const toggle = placed?.shadowRoot?.querySelector<HTMLInputElement>('#knob-liver_volume-unknown')
    expect(toggle).toBeTruthy()
    toggle?.focus()
    for (const key of [' ', 'ArrowRight', 'n']) {
      toggle?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))
    }
    expect(seen).toEqual(['ArrowRight', 'n'])
    // the shell kept its page
    expect(element.shadowRoot.querySelector(POPULATION_TAG)).toBe(placed)
    // an app which names a population among the panels of a shared knob gives it no value either
    populationsShared = true
    declared = app({
      pages: [
        {
          id: 'pageB',
          title: 'Page B',
          panels: ['panelA', 'panelB', 'panelC'],
          scenarios: [],
          size: 'regular',
          figure: false,
          shown: [],
        },
      ],
    })
    const mixed = await shell({ page: 'pageB' })
    expect(mixed.shadowRoot.querySelector(POPULATION_TAG)?.hasAttribute('values')).toBe(false)
    expect(
      JSON.parse(
        mixed.shadowRoot.querySelector('sbmlsim-panel[panel=panelC]')?.getAttribute('values') ??
          '{}',
      ),
    ).toEqual({ knobA: 1 })
  })

  it('shows a refused value of a population in its card and keeps the page', async () => {
    kindsOf = { panelB: 'population' }
    registerRenderer({
      plot: realPlot,
      attachFigure: () => ({ update: () => undefined, dispose: () => undefined }),
      boxStats,
      histogram,
    })
    populationRefusing.set(0.9, 'ValueError: a resection of 90 % leaves too little liver')
    const errors: { kind: string; reason: string | null }[] = []
    const results: string[] = []
    document.addEventListener('sbmlsim-error', (event) => {
      errors.push((event as CustomEvent<{ kind: string; reason: string | null }>).detail)
    })
    document.addEventListener('sbmlsim-result', (event) => {
      results.push((event as CustomEvent<{ panel: string }>).detail.panel)
    })
    const element = await shell({ page: 'pageB' })
    const placed = element.shadowRoot.querySelector(POPULATION_TAG)
    const card = placed?.shadowRoot
    // the card names the refused value and its reason in its foot, in plain words
    expect(card?.querySelector('[part=foot] .error')?.textContent.trim()).toBe(
      'resection 0.9: The simulation endpoint refused the request: a resection of 90 % leaves too little liver.',
    )
    expect(card?.querySelector('ul.visually-hidden li')?.textContent).toContain(
      'resection 0.9 refused',
    )
    expect(card?.querySelector('[part=progress]')?.textContent).toContain('1 value refused')
    // one error of the state, after the answers of the other values, which the shell took
    expect(errors).toEqual([
      expect.objectContaining({
        kind: 'http',
        reason: 'a resection of 90 % leaves too little liver',
      }),
    ])
    expect(results.filter((one) => one === 'panelB')).toHaveLength(2)
    // the shell keeps its page and the population its place, and the panel beside it runs
    expect(element.shadowRoot.querySelector(POPULATION_TAG)).toBe(placed)
    expect(element.shadowRoot.querySelector('sbmlsim-panel')?.getAttribute('panel')).toBe('panelC')
    expect(part(element, '.tab[aria-current=page]').textContent).toContain('Page B')
  })

  it('leaves the settings of the plots of panels of curves out of a page of figures', async () => {
    kindsOf = { panelB: 'map', panelC: 'figure' }
    const element = await shell({ page: 'pageB' })
    // the scale of y, the draws and the frozen runs are settings of panels of curves
    const card = part(element, '[part=settings]')
    for (const gone of ['settings-log', 'settings-draws', 'settings-freeze', 'settings-compare']) {
      expect(card.querySelector(`[part=${gone}]`)).toBeNull()
    }
    // the Reset of the shared knob stays
    expect(card.querySelector('[part=settings-reset]')).not.toBeNull()
    kindsOf = { panelB: 'map' }
    const mixed = await shell({ page: 'pageB' })
    for (const kept of ['settings-log', 'settings-freeze']) {
      expect(part(mixed, `[part=${kept}]`)).toBeTruthy()
    }
  })

  it('gives a live figure of several columns of plots a row of its own on any page', async () => {
    kindsOf = { panelB: 'map', panelC: 'figure' }
    const element = await shell({ page: 'pageB' })
    const cell = (id: string): Element | null | undefined =>
      part(element, `[panel="${id}"]`).parentElement
    // a regular page: a map and a live figure of one column are cards of a column
    expect(cell('panelB')?.classList.contains('wide')).toBe(false)
    expect(cell('panelC')?.classList.contains('wide')).toBe(false)
    expect(cell('panelC')?.classList.contains('live-figure')).toBe(true)
    part(element, '[panel="panelC"]').dispatchEvent(
      new CustomEvent('sbmlsim-layout', {
        detail: { panel: 'panelC', columns: 2 },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    expect(cell('panelC')?.classList.contains('wide')).toBe(true)
    expect(cell('panelB')?.classList.contains('wide')).toBe(false)
  })

  it('gives a live figure whose head names several columns a row of its own at once', async () => {
    kindsOf = { panelB: 'map', panelC: 'figure' }
    columnsOf = { panelC: 3 }
    const element = await shell({ page: 'pageB' })
    expect(part(element, '[panel="panelC"]').parentElement?.classList.contains('wide')).toBe(true)
  })

  it('draws no card of the settings on a page of a figure alone without shared knobs', async () => {
    kindsOf = { panelA: 'figure' }
    const element = await shell({ page: 'pageA' })
    expect(element.shadowRoot.querySelector('sbmlsim-live-figure')).not.toBeNull()
    expect(element.shadowRoot.querySelector('[part=settings]')).toBeNull()
  })

  it('sets a shared knob of the page from a control of a region of the figure', async () => {
    declared = app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelB', 'panelC'],
          scenarios: [],
          figure: true,
          shown: ['panelB', 'panelC'],
          size: 'regular',
        },
      ],
      figure: {
        svg: '<svg viewBox="0 0 10 10"><g data-k="pump"><rect></rect></g></svg>',
        title: 'Circuit',
        credit: '',
        panels: {},
        knobs: { pump: ['knobA'] },
        values: { pump: 'knobA' },
      },
    })
    const element = await shell()
    const figure = part(element, 'sbmlsim-figure') as HTMLElement & {
      knobs: PanelAxis[]
      settings: Record<string, number>
    }
    expect(figure.knobs.map((one) => one.id)).toEqual(['knobA'])
    expect(figure.settings).toEqual({ knobA: 1 })
    figure.dispatchEvent(
      new CustomEvent('sbmlsim-figure-knob', {
        detail: { knob: 'knobA', value: 0.5, release: true },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    expect(figure.settings).toEqual({ knobA: 0.5 })
    for (const one of element.shadowRoot.querySelectorAll('sbmlsim-panel')) {
      expect(JSON.parse(one.getAttribute('values') ?? '{}')).toEqual({ knobA: 0.5 })
    }
  })

  /**
   * An app of one page with a figure whose pump opens knob A, of a size and scenarios, and where
   * the page draws the controls of the regions (`controls`, absent for the default).
   */
  function pumped(
    size: 'regular' | 'small',
    scenarios: AppDeclaration['pages'][0]['scenarios'],
    controls?: string,
  ) {
    return app({
      pages: [
        {
          id: 'pageA',
          title: 'Page A',
          panels: ['panelB', 'panelC'],
          scenarios,
          figure: true,
          shown: ['panelB', 'panelC'],
          size,
          scan: [{ knob: 'knobA', values: [0.5, 1] }],
          ...(controls === undefined ? {} : { controls }),
        },
      ],
      figure: {
        svg: '<svg viewBox="0 0 10 10"><g data-k="pump"><rect></rect></g></svg>',
        title: 'Circuit',
        credit: '',
        panels: {},
        knobs: { pump: ['knobA'] },
        values: { pump: 'knobA' },
      },
    })
  }

  it('shows a knob a region of the figure opens in the card of an explorer as well, one state', async () => {
    declared = pumped('regular', [])
    const element = await shell()
    // the default, `both`: the region and the card, the card under the drawing in the column
    const stage = part(element, '.stage')
    expect(stage.classList.contains('explorer')).toBe(true)
    const card = part(element, '.knobs')
    const figure = part(element, 'sbmlsim-figure') as HTMLElement & {
      figure: { knobs: Record<string, string[]> }
      settings: Record<string, number>
    }
    expect(figure.figure.knobs).toEqual({ pump: ['knobA'] })
    expect(card.compareDocumentPosition(figure) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    // a movement of the card is the value of the region, and one of the region the value of the
    // card
    const slider = card.querySelector<HTMLInputElement>('#knob-knobA')
    if (slider === null) {
      throw new Error('no control of knob A in the card')
    }
    slider.value = '0.5'
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    await settled()
    expect(figure.settings).toEqual({ knobA: 0.5 })
    figure.dispatchEvent(
      new CustomEvent('sbmlsim-figure-knob', {
        detail: { knob: 'knobA', value: 1, release: true },
        bubbles: true,
        composed: true,
      }),
    )
    await settled()
    expect(part(element, '.knobs .knob-value').textContent.trim()).toBe('1')
  })

  it('opens no knob on the drawing of a page of its knobs in the card alone, and prints them', async () => {
    declared = pumped('regular', [], 'knobs')
    const element = await shell()
    const figure = part(element, 'sbmlsim-figure') as HTMLElement & {
      figure: { knobs: Record<string, string[]>; values: Record<string, string> }
    }
    expect(figure.figure.knobs).toEqual({})
    expect(figure.figure.values).toEqual({ pump: 'knobA' })
    expect(part(element, '.knobs').querySelector('#knob-knobA')).not.toBeNull()
    expect(part(element, '.stage').classList.contains('explorer')).toBe(true)
  })

  it('reads a page of a service before the controls, and one of an unknown value, as both', async () => {
    declared = pumped('regular', [], 'elsewhere')
    const element = await shell()
    expect(part(element, '.knobs').querySelector('#knob-knobA')).not.toBeNull()
  })

  it('leaves a knob a region of the figure opens out of the card of a page of the regions alone', async () => {
    declared = pumped('regular', [], 'figure')
    const element = await shell()
    // the only shared knob is the pump's: no card of the knobs, one control on the page
    expect(element.shadowRoot.querySelector('.knobs')).toBeNull()
    const figure = part(element, 'sbmlsim-figure') as HTMLElement & { knobs: PanelAxis[] }
    expect(figure.knobs.map((one) => one.id)).toEqual(['knobA'])
    // the scan of the knob stays in the card of the settings
    expect(part(element, '[part=settings-scan]')).toBeTruthy()
    expect(part(element, '.stage').classList.contains('bare')).toBe(true)
  })

  it('keeps the examples of a page in the card of the knobs, without their knob', async () => {
    declared = pumped('regular', [{ id: 'low', label: 'Low', values: { knobA: 0.5 } }], 'figure')
    const element = await shell()
    const card = part(element, '.knobs')
    expect(card.querySelector('.scenario')).not.toBeNull()
    expect(card.querySelector('input[type="range"]')).toBeNull()
    expect(part(element, '.stage').classList.contains('bare')).toBe(false)
  })

  it('tells the figure the knobs the page may scan and the one it scans, a press on it both ways', async () => {
    declared = pumped('regular', [])
    const element = await shell()
    const figure = part(element, 'sbmlsim-figure') as HTMLElement & {
      scanned: string
      scans: string[]
      marks: { value: number; colour: string }[]
    }
    expect(figure.scanned).toBe('')
    expect(figure.scans).toEqual(['knobA'])
    // a press of the scan button of the region scans the knob, and the card says so
    const scanOn = (): void => {
      figure.dispatchEvent(
        new CustomEvent('sbmlsim-figure-scan', {
          detail: { knob: 'knobA' },
          bubbles: true,
          composed: true,
        }),
      )
    }
    scanOn()
    await settled()
    expect(figure.scanned).toBe('knobA')
    expect(figure.marks.map((one) => one.value)).toEqual([0.5, 1])
    const button = part(element, '.knobs button[aria-label="scan knob A"]')
    expect(button.getAttribute('aria-pressed')).toBe('true')
    // a press of the button of the card switches it off on the drawing as well
    ;(button as HTMLButtonElement).click()
    await settled()
    expect(figure.scanned).toBe('')
    scanOn()
    await settled()
    scanOn()
    await settled()
    expect(figure.scanned).toBe('')
  })

  it('lays out a page of small panels with a figure as a dashboard', async () => {
    declared = pumped('small', [])
    const element = await shell()
    expect(part(element, '.stage').classList.contains('dashboard')).toBe(true)
    // its card of every knob after the drawing, as on an explorer, its layout the band of a
    // dashboard
    const figure = part(element, 'sbmlsim-figure')
    expect(
      part(element, '.knobs').compareDocumentPosition(figure) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()
    expect(part(element, '.stage').classList.contains('explorer')).toBe(false)
    declared = pumped('regular', [])
    const regular = await shell()
    expect(part(regular, '.stage').classList.contains('dashboard')).toBe(false)
  })
})

describe('the footer of the page below the app', () => {
  it('is laid out and not drawn until the first page is laid out', async () => {
    let gate: () => void = () => undefined
    appGate = new Promise((resolve) => {
      gate = resolve
    })
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    const element = await shell({ variant: 'variantA' })
    const block = part(element, '.page-foot')
    // the app is on its way: the footer would stand under the head of the app
    expect(block.classList.contains('veiled')).toBe(true)
    expect(getComputedStyle(block).visibility).toBe('hidden')
    gate()
    await settled()
    expect(block.classList.contains('veiled')).toBe(true)
    // the frame after the one which lays out the page draws it
    while (frames.length > 0) {
      frames.shift()?.(0)
      await nextTick()
    }
    expect(block.classList.contains('veiled')).toBe(false)
  })
})

describe('the scan of a page', () => {
  /** The app whose second page scans the knob its two panels share over three values. */
  function scanning(on = false): Given {
    const given = app()
    return {
      ...given,
      pages: given.pages.map((page) =>
        page.id === 'pageB'
          ? { ...page, scan: [{ knob: 'knobA', values: [0, 0.5, 1], ...(on ? { on } : {}) }] }
          : page,
      ),
    }
  }

  /** Get a panel the shell placed by its id. */
  function placedPanel(element: AppElement, id: string): Element {
    return part(element, `sbmlsim-panel[panel="${id}"]`)
  }

  /** Get the scan a panel is given, `null` for none. */
  function scanOf(element: AppElement, id: string): Record<string, unknown> | null {
    const text = placedPanel(element, id).getAttribute('scan')
    return text === null ? null : (JSON.parse(text) as Record<string, unknown>)
  }

  /**
   * Press the scan button of a knob of the card, or, for an empty id, the button of the scan which
   * is on, which switches it off.
   */
  async function pick(element: AppElement, knob: string): Promise<void> {
    const button =
      knob === ''
        ? element.shadowRoot.querySelector<HTMLButtonElement>('.knob-scan[aria-pressed="true"]')
        : (element.shadowRoot
            .querySelector<HTMLButtonElement>(`#knob-${knob}`)
            ?.closest('.knob')
            ?.querySelector<HTMLButtonElement>('.knob-scan') ?? null)
    if (button === null) {
      throw new Error(`no scan button of '${knob}'`)
    }
    button.click()
    await settled()
  }

  /** Get the chips of the values of the scan which is drawn. */
  function chips(element: AppElement): HTMLButtonElement[] {
    return [
      ...element.shadowRoot.querySelectorAll<HTMLButtonElement>(
        '.scan-legend:not(.hidden) .scan-chip',
      ),
    ]
  }

  it('offers the scan of the page, off, and says what a scan does in the line of its legend', async () => {
    declared = scanning()
    const element = await shell({ page: 'pageB' })
    // no select of the knob: a scan button beside the control of each knob the page may scan,
    // named by the knob and off
    expect(element.shadowRoot.querySelector('select[name="scan"]')).toBeNull()
    const button = part(element, '.knobs .knob-scan')
    expect(button.getAttribute('aria-label')).toBe('scan knob A')
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(button.getAttribute('type')).toBe('button')
    // no chip of a value no panel draws: the line of the legend says how a scan is switched on
    // instead, so it is never an empty line, and there is no line of a note
    expect(chips(element)).toEqual([])
    expect(part(element, '.scan-hint').textContent).toContain('Scan a knob with')
    expect(part(element, '.scan-hint svg')).toBeTruthy()
    expect(element.shadowRoot.querySelector('.scan-note')).toBeNull()
    expect(scanOf(element, 'panelB')).toBeNull()
    await pick(element, 'knobA')
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(element.shadowRoot.querySelector('.scan-hint')).toBeNull()
    // the chips without the unit, which the name of the knob before them carries; their titles
    // with it
    expect(part(element, '.scan-legend:not(.hidden) .scan-name').textContent.trim()).toBe(
      'knob A [mg]',
    )
    expect(chips(element).map((one) => one.textContent.trim())).toEqual(['0', '0.5', '1'])
    expect(chips(element)[1]?.getAttribute('title')).toBe('knob A [mg] 0.5 mg')
    // the live region says what a scan leaves out
    expect(part(element, '.live').textContent).toContain('No bands and no frozen runs')
    await pick(element, '')
    expect(chips(element)).toEqual([])
    // a page without a scan draws no control of one
    tabs(element)[0]?.click()
    await settled()
    expect(element.shadowRoot.querySelector('.scan')).toBeNull()
  })

  it('gives every panel the scan, which runs as a grid of its values', async () => {
    declared = scanning()
    const element = await shell({ page: 'pageB' })
    calls = []
    await pick(element, 'knobA')
    for (const id of ['panelB', 'panelC']) {
      expect(scanOf(element, id)).toEqual({
        knob: 'knobA',
        values: [0, 0.5, 1],
        shares: [0, 0.5, 1],
        labels: ['0 mg', '0.5 mg', '1 mg'],
        shown: 0,
      })
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    await settled()
    expect(simulations().map((one) => one.grid)).toEqual([
      { knobA: [0, 0.5, 1] },
      { knobA: [0, 0.5, 1] },
    ])
    // the control of the scanned knob takes no movement, and a page of a scan freezes no run
    expect((part(element, '#knob-knobA') as HTMLInputElement).disabled).toBe(true)
    expect(part(element, '[part="settings-freeze"]').getAttribute('aria-disabled')).toBe('true')
    // the Freeze says why as its title
    expect(part(element, '[part="settings-freeze"]').getAttribute('title')).toBe(
      'No bands and no frozen runs while a scan is on.',
    )
  })

  it('switches a value off and on again, the colours of the others kept, the last one never', async () => {
    declared = scanning(true)
    const element = await shell({ page: 'pageB' })
    expect(scanOf(element, 'panelB')?.values).toEqual([0, 0.5, 1])
    chips(element)[1]?.click()
    await settled()
    expect(scanOf(element, 'panelB')).toMatchObject({ values: [0, 1], shares: [0, 1] })
    expect(chips(element)[1]?.getAttribute('aria-pressed')).toBe('false')
    chips(element)[0]?.click()
    await settled()
    chips(element)[2]?.click()
    await settled()
    // the last value which is on stays on
    expect(scanOf(element, 'panelB')).toMatchObject({ values: [1], shares: [1] })
    chips(element)[1]?.click()
    await settled()
    expect(scanOf(element, 'panelB')).toMatchObject({ values: [0.5, 1], shares: [0.5, 1] })
  })

  it('opens with the scan the page declares on, and the Reset of the page goes back to it', async () => {
    declared = scanning(true)
    const element = await shell({ page: 'pageB' })
    expect(part(element, '.knobs .knob-scan').getAttribute('aria-pressed')).toBe('true')
    await pick(element, '')
    expect(scanOf(element, 'panelB')).toBeNull()
    const reset = part(element, '[part="settings-reset"] button') as HTMLButtonElement
    reset.click()
    await settled()
    expect(scanOf(element, 'panelB')?.values).toEqual([0, 0.5, 1])
  })

  it('starts the scan of a page again when the page is shown again', async () => {
    declared = scanning()
    const element = await shell({ page: 'pageB' })
    await pick(element, 'knobA')
    tabs(element)[0]?.click()
    await settled()
    tabs(element)[1]?.click()
    await settled()
    expect(scanOf(element, 'panelB')).toBeNull()
  })

  it('runs no map again when the maps show another value, which is a value of its runs', async () => {
    declared = scanning()
    kindsOf = { panelB: 'map' }
    const element = await shell({ page: 'pageB' })
    await pick(element, 'knobA')
    const map = part(element, '[panel="panelB"]')
    const values = map.getAttribute('values')
    // the card of the settings has no select of what the maps show: the map has it in its time
    // row, and says a pick, which the shell gives every map and live figure of the page
    expect(element.shadowRoot.querySelector('select[name="scan-shown"]')).toBeNull()
    map.dispatchEvent(
      new CustomEvent('sbmlsim-scan-show', { detail: { value: 1 }, bubbles: true, composed: true }),
    )
    await settled()
    // the map is given the value it shows in its scan, and the values of its knobs as they were,
    // so it runs nothing: the values of the scan are all in the run it has
    expect(JSON.parse(map.getAttribute('scan') ?? '{}')).toMatchObject({ shown: 1 })
    expect(map.getAttribute('values')).toBe(values)
  })

  it('draws a scan of more values than a legend lists as a colour bar', async () => {
    const values = Array.from({ length: 11 }, (_, index) => index / 10)
    const given = app()
    declared = {
      ...given,
      pages: given.pages.map((page) =>
        page.id === 'pageB' ? { ...page, scan: [{ knob: 'knobA', values }] } : page,
      ),
    }
    const element = await shell({ page: 'pageB' })
    await pick(element, 'knobA')
    const bar = part(element, '.scan-legend:not(.hidden) .scan-bar')
    expect(
      element.shadowRoot.querySelectorAll('.scan-legend:not(.hidden) .scan-chip'),
    ).toHaveLength(0)
    // a band of the colour of every value, from the first to the last
    expect(bar.querySelectorAll('.scan-band')).toHaveLength(11)
    expect(
      [...inside(bar, '.scan-ends').querySelectorAll('span')].map((one) => one.textContent.trim()),
    ).toEqual(['0 mg', '11 values', '1 mg'])
    expect(bar.getAttribute('aria-label')).toBe('11 values of knob A')
  })

  it('says the control of the scanned knob is scanned, in place of a value no figure draws', async () => {
    declared = scanning()
    const element = await shell({ page: 'pageB' })
    expect(part(element, '.knobs .knob-value').textContent.trim()).toBe('1')
    await pick(element, 'knobA')
    expect(part(element, '.knobs .knob-value').textContent.trim()).toBe('scanned')
    expect(part(element, '#knob-knobA').classList.contains('scanned')).toBe(true)
    expect((part(element, '#knob-knobA') as HTMLInputElement).disabled).toBe(true)
    // the values of the scan as marks on the track of the slider, in their colours, from the
    // minimum to the maximum of the knob
    const marks = [...element.shadowRoot.querySelectorAll<HTMLElement>('.knobs .knob-mark')]
    expect(marks).toHaveLength(3)
    // their colours, which happy-dom does not resolve, are checked end to end (e2e/explorer.spec.ts)
    expect(marks[0]?.style.left).toContain('* 0)')
    expect(marks[2]?.style.left).toContain('* 1)')
    await pick(element, '')
    expect(part(element, '.knobs .knob-value').textContent.trim()).toBe('1')
  })

  it('gives a map the scan and a live figure the value the maps show', async () => {
    declared = scanning()
    kindsOf = { panelC: 'figure' }
    const element = await shell({ page: 'pageB' })
    await pick(element, 'knobA')
    const maps = part(element, 'select[name="scan-shown"]') as HTMLSelectElement
    maps.value = '0.5'
    maps.dispatchEvent(new Event('change'))
    await settled()
    expect(scanOf(element, 'panelB')?.shown).toBe(0.5)
    const figure = part(element, '[panel="panelC"]')
    expect(figure.hasAttribute('scan')).toBe(false)
    expect(figure.getAttribute('values')).toBe('{"knobA":0.5}')
  })
})
