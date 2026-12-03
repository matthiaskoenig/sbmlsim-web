/**
 * The scan of a page: one knob a reader runs over its values in every panel at once.
 *
 * A page of an app may declare the knobs a reader scans (`AppPage.scan`); while one is on, every
 * panel of the page which declares its knob draws each of its curves once per value, coloured by
 * the value on one scale of the page, so a colour is one value in every panel. The shell of the
 * page hands every panel the scan as the attribute `scan`, a JSON object of the knob, the values
 * which are on, the position of each on the colour ramp and the text a reader reads it by
 * (`ScanState`); a panel runs the values as one request, a grid of the values over the knob, and
 * draws the family. This module is pure - no network, no vue, no dom - so the rule of the colours
 * and of the labels is the same in the shell, in a panel and in a test.
 */

import type { PageScan, PanelAxis } from './contract'
import { NO_UNITS, knobValueText, shortNumber, validValue } from './knob'

/** The significant digits a value of a scan is written with. */
const SCAN_DIGITS = 4

/**
 * The legend of a scan lists its values up to this many and draws a colour bar above them, the
 * rule of the lines over a dimension of sbmlsim (`COLORBAR_FROM = 11` of `sbmlsim.plot.points`).
 */
export const SCAN_LEGEND_LIMIT = 10

/** The scan a panel is given: the values which are on, with their colours and their texts. */
export interface ScanState {
  /** The id of the knob which is scanned. */
  knob: string
  /** The values which are on, in the order of the scan, each once. */
  values: number[]
  /**
   * The position of the colour of every value on the ramp, from 0 to 1: its position among all
   * the values of the scan, which a value switched off keeps for the others.
   */
  shares: number[]
  /** Every value as a reader reads it, e.g. `12.5 mg` or `normal · 110 ml/min`. */
  labels: string[]
  /**
   * The value a map panel and a live figure show, which draw one state at a time; the first
   * value without.
   */
  shown?: number
}

/** A scan of a page as the control of the scan draws it: its knob, its values and their texts. */
export interface ScanChoice {
  /** The knob of the scan, as the page shares it. */
  knob: PanelAxis
  /** Every value the scan runs, in its order. */
  values: number[]
  /** Every value as a reader reads it, in the order of the values. */
  labels: string[]
}

/** What the attribute `scan` of a panel says. */
export type ScanAttribute =
  { kind: 'absent' } | { kind: 'given'; scan: ScanState } | { kind: 'malformed'; reason: string }

/**
 * Get the position of every value of a scan on the colour ramp.
 *
 * @param count the values of the scan
 * @returns `i / (count - 1)` for every value, `0` for one value alone
 */
export function scanShares(count: number): number[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) =>
    count > 1 ? index / (count - 1) : 0,
  )
}

/**
 * Write a value of a scan as a reader reads it in its legend: its value and its unit.
 *
 * A choice and a named stop are their labels (`knobValueText`), which say what the value is,
 * followed by the number and the unit when the label does not carry them and the knob has a unit,
 * `normal · 110 ml/min`; a named value of a knob without a unit is its label alone, `impaired` and
 * not `impaired · 0.4`, since its number is a code and not a quantity a reader reads. Every other
 * value is its number and its unit.
 *
 * @param axis the knob of the scan
 * @param value the value
 * @returns the text of the value
 */
export function scanLabel(axis: PanelAxis, value: number): string {
  const named = knobValueText(axis, value, SCAN_DIGITS)
  const number = shortNumber(value, SCAN_DIGITS)
  const unit = axis.unit === null || NO_UNITS.has(axis.unit.trim()) ? '' : axis.unit
  const plain = unit === '' ? number : `${number} ${unit}`
  if (named === plain || named.includes(number)) {
    return named
  }
  return unit === '' ? named : `${named} · ${plain}`
}

/**
 * Write a value of a scan as a chip of the legend of the page shows it: a named value (a choice or
 * a named stop) is its label, any other value its number alone, without the unit, which the select
 * of the scan names (`knob [unit]`), so a row of chips is short enough for the line of a phone. Its
 * title, and the select of the value a map shows, keep the text of `scanLabel`.
 *
 * @param axis the knob of the scan
 * @param value the value
 * @returns the text of the chip
 */
export function scanChipText(axis: PanelAxis, value: number): string {
  const named = knobValueText(axis, value, SCAN_DIGITS)
  const number = shortNumber(value, SCAN_DIGITS)
  const unit = axis.unit === null || NO_UNITS.has(axis.unit.trim()) ? '' : axis.unit
  // a label of a stop separates its number and its unit by a space which does not break
  const plain = named.replace(/\u00a0/g, ' ').trim()
  return plain === number || plain === `${number} ${unit.trim()}` ? number : named
}

/**
 * Get the scan a panel is given of a scan of a page and the values which are on.
 *
 * @param declared the scan of the page, with every value it runs
 * @param axis the knob of the scan, as the page shares it
 * @param on the values which are on, a subset of the declared ones; all of them without
 * @param shown the value a map shows, the first value which is on without or for one which is off
 * @returns the scan, its values in the order of the declaration
 */
export function scanState(
  declared: PageScan,
  axis: PanelAxis,
  on?: ReadonlySet<number>,
  shown?: number,
): ScanState {
  const shares = scanShares(declared.values.length)
  const kept = declared.values
    .map((value, index) => ({ value, share: shares[index] ?? 0 }))
    .filter((one) => on === undefined || on.has(one.value))
  const values = kept.map((one) => one.value)
  const state: ScanState = {
    knob: declared.knob,
    values,
    shares: kept.map((one) => one.share),
    labels: values.map((value) => scanLabel(axis, value)),
  }
  const first = values[0]
  const picked = shown !== undefined && values.includes(shown) ? shown : first
  return picked === undefined ? state : { ...state, shown: picked }
}

/**
 * Read the attribute `scan` of a panel.
 *
 * Text which is no JSON object of a knob id and of values which are finite numbers, each once,
 * is malformed: a panel ignores it, as it ignores `values` it cannot read, and draws as without
 * it. Shares and labels which do not match the values are worked out again (`scanShares`, the
 * numbers), so a page which writes the knob and the values alone gets a scan as well.
 *
 * @param text the text of the attribute, `undefined` for an absent one
 * @returns what it says
 */
export function scanAttribute(text: string | undefined): ScanAttribute {
  if (text === undefined || text === '') {
    return { kind: 'absent' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'malformed', reason: 'is no JSON' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { kind: 'malformed', reason: 'is no JSON object' }
  }
  const fields = parsed as Record<string, unknown>
  const knob = fields.knob
  const values = fields.values
  if (typeof knob !== 'string' || knob === '') {
    return { kind: 'malformed', reason: 'names no knob' }
  }
  if (
    !Array.isArray(values) ||
    values.length === 0 ||
    !values.every((one): one is number => typeof one === 'number' && Number.isFinite(one))
  ) {
    return { kind: 'malformed', reason: 'gives no list of finite numbers' }
  }
  if (new Set(values).size !== values.length) {
    return { kind: 'malformed', reason: 'gives a value twice' }
  }
  const shares = fields.shares
  const labels = fields.labels
  const scan: ScanState = {
    knob,
    values: [...values],
    shares:
      Array.isArray(shares) &&
      shares.length === values.length &&
      shares.every((one) => typeof one === 'number' && Number.isFinite(one))
        ? shares.map((one: number) => Math.min(1, Math.max(0, one)))
        : scanShares(values.length),
    labels:
      Array.isArray(labels) &&
      labels.length === values.length &&
      labels.every((one) => typeof one === 'string')
        ? [...labels]
        : values.map((one) => shortNumber(one, SCAN_DIGITS)),
  }
  const shown = fields.shown
  return {
    kind: 'given',
    scan:
      typeof shown === 'number' && values.includes(shown)
        ? { ...scan, shown }
        : { ...scan, shown: values[0] ?? 0 },
  }
}

/**
 * Get the scan a part of a page runs: the scan of its attribute over a knob the part declares,
 * with the values that knob takes, each with its colour and its text.
 *
 * It is the one rule of a panel and of a map panel of which values of a scan they run: a scan of
 * a knob the part does not declare, and one of no value the knob takes, is none, and a value the
 * knob does not take is left out with its colour and its text. The value the scan shows is the
 * one the attribute names where it is run, else the first value which is.
 *
 * @param read what the attribute `scan` of the part says (`scanAttribute`)
 * @param axes the knobs the part declares
 * @returns the scan, `null` for none
 */
export function scanOf(read: ScanAttribute, axes: PanelAxis[]): ScanState | null {
  if (read.kind !== 'given') {
    return null
  }
  const knob = axes.find((one) => one.id === read.scan.knob)
  if (knob === undefined) {
    return null
  }
  const kept = read.scan.values
    .map((value, index) => ({ value, index }))
    .filter((one) => validValue(knob, one.value))
  const values = kept.map((one) => one.value)
  const first = values[0]
  if (first === undefined) {
    return null
  }
  const asked = read.scan.shown
  return {
    knob: knob.id,
    values,
    shares: kept.map((one) => read.scan.shares[one.index] ?? 0),
    labels: kept.map((one) => read.scan.labels[one.index] ?? ''),
    shown: asked !== undefined && values.includes(asked) ? asked : first,
  }
}

/**
 * Get the text of the attribute `scan` of a scan, which a shell writes onto a panel.
 *
 * @param scan the scan
 * @returns its JSON
 */
export function scanText(scan: ScanState): string {
  return JSON.stringify(scan)
}
