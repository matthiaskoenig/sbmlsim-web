import { readFileSync, writeFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

// `src/contract.ts` is a mirror of the payloads of `python -m sbmlsim.serve`,
// kept by hand, and `src/fixtures/contract.json` is what the endpoint of these
// tests answers - the app, a declaration of a panel with study data, its study
// data and a run of it, the declaration of a population panel and a run of its
// patients at one value of its scan - which `src/contract.test.ts` reads
// through the client.
// This test reads the payloads again from the endpoint and compares them with
// the fixture, so a field the service adds, renames or drops fails here and
// never only in a page; `UPDATE_CONTRACT_FIXTURE=1 npm run e2e -- contract`
// writes the fixture again instead.
//
// What changes from run to run and from machine to machine is fixed or cut:
// the time and the seconds of a run and the version of sbmlsim, and the values
// of the arrays of a run, of which the first three are kept, to six digits (of
// a run of a population every patient, to six digits).

/** The fixture, relative to this file. */
const FIXTURE = new URL('../src/fixtures/contract.json', import.meta.url)
/**
 * The fixture of the population panel the unit tests draw (`src/population.test.ts`): its
 * declaration and the whole answers of every value of its scan, which the second test below reads
 * again and compares, or writes with `UPDATE_CONTRACT_FIXTURE=1`.
 */
const POPULATION_FIXTURE = new URL('../src/fixtures/populationpanel.json', import.meta.url)
/** The model and the panel the fixture is of. */
const MODEL = 'hctz'
const PANEL = 'renal_urine'
/** The model and the population panel the fixture is of. */
const POPULATION_MODEL = 'population'
const POPULATION = 'risk'
/** The values of an array of a run the fixture keeps. */
const KEPT = 3

/** A knob of a declaration, as far as the run of the fixture reads it. */
interface Knob {
  id: string
  default: number
  choices: unknown[]
}

/** Read a route of the endpoint as JSON. */
async function read(
  request: APIRequestContext,
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const answer =
    body === undefined ? await request.get(path) : await request.post(path, { data: body })
  expect(answer.ok(), path).toBe(true)
  return (await answer.json()) as Record<string, unknown>
}

/** Fix what changes from run to run in the provenance of an answer. */
function pinned(provenance: unknown): Record<string, unknown> {
  return {
    ...(provenance as Record<string, unknown>),
    sbmlsim: '0.0.0',
    seconds: 0,
    created: '2026-01-01T00:00:00+00:00',
  }
}

/**
 * The body of a run of a population at one value of its scan: every knob but the knob of the scan
 * at its default, an optional knob unknown (`null`).
 */
function populationBody(population: Record<string, unknown>, value: number): unknown {
  const scan = population.scan as { knob: string }
  const knobs = (population.axes as (Knob & { optional?: boolean })[]).filter(
    (one) => one.id !== scan.knob,
  )
  return {
    values: Object.fromEntries(
      knobs.map((one) => [one.id, one.optional === true ? null : one.default]),
    ),
    scan: value,
  }
}

/** Round the values of an array of numbers to six digits. */
function rounded(values: (number | null)[]): (number | null)[] {
  return values.map((one) => (one === null ? null : Number(one.toPrecision(6))))
}

/** Keep the first values of an array of numbers, to six digits. */
function cut(values: (number | null)[]): (number | null)[] {
  return rounded(values.slice(0, KEPT))
}

test('the payloads of the endpoint are the ones of the contract fixture', async ({ request }) => {
  const path = `/api/models/${MODEL}/panels/${PANEL}`
  const panel = await read(request, path)
  const [gridded, ...fixed] = panel.axes as Knob[]
  if (gridded === undefined) {
    throw new Error(`the panel ${PANEL} has no knob`)
  }
  const run = await read(request, `${path}/simulate`, {
    values: Object.fromEntries(fixed.map((one) => [one.id, one.default])),
    grid: { [gridded.id]: gridded.choices.length },
  })
  run.x = cut(run.x as number[])
  run.curves = Object.fromEntries(
    Object.entries(run.curves as Record<string, (number | null)[][]>).map(([id, rows]) => [
      id,
      rows.map((row) => cut(row)),
    ]),
  )
  run.provenance = pinned(run.provenance)
  // the population panel at the defaults of its knobs, its optional knob unknown (`null`), at the
  // first value of its scan, whose knob takes no value
  const populationPath = `/api/models/${POPULATION_MODEL}/populations/${POPULATION}`
  const population = await read(request, populationPath)
  const scan = population.scan as { values: number[] }
  const populationRun = await read(
    request,
    `${populationPath}/simulate`,
    populationBody(population, scan.values[0] ?? Number.NaN),
  )
  for (const field of ['scalars', 'draws'] as const) {
    populationRun[field] = Object.fromEntries(
      Object.entries(populationRun[field] as Record<string, (number | null)[]>).map(
        // every patient, which the client checks against the patients of the status
        ([id, values]) => [id, rounded(values)],
      ),
    )
  }
  populationRun.provenance = pinned(populationRun.provenance)
  const served = {
    app: await read(request, `/api/models/${MODEL}/app`),
    panel,
    data: await read(request, `${path}/data`),
    run,
    population,
    populationRun,
  }
  if (process.env.UPDATE_CONTRACT_FIXTURE === '1') {
    writeFileSync(FIXTURE, `${JSON.stringify(served, null, 2)}\n`)
  }
  expect(served).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')))
})

test('the population panel of the unit tests is the one the endpoint serves', async ({
  request,
}) => {
  const path = `/api/models/${POPULATION_MODEL}/populations/${POPULATION}`
  const declaration = await read(request, path)
  const answers = []
  for (const value of (declaration.scan as { values: number[] }).values) {
    const answer = await read(request, `${path}/simulate`, populationBody(declaration, value))
    answer.provenance = pinned(answer.provenance)
    answers.push(answer)
  }
  const served = { declaration, answers }
  if (process.env.UPDATE_CONTRACT_FIXTURE === '1') {
    writeFileSync(POPULATION_FIXTURE, `${JSON.stringify(served, null, 2)}\n`)
  }
  const fixture = JSON.parse(readFileSync(POPULATION_FIXTURE, 'utf8')) as typeof served
  // the scalars are compared by the parity rule of what their formula reads (`SCALAR_RULES`), the
  // formulas of the declaration being the ones of the rules; every other number of the answers,
  // the draws among them, is compared by its bits
  const formulas = Object.fromEntries(
    (declaration.scalars as { id: string; formula: string }[]).map((one) => [one.id, one.formula]),
  )
  expect(formulas).toEqual(
    Object.fromEntries(Object.entries(SCALAR_RULES).map(([id, rule]) => [id, rule.formula])),
  )
  for (const [k, answer] of answers.entries()) {
    const scalars = answer.scalars as Record<string, (number | null)[]>
    const fixed = (fixture.answers[k]?.scalars ?? {}) as Record<string, (number | null)[]>
    expect(Object.keys(scalars)).toEqual(Object.keys(fixed))
    for (const [id, values] of Object.entries(scalars)) {
      const expected = fixed[id] ?? []
      const rule = SCALAR_RULES[id]
      expect(rule, `a rule of the scalar ${id}`).toBeDefined()
      expect(values.length, id).toBe(expected.length)
      for (const [i, value] of values.entries()) {
        const other = expected[i] ?? null
        const close =
          value === null || other === null
            ? value === other
            : Math.abs(value - other) <= (rule?.tolerance(other, fixed, i) ?? 0)
        expect(close, `${id}[${String(i)}] ${String(value)} against ${String(other)}`).toBe(true)
      }
    }
    answer.scalars = fixed
  }
  expect(served).toEqual(fixture)
})

/** The relative bound of the loglinear reductions of a scalar formula, the parity rule of the plan. */
const LOGLINEAR_RTOL = 1e-12
/** The spacing of the doubles at 1, the rounding of one operation relative to its result. */
const EPSILON = Number.EPSILON
/**
 * The largest magnitude of the logarithm of a positive double, of the smallest subnormal: the
 * bound of `max |log C|` of the slope rule for any concentration, since an answer carries no curve.
 */
const MAX_LOG = 745

/**
 * The absolute tolerance of a scalar of a patient against the fixture, from the value of the
 * fixture, the scalars of the fixture of the same answer and the index of the patient.
 */
type Tolerance = (expected: number, fixed: Record<string, (number | null)[]>, i: number) => number

/**
 * The parity rule of every scalar of the toy population (`examples/panels/population.py`), by what
 * its formula reads. A scalar which only reduces the output of the engine is compared by its bits,
 * since the integration is bitwise; a loglinear reduction within the bounds of the plan, which one
 * ulp of a logarithm of the fit moves by several ulps of the result; a function of such a scalar
 * within the bound its derivative carries over, plus the ulps of its own `exp`.
 */
const SCALAR_RULES: Record<string, { formula: string; tolerance: Tolerance }> = {
  // `at` reads a row of the output, bitwise; the intercept is within relative 1e-12, which the
  // quotient keeps, plus the rounding of the division
  R15: {
    formula: 'at(C, 15) / loglinear_intercept(C, 2, 15)',
    tolerance: (expected) => Math.abs(expected) * (LOGLINEAR_RTOL + EPSILON),
  },
  // the slope rule: 1e-12 * max(|a|, |b|) + 1e-12 * max |log C| / (t_last - t_first), the window of
  // the formula from 2 to 15 and `max |log C|` bounded by `MAX_LOG`
  pdr: {
    formula: '-loglinear_slope(C, 2, 15)',
    tolerance: (expected) =>
      LOGLINEAR_RTOL * Math.abs(expected) + (LOGLINEAR_RTOL * MAX_LOG) / (15 - 2),
  },
  // dp/dR15 = 4 p (1 - p), so a relative error e of R15 moves p relatively by 4 (1 - p) R15 e,
  // at most 4 R15 e, plus the ulps of `exp` and of the operations of the formula
  p: {
    formula: '1/(1 + exp(-4*(R15 - 0.3)))',
    tolerance: (expected, fixed, i) =>
      Math.abs(expected) *
      (4 * Math.abs(fixed.R15?.[i] ?? 1) * (LOGLINEAR_RTOL + EPSILON) + 8 * EPSILON),
  },
  // the largest row of the output, bitwise
  cmax: { formula: 'max(C)', tolerance: () => 0 },
}
