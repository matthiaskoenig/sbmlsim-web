import { readFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { PanelClient } from './client'

import { CONTRACTS, ContractError, KNOB_ICONS, checkContract, isBinding, kindOf } from './contract'
import type {
  AppDeclaration,
  AppFigure,
  LinearConversion,
  PanelDataResponse,
  PanelDeclaration,
  PopulationDeclaration,
  PopulationRequest,
  PopulationResponse,
  SimulateRequest,
  SimulateResponse,
} from './contract'

// The bodies below are the ones of the contract document of sbmlsim
// (`docs/serve.md`) field for field, with every id of its example replaced by a
// neutral one: a model, a panel, a knob, a curve and a series are data of a
// payload and never of this library. TypeScript checks the names of the fields
// and not their values, so the fixtures stay what they are for, a compile-time
// diff against the document: a field which this library names otherwise, or
// does not name at all, fails to compile here.

const declaration: PanelDeclaration = {
  contract: 'panel/2',
  panel: {
    id: 'panelA',
    title: 'Panel A',
    subtitle: 'the question the panel answers',
    x_label: 'time [hr]',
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
      kind: 'choice',
      min: null,
      max: null,
      steps: 5,
      choices: [
        { label: '12.5 mg', value: 12.5 },
        { label: '25 mg', value: 25.0 },
      ],
      default: 25.0,
      // a knob which names an icon, which a knob without one leaves out
      icon: 'kidney',
    },
    {
      id: 'knobB',
      label: 'knob B',
      target: 'targetB',
      unit: 'dimensionless',
      kind: 'range',
      min: 0.2,
      max: 1.0,
      steps: 3,
      choices: [],
      default: 1.0,
    },
  ],
  curves: [
    { id: '[curveA]', label: 'curve A', unit: 'uM', scale: 'linear', conversion: null },
    { id: 'curveB', label: 'curve B', unit: 'umol', scale: 'linear', conversion: null },
  ],
  data: [
    {
      id: 'seriesA',
      label: 'Study A (single dose)',
      curve: 'curveB',
      dataset: 'StudyA_Tab1A',
      x: 'time',
      y: 'value',
      yerr: null,
      sel: { label: 'seriesA_rows' },
      at: null,
      conversion: '1/(100 g/mole)',
      unit: null,
    },
  ],
  simulation: {
    variant: null,
    end: 120.0,
    points: 2,
    x_unit: 'hr',
    preinit: { paramA: 75.0 },
    derived: {},
    dosing: [],
    uncertainty: null,
    start: 0,
    changes: [],
    output: 'grid',
    times: [],
    steady_state: null,
    time_shift: 0,
  },
  limits: { end: 10000.0, points: 2000, knobs: 8, grid: 64, curves: 16 },
  bands: [{ low: 5.0, high: 15.0, label: 'Therapeutic range' }],
}

const request: SimulateRequest = { values: { knobA: 25.0 }, grid: { knobB: 3 } }

const answer: SimulateResponse = {
  contract: 'panel/2',
  spec_hash: '31f8db7d3d6d14a46ad2a5d1642c36999a6ce89ea1ff9863bb2a97d553642e6d',
  x: [0.0, 1.0, 2.0],
  dims: [{ id: 'knobB', label: 'knob B', unit: 'dimensionless', values: [0.2, 0.6, 1.0] }],
  curves: {
    '[curveA]': [
      [1.727788792509682e-45, 0.4657270384445122, 0.7080096418038107],
      [1.7277887925096822e-45, 0.3916815929135674, 0.5462303310110749],
      [1.727788792509682e-45, 0.34200231622543875, 0.4516395144971838],
    ],
    curveB: [
      [1.6234091601443682e-69, 0.5849593608918757, 2.2902077861891277],
      [4.870219778211929e-69, 1.436210578900252, 5.26572987877097],
      [8.117020126691858e-69, 2.0211049712399904, 7.0914377715035295],
    ],
  },
  units: { x: 'hr', '[curveA]': 'uM', curveB: 'umol' },
  provenance: {
    model: 'm1',
    panel: 'panelA',
    model_sha256: 'e47e40b60ff28f8d3a12b0b99d09482ed3cba8e239dcb5cd9cc14cadae48f82c',
    variant: null,
    engine: 'roadrunner',
    sbmlsim: '0.22.0',
    seconds: 0.07926412999950117,
    created: '2026-11-12T22:41:35.090689+00:00',
  },
  status: { ok: true, points: 3, failed: [] },
  uncertainty: null,
}

const data: PanelDataResponse = {
  contract: 'paneldata/1',
  series: [
    {
      id: 'seriesA',
      label: 'Study A (single dose)',
      x: [0.0, 12.0, 96.0, 168.0],
      y: [0.0, 10.110849848841115, 13.873026536781996, 13.889821968424588],
      yerr: null,
      x_unit: 'hr',
      unit: 'umol',
      count: [1, 1, 1, 1],
    },
  ],
}

const app: AppDeclaration = {
  contract: 'app/1',
  title: 'Model A',
  subtitle: 'what the model is',
  pages: [
    {
      id: 'pageA',
      title: 'Page A',
      panels: ['panelA', 'panelB'],
      scenarios: [],
      size: 'regular',
      figure: false,
      shown: [],
      scan: [{ knob: 'knobA', values: [1, 2], on: true }],
      controls: 'both',
    },
  ],
  variants: [],
  citation: 'Author et al. (2026)',
  doi: '10.0000/zenodo.0000000',
  licenses: ['CC BY-SA 4.0'],
  shared: {
    pageA: [
      {
        knob: {
          id: 'knobA',
          label: 'knob A',
          target: 'targetA',
          unit: 'dimensionless',
          kind: 'choice',
          min: null,
          max: null,
          steps: 5,
          choices: [
            { label: 'low', value: 0.4 },
            { label: 'high', value: 1.0 },
          ],
          default: 1.0,
        },
        panels: [
          { id: 'panelA', title: 'Panel A' },
          { id: 'panelB', title: 'Panel B' },
        ],
      },
    ],
  },
  heads: {
    pageA: [
      { id: 'panelA', title: 'Panel A', subtitle: 'what panel A answers', kind: 'panel' },
      { id: 'panelB', title: 'Panel B', subtitle: 'what panel B answers', kind: 'panel' },
    ],
  },
  variant: 'default',
  figure: null,
  information_figure: null,
}

const population: PopulationDeclaration = {
  contract: 'populationpanel/1',
  panel: { id: 'populationA', title: 'Population A', subtitle: 'what population A answers' },
  axes: [
    {
      id: 'knobA',
      label: 'knob A',
      target: 'targetA',
      unit: 'kg',
      kind: 'range',
      min: 30,
      max: 140,
      steps: 5,
      choices: [],
      default: 75,
    },
    {
      id: 'knobB',
      label: 'knob B',
      target: null,
      unit: 'ml',
      kind: 'range',
      min: 500,
      max: 3000,
      steps: 5,
      choices: [],
      default: 1500,
      optional: true,
    },
  ],
  simulation: {
    variant: null,
    start: 0,
    end: 15,
    points: 200,
    x_unit: null,
    preinit: {},
    derived: {},
    dosing: [],
    uncertainty: null,
    changes: [],
    output: 'times',
    times: [0, 2, 15],
    steady_state: null,
    time_shift: 0,
  },
  population: {
    n: 16,
    seed: 36,
    draws: [
      { kind: 'lognormal', name: 'drawA', s: 0.25, scale: 1 },
      { kind: 'normal', name: 'drawB', mean: 'knobA / 2', sd: 1 },
      {
        kind: 'multivariate_normal',
        names: ['drawC', 'drawD'],
        by: {
          knob: 'knobA',
          edges: [50],
          tables: [
            {
              mean: [20, 20],
              covariance: [
                [16, 6],
                [6, 25],
              ],
            },
            {
              mean: [18, 17],
              covariance: [
                [14, 5],
                [5, 20],
              ],
            },
          ],
        },
        table: null,
      },
    ],
    measured: [{ name: 'drawC', value: 'knobB / knobA', cv: 0.05 }],
    targets: { targetB: 'drawA', targetC: 'drawC / 1000' },
  },
  scan: { knob: 'knobA', values: [40, 75, 110] },
  scalars: [
    { id: 'scalarA', formula: 'max(curveA)', unit: 'ng/ml', label: 'scalar A' },
    { id: 'scalarB', formula: '1 / scalarA', unit: null, label: null },
  ],
  plots: [
    { kind: 'box', scalar: 'scalarA', y_label: '', y_min: null, y_max: null },
    { kind: 'histogram', draw: 'drawA', bins: 20, x_label: '' },
  ],
  limits: {
    draws: 256,
    scalars: 8,
    scan_values: 16,
    coordinates: 3,
    bins: 100,
    knobs: 16,
  },
}

const populationRequest: PopulationRequest = {
  values: { knobB: null },
  scan: 40,
  variant: 'default',
}

const populationAnswer: PopulationResponse = {
  contract: 'populationresult/1',
  spec_hash: 'c'.repeat(64),
  scan: 40,
  // the second patient failed; the third integrated and its second scalar is undefined
  scalars: { scalarA: [1.5, null, 0], scalarB: [0.5, null, null] },
  draws: { drawA: [1.1, null, 0.9] },
  units: { scalarA: 'ng/ml', scalarB: null },
  provenance: {
    model: 'modelA',
    panel: 'populationA',
    model_sha256: 'b'.repeat(64),
    variant: 'default',
    engine: 'core',
    sbmlsim: '0.0.0',
    seconds: 0.01,
    created: '2026-12-02T00:00:00+00:00',
  },
  status: { ok: false, patients: 3, failed: [1] },
}

const figure: AppFigure = {
  svg: '<svg/>',
  title: 'The model',
  credit: '',
  panels: { 'li/sub:gli': ['li_gli'] },
  knobs: {},
  values: {},
}

describe('the contracts', () => {
  it('names the version of each of them', () => {
    expect(CONTRACTS).toEqual({
      panel: 'panel/2',
      data: 'paneldata/1',
      app: 'app/1',
      map: 'mappanel/1',
      live: 'livefigure/2',
      population: 'populationpanel/1',
      populationResult: 'populationresult/1',
    })
  })

  it('reads a population as a part of its own kind', () => {
    expect(kindOf({ id: 'a', title: 'A', subtitle: '', kind: 'population' })).toBe('population')
    expect(kindOf({ id: 'a', title: 'A', subtitle: '', kind: 'map' })).toBe('map')
    expect(kindOf(undefined)).toBe('panel')
  })

  it('refuses a population of another version, naming both', () => {
    expect(() => {
      checkContract(population, CONTRACTS.population)
      checkContract(populationAnswer, CONTRACTS.populationResult)
    }).not.toThrow()
    expect(() => {
      checkContract({ contract: 'populationpanel/2' }, CONTRACTS.population)
    }).toThrow(/populationpanel\/2.*populationpanel\/1/)
    expect(() => {
      checkContract(population, CONTRACTS.populationResult)
    }).toThrow(/populationpanel\/1.*populationresult\/1/)
    expect(() => {
      checkContract(
        { ...populationAnswer, contract: 'populationresult/0' },
        CONTRACTS.populationResult,
      )
    }).toThrow(ContractError)
    expect(populationRequest.values).toEqual({ knobB: null })
  })

  it('types the bodies of an endpoint', () => {
    expect(() => {
      checkContract(declaration, CONTRACTS.panel)
      checkContract(answer, CONTRACTS.panel)
      checkContract(data, CONTRACTS.data)
      checkContract(app, CONTRACTS.app)
    }).not.toThrow()
    expect(declaration.limits.knobs).toBe(8)
    expect(answer.dims[0]?.values).toEqual([0.2, 0.6, 1.0])
    expect(request.grid).toEqual({ knobB: 3 })
    expect(app.pages[0]?.panels).toEqual([declaration.panel.id, 'panelB'])
    expect(app.shared.pageA?.[0]?.panels.map((one) => one.id)).toEqual(app.pages[0]?.panels)
    expect(app.heads.pageA?.map((one) => one.id)).toEqual(app.pages[0]?.panels)
  })

  it('reads the limits of the endpoint and not its own', () => {
    expect(Object.keys(declaration.limits).sort()).toEqual([
      'curves',
      'end',
      'grid',
      'knobs',
      'points',
    ])
  })

  it('states no unit as null on both contracts', () => {
    expect(declaration.data[0]?.unit).toBeNull()
    expect(data.series[0]?.unit).toBe(answer.units.curveB)
    expect(data.series[0]?.x_unit).toBe(answer.units.x)
  })

  it('selects the rows of a series without a value in a column by null', () => {
    const series = declaration.data[0]
    if (series === undefined) {
      throw new Error('the declaration has no series')
    }
    // a series of the rows which carry no individual: TypeScript checks that the selection takes
    // null for a column, as sbmlsim writes it
    const missing: PanelDeclaration['data'][number] = { ...series, sel: { individual: null } }
    expect(missing.sel).toEqual({ individual: null })
  })
})

describe('the bindings of a live figure', () => {
  const base = { element: 'e0', x: 'time', y: '[S]', unit: null, yerr: null }

  it('refuses a live figure of livefigure/1, naming both versions', () => {
    expect(() => {
      checkContract({ contract: 'livefigure/1' }, CONTRACTS.live)
    }).toThrow(/livefigure\/1.*livefigure\/2|livefigure\/2.*livefigure\/1/)
  })

  it('accepts a binding of a simulation and a binding of points', () => {
    expect(isBinding({ ...base, simulation: 's' })).toBe(true)
    expect(isBinding({ ...base, simulation: 's', points: null, at: null })).toBe(true)
    // the service writes the points of a binding of a simulation as an empty list
    expect(isBinding({ ...base, simulation: 's', points: [], at: null })).toBe(true)
    expect(isBinding({ ...base, simulation: null, points: ['a', 'b'], at: 4 })).toBe(true)
  })

  it('refuses a binding of neither a simulation nor valid points', () => {
    expect(isBinding({ ...base, simulation: null })).toBe(false)
    expect(isBinding({ ...base, simulation: null, points: [], at: 4 })).toBe(false)
    expect(isBinding({ ...base, simulation: null, points: ['a'] })).toBe(false)
    expect(isBinding({ ...base, simulation: null, points: ['a'], at: Number.NaN })).toBe(false)
    expect(isBinding({ ...base, simulation: null, points: [1], at: 4 })).toBe(false)
    expect(isBinding({ ...base, simulation: 's', y: 3 })).toBe(false)
    expect(isBinding({ ...base, simulation: 's', points: ['a'], at: 4 })).toBe(false)
    expect(isBinding({ ...base, simulation: 's', at: 4 })).toBe(false)
  })
})

describe('checkContract', () => {
  it('accepts a body of the expected contract', () => {
    expect(() => {
      checkContract({ contract: 'panel/2' }, CONTRACTS.panel)
    }).not.toThrow()
  })

  it('accepts a body which grew a field within its version', () => {
    expect(() => {
      checkContract({ contract: 'paneldata/1', series: [], added: 1 }, CONTRACTS.data)
    }).not.toThrow()
  })

  it('rejects a body of another contract version', () => {
    expect(() => {
      checkContract({ contract: 'panel/2' }, 'panel/1')
    }).toThrow(ContractError)
    expect(() => {
      checkContract({ contract: 'panel/3' }, CONTRACTS.panel)
    }).toThrow(ContractError)
  })

  it('refuses every earlier version, naming the one received and the one expected', () => {
    // no reading of an older payload: a panel of panel/1, of a service or a bundle of sbmlsim
    // 0.65.1 or earlier, is refused as every other version
    expect(() => {
      checkContract({ contract: 'panel/1' }, CONTRACTS.panel)
    }).toThrow("The payload is of the contract 'panel/1' and not of 'panel/2'.")
    expect(() => {
      checkContract({ contract: 'panel/3' }, CONTRACTS.panel)
    }).toThrow("The payload is of the contract 'panel/3' and not of 'panel/2'.")
    // and so is an earlier version of every other contract the library reads
    expect(() => {
      checkContract({ contract: 'livefigure/1' }, CONTRACTS.live)
    }).toThrow("The payload is of the contract 'livefigure/1' and not of 'livefigure/2'.")
    for (const [name, version] of Object.entries(CONTRACTS)) {
      const [kind] = version.split('/')
      expect(() => {
        checkContract({ contract: `${kind ?? ''}/0` }, version)
      }, name).toThrow(ContractError)
    }
  })

  it('rejects a body which carries no contract', () => {
    expect(() => {
      checkContract({}, CONTRACTS.data)
    }).toThrow(ContractError)
    expect(() => {
      checkContract(null, CONTRACTS.app)
    }).toThrow(ContractError)
  })

  it('names the version it got and the one it expected', () => {
    try {
      checkContract({ contract: 'app/2' }, CONTRACTS.app)
      expect.unreachable('a body of another version is refused')
    } catch (error) {
      expect(error).toBeInstanceOf(ContractError)
      expect((error as ContractError).contract).toBe('app/2')
      expect((error as ContractError).expected).toBe('app/1')
      expect((error as ContractError).message).toContain('app/2')
    }
  })

  it('says of a contract which is no version what it carries', () => {
    const messages = [
      { body: { contract: 2 }, says: 'carries 2 as its contract' },
      { body: { contract: null }, says: 'carries null as its contract' },
      { body: { contract: { version: 1 } }, says: 'carries an object as its contract' },
      { body: {}, says: 'carries no contract' },
    ]
    for (const { body, says } of messages) {
      try {
        checkContract(body, CONTRACTS.panel)
        expect.unreachable('a body which is of no version is refused')
      } catch (error) {
        expect(error).toBeInstanceOf(ContractError)
        expect((error as ContractError).message).toContain(says)
        expect((error as ContractError).message).toContain('panel/2')
      }
    }
    expect(new ContractError(2, CONTRACTS.panel).contract).toBe(2)
  })
})

/**
 * The payloads of a live endpoint, `src/fixtures/contract.json`, which
 * `e2e/contract.spec.ts` compares with what the endpoint of the end to end
 * tests serves of `examples.panels.hctz` of sbmlsim: the app, a declaration
 * with study data, its data and a run of it; and of `examples.panels.population`
 * the declaration of a population panel and a run of its patients.
 */
const served = JSON.parse(
  readFileSync(new URL('./fixtures/contract.json', import.meta.url), 'utf8'),
) as Record<
  'app' | 'panel' | 'data' | 'run' | 'population' | 'populationRun',
  Record<string, unknown>
>

describe('the payloads of the service', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** A client which reads every route from the fixture. */
  function client(): PanelClient {
    vi.stubGlobal('fetch', (url: string) => {
      const path = url.split('?')[0] ?? ''
      const body = path.includes('/populations/')
        ? path.endsWith('/simulate')
          ? served.populationRun
          : served.population
        : path.endsWith('/app')
          ? served.app
          : path.endsWith('/simulate')
            ? served.run
            : path.endsWith('/data')
              ? served.data
              : served.panel
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })
    })
    return new PanelClient('https://endpoint.example.org')
  }

  it('are read by the client as the contracts this library speaks', async () => {
    // the client checks the version and the shape of every payload, so a field
    // the service renamed or dropped is a failure of the read here
    const reader = client()
    const app = await reader.app('hctz')
    const panel = await reader.panel('hctz', 'renal_urine')
    const data = await reader.data('hctz', 'renal_urine')
    const run = await reader.simulate('hctz', 'renal_urine', {})
    expect(app.pages.length).toBeGreaterThan(0)
    expect(panel.axes.length).toBeGreaterThan(0)
    expect(panel.data.length).toBeGreaterThan(0)
    expect(data.length).toBeGreaterThan(0)
    expect(run.dims.length).toBe(1)
  })

  it('read the population payloads through the client', async () => {
    const reader = client()
    const declared = await reader.population('population', 'risk')
    expect(declared.scan.values.length).toBeGreaterThan(0)
    expect(declared.axes.some((one) => one.optional === true)).toBe(true)
    // a knob which is not optional carries no `optional`, as on every panel before populations
    expect(declared.axes.filter((one) => 'optional' in one).every((one) => one.optional)).toBe(true)
    const run = await reader.simulatePopulation('population', 'risk', {
      scan: declared.scan.values[0] ?? 0,
    })
    expect(Object.keys(run.scalars)).toEqual(declared.scalars.map((one) => one.id))
    expect(run.status.failed).toEqual([])
    const keys = (value: unknown): string[] => Object.keys(value as object).sort()
    expect(keys(served.population)).toEqual(keys(population))
    expect(keys(served.population.panel)).toEqual(keys(population.panel))
    expect(keys(served.population.population)).toEqual(keys(population.population))
    expect(keys(served.population.scan)).toEqual(keys(population.scan))
    expect(keys(served.population.limits)).toEqual(keys(population.limits))
    expect(keys(served.population.simulation)).toEqual(keys(population.simulation))
    expect(keys((served.population.scalars as unknown[])[0])).toEqual(keys(population.scalars[0]))
    for (const plot of served.population.plots as { kind: string }[]) {
      const declaredPlot = population.plots.find((one) => one.kind === plot.kind)
      expect(keys(plot)).toEqual(keys(declaredPlot))
    }
    const draws = (served.population.population as { draws: { kind: string }[] }).draws
    for (const draw of draws) {
      const typed = population.population.draws.find((one) => one.kind === draw.kind)
      expect(keys(draw)).toEqual(keys(typed))
    }
    expect(keys(served.populationRun)).toEqual(keys(populationAnswer))
    expect(keys(served.populationRun.status)).toEqual(keys(populationAnswer.status))
    expect(keys(served.populationRun.provenance)).toEqual(keys(populationAnswer.provenance))
  })

  it('types the conversion of a curve as the service writes it', () => {
    const conversion: LinearConversion = { factor: -100, offset: 100, unit: null }
    expect(Object.keys(conversion).sort()).toEqual(['factor', 'offset', 'unit'])
    for (const curve of served.panel.curves as { conversion: unknown }[]) {
      expect(curve.conversion === null || typeof curve.conversion === 'object').toBe(true)
    }
  })

  it('name an icon of the contract on a knob which names one and none on another', () => {
    const axes = served.panel.axes as Record<string, unknown>[]
    const named = axes.filter((one) => 'icon' in one)
    expect(named.length).toBeGreaterThan(0)
    for (const one of named) {
      expect(KNOB_ICONS as readonly unknown[]).toContain(one.icon)
    }
    // a knob without an icon carries no key, not a `null`
    expect(axes.every((one) => one.icon !== null)).toBe(true)
  })

  it('carry every field of the types of the contract and no other', () => {
    // the keys the service writes are the keys the types name, at every level
    // the renderer reads
    const keys = (value: unknown): string[] => Object.keys(value as object).sort()
    expect(keys(served.panel)).toEqual(keys(declaration))
    expect(keys(served.panel.panel)).toEqual(keys(declaration.panel))
    expect(keys(served.panel.simulation)).toEqual(keys(declaration.simulation))
    expect(keys(served.panel.limits)).toEqual(keys(declaration.limits))
    expect(keys((served.panel.axes as unknown[])[0])).toEqual(keys(declaration.axes[0]))
    expect(keys((served.panel.curves as unknown[])[0])).toEqual(keys(declaration.curves[0]))
    expect(keys((served.panel.data as unknown[])[0])).toEqual(keys(declaration.data[0]))
    expect(keys(served.run)).toEqual(keys(answer))
    expect(keys(served.run.provenance)).toEqual(keys(answer.provenance))
    expect(keys(served.run.status)).toEqual(keys(answer.status))
    expect(keys(served.data)).toEqual(keys(data))
    expect(keys((served.data.series as unknown[])[0])).toEqual(keys(data.series[0]))
    expect(keys(served.app)).toEqual(keys(app))
    // a page without a scan carries no `scan`, as it did before scans; one with a scan carries
    // the knob and the values of every scan, and `on` for the scan it opens with
    const withoutScan = (value: unknown): string[] => keys(value).filter((one) => one !== 'scan')
    for (const page of served.app.pages as Record<string, unknown>[]) {
      expect(withoutScan(page)).toEqual(withoutScan(app.pages[0]))
      for (const scan of (page.scan ?? []) as unknown[]) {
        expect(keys(scan).filter((one) => one !== 'on')).toEqual(['knob', 'values'])
      }
    }
    expect((served.app.pages as Record<string, unknown>[]).some((page) => 'scan' in page)).toBe(
      true,
    )
    // the fixture is the app of a model without a figure, so the keys of one are pinned here
    expect(keys(figure)).toEqual(['credit', 'knobs', 'panels', 'svg', 'title', 'values'])
  })
})
