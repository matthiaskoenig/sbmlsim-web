/**
 * The requests and the drawing of a population panel (`populationpanel/1`), pure functions which
 * know no element.
 *
 * A population panel runs its virtual patients at one value of its scan per request
 * (`populationresult/1`), so a page sends one request per value and draws the values which have
 * answered: the box of every scalar of a box plot at every answered value of the scan, and the
 * histogram of every drawn quantity of a histogram, from the draws of the last answered value,
 * which are the draws of the same patients at every value. The requests run at most
 * `POPULATION_CONCURRENCY` at once (`runQueue`), fewer than the requests the service admits of one
 * model at once (`MAX_WAITING`, 8, of sbmlsim), so a page never trips the busy answer of its own
 * model.
 *
 * A patient the engine refused is listed in `status.failed` and is `null` in every scalar and
 * draw; a patient which integrated may still be `null` in a scalar whose reduction is undefined
 * for it, and is no failure. A box is drawn over the finite values of a scalar, and a value of the
 * scan without one leaves its slot empty; the failed patients are counted from the status alone
 * (`populationProgress`).
 *
 * The box and the histogram of a sample are the ones of sbmlsim by their bits, `boxStats` and
 * `histogram` of `sbmlsim-core/summary`, which the page registers with the renderer
 * (`Renderer.boxStats`, `Renderer.histogram`); a page which registered a renderer without them
 * draws no population (`drawsPopulations`, `NO_SUMMARIES`).
 */

import type {
  PanelAxis,
  PopulationDeclaration,
  PopulationPlot,
  PopulationRequest,
  PopulationResponse,
} from './contract'
import { NARROW, fontsOf } from './map'
import type { Renderer } from './renderer'

/** The most requests of a population panel in flight at once. */
export const POPULATION_CONCURRENCY = 4

/** Why a page whose renderer carries no summaries of a sample draws no population. */
export const NO_SUMMARIES =
  'The renderer of this page draws no population panel: it was registered without boxStats and ' +
  'histogram of sbmlsim-core 0.65 or later.'

/** The colours of a population, `#rrggbb`, which the renderer takes. */
export interface PopulationColors {
  /** The colour of the boxes. */
  box: string
  /** The colour of the bins of a histogram. */
  histogram: string
  /** The surface the figure is drawn on, the edges between the bins of a histogram. */
  canvas: string
}

/**
 * The tokens of the theme a page resolves into `PopulationColors` where the figure is drawn
 * (`resolvedColours` of `./part`), the private tokens of the scheme of the element.
 */
export const POPULATION_TOKENS: Readonly<Record<keyof PopulationColors, string>> = {
  box: 'var(--_accent)',
  histogram: 'var(--_fg-soft)',
  canvas: 'var(--_bg-card)',
}

/** The colours of the tokens of the light scheme of `theme.css`. */
export const LIGHT_COLORS: Readonly<PopulationColors> = {
  box: '#3b5bdb',
  histogram: '#5b6472',
  canvas: '#ffffff',
}

/** The colours of the tokens of the dark scheme of `theme.css`. */
export const DARK_COLORS: Readonly<PopulationColors> = {
  box: '#748ffc',
  histogram: '#9aa4b2',
  canvas: '#1a1e24',
}

/**
 * The colour of the median, the text colour of the light theme of the renderer, which the
 * stylesheet of an element restyles as the text of the scheme of the page (`part.css`).
 */
const MEDIAN = '#1b1f24'

/** The opacity of the fill of a box. */
const BOX_FILL = 0.25

/** The opacity of the fill of the bins of a histogram. */
const HISTOGRAM_FILL = 0.6

/** The width of a box, a share of the least distance of two values of the scan. */
const BOX_SHARE = 0.5

/** The most values of a scan whose every value is a tick of its axis. */
const TICKED = 8

/** The height of a row of plots in px, on a phone and wider. */
const ROW_HEIGHT = { narrow: 220, wide: 250 } as const

/** The columns of the plots in a width of `NARROW` and wider. */
const WIDE_COLUMNS = 2

/** What a spec of a population panel is drawn of. */
export interface PopulationState {
  /** The population panel. */
  declaration: PopulationDeclaration
  /** The answer of every value of the scan, in its order, `null` for one which has not answered. */
  answers: (PopulationResponse | null)[]
  /** The width the figure is drawn in, in px. */
  width: number
  /** The colours, resolved in the scheme of the page; the ones of the light scheme without. */
  colors?: PopulationColors
}

/** How far the requests of the values of a scan are. */
export interface PopulationProgress {
  /** The values of the scan which have answered. */
  answered: number
  /** The values of the scan. */
  total: number
  /** The patients of the answers. */
  patients: number
  /** The patients of the answers the engine refused. */
  failed: number
}

/**
 * Whether a renderer draws a population: whether the page registered the summaries of a sample
 * with it.
 *
 * @param renderer the renderer of the page
 * @returns whether it carries `boxStats` and `histogram`
 */
export function drawsPopulations(renderer: Renderer): boolean {
  return typeof renderer.boxStats === 'function' && typeof renderer.histogram === 'function'
}

/**
 * Get the values of the knobs a request of a population sends.
 *
 * @param axes the knobs the request sends, which leave out the knob of the scan
 * @param state the value of every knob a reader set by its id, `null` for an optional knob a
 *   reader left unknown
 * @returns the value of every knob: the one of the state, `null` for an optional knob without
 *   one, which is unknown, and the default for a knob which is not optional and has none
 */
export function requestValues(
  axes: PanelAxis[],
  state: Record<string, number | null>,
): Record<string, number | null> {
  return Object.fromEntries(
    axes.map((axis): [string, number | null] => {
      const value = Object.hasOwn(state, axis.id) ? state[axis.id] : undefined
      if (typeof value === 'number' && Number.isFinite(value)) {
        return [axis.id, value]
      }
      return [axis.id, axis.optional === true ? null : axis.default]
    }),
  )
}

/**
 * Get the request of a population at one value of its scan.
 *
 * @param declaration the population panel
 * @param state the knobs a reader set (`requestValues`)
 * @param scan the value of the scan
 * @param variant the variant of the model, the default one for ''
 * @returns the request, every knob but the knob of the scan, whose value is `scan`
 */
export function populationRequest(
  declaration: PopulationDeclaration,
  state: Record<string, number | null>,
  scan: number,
  variant: string,
): PopulationRequest {
  const axes = declaration.axes.filter((axis) => axis.id !== declaration.scan.knob)
  return {
    values: requestValues(axes, state),
    scan,
    ...(variant === '' ? {} : { variant }),
  }
}

/**
 * Run a request per value of a scan, at most `limit` at once, in the order of the values.
 *
 * A stopped queue starts no request and calls back no answer, also not the one of a request in
 * flight, so an answer of a superseded state never reaches the caller. A failed request stops the
 * queue alike: it starts no further request, calls back no answer of the requests in flight, and
 * ends in the error of the first failure once they have settled.
 *
 * @param values the values of the scan
 * @param run the request of a value, by the value and its position
 * @param limit the most requests in flight, at least 1
 * @param signal stops the queue
 * @param onAnswer called with every answer as it arrives, with its value and position
 * @returns once every request answered
 * @throws the reason of the signal for a stopped queue, and the error of the first failed request
 */
export async function runQueue<T>(
  values: readonly number[],
  run: (value: number, index: number) => Promise<T>,
  limit: number,
  signal?: AbortSignal,
  onAnswer?: (answer: T, value: number, index: number) => void,
): Promise<void> {
  let next = 0
  const failures: unknown[] = []
  const stopped = (): boolean => signal?.aborted === true || failures.length > 0
  const worker = async (): Promise<void> => {
    for (let index = next; !stopped() && index < values.length; index = next) {
      next = index + 1
      const value = values[index] ?? Number.NaN
      try {
        const answer = await run(value, index)
        if (!stopped()) {
          onAnswer?.(answer, value, index)
        }
      } catch (error) {
        failures.push(error)
      }
    }
  }
  const workers = Math.max(1, Math.min(Math.floor(limit), values.length))
  await Promise.all(Array.from({ length: workers }, worker))
  if (signal?.aborted === true) {
    throw signal.reason instanceof Error ? signal.reason : new Error('stopped')
  }
  if (failures.length > 0) {
    throw failures[0]
  }
}

/**
 * Get how far the requests of the values of a scan are.
 *
 * @param answers the answer of every value of the scan, `null` for one which has not answered
 * @returns the answered values and the patients and failed patients of the answers, a patient
 *   failed only when its answer lists it in `status.failed`
 */
export function populationProgress(answers: (PopulationResponse | null)[]): PopulationProgress {
  const answered = answers.filter((one): one is PopulationResponse => one !== null)
  return {
    answered: answered.length,
    total: answers.length,
    patients: answered.reduce((sum, one) => sum + one.status.patients, 0),
    failed: answered.reduce((sum, one) => sum + one.status.failed.length, 0),
  }
}

/**
 * Get the axis of the values of a scan: the slots of all values, whichever have answered, so a
 * box stays where it is when the others arrive.
 *
 * @param declaration the population panel
 * @returns the axis and the width of a box
 */
function scanAxis(declaration: PopulationDeclaration): {
  axis: Record<string, unknown>
  width: number
} {
  const values = [...declaration.scan.values].sort((a, b) => a - b)
  const knob = declaration.axes.find((axis) => axis.id === declaration.scan.knob)
  let spacing = Infinity
  values.forEach((value, index) => {
    if (index > 0) {
      spacing = Math.min(spacing, value - (values[index - 1] ?? value))
    }
  })
  if (!Number.isFinite(spacing) || spacing <= 0) {
    const range = (knob?.max ?? 0) - (knob?.min ?? 0)
    spacing = range > 0 ? range / 2 : Math.abs(values[0] ?? 0) || 1
  }
  const first = values[0] ?? 0
  const last = values[values.length - 1] ?? 0
  return {
    axis: {
      label: knob?.label ?? declaration.scan.knob,
      ...(knob?.unit === null || knob?.unit === undefined ? {} : { unit: knob.unit }),
      min: first - spacing / 2,
      max: last + spacing / 2,
      ...(values.length <= TICKED ? { ticks: values } : {}),
    },
    width: spacing * BOX_SHARE,
  }
}

/**
 * Get the plot of one plot of a population panel.
 *
 * @param state what the spec is drawn of
 * @param plot the plot of the declaration
 * @param boxStats the box of a sample
 * @param histogram the histogram of a sample
 * @param colors the colours
 * @returns the elements and the axes of the plot, without its place in the grid; the label of
 *   its axis of values or of draws names it, and it carries no title which would repeat it
 */
function plotOf(
  state: PopulationState,
  plot: PopulationPlot,
  boxStats: NonNullable<Renderer['boxStats']>,
  histogram: NonNullable<Renderer['histogram']>,
  colors: PopulationColors,
): Record<string, unknown> {
  const { declaration, answers } = state
  if (plot.kind === 'box') {
    const scalar = declaration.scalars.find((one) => one.id === plot.scalar)
    const label = plot.y_label !== '' ? plot.y_label : (scalar?.label ?? plot.scalar)
    const unit = answers.find((one) => one !== null)?.units[plot.scalar] ?? scalar?.unit ?? null
    const { axis, width } = scanAxis(declaration)
    const positions: number[] = []
    const stats: object[] = []
    declaration.scan.values.forEach((value, index) => {
      const answer = answers[index] ?? null
      const box = answer === null ? null : boxStats(answer.scalars[plot.scalar] ?? [])
      if (box !== null) {
        positions.push(value)
        stats.push(box)
      }
    })
    return {
      id: `box-${plot.scalar}`,
      x: axis,
      y: {
        label,
        ...(unit === null ? {} : { unit }),
        ...(plot.y_min === null ? {} : { min: plot.y_min }),
        ...(plot.y_max === null ? {} : { max: plot.y_max }),
      },
      legend: false,
      elements:
        positions.length === 0
          ? []
          : [
              {
                id: `box-${plot.scalar}-boxes`,
                kind: 'box',
                positions,
                stats,
                width,
                median_color: MEDIAN,
                style: { color: colors.box, fill: { color: colors.box, opacity: BOX_FILL } },
              },
            ],
    }
  }
  const drawn = [...answers].reverse().find((one) => one !== null) ?? null
  const bins = drawn === null ? null : histogram(drawn.draws[plot.draw] ?? [], plot.bins)
  const label = plot.x_label !== '' ? plot.x_label : plot.draw
  return {
    id: `histogram-${plot.draw}`,
    x: { label },
    y: { label: 'patients' },
    legend: false,
    elements:
      bins === null
        ? []
        : [
            {
              id: `histogram-${plot.draw}-bins`,
              kind: 'histogram',
              edges: bins.edges,
              counts: bins.counts,
              edge_color: colors.canvas,
              edge_width: 1,
              style: {
                color: colors.histogram,
                fill: { color: colors.histogram, opacity: HISTOGRAM_FILL },
              },
            },
          ],
  }
}

/**
 * Get the spec `figure/1` of a population panel: one plot per plot of its declaration, in its
 * order, one per row below `NARROW` and two per row from it on. A box plot has one `box` element
 * of the boxes of the answered values of the scan, at the values on an axis of the slots of all of
 * them; a histogram the bins of the draws of the last answered value of the scan.
 *
 * @param state what it is drawn of
 * @param renderer the renderer of the page, whose summaries compute the boxes and the bins
 * @returns the spec
 * @throws Error of `NO_SUMMARIES` for a renderer registered without the summaries of a sample
 */
export function populationSpec(state: PopulationState, renderer: Renderer): object {
  const { boxStats, histogram } = renderer
  if (typeof boxStats !== 'function' || typeof histogram !== 'function') {
    throw new Error(NO_SUMMARIES)
  }
  const { declaration, width } = state
  const colors = state.colors ?? LIGHT_COLORS
  const narrow = width < NARROW
  const count = declaration.plots.length
  const columns = Math.max(1, Math.min(count, narrow ? 1 : WIDE_COLUMNS))
  const rows = Math.max(1, Math.ceil(count / columns))
  const fonts = fontsOf(width)
  const plots = declaration.plots.map((plot, index) => ({
    ...plotOf(state, plot, boxStats, histogram, colors),
    row: Math.floor(index / columns),
    column: index % columns,
  }))
  return {
    contract: 'figure/1',
    width: Math.max(1, Math.round(width)),
    height: rows * (narrow ? ROW_HEIGHT.narrow : ROW_HEIGHT.wide),
    fonts: {
      title: fonts.title,
      plot_title: fonts.plot_title,
      label: fonts.label,
      tick: fonts.tick,
      legend: fonts.legend,
      label_weight: 'normal',
    },
    grid: { rows, columns, wspace: 0.3, hspace: 0.4 },
    plots,
  }
}
