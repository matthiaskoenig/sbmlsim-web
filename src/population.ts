/**
 * The requests and the drawing of a population panel (`populationpanel/1`), pure functions which
 * know no element.
 *
 * A population panel runs its virtual patients at one value of its scan per request
 * (`populationresult/1`), so a page sends one request per value and draws the values which have
 * answered: the box of every scalar of a box plot at every answered value of the scan, and the
 * histogram of every drawn quantity of a histogram, from the draws of the last answered value in
 * the order of the scan. That assumes the draws of the patients are the same at every value of the
 * scan, which holds where no distribution of the population reads the knob of the scan (a
 * parameter of a draw or the knob of a lookup); a population whose draws read it shows the draws
 * of that one value. The requests run at most `POPULATION_CONCURRENCY` at once (`runQueue`), fewer
 * than the requests the service admits of one model at once (`MAX_WAITING`, 8, of sbmlsim), so a
 * page never trips the busy answer of its own model.
 *
 * Every value of the scan is a slot of its own (`QueueSlot`): its answer, or the failure of its
 * request with the reason the endpoint gave. A failed request marks its own slot and no other, so
 * the other values keep arriving and drawing; only a new state of the knobs stops every request,
 * through the signal of the queue, and no answer of a stopped state is called back.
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

import { failureKind, failureReason, failureText } from './client'
import type { FailureKind } from './client'
import type {
  PanelAxis,
  PopulationDeclaration,
  PopulationPlot,
  PopulationRequest,
  PopulationResponse,
} from './contract'
import { NARROW, fontsOf } from './map'
import type { BoxStats, Renderer } from './renderer'
import { scanLabel } from './scan'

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
  /** The colour of the mark of a value of the scan whose request failed, the error of the page. */
  refused: string
}

/**
 * The tokens of the theme a page resolves into `PopulationColors` where the figure is drawn
 * (`resolvedColours` of `./part`), the private tokens of the scheme of the element.
 */
export const POPULATION_TOKENS: Readonly<Record<keyof PopulationColors, string>> = {
  box: 'var(--_accent)',
  histogram: 'var(--_fg-soft)',
  canvas: 'var(--_bg-card)',
  refused: 'var(--_error)',
}

/** The colours of the tokens of the light scheme of `theme.css`. */
export const LIGHT_COLORS: Readonly<PopulationColors> = {
  box: '#3b5bdb',
  histogram: '#5b6472',
  canvas: '#ffffff',
  refused: '#c43d00',
}

/** The colours of the tokens of the dark scheme of `theme.css`. */
export const DARK_COLORS: Readonly<PopulationColors> = {
  box: '#748ffc',
  histogram: '#9aa4b2',
  canvas: '#1a1e24',
  refused: '#ff922b',
}

/**
 * The colour of the median, the text colour of the light theme of the renderer, which the
 * stylesheet of an element restyles as the text of the scheme of the page (`part.css`).
 */
const MEDIAN = '#1b1f24'

/** The opacity of the fill of a box. */
const BOX_FILL = 0.25

/**
 * The opacity of the fill of the bins of a histogram: the soft text of the light scheme at it is
 * #7c838e on white, 3.8:1, above the 3:1 of WCAG 1.4.11 for graphics.
 */
const HISTOGRAM_FILL = 0.8

/**
 * The colour of the text of an empty plot whose values are on their way, the soft text of the
 * light theme of the renderer, which the stylesheet of an element restyles as the soft text of the
 * scheme of the page (`part.css`).
 */
const SOFT_TEXT = '#3b424d'

/** What an empty plot says while the values of the scan are on their way. */
export const WAITING = 'simulating'

/** The words of the mark of a value of the scan whose request was refused or failed otherwise. */
const MARK_WORDS = { refused: 'refused', failed: 'failed' } as const

/**
 * The width of the dashed line of the mark of a failed value of the scan, in px: a line of 1 px at
 * half a pixel is drawn over two pixels in a wash of its colour, which reads grey.
 */
const MARK_WIDTH = 1.5

/** The opacity of the dashed line of the mark of a failed value of the scan. */
const MARK_LINE = 0.8

/** The px of the width of a plot per tick of the axis of the draws of a histogram. */
const PX_PER_TICK = 60

/** The width of a box, a share of the least distance of two values of the scan. */
const BOX_SHARE = 0.5

/** The most values of a scan whose every value is a tick of its axis. */
const TICKED = 8

/**
 * The ratio of the largest to the smallest value of a scan of positive values from which its axis
 * is one of equal slots, a category per value, instead of a linear one: on a linear axis the boxes
 * of a scan over decades would be thin and crowded at its lower end.
 */
const DECADE = 10

/** The significant digits of the label of a value of a scan on an axis of slots. */
const LABEL_DIGITS = 6

/** The label of the axis of the counts of a histogram, which counts patients. */
export const COUNT_LABEL = 'patients'

/** The most ticks of the axis of the counts of a histogram. */
const COUNT_TICKS = 6

/**
 * Get the ticks of the axis of the counts of a histogram: whole patients from 0 in a step of 1, 2
 * or 5 times a power of ten, the least which needs at most `COUNT_TICKS` ticks, up to the first
 * tick at or above the largest count. The axis of the renderer would tick a count of a few
 * patients in halves, which counts no patient.
 *
 * @param most the largest count of a bin
 * @returns the ticks, at least 0 and 1
 */
export function countTicks(most: number): number[] {
  const top = Math.max(1, Math.ceil(most))
  for (let power = 1; ; power *= 10) {
    for (const factor of [1, 2, 5]) {
      const step = factor * power
      const last = Math.ceil(top / step) * step
      if (last / step + 1 <= COUNT_TICKS) {
        return Array.from({ length: last / step + 1 }, (_, index) => index * step)
      }
    }
  }
}

/** The most ticks of the axis of the values of a box plot. */
const VALUE_TICKS = 6

/** The least ticks of an axis whose ticks this module writes, where the plot is narrow. */
const LEAST_TICKS = 3

/** The most ticks of the axis of the draws of a histogram, where the plot is wide. */
const MOST_TICKS = 10

/**
 * Get the ticks of the axis of the values of a box plot: the multiples within the range of the
 * boxes of a step of 1, 2 or 5 times a power of ten, the least which gives at most `VALUE_TICKS`
 * ticks, so a plot of the height of a phone has at least about three; the axis of the renderer
 * ticks such a range of a short plot once, e.g. 0.5 alone over 0.05 to 0.9.
 *
 * @param low the lowest value drawn
 * @param high the highest value drawn
 * @param most the most ticks, `VALUE_TICKS` without
 * @returns the ticks in increasing order, the value alone for a range of none
 */
export function valueTicks(low: number, high: number, most: number = VALUE_TICKS): number[] {
  const range = high - low
  if (!(range > 0) || !Number.isFinite(range)) {
    return [low]
  }
  for (let power = 10 ** (Math.floor(Math.log10(range)) - 1); ; power *= 10) {
    for (const factor of [1, 2, 5]) {
      const step = factor * power
      const first = Math.ceil(low / step - 1e-9)
      const last = Math.floor(high / step + 1e-9)
      if (last - first + 1 <= most) {
        return Array.from({ length: last - first + 1 }, (_, index) =>
          Number(((first + index) * step).toPrecision(12)),
        )
      }
    }
  }
}

/** The height of a row of plots in px, on a phone and wider. */
export const ROW_HEIGHT = { narrow: 220, wide: 250 } as const

/** The columns of the plots in a width of `TWO_COLUMNS` and wider. */
const WIDE_COLUMNS = 2

/**
 * The least width of a figure of two plots per row, in px: each plot of it at least as wide as the
 * one plot per row of a phone of 390 px, so a card of a tablet or of half a page is not less
 * legible than a phone.
 */
export const TWO_COLUMNS = 700

/**
 * The outcome of the request of one value of a scan: its answer, or the failure of the request,
 * of a kind of `FailureKind` with the reason the endpoint gave (`null` for none).
 */
export type QueueSlot<T> =
  { kind: 'answer'; answer: T } | { kind: 'failure'; failure: FailureKind; reason: string | null }

/** The outcome of the request of one value of the scan of a population. */
export type PopulationSlot = QueueSlot<PopulationResponse>

/** What a spec of a population panel is drawn of. */
export interface PopulationState {
  /** The population panel. */
  declaration: PopulationDeclaration
  /**
   * The outcome of every value of the scan, in its order, `null` for one which has not settled;
   * a failure is marked at its slot, while a value without a finite scalar leaves it empty.
   */
  slots: (PopulationSlot | null)[]
  /** The width the figure is drawn in, in px. */
  width: number
  /** The colours, resolved in the scheme of the page; the ones of the light scheme without. */
  colors?: PopulationColors
  /** The label of the axis of the counts of a histogram, `COUNT_LABEL` without. */
  countLabel?: string
  /**
   * Whether the requests of the state are on their way: an empty plot says `WAITING` then, and
   * nothing once they settled.
   */
  running?: boolean
}

/** A value of the scan whose request failed, as a plot marks it and a page names it. */
export interface FailedValue {
  /** The position of the value in the scan. */
  index: number
  /** The value. */
  value: number
  /** The value as a reader reads it, with its unit (`scanLabel`), e.g. `0.9`. */
  text: string
  /** The knob of the scan and the value as a reader reads them, e.g. `resection 0.9`. */
  label: string
  /** `refused` for a request the endpoint refused (`http`), `failed` for any other failure. */
  word: 'refused' | 'failed'
  /** The line of the failure, its kind and the reason the endpoint gave (`failureText`). */
  line: string
}

/** How far the requests of the values of a scan are. */
export interface PopulationProgress {
  /** The values of the scan which have answered. */
  answered: number
  /** The values of the scan whose request failed. */
  refused: number
  /** The values of the scan. */
  total: number
  /** The patients of the answers. */
  patients: number
  /** The patients of the answers the engine refused. */
  failed: number
  /**
   * The reasons of the failed requests, each once, in the order of the scan, so a refusal of
   * every value is one line; a failure without a reason adds none.
   */
  reasons: string[]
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
 * Every value settles in its own slot: the answer of its request, or its failure with the reason
 * the endpoint gave, so a failed request marks its own value and the others keep arriving. Only
 * the signal stops the queue, e.g. a new state of the knobs: a stopped queue starts no request and
 * calls back nothing, also not the outcome of a request which was in flight, so nothing of a
 * superseded state reaches the caller. A request which ends as `aborted` is such a stop and no
 * failure: its slot stays `null`.
 *
 * @param values the values of the scan
 * @param run the request of a value, by the value and its position
 * @param limit the most requests in flight, at least 1
 * @param signal stops the queue
 * @param onSettled called with the outcome of every value as it settles, with the value and its
 *   position
 * @returns the outcome of every value in the order of the values, once every request settled
 * @throws the reason of the signal for a stopped queue
 */
export async function runQueue<T>(
  values: readonly number[],
  run: (value: number, index: number) => Promise<T>,
  limit: number,
  signal?: AbortSignal,
  onSettled?: (slot: QueueSlot<T>, value: number, index: number) => void,
): Promise<(QueueSlot<T> | null)[]> {
  const slots: (QueueSlot<T> | null)[] = values.map(() => null)
  const stopped = (): boolean => signal?.aborted === true
  let next = 0
  const worker = async (): Promise<void> => {
    for (let index = next; !stopped() && index < values.length; index = next) {
      next = index + 1
      const value = values[index] ?? Number.NaN
      let slot: QueueSlot<T> | null
      try {
        slot = { kind: 'answer', answer: await run(value, index) }
      } catch (error) {
        const kind = failureKind(error)
        slot =
          kind === 'aborted'
            ? null
            : { kind: 'failure', failure: kind, reason: failureReason(error) }
      }
      if (slot !== null && !stopped()) {
        slots[index] = slot
        onSettled?.(slot, value, index)
      }
    }
  }
  const workers = Math.max(1, Math.min(Math.floor(limit), values.length))
  await Promise.all(Array.from({ length: workers }, worker))
  if (signal?.aborted === true) {
    throw signal.reason instanceof Error ? signal.reason : new Error('stopped')
  }
  return slots
}

/**
 * Get the answer of a slot.
 *
 * @param slot the outcome of a value of the scan
 * @returns its answer, `null` for a failure and for a value which has not settled
 */
function answerOf(slot: PopulationSlot | null | undefined): PopulationResponse | null {
  return slot?.kind === 'answer' ? slot.answer : null
}

/**
 * Get how far the requests of the values of a scan are.
 *
 * @param slots the outcome of every value of the scan, `null` for one which has not settled
 * @returns the answered and the refused values, the patients and failed patients of the answers,
 *   a patient failed only when its answer lists it in `status.failed`, and the reasons of the
 *   refused values
 */
export function populationProgress(slots: (PopulationSlot | null)[]): PopulationProgress {
  const answered = slots.map(answerOf).filter((one): one is PopulationResponse => one !== null)
  const reasons: string[] = []
  let refused = 0
  for (const slot of slots) {
    if (slot?.kind === 'failure') {
      refused += 1
      if (slot.reason !== null && !reasons.includes(slot.reason)) {
        reasons.push(slot.reason)
      }
    }
  }
  return {
    answered: answered.length,
    refused,
    total: slots.length,
    patients: answered.reduce((sum, one) => sum + one.status.patients, 0),
    failed: answered.reduce((sum, one) => sum + one.status.failed.length, 0),
    reasons,
  }
}

/**
 * Get the values of the scan whose request failed, in the order of the scan.
 *
 * @param declaration the population panel
 * @param slots the outcome of every value of the scan
 * @returns every failed value with its label, its word and the line of its failure
 */
export function failedValues(
  declaration: PopulationDeclaration,
  slots: (PopulationSlot | null)[],
): FailedValue[] {
  const knob = declaration.axes.find((axis) => axis.id === declaration.scan.knob)
  return declaration.scan.values.flatMap((value, index): FailedValue[] => {
    const slot = slots[index]
    if (slot?.kind !== 'failure') {
      return []
    }
    const text = knob === undefined ? String(value) : scanLabel(knob, value)
    return [
      {
        index,
        value,
        text,
        label: `${knob?.label ?? declaration.scan.knob} ${text}`,
        word: slot.failure === 'http' ? 'refused' : 'failed',
        line: failureText(slot.failure, slot.reason),
      },
    ]
  })
}

/**
 * Get the id of the mark of a failed value of the scan in a box plot, the text of the mark; its
 * dashed line is the id with `-line`.
 *
 * @param scalar the scalar of the box plot
 * @param index the position of the value in the scan
 * @returns the id of the element
 */
export function markId(scalar: string, index: number): string {
  return `box-${scalar}-failed-${String(index)}`
}

/**
 * Get the axis of the values of a scan: the slots of all values, whichever have answered, so a
 * box stays where it is when the others arrive. A scan of positive values over more than `DECADE`
 * is an axis of equal slots, a category per value in increasing order; any other a linear axis
 * from half the least spacing of the values below the first to as much above the last.
 *
 * @param declaration the population panel
 * @returns the axis, the width of a box and the position of every value of the scan
 */
function scanAxis(declaration: PopulationDeclaration): {
  axis: Record<string, unknown>
  width: number
  position: (value: number) => number
  fraction: (value: number) => number
} {
  const values = [...declaration.scan.values].sort((a, b) => a - b)
  const knob = declaration.axes.find((axis) => axis.id === declaration.scan.knob)
  const first = values[0] ?? 0
  const last = values[values.length - 1] ?? 0
  const named = {
    label: knob?.label ?? declaration.scan.knob,
    ...(knob?.unit === null || knob?.unit === undefined ? {} : { unit: knob.unit }),
  }
  if (first > 0 && last / first > DECADE) {
    return {
      axis: {
        ...named,
        scale: 'category',
        categories: values.map((value) => String(Number(value.toPrecision(LABEL_DIGITS)))),
      },
      width: BOX_SHARE,
      position: (value) => values.indexOf(value),
      // a category is the slot of its index, from half a slot before the first to after the last
      fraction: (value) => (values.indexOf(value) + 0.5) / values.length,
    }
  }
  let spacing = Infinity
  values.forEach((value, index) => {
    if (index > 0) {
      spacing = Math.min(spacing, value - (values[index - 1] ?? value))
    }
  })
  if (!Number.isFinite(spacing) || spacing <= 0) {
    const range = (knob?.max ?? 0) - (knob?.min ?? 0)
    spacing = range > 0 ? range / 2 : Math.abs(first) || 1
  }
  const min = first - spacing / 2
  const max = last + spacing / 2
  return {
    axis: {
      ...named,
      min,
      max,
      ...(values.length <= TICKED ? { ticks: values } : {}),
    },
    width: spacing * BOX_SHARE,
    position: (value) => value,
    fraction: (value) => (value - min) / (max - min),
  }
}

/**
 * Get the axis of the values of a box plot: its label and unit, the limits it declares and its
 * ticks (`valueTicks`) over the declared limits and, where a limit is not declared, the whiskers
 * and outliers of the boxes. A plot of no box and not both limits has no ticks, an empty axis of
 * no range, instead of the range 0 to 1 the renderer draws for no data.
 *
 * @param plot the box plot
 * @param label the label of the axis
 * @param unit the unit of the scalar, `null` for none
 * @param stats the boxes
 * @returns the axis `y` of the spec
 */
function valueAxis(
  plot: { y_min: number | null; y_max: number | null },
  label: string,
  unit: string | null,
  stats: BoxStats[],
): Record<string, unknown> {
  const drawn = stats.flatMap((one) => [one.low_whisker, one.high_whisker, ...one.outliers])
  const low = plot.y_min ?? (drawn.length > 0 ? Math.min(...drawn) : null)
  const high = plot.y_max ?? (drawn.length > 0 ? Math.max(...drawn) : null)
  return {
    label,
    ...(unit === null ? {} : { unit }),
    ...(plot.y_min === null ? {} : { min: plot.y_min }),
    ...(plot.y_max === null ? {} : { max: plot.y_max }),
    ticks: low === null || high === null ? [] : valueTicks(low, high),
  }
}

/**
 * Get the text an empty plot says while the values of the scan are on their way.
 *
 * @param id the id of the plot
 * @returns the element, a soft text in the middle of the plot
 */
function waitingText(id: string): Record<string, unknown> {
  return {
    id: `${id}-waiting`,
    kind: 'text',
    x: 0.5,
    y: 0.5,
    coordinates: 'axes',
    text: WAITING,
    anchor: 'middle',
    style: { color: SOFT_TEXT, opacity: 1 },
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
 * @param plotWidth the width of one plot, in px, which the ticks of the draws of a histogram read
 * @returns the elements and the axes of the plot, without its place in the grid; the label of
 *   its axis of values or of draws names it, and it carries no title which would repeat it
 */
function plotOf(
  state: PopulationState,
  plot: PopulationPlot,
  boxStats: NonNullable<Renderer['boxStats']>,
  histogram: NonNullable<Renderer['histogram']>,
  colors: PopulationColors,
  plotWidth: number,
): Record<string, unknown> {
  const { declaration } = state
  const answers = declaration.scan.values.map((_, index) => answerOf(state.slots[index]))
  if (plot.kind === 'box') {
    const scalar = declaration.scalars.find((one) => one.id === plot.scalar)
    const label = plot.y_label !== '' ? plot.y_label : (scalar?.label ?? plot.scalar)
    const unit = answers.find((one) => one !== null)?.units[plot.scalar] ?? scalar?.unit ?? null
    const { axis, width, position, fraction } = scanAxis(declaration)
    const positions: number[] = []
    const stats: BoxStats[] = []
    declaration.scan.values.forEach((value, index) => {
      const answer = answers[index] ?? null
      const box = answer === null ? null : boxStats(answer.scalars[plot.scalar] ?? [])
      if (box !== null) {
        positions.push(position(value))
        stats.push(box)
      }
    })
    // a failed value of the scan is a dashed line at its slot with the word of its failure
    // across it, so it is told from a value on its way, whose slot is empty
    const marks = failedValues(declaration, state.slots).flatMap((failed) => [
      {
        id: `${markId(plot.scalar, failed.index)}-line`,
        kind: 'rule',
        orientation: 'vertical',
        value: position(failed.value),
        style: {
          color: colors.refused,
          opacity: MARK_LINE,
          line: { type: 'dashed', width: MARK_WIDTH },
        },
      },
      {
        id: markId(plot.scalar, failed.index),
        kind: 'text',
        x: fraction(failed.value),
        y: 0.5,
        coordinates: 'axes',
        text: MARK_WORDS[failed.word],
        anchor: 'middle',
        box: { fill: colors.canvas, opacity: 1, padding: 2 },
        style: { color: colors.refused, opacity: 1 },
      },
    ])
    const id = `box-${plot.scalar}`
    return {
      id,
      x: axis,
      y: valueAxis(plot, label, unit, stats),
      legend: false,
      elements: [
        ...(positions.length === 0
          ? state.running === true
            ? [waitingText(id)]
            : []
          : [
              {
                id: `${id}-boxes`,
                kind: 'box',
                positions,
                stats,
                width,
                median_color: MEDIAN,
                style: { color: colors.box, fill: { color: colors.box, opacity: BOX_FILL } },
              },
            ]),
        ...marks,
      ],
    }
  }
  const drawn = [...answers].reverse().find((one) => one !== null) ?? null
  const bins = drawn === null ? null : histogram(drawn.draws[plot.draw] ?? [], plot.bins)
  const label = plot.x_label !== '' ? plot.x_label : plot.draw
  const counts = bins === null ? null : countTicks(Math.max(0, ...bins.counts))
  const most = Math.min(MOST_TICKS, Math.max(LEAST_TICKS, Math.floor(plotWidth / PX_PER_TICK)))
  const id = `histogram-${plot.draw}`
  return {
    id,
    // the axes of no bins have no ticks, an empty frame of no range rather than 0 to 1
    x: {
      label,
      ticks: bins === null ? [] : valueTicks(bins.edges[0] ?? 0, bins.edges.at(-1) ?? 0, most),
    },
    y: {
      label: state.countLabel ?? COUNT_LABEL,
      ...(counts === null
        ? { ticks: [] }
        : { min: 0, max: counts[counts.length - 1], ticks: counts }),
    },
    legend: false,
    elements:
      bins === null
        ? state.running === true
          ? [waitingText(id)]
          : []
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
 * order, one per row below `TWO_COLUMNS` and two per row from it on. A box plot has one `box`
 * element of the boxes of the answered values of the scan, at the values on an axis of the slots
 * of all of them, an unanswered value an empty slot and a failed one marked (`failedValues`); a
 * histogram the bins of the draws of the last answered value of the scan. A plot without data has
 * its frame and its labels and axes without ticks, and says `WAITING` while the state runs.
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
  const columns = Math.max(1, Math.min(count, width < TWO_COLUMNS ? 1 : WIDE_COLUMNS))
  const rows = Math.max(1, Math.ceil(count / columns))
  const fonts = fontsOf(width)
  const plots = declaration.plots.map((plot, index) => ({
    ...plotOf(state, plot, boxStats, histogram, colors, width / columns),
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
