/**
 * The bindings of a drawing of an app to the knobs of its page: the elements of the drawing which
 * follow the knobs (`sbmlsim.panel_drawing` of sbmlsim, which checks them where the drawing is
 * declared and where the models of a service are registered).
 *
 * An element is bound by `data-bind="<knob id>"` and exactly one effect: a colour ramp of its fill
 * or stroke (`data-bind-fill`, `data-bind-stroke`, two or three stops `value:colour`, interpolated
 * in OKLab and clamped), a rotation (`data-bind-speed`, `value:seconds`, the period of a turn at
 * one value, inversely proportional to the value, around `data-bind-origin` or the centre of the
 * box of the element), a level (`data-bind-level`, the share of the value in the range of the knob
 * or in `low:high`, from the bottom of the box of the element), an opacity (`data-bind-opacity`,
 * `low:high`), a colour per choice (`data-bind-map`, `data-bind-map-stroke`) or a visibility per
 * choice (`data-bind-show`). A ramp or a map may have a dark variant (`-dark`), whose colours the
 * element takes on a dark scheme of the page (`light-dark()`).
 *
 * This module is pure - no dom of the page, no vue - so what a binding draws at a value is the
 * same in the figure and in a test: it reads the attributes of an element and gives the style
 * properties the figure sets, and the rate of a rotation, which the figure animates. A binding it
 * cannot read (an attribute of a newer sbmlsim, a value which does not parse) is none: the element
 * is drawn as the drawing draws it, never with a guess.
 */

import type { PanelAxis } from './contract'

/** The attributes of a drawing which bind an element to a knob, `DRAWING_BINDINGS` of sbmlsim. */
export const DRAWING_BINDINGS = [
  'data-bind',
  'data-bind-fill',
  'data-bind-fill-dark',
  'data-bind-stroke',
  'data-bind-stroke-dark',
  'data-bind-speed',
  'data-bind-origin',
  'data-bind-level',
  'data-bind-opacity',
  'data-bind-map',
  'data-bind-map-dark',
  'data-bind-map-stroke',
  'data-bind-map-stroke-dark',
  'data-bind-show',
] as const

/** The effects of a binding, of which a bound element has exactly one, `DRAWING_EFFECTS`. */
export const DRAWING_EFFECTS = [
  'data-bind-fill',
  'data-bind-stroke',
  'data-bind-speed',
  'data-bind-level',
  'data-bind-opacity',
  'data-bind-map',
  'data-bind-map-stroke',
  'data-bind-show',
] as const

/** An effect of a binding. */
export type DrawingEffect = (typeof DRAWING_EFFECTS)[number]

/** A stop of a ramp or an entry of a map: a value of the knob and its colour. */
export type Stop = readonly [number, string]

/** The binding of an element to a knob, as it is read from the attributes of the element. */
export interface DrawingBinding {
  /** The id of the knob the element follows. */
  knob: string
  /** The effect. */
  effect: DrawingEffect
  /** The stops of a ramp or the entries of a map, none for another effect. */
  stops: Stop[]
  /** The stops of the dark variant, none without one. */
  dark: Stop[]
  /** The value and the seconds of a turn at it, of a rotation. */
  period?: readonly [number, number]
  /** The centre of a rotation in the coordinates of the drawing, absent for the centre of its box. */
  origin?: readonly [number, number]
  /** The span `low:high` of a level or an opacity, absent for the range of the knob. */
  span?: readonly [number, number]
  /** The values of the choices at which the element is shown, of a show. */
  shown: number[]
}

/**
 * Read a finite number.
 *
 * @param text the text
 * @returns the number, `null` for a text which is none
 */
function finite(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') {
    return null
  }
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/**
 * Read the entries `value:colour` separated by `;` of a ramp or a map.
 *
 * @param text the value of the attribute
 * @returns the entries, `null` for a text which has an entry it cannot read
 */
function entries(text: string): Stop[] | null {
  const read: Stop[] = []
  for (const part of text.split(';')) {
    const at = part.indexOf(':')
    const value = at < 0 ? null : finite(part.slice(0, at))
    const colour = at < 0 ? '' : part.slice(at + 1).trim()
    if (value === null || colour === '') {
      return null
    }
    read.push([value, colour])
  }
  return read
}

/**
 * Read a pair of numbers `a:b`.
 *
 * @param text the value of the attribute
 * @returns the pair, `null` for a text which is none
 */
function pair(text: string): readonly [number, number] | null {
  const parts = text.split(':')
  const first = parts.length === 2 ? finite(parts[0] ?? '') : null
  const second = parts.length === 2 ? finite(parts[1] ?? '') : null
  return first === null || second === null ? null : [first, second]
}

/**
 * Read the binding of an element of a drawing.
 *
 * @param element the element
 * @returns the binding, `null` for an element which is not bound or whose binding cannot be read
 */
export function readBinding(element: Element): DrawingBinding | null {
  const knob = element.getAttribute('data-bind')?.trim() ?? ''
  if (knob === '' || knob.startsWith('readout:')) {
    return null
  }
  const effects = DRAWING_EFFECTS.filter((one) => element.hasAttribute(one))
  const effect = effects[0]
  if (effect === undefined || effects.length > 1) {
    return null
  }
  const text = element.getAttribute(effect) ?? ''
  const binding: DrawingBinding = { knob, effect, stops: [], dark: [], shown: [] }
  if (
    effect === 'data-bind-fill' ||
    effect === 'data-bind-stroke' ||
    effect === 'data-bind-map' ||
    effect === 'data-bind-map-stroke'
  ) {
    const stops = entries(text)
    if (stops === null) {
      return null
    }
    const ramp = effect === 'data-bind-fill' || effect === 'data-bind-stroke'
    if (
      ramp &&
      (stops.length < 2 || stops.some((one, i) => i > 0 && one[0] <= (stops[i - 1]?.[0] ?? 0)))
    ) {
      return null
    }
    const darkText = element.getAttribute(`${effect}-dark`)
    const dark = darkText === null ? [] : entries(darkText)
    const sameValues =
      dark !== null &&
      (dark.length === 0 ||
        (dark.length === stops.length && dark.every((one, i) => one[0] === stops[i]?.[0])))
    return { ...binding, stops, dark: sameValues ? dark : [] }
  }
  if (effect === 'data-bind-speed') {
    const period = pair(text)
    if (period === null || period[0] <= 0 || period[1] <= 0) {
      return null
    }
    const parts = (element.getAttribute('data-bind-origin') ?? '').trim().split(/\s+/)
    const x = parts.length === 2 ? finite(parts[0] ?? '') : null
    const y = parts.length === 2 ? finite(parts[1] ?? '') : null
    return { ...binding, period, ...(x === null || y === null ? {} : { origin: [x, y] }) }
  }
  if (effect === 'data-bind-level' || effect === 'data-bind-opacity') {
    if (text.trim() === '' && effect === 'data-bind-level') {
      return binding
    }
    const span = pair(text)
    return span === null || span[0] >= span[1] ? null : { ...binding, span }
  }
  const shown = text.trim() === '' ? [] : text.trim().split(/\s+/).map(finite)
  return shown.length === 0 || shown.some((one) => one === null)
    ? null
    : { ...binding, shown: shown as number[] }
}

/**
 * Get the colour of a value on a ramp: the colour between its two stops, mixed in OKLab, and the
 * colour of the first or the last stop outside of them.
 *
 * @param stops the stops, ascending in their values
 * @param value the value
 * @returns the colour, a colour of CSS
 */
export function rampColour(stops: readonly Stop[], value: number): string {
  const first = stops[0]
  const last = stops[stops.length - 1]
  if (first === undefined || last === undefined) {
    return ''
  }
  if (!Number.isFinite(value) || value <= first[0]) {
    return first[1]
  }
  if (value >= last[0]) {
    return last[1]
  }
  const index = stops.findIndex((one) => one[0] >= value)
  const high = stops[index] ?? last
  const low = stops[index - 1] ?? first
  if (high[0] === value) {
    return high[1]
  }
  const share = (value - low[0]) / (high[0] - low[0])
  const percent = Math.round((1 - share) * 10000) / 100
  return `color-mix(in oklab, ${low[1]} ${String(percent)}%, ${high[1]})`
}

/**
 * Get the colour of a value of a map: the colour of the entry of the value, none for a value
 * without one.
 *
 * @param stops the entries of the map
 * @param value the value
 * @returns the colour, empty for none
 */
function mapColour(stops: readonly Stop[], value: number): string {
  return stops.find((one) => one[0] === value)?.[1] ?? ''
}

/**
 * Get the share of a value in a span, clamped to 0 and 1.
 *
 * @param value the value
 * @param low the lower end
 * @param high the upper end
 * @returns the share
 */
function share(value: number, low: number, high: number): number {
  if (!Number.isFinite(value) || !(high > low)) {
    return 0
  }
  return Math.min(1, Math.max(0, (value - low) / (high - low)))
}

/**
 * Get the style properties a binding sets on its element at a value of its knob: the fill or the
 * stroke of a ramp or a map, `light-dark()` of the light and the dark colour where there is a dark
 * variant, the clip of a level, the opacity and the display of a show; a rotation sets its centre
 * here and is animated by its owner (`rotationRate`).
 *
 * @param binding the binding
 * @param axis the knob, `null` for one the page does not have, which sets nothing
 * @param value the value of the knob
 * @returns the style properties by their names, an empty value for one to clear
 */
export function bindingStyle(
  binding: DrawingBinding,
  axis: PanelAxis | null,
  value: number,
): Record<string, string> {
  if (axis === null) {
    return {}
  }
  const coloured = (colour: (stops: readonly Stop[]) => string): string => {
    const light = colour(binding.stops)
    const dark = binding.dark.length > 0 ? colour(binding.dark) : ''
    return light === '' ? '' : dark === '' ? light : `light-dark(${light}, ${dark})`
  }
  switch (binding.effect) {
    case 'data-bind-fill':
      return { fill: coloured((stops) => rampColour(stops, value)) }
    case 'data-bind-stroke':
      return { stroke: coloured((stops) => rampColour(stops, value)) }
    case 'data-bind-map':
      return { fill: coloured((stops) => mapColour(stops, value)) }
    case 'data-bind-map-stroke':
      return { stroke: coloured((stops) => mapColour(stops, value)) }
    case 'data-bind-level': {
      const [low, high] = binding.span ?? [axis.min ?? 0, axis.max ?? 1]
      const top = (1 - share(value, low, high)) * 100
      return { 'clip-path': `inset(${String(Math.round(top * 100) / 100)}% 0 0 0)` }
    }
    case 'data-bind-opacity': {
      const [low, high] = binding.span ?? [0, 1]
      return { opacity: String(Math.round(share(value, low, high) * 1000) / 1000) }
    }
    case 'data-bind-show':
      return { display: binding.shown.includes(value) ? 'inline' : 'none' }
    case 'data-bind-speed':
      return binding.origin === undefined
        ? { 'transform-box': 'fill-box', 'transform-origin': 'center' }
        : {
            'transform-box': 'view-box',
            'transform-origin': `${String(binding.origin[0])}px ${String(binding.origin[1])}px`,
          }
  }
}

/**
 * Get the rate of a rotation at a value: turns per second, the value over the value and the
 * seconds of the turn of the binding, so the period is inversely proportional to the value; none
 * at 0 and below.
 *
 * @param binding the binding, a rotation
 * @param value the value of the knob
 * @returns the turns per second, 0 for a rotation which stands still
 */
export function rotationRate(binding: DrawingBinding, value: number): number {
  if (binding.period === undefined || !Number.isFinite(value) || value <= 0) {
    return 0
  }
  const [at, seconds] = binding.period
  return value / (at * seconds)
}
