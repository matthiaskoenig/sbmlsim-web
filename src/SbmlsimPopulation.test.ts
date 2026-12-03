// @vitest-environment happy-dom
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

import { createCompiler } from 'sbmlsim-core/compile'
import { attachFigure } from 'sbmlsim-core/figure'
import { createPanelEndpoint } from 'sbmlsim-core/panels'
import type { PanelEndpoint } from 'sbmlsim-core/panels'
import { loadPlot } from 'sbmlsim-core/plot'
import { boxStats, histogram } from 'sbmlsim-core/summary'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import { FAILURE_MESSAGES, registerEndpoint } from './client'
import { CONTRACTS } from './contract'
import type { PopulationDeclaration, PopulationRequest, PopulationResponse } from './contract'
import { POPULATION_TAG } from './index'
import { NO_SUMMARIES } from './population'
import type { SbmlsimPartHTMLElement } from './index'
import { registerRenderer, resetRenderer } from './renderer'
import type { FigureHandle, Plot } from './renderer'

// The element on the endpoint of sbmlsim-core (`createPanelEndpoint` of `sbmlsim-core/panels`) of
// the bundle of the population toy of sbmlsim (`src/fixtures/population-bundle`, the fixture
// `js/test/fixtures/population-bundle` of sbmlsim-core 738b3e1), registered as `local:population`
// and simulated on worker threads; the figures are drawn by the real renderer. A gate in front of
// the endpoint holds the answers of a test back and refuses a value of the scan where a test asks.

/** The contract of the bundle of the panel endpoint the fixture is written in. */
const BUNDLE_CONTRACT = 'panelbundle/5'

/** The endpoint of the page as the element names it. */
const ENDPOINT = 'local:population'

/** The bundle copied into a directory of the tests with its models compiled, and the endpoint. */
let directory = ''
let core: PanelEndpoint | null = null
let plot: Plot
/** The declaration of the population `risk` of the bundle. */
let declaration: PopulationDeclaration

/** A request the endpoint got: its body, its signal and whether it was held back. */
interface Asked {
  body: PopulationRequest
  signal: AbortSignal | null
}

/** The requests of runs, in the order they came. */
let asked: Asked[] = []
/** The answers the endpoint gave, by the JSON of the body of their request. */
let answered = new Map<string, PopulationResponse>()
/** Whether the gate holds every answer back until `release`. */
let holding = false
/** The answers the gate holds back. */
let held: (() => void)[] = []
/** The values of the scan whose runs the gate refuses with a reason, by the value. */
let refusing = new Map<number, string>()
/** Whether no run reaches the endpoint, a failure of the network of every value. */
let unreachable = false
/** Changes every answer of the endpoint before the element gets it, `null` for none. */
let changing: ((answer: PopulationResponse) => PopulationResponse) | null = null
/** The specs the renderer was given, in their order. */
let drawn: Record<string, unknown>[] = []

/**
 * Compile the population SBML of every model of the bundle into its directory, as
 * `sbmlsim-core compile` does, with the compiler of the npm package.
 */
async function compileModels(bundleDir: string): Promise<void> {
  const compilerPath = fileURLToPath(import.meta.resolve('sbmlsim-core/runtime/compiler.wasm'))
  const compiler = await createCompiler({ compiler: new Uint8Array(readFileSync(compilerPath)) })
  const bundle = JSON.parse(readFileSync(join(bundleDir, 'bundle.json'), 'utf8')) as {
    models: Record<string, { compiled: string }>
  }
  for (const entry of Object.values(bundle.models)) {
    const model = join(bundleDir, entry.compiled)
    const { wasm, description } = compiler.compile(readFileSync(join(model, 'model.xml'), 'utf8'))
    writeFileSync(join(model, 'model.wasm'), wasm)
    writeFileSync(join(model, 'model.json'), JSON.stringify(description))
  }
}

/** `fetch` of the `file:` urls of the bundle and the runtime, which node's `fetch` has none of. */
async function fileFetch(url: string | URL): Promise<Response> {
  try {
    return new Response(await readFile(fileURLToPath(new URL(url))))
  } catch {
    return new Response('', { status: 404 })
  }
}

/** Answer a request of the element: through the gate to the endpoint of sbmlsim-core. */
async function gate(url: string, init: RequestInit): Promise<Response> {
  if (core === null) {
    throw new Error('no endpoint')
  }
  if (!url.includes('/simulate')) {
    return core(url, init)
  }
  const body = JSON.parse(init.body as string) as PopulationRequest
  asked.push({ body, signal: init.signal ?? null })
  if (unreachable) {
    if (holding) {
      await new Promise<void>((resolve) => held.push(resolve))
    }
    throw new TypeError('Failed to fetch')
  }
  const reason = refusing.get(body.scan)
  const response =
    reason === undefined
      ? await core(url, init)
      : new Response(JSON.stringify({ detail: reason }), {
          status: 422,
          headers: { 'content-type': 'application/json' },
        })
  let answer: PopulationResponse | null = null
  if (response.ok) {
    answer = (await response.clone().json()) as PopulationResponse
    if (changing !== null) {
      answer = changing(answer)
    }
    answered.set(JSON.stringify(body), answer)
  }
  if (holding) {
    await new Promise<void>((resolve) => held.push(resolve))
  }
  return answer === null || changing === null
    ? response
    : new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } })
}

beforeAll(async () => {
  // the copy of the fixture of sbmlsim-core is of the contracts this library reads, so a move of
  // a contract fails here, loudly, rather than a test of the element in a way of its own
  const bundle = JSON.parse(
    readFileSync(resolve('src/fixtures/population-bundle/bundle.json'), 'utf8'),
  ) as { contract: string; answers: Record<string, { populations: Record<string, unknown> }> }
  expect(bundle.contract).toBe(BUNDLE_CONTRACT)
  for (const answers of Object.values(bundle.answers)) {
    for (const one of Object.values(answers.populations)) {
      expect((one as { declaration: { contract: string } }).declaration.contract).toBe(
        CONTRACTS.population,
      )
    }
  }
  directory = mkdtempSync(join(tmpdir(), 'sbmlsim-web-population-'))
  cpSync(resolve('src/fixtures/population-bundle'), directory, { recursive: true })
  await compileModels(directory)
  const runtime = (file: string): URL =>
    new URL(import.meta.resolve(`sbmlsim-core/runtime/${file}`))
  core = createPanelEndpoint({
    bundle: pathToFileURL(join(directory, 'bundle.json')),
    runtime: { engine: runtime('engine.wasm'), mathlib: runtime('mathlib.wasm') },
    workers: 2,
    createWorker: (url: URL) => new Worker(url),
    fetch: fileFetch,
  })
  registerEndpoint(ENDPOINT, gate)
  const plotPath = fileURLToPath(import.meta.resolve('sbmlsim-core/runtime/plot.wasm'))
  plot = await loadPlot(new Uint8Array(readFileSync(plotPath)))
  const read = await core(`${ENDPOINT}/api/models/population/populations/risk`, { method: 'GET' })
  declaration = (await read.json()) as PopulationDeclaration
}, 60_000)

afterAll(() => {
  core?.close()
  rmSync(directory, { recursive: true, force: true })
})

afterEach(() => {
  document.body.replaceChildren()
  asked = []
  answered = new Map()
  holding = false
  for (const one of held) {
    one()
  }
  held = []
  refusing = new Map()
  unreachable = false
  changing = null
  drawn = []
  resetRenderer()
})

/** The renderer of the page, which records every spec it is given. */
function recording(): void {
  registerRenderer({
    plot,
    attachFigure: (box, given, spec, options): FigureHandle => {
      drawn.push(spec as Record<string, unknown>)
      const handle = attachFigure(box, given, spec, options)
      return {
        update: (next: object) => {
          drawn.push(next as Record<string, unknown>)
          handle.update(next)
        },
        dispose: () => {
          handle.dispose()
        },
      }
    },
    boxStats,
    histogram,
  })
}

/** Let the element catch up with what happened. */
async function tick(): Promise<void> {
  await Promise.resolve()
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Wait until a condition holds, within some seconds. */
async function until(condition: () => boolean, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms
  while (!condition()) {
    if (Date.now() > end) {
      throw new Error(`waited in vain for ${what}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
    await nextTick()
  }
  await tick()
}

/** Put a population panel in the page and let it read its declaration. */
async function population(): Promise<SbmlsimPartHTMLElement> {
  recording()
  const element = document.createElement(POPULATION_TAG)
  element.setAttribute('endpoint', ENDPOINT)
  element.setAttribute('model', 'population')
  element.setAttribute('panel', 'risk')
  element.setAttribute('timeout', '30000')
  element.setAttribute('auto', '')
  document.body.append(element)
  await until(() => asked.length > 0, 'the first request')
  return element
}

/** The shadow root of an element. */
function root(element: HTMLElement): ShadowRoot {
  if (element.shadowRoot === null) {
    throw new Error('the element has no shadow root')
  }
  return element.shadowRoot
}

/** The text of the progress line. */
function progress(element: HTMLElement): string {
  return (
    root(element).querySelector('[part=progress]')?.textContent.replace(/\s+/g, ' ').trim() ?? ''
  )
}

/** The box element of the plot of a scalar in a spec, `undefined` for none. */
function boxesOf(
  spec: Record<string, unknown> | undefined,
  scalar: string,
): { positions: number[]; stats: unknown[] } | undefined {
  const plots = (spec?.plots ?? []) as { id: string; elements: Record<string, unknown>[] }[]
  const element = plots
    .find((one) => one.id === `box-${scalar}`)
    ?.elements.find((one) => one.kind === 'box')
  return element as { positions: number[]; stats: unknown[] } | undefined
}

/** The value of the run a body names: the answer of the endpoint to it. */
function answerTo(body: PopulationRequest): PopulationResponse {
  const answer = answered.get(JSON.stringify(body))
  if (answer === undefined) {
    throw new Error(`no answer to ${JSON.stringify(body)}`)
  }
  return answer
}

/** Move the slider of a knob to a value and release it. */
async function moveKnob(element: HTMLElement, knob: string, value: number): Promise<void> {
  const slider = root(element).querySelector<HTMLInputElement>(`#knob-${knob}`)
  if (slider === null) {
    throw new Error(`no slider of ${knob}`)
  }
  slider.value = String(value)
  slider.dispatchEvent(new Event('input', { bubbles: true }))
  slider.dispatchEvent(new Event('change', { bubbles: true }))
  await tick()
}

/** The switch of the unknown state of an optional knob. */
function unknownSwitch(element: HTMLElement, knob: string): HTMLInputElement {
  const found = root(element).querySelector<HTMLInputElement>(`#knob-${knob}-unknown`)
  if (found === null) {
    throw new Error(`no unknown switch of ${knob}`)
  }
  return found
}

describe('the population panel', () => {
  it('boxes appear per answer', async () => {
    holding = true
    const element = await population()
    const values = declaration.scan.values
    await until(() => held.length === Math.min(4, values.length), 'the requests in flight')
    // the knobs of the panel without the knob of the scan
    const knobs = [...root(element).querySelectorAll('.knob-label')].map((one) =>
      one.textContent.trim(),
    )
    expect(knobs.some((one) => one.startsWith('resection'))).toBe(false)
    expect(knobs.some((one) => one.startsWith('liver volume'))).toBe(true)
    expect(progress(element)).toContain(`0 of ${String(values.length)} values`)
    // every answer draws the box of its value at once
    const scalar = declaration.plots.find((one) => one.kind === 'box')
    if (scalar?.kind !== 'box') {
      throw new Error('no box plot')
    }
    for (let count = 1; count <= values.length; count += 1) {
      held.shift()?.()
      await until(
        () => (boxesOf(drawn.at(-1), scalar.scalar)?.positions.length ?? 0) === count,
        `${String(count)} boxes`,
      )
      expect(progress(element)).toContain(`${String(count)} of ${String(values.length)} values`)
    }
    const last = boxesOf(drawn.at(-1), scalar.scalar)
    expect(last?.stats).toEqual(
      asked.map((one) => boxStats(answerTo(one.body).scalars[scalar.scalar] ?? [])),
    )
    // one box per value of the scan, at most four requests at once, each with its value
    expect(asked.map((one) => one.body.scan)).toEqual(values)
    expect(progress(element)).toMatch(/0 of \d+ runs failed/)
    expect(root(element).querySelector('.plots')?.getAttribute('aria-busy')).toBe('false')
  }, 60_000)

  it('a knob change aborts and never draws a stale box', async () => {
    holding = true
    const element = await population()
    const values = declaration.scan.values
    await until(() => held.length === values.length, 'the requests of the first state')
    const first = asked.slice()
    // a knob moves while every request of the first state is in flight
    await moveKnob(element, 'bw', 140)
    for (const one of first) {
      expect(one.signal?.aborted).toBe(true)
    }
    await until(() => asked.length === 2 * values.length, 'the requests of the second state')
    const second = asked.slice(values.length)
    expect(second.every((one) => one.body.values?.bw === 140)).toBe(true)
    const specs = drawn.length
    // the answers of the first state arrive after it was left: none of them draws
    for (const release of held.splice(0, values.length)) {
      release()
    }
    await tick()
    await tick()
    const scalar = declaration.plots.find((one) => one.kind === 'box')
    if (scalar?.kind !== 'box') {
      throw new Error('no box plot')
    }
    for (const spec of drawn.slice(specs)) {
      expect(boxesOf(spec, scalar.scalar)?.positions ?? []).toEqual([])
    }
    // the second state draws its own boxes
    holding = false
    for (const release of held.splice(0)) {
      release()
    }
    await until(
      () => (boxesOf(drawn.at(-1), scalar.scalar)?.positions.length ?? 0) === values.length,
      'the boxes of the second state',
    )
    expect(boxesOf(drawn.at(-1), scalar.scalar)?.stats).toEqual(
      second.map((one) => boxStats(answerTo(one.body).scalars[scalar.scalar] ?? [])),
    )
    for (const spec of drawn.slice(specs)) {
      const stats = boxesOf(spec, scalar.scalar)?.stats ?? []
      for (const box of stats) {
        expect(
          first.some(
            (one) =>
              answered.has(JSON.stringify(one.body)) &&
              JSON.stringify(boxStats(answerTo(one.body).scalars[scalar.scalar] ?? [])) ===
                JSON.stringify(box),
          ),
        ).toBe(false)
      }
    }
  }, 60_000)

  it('the unknown switch sends null', async () => {
    const element = await population()
    const values = declaration.scan.values
    await until(() => asked.length === values.length, 'the requests of the first state')
    // an optional knob is unknown at first: the switch is on, its slider takes no movement
    const toggle = unknownSwitch(element, 'liver_volume')
    expect(toggle.checked).toBe(true)
    expect(toggle.getAttribute('role')).toBe('switch')
    expect(toggle.getAttribute('aria-label')).toBe('liver volume unknown')
    expect(root(element).querySelector<HTMLInputElement>('#knob-liver_volume')?.disabled).toBe(true)
    expect(asked.every((one) => one.body.values?.liver_volume === null)).toBe(true)
    // a knob which is not optional has no switch
    expect(root(element).querySelector('#knob-bw-unknown')).toBeNull()
    // known: its value is sent, the default first
    toggle.click()
    await tick()
    await until(() => asked.length === 2 * values.length, 'the requests of the known state')
    expect(asked.slice(values.length).every((one) => one.body.values?.liver_volume === 1500)).toBe(
      true,
    )
    // a known value at the lower bound of the knob is known, not unknown
    await moveKnob(element, 'liver_volume', 500)
    await until(() => asked.length === 3 * values.length, 'the requests at the lower bound')
    expect(
      asked.slice(2 * values.length).every((one) => one.body.values?.liver_volume === 500),
    ).toBe(true)
    // unknown again: `null`
    unknownSwitch(element, 'liver_volume').click()
    await tick()
    await until(() => asked.length === 4 * values.length, 'the requests of the unknown state')
    expect(
      asked.slice(3 * values.length).every((one) => one.body.values?.liver_volume === null),
    ).toBe(true)
  }, 60_000)

  it('says unknown once, by the switch, and shows no value of an unknown knob', async () => {
    const element = await population()
    await until(() => asked.length === declaration.scan.values.length, 'the first state')
    const readouts = [...root(element).querySelectorAll('.knob-readout')]
    expect(readouts.length).toBeGreaterThan(1)
    for (const readout of readouts) {
      // the value alone is the text of the output, the rooms are unseen and unheard beside it,
      // and no room is the word, which no readout shows
      const rooms = [...readout.querySelectorAll('.knob-room')]
      expect(rooms.map((one) => one.textContent)).not.toContain('unknown')
      expect(rooms.every((one) => one.getAttribute('aria-hidden') === 'true')).toBe(true)
    }
    expect(root(element).querySelector('output[for="knob-bw"]')?.textContent).toBe('75')
    expect(root(element).querySelector('output[for="knob-liver_volume"]')?.textContent).toBe('')
    const knob = root(element).querySelector('#knob-liver_volume')?.closest('.knob')
    expect(knob?.textContent.match(/unknown/g)).toHaveLength(1)
    // known, the readout shows its value in the room it kept
    unknownSwitch(element, 'liver_volume').click()
    await tick()
    expect(root(element).querySelector('output[for="knob-liver_volume"]')?.textContent).toBe('1500')
  }, 60_000)

  it('titles the label of an optional knob with its text only while its line cuts it', async () => {
    const element = await population()
    const label = root(element).querySelector<HTMLElement>('.knob-head .knob-label')
    if (label === null) {
      throw new Error('no label of an optional knob')
    }
    const enter = (): void => {
      label.dispatchEvent(new Event('pointerenter'))
    }
    Object.defineProperty(label, 'scrollWidth', { configurable: true, value: 120 })
    Object.defineProperty(label, 'clientWidth', { configurable: true, value: 80 })
    enter()
    expect(label.title).toBe('liver volume [ml]')
    Object.defineProperty(label, 'clientWidth', { configurable: true, value: 120 })
    enter()
    expect(label.hasAttribute('title')).toBe(false)
  }, 60_000)

  it('a refusal shows its reason', async () => {
    const values = declaration.scan.values
    const refused = values[values.length - 1] ?? 0
    refusing.set(
      refused,
      'Traceback (most recent call last):\n  File "x.py", line 1\nValueError: the resection leaves too little liver',
    )
    const element = await population()
    await until(
      () =>
        progress(element).includes(
          `${String(values.length - 1)} of ${String(values.length)} values`,
        ),
      'the answers',
    )
    await until(() => root(element).querySelector('[role=alert]') !== null, 'the refusal')
    const alert = root(element).querySelector('[role=alert]')?.textContent.trim() ?? ''
    // the line names the value, then the words of the refusal and its reason, plain
    expect(alert).toBe(
      `resection ${String(refused)}: ${FAILURE_MESSAGES.http.replace(/\.$/, '')}: the resection leaves too little liver.`,
    )
    expect(alert).not.toContain('Traceback')
    expect(alert).not.toContain('ValueError')
    expect(progress(element)).toContain('1 value refused')
    // the slot of the refused value is marked in every box plot, named with its value and reason
    const name = `resection ${String(refused)} refused: ${alert.slice(alert.indexOf(': ') + 2)}`
    for (const plotted of declaration.plots) {
      if (plotted.kind !== 'box') {
        continue
      }
      const mark = root(element).querySelector(
        `[data-element="box-${plotted.scalar}-failed-${String(values.length - 1)}"]`,
      )
      expect(mark?.textContent).toContain('refused')
      expect(mark?.querySelector('title')?.textContent).toBe(name)
    }
    // the drawing is one named image, whose marks a screen reader does not read, and the failed
    // values are a list beside it, which it reads
    const svg = root(element).querySelector('.drawn > svg')
    expect(svg?.getAttribute('role')).toBe('img')
    expect(svg?.getAttribute('aria-label')).toMatch(/^Boxes of .+ over resection; histograms of /)
    const list = root(element).querySelector('ul.visually-hidden')
    expect(list?.getAttribute('aria-label')).toBe('Values without an answer')
    expect([...(list?.querySelectorAll('li') ?? [])].map((one) => one.textContent.trim())).toEqual([
      name,
    ])
    // the other values draw their boxes
    const scalar = declaration.plots.find((one) => one.kind === 'box')
    if (scalar?.kind !== 'box') {
      throw new Error('no box plot')
    }
    expect(boxesOf(drawn.at(-1), scalar.scalar)?.positions).toHaveLength(values.length - 1)
  }, 60_000)

  it('counts no patient as failed for a scalar without a value', async () => {
    // the first patient integrated, but a scalar of it has no value (an undefined reduction)
    const scalar = declaration.scalars[0]?.id ?? ''
    changing = (answer) => ({
      ...answer,
      scalars: {
        ...answer.scalars,
        [scalar]: (answer.scalars[scalar] ?? []).map((one, patient) =>
          patient === 0 ? null : one,
        ),
      },
    })
    const element = await population()
    const values = declaration.scan.values
    await until(
      () =>
        progress(element).includes(`${String(values.length)} of ${String(values.length)} values`),
      'the answers',
    )
    const patients = declaration.population.n * values.length
    expect(progress(element)).toContain(`0 of ${String(patients)} runs failed`)
    // the box leaves the patient out
    const boxes = boxesOf(drawn.at(-1), scalar)
    expect(boxes?.stats).toEqual(
      asked.map((one) => boxStats(answerTo(one.body).scalars[scalar] ?? [])),
    )
  }, 60_000)

  it('draws an empty frame while the first state runs', async () => {
    holding = true
    const element = await population()
    await until(() => held.length > 0, 'the requests in flight')
    await tick()
    const spec = drawn.at(-1)
    const plots = (spec?.plots ?? []) as {
      x: { ticks?: number[]; tick_label_room?: number; tick_marks_visible?: boolean }
      y: { ticks?: number[]; tick_label_room?: number; tick_marks_visible?: boolean }
      elements: { kind: string; text?: string }[]
    }[]
    expect(plots.length).toBe(declaration.plots.length)
    declaration.plots.forEach((plotted, index) => {
      const one = plots[index]
      // no visible tick of a range of no data, and the soft word of the waiting
      // the room of the tick labels instead of any of them
      if (plotted.kind === 'box' && plotted.y_min === null && plotted.y_max === null) {
        expect(one?.y.ticks).toEqual([])
        expect(one?.y.tick_marks_visible).toBe(false)
        expect(one?.y.tick_label_room).toBeGreaterThan(0)
      }
      if (plotted.kind === 'histogram') {
        expect(one?.x.ticks).toEqual([])
        expect(one?.y.ticks).toEqual([])
        expect(one?.x.tick_label_room).toBeGreaterThan(0)
        expect(one?.y.tick_label_room).toBeGreaterThan(0)
      }
      expect(one?.elements).toEqual([expect.objectContaining({ kind: 'text', text: 'simulating' })])
    })
    expect(root(element).querySelector('.plots')?.getAttribute('aria-busy')).toBe('true')
    // the progress line is outside of the busy part, so it is announced
    expect(root(element).querySelector('[aria-busy=true] [part=progress]')).toBeNull()
    // the line of the run keeps its room before the first answer
    const runLine = root(element).querySelector('.run-line')
    expect(runLine?.classList.contains('hidden')).toBe(true)
    // the answers arrive: the line of the run is the same element, shown
    holding = false
    for (const release of held.splice(0)) {
      release()
    }
    await until(() => !(runLine?.classList.contains('hidden') ?? true), 'the line of the run')
    expect(root(element).querySelector('.run-line')).toBe(runLine)
  }, 60_000)

  it('keeps the axes of every plot while the next state runs, and clears its marks', async () => {
    const element = await population()
    const values = declaration.scan.values
    await until(
      () =>
        progress(element).includes(`${String(values.length)} of ${String(values.length)} values`),
      'the answers of the first state',
    )
    const done = drawn.at(-1)
    holding = true
    await moveKnob(element, 'bw', 140)
    await until(() => held.length > 0, 'the requests of the next state')
    await tick()
    const running = drawn.at(-1)
    const plotsOf = (spec: Record<string, unknown> | undefined): Record<string, unknown>[] =>
      (spec?.plots ?? []) as Record<string, unknown>[]
    plotsOf(running).forEach((one, index) => {
      expect(one.x).toEqual(plotsOf(done)[index]?.x)
      expect(one.y).toEqual(plotsOf(done)[index]?.y)
      expect(one.elements).toEqual([expect.objectContaining({ kind: 'text', text: 'simulating' })])
    })
    // the line of the run keeps its room while the answers are cleared
    expect(root(element).querySelector('.run-line')).not.toBeNull()
  }, 60_000)

  it('keeps the lines of a failed state while the next state runs', async () => {
    const values = declaration.scan.values
    const refused = values[values.length - 1] ?? 0
    refusing.set(refused, 'the resection leaves too little liver')
    const element = await population()
    await until(
      () => !progress(element).includes('simulating') && progress(element).includes('refused'),
      'the failed state',
    )
    const line = (): Element | null => root(element).querySelector('[part=foot] .error')
    const text = line()?.textContent.trim()
    expect(text).toContain(`resection ${String(refused)}:`)
    expect(line()?.classList.contains('kept')).toBe(false)
    // the next state runs: the line of the state before stays, dimmed
    holding = true
    await moveKnob(element, 'bw', 140)
    await until(() => held.length > 0, 'the requests of the next state')
    await tick()
    expect(line()?.textContent.trim()).toBe(text)
    expect(line()?.classList.contains('kept')).toBe(true)
    // a kept line is no alert, and hidden from a screen reader, which hears no failure of a state
    // before as one of now
    expect(line()?.getAttribute('role')).toBeNull()
    expect(line()?.getAttribute('aria-hidden')).toBe('true')
    expect(root(element).querySelector('[role=alert]')).toBeNull()
    // it settles with its own refusal, which is no longer the kept line
    holding = false
    for (const release of held.splice(0)) {
      release()
    }
    await until(() => !progress(element).includes('simulating'), 'the next state')
    expect(line()?.textContent.trim()).toBe(text)
    expect(line()?.classList.contains('kept')).toBe(false)
    // the refusal of the new state is an alert of its own
    expect(line()?.getAttribute('role')).toBe('alert')
    expect(line()?.hasAttribute('aria-hidden')).toBe(false)
  }, 60_000)

  it('draws no invisible text in the figure', async () => {
    const element = await population()
    const values = declaration.scan.values
    await until(
      () =>
        progress(element).includes(`${String(values.length)} of ${String(values.length)} values`),
      'the answers',
    )
    const texts = [...root(element).querySelectorAll('.drawn svg text')]
    expect(texts.length).toBeGreaterThan(0)
    for (const one of texts) {
      // every text is drawn in a colour of its own, never in the canvas, and none is a placeholder
      expect(one.getAttribute('fill')).not.toBe('#ffffff')
      expect(one.getAttribute('opacity') ?? '1').not.toBe('0')
      expect(one.textContent).not.toBe('0.000')
    }
  }, 60_000)

  it('keeps the line of a failure of every value over the next state', async () => {
    // no value of the scan reaches the endpoint: no value ran
    unreachable = true
    const element = await population()
    await until(
      () =>
        root(element).querySelector('[part=foot] [role=alert]') !== null &&
        !progress(element).includes('simulating'),
      'the failure',
    )
    const line = (): Element | null => root(element).querySelector('[part=foot] .error')
    const text = line()?.textContent.trim() ?? ''
    expect(text).toContain(FAILURE_MESSAGES.network.replace(/\.$/, ''))
    // the next state runs: the line stays, dimmed and hidden from a screen reader
    holding = true
    await moveKnob(element, 'bw', 140)
    await until(() => held.length > 0, 'the requests of the next state')
    await tick()
    expect(line()?.textContent.trim()).toBe(text)
    expect(line()?.classList.contains('kept')).toBe(true)
    expect(line()?.getAttribute('aria-hidden')).toBe('true')
  }, 60_000)

  it('names sbmlsim-core 0.66.1 for a renderer which lays out no exact room', async () => {
    // a renderer of sbmlsim-core before 0.66.0, which refuses the room of the tick labels
    registerRenderer({
      plot: {
        colors: plot.colors.bind(plot),
        render: plot.render.bind(plot),
        geometry: () => {
          throw new Error('plots[0].y.tick_label_room: unknown field')
        },
      },
      attachFigure,
      boxStats,
      histogram,
    })
    const element = document.createElement(POPULATION_TAG)
    element.setAttribute('endpoint', ENDPOINT)
    element.setAttribute('model', 'population')
    element.setAttribute('panel', 'risk')
    element.setAttribute('auto', '')
    document.body.append(element)
    await until(() => root(element).querySelector('[role=alert]') !== null, 'the refusal')
    const alert = root(element).querySelector('[role=alert]')?.textContent.trim()
    expect(alert).toBe(NO_SUMMARIES)
    expect(alert).toContain('sbmlsim-core 0.66.1')
    // no run is sent for a figure the page cannot draw
    expect(asked).toEqual([])
  }, 60_000)
})
