/**
 * The one rule of a unit as a reader reads it beside a label: a quantity without a unit - an empty
 * unit, `dimensionless` or `1` - shows none, so an axis reads `pH` and not `pH [dimensionless]`.
 * It is the rule of the labels of the axes of a panel, of the colour bars and the curves of a map
 * panel, of a live figure and of a population panel, and of the labels of the knobs, so a quantity
 * is spelled alike wherever it is drawn. Pure, no dom and no vue.
 */

/** The units a quantity without one is written in, which a label shows no unit for. */
export const NO_UNITS: ReadonlySet<string> = new Set(['', 'dimensionless', '1'])

/**
 * Get a unit as it is shown beside a label.
 *
 * @param unit the unit, `null` or absent for none
 * @returns the unit, trimmed, empty for a quantity without one
 */
export function shownUnit(unit: string | null | undefined): string {
  const trimmed = (unit ?? '').trim()
  return NO_UNITS.has(trimmed) ? '' : trimmed
}

/**
 * Get a label with its unit, `label [unit]`, or the label alone for a quantity without a unit.
 *
 * @param label the label
 * @param unit the unit, `null` or absent for none
 * @returns the label as it is drawn
 */
export function unitLabel(label: string, unit: string | null | undefined): string {
  const shown = shownUnit(unit)
  return shown === '' ? label : `${label} [${shown}]`
}
