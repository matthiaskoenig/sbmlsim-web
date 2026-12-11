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

import { shownUnit } from './units'
import { failureKind, failureReason, failureText } from './client'
import type { FailureKind } from './client'
import type {
  DrawHistogram,
  PanelAxis,
  PanelScalar,
  PopulationDeclaration,
  PopulationPlot,
  PopulationRequest,
  PopulationResponse,
  ScalarBoxPlot,
} from './contract'
import { NARROW, fontsOf } from './map'
import type { BoxStats, Renderer } from './renderer'
import { scanLabel } from './scan'

/** The most requests of a population panel in flight at once. */
export const POPULATION_CONCURRENCY = 4

/** Why a page whose renderer carries no summaries of a sample draws no population. */
export const NO_SUMMARIES =
  'The renderer of this page draws no population panel: it needs sbmlsim-core 0.66.1 or later, ' +
  'registered with its boxStats and histogram.'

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

/** The mark of a failed value of the scan whose slot is narrower than its word. */
export const MARK_GLYPH = '\u00d7'

/** The width of a character of the word of a mark, in font sizes of the ticks, about. */
const MARK_EM = 0.56

/** The px of the padding of the box of the word of a mark, on each side, and the room around it. */
const MARK_PADDING = 2
const MARK_ROOM = 6

/**
 * The px of a plot which are no room of its data, about: the label and the tick labels of its
 * value axis (`tick_label_room`) and the room at its right.
 */
const PLOT_FRAME = 80

/**
 * The least room of the tick labels of an axis whose labels vary (`tick_label_room` of
 * `figure/1`): the width of a label of five figures, as wide as the labels of five characters of
 * the ticks of a population (`0.025`, `12.5`, `20000`), so the area of a plot is the same with any of them, none
 * included, and the plots do not move when the boxes of a state arrive or are cleared.
 */
export const ROOM_TEXT = '00000'

/** The width of a character of a tick label in font sizes, about, where nothing measures it. */
const LABEL_EM = 0.6

/** The widths of the tick labels the renderer measured, by the size of the font and the text. */
const measured = new Map<string, number>()

/** The most widths `measured` keeps before it forgets them all. */
const MEASURED_LIMIT = 4096

/** The rooms of the tick labels of the axes of a plot, in px. */
export interface PlotRooms {
  /** The room of the axis x, none for an axis whose labels are fixed (the scan of a box plot). */
  x?: number
  /** The room of the axis y. */
  y: number
}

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

/**
 * The least room between the labels of two neighbouring values of a scan on its axis, in font
 * sizes of the ticks: the labels of every value are drawn where they keep it, else of every
 * second, third, ... value (`scanTicks`).
 */
const TICK_GAP_EM = 0.5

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

/**
 * The title of the value axis of a box plot: its `y_label`, else the label of its scalar, else the
 * id of the scalar, each taken only when it is more than white space, so the axis is never untitled,
 * also for an endpoint which sends an empty label.
 */
export function boxTitle(plot: ScalarBoxPlot, scalars: readonly PanelScalar[]): string {
  const scalar = scalars.find((one) => one.id === plot.scalar)
  return filled(plot.y_label) ?? filled(scalar?.label) ?? plot.scalar
}

/**
 * The title of the value axis of a histogram: its `x_label`, else the name of its draw, the label
 * taken only when it is more than white space.
 */
export function histogramTitle(plot: DrawHistogram): string {
  return filled(plot.x_label) ?? plot.draw
}

/** The title of the axis of the counts of a histogram: the label the page gives, else `COUNT_LABEL`. */
export function countTitle(countLabel: string | undefined): string {
  return filled(countLabel) ?? COUNT_LABEL
}

/** A label without the white space around it, `undefined` for none or one of white space only. */
function filled(label: string | null | undefined): string | undefined {
  const text = label?.trim() ?? ''
  return text !== '' ? text : undefined
}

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
  /**
   * The axes of every plot of the state before, by the id of the plot (`drawnAxes`), which a plot
   * without data of a running state keeps, so a release clears its marks and not its frame.
   */
  previous?: Readonly<Record<string, PlotAxes>>
  /**
   * The rooms of the tick labels of every plot so far, by the id of the plot (`plotRooms`), which
   * the rooms of this spec are at least, so a plot whose labels grew keeps its wider margin.
   */
  rooms?: Readonly<Record<string, PlotRooms>>
}

/** The axes of a plot of a spec. */
export interface PlotAxes {
  /** The axis x. */
  x: Record<string, unknown>
  /** The axis y. */
  y: Record<string, unknown>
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
  /** The values of the scan. */
  total: number
  /** The patients of the answers. */
  patients: number
  /** The patients of the answers the engine refused. */
  failed: number
}

/**
 * Whether a renderer draws a population: whether the page registered the summaries of a sample
 * with it, and its axes keep the room of their tick labels exactly (`roomsExact`, sbmlsim-core
 * 0.66.1 and later).
 *
 * @param renderer the renderer of the page
 * @returns whether it carries `boxStats` and `histogram` and keeps the rooms exactly
 */
export function drawsPopulations(renderer: Renderer): boolean {
  return (
    typeof renderer.boxStats === 'function' &&
    typeof renderer.histogram === 'function' &&
    roomsExact(renderer.plot)
  )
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
 * @returns the answered values, the patients and failed patients of the answers, a patient failed
 *   only when its answer lists it in `status.failed`; the failed values are `failedValues`
 */
export function populationProgress(slots: (PopulationSlot | null)[]): PopulationProgress {
  const answered = slots.map(answerOf).filter((one): one is PopulationResponse => one !== null)
  return {
    answered: answered.length,
    total: slots.length,
    patients: answered.reduce((sum, one) => sum + one.status.patients, 0),
    failed: answered.reduce((sum, one) => sum + one.status.failed.length, 0),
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
        word: slot.failure === 'http' || slot.failure === 'seed' ? 'refused' : 'failed',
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
 * Get the ticks of the linear axis of the values of a scan: every value, where the labels of
 * neighbouring values keep `gap` between them at the width of the data of the plot, else every
 * second value, every third, ..., the first that do, so every box carries the label of its value
 * where the labels fit and a label always sits at a box. The axis of the renderer would tick round
 * values of its own, e.g. 20, 40, 60 and 80 of a scan of 10 to 90 at the width of a phone, where
 * the nine labels fit.
 *
 * @param values the values of the scan, distinct and in increasing order
 * @param min the lower end of the axis
 * @param max the upper end of the axis
 * @param dataPx the width of the data of the plot, in px
 * @param width the width of a label, in px
 * @param gap the least room between two labels, in px
 * @returns the ticks, a subset of the values which keeps the first
 */
export function scanTicks(
  values: readonly number[],
  min: number,
  max: number,
  dataPx: number,
  width: (label: string) => number,
  gap: number,
): number[] {
  if (values.length <= 1 || !(max > min)) {
    return [...values]
  }
  const px = (value: number): number => ((value - min) / (max - min)) * dataPx
  const widths = values.map((value) => width(tickText(value)))
  for (let every = 1; every < values.length; every += 1) {
    const picked = values.flatMap((_, index) => (index % every === 0 ? [index] : []))
    const fits = picked.every((index, at) => {
      const before = picked[at - 1]
      if (before === undefined) {
        return true
      }
      const room = px(values[index] ?? 0) - px(values[before] ?? 0)
      return ((widths[before] ?? 0) + (widths[index] ?? 0)) / 2 + gap <= room
    })
    if (fits) {
      return picked.map((index) => values[index] ?? 0)
    }
  }
  return values.slice(0, 1)
}

/**
 * Get the axis of the values of a scan: the slots of all values, whichever have answered, so a
 * box stays where it is when the others arrive. A scan of positive values over more than `DECADE`
 * is an axis of equal slots, a category per value in increasing order; any other a linear axis
 * from half the least spacing of the values below the first to as much above the last, whose
 * ticks are the values whose labels fit (`scanTicks`).
 *
 * @param declaration the population panel
 * @param dataPx the width of the data of the plot, in px, which the ticks of a linear axis read
 * @param width the width of a tick label, in px
 * @param gap the least room between two tick labels, in px
 * @returns the axis, the width of a box and the position of every value of the scan
 */
function scanAxis(
  declaration: PopulationDeclaration,
  dataPx: number,
  width: (label: string) => number,
  gap: number,
): {
  axis: Record<string, unknown>
  width: number
  position: (value: number) => number
  fraction: (value: number) => number
  slot: number
} {
  const values = [...declaration.scan.values].sort((a, b) => a - b)
  const knob = declaration.axes.find((axis) => axis.id === declaration.scan.knob)
  const first = values[0] ?? 0
  const last = values[values.length - 1] ?? 0
  const named = {
    label: knob?.label ?? declaration.scan.knob,
    ...(shownUnit(knob?.unit) === '' ? {} : { unit: shownUnit(knob?.unit) }),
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
      slot: 1 / Math.max(1, values.length),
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
  const ticks = scanTicks(
    values.filter((value, index) => value !== values[index - 1]),
    min,
    max,
    dataPx,
    width,
    gap,
  )
  return {
    axis: {
      ...named,
      min,
      max,
      ticks,
      tick_labels: ticks.map(tickText),
    },
    width: spacing * BOX_SHARE,
    position: (value) => value,
    fraction: (value) => (value - min) / (max - min),
    slot: spacing / (max - min),
  }
}

/**
 * Get the ticks of an axis which take in a range: the multiples of a step of 1, 2 or 5 times a
 * power of ten from the one at or below its low end to the one at or above its high end, the
 * least step which gives at most `VALUE_TICKS` of them, so the axis ends on its first and last
 * tick.
 *
 * @param low the low end of the range
 * @param high the high end of the range
 * @returns the ticks in increasing order; the ticks of `low - 1` to `high + 1` for a range of none
 */
export function enclosingTicks(low: number, high: number): number[] {
  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return []
  }
  if (!(high > low)) {
    return enclosingTicks(low - 1, high + 1)
  }
  for (let power = 10 ** (Math.floor(Math.log10(high - low)) - 1); ; power *= 10) {
    for (const factor of [1, 2, 5]) {
      const step = factor * power
      const first = Math.floor(low / step + 1e-9)
      const last = Math.ceil(high / step - 1e-9)
      if (last - first + 1 <= VALUE_TICKS) {
        return Array.from({ length: last - first + 1 }, (_, index) =>
          Number(((first + index) * step).toPrecision(12)),
        )
      }
    }
  }
}

/**
 * Get the axis of the values of a box plot: its label and unit, and its range from the limits it
 * declares and, where a limit is not declared, the tick at or beyond the whiskers and outliers of
 * the boxes (`enclosingTicks`), with the ticks inside the range. A plot of no box has the range
 * of its limits, else 0 to 1, without a visible tick, instead of the range the renderer draws for
 * no data.
 *
 * @param plot the box plot
 * @param label the label of the axis
 * @param unit the unit of the scalar, `null` for none
 * @param stats the boxes
 * @returns the axis `y` of the spec, its range and its visible ticks
 */
function valueAxis(
  plot: { y_min: number | null; y_max: number | null },
  label: string,
  unit: string | null,
  stats: BoxStats[],
): Record<string, unknown> {
  const drawn = stats.flatMap((one) => [one.low_whisker, one.high_whisker, ...one.outliers])
  const named = { label, ...(shownUnit(unit) === '' ? {} : { unit: shownUnit(unit) }) }
  if (drawn.length === 0 && (plot.y_min === null || plot.y_max === null)) {
    const min = plot.y_min ?? (plot.y_max === null ? 0 : Math.min(0, plot.y_max - 1))
    const max = plot.y_max ?? Math.max(min + 1, 1)
    return { ...named, min, max, ticks: [] }
  }
  const low = plot.y_min ?? Math.min(...drawn)
  const high = plot.y_max ?? Math.max(...drawn)
  const enclosing = enclosingTicks(low, high)
  const min = plot.y_min ?? enclosing[0] ?? low
  const max = plot.y_max ?? enclosing[enclosing.length - 1] ?? high
  return {
    ...named,
    min,
    max,
    ticks: enclosing.filter((tick) => tick >= min - 1e-12 && tick <= max + 1e-12),
  }
}

/**
 * Get the label of a tick as the axes of this module write it.
 *
 * @param tick the value
 * @returns the number without the digits of its floating point
 */
function tickText(tick: number): string {
  return String(Number(tick.toPrecision(12)))
}

/** The room of the probes of the room of an axis, in px, wider than any tick label. */
const PROBE_ROOM = 100

/** The title of the axis of the probes, which every axis of values of a population has. */
const TITLE_PROBE = 'y'

/** The renderers whose room of the tick labels is exact, probed once each (`roomsExact`). */
const exact = new WeakMap<object, boolean>()

/**
 * Get the rectangle of the plot of a figure of one plot drawn with some axes, at a font of ticks.
 *
 * @param plot the renderer of the page, with its geometry
 * @param size the size of the font of the ticks, in px
 * @param axes the axes of the plot
 * @returns the left and the right end of the plot, in px
 * @throws Error of the renderer for axes it does not take
 */
function plotEnds(
  plot: Renderer['plot'],
  size: number,
  axes: { y: Record<string, unknown>; y2?: Record<string, unknown> },
): { left: number; right: number } {
  const drawn = plot.geometry?.({
    contract: 'figure/1',
    width: 400,
    height: 200,
    fonts: { tick: size },
    grid: { rows: 1, columns: 1, wspace: 0.3, hspace: 0.4 },
    plots: [
      {
        id: 'm',
        row: 0,
        column: 0,
        x: { min: 0, max: 1, ticks: [] },
        ...axes,
        elements:
          axes.y2 === undefined ? [] : [{ id: 'c', kind: 'curve', axis: 'y2', x: [0], y: [0] }],
      },
    ],
  })
  const rect = drawn?.plots[0]?.rect
  return { left: rect?.x ?? 0, right: (rect?.x ?? 0) + (rect?.width ?? 0) }
}

/**
 * Get whether a renderer keeps the room of the tick labels exactly (`tick_label_room` of
 * sbmlsim-core 0.66.1 and later): a room of `R` takes `R` pixels more than an axis of no tick
 * label. A renderer before 0.66.0 refuses the field, and the one of 0.66.0 takes 4 pixels less, so
 * the plots of a population would move by them.
 *
 * @param plot the renderer of the page
 * @returns whether the room of its axes is exact
 */
export function roomsExact(plot: Renderer['plot']): boolean {
  const known = exact.get(plot)
  if (known !== undefined) {
    return known
  }
  let holds = false
  if (typeof plot.geometry === 'function') {
    try {
      const none = plotEnds(plot, 11, { y: { min: 0, max: 1, ticks: [] } }).left
      const room = plotEnds(plot, 11, {
        y: { min: 0, max: 1, ticks: [], tick_label_room: PROBE_ROOM },
      }).left
      holds = Math.abs(room - none - PROBE_ROOM) < 0.5
    } catch {
      holds = false
    }
  }
  exact.set(plot, holds)
  return holds
}

/**
 * Get the room a tick label takes on an axis, in px, in the units of `tick_label_room`, measured
 * with `geometry` of the renderer of the page at the font of the ticks of the figure, so a room of
 * it is exactly the margin the label takes:
 *
 * - on the axis `y`, the margin of the label less the margin of a room less the room, `left(label)
 *   - (left(room R) - R)`, the margin sbmlsim-core lays out for both;
 * - on the axis `x`, the width of the label (`text_width` of sbmlsim-core), measured as the room
 *   of the label on the right axis `y2`, which the renderer lays out by that width alone, so half
 *   of it is the room right of the panel which the last label of an axis `x` takes.
 *
 * An estimate of its characters where the renderer has no geometry or refuses the axes.
 *
 * @param plot the renderer of the page
 * @param text the label
 * @param size the size of the font of the ticks, in px
 * @param axis `y` for the label of an axis of values, `x` for one of an axis `x`
 * @returns the room
 */
export function labelWidth(
  plot: Renderer['plot'],
  text: string,
  size: number,
  axis: 'x' | 'y' = 'y',
): number {
  const key = `${axis}|${String(size)}|${text}`
  const known = measured.get(key)
  if (known !== undefined) {
    return known
  }
  let width = text.length * LABEL_EM * size
  if (typeof plot.geometry === 'function') {
    const empty = { min: 0, max: 1, ticks: [] }
    const labelled = { min: 0, max: 1, ticks: [0.5], tick_labels: [text] }
    const roomed = { min: 0, max: 1, ticks: [], tick_label_room: PROBE_ROOM }
    try {
      if (axis === 'y') {
        // with the title every axis of a population has, which lays out its labels otherwise
        // than an axis without one
        const titled = (y: Record<string, unknown>): Record<string, unknown> => ({
          ...y,
          label: TITLE_PROBE,
        })
        const offset = plotEnds(plot, size, { y: titled(roomed) }).left - PROBE_ROOM
        width = plotEnds(plot, size, { y: titled(labelled) }).left - offset
      } else {
        const right = (y2: Record<string, unknown>): number =>
          plotEnds(plot, size, { y: empty, y2 }).right
        const none = right(empty)
        width = none - right(labelled) - (none - right(roomed) - PROBE_ROOM)
      }
    } catch {
      // the estimate
    }
  }
  if (measured.size >= MEASURED_LIMIT) {
    measured.clear()
  }
  measured.set(key, width)
  return width
}

/**
 * Get the room of the tick labels of an axis: the widest of `ROOM_TEXT`, the labels it shows, the
 * labels of the limits a plot declares and the room the axis had before, which grows and never
 * shrinks.
 *
 * @param plot the renderer of the page
 * @param size the size of the font of the ticks, in px
 * @param labels the labels the axis shows and can show
 * @param before the room the axis had before, 0 for none
 * @param axis `y` for an axis of values, `x` for an axis `x` (`labelWidth`)
 * @returns the room, in px
 */
function labelRoom(
  plot: Renderer['plot'],
  size: number,
  labels: string[],
  before: number,
  axis: 'x' | 'y' = 'y',
): number {
  return Math.max(
    before,
    ...[ROOM_TEXT, ...labels].map((text) => labelWidth(plot, text, size, axis)),
  )
}

/**
 * Get the labels an axis of these ticks can show: the labels of the ticks and, of a settled state,
 * of the midpoints between them, the labels of the next finer step, which a running state of
 * fewer answers ticks at in its narrower range (`0.0005` between `0` and `0.001`), so its labels
 * fit into the room the settled state left. A running state adds its own labels alone, so its
 * room does not grow by labels nobody draws.
 *
 * @param ticks the ticks
 * @param settled whether the state settled
 * @returns the labels
 */
function tickLabels(ticks: number[], settled: boolean): string[] {
  return [
    ...ticks.map(tickText),
    ...(settled
      ? ticks.slice(1).map((tick, index) => tickText((tick + (ticks[index] ?? tick)) / 2))
      : []),
  ]
}

/**
 * Get an axis with its labels and the room of its tick labels: every visible tick with its label,
 * and no tick marks on an axis of no tick, which would read as ticks without labels.
 *
 * @param axis the axis with its visible ticks
 * @param room the room of its tick labels, in px
 * @returns the axis of the spec
 */
function roomedAxis(axis: Record<string, unknown>, room: number): Record<string, unknown> {
  const ticks = Array.isArray(axis.ticks) ? (axis.ticks as number[]) : []
  return {
    ...axis,
    ticks,
    ...(ticks.length === 0 ? { tick_marks_visible: false } : { tick_labels: ticks.map(tickText) }),
    tick_label_room: room,
  }
}

/**
 * Get the labels of the ticks of an axis of a spec.
 *
 * @param axis the axis
 * @returns its labels, none for an axis without
 */
function labelsOf(axis: Record<string, unknown> | undefined): string[] {
  return Array.isArray(axis?.tick_labels) ? (axis.tick_labels as string[]) : []
}

/**
 * Get the rooms of the tick labels of the plots of a spec, which the next spec of a panel keeps
 * as the least rooms of its plots (`PopulationState.rooms`), so a room grows and never shrinks.
 *
 * @param spec the spec of a population
 * @returns the rooms of every plot by its id
 */
export function plotRooms(spec: object): Record<string, PlotRooms> {
  const plots = (spec as { plots?: unknown }).plots
  if (!Array.isArray(plots)) {
    return {}
  }
  const rooms: Record<string, PlotRooms> = {}
  for (const one of plots as Record<string, unknown>[]) {
    const room = (axis: unknown): number | undefined => {
      const value = (axis as { tick_label_room?: unknown } | undefined)?.tick_label_room
      return typeof value === 'number' ? value : undefined
    }
    const y = room(one.y)
    const x = room(one.x)
    if (typeof one.id === 'string' && y !== undefined) {
      rooms[one.id] = { y, ...(x === undefined ? {} : { x }) }
    }
  }
  return rooms
}

/**
 * Get the range of the axis of the draws of a histogram: half a bin beyond its first and its
 * last edge, a function of the bins alone, so a frame which keeps it is the frame of its bins.
 *
 * @param edges the edges of the bins
 * @returns the range, `min` and `max`
 */
export function histogramRange(edges: number[]): { min: number; max: number } {
  const first = edges[0] ?? 0
  const last = edges[edges.length - 1] ?? first + 1
  const half = edges.length > 1 ? (last - first) / (edges.length - 1) / 2 : 0.5
  return { min: first - half, max: last + half }
}

/**
 * Get the axes of the plots of a spec which draw data, which the plots of the next state keep
 * while it runs (`PopulationState.previous`).
 *
 * @param spec the spec of a population
 * @returns the axes of every plot with boxes or bins, by the id of the plot
 */
export function drawnAxes(spec: object): Record<string, PlotAxes> {
  const plots = (spec as { plots?: unknown }).plots
  if (!Array.isArray(plots)) {
    return {}
  }
  const drawn: Record<string, PlotAxes> = {}
  for (const one of plots as Record<string, unknown>[]) {
    const elements = Array.isArray(one.elements) ? (one.elements as { kind?: unknown }[]) : []
    if (
      typeof one.id === 'string' &&
      elements.some((element) => element.kind === 'box' || element.kind === 'histogram')
    ) {
      drawn[one.id] = {
        x: one.x as Record<string, unknown>,
        y: one.y as Record<string, unknown>,
      }
    }
  }
  return drawn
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
 * @param renderer the renderer of the page, which measures the tick labels (`labelWidth`)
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
  renderer: Renderer,
): Record<string, unknown> {
  const { declaration } = state
  const answers = declaration.scan.values.map((_, index) => answerOf(state.slots[index]))
  // the size of the font of the ticks, which the rooms of the tick labels are measured at
  const tick = fontsOf(state.width).tick
  if (plot.kind === 'box') {
    const scalar = declaration.scalars.find((one) => one.id === plot.scalar)
    const label = boxTitle(plot, declaration.scalars)
    const unit = answers.find((one) => one !== null)?.units[plot.scalar] ?? scalar?.unit ?? null
    const dataPx = Math.max(0, plotWidth - PLOT_FRAME)
    const { axis, width, position, fraction, slot } = scanAxis(
      declaration,
      dataPx,
      (text) => labelWidth(renderer.plot, text, tick, 'x'),
      TICK_GAP_EM * tick,
    )
    // a slot narrower than the word of a mark takes its glyph, so the words of neighbouring
    // failed values never cover each other or a box
    const slotPx = slot * dataPx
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
        text:
          slotPx < MARK_WORDS[failed.word].length * MARK_EM * tick + 2 * MARK_PADDING + MARK_ROOM
            ? MARK_GLYPH
            : MARK_WORDS[failed.word],
        anchor: 'middle',
        box: { fill: colors.canvas, opacity: 1, padding: 2 },
        style: { color: colors.refused, opacity: 1 },
      },
    ])
    const id = `box-${plot.scalar}`
    // a running plot without boxes keeps the axis of values of the state before
    const kept = positions.length === 0 && state.running === true ? state.previous?.[id] : undefined
    const values = kept?.y ?? valueAxis(plot, label, unit, stats)
    // the room of the labels of the values: of its ticks, of a declared limit and of the room the
    // plot had, so the boxes of a state never move the plot
    const yRoom = labelRoom(
      renderer.plot,
      tick,
      [
        ...labelsOf(values),
        ...tickLabels(
          Array.isArray(values.ticks) ? (values.ticks as number[]) : [],
          state.running !== true,
        ),
        ...[plot.y_min, plot.y_max].flatMap((one) => (one === null ? [] : [tickText(one)])),
      ],
      state.rooms?.[id]?.y ?? 0,
    )
    return {
      id,
      x: axis,
      y: roomedAxis(values, yRoom),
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
  const label = histogramTitle(plot)
  const counts = bins === null ? null : countTicks(Math.max(0, ...bins.counts))
  const most = Math.min(MOST_TICKS, Math.max(LEAST_TICKS, Math.floor(plotWidth / PX_PER_TICK)))
  const id = `histogram-${plot.draw}`
  // a running plot without bins keeps the axes of the state before; the axes of no bins have no
  // visible ticks, an empty frame of no range rather than 0 to 1, with the margins of ticks
  const kept = bins === null && state.running === true ? state.previous?.[id] : undefined
  const draws: Record<string, unknown> =
    kept?.x ??
    (bins === null
      ? { label, min: 0, max: 1, ticks: [] }
      : {
          // the range of the bins, which the axis keeps as the frame of the next state while
          // its bins are on their way, when it has no data the renderer could range it by;
          // half a bin beyond the first and the last edge, so no bin sits on the axis line
          label,
          ...histogramRange(bins.edges),
          ticks: valueTicks(bins.edges[0] ?? 0, bins.edges.at(-1) ?? 0, most),
        })
  const patients: Record<string, unknown> = kept?.y ?? {
    label: countTitle(state.countLabel),
    ...(counts === null
      ? { min: 0, max: 1, ticks: [] }
      : { min: 0, max: counts[counts.length - 1], ticks: counts }),
  }
  const shown = (axis: Record<string, unknown>): string[] =>
    tickLabels(Array.isArray(axis.ticks) ? (axis.ticks as number[]) : [], state.running !== true)
  return {
    id,
    x: roomedAxis(
      draws,
      labelRoom(renderer.plot, tick, shown(draws), state.rooms?.[id]?.x ?? 0, 'x'),
    ),
    y: roomedAxis(
      patients,
      labelRoom(renderer.plot, tick, shown(patients), state.rooms?.[id]?.y ?? 0),
    ),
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
 * @throws Error of `NO_SUMMARIES` for a renderer registered without the summaries of a sample or
 *   whose room of the tick labels is not exact (`roomsExact`)
 */
export function populationSpec(state: PopulationState, renderer: Renderer): object {
  const { boxStats, histogram } = renderer
  if (
    typeof boxStats !== 'function' ||
    typeof histogram !== 'function' ||
    !roomsExact(renderer.plot)
  ) {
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
    ...plotOf(state, plot, boxStats, histogram, colors, width / columns, renderer),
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
