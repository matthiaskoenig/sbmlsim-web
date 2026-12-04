/**
 * The knobs of a panel as a reader moves them, shared by the panel and the shell.
 *
 * A knob is drawn by `KnobControl.ce.vue` wherever it is drawn: inside the
 * panel which declares it, and above the grid of an app for a knob which more
 * than one panel of the page declares (`SbmlsimApp.ce.vue`). Its label, its
 * step, the text of its value and the keys it keeps are therefore stated once,
 * here, so a reader cannot tell from a control which element drew it.
 */

import { NO_UNITS, unitLabel } from './units'
import type { PanelAxis, PanelChoice, PanelDeclaration } from './contract'

/** The significant digits the value of a knob is shown with. */
export const KNOB_DIGITS = 4
/** The steps a range knob moves in, which is finer than the grid it reads. */
const RANGE_STEPS = 100
/** How far from a whole number of steps a value may lie and still be on a ladder. */
const ON_LADDER = 1e-6

/** The keys a range input and a select act on themselves. */
const CONTROL_KEYS: ReadonlySet<string> = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

/**
 * Write a number of a label without the digits nobody reads.
 *
 * @param value the number
 * @param digits the significant digits it keeps
 * @returns it as short text, empty for a value which is no finite number
 */
export function shortNumber(value: number, digits: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(digits))) : ''
}

/**
 * Get whether a value of a payload carries the fields a field names.
 *
 * @param value the value
 * @param strings the fields which have to be text
 * @returns whether it is an object carrying every one of them
 */
export function carries(value: unknown, strings: string[]): boolean {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const fields = value as Record<string, unknown>
  return strings.every((name) => typeof fields[name] === 'string')
}

/**
 * Get the knobs of a declaration which can be drawn as a control.
 *
 * The guard of the client refuses a declaration whose knobs are not objects
 * with an id, so this is the second lock of that door: a control which cannot
 * be built is not drawn, and a hole in the guard therefore costs a knob and
 * never the element, which has an error line to show.
 *
 * @param declared the declaration, `null` until it was read
 * @returns the knobs which can be drawn, in the order of the declaration
 */
export function knobsOf(declared: PanelDeclaration | null): PanelAxis[] {
  const given: unknown[] = declared?.axes ?? []
  return given.filter(drawableKnob)
}

/**
 * Get whether a knob can be drawn as a control.
 *
 * It is the one rule of a knob of a panel (`knobsOf`) and of a knob the panels
 * of a page share, so a knob whose control cannot be built is left out in
 * either, and the rest of its panel or of its page is drawn.
 *
 * @param one the knob, as a payload carries it
 * @returns whether it carries an id, a label, a kind, choices which can each be
 *   drawn as an option, and a default
 */
export function drawableKnob(one: unknown): one is PanelAxis {
  return (
    carries(one, ['id', 'label', 'kind']) &&
    Array.isArray((one as PanelAxis).choices) &&
    (one as PanelAxis).choices.every(isChoice) &&
    typeof (one as PanelAxis).default === 'number'
  )
}

/**
 * Get whether an item of the choices of a knob can be drawn as an option.
 *
 * @param value the item, a choice of a choice knob or a named stop of a range knob
 * @returns whether it carries a label and a finite value
 */
function isChoice(value: unknown): boolean {
  return (
    carries(value, ['label']) &&
    typeof (value as PanelChoice).value === 'number' &&
    Number.isFinite((value as PanelChoice).value)
  )
}

/** The units which are no unit to a reader: a dimensionless number is written without one. */
export { NO_UNITS }

/**
 * Get the label of a knob.
 *
 * @param axis the knob
 * @returns `<label> [<unit>]` for a range knob, whose readout is a bare
 *   number, as sbmlsim labels the axis of a figure; the label alone for a
 *   choice knob, whose choices carry their units themselves, and for a knob
 *   of no unit or of a dimensionless one, which a reader reads as no unit
 */
export function knobLabel(axis: PanelAxis): string {
  return axis.kind === 'range' ? unitLabel(axis.label, axis.unit) : axis.label
}

/**
 * Get the value of a knob as a reader reads it, with its unit.
 *
 * It is the value as a chip or a line of text carries it, not as a control shows it: the choice
 * of a choice knob and the named stop of a range knob are their labels, which carry their units
 * themselves (`25 mg`, `normal`), and every other value is its number and the unit of its knob,
 * which a dimensionless knob and one of no unit have none of.
 *
 * @param axis the knob
 * @param value the value it carries
 * @param digits the digits of a number which is no choice and no stop
 * @returns the text of the value, without the label of the knob
 */
export function knobValueText(axis: PanelAxis, value: number, digits = KNOB_DIGITS): string {
  const named = axis.kind === 'choice' ? axis.choices : stopsOf(axis)
  const choice = choiceAt(named, value)
  if (choice !== null) {
    return choice.label
  }
  const unit = axis.unit
  const written = shortNumber(value, digits)
  return unit === null || NO_UNITS.has(unit.trim()) ? written : `${written} ${unit}`
}

/**
 * Get a step of the ladder 1, 2, 5 near a wanted one.
 *
 * @param wanted the step which is wanted, a positive number
 * @returns the step of the ladder closest above it
 */
function niceStep(wanted: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(wanted))
  const share = wanted / magnitude
  return (share <= 1.5 ? 1 : share <= 3 ? 2 : share <= 7 ? 5 : 10) * magnitude
}

/** The steps of its ladder a range knob moves by on Page Up and Page Down. */
const PAGE_STEPS = 10

/**
 * Get the step a range knob moves in.
 *
 * It is finer than the grid the knob is read from on purpose: the grid is
 * where the simulations are, the knob is where the reader is, and the
 * interpolation between them is what makes a movement cost nothing. It is a
 * nice step of the ladder 1, 2, 5 near a hundredth of the span, and the ladder
 * starts at the smallest value of the knob.
 *
 * The values a knob is declared at, its default and its named stops, need not
 * lie on the ladder: they are points of the knob of their own, which a drag and
 * the arrow keys reach exactly (`nearestValue`, `keyedValue`). A stop of
 * 63.125 ml/min therefore does not make a knob of 150 ml/min move in steps of a
 * thousandth, and the slider is no ladder of the browser (`step="any"`), so its
 * thumb sits where the value is: at 19.5 for the stop of 19.5 ml/min, and not
 * at the 20 a ladder of 1 would round it to.
 *
 * @param axis the knob, of the kind `range`
 * @returns the step, 1 for a knob whose bounds are no span
 */
export function rangeStep(axis: PanelAxis): number {
  const span = (axis.max ?? 0) - (axis.min ?? 0)
  return span > 0 ? niceStep(span / RANGE_STEPS) : 1
}

/**
 * Write a value of the ladder of a knob without the last bits of its arithmetic.
 *
 * @param value the value, the smallest value of the knob and a number of steps
 * @returns it to twelve significant digits, `0.3` for `0.30000000000000004`
 */
function tidy(value: number): number {
  return Number(value.toPrecision(12))
}

/**
 * Get the values a range knob is declared at.
 *
 * @param axis the knob
 * @returns its bounds, its default and its named stops which lie within its
 *   bounds: the values a reader reaches exactly whatever the ladder is
 */
function declaredPoints(axis: PanelAxis): number[] {
  const low = axis.min ?? 0
  const high = axis.max ?? 0
  const stops = stopsOf(axis).map((one) => one.value)
  return [low, high, axis.default, ...stops].filter((value) => value >= low && value <= high)
}

/** The magnitudes from which on the readout of a knob writes a value in exponent form. */
const READOUT_SMALL = 1e-3
const READOUT_LARGE = 1e5

/**
 * Write the value of a range knob as the readout beside its slider shows it: to `digits`
 * significant digits (`shortNumber`), and in exponent form below `READOUT_SMALL` and from
 * `READOUT_LARGE` on, `1.2e-5` and not `0.000012`, so a readout is never longer than the digits,
 * a point, a sign and an exponent of two digits.
 *
 * @param value the value
 * @param digits the significant digits
 * @returns the text, empty for a value which is no finite number
 */
export function readoutText(value: number, digits: number): string {
  if (!Number.isFinite(value)) {
    return ''
  }
  const rounded = Number(value.toPrecision(digits))
  const size = Math.abs(rounded)
  return size !== 0 && (size < READOUT_SMALL || size >= READOUT_LARGE)
    ? rounded.toExponential()
    : String(rounded)
}

/**
 * Get the characters the readout of the value of a range knob reserves: the longest text it can
 * show, so the readout keeps one width and the slider beside it never narrows as the value moves.
 *
 * The readout writes a value to `digits` significant digits (`readoutText`) without a unit, which
 * the label of the knob names; a value of any magnitude takes at most the digits, a point, a sign
 * and an exponent. The values it shows are the rungs of the ladder of the slider, the declared
 * values and the values the examples of a page set (`more`): every decade of those values is
 * counted at its longest, all of its digits significant (`1.111` for a value between 1 and 10 at
 * four digits), with the sign of a negative value, so a value of those decades a host sets fits
 * as well. A value of a decade none of them reaches, e.g. 0.001234 on a knob of 0 to 100 whose
 * first rung is 1, may be longer: the readout then grows (its width is a least width).
 *
 * @param axis the knob, of the kind `range`
 * @param digits the significant digits of the readout
 * @param more other values the knob is set to, e.g. by the examples of a page
 * @returns the characters, at least 1
 */
export function readoutChars(axis: PanelAxis, digits: number, more: number[] = []): number {
  const low = axis.min ?? 0
  const high = axis.max ?? 0
  const values = [...declaredPoints(axis), ...more]
  if (high > low) {
    const step = rangeStep(axis)
    for (let rung = 0; low + rung * step < high; rung += 1) {
      values.push(tidy(low + rung * step))
    }
  }
  let longest = 1
  for (const value of values) {
    if (!Number.isFinite(value)) {
      continue
    }
    longest = Math.max(longest, readoutText(value, digits).length)
    if (value !== 0) {
      const decade = Math.floor(Math.log10(Math.abs(value)))
      const full = Number(`1.${'1'.repeat(Math.max(0, digits - 1))}e${String(decade)}`)
      longest = Math.max(longest, readoutText(Math.sign(value) * full, digits).length)
    }
  }
  return longest
}

/**
 * Get the value of a range knob nearest a value of its slider.
 *
 * The slider moves freely, so a drag is put onto the knob here: onto the value
 * of its ladder or the declared value (a bound, the default, a named stop)
 * which is nearest, a declared value where the two are as near.
 *
 * @param axis the knob, of the kind `range`
 * @param value the value of the slider
 * @returns the value the knob takes, within its bounds
 */
export function nearestValue(axis: PanelAxis, value: number): number {
  const low = axis.min ?? 0
  const high = axis.max ?? 0
  if (!(high > low)) {
    return low
  }
  const step = rangeStep(axis)
  const within = Math.min(high, Math.max(low, value))
  const rung = Math.min(high, tidy(low + Math.round((within - low) / step) * step))
  let nearest = rung
  for (const point of declaredPoints(axis)) {
    if (Math.abs(point - within) <= Math.abs(nearest - within)) {
      nearest = point
    }
  }
  return nearest
}

/**
 * Get the value a key moves a range knob to.
 *
 * The arrow keys move to the next value of the ladder or the next declared
 * value, whichever comes first, so they stop at every named stop; Page Up and
 * Page Down move by ten steps onto the ladder, Home and End to the bounds. The
 * slider moves freely, which leaves the keys to the knob: a browser moves a
 * slider of no step by a hundredth of its span, which is no value of the
 * ladder.
 *
 * @param axis the knob, of the kind `range`
 * @param value the value the knob is at
 * @param key the `key` of the `keydown` event
 * @returns the value, the value it is at where it can go no further that way,
 *   and `null` for a key the knob does not act on
 */
export function keyedValue(axis: PanelAxis, value: number, key: string): number | null {
  const low = axis.min ?? 0
  const high = axis.max ?? 0
  const step = rangeStep(axis)
  const steps = (value - low) / step
  const rung = (index: number): number => Math.min(high, Math.max(low, tidy(low + index * step)))
  const above = (): number =>
    Math.min(
      high,
      ...[rung(Math.floor(steps + ON_LADDER) + 1), ...declaredPoints(axis)].filter(
        (one) => one > value && !sameValue(one, value),
      ),
    )
  const below = (): number =>
    Math.max(
      low,
      ...[rung(Math.ceil(steps - ON_LADDER) - 1), ...declaredPoints(axis)].filter(
        (one) => one < value && !sameValue(one, value),
      ),
    )
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return value >= high ? value : above()
    case 'ArrowLeft':
    case 'ArrowDown':
      return value <= low ? value : below()
    case 'PageUp':
      return value >= high ? value : rung(Math.floor(steps + ON_LADDER) + PAGE_STEPS)
    case 'PageDown':
      return value <= low ? value : rung(Math.ceil(steps - ON_LADDER) - PAGE_STEPS)
    case 'Home':
      return low
    case 'End':
      return high
    default:
      return null
  }
}

/**
 * Get the named stops of a range knob.
 *
 * @param axis the knob
 * @returns the choices of a range knob which lie within its bounds, in the
 *   order it declares them; none for a choice knob, whose choices are its
 *   values and no stops on a slider
 */
export function stopsOf(axis: PanelAxis): PanelChoice[] {
  if (axis.kind !== 'range') {
    return []
  }
  const low = axis.min ?? Number.NEGATIVE_INFINITY
  const high = axis.max ?? Number.POSITIVE_INFINITY
  return axis.choices.filter((one) => one.value >= low && one.value <= high)
}

/**
 * Get whether two values of a knob are one value.
 *
 * A value is a number of a payload or of a control, so it is compared with a
 * tolerance of the last bits a value of a slider is computed with.
 *
 * @param one a value
 * @param other another value
 * @returns whether they are equal to a part in a billion of their magnitude
 */
export function sameValue(one: number, other: number): boolean {
  return Math.abs(one - other) <= ON_LADDER * Math.max(1, Math.abs(one), Math.abs(other))
}

/**
 * Get the choice of a list a value is at.
 *
 * @param choices the choices, the named stops of a range knob or the choices of a choice knob
 * @param value the value
 * @returns the first choice whose value it is, `null` for a value which is none of them
 */
export function choiceAt(choices: PanelChoice[], value: number): PanelChoice | null {
  return choices.find((one) => sameValue(one.value, value)) ?? null
}

/**
 * Get the value a knob takes for a value which is one of its numbers to the
 * last bits.
 *
 * A value which is a bound or a choice of its knob within the tolerance of
 * `sameValue` - a value a host computed, `0.30000000000000004` for a choice of
 * 0.3 - is taken for that number and sent as it, since the endpoint compares a
 * value with the numbers of the declaration exactly and refuses one it does not
 * take. Every other value is the value as it is.
 *
 * @param axis the knob
 * @param value the value
 * @returns the bound or the choice it is, else the value
 */
export function snapValue(axis: PanelAxis, value: number): number {
  if (axis.kind === 'choice') {
    return choiceAt(axis.choices, value)?.value ?? value
  }
  for (const bound of [axis.min, axis.max]) {
    if (bound !== null && sameValue(bound, value)) {
      return bound
    }
  }
  return choiceAt(stopsOf(axis), value)?.value ?? value
}

/**
 * Get whether a value is a value a knob takes.
 *
 * @param axis the knob
 * @param value the value
 * @returns whether it is a finite number within the bounds of a range knob, or
 *   one of the choices of a choice knob
 */
export function validValue(axis: PanelAxis, value: number): boolean {
  if (!Number.isFinite(value)) {
    return false
  }
  if (axis.kind === 'choice') {
    return choiceAt(axis.choices, value) !== null
  }
  const low = axis.min ?? Number.NEGATIVE_INFINITY
  const high = axis.max ?? Number.POSITIVE_INFINITY
  return value >= low - ON_LADDER * Math.abs(low) && value <= high + ON_LADDER * Math.abs(high)
}

/**
 * Read the value a control carries.
 *
 * @param event the `input` or `change` event of the control
 * @returns the value, `null` for a target which is no control or a value which
 *   is no number
 */
export function controlValue(event: Event): number | null {
  const target = event.target
  if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLSelectElement)) {
    return null
  }
  const value = Number(target.value)
  return Number.isFinite(value) ? value : null
}

/**
 * Keep the keys a knob acts on to the knob.
 *
 * A key event leaves the shadow root retargeted at the element, so a host which
 * decides on the target - reveal.js skips a key whose active element is an
 * `input` - sees the element and not the knob, and a deck would turn the slide
 * under a reader who moves a knob with the arrow keys. The event stops here
 * instead, at the knob, and only for the keys the knob uses (the arrows and the
 * keys of a page of a slider and a select, Space of the switch of an unknown
 * knob): every other key reaches the host as it does without the element.
 *
 * @param event the `keydown` event of the controls
 */
export function keepControlKeys(event: KeyboardEvent): void {
  const target = event.target
  const isControl =
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && target.type === 'range')
  // the switch of the unknown state of an optional knob flips on Space, which a deck reads as
  // the next slide
  const isSwitch = target instanceof HTMLInputElement && target.type === 'checkbox'
  if ((isControl && CONTROL_KEYS.has(event.key)) || (isSwitch && event.key === ' ')) {
    event.stopPropagation()
  }
}

/** What the attribute `values` of a panel says. */
export type HostValues =
  /** The attribute is absent, or empty, which is what an absent one is read as. */
  | { kind: 'absent' }
  /** The attribute cannot be read; the panel is as if it were absent. */
  | { kind: 'malformed'; reason: string }
  /** The values the host sets, by the id of the knob. */
  | { kind: 'given'; values: Record<string, number> }

/**
 * Read the attribute `values` of a panel: the knobs the host of the panel owns.
 *
 * It is a JSON object of knob id to number. Text which is no JSON, JSON which
 * is no object, and an object one of whose values is no finite number are read
 * as nothing at all, so a host which writes it wrong gets the panel it gets
 * without it and not a panel of some of its knobs. Which ids are knobs of the
 * panel is not decided here: the panel ignores an id it does not declare.
 *
 * @param text the text of the attribute, `undefined` for an absent one
 * @returns what it says
 */
export function hostValues(text: string | undefined): HostValues {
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
  const entries: [string, number][] = []
  for (const [id, value] of Object.entries(parsed)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { kind: 'malformed', reason: `gives the knob '${id}' no finite number` }
    }
    entries.push([id, value])
  }
  // `fromEntries` defines every id as a property of its own, `__proto__` among
  // them, which an assignment would take for the prototype
  return { kind: 'given', values: Object.fromEntries(entries) }
}

/**
 * Get the value a record of knob values holds for a knob of its own.
 *
 * A knob id is text of a declaration, so it may be the name of a property every
 * object inherits, `constructor` or `toString`, which a plain lookup answers
 * with a function.
 *
 * @param values the values by the id of the knob
 * @param id the id of the knob
 * @returns its value, `undefined` for a knob the record does not hold
 */
export function ownValue(values: Record<string, number>, id: string): number | undefined {
  return Object.hasOwn(values, id) ? values[id] : undefined
}

/** The most titles the description of a shared control names before it counts the rest. */
export const DRIVES_NAMED = 3

/**
 * Write what a shared control of a page sets, which a screen reader reads as its description.
 *
 * The control is described by the titles of the panels it sets, each title once (two panels of
 * one title, the parts of a drawing of one organ, are not named twice), and at most
 * `DRIVES_NAMED` of them: a control which sets every panel of a page says so and counts them,
 * since a page of a figure has dozens of them and a reader hears the description on every focus
 * of the control (#35), and one which sets more than that but not all names the first and counts
 * the others.
 *
 * @param titles the titles of the panels the control sets, in the order of the page
 * @param onPage the number of panels of the page
 * @returns the description, e.g. `Sets Plasma, Urine`, `Sets all 31 plots of this page` or
 *   `Sets liver, kidney, heart and 4 other plots`
 */
export function drivesText(titles: string[], onPage: number): string {
  const distinct = [...new Set(titles.map((one) => one.trim()).filter((one) => one !== ''))]
  if (distinct.length <= DRIVES_NAMED) {
    return `Sets ${distinct.join(', ')}`
  }
  if (titles.length >= onPage) {
    return `Sets all ${String(titles.length)} plots of this page`
  }
  const named = distinct.slice(0, DRIVES_NAMED)
  const others = titles.filter((one) => !named.includes(one.trim())).length
  return `Sets ${named.join(', ')} and ${String(others)} other ${others === 1 ? 'plot' : 'plots'}`
}

/**
 * The least distance between the ticks of two stops under a slider, in px, which draws its stops
 * as ticks: a tick is a target of a pointer as wide (WCAG 2.5.8), so every stop is reached with a
 * click or a tap on its own tick. Stops closer than this are named by the select of the stops.
 */
export const TICK_TARGET = 24

/**
 * The text of the tick of a stop under a slider: the label of the stop, but its number alone where
 * the label is a number and the unit of the knob, which the label of the knob names once, so a
 * tick of `1 ml/min/g` reads `1` and a stop named in words keeps its words. The number is the one
 * the label writes, which may round the value of the stop (`2200 mg` of a stop at 2197.955 mg):
 * every tick of a card which is a number reads as a number without its unit, whatever the digits
 * of its value, so the ticks of two knobs of one unit read alike.
 *
 * @param axis the knob
 * @param stop the stop
 * @returns the text of its tick
 */
export function tickText(axis: PanelAxis, stop: PanelChoice): string {
  return stopNumber(axis, stop) ?? stop.label
}

/**
 * Get the number a stop of a range knob is named with, where its label is a number and the unit
 * of the knob (`2200 mg` of a knob in mg): the number as the label writes it, which the tick of
 * the stop and the readout of the knob at that stop show, so the two read alike.
 *
 * @param axis the knob
 * @param stop the stop
 * @returns the number of its label, `null` for a stop named otherwise, in words or in another
 *   unit, and for a knob of no unit
 */
export function stopNumber(axis: PanelAxis, stop: PanelChoice): string | null {
  const label = stop.label.replace(/\u00a0/g, ' ').trim()
  const unit = (axis.unit ?? '').trim()
  if (unit === '' || NO_UNITS.has(unit) || !label.endsWith(` ${unit}`)) {
    return null
  }
  const number = label.slice(0, -unit.length - 1).trim()
  return number !== '' && Number.isFinite(Number(number)) ? number : null
}

/**
 * Get the centre of the thumb of a slider at some shares of its track, in px from the start of
 * the track: the thumb travels from half a thumb inside one end to as far inside the other.
 *
 * @param shares the shares of the track, from 0 at the minimum to 1 at the maximum
 * @param track the width of the track, in px
 * @param thumb the width of the thumb, in px
 * @returns the centre of the thumb at every share
 */
export function thumbCentres(shares: number[], track: number, thumb: number): number[] {
  const travel = Math.max(0, track - thumb)
  return shares.map((share) => thumb / 2 + travel * Math.min(1, Math.max(0, share)))
}

/**
 * Get whether the stops of a slider are drawn as ticks under it rather than named by a select:
 * where every two ticks are at least `TICK_TARGET` apart, so each is a target of its own.
 *
 * @param centres the centre of the tick of every stop, in px (`thumbCentres`)
 * @returns whether the stops are ticks
 */
export function ticksFit(centres: number[]): boolean {
  const sorted = [...centres].sort((a, b) => a - b)
  return sorted.every((one, index) => index === 0 || one - (sorted[index - 1] ?? 0) >= TICK_TARGET)
}

/**
 * Get where the labels of the ticks of a slider are drawn: each centred on its tick, and shifted
 * inside the track where it would reach past one of its ends, so a label at an end of the track
 * is aligned to that end and no label leaves the slider, however wide it is.
 *
 * @param centres the centre of the tick of every stop, in px from the start of the track
 * @param widths the width of the label of every stop as it is laid out, in px
 * @param start the first px of the track a label may cover
 * @param end the last px of the track a label may cover
 * @returns the start and the end of every label, in px from the start of the track; a label wider
 *   than the track starts at its start
 */
export function tickLabelBoxes(
  centres: number[],
  widths: number[],
  start: number,
  end: number,
): [number, number][] {
  const count = Math.min(centres.length, widths.length)
  return [...Array(count).keys()].map((index) => {
    const width = widths[index] ?? 0
    const centred = (centres[index] ?? 0) - width / 2
    const left = Math.max(start, Math.min(centred, end - width))
    return [left, left + width]
  })
}

/**
 * The least gap between the labels of two ticks, in px: two thirds of the small font of a label,
 * where 4 px read two numbers side by side (`2200 4400`) as one text with a space in it.
 */
export const TICK_LABEL_GAP = 8

/**
 * Get the ticks whose labels are drawn, where not every label fits beside the others: the first
 * and the last stop first, then the stop farthest from every stop taken so far, and so on, a
 * label drawn where it keeps a gap of `gap` px to every label drawn before, so the labels spread
 * evenly over the slider whatever its width; a tick whose label is left out keeps its tick.
 *
 * @param centres the centre of the tick of every stop, in px
 * @param boxes the start and the end of the label of every stop as it is laid out, in px
 * @param gap the least gap between two labels, in px
 * @returns the indices of the stops whose labels are drawn
 */
export function thinnedLabels(
  centres: number[],
  boxes: [number, number][],
  gap = TICK_LABEL_GAP,
): Set<number> {
  const count = Math.min(centres.length, boxes.length)
  const kept = new Set<number>()
  const tried = new Set<number>()
  const overlaps = (index: number): boolean => {
    const [start, end] = boxes[index] ?? [0, 0]
    return [...kept].some((other) => {
      const [low, high] = boxes[other] ?? [0, 0]
      return start < high + gap && end + gap > low
    })
  }
  const order = [...Array(count).keys()].sort((a, b) => (centres[a] ?? 0) - (centres[b] ?? 0))
  const queue = order.length > 1 ? [order[0], order[order.length - 1]] : order.slice(0, 1)
  for (const index of queue) {
    if (index !== undefined && !tried.has(index)) {
      tried.add(index)
      if (!overlaps(index)) {
        kept.add(index)
      }
    }
  }
  while (tried.size < count) {
    let best = -1
    let far = -1
    for (const index of order) {
      if (tried.has(index)) {
        continue
      }
      const near = Math.min(
        ...[...tried].map((other) => Math.abs((centres[index] ?? 0) - (centres[other] ?? 0))),
      )
      if (near > far) {
        far = near
        best = index
      }
    }
    tried.add(best)
    if (!overlaps(best)) {
      kept.add(best)
    }
  }
  return kept
}
