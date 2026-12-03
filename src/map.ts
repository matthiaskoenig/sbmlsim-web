/**
 * The figures of a map panel as specs `figure/1` of the renderer of sbmlsim-core.
 *
 * A map panel (`mappanel/1`) shows one map per readout, the polygons of its geometry coloured by
 * the value of the target of each polygon at the time of a slider, and the time courses of a zone
 * a reader clicked. Nothing here draws: the functions write the specs, which the renderer of
 * sbmlsim-core draws, so a map in a page and the map of a static figure are one drawing, and
 * a frame of play which changes the values alone is recoloured in place (`figure.update`).
 *
 * The run of a map is the answer of a panel of one point (`panel/1`): `x` the times and
 * `curves[target][0]` the values of every target. A value which is no finite number (`null` in
 * JSON) is a polygon of the colour `missing`, never black and never transparent.
 */

import { shownUnit } from './units'
import type { ColorScale, MapDeclaration, MapReadout, PanelCurve } from './contract'

/** The placeholder of the id of a template of a curve of a zone: the target of a readout. */
export const ZONE_TARGET = '{target}'
/** The placeholder of the label of a template: the label of the readout. */
export const ZONE_READOUT = '{readout}'
/** The placeholder of the label of a template: the id of the zone. */
export const ZONE_ID = '{zone}'

/** The colour of a polygon without a value, the light grey of the renderer. */
export const MISSING = '#d3d3d3'

/**
 * The colours of the lines over a map, which are the colours of the axes and the titles of the
 * renderer (`FG_SOFT` and `FG` of its light theme): a page restyles all of them together through
 * the classes and colours of the renderer, so the outline, the marks, the selected zone and the
 * line of the time take the scheme of the page with the text of the figure (`part.css`), while
 * the fills of the polygons and their colour bar are the colours of the scale in either scheme.
 */
const INK = '#3b424d'

/** The colour of the outline of the zone a reader selected. */
const SELECTED = '#1b1f24'

/** The colour of the line of the time of the slider in the curves of a zone. */
const NOW = INK

/** The width of the outline of a polygon in its own fill, in px, which closes the seams. */
const SEAM = 0.75

/** The fill of a mark, the canvas of the renderer, which a page restyles as its surface. */
const CANVAS = '#ffffff'

/** The width of a figure below which it is laid out for a phone, in px. */
export const NARROW = 480

/** The least width of a map, its colour bar included, in px. */
const MAP_WIDTH = 200

/** The room of a colour bar right of a map: the bar, its tick labels and its label, in px. */
const BAR_ROOM = 72

/** The least width of a plot of the curves of a zone, in px. */
const ZONE_PLOT_WIDTH = 300

/** The answer of a run a map reads: the times and the values of every selection. */
export interface MapRun {
  /** The times of the rows, in the unit of the x of the map. */
  x: number[]
  /** The values of every selection, one row of one point: `curves[id][0][row]`. */
  curves: Record<string, (number | null)[][]>
}

/** The font sizes of a figure, in px of the page: the renderer draws them at 1:1. */
export interface Fonts {
  title: number
  plot_title: number
  label: number
  tick: number
  legend: number
}

/**
 * Get the font sizes of a figure drawn in a width: no text of a phone is smaller than 11 px.
 *
 * @param width the width the figure is drawn in, in px
 * @returns the sizes
 */
export function fontsOf(width: number): Fonts {
  return width < NARROW
    ? { title: 14, plot_title: 13, label: 12, tick: 11, legend: 11 }
    : { title: 14, plot_title: 13, label: 12, tick: 11, legend: 11 }
}

/**
 * Get the curves of a zone, the templates of a map filled in for every readout.
 *
 * It fills them as `MapPanel.zone_curves` of sbmlsim does: per readout and template, in their
 * order, `{target}` of the id is the target of the readout in the zone, `{readout}` and `{zone}`
 * of the label are the label of the readout and the id of the zone, by plain replacement, the
 * unit is the one of the template, else the one of the readout, and a curve is taken once.
 *
 * @param declaration the map panel
 * @param zone the id of a polygon
 * @returns the curves, none for an id which is no polygon
 */
export function zoneCurves(declaration: MapDeclaration, zone: string): PanelCurve[] {
  const k = declaration.geometry.ids.indexOf(zone)
  if (k < 0) {
    return []
  }
  const curves = new Map<string, PanelCurve>()
  for (const readout of declaration.readouts) {
    const target = readout.targets[k] ?? ''
    for (const template of declaration.curves_of_zone) {
      const id = template.id.split(ZONE_TARGET).join(target)
      if (curves.has(id)) {
        continue
      }
      curves.set(id, {
        id,
        label: template.label.split(ZONE_READOUT).join(readout.label).split(ZONE_ID).join(zone),
        unit: template.unit ?? readout.unit,
        scale: template.scale,
      })
    }
  }
  return [...curves.values()]
}

/**
 * Get the rows of a run which are frames of the slider.
 *
 * A time of a change is two rows of one time, the state before the change and after it: the
 * frame of that time is the state after it, as the curves of a panel draw it.
 *
 * @param x the times of the rows
 * @returns the indices of the rows, in their order
 */
export function framesOf(x: number[]): number[] {
  const rows: number[] = []
  for (let row = 0; row < x.length; row += 1) {
    if (row + 1 < x.length && x[row + 1] === x[row]) {
      continue
    }
    rows.push(row)
  }
  return rows
}

/**
 * Get the frame nearest to a time.
 *
 * @param frames the rows of the frames
 * @param x the times of the rows
 * @param time the time, `null` for the end
 * @returns the index of the frame, 0 for a run without one
 */
export function frameAt(frames: number[], x: number[], time: number | null): number {
  if (frames.length === 0) {
    return 0
  }
  if (time === null) {
    return frames.length - 1
  }
  let best = 0
  let distance = Number.POSITIVE_INFINITY
  frames.forEach((row, index) => {
    const away = Math.abs((x[row] ?? Number.NaN) - time)
    if (away < distance) {
      best = index
      distance = away
    }
  })
  return best
}

/**
 * Get a value as the renderer takes it: a finite number, else `null`, a gap.
 *
 * @param value a value of a run
 * @returns the value, `null` for one which is no finite number
 */
export function drawnValue(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Get the values of the polygons of a readout at a row of a run.
 *
 * @param readout the readout
 * @param run the run, `null` before the first one
 * @param row the row
 * @returns one value per polygon, `null` for one which has none
 */
export function valuesAt(readout: MapReadout, run: MapRun | null, row: number): (number | null)[] {
  return readout.targets.map((target) =>
    run === null ? null : drawnValue(run.curves[target]?.[0]?.[row]),
  )
}

/**
 * Get the colour scale of a readout over a run: its declared ends, and the ends it leaves to the
 * data the smallest and the largest finite value of its targets over every row (positive ones on
 * a log scale), so the colours of a value do not change while the slider moves. A map of a scan
 * of its page takes the ends over the runs of every value of the scan (`others`), so the colours
 * of a value do not change either when a reader shows another value of the scan.
 *
 * @param readout the readout
 * @param run the run, `null` before the first one
 * @param others the runs of the other values of a scan, none without one
 * @returns the scale with both ends, `low` equal to `high` for data of one value
 */
export function scaleOf(
  readout: MapReadout,
  run: MapRun | null,
  others: (MapRun | null)[] = [],
): ColorScale {
  const given = readout.scale
  const log = given?.log ?? false
  let low = Number.POSITIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  const runs = [run, ...others].filter((one): one is MapRun => one !== null)
  if (given?.low == null || given.high == null) {
    for (const target of readout.targets) {
      for (const value of runs.flatMap((one) => one.curves[target]?.[0] ?? [])) {
        if (typeof value === 'number' && Number.isFinite(value) && (!log || value > 0)) {
          low = Math.min(low, value)
          high = Math.max(high, value)
        }
      }
    }
  }
  const data = low <= high
  const fallback = log ? [1, 10] : [0, 1]
  const lowEnd = given?.low ?? (data ? low : (fallback[0] ?? 0))
  const highEnd = given?.high ?? (data ? high : (fallback[1] ?? 1))
  const stops = given?.stops ?? []
  return {
    name: stops.length > 0 ? null : (given?.name ?? 'viridis'),
    stops,
    low: Math.min(lowEnd, highEnd),
    high: Math.max(lowEnd, highEnd),
    center: given?.center ?? null,
    log,
    gamma: given?.gamma ?? null,
    start: given?.start ?? 0,
    end: given?.end ?? 1,
  }
}

/**
 * Get a scale as the spec takes it: the fields of a named map or of stops, no `null`.
 *
 * @param scale the scale with both ends
 * @returns the `ColorScale` of the spec
 */
function specScale(scale: ColorScale): Record<string, unknown> {
  return {
    ...(scale.stops.length > 0 ? { stops: scale.stops } : { name: scale.name ?? 'viridis' }),
    low: scale.low,
    high: scale.high,
    ...(scale.center === null ? {} : { center: scale.center }),
    ...(scale.log ? { log: true } : {}),
    ...(scale.gamma === null ? {} : { gamma: scale.gamma }),
    start: scale.start,
    end: scale.end,
  }
}

/** An axis which draws nothing: a map has no axes. */
const NO_AXIS = {
  label_visible: false,
  ticks_visible: false,
  line_visible: false,
}

/**
 * Get whether the map of a readout draws no colour bar of its own: the map after it in its row
 * has the same scale, resolved over the run, and the same unit, so the one bar right of the last
 * of them stands for both.
 *
 * @param scales the scale of every readout, resolved (`scaleOf`)
 * @param units the unit of every readout as it is shown
 * @param index the readout
 * @param columns the columns of the grid of the maps
 * @returns whether the next map of the row shares its bar
 */
function sharesBar(
  scales: ColorScale[],
  units: (string | null)[],
  index: number,
  columns: number,
): boolean {
  const next = index + 1
  return (
    next < scales.length &&
    Math.floor(next / columns) === Math.floor(index / columns) &&
    JSON.stringify(scales[next]) === JSON.stringify(scales[index]) &&
    (units[next] ?? null) === (units[index] ?? null)
  )
}

/**
 * Get the label of the colour bar of a map, labelled as an axis is: `[unit]` for the bar of one
 * map, whose title names its readout, and the labels of the readouts with the unit for a bar
 * the maps of a row before it share (`oxygen, ATP [mmol/l]`); empty for a readout of no unit.
 * Which maps share a bar is decided by their scales resolved over the run, as the bars are drawn
 * (`sharesBar`), so a map with a bar of its own is never named on another one.
 *
 * @param readouts the readouts
 * @param scales the scale of every readout, resolved (`scaleOf`)
 * @param units the unit of every readout as it is shown
 * @param index the readout the bar is drawn beside, the last of the maps which share it
 * @param columns the columns of the grid of the maps
 * @returns the label
 */
export function barLabel(
  readouts: MapReadout[],
  scales: ColorScale[],
  units: (string | null)[],
  index: number,
  columns: number,
): string {
  let first = index
  while (first > 0 && sharesBar(scales, units, first - 1, columns)) {
    first -= 1
  }
  const unit = shownUnit(units[index])
  const shown = unit === '' ? '' : `[${unit}]`
  if (first === index) {
    return shown
  }
  const names = readouts.slice(first, index + 1).map((one) => one.label)
  return [names.join(', '), shown].filter((one) => one !== '').join(' ')
}

/**
 * Get the columns of a grid of plots in a width.
 *
 * @param width the width, in px
 * @param plots the plots
 * @param least the least width of a plot, in px
 * @returns the columns, at least 1 and at most the plots
 */
export function columnsOf(width: number, plots: number, least: number): number {
  return Math.max(1, Math.min(plots, Math.floor(width / least)))
}

/**
 * Get the height of the box of the polygons of a geometry over its width.
 *
 * @param declaration the map panel
 * @returns the ratio, 1 for a geometry without points
 */
function aspectOf(declaration: MapDeclaration): number {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const polygon of declaration.geometry.rings) {
    for (const ring of polygon) {
      for (const [x, y] of ring) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
    }
  }
  return x1 > x0 && y1 > y0 ? (y1 - y0) / (x1 - x0) : 1
}

/**
 * Get the middle of the x of the polygons of a geometry.
 *
 * @param declaration the map panel
 * @returns the middle, 0 for a geometry without points
 */
function middleOf(declaration: MapDeclaration): number {
  let [low, high] = [Infinity, -Infinity]
  for (const polygon of declaration.geometry.rings) {
    for (const ring of polygon) {
      for (const [x] of ring) {
        low = Math.min(low, x)
        high = Math.max(high, x)
      }
    }
  }
  return high >= low ? (low + high) / 2 : 0
}

/** What a spec of the maps of a panel is drawn of. */
export interface MapState {
  /** The map panel. */
  declaration: MapDeclaration
  /** The run, `null` before the first one. */
  run: MapRun | null
  /** The scale of every readout, in their order (`scaleOf`). */
  scales: ColorScale[]
  /** The row of the run the maps show. */
  row: number
  /** The id of the zone a reader selected, `null` for none. */
  selected: string | null
  /** The width the figure is drawn in, in px. */
  width: number
  /** The unit of every readout as it is shown, `null` for none. */
  units: (string | null)[]
  /**
   * The fill and the edge of the marks, `#rrggbb`, resolved in the scheme of the page: the
   * renderer draws a mark as a copy of a symbol of its definitions, which a stylesheet of the
   * page does not restyle; the canvas and the axes of the light theme without.
   */
  marks?: { fill: string; edge: string }
  /**
   * The small multiples of a scan of the page: one map per value of the scan, each of the run of
   * its value at the row of the slider, titled with the value, on the scale of the readout over
   * every value with one colour bar per readout, which names the readout where there are several;
   * none, and fewer than two values, draws the maps of `run` alone.
   */
  multiples?: MapMultiples
  /**
   * The geometry of the renderer of the page (`Plot.geometry`), which the rows of the small
   * multiples are sized by, so a map takes the whole width of its cell at the aspect of its
   * geometry; an estimate of the room of the renderer without.
   */
  geometry?: (spec: object) => { plots: { rect: { width: number; height?: number } }[] }
}

/** The small multiples of the maps of a scan: the run of every value and its text. */
export interface MapMultiples {
  /** The run of every value of the scan, in its order, `null` for a value which failed. */
  runs: (MapRun | null)[]
  /** Every value as a reader reads it, e.g. `0.5 ml/min`. */
  labels: string[]
  /**
   * The title of the map of every value, short: its number alone where the knob is the title of
   * the figure with its unit (`title`), its name where it has one; the label without.
   */
  titles?: string[]
  /** The title of the figure, the label of the knob of the scan with its unit, none without. */
  title?: string
}

/** The room the renderer keeps at either end of a row of plots without axes, in px. */
const EDGE_ROOM = 20
/** The room the renderer keeps between two plots without axes, in px. */
const GAP_ROOM = 20
/** The least width of a map of the small multiples, in px. */
const MULTIPLE_MIN = 104

/**
 * Get the width of a map of the small multiples in some columns, as the renderer lays them out
 * about: the width less the room at the ends and the gaps, shared by the columns; the colour bar of
 * the maps is under them and takes no room of a row.
 *
 * @param width the width of the figure, in px
 * @param columns the columns
 * @returns the width of a map, in px
 */
export function multipleWidth(width: number, columns: number): number {
  return (width - 2 * EDGE_ROOM - (columns - 1) * GAP_ROOM) / columns
}

/** The columns of the small multiples of a scan, and whether the last row is centred. */
export interface MultipleLayout {
  /** The maps of a full row. */
  columns: number
  /** Whether the maps of the last row, fewer than `columns`, are centred under the others. */
  centred: boolean
}

/**
 * Get the columns of the small multiples of a scan in a width: as many maps side by side as are
 * `MULTIPLE_MIN` wide or wider, at least two where two values or more are drawn, so a phone draws
 * a grid of two columns and not a column of maps a screen high each. A last row of fewer maps is
 * centred under the rows before it, so a lone map of three values in two columns sits in the
 * middle; the maps of a row of one value more are taken where they are still `MULTIPLE_MIN` wide,
 * so three values on a wide screen are one row.
 *
 * @param width the width, in px
 * @param values the values of the scan
 * @returns the columns and whether the last row is centred
 */
export function multipleLayout(width: number, values: number): MultipleLayout {
  let fit = 1
  while (fit < values && multipleWidth(width, fit + 1) >= MULTIPLE_MIN) {
    fit += 1
  }
  const columns = Math.min(values, Math.max(2, fit))
  return { columns, centred: values % columns !== 0 }
}

/**
 * Get the columns of the small multiples of a scan in a width (`multipleLayout`).
 *
 * @param width the width, in px
 * @param values the values of the scan
 * @returns the columns
 */
export function multipleColumns(width: number, values: number): number {
  return multipleLayout(width, values).columns
}

/**
 * Shorten a title to a width with an ellipsis, measured with the widths of a bold sans serif of a
 * size, about as the renderer measures it, so a title of a long name of a value is one line which
 * ends in `…` rather than two lines which push the map down.
 *
 * @param text the title
 * @param width the width it has, in px
 * @param size the size of its font, in px
 * @returns the title, or as much of it as fits and `…`
 */
export function fittedTitle(text: string, width: number, size: number): string {
  const wide = (one: string): number => Array.from(one).length * size * 0.6
  if (wide(text) <= width) {
    return text
  }
  const chars = Array.from(text)
  while (chars.length > 1 && wide(`${chars.join('').trimEnd()}…`) > width) {
    chars.pop()
  }
  return `${chars.join('').trimEnd()}…`
}

/**
 * Get the spec of the maps of a panel: one plot per readout, side by side and in as many rows as
 * the width needs, each with the colour bar of its scale (one bar for a run of maps of one scale
 * and unit in a row, right of the last of them), the outline and the marks of the geometry over
 * the polygons and the outline of the selected zone.
 *
 * Only the values of the polygons change from one row of a run to another, so the renderer
 * recolours a frame of play in place.
 *
 * @param state what it is drawn of
 * @returns the spec
 */
export function mapSpec(state: MapState): Record<string, unknown> {
  const { declaration, run, row, selected, width, units } = state
  const readouts = declaration.readouts
  const multiples = state.multiples
  const many = multiples !== undefined && multiples.runs.length > 1
  const layout = many
    ? multipleLayout(width, multiples.runs.length)
    : { columns: columnsOf(width, readouts.length, MAP_WIDTH), centred: false }
  const columns = layout.columns
  // the small multiples of a readout start a row of their own, the readouts one after another
  const blockRows = many ? Math.ceil(multiples.runs.length / columns) : 0
  const rows = many ? blockRows * readouts.length : Math.ceil(readouts.length / columns)
  const fonts = fontsOf(width)
  const cell = width / columns
  // a map of the small multiples takes its whole cell, the one colour bar of its readout right of
  // the row; a map alone keeps the room of its own bar
  const panel = many ? Math.max(40, multipleWidth(width, columns)) : Math.max(40, cell - BAR_ROOM)
  const titleRoom = fonts.plot_title * 2 + 12
  const rowHeight = Math.round(panel * aspectOf(declaration) + titleRoom)
  const zone = selected === null ? -1 : declaration.geometry.ids.indexOf(selected)
  const scales = readouts.map((readout, index) => state.scales[index] ?? scaleOf(readout, run))
  const marks = state.marks ?? { fill: CANVAS, edge: INK }
  /**
   * Get the elements of the map of a readout of a run: its polygons, the outline and the marks of
   * the geometry and the outline of the selected zone.
   *
   * @param readout the readout
   * @param scale the scale of the readout as the spec takes it
   * @param drawn the run the polygons are coloured by
   * @param suffix what makes the ids of the elements of a map of the small multiples distinct
   * @returns the elements
   */
  function mapElements(
    readout: MapReadout,
    scale: Record<string, unknown>,
    drawn: MapRun | null,
    suffix: string,
  ): Record<string, unknown>[] {
    const elements: Record<string, unknown>[] = [
      {
        id: `${readout.id}${suffix}-map`,
        kind: 'polygons',
        rings: declaration.geometry.rings,
        polygon_ids: declaration.geometry.ids,
        values: valuesAt(readout, drawn, row),
        scale,
        missing: MISSING,
        pickable: true,
        // every polygon outlined in its own fill, a hairline which closes the seams the
        // antialiasing leaves between neighbours, through which the card shows
        stroke_width: SEAM,
      },
    ]
    if (declaration.geometry.outline.length > 0) {
      elements.push({
        id: `${readout.id}${suffix}-outline`,
        kind: 'polygon',
        paths: declaration.geometry.outline,
        style: {
          color: INK,
          line: { type: 'solid', width: 1.2 },
          fill: { color: INK, opacity: 0 },
        },
      })
    }
    if (zone >= 0) {
      elements.push({
        id: `${readout.id}${suffix}-selected`,
        kind: 'polygon',
        paths: declaration.geometry.rings[zone],
        style: {
          color: SELECTED,
          line: { type: 'solid', width: 2 },
          fill: { color: SELECTED, opacity: 0 },
        },
      })
    }
    if (declaration.geometry.marks.length > 0) {
      elements.push({
        id: `${readout.id}${suffix}-marks`,
        kind: 'curve',
        x: declaration.geometry.marks.map((mark) => mark.x),
        y: declaration.geometry.marks.map((mark) => mark.y),
        style: {
          color: marks.edge,
          line: { type: 'none', width: 0 },
          marker: { type: 'circle', size: 6, fill: marks.fill, edge: marks.edge, edge_width: 1.2 },
        },
      })
    }
    return elements
  }
  if (many) {
    return multiplesSpec(state, multiples, layout, panel, mapElements)
  }
  const plots = readouts.map((readout, index) => {
    const scale = specScale(scales[index] ?? scaleOf(readout, run))
    const elements = mapElements(readout, scale, run, '')
    return {
      id: `map-${readout.id}`,
      row: Math.floor(index / columns),
      column: index % columns,
      title: readout.label,
      x: NO_AXIS,
      y: NO_AXIS,
      aspect: 'equal',
      legend: false,
      ...(sharesBar(scales, units, index, columns)
        ? {}
        : { colorbar: { scale, label: barLabel(readouts, scales, units, index, columns) } }),
      elements,
    }
  })
  return {
    contract: 'figure/1',
    width: Math.max(1, Math.round(width)),
    height: rows * rowHeight,
    fonts: {
      title: fonts.title,
      plot_title: fonts.plot_title,
      label: fonts.label,
      tick: fonts.tick,
      legend: fonts.legend,
      label_weight: 'normal',
    },
    grid: { rows, columns, wspace: 0.35, hspace: 0.25 },
    plots,
  }
}

/** The thickness of the colour bar under the small multiples of a readout, in px. */
const BAR_THICKNESS = 14
/** The bands of the colour bar under the small multiples of a readout. */
const BAR_BANDS = 64
/** The least height of a row of the grid of the renderer (`MIN_PANEL` of sbmlsim-core), in px. */
const UNIT_MIN = 20
/** The gap the renderer keeps between two rows of its grid which no plot starts or ends at. */
const UNIT_GAP = 8
/** The room under the colour bar of the small multiples: its ticks and its label, in px. */
const BAR_AXIS_ROOM = 44

/**
 * The elements of the map of a readout of a run (`mapSpec`): its polygons, the outline and the
 * marks of the geometry and the outline of the selected zone.
 */
type MapElements = (
  readout: MapReadout,
  scale: Record<string, unknown>,
  drawn: MapRun | null,
  suffix: string,
) => Record<string, unknown>[]

/**
 * Get the spec of the small multiples of the maps of a scan: per readout a block of a map per
 * value, each as wide as its cell (two columns of a grid of half maps, so a last row of fewer
 * maps is centred), and under the block one colour bar of the readout, a strip of the bands of
 * its scale over an axis of its values, as wide as two maps at most and centred, which stands for
 * every map of the readout, since they share its scale over every value; the figure is titled with
 * the knob of the scan and its unit, so a map is titled with its value alone.
 *
 * A map spans rows of the grid of `UNIT_MIN` or more and the bar one of them, so the bar is as thin
 * as a bar and the maps as high as their geometry is at the width of their cell, which the
 * geometry of the renderer gives exactly where the page has one (`fitMultiples`).
 *
 * @param state what the maps are drawn of
 * @param multiples the small multiples of the scan
 * @param layout the columns and whether the last row is centred
 * @param panel the estimated width of a map, in px
 * @param mapElements the elements of a map
 * @returns the spec
 */
function multiplesSpec(
  state: MapState,
  multiples: MapMultiples,
  layout: MultipleLayout,
  panel: number,
  mapElements: MapElements,
): Record<string, unknown> {
  const aspect = aspectOf(state.declaration)
  const geometry = state.geometry
  if (geometry === undefined) {
    const wanted = panel * aspect
    const span = spanOf(wanted)
    return withBarThickness(
      buildMultiples(state, multiples, layout, panel, mapElements, span, ROOM_OF_RIGHT),
      (wanted - (span - 1) * UNIT_GAP) / span,
    )
  }
  // the rows a map spans for the width the renderer gives it, then the height which gives it the
  // aspect of its geometry
  const room = rightRoom(geometry)
  let span = spanOf(panel * aspect)
  let spec = buildMultiples(state, multiples, layout, panel, mapElements, span, room)
  try {
    const drawn = geometry(spec).plots[0]?.rect.width ?? panel
    const measured = spanOf(drawn * aspect)
    if (measured !== span) {
      span = measured
      spec = buildMultiples(state, multiples, layout, drawn, mapElements, span, room)
    }
  } catch {
    return withBarThickness(spec, UNIT_MIN)
  }
  return fitMultiples(spec, geometry, aspect, span, spec.grid as { rows: number })
}

/**
 * Get the rows of the grid a map of a height spans: as many as keep a row of the grid `UNIT_MIN`
 * high, so the bar, one row, is as thin as the renderer draws a row.
 *
 * @param height the height of the map, in px
 * @returns the rows, at least 1
 */
function spanOf(height: number): number {
  return Math.max(1, Math.floor((height + UNIT_GAP) / (UNIT_MIN + UNIT_GAP)))
}

/** The room a hidden right axis of no tick labels takes more, which the renderer of 0.66 keeps. */
const ROOM_OF_RIGHT = 4

/** The room of a hidden right axis which makes a map as far from its right as from its left. */
const rightRooms = new WeakMap<object, number>()

/**
 * Get the room of the tick labels of a hidden right axis of a map which gives it the room on its
 * right the renderer keeps on its left for the hidden left axis, so the maps of a centred last
 * row and the maps of a row are centred alike: measured once per renderer, by the geometry of a
 * plot of a hidden right axis without the room.
 *
 * @param geometry the geometry of the renderer of the page
 * @returns the room, in px
 */
function rightRoom(geometry: NonNullable<MapState['geometry']>): number {
  const known = rightRooms.get(geometry)
  if (known !== undefined) {
    return known
  }
  let room = ROOM_OF_RIGHT
  try {
    const rect = geometry({
      contract: 'figure/1',
      width: 400,
      height: 200,
      grid: { rows: 1, columns: 1, wspace: 0, hspace: 0 },
      plots: [
        {
          id: 'probe',
          row: 0,
          column: 0,
          x: NO_AXIS,
          y: NO_AXIS,
          y2: { ...NO_AXIS, tick_label_room: 0 },
          elements: [roomHolder('probe', 0)],
        },
      ],
    }).plots[0]?.rect as { x?: number; width: number } | undefined
    if (rect?.x !== undefined) {
      room = Math.max(0, rect.x - (400 - rect.x - rect.width))
    }
  } catch {
    room = ROOM_OF_RIGHT
  }
  rightRooms.set(geometry, room)
  return room
}

/**
 * Get the element of a map which holds its hidden right axis: a point of no line and no marker at
 * the middle of its x, which draws nothing.
 *
 * @param id the id of the map
 * @param x the middle of the x of its geometry
 * @returns the element
 */
function roomHolder(id: string, x: number): Record<string, unknown> {
  return {
    id: `${id}-room`,
    kind: 'curve',
    axis: 'y2',
    x: [x],
    y: [0],
    style: { line: { type: 'none', width: 0 } },
  }
}

/**
 * Get the spec of the small multiples (`multiplesSpec`) with the rows a map spans and the room of
 * the hidden right axis of every map.
 *
 * @param state what the maps are drawn of
 * @param multiples the small multiples of the scan
 * @param layout the columns and whether the last row is centred
 * @param panel the width of a map, in px
 * @param mapElements the elements of a map
 * @param span the rows of the grid a map spans
 * @param room the room of the tick labels of the hidden right axis of a map
 * @returns the spec
 */
function buildMultiples(
  state: MapState,
  multiples: MapMultiples,
  layout: MultipleLayout,
  panel: number,
  mapElements: MapElements,
  span: number,
  room: number,
): Record<string, unknown> {
  const { declaration, run, width, units } = state
  const readouts = declaration.readouts
  const { columns, centred } = layout
  const count = multiples.runs.length
  const fonts = fontsOf(width)
  const aspect = aspectOf(declaration)
  const blockRows = Math.ceil(count / columns)
  const wanted = panel * aspect
  const middle = middleOf(declaration)
  // the rows of the grid of a readout: its maps, its bar and a row between it and the next one
  const blockUnits = blockRows * span + 2
  const lastRow = Math.floor((count - 1) / columns)
  const inLast = count - lastRow * columns
  const barSpan = Math.min(2 * columns, 4)
  const barStart = columns - barSpan / 2
  const titleRoom = fonts.plot_title * 2 + 12
  const plots = readouts.flatMap((readout, index) => {
    const resolved = state.scales[index] ?? scaleOf(readout, run)
    const scale = specScale(resolved)
    const unit = shownUnit(units[index])
    const top = index * blockUnits
    const maps = multiples.runs.map((drawn, value) => {
      const at = Math.floor(value / columns)
      return {
        id: `map-${readout.id}-${String(value)}`,
        row: top + at * span,
        row_span: span,
        column: 2 * (value % columns) + (centred && at === lastRow ? columns - inLast : 0),
        column_span: 2,
        title: fittedTitle(
          multiples.titles?.[value] ?? multiples.labels[value] ?? '',
          panel,
          fonts.plot_title,
        ),
        x: NO_AXIS,
        y: NO_AXIS,
        // a hidden right axis as deep as the hidden left one, so a map is centred in its cell
        y2: { ...NO_AXIS, tick_label_room: room },
        legend: false,
        elements: [
          ...mapElements(readout, scale, drawn, `-${String(value)}`),
          roomHolder(`${readout.id}-${String(value)}`, middle),
        ],
      }
    })
    // the bar names the readout where the maps of several are drawn, since the title of a map is
    // its value
    const label = [readouts.length > 1 ? readout.label : '', unit === '' ? '' : `[${unit}]`]
      .filter((one) => one !== '')
      .join(' ')
    const bar = barPlot(readout.id, resolved, scale, label, {
      row: top + blockRows * span,
      column: barStart,
      span: barSpan,
    })
    // a row of the grid of nothing between two readouts, so the bar of a readout is nearer to its
    // maps than to the titles of the maps of the next readout
    const gap = {
      id: `gap-${readout.id}`,
      row: top + blockUnits - 1,
      column: 0,
      x: { ...NO_AXIS, min: 0, max: 1 },
      y: { ...NO_AXIS, min: 0, max: 1 },
      legend: false,
      elements: [],
    }
    return index < readouts.length - 1 ? [...maps, bar, gap] : [...maps, bar]
  })
  const titled = (multiples.title ?? '') !== ''
  const height =
    (titled ? 2 * fonts.title : 0) +
    readouts.length * (blockRows * (wanted + titleRoom) + UNIT_MIN + BAR_AXIS_ROOM) +
    (readouts.length - 1) * (UNIT_MIN + UNIT_GAP)
  const spec: Record<string, unknown> = {
    contract: 'figure/1',
    width: Math.max(1, Math.round(width)),
    height: Math.round(height),
    ...(titled ? { title: multiples.title } : {}),
    fonts: {
      title: fonts.title,
      plot_title: fonts.plot_title,
      label: fonts.label,
      tick: fonts.tick,
      legend: fonts.legend,
      label_weight: 'normal',
    },
    grid: { rows: readouts.length * blockUnits - 1, columns: 2 * columns, wspace: 0, hspace: 0 },
    plots,
  }
  return spec
}

/**
 * Get the plot of the colour bar under the small multiples of a readout: the bands of its scale
 * as a strip of polygons over an axis of its values, linear or logarithmic as the scale, which the
 * renderer colours by the scale itself, so a band is the colour of its value on every map.
 *
 * @param id the id of the readout
 * @param resolved the scale of the readout, resolved over the runs
 * @param scale the scale as the spec takes it
 * @param label the label of the axis, the readout and its unit
 * @param place the row, the first column and the columns of the bar
 * @param place.row the row of the grid
 * @param place.column the first column of the grid
 * @param place.span the columns of the grid it spans
 * @returns the plot
 */
function barPlot(
  id: string,
  resolved: ColorScale,
  scale: Record<string, unknown>,
  label: string,
  place: { row: number; column: number; span: number },
): Record<string, unknown> {
  // the ends of a scale resolved over the runs (`scaleOf`); a scale of one value a band about it
  const low = resolved.low ?? 0
  const high = resolved.high !== null && resolved.high > low ? resolved.high : low + 1
  const log = resolved.log && low > 0 && high > low
  const at = (share: number): number =>
    log ? low * (high / low) ** share : low + (high - low) * share
  const rings: number[][][][] = []
  const values: number[] = []
  for (let band = 0; band < BAR_BANDS; band += 1) {
    const [start, end] = [at(band / BAR_BANDS), at((band + 1) / BAR_BANDS)]
    rings.push([
      [
        [start, 0],
        [end, 0],
        [end, 1],
        [start, 1],
        [start, 0],
      ],
    ])
    values.push(at((band + 0.5) / BAR_BANDS))
  }
  return {
    id: `bar-${id}`,
    row: place.row,
    column: place.column,
    column_span: place.span,
    x: {
      ...(label === '' ? { label_visible: false } : { label }),
      ...(log ? { scale: 'log' } : {}),
      min: low,
      max: high,
      grid: false,
    },
    y: { ...NO_AXIS, min: 0, max: 1 },
    legend: false,
    elements: [
      {
        id: `${id}-bar`,
        kind: 'polygons',
        rings,
        polygon_ids: rings.map((_, band) => `${id}-band-${String(band)}`),
        values,
        scale,
        missing: MISSING,
        pickable: false,
        stroke_width: SEAM,
      },
    ],
  }
}

/**
 * Get a spec whose colour bars are `BAR_THICKNESS` high in a row of the grid of a height: the
 * strip of a bar is the bottom of its row, over its axis, and the rest of the row is room above it.
 *
 * @param spec the spec
 * @param unit the height of a row of the grid, in px
 * @returns the spec
 */
function withBarThickness(spec: Record<string, unknown>, unit: number): Record<string, unknown> {
  const plots = spec.plots as Record<string, unknown>[]
  return {
    ...spec,
    plots: plots.map((one) =>
      String(one.id).startsWith('bar-')
        ? {
            ...one,
            y: { ...(one.y as object), max: Math.max(1, unit / BAR_THICKNESS) },
          }
        : one,
    ),
  }
}

/**
 * Size the small multiples by the geometry of the renderer: the height of the figure which gives
 * the panel of a map the aspect of its geometry at the width the renderer lays it out in. The rows
 * of the grid have no space of a share of a row between them, so the height of a row grows
 * linearly with the height of the figure, and one step finds it, a second the rounding.
 *
 * @param spec the spec, with the estimated height
 * @param geometry the geometry of the renderer of the page
 * @param aspect the height of the geometry over its width
 * @param span the rows of the grid a map spans
 * @param grid the grid of the spec, its rows
 * @returns the spec with the height which fits and its bars as thick as a bar
 */
function fitMultiples(
  spec: Record<string, unknown>,
  geometry: NonNullable<MapState['geometry']>,
  aspect: number,
  span: number,
  grid: { rows: number },
): Record<string, unknown> {
  const units = grid.rows
  let fitted = spec
  let unit = UNIT_MIN
  for (let step = 0; step < 3; step += 1) {
    let rect: { width: number; height?: number } | undefined
    try {
      rect = geometry(fitted).plots[0]?.rect
    } catch {
      return withBarThickness(fitted, unit)
    }
    if (rect?.height === undefined || rect.width <= 0) {
      return withBarThickness(fitted, unit)
    }
    unit = (rect.height - (span - 1) * UNIT_GAP) / span
    const grow = ((rect.width * aspect - rect.height) * units) / span
    if (Math.abs(grow) < 0.5) {
      break
    }
    fitted = { ...fitted, height: Math.max(1, Math.round((fitted.height as number) + grow)) }
    unit += grow / units
  }
  return withBarThickness(fitted, unit)
}

/** What a spec of the curves of a zone is drawn of. */
export interface ZoneState {
  /** The curves of the zone (`zoneCurves`). */
  curves: PanelCurve[]
  /** The run, `null` before the first one. */
  run: MapRun | null
  /** The time of the slider, `null` for none. */
  time: number | null
  /** The unit of the time, `null` for none. */
  xUnit: string | null
  /** The width the figure is drawn in, in px. */
  width: number
  /** The label of the y axis of the curves of a unit, by the unit; none without. */
  labels?: Record<string, string>
  /**
   * The colour of every curve in the order of `curves`, `#rrggbb`: the colours the curves of a
   * panel take (the ramp of the scheme of the page), so a zone and a panel of zones are drawn in
   * one palette; the colours of the renderer without.
   */
  colors?: string[]
  /**
   * The scan of the page the curves are drawn over, none without: every curve is drawn once per
   * value of the scan, from the run of that value, in the colour of the value and in the line type
   * of its position (`ZONE_LINES`), all lines of a curve one entry of the legend, so the colour is
   * the value as in every panel of the page and the line type the curve.
   */
  scan?: ZoneScan
}

/** The runs of the values of a scan of the page which the curves of a zone are drawn over. */
export interface ZoneScan {
  /** The run of every value of the scan, in its order, `null` for one which has not arrived. */
  runs: (MapRun | null)[]
  /** The colour of every value, `#rrggbb`, in the order of the runs. */
  colors: string[]
  /**
   * Every value as a reader reads it, e.g. `0.5 ml/min`, in the order of the runs, which the legend
   * names in the colour of the value; none names no value.
   */
  labels?: string[]
}

/** The line types of the curves of a zone over a scan, by their position, which repeat. */
export const ZONE_LINES = ['solid', 'dashed', 'dotted', 'dashdot'] as const

/**
 * Get the labels of the axes of the curves of the zones of a map: per unit of the curves, the
 * labels of the readouts whose curves are of it.
 *
 * @param declaration the map panel
 * @param delivered the units the run delivers its selections in, which win over the declared ones
 * @returns the label by the unit, `''` for the curves of no unit
 */
export function zoneLabels(
  declaration: MapDeclaration,
  delivered: Record<string, string | null> = {},
): Record<string, string> {
  const named = new Map<string, string[]>()
  for (const readout of declaration.readouts) {
    for (const template of declaration.curves_of_zone) {
      const curve = template.id.split(ZONE_TARGET).join(readout.targets[0] ?? '')
      const unit = delivered[curve] ?? template.unit ?? readout.unit ?? ''
      const labels = named.get(unit) ?? []
      if (!labels.includes(readout.label)) {
        labels.push(readout.label)
      }
      named.set(unit, labels)
    }
  }
  return Object.fromEntries([...named].map(([unit, labels]) => [unit, labels.join(', ')]))
}

/**
 * Get the spec of the curves of a zone: one plot per unit of the curves, side by side where the
 * width has room, with a line at the time of the slider.
 *
 * @param state what it is drawn of
 * @returns the spec
 */
export function zoneSpec(state: ZoneState): Record<string, unknown> {
  const { curves, run, time, xUnit, width, labels = {}, colors = [], scan } = state
  const units = [...new Set(curves.map((curve) => curve.unit ?? ''))]
  const columns = columnsOf(width, units.length, ZONE_PLOT_WIDTH)
  const rows = Math.ceil(units.length / columns)
  const fonts = fontsOf(width)
  const rowHeight = width < NARROW ? 200 : 230
  const x = run?.x ?? []
  const plots = units.map((unit, index) => ({
    id: `zone-${String(index)}`,
    row: Math.floor(index / columns),
    column: index % columns,
    x: { label: 'time', ...(shownUnit(xUnit) === '' ? {} : { unit: shownUnit(xUnit) }) },
    y: { label: labels[unit] ?? '', ...(shownUnit(unit) === '' ? {} : { unit: shownUnit(unit) }) },
    legend: true,
    legend_loc: 'best',
    elements: [
      ...(scan === undefined
        ? curves
            .map((curve, position) => ({ curve, color: colors[position] }))
            .filter(({ curve }) => (curve.unit ?? '') === unit)
            .map(({ curve, color }) => ({
              id: `zone-${curve.id}`,
              kind: 'curve',
              label: curve.label,
              ...(color === undefined ? {} : { style: { color } }),
              x: run === null ? [] : x,
              y: run === null ? [] : (run.curves[curve.id]?.[0] ?? []).map(drawnValue),
            }))
        : curves
            .map((curve, position) => ({ curve, position }))
            .filter(({ curve }) => (curve.unit ?? '') === unit)
            .flatMap(({ curve, position }) =>
              scan.runs.map((one, value) => {
                const color = scan.colors[value]
                const line = { type: ZONE_LINES[position % ZONE_LINES.length] ?? 'solid', width: 2 }
                return {
                  id: `zone-${curve.id}-${String(value)}`,
                  kind: 'curve',
                  label: curve.label,
                  // every line of a curve is one entry of the legend, whose swatch is the
                  // neutral colour of lines of different colours in the line type of the curve
                  legend: `zone-${curve.id}`,
                  style: color === undefined ? { line } : { color, line },
                  x: one === null ? [] : one.x,
                  y: one === null ? [] : (one.curves[curve.id]?.[0] ?? []).map(drawnValue),
                }
              }),
            )),
      // the values of the scan in the legend, an entry of no points in the colour of each, after
      // the entries of the curves, whose swatches are the line types
      ...(scan === undefined
        ? []
        : (scan.labels ?? []).map((label, value) => ({
            id: `zone-value-${String(index)}-${String(value)}`,
            kind: 'curve',
            label,
            style: {
              ...(scan.colors[value] === undefined ? {} : { color: scan.colors[value] }),
              line: { type: 'solid', width: 2 },
            },
            x: [],
            y: [],
          }))),
      ...(time === null || run === null
        ? []
        : [
            {
              id: `zone-now-${String(index)}`,
              kind: 'rule',
              orientation: 'vertical',
              value: time,
              style: { color: NOW, line: { type: 'dashed', width: 1 } },
            },
          ]),
    ],
  }))
  return {
    contract: 'figure/1',
    width: Math.max(1, Math.round(width)),
    height: rows * rowHeight,
    fonts: {
      title: fonts.title,
      plot_title: fonts.plot_title,
      label: fonts.label,
      tick: fonts.tick,
      legend: fonts.legend,
      label_weight: 'normal',
    },
    grid: { rows, columns, wspace: 0.3, hspace: 0.35 },
    // the lines of a scan on a phone leave a legend inside or beside the plot no room, which would
    // squeeze the plot, so its legend goes below the grid
    legend:
      scan !== undefined && width < NARROW
        ? { scope: 'plot', position: 'bottom' }
        : { scope: 'plot', position: 'inside' },
    plots,
  }
}

/** The speeds of play, as factors of `PLAY_SECONDS`. */
export const SPEEDS = [0.5, 1, 2, 4] as const

/** The seconds a play of a whole run takes at the speed 1. */
export const PLAY_SECONDS = 8

/** The most frames play draws per second. */
export const MAX_FPS = 30

/**
 * Get how play steps through the frames of a run: every tick draws a frame of the run, so a
 * frame of play is a frame of the results and never a value between two of them.
 *
 * @param frames the frames of the run
 * @param speed the speed, a factor of `PLAY_SECONDS`
 * @returns the milliseconds between two ticks and the frames a tick moves on
 */
export function playStep(frames: number, speed: number): { interval: number; stride: number } {
  const perSecond = (Math.max(1, frames) * speed) / PLAY_SECONDS
  if (perSecond <= MAX_FPS) {
    return { interval: 1000 / perSecond, stride: 1 }
  }
  return { interval: 1000 / MAX_FPS, stride: Math.ceil(perSecond / MAX_FPS) }
}
