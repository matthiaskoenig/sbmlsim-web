/**
 * The spec of a live figure (`livefigure/2`), filled with the curves of a run and laid out for the
 * width it is drawn in.
 *
 * A live figure is the spec `figure/1` of a figure of a simulation experiment whose bound
 * elements carry no data; a run gives the curve of every bound element, which is written into the
 * element of its id, and the renderer of sbmlsim-core draws the spec as the static figure is
 * drawn. Nothing else of the spec changes, so the study data and every element no simulation
 * draws stay as the experiment drew them.
 */

import { shownUnit } from './units'
import type { FigureSpec, LiveElement } from './contract'
import { NARROW, drawnValue } from './map'

/** The least width of a plot of a live figure, in px: a narrower grid takes fewer columns. */
const PLOT_WIDTH = 320

/** The least font size of a figure, in px. */
const LEAST_FONT = 11

/**
 * The most size of each font of a live figure, in px: the type scale of the app, which the map
 * panels and the panels of curves draw in, so a figure of an experiment of large type is drawn in
 * the type of the page around it; a smaller size is kept, its weight always.
 */
const FONT_CAPS: Record<string, number> = {
  title: 14,
  plot_title: 13,
  label: 12,
  colorbar_label: 12,
  tick: 11,
  tick_y: 11,
  colorbar_tick: 11,
  legend: 11,
}

/** The least share of its sizes the fonts of a figure are drawn at in a narrow width. */
const LEAST_FONT_SCALE = 0.7

/** The height of a row of plots over its width where a figure is laid out again, on a phone. */
const ROW_ASPECT = 0.72

interface SpecPlot {
  row: number
  column: number
  row_span?: number
  column_span?: number
  elements?: Record<string, unknown>[]
  [field: string]: unknown
}

/**
 * Get a spec with the curves of a run in its bound elements.
 *
 * @param spec the spec of the declaration, which is not changed
 * @param elements the curve of every bound element by its id, none before the first run
 * @returns a copy of the spec with the `x` and `y` of every element of the run, a value which is
 *   no finite number a gap
 */
export function filledSpec(
  spec: FigureSpec,
  elements: Record<string, LiveElement> | null,
): FigureSpec {
  const copy = structuredClone(spec)
  // an axis of a quantity without a unit names none, `pH` and not `pH [dimensionless]`
  for (const plot of (copy.plots as Record<string, unknown>[] | undefined) ?? []) {
    for (const key of ['x', 'y', 'x2', 'y2']) {
      const axis = plot[key] as { unit?: unknown } | undefined
      if (axis !== undefined && typeof axis.unit === 'string' && shownUnit(axis.unit) === '') {
        delete axis.unit
      }
    }
  }
  if (elements === null) {
    return copy
  }
  for (const plot of (copy.plots as SpecPlot[] | undefined) ?? []) {
    for (const element of plot.elements ?? []) {
      const id = element.id
      const curve = typeof id === 'string' && Object.hasOwn(elements, id) ? elements[id] : undefined
      if (curve === undefined) {
        continue
      }
      element.x = curve.x.map(drawnValue)
      element.y = curve.y.map(drawnValue)
    }
  }
  return copy
}

/**
 * Get a spec laid out for the width it is drawn in.
 *
 * The figure is drawn at the width of its box with its fonts at their sizes in px, at most the
 * type scale of the app (`FONT_CAPS`), which shrink with a narrower box to `LEAST_FONT_SCALE` of
 * them and never below `LEAST_FONT`. A grid whose
 * columns would be narrower than `PLOT_WIDTH` takes fewer columns, its plots in their order
 * (where none spans several cells), so a phone draws the plots one below the other. The legends
 * go below the figure in a width narrower than `NARROW`, and wherever the caller asks for it: a
 * legend beside a plot widens the figure past its box, and where the figure drawn narrower by
 * that would be narrower than `NARROW`, the figure is drawn at the width of its box with its
 * legends below instead (`legendBelow`), so a figure of one column in a card of half a page fills
 * the card at its aspect and with its text at its sizes, rather than a small figure beside its
 * legend or a small one above it.
 *
 * @param spec the spec, which is not changed
 * @param width the width of its box, in px
 * @param legendBelow whether its legends go below it whatever the width
 * @returns the spec to draw
 */
export function fittedSpec(spec: FigureSpec, width: number, legendBelow = false): FigureSpec {
  const copy = structuredClone(spec)
  const drawn = Math.max(1, Math.round(width))
  const grid = (copy.grid as { rows?: number; columns?: number } | undefined) ?? {}
  const rows = Math.max(1, grid.rows ?? 1)
  const columns = Math.max(1, grid.columns ?? 1)
  const plots = (copy.plots as SpecPlot[] | undefined) ?? []
  const factor = Math.min(1, Math.max(LEAST_FONT_SCALE, drawn / spec.width))
  const fonts = (copy.fonts as Record<string, unknown> | undefined) ?? {}
  const given = (name: string, fallback: number): number => {
    const value = fonts[name]
    return typeof value === 'number' && value > 0 ? value : fallback
  }
  // the sizes of the renderer where the spec gives none, the plot titles the size of the labels
  const label = given('label', 13)
  const tick = given('tick', 11)
  const sizes: Record<string, number> = {
    title: given('title', 16),
    plot_title: given('plot_title', label),
    label,
    tick,
    tick_y: given('tick_y', tick),
    legend: given('legend', 11),
  }
  for (const name of ['colorbar_label', 'colorbar_tick']) {
    if (typeof fonts[name] === 'number') {
      sizes[name] = fonts[name]
    }
  }
  const sized: Record<string, unknown> = { ...fonts }
  for (const [name, size] of Object.entries(sizes)) {
    const cap = FONT_CAPS[name] ?? LEAST_FONT
    sized[name] = Math.max(LEAST_FONT, Math.min(cap, Math.round(size * factor * 10) / 10))
  }
  copy.fonts = sized
  copy.width = drawn
  const fit = Math.max(1, Math.min(columns, Math.floor(drawn / PLOT_WIDTH)))
  const single = plots.every((one) => (one.row_span ?? 1) === 1 && (one.column_span ?? 1) === 1)
  if (drawn < NARROW || legendBelow) {
    // a legend beside a plot of a phone would take most of its width: the entries of every plot
    // go below the figure
    copy.legend = {
      ...(copy.legend ?? {}),
      position: 'bottom',
    }
  }
  if (fit < columns && single && plots.length > 0) {
    const ordered = [...plots].sort((a, b) => a.row - b.row || a.column - b.column)
    ordered.forEach((one, index) => {
      one.row = Math.floor(index / fit)
      one.column = index % fit
    })
    const newRows = Math.ceil(ordered.length / fit)
    copy.grid = { ...grid, rows: newRows, columns: fit }
    copy.height = Math.round(newRows * (drawn / fit) * ROW_ASPECT)
    return copy
  }
  const rowHeight = spec.height / rows
  const scaled = rowHeight * (drawn / spec.width)
  copy.height = Math.round(
    rows * Math.max(scaled, drawn < NARROW ? (drawn / columns) * ROW_ASPECT : scaled),
  )
  return copy
}
