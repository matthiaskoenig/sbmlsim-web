/**
 * What a map panel and a live figure share with a panel of curves besides their figure: the head
 * an app gives before the declaration is read, the level of the title, the values of the knobs a
 * request sends and the line of the run under the figure.
 */

import type { PanelAxis, Provenance } from './contract'
import { hostValues, ownValue, shortNumber } from './knob'

/** The least and the most level of a heading. */
const LEAST_HEADING = 1
const MOST_HEADING = 6
/** The level of the title of a part without an attribute. */
export const DEFAULT_HEADING = 3

/** The characters of the hash of a run the line of the run shows. */
const HASH_SHOWN = 8

/** The digits of the seconds of a run. */
const SECOND_DIGITS = 2

/**
 * Read the attribute `head` of a part: the title and the subtitle an app gives.
 *
 * @param text the attribute, `undefined` for none
 * @returns the head, `null` for none or one which cannot be read
 */
export function givenHead(text: string | undefined): { title: string; subtitle: string } | null {
  if (text === undefined || text === '') {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }
    const fields = parsed as Record<string, unknown>
    return {
      title: typeof fields.title === 'string' ? fields.title : '',
      subtitle: typeof fields.subtitle === 'string' ? fields.subtitle : '',
    }
  } catch {
    return null
  }
}

/**
 * Get the tag of the title of a part.
 *
 * @param level the asked level
 * @returns `h1` to `h6`
 */
export function headingTagOf(level: number): string {
  const asked = Math.round(level)
  const shown = Number.isFinite(asked)
    ? Math.min(MOST_HEADING, Math.max(LEAST_HEADING, asked))
    : DEFAULT_HEADING
  return `h${String(shown)}`
}

/**
 * Get the knobs whose values the host owns, the attribute `values`.
 *
 * @param text the attribute
 * @returns the values, empty for none and for one which cannot be read
 */
export function hostedValues(text: string | undefined): Record<string, number> {
  const read = hostValues(text)
  return read.kind === 'given' ? read.values : {}
}

/**
 * Get the values a request of a part sends: every knob of it at the value its host or its own
 * control gives it, else at its default.
 *
 * @param axes the knobs of the part
 * @param hosted the values of the host
 * @param own the values of the own controls
 * @returns the values by the id of the knob
 */
export function requestValues(
  axes: PanelAxis[],
  hosted: Record<string, number>,
  own: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    axes.map((axis): [string, number] => [
      axis.id,
      ownValue(hosted, axis.id) ?? ownValue(own, axis.id) ?? axis.default,
    ]),
  )
}

/**
 * Get the items of the line of the run of an answer: the engine, the hash of the run and its
 * seconds, each drawn on one line with the separator before it, which vanishes where a narrow
 * card wraps the line between two items (`separated.css`).
 *
 * @param provenance the provenance of the answer
 * @param specHash the hash of the run
 * @returns the items
 */
export function runItems(provenance: Provenance, specHash: string): string[] {
  return [
    provenance.engine,
    `run ${specHash.slice(0, HASH_SHOWN)}`,
    `${shortNumber(provenance.seconds, SECOND_DIGITS)} s`,
  ].filter((one) => one !== '' && one !== ' s')
}

/**
 * Get how much wider than its box the renderer drew a figure: a legend which does not fit into
 * its plot goes right of it and widens the figure, which the box would then scale down with its
 * text. The caller draws the figure that much narrower again, so its text stays at its size.
 *
 * @param box the box the figure is drawn into
 * @param width the width the spec asked for, in px
 * @returns the px the drawn figure is wider, 0 for none
 */
export function drawnOverflow(box: HTMLElement | null, width: number): number {
  const drawn = Number(box?.querySelector('svg')?.getAttribute('width') ?? Number.NaN)
  return Number.isFinite(drawn) && drawn > width + 0.5 ? Math.ceil(drawn - width) : 0
}

/**
 * Get a colour of CSS as `#rrggbb`, which the renderer of sbmlsim-core takes: a colour as the
 * browser computes it, `rgb()` or `color(srgb ...)` of a `color-mix()`.
 *
 * @param computed the computed colour
 * @returns the colour, `null` for one which is no colour of sRGB
 */
export function hexColour(computed: string): string | null {
  const channel = (value: number): string =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, '0')
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(computed)
  if (rgb !== null) {
    return `#${channel(Number(rgb[1]))}${channel(Number(rgb[2]))}${channel(Number(rgb[3]))}`
  }
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(computed)
  if (srgb !== null) {
    return `#${channel(Number(srgb[1]) * 255)}${channel(Number(srgb[2]) * 255)}${channel(Number(srgb[3]) * 255)}`
  }
  return null
}

/**
 * Get a colour of the ramp as the element of a part resolves it: the private token of the scheme
 * of the element (`--_ramp-k` of `theme.css`) where the colour names the public one
 * (`seriesColour`, `shareColour`), which only a panel of curves exports inside its shadow root,
 * so the curves of a zone take the ramp of the scheme of the page as a panel beside them does.
 *
 * @param colour a colour of CSS, e.g. `var(--sbmlsim-ramp-1, rgb(68 1 84))`
 * @returns the colour with the private tokens of the ramp
 */
export function partRamp(colour: string): string {
  return colour.replaceAll('--sbmlsim-ramp-', '--_ramp-')
}

/**
 * Get the colours of CSS as the renderer takes them, resolved where they are drawn, so a colour of
 * the tokens of the scheme of the page (`var()`, `light-dark()`, `color-mix()`) is the colour the
 * page shows there.
 *
 * @param where the element whose scheme and tokens resolve them
 * @param colours the colours of CSS
 * @returns the colours as `#rrggbb`, `undefined` for one which does not resolve
 */
export function resolvedColours(where: Element | null, colours: string[]): (string | undefined)[] {
  if (where === null || typeof getComputedStyle !== 'function') {
    return colours.map(() => undefined)
  }
  const probe = document.createElement('span')
  probe.style.display = 'none'
  where.append(probe)
  try {
    return colours.map((colour) => {
      probe.style.color = ''
      probe.style.color = colour
      return hexColour(getComputedStyle(probe).color) ?? undefined
    })
  } finally {
    probe.remove()
  }
}

/**
 * Get a computed colour as `#rrggbb` where it is opaque: `rgb()`, `rgba()` and `color(srgb ...)`,
 * with an alpha after a comma or a slash, in a number or a percentage.
 *
 * @param computed the computed colour
 * @returns the colour, `null` for one which is transparent, translucent or no colour of sRGB
 */
export function opaqueColour(computed: string): string | null {
  const text = computed.trim()
  if (text === '' || text === 'transparent') {
    return null
  }
  const alpha =
    /\/\s*([\d.]+)(%?)\s*\)$/.exec(text) ??
    /^rgba\([^,)]*,[^,)]*,[^,)]*,\s*([\d.]+)(%?)\s*\)$/.exec(text)
  if (alpha !== null) {
    const value = Number(alpha[1]) / (alpha[2] === '%' ? 100 : 1)
    if (!(value >= 1)) {
      return null
    }
  }
  return hexColour(text)
}

/**
 * Get the colour of the surface an element is drawn on: the background of the element or of the
 * nearest ancestor which paints an opaque one, across the shadow roots it is drawn in, e.g. the
 * card of an app around a panel whose own background is transparent there.
 *
 * @param where the element
 * @returns the colour as `#rrggbb`, `undefined` where no ancestor paints an opaque one
 */
export function surfaceColour(where: Element | null): string | undefined {
  if (typeof getComputedStyle !== 'function') {
    return undefined
  }
  for (let element: Element | null = where; element !== null;) {
    const colour = opaqueColour(getComputedStyle(element).backgroundColor)
    if (colour !== null) {
      return colour
    }
    const root = element.getRootNode()
    element = element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }
  return undefined
}
