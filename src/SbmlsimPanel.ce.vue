<script setup lang="ts">
/*
 * `<sbmlsim-panel>`: one interactive panel of a model in any HTML page.
 *
 * The element is a custom element with a shadow root, so the styles of the
 * page it sits in - a documentation theme, a slide deck, a course - cannot
 * reach the panel and the panel cannot leak into the page. The `--sbmlsim-*`
 * tokens are the one hook from outside: `theme.css` reads every one of them
 * into a private token of the panel, which `.panel` re-exports under its
 * public name inside the shadow root, so a token set on the element or on
 * anything above it wins over the table of the design (the head of
 * `theme.css` has the order). Nothing of the typography and nothing of the
 * colour is declared on `:host` for the same reason the tokens are not: a
 * declaration of the page which matches the element itself, `* { color: red }`
 * among them, beats a declaration of the shadow tree on the host, and
 * everything in the panel would inherit it.
 *
 * ## One request per release, never one per movement
 *
 * This is the whole performance story of the element and the reason the
 * endpoint answers a grid instead of a point.
 *
 * A request grids over at most one knob. On `activate()` the element asks for
 * a grid over the first `range` knob of the declaration at its declared
 * `steps` (the first knob of any kind for a panel without a range knob), with
 * every other knob at its default. While that gridded knob moves, every
 * movement is read out of the grid locally (`interpolate`) and nothing is
 * fetched: five moves of it are no request at all. Moving any other knob
 * schedules one simulation on release, which grids over **that** knob instead
 * and holds the one which was gridded before at the value it now has, so the
 * knob a reader is working with is always the one which costs nothing. The
 * knob which counts as the gridded one is the one the simulation which is
 * scheduled or in flight grids over and not the one the last answer gridded
 * over: a knob released while a simulation is on its way is a knob no grid
 * covers yet, and dropping its release would leave the figure contradicting
 * the control.
 *
 * An `input` event - a knob being dragged - interpolates and redraws and never
 * fetches. A `change` event - the knob released, a choice picked - schedules a
 * simulation after `DEBOUNCE`, and a scheduled simulation which is superseded
 * is cancelled rather than raced: the timer is cleared, the request in flight
 * is aborted, and the answer of a request which is no longer the latest one is
 * dropped.
 *
 * ## Knobs the host owns
 *
 * The attribute `values` hands knobs to the page: a JSON object of knob id to
 * number, whose knobs the panel sets to those values and draws no control of.
 * The shell of an app writes it for a knob more than one panel of its page
 * declares, which it draws one control of above its grid, so the panels of a
 * page are of one state; a slide writes it to pin a panel at one dose with no
 * control at all. A change of it is taken as a release of each knob which
 * moved, by the rule above: the gridded knob is read out of the grid, any other
 * one schedules one run which grids over it, and after a failed run every move
 * runs again. Without the attribute, and with one which cannot be read, the
 * panel is the panel which was never given one: it draws every control it
 * declares, and a knob the host owned and owns no more is back at its default.
 *
 * ## A scan of the page
 *
 * The attribute `scan` hands the panel the scan of its page (`scan.ts`): a JSON object of a knob,
 * the values which are on, the position of each on the colour ramp of the page and the text it is
 * read by. A panel which declares that knob runs the values as one request, a grid of the values
 * over the knob with every other knob at the value it has, and draws each of its curves once per
 * value, in the colour of the value and in a dash per curve (`PlotSpec.scan`), so a colour is
 * one value in every panel of the page and the legend of the values is the page's. Every other
 * knob stays live: its release runs the scan again at its new value, and a drag of it moves
 * nothing until then, since the grid covers the scanned knob and no other. A panel which draws a
 * scan draws no band, as a band per value would hide the lines it is around, and keeps no frozen
 * run, whose dashes would read as curves; the study data of a value of the scan is drawn in its
 * colour. A panel which does not declare the knob draws what it draws without the attribute,
 * and so does one whose attribute cannot be read, which is said once on the console.
 *
 * ## The readout is a view of the drawn grid and nothing else
 *
 * The crosshair and the readout cost no request and no interpolation of their
 * own: they read the curves which are already drawn, at the index of the grid
 * nearest to the cursor, and they show what the figure shows. They are placed
 * on the layout the renderer drew from (`plotGeometry`), so they sit on the
 * figure which is there and never on one the element had to guess at, and the
 * readout never leaves the plot box: it flips to the other side of the
 * crosshair where it would pass the right edge and is clamped at the top and
 * the bottom.
 *
 * The pointer is a `pointermove`, so a pen and a finger read a panel as a
 * mouse does, every coordinate is guarded, and a device which never moves a
 * pointer and an environment which measures nothing simply have no readout.
 * For a screen reader the whole overlay is decoration (`aria-hidden`): the
 * figure keeps its `role="img"` and its `<title>`, which is what tells a
 * reader who does not see it what it shows, and nothing of the figure takes
 * the focus.
 *
 * ## The study data is one fetch for the life of the element
 *
 * A panel which declares study data fetches it once, when it is activated, and
 * draws it under its curves for as long as it lives: the data does not depend
 * on a knob. The series of `paneldata/1` arrive in the unit the model resolved
 * for the curve they sit under, so nothing is converted here; a series which is
 * delivered on a scale of its own - one which declares a unit of its own, and
 * one whose id is no curve of the panel - is left out, because a figure has one
 * y axis and drawing a series on another scale would be a figure which lies.
 *
 * A failed fetch of the study data is no failure of the panel. The curves are
 * what a reader asked for, they are there, and the overlay is simply absent: no
 * line is written, no `sbmlsim-error` is dispatched and nothing is logged.
 *
 * ## Nothing rejects into the page
 *
 * Every failure - a dead network, a slow endpoint, a refused request, a
 * payload of another contract version, a body which cannot be read - is caught
 * inside the element. It is retried once where retrying can help, and then the
 * element shows the stored result if it has one, writes one line a reader can
 * act on and dispatches `sbmlsim-error` so that the page can react.
 * `activate()` resolves either way and never rejects.
 *
 * A failure is no freeze: the knobs stay where they are and keep working, and
 * the next move of any knob, of a control of the panel or of its host, runs
 * again, the knob the drawn grid covers among them, since the run which failed
 * covered nothing; so does a switch of the variant. Until a run answers, the
 * figure is drawn only while the answer it holds is of the state the knobs and
 * the attribute `variant` show (`stale`); where a knob or the variant stands
 * elsewhere, the panel draws no figure and its line says that the figure of the
 * settings shown cannot be drawn, so it never shows a state no control shows.
 * A change of `endpoint`, `model`, `panel` or `variant` after the panel started
 * starts it again (`restart`), so it never draws an answer of another one
 * either, nor a figure of the declaration of one variant and the study data of
 * another.
 * `freeze()` is the one stop of a panel, the one a shell makes of the panels of
 * a page it leaves.
 *
 * Every successful simulation is announced with `sbmlsim-result`, never a
 * failure and never the stored fallback, which is no simulation. Its
 * `detail` carries its `provenance` and its `spec_hash`, so a page, and the
 * shell of an app (`SbmlsimApp.ce.vue`), can say which versions simulated what
 * it shows without reading into the panel.
 *
 * A page which cannot run a script of its own writes the boolean attribute
 * `auto`, which calls `activate()` when the element is connected; without it
 * the element does nothing until the page asks, which is what a deck needs.
 * What `auto` does is decided by its presence when the element is mounted and
 * by nothing after it: `auto="false"` still starts the element, since the
 * attribute is there; `auto` added by a script to an element which is
 * connected already does nothing; and an element which is disconnected and
 * connected again, not within one task, is mounted again and so starts again,
 * with a fresh set of requests. A page which wants any other moment calls
 * `activate()` itself.
 *
 * The stored result (`fallback`) is a file next to the page and is therefore
 * fetched on `activate()` alongside the declaration and not when a request
 * fails: an endpoint which cannot be reached cannot serve the fallback either.
 * It must be an answer of the panel at the values its declaration states for
 * its knobs, since the payload of an answer carries no knob state and is
 * therefore read at those defaults, see the prop `fallback`.
 */

import { unitLabel } from './units'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toRaw,
  useHost,
  useTemplateRef,
  watch,
} from 'vue'
import type { PropType } from 'vue'

import {
  DEFAULT_TIMEOUT,
  FAILURE_MESSAGES,
  PanelClient,
  PanelRequestError,
  failureDetail,
  failureKind,
  failureReason,
  failureText,
} from './client'
import type { FailureKind } from './client'
import type {
  CurveScale,
  PanelAxis,
  PanelCurve,
  PanelDataDeclaration,
  PanelDataSeries,
  PanelDeclaration,
  PanelSize,
  SimulateRequest,
  SimulateResponse,
} from './contract'
import { interpolate, interpolateBands, interpolatePredictions } from './interpolate'
import type { DrawnFigure } from './interpolate'
import KnobControl from './KnobControl.ce.vue'
import { iconGutter } from './icons'
import ResetButton from './ResetButton.ce.vue'
import {
  carries,
  hostValues,
  keepControlKeys,
  knobsOf,
  ownValue,
  shortNumber,
  snapValue,
  validValue,
} from './knob'
import { canvasMeasure, fontOf, probeFont, whenFontArrives } from './measure'
import { pkOf } from './pk'
import { scanAttribute, scanOf } from './scan'
import type { ScanState } from './scan'
import type { PkParameters } from './pk'
import { PANEL_FAILED, failedRunLine } from './failed'
import { nextFrame } from './frame'
import {
  drawnExtent,
  figureTitle,
  plotGeometry,
  plotFigure,
  seriesColour,
  shareColour,
  tableMeasure,
} from './plot'
import type {
  AxisEnds,
  BandKey,
  BandLabelPlaces,
  FontSizes,
  FrozenRun,
  Limits,
  PlotGeometry,
  PlotSpec,
  Points,
  ReferenceBand,
  Series,
  TextMeasure,
} from './plot'

/** How the controls are placed next to the figure. */
type LayoutName = 'auto' | 'sidebar' | 'stacked' | 'toolbar'

/** The layout which is drawn, which `auto` resolves to by the room it has. */
type DrawnLayout = Exclude<LayoutName, 'auto'>

/** Which values of the design tokens the element asks for. */
type ThemeName = 'auto' | 'light' | 'dark'

/** Whether a part of the element a page can switch off is on. */
type Switch = 'on' | 'off'

/** Where the pointer is, in the pixels of the box the overlay is drawn in. */
interface PointerState {
  /** The x of the pointer from the left edge of that box. */
  x: number
  /** Its y from the top edge. */
  y: number
  /** The left edge of the figure inside that box. */
  left: number
  /** Its top edge. */
  top: number
  /** The pixels of the drawn figure per pixel of its `viewBox`. */
  scale: number
  /** The size of the font of the readout, in pixels, as the page resolved it. */
  font: number
}

/** Why a series of the study data is not drawn. */
type DropReason = 'curve' | 'unit' | 'x-unit'

/** One series of the study data which is not drawn, with the reason it is not. */
interface DroppedSeries {
  /** The id of the series. */
  id: string
  /** The curve it resolved to, its own id where its declaration names none. */
  curve: string
  /** Why it is not drawn. */
  reason: DropReason
  /** The unit it was delivered in, `null` for values which carry none. */
  delivered: string | null
  /** The unit it would have to be in, `null` where there is no curve to carry it. */
  wanted: string | null
}

/** The study data of the panel, resolved against the answer and the curves. */
interface ResolvedData {
  /**
   * The series the panel can draw, whatever the knobs are at, in the order of
   * the answer.
   *
   * It is what the room of the legend is held open by: a series which appears
   * when a reader reaches the state it was measured under must not move the
   * plot box when it appears. The value axis holds the series which are drawn
   * (`frame`).
   */
  resolved: Points[]
  /** The ones which are drawn under no state, with the reason. */
  dropped: DroppedSeries[]
}

/** One row of the readout: a curve, its colour and its value at the cursor. */
interface ReadoutRow {
  /** The id of the curve. */
  id: string
  /** Its label, the one of the legend. */
  label: string
  /** The colour the figure draws it in. */
  colour: string
  /** Its value at the cursor with its unit, `NO_VALUE` for a point without one. */
  value: string
  /** The pixel its value sits at on the crosshair, `null` for one which is not drawn. */
  dot: number | null
}

/** A marker of the readout where the crosshair crosses a curve. */
interface Dot {
  /** The id of the curve. */
  id: string
  /** Its colour. */
  colour: string
  /** The pixel of its value. */
  at: number
}

/** The readout at the cursor, placed in the pixels of the box of the overlay. */
interface Readout {
  /** The pixel of the crosshair, the x of the grid nearest to the cursor. */
  line: number
  /** The top of the crosshair, the top of the plot box. */
  lineTop: number
  /** Its height, the height of the plot box. */
  lineHeight: number
  /** The left of the box of the readout. */
  left: number
  /** Its top. */
  top: number
  /** Its width. */
  width: number
  /** Its height. */
  height: number
  /** The height of one of its rows. */
  row: number
  /** The x which is read out, with its unit. */
  time: string
  /** One row per curve of the figure, in the order they are drawn. */
  rows: ReadoutRow[]
  /** The rows the box has room for, the first of `rows` or all of them. */
  shown: ReadoutRow[]
  /** How many rows are not shown, 0 for a box which shows them all. */
  more: number
}

/**
 * One line the figure draws: a curve, or a curve at one value of a scan, with its colour.
 *
 * It is what the readout, the text for a screen reader and the table of the parameters read, so
 * they name the lines the figure has, one per curve and value of a scan.
 */
interface DrawnLine {
  /** The id of the line, its curve id and the index of its value of a scan. */
  id: string
  /** The id of its curve. */
  curve: string
  /** The line as a reader reads it: the label of its curve, and its value of a scan. */
  label: string
  /** The unit of its values, absent for values which carry none. */
  unit?: string
  /** Its values over the x of the figure. */
  values: number[]
  /** Its colour, a `var()` or a `color-mix` of the tokens. */
  colour: string
}

/** One curve as it is drawn: the declaration of a curve, resolved against a run. */
interface DrawnCurve {
  /** The id of the curve, the key of its values in the grid. */
  id: string
  /** Its entry in the legend. */
  label: string
  /** The unit its values are delivered in, `null` for values which carry none. */
  unit: string | null
  /** The scale it declares. */
  scale: CurveScale
}

/** The pixels of available width from which the controls go beside the figure. */
const SIDEBAR_FROM = 560
/** The width of the column of the controls of the `sidebar` layout, in pixels. */
const CONTROLS_WIDTH = 200
/** The gap between the controls and the figure, in pixels. */
const COLUMN_GAP = 16
/** The width a figure falls back to before anything has been measured. */
const DEFAULT_WIDTH = 480
/**
 * The figure of a panel of a size (`size`): the smallest figure which is drawn whatever the
 * room, its height as a share of its width and the smallest and the largest height, in pixels.
 * A small panel is one of many readouts side by side, so its figure is narrower and lower.
 * The smallest height of a regular figure holds a plot of the least height of a phone
 * (`MIN_PLOT_HEIGHT`) over a legend of two rows below it, so a regular panel on a phone keeps
 * the height of its width and its card does not grow when its declaration arrives. A compact
 * small panel, a card of a dashboard of every readout, is lower still: a plot is read there for
 * its shape and its data, and the page shows a row of them more.
 */
const FIGURES: Readonly<
  Record<
    PanelSize | 'compact',
    { minWidth: number; aspect: number; minHeight: number; maxHeight: number }
  >
> = {
  regular: { minWidth: 220, aspect: 0.6, minHeight: 240, maxHeight: 420 },
  small: { minWidth: 136, aspect: 0.7, minHeight: 150, maxHeight: 260 },
  compact: { minWidth: 136, aspect: 0.55, minHeight: 130, maxHeight: 220 },
}
/**
 * The least height of the plot of a figure whose legend goes below it, in pixels: a band of
 * many entries in a narrow card grows the figure and its card rather than leaving a strip of a
 * plot over its legend. A phone is a screen of at most `PHONE_WIDTH`, which keeps less of its
 * height for one plot; the plots of a regular panel on a wide page are taller than either.
 */
const MIN_PLOT_HEIGHT = { desktop: 160, phone: 140 } as const
/** The least height of the plot of a compact small panel, on any screen (`FIGURES.compact`). */
const MIN_COMPACT_PLOT = 120
/** The widest screen, in CSS pixels, which takes the least plot height of a phone. */
const PHONE_WIDTH = 480
/**
 * The pixels a panel adds to the height of a figure which grows under its legend, over what a
 * figure of its declaration takes (`reservedHeight`): a line of an axis label and a row of the
 * legend, which the units and the tick labels the answer brings may add.
 */
const RESERVE_SLACK = 32
/** The milliseconds a released knob waits before its simulation is sent. */
const DEBOUNCE = 120
/** How often one request is tried: the first try and one retry. */
const ATTEMPTS = 2
/** The kinds of failure a retry can help with; the others are retried never. */
const RETRIED: ReadonlySet<FailureKind> = new Set<FailureKind>(['network', 'timeout'])
/** The characters of the spec hash the provenance footer shows. */
const HASH_SHOWN = 8
/** The significant digits the seconds of the provenance footer are shown with. */
const SECOND_DIGITS = 2
/**
 * The level the title of a panel is drawn at unless a page asks for another.
 *
 * `defineProps` is hoisted above the body of the script and may not read a
 * constant of it, which is why the prop writes the number once more.
 */
const DEFAULT_HEADING = 2
/** The smallest level a heading of HTML has. */
const LEAST_HEADING = 1
/** The largest level a heading of HTML has. */
const MOST_HEADING = 6
/**
 * The label of the y axis of a figure of more than one curve, which names none.
 *
 * It is the name a reader who does not see the figure is given for the axis,
 * so it has to be a word; should `panel/1` ever carry a label for the y axis,
 * that label is the one to use and this is its fallback.
 */
const GENERIC_Y = 'value'
/** The separator of the parts of the provenance footer, which draws each part with the mark before it. */
const FOOTER_SEPARATOR = ' · '
/*
 * The numbers the box of the readout is built of. The box carries every one of
 * them into its own style as a custom property, so the number which places it
 * and the number which draws it are one number: a test lays nothing out, and a
 * value which drifted apart from a literal of the stylesheet would be caught by
 * nothing.
 */
/** The pixels between the crosshair and the box of the readout. */
const READOUT_GAP = 8
/** The padding inside the box of the readout, in pixels. */
const READOUT_PAD = 6
/** The border of that box, in pixels. */
const READOUT_BORDER = 1
/** The height of one row of the readout, a share of the size of its font. */
const READOUT_LINE = 1.36
/** The size of the swatch of a row, in pixels. */
const READOUT_SWATCH = 8
/** The gap between the swatch, the label and the value of a row, in pixels. */
const READOUT_ROW_GAP = 6
/**
 * The size of the font of the readout where no style can be read off the page.
 *
 * The box is sized by its rows as they are drawn: the labels measured in the
 * font of the panel and the values and the time in the mono font, both at the
 * size its box carries (`measure`, `monoMeasure`), so a host whose font is wide
 * gets a box as wide as its rows. The size itself is read off the element
 * (`fontSizeOf`), so a host which sets `--sbmlsim-font-size-small` gets a box
 * and rows of that size, and this is the value of the design for an
 * environment which computes no style.
 */
const READOUT_FONT = 11
/** The pixels between the label of a row and its value. */
const READOUT_COLUMN = 8
/** The smallest box the readout is drawn in, in pixels. */
const READOUT_MIN = 56
/** The significant digits a value of the readout is shown with. */
const READOUT_DIGITS = 4
/** What the error line adds where the figure of the state of the knobs cannot be drawn, see `stale`. */
const STALE_MESSAGE = 'The figure of the settings shown cannot be drawn.'
/** What a value which is no number is shown as, e.g. a point which did not integrate. */
const NO_VALUE = '-'

/**
 * The id of the title of the panel, which names the group of its controls, so
 * the groups of the panels of an app are told apart; an id is one per shadow
 * root and so per panel.
 */
const TITLE_ID = 'panel-title'

/** The id of the summary of the figure, which is one per shadow root and so per panel. */
const SUMMARY_ID = 'figure-summary'

/** How the readout of the keyboard is moved, the end of the summary of the figure. */
const KEYBOARD_HINT =
  'The arrow keys move the readout along the time axis, Page Up and Page Down by a tenth of it.'

const props = defineProps({
  /** The endpoint of the service, e.g. `https://models.example.org`; empty is the origin of the page. */
  endpoint: { type: String, default: '' },
  /** The id of the model, as the endpoint serves it. */
  model: { type: String, default: '' },
  /** The id of the panel of that model. */
  panel: { type: String, default: '' },
  /**
   * The variant of the model to simulate, which an app switches between; empty
   * is the one the panel declares. The declaration and the study data are read
   * in it, since they may differ by the variant, and a change of it starts the
   * panel again in the new variant (`restart`).
   */
  variant: { type: String, default: '' },
  /**
   * The knobs the host of the panel owns, a JSON object of knob id to number,
   * e.g. `{"dose": 25}`; absent or empty is none.
   *
   * The panel sets those knobs to those values, draws no control for them, and
   * follows when the attribute changes, as it follows a release of its own
   * control of the knob (`takeHostValues`). An id the panel does not declare is
   * ignored. Text which is no JSON object, or whose values are not all finite
   * numbers, is said once on the console and leaves the panel as it is without
   * the attribute. A shell of an app writes it for the knobs more than one
   * panel of its page declares, which it draws one control of; a slide can pin
   * a panel at one dose and show no control at all.
   *
   * It has no default text, which the element would write onto itself as an
   * empty attribute: a panel the page gives no `values` carries none.
   */
  values: { type: String, default: undefined },
  /**
   * The head the panel shows until it has read its declaration, a JSON object
   * of its `title` and its `subtitle`: the shell of an app gives every panel
   * the head the app names for it (`heads`), so a card shows the head of the
   * variant it is switched to at once and not a blank one while the panel
   * reads its declaration. A text which cannot be read is as if it were absent.
   */
  head: { type: String, default: undefined },
  /** Where the controls go: `auto` (the default), `sidebar`, `stacked` or `toolbar`. */
  layout: { type: String as PropType<LayoutName>, default: 'auto' },
  /**
   * The size of the figure: `regular` (the default), or `small` for a panel of many readouts
   * side by side, whose figure is narrower and lower; any other text is `regular`. The shell of
   * an app writes the size of its page (`AppPage.size`).
   */
  size: { type: String as PropType<PanelSize>, default: 'regular' },
  /**
   * Whether the panel is drawn as one card of a wall of readouts: its head and
   * its figure, without the switch of the axis, the reset and the line of the
   * run, and with its own controls only where it has knobs of its own.
   *
   * It is for a page which carries those itself, the shell of an app whose page
   * draws the figure of its model: a reader picks the readouts from the drawing
   * and reads them side by side, and one switch, one reset and one line of the
   * run above the grid say for every panel what three controls in every card
   * would say over and over. A panel still shows its errors.
   */
  compact: { type: Boolean, default: false },
  /**
   * Which values of the tokens are used: `auto` (the default), `light` or
   * `dark`. It is read by the style of the element and not by its script: the
   * attribute stays on the host, where `theme.css` matches it.
   */
  theme: { type: String as PropType<ThemeName>, default: 'auto' },
  /**
   * Whether the pointer reads the curves out: `on` (the default) or `off`. A
   * panel with `hover="off"` draws no crosshair and no readout; it keeps its
   * pointer handlers, which answer such a panel with no readout, so switching
   * the attribute back on needs no rebinding.
   */
  hover: { type: String as PropType<Switch>, default: 'on' },
  /**
   * Whether the study data of the panel is fetched and drawn under its curves:
   * `on` (the default) or `off`. A panel with `data="off"` makes no request for
   * it, and so does one whose declaration carries none.
   */
  data: { type: String as PropType<Switch>, default: 'on' },
  /**
   * The url of a stored answer of a run, drawn when the endpoint does not
   * answer.
   *
   * It must be an answer of this panel at the values its declaration states for
   * its knobs. The payload of an answer carries no state of the knobs - its
   * provenance names the model, the variant, the engine, the seconds and the
   * moment it was created, and its `dims` name the gridded axis alone - so the
   * element reads a stored answer at those declared defaults and cannot know of
   * one which was computed at another state: such a fallback is drawn as if it
   * were the default state, and nothing here can notice it.
   */
  fallback: { type: String, default: '' },
  /**
   * The draws of the uncertainty of the panel its curves carry a band of;
   * absent is the number its declaration states (`PanelUncertainty.draws`), `0`
   * is no band at all, and a number above the `max_draws` of the sample of the
   * endpoint is that maximum, as a knob beyond its range is its end.
   *
   * A page which lets a reader trade the smoothness of the band against the
   * cost of the draws writes this attribute, and a panel of a model which
   * declares no uncertainty draws no band whatever it says.
   */
  draws: { type: Number, default: undefined },
  /**
   * The scan of the page the panel is on, a JSON object of the knob, its values which are on and,
   * as a shell writes them, the position of the colour of every value on the ramp of the page
   * (`shares`) and the text it is read by (`labels`), e.g. `{"knob": "dose", "values": [12.5,
   * 25]}`; absent or empty is none. A panel which declares the knob draws each of its curves once
   * per value (`scan.ts`); one which does not, and one given text it cannot read, draws as without
   * it. A value its knob does not take is left out.
   */
  scan: { type: String, default: undefined },
  /**
   * The scale of the y axis the host asks for, `true` or `false`; absent is the scale the curves
   * declare (`initialLog`). The shell of an app writes it for the logarithmic switch of its page:
   * it is the axis the panel starts at and goes back to on a reset, and a change of it sets the
   * axis, which the panel's own switch may change again. A panel whose curves do not share one
   * scale keeps the axis its declaration gives it, whatever the host asks for.
   */
  log: { type: String as PropType<'true' | 'false'>, default: undefined },
  /** The milliseconds one request is given before it is stopped. */
  timeout: { type: Number, default: DEFAULT_TIMEOUT },
  /**
   * The level the title of the panel is drawn at, 2 by default. A page which
   * puts a panel under a heading of its own writes the level below it, so the
   * outline of the document does not step.
   */
  headingLevel: { type: Number, default: 2 },
  /**
   * Whether the element starts itself when it is connected, as if the page had
   * called `activate()`. It is off by default, because a deck has every slide
   * in the page at once and an element which started itself would fetch for the
   * slides nobody has shown; a page which has one panel, and cannot run a
   * script of its own, switches it on. `activate()`, `freeze()` and `reset()`
   * work as they do without it.
   */
  auto: { type: Boolean, default: false },
})

const host = useHost()
const root = useTemplateRef<HTMLElement>('root')
const plotted = useTemplateRef<HTMLElement>('plotted')

/**
 * How wide a text of the figure is drawn, `null` where the page cannot measure.
 *
 * It is built on canvas in the font of the panel, which is the font of the
 * figure: the figure writes `var(--sbmlsim-font, ...)`, which `.figure-svg`
 * sets to the font `.panel` resolves, and inherits the weight and the style of
 * `.panel`. Without a canvas the figure is laid out with the table of the
 * renderer. It is built once, when the panel is first drawn, and once more
 * when the font, which may still have been loading then, has arrived; a new
 * measure is a new spec, so that is one layout and not one per font event.
 */
const measure = shallowRef<TextMeasure | null>(null)
/**
 * How wide a text of the mono font of the readout is drawn, `null` where the
 * page cannot measure; built as `measure` is, in the font `--sbmlsim-font-mono`
 * resolves to, and once more when that font arrives.
 */
const monoMeasure = shallowRef<TextMeasure | null>(null)
/**
 * The sizes the text of the figure is drawn in, `null` before they were read.
 *
 * The labels of the axes are drawn in `--sbmlsim-font-size`, the size of
 * `.panel`, and the tick labels, the legend and the colour bar in
 * `--sbmlsim-font-size-small`, which a probe in `.panel` resolves as the
 * figure does, a host's token and an `em` or a `rem` among them. The figure is
 * laid out in them, so a host which sets the tokens gets a figure whose text
 * fits it.
 */
const fontSizes = shallowRef<FontSizes | null>(null)
/** Whether the measures were built, which happens once for the life of the element. */
let measuring = false

watch(root, (box) => {
  if (box === null || measuring) {
    return
  }
  measuring = true
  const small = probeFont(box, { 'font-size': 'var(--_font-size-small)' })
  const label = Number.parseFloat(globalThis.getComputedStyle(box).fontSize)
  if (small !== null && Number.isFinite(label) && label > 0) {
    fontSizes.value = { label, small: small.size }
  }
  const font = fontOf(box)
  if (font !== null) {
    measure.value = canvasMeasure(font)
    whenFontArrives(font, () => {
      measure.value = canvasMeasure(font)
    })
  }
  const mono = probeFont(box, { 'font-family': 'var(--_font-mono)' })?.font ?? null
  if (mono !== null) {
    monoMeasure.value = canvasMeasure(mono)
    whenFontArrives(mono, () => {
      monoMeasure.value = canvasMeasure(mono)
    })
  }
})

/** Whether `activate()` has run, which is what makes the element draw anything. */
const active = ref(false)
/** Whether a request is in flight, which the figure says with `aria-busy`. */
const pending = ref(false)
/** Whether the panel is stopped by `freeze()`, which `activate()` lifts; a failure is none. */
const frozen = ref(false)
/** What failed, `null` while nothing has. */
const failure = ref<FailureKind | null>(null)
/** The reason the endpoint gave for the failure, `null` for none (`plainReason`). */
const failedReason = ref<string | null>(null)
/**
 * The declaration of the panel, `null` until it was read.
 *
 * The payloads are held in shallow refs: they carry the arrays of a run, which
 * are read and never written, so a deep reactive proxy over every row of every
 * curve would be paid for nothing.
 */
const declaration = shallowRef<PanelDeclaration | null>(null)
/** The grid which is drawn, `null` until a run or the stored answer arrived. */
const grid = shallowRef<SimulateResponse | null>(null)
/** The stored answer of the `fallback`, `null` without one or until it arrived. */
const stored = shallowRef<SimulateResponse | null>(null)
/** Whether what is drawn is the stored answer and not a run of the endpoint. */
const fromStore = ref(false)
/** The value of every knob by its id, in the unit of the knob. */
const knobValues = shallowRef<Record<string, number>>({})
/**
 * The value of every knob the drawn answer was run at, `{}` until one is.
 *
 * It is the state the figure represents, which a control runs ahead of: a
 * control changes at once, the run of it is debounced and answered a round
 * trip later, and the figure follows a knob in between only where the answer
 * grids over it. Anything which says something about the drawn curves, i.e.
 * the condition of a series of the study data, is read from here and not from
 * the controls.
 *
 * It is `null` while the drawn answer is the stored one: a fallback is an
 * answer of the panel which was computed before the page was opened, its
 * payload carries no knob values and this element cannot know which run it
 * was, so the state it is read at is the one the panel is declared with. That
 * is resolved where it is read and not where it is set, because the stored
 * answer can be drawn before the declaration which carries those defaults has
 * arrived.
 */
const drawnValues = shallowRef<Record<string, number> | null>({})
/**
 * The id of the knob the latest run grids over, `null` for a run of one point.
 *
 * It is set when a run is scheduled or issued and not when its answer arrives:
 * a knob released while a run is in flight would otherwise be taken for one
 * the grid already covers, no run would be made for it, and the figure would
 * keep contradicting the control a reader just moved.
 */
const gridded = ref<string | null>(null)
/**
 * Whether the panel dropped a figure it drew when its variant was switched,
 * and has drawn none of the new variant since.
 *
 * A switch of the variant starts the panel again (`restart`), so the figure
 * of the variant before is gone and not held; a run of the new variant which
 * fails then says that the figure of the settings shown cannot be drawn, as a
 * panel which held a figure of another state says it, and not only that the
 * endpoint failed.
 */
const dropped = ref(false)
/**
 * The figure of the variant before a switch, which the panel holds until it
 * draws one of the new variant, empty while it holds none.
 *
 * A reader switches the variant to compare two figures, so the one before
 * stays where it was, dimmed, inert and hidden from a screen reader, and is
 * never presented as a figure of the variant after (the shell names the
 * variant it is switched to above it). It is dropped when the first figure of
 * the new variant is drawn and at once when that fails (`fail`), so no figure
 * of a state no control shows is ever drawn as current.
 */
const held = shallowRef('')
/**
 * The declaration of the variant before a switch, which the panel draws its
 * controls and, without a `head` attribute, its head of until the declaration
 * of the new variant arrives, so its height does not change under the reader;
 * `null` while it holds none.
 */
const heldDeclaration = shallowRef<PanelDeclaration | null>(null)
/** The provenance line of the figure the panel holds, dimmed with it, empty while it holds none. */
const heldFoot = ref('')
/**
 * The table of the pharmacokinetic parameters of the figure the panel holds,
 * dimmed with it; it is drawn only while that figure is (`held`), so a switch
 * of the variant keeps the height of a panel with a table as it keeps the
 * height of its figure.
 */
const heldPk = shallowRef<PkRow[]>([])
/**
 * The study data of the panel, `null` until it arrived.
 *
 * It is read once per declaration: it is the data of a study and depends on
 * no knob, so a panel which has it never asks for it again until it reads its
 * declaration again, for another variant or another panel.
 */
const study = shallowRef<PanelDataSeries[] | null>(null)
/** Where the pointer is, `null` while it is not over the plot box. */
const pointer = ref<PointerState | null>(null)
/**
 * The point of the grid the readout of the keyboard is at, `null` while the
 * figure has no keyboard focus: an index of the x of the drawn figure.
 */
const cursor = ref<number | null>(null)
/** Whether the y axis is drawn logarithmically. */
const logY = ref(false)
/**
 * The scan the drawn answer was run over, `null` for an answer of no scan: the figure draws
 * the scan of its answer and not the one the attribute names now, which a run reaches a
 * debounce and a round trip later, as it draws the knobs of its answer.
 */
const drawnScan = shallowRef<ScanState | null>(null)
/** The width of the element as it was last measured, 0 before any measurement. */
const measured = ref(0)

/** The client of the endpoint, built once per `activate()`. */
let client: PanelClient | null = null
/** Whether `activate()` has already started the panel; a second call only lifts a freeze. */
let started = false
/** The sequence of the latest request; an answer of another one is dropped. */
let sequence = 0
/**
 * The start of the panel the reads in flight belong to, counted up by
 * `restart`: a declaration, study data or a stored answer which arrives for a
 * start before is of another variant, model or panel and is dropped.
 */
let generation = 0
/**
 * The read of a declaration which is the latest, counted up by `load`: a read a
 * freeze stopped and `activate()` started again may still answer, and its
 * answer is no declaration to draw twice.
 */
let reading = 0
/**
 * The run a freeze dropped, which `activate()` owes the panel: the knob it
 * grids over, `null` for a run of one point, `undefined` while nothing is owed.
 * A freeze stops the read of the declaration, a run in flight and a scheduled
 * one, and a host may move its knobs while the panel is frozen; a panel which
 * did not resume them would stay on "Loading the panel", or draw a state its
 * controls do not show, for good, as a deck which passes over a slide leaves it.
 */
let owed: string | null | undefined = undefined
/** The read of the study data in flight, which a run does not stop and a freeze does. */
let dataFlight: AbortController | null = null
/** Whether a freeze stopped the read of the study data, which `activate()` reads again. */
let dataOwed = false
/**
 * What a run of the declaration which is read waits for before its answer is
 * drawn: its study data where that data holds the value axis (`framedBy`),
 * settled at once otherwise. Every run waits for it, the first one of `load`
 * and one a knob or a host starts before the data is in alike.
 */
let framing: Promise<void> = Promise.resolve()
/** The request in flight, aborted when it is superseded or when the panel is frozen. */
let flight: AbortController | null = null
/** The scheduled simulation, cleared when it is superseded. */
let timer: ReturnType<typeof setTimeout> | null = null
/** The observer of the width of the element, `null` where there is none. */
let observer: ResizeObserver | null = null
/** Whether the element listens to the resizes of the window instead. */
let listening = false

/**
 * Keep a value between two bounds.
 *
 * @param value the value
 * @param low the lower bound
 * @param high the upper bound
 * @returns the value, or the bound it passed
 */
function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/**
 * Get the curves of a declaration which can be drawn.
 *
 * @param declared the declaration, `null` until it was read
 * @returns the curves which can be drawn, in the order of the declaration
 */
function curvesOf(declared: PanelDeclaration | null): PanelCurve[] {
  const given: unknown[] = declared?.curves ?? []
  return given.filter((one): one is PanelCurve => carries(one, ['id', 'label']))
}

/**
 * Get the study data a declaration states, by the series which can be read.
 *
 * @param declared the declaration, `null` until it was read
 * @returns the declared series, in the order of the declaration
 */
function dataOf(declared: PanelDeclaration | null): PanelDataDeclaration[] {
  const given: unknown[] = declared?.data ?? []
  return given.filter((one): one is PanelDataDeclaration => carries(one, ['id', 'label']))
}

/**
 * Get the place of every declared series among the series of its curve.
 *
 * The shape of a marker is that place, so a series keeps its shape whatever
 * the state of the knobs leaves out of the figure.
 *
 * @param declared the series the panel declares, in their order
 * @returns the place of every one of them by its id, counted per curve
 */
function declaredRanks(declared: PanelDataDeclaration[]): Map<string, number> {
  const counted = new Map<string, number>()
  const ranks = new Map<string, number>()
  for (const one of declared) {
    const curve = one.curve ?? one.id
    const next = counted.get(curve) ?? 0
    counted.set(curve, next + 1)
    ranks.set(one.id, next)
  }
  return ranks
}

/**
 * Get the series of the study data which carry points to draw.
 *
 * @param given what the endpoint answered, `null` until it answered
 * @returns the series which can be drawn, in the order of the answer
 */
function seriesOf(given: PanelDataSeries[] | null): PanelDataSeries[] {
  const items: unknown[] = given ?? []
  return items.filter(
    (one): one is PanelDataSeries =>
      carries(one, ['id', 'label']) &&
      Array.isArray((one as PanelDataSeries).x) &&
      Array.isArray((one as PanelDataSeries).y),
  )
}

/**
 * Get whether two units of a payload are the same unit.
 *
 * @param one the unit, `null` for values which carry none
 * @param other the other one
 * @returns whether they are the same text, "no unit" being one of them
 */
function sameUnit(one: string | null | undefined, other: string | null | undefined): boolean {
  return (one ?? '') === (other ?? '')
}

/** The knobs of the panel in the order the declaration states them. */
const axes = computed<PanelAxis[]>(() => knobsOf(declaration.value))

/** What the attribute `values` says, read once per text of it. */
const hosted = computed(() => hostValues(props.values))

/** What the attribute `scan` says, read once per text of it. */
const scanRead = computed(() => scanAttribute(props.scan))

/**
 * The scan the panel runs, `null` for none: the scan of the attribute where the panel declares
 * its knob, with the values that knob takes, each with its colour and its text.
 */
const scanned = computed<ScanState | null>(() => scanOf(scanRead.value, axes.value))

/** The knob and the values of the scan the panel runs, which a run is of; empty for none. */
const scanKey = computed<string>(() => {
  const scan = scanned.value
  return scan === null ? '' : JSON.stringify([scan.knob, scan.values])
})

/**
 * Get the knob a run grids over: the knob of the scan the panel runs, whatever knob the run is
 * asked for, since the grid of a scan is its values and covers no other knob.
 *
 * @param gridId the knob the run is asked to grid over, `null` for one point
 * @returns the knob it grids over
 */
function gridOf(gridId: string | null): string | null {
  return scanned.value?.knob ?? gridId
}

/** The value of every knob the host sets, by its id; ids the panel does not declare among them. */
const ownedValues = computed<Record<string, number>>(() =>
  hosted.value.kind === 'given' ? hosted.value.values : {},
)

/** The knobs the panel draws a control of: the ones its host does not own. */
const shownAxes = computed<PanelAxis[]>(() =>
  axes.value.filter((one) => !Object.hasOwn(ownedValues.value, one.id)),
)

/**
 * The knobs whose controls are drawn: the ones of the declaration, and while a
 * switch of the variant reads the declaration of the new one, the ones of the
 * variant before (`heldDeclaration`), which take no movement then, so the
 * panel keeps its controls and its height until the new declaration replaces
 * them.
 */
const drawnAxes = computed<PanelAxis[]>(() =>
  declaration.value !== null
    ? shownAxes.value
    : knobsOf(heldDeclaration.value).filter((one) => !Object.hasOwn(ownedValues.value, one.id)),
)

/** The head the attribute `head` gives, `null` for none or one which cannot be read. */
const givenHead = computed<{ title: string; subtitle: string } | null>(() => {
  const text = props.head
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
})

/** The title of the panel, empty until the declaration was read. */
/**
 * The panel whose head is shown: the declaration, else the head the attribute
 * gives, else the declaration of the variant before a switch.
 */
const shownHead = computed<{ title: string; subtitle: string }>(() => {
  const declared = declaration.value ?? null
  if (declared !== null) {
    return { title: declared.panel.title, subtitle: declared.panel.subtitle }
  }
  const held = heldDeclaration.value
  return (
    givenHead.value ??
    (held === null
      ? { title: '', subtitle: '' }
      : { title: held.panel.title, subtitle: held.panel.subtitle })
  )
})

const title = computed<string>(() => shownHead.value.title)

/** The question the panel answers, empty for a panel without one. */
const subtitle = computed<string>(() => shownHead.value.subtitle)

/** The heading the title is drawn as, `h2` unless the page asks for another. */
const headingTag = computed<string>(() => {
  const asked = Math.round(props.headingLevel)
  const level = Number.isFinite(asked) ? clamp(asked, LEAST_HEADING, MOST_HEADING) : DEFAULT_HEADING
  return `h${String(level)}`
})

/** The width the element has, the default before anything was measured. */
const available = computed<number>(() => (measured.value > 0 ? measured.value : DEFAULT_WIDTH))

/**
 * Whether `reset()` would change something a reader sees: a knob of the
 * panel's own away from its default, or the scale of the y axis away from the
 * one its curves declare. A knob the host owns is no knob of the panel's to
 * reset, so a panel whose host owns every knob it declares resets its scale.
 */
const resettable = computed<boolean>(() => {
  const declared = declaration.value
  if (declared === null) {
    return false
  }
  return logY.value !== initialLog(declared) || !ownKnobsAtDefaults.value
})

/** Whether every knob of the panel's own is at its declared default. */
const ownKnobsAtDefaults = computed<boolean>(() =>
  shownAxes.value.every((one) => ownValue(knobValues.value, one.id) === one.default),
)

/**
 * Whether the panel draws what its declaration states: every knob of its own at its default and
 * the y axis at the scale its curves declare, whatever scale its host asks for (`log`). A host
 * which takes its attribute `log` back and then calls `reset()` changes nothing where it is.
 */
const pristine = computed<boolean>(() => {
  const declared = declaration.value
  return (
    declared === null || (logY.value === askedLog(declared, undefined) && ownKnobsAtDefaults.value)
  )
})

/**
 * The layout which is drawn: the one the attribute asks for, or the one the
 * room allows.
 *
 * A panel without a control of a knob - a panel which declares none, one whose
 * host owns every knob it declares, and the stored answer of one whose
 * declaration never arrived - has nothing to put beside its figure, so it
 * takes the toolbar whatever was asked for.
 */
const drawnLayout = computed<DrawnLayout>(() => {
  if (drawnAxes.value.length === 0) {
    return 'toolbar'
  }
  const asked = props.layout
  if (asked === 'sidebar' || asked === 'stacked' || asked === 'toolbar') {
    return asked
  }
  return available.value >= SIDEBAR_FROM ? 'sidebar' : 'stacked'
})

/** The figure of the size of the panel, `regular` for a size which is none. */
const figure = computed(() => {
  if (props.size !== 'small') {
    return FIGURES.regular
  }
  return props.compact ? FIGURES.compact : FIGURES.small
})

/** The width of the figure in pixels, the room which is left next to the controls. */
const figureWidth = computed<number>(() => {
  const room =
    drawnLayout.value === 'sidebar'
      ? available.value - CONTROLS_WIDTH - COLUMN_GAP
      : available.value
  return Math.max(figure.value.minWidth, Math.round(room))
})

/** Whether the screen is the one of a phone (`PHONE_WIDTH`), followed as it changes. */
const phone = ref<boolean>(false)
let phoneQuery: MediaQueryList | null = null
/** Follow a change of the screen between a phone and a wider one. */
function onPhoneChange(): void {
  phone.value = phoneQuery?.matches ?? false
}
try {
  phoneQuery = globalThis.matchMedia(`(max-width: ${String(PHONE_WIDTH)}px)`)
  phone.value = phoneQuery.matches
  phoneQuery.addEventListener('change', onPhoneChange)
} catch {
  phoneQuery = null
}

/** The least height of the plot under a legend below it (`MIN_PLOT_HEIGHT`). */
const minPlotHeight = computed<number>(() => {
  if (props.size === 'small' && props.compact) {
    return MIN_COMPACT_PLOT
  }
  return phone.value ? MIN_PLOT_HEIGHT.phone : MIN_PLOT_HEIGHT.desktop
})

/** The height of the figure in pixels, its width in the aspect of the design. */
const figureHeight = computed<number>(() =>
  Math.round(
    clamp(figureWidth.value * figure.value.aspect, figure.value.minHeight, figure.value.maxHeight),
  ),
)

/**
 * Get the unit a curve is delivered in.
 *
 * The `units` of the run win over the declaration: they are what the endpoint
 * resolved and therefore what the numbers actually are.
 *
 * @param id the id of the curve
 * @param declared the unit the declaration states, `null` for none
 * @returns the unit, `null` for values which carry none
 */
function unitOf(id: string, declared: string | null): string | null {
  return grid.value?.units[id] ?? declared
}

/** The curves which are drawn: the declared ones, or the ones a stored answer carries. */
const drawnCurves = computed<DrawnCurve[]>(() => {
  const declared = curvesOf(declaration.value)
  if (declared.length > 0) {
    return declared.map((one) => ({
      id: one.id,
      label: one.label,
      unit: unitOf(one.id, one.unit),
      scale: one.scale,
    }))
  }
  const answer = grid.value
  if (answer === null) {
    return []
  }
  return Object.keys(answer.curves).map((id): DrawnCurve => ({
    id,
    label: id,
    unit: unitOf(id, null),
    scale: 'linear',
  }))
})

/**
 * The label of the time axis, the one the panel declares or `time`, with the
 * unit of the run.
 *
 * The unit is appended here as the renderer appends the one of the curves to
 * the label of the y axis, so a declared label carries no unit of its own and
 * names the unit the run is delivered in, whichever `x_unit` that is.
 */
const xLabel = computed<string>(() => {
  const declared = declaration.value?.panel.x_label
  const label = declared === undefined || declared === '' ? 'time' : declared
  const unit = grid.value?.units.x
  return unitLabel(label, unit)
})

/**
 * The label of the y axis, the one the panel declares or the one of its curves.
 *
 * A panel which declares none leaves the label to the element: one curve lends
 * the axis its own and several curves, whose names are in the legend, take
 * `GENERIC_Y`. The renderer appends the unit the curves share whichever of the
 * three it is, so a declared label carries no unit of its own, and the label is
 * the name a reader who does not see the figure is given for the axis, so an
 * empty one is no option.
 */
const yLabel = computed<string>(() => {
  const declared = declaration.value?.panel.y_label
  if (declared !== undefined && declared !== '') {
    return declared
  }
  const drawn = drawnCurves.value
  const only = drawn.length === 1 ? drawn[0]?.label : undefined
  return only === undefined || only === '' ? GENERIC_Y : only
})

/**
 * Get the value of a knob the figure is drawn at.
 *
 * The answer which is drawn grids over at most one knob, and the figure reads
 * a movement of that knob out of the grid (`interpolate`), so the line is the
 * one of the value its control has now. Every other knob is the one the answer
 * was run at and not the one its control is at: the control runs ahead of the
 * figure by the debounce and a round trip, and a figure which failed keeps the
 * answer it had, so the value of the control says nothing about what is drawn.
 *
 * A stored answer is read at the values the panel declares, see
 * `drawnValues`.
 *
 * @param id the id of the knob
 * @returns its value, its default where the figure is the stored answer or
 *   nothing is drawn yet; `null` for an id which is no knob of the panel and
 *   for a knob the state of the drawn run does not carry, neither of which any
 *   declared state matches
 */
function drawnValue(id: string): number | null {
  const knob = axes.value.find((one) => one.id === id)
  if (knob === undefined) {
    return null
  }
  const answer = grid.value
  if (answer === null || answer.dims.some((dim) => dim.id === id)) {
    const held = ownValue(knobValues.value, id)
    return held === undefined || !Number.isFinite(held) ? knob.default : held
  }
  const at = drawnValues.value
  if (at === null) {
    return knob.default
  }
  const value = at[id]
  return value === undefined || !Number.isFinite(value) ? null : value
}

/**
 * Get whether the knobs are at the state a series of the study data declares.
 *
 * The numbers are compared as they are: the value of the state and the value
 * of the knob are the two sides of one declaration, a choice of that knob, and
 * never a value a reader typed or an arithmetic of this element.
 *
 * @param declared the declaration of the series, `undefined` for a series the
 *   declaration does not carry
 * @returns whether every knob the series names is at the value it names; a
 *   series which names none is at every state
 */
function atState(declared: PanelDataDeclaration | undefined): boolean {
  const state = declared?.at
  if (state === undefined || state === null) {
    return true
  }
  return Object.entries(state).every(([id, value]) => drawnValue(id) === value)
}

/**
 * The study data of the panel, resolved against the answer.
 *
 * A series sits under the curve its declaration names, its own id without one,
 * and is drawn only where the endpoint delivered it on the scale of that curve
 * and on the scale of its x axis. Three things take a series out of the figure:
 * its curve is none of the drawn ones (`curve`, e.g. a declaration which names
 * a curve by a typo), its values are in another unit than that curve (`unit`)
 * or its x is in another unit than the run (`x-unit`). The contract makes the
 * unit of a series and the unit of its curve the same text unless the series
 * declares one of its own, so a series which does not match is one of another
 * scale, which a figure of one y axis cannot draw without lying about it.
 *
 * A series which was measured under a state of the knobs (`at`) is none of the
 * three: it is data of a condition the figure does not show right now, not a
 * series the panel cannot draw, so nothing is said about it, it stays in
 * `resolved`, which holds the legend open for it, and `drawnData` below is
 * where the state of the knobs decides whether it is drawn (`drawnValue`), and
 * with it whether it holds the value axis open (`frame`).
 *
 * This is a view of the answer and nothing else: it reads no knob, so it runs
 * once per answer and not once per movement of a knob. What a reader is told
 * about a dropped series is said by the watcher below, where a side effect runs
 * once.
 */
const resolvedData = computed<ResolvedData>(() => {
  const answer = grid.value
  if (answer === null || props.data === 'off') {
    return { resolved: [], dropped: [] }
  }
  const given = dataOf(declaration.value)
  const declared = new Map(given.map((one) => [one.id, one]))
  const ranks = declaredRanks(given)
  const units = new Map(drawnCurves.value.map((one) => [one.id, one.unit]))
  const resolved: Points[] = []
  const dropped: DroppedSeries[] = []
  for (const one of seriesOf(study.value)) {
    const curve = declared.get(one.id)?.curve ?? one.id
    const unit = units.get(curve)
    const delivered = one.unit ?? null
    if (unit === undefined) {
      dropped.push({ id: one.id, curve, reason: 'curve', delivered, wanted: null })
      continue
    }
    if (!sameUnit(one.unit, unit)) {
      dropped.push({ id: one.id, curve, reason: 'unit', delivered, wanted: unit })
      continue
    }
    if (!sameUnit(one.x_unit, answer.units.x)) {
      const wanted = answer.units.x ?? null
      dropped.push({ id: one.id, curve, reason: 'x-unit', delivered: one.x_unit ?? null, wanted })
      continue
    }
    // the label the declaration gives it, which its legend was laid out with
    const label = declared.get(one.id)?.label ?? one.label
    const points: Points = { id: one.id, label, curve, x: one.x, y: one.y }
    const rank = ranks.get(one.id)
    if (rank !== undefined) {
      points.rank = rank
    }
    const errors = one.yerr
    if (Array.isArray(errors)) {
      points.yerr = errors.map((value) => (typeof value === 'number' ? value : Number.NaN))
    }
    resolved.push(points)
  }
  return { resolved, dropped }
})

/**
 * The study data as it is drawn, empty while there is none to draw.
 *
 * It is the only part of the study data which depends on where the knobs are,
 * which is why it is a computed of its own: the resolution above it runs once
 * per answer, this one filter runs per movement of a knob.
 */
const drawnData = computed<Points[]>(() => {
  const declared = new Map(dataOf(declaration.value).map((one) => [one.id, one]))
  const scan = drawnScan.value
  if (scan === null) {
    return resolvedData.value.resolved.filter((one) => atState(declared.get(one.id)))
  }
  // under a scan a series of a value of the scanned knob is drawn in the colour of that value,
  // where every other knob it names is at its value, and a series of no such value is not
  const drawn: Points[] = []
  for (const one of resolvedData.value.resolved) {
    const state = declared.get(one.id)?.at ?? {}
    const others = Object.entries(state).filter(([id]) => id !== scan.knob)
    if (!others.every(([id, value]) => drawnValue(id) === value)) {
      continue
    }
    const value = Object.hasOwn(state, scan.knob) ? state[scan.knob] : undefined
    if (value === undefined) {
      drawn.push(one)
      continue
    }
    const index = scan.values.indexOf(value)
    const share = scan.shares[index]
    if (index >= 0 && share !== undefined) {
      drawn.push({ ...one, share })
    }
  }
  return drawn
})

/**
 * The legends of study data the panel can draw, one per state of its knobs.
 *
 * Which series are drawn is a function of the state of the knobs alone: a
 * series is drawn when every knob its `at` names is at the value it names.
 * The states which tell the legends apart are, per knob some `at` names, the
 * values the declarations name and one value none of them names, the state
 * where none of those series is drawn; a knob no `at` names draws the same
 * series at every value. Each state gives the labels of its series in the
 * order the panel declares them, and the legend of the figure is laid out over
 * all of them and drawn with the one of the state the figure is at, so the
 * plot box of a panel is the same box whichever state it is at, and it is the
 * box of the largest legend one state draws and not of every series at once:
 * four arms of one study, of which a state draws one, keep the room of one.
 *
 * The legends are the ones the declaration says the panel may draw: the labels
 * and the states of its declared series, none while the data is switched off,
 * and never the series the endpoint answered. The declaration is read before
 * the first figure, so the legend a panel reserves is there from its first
 * frame whether the study data arrives before the run or after it, and a
 * series the panel then cannot draw, e.g. one of another unit, keeps the room
 * it was declared with. The answer of the data decides which points are drawn
 * and nothing of the frame. It reads no knob, so it runs once per declaration.
 */
const declaredLegends = computed<string[][]>(() => {
  const resolved = props.data === 'off' ? [] : dataOf(declaration.value)
  const conditions = resolved.map((one) => Object.entries(one.at ?? {}))
  const named = new Map<string, number[]>()
  for (const [id, value] of conditions.flat()) {
    const values = named.get(id) ?? []
    if (!values.includes(value)) {
      named.set(id, [...values, value])
    }
  }
  // `null` is the value of a knob which none of the declarations names
  let states = [new Map<string, number | null>()]
  for (const [id, values] of named) {
    states = states.flatMap((state) =>
      [...values, null].map((value) => new Map(state).set(id, value)),
    )
  }
  const legends = new Map<string, string[]>()
  for (const state of states) {
    const labels = resolved
      .filter((_, index) =>
        (conditions[index] ?? []).every(([id, value]) => state.get(id) === value),
      )
      .map((one) => one.label)
    legends.set(JSON.stringify(labels), labels)
  }
  return [...legends.values()]
})

/** The series which were already reported, so each is reported once per element. */
const reported = new Set<string>()

/**
 * Write a unit of a payload for a reader of the console.
 *
 * @param unit the unit, `null` or empty for values which carry none
 * @returns the unit, or what "no unit" is called
 */
function shownUnit(unit: string | null): string {
  return unit === null || unit === '' ? 'no unit' : unit
}

/**
 * Write the line which says that a series of the study data is not drawn.
 *
 * @param one the series and the reason it is not drawn
 * @param panel the id of the panel it belongs to
 * @returns the line, which names the series, its curve and the two units
 */
function droppedMessage(one: DroppedSeries, panel: string): string {
  const head = `sbmlsim-panel ${panel}: the study data "${one.id}" is not drawn`
  if (one.reason === 'curve') {
    return `${head}, it sits under the curve "${one.curve}", which the panel does not draw.`
  }
  const axis = one.reason === 'x-unit' ? 'x' : 'y'
  return (
    `${head}, its ${axis} is delivered in ${shownUnit(one.delivered)} and the curve ` +
    `"${one.curve}" is drawn in ${shownUnit(one.wanted)}.`
  )
}

/*
 * Say once per series what the figure leaves out. A dropped series is no
 * failure of the panel, so it is no `sbmlsim-error` and no error line: the
 * curves are there and the reader asked for them. It is a mistake in a
 * declaration or in a study, which only the console can carry to the one who
 * can fix it.
 */
watch(
  () => resolvedData.value.dropped,
  (dropped) => {
    for (const one of dropped) {
      if (reported.has(one.id)) {
        continue
      }
      reported.add(one.id)
      console.warn(droppedMessage(one, props.panel))
    }
  },
  { immediate: true },
)

/**
 * The ends of the value axis the panel declares, which are the ends of the
 * axis exactly whatever the knobs are at, so two of their states are drawn
 * against one axis; none for a panel which declares none, whose axis is the
 * frame of its answer.
 */
const yEnds = computed<AxisEnds>(() => {
  const texts = declaration.value?.panel
  const ends: AxisEnds = {}
  if (typeof texts?.y_min === 'number' && Number.isFinite(texts.y_min)) {
    ends.low = texts.y_min
  }
  if (typeof texts?.y_max === 'number' && Number.isFinite(texts.y_max)) {
    ends.high = texts.y_max
  }
  return ends
})

/** The end of the time axis the panel declares, `null` for the end of its simulation. */
const xEnd = computed<number | null>(() => {
  const end = declaration.value?.panel.x_max
  return typeof end === 'number' && Number.isFinite(end) ? end : null
})

/**
 * One run a reader froze: the curves as they were drawn at a state of the knobs.
 *
 * The panel keeps the values and the x of that moment, not a figure: the run is drawn into the
 * plot of the live curves, which the axis of the figure then holds as well, and a page which
 * freezes every panel at once gives them all the same `id` and `rank`, so the dash of a run is
 * the same dash in every plot of the page and in the chip the page shows for it.
 */
interface KeptRun {
  /** The id the page gave the run, which is how it is dropped again. */
  id: number
  /** Its place in the order of the runs on the page, from 1, which picks its dash. */
  rank: number
  /** Its entry in the legend, the state of the knobs the page read at that moment. */
  label: string
  /** The output times it was frozen over. */
  x: number[]
  /** The values of every curve which was drawn, by its id. */
  values: Record<string, number[]>
}

/**
 * The runs a reader froze, in the order they were frozen in.
 *
 * Not to be confused with `frozen`, which is the panel stopped while its page is away.
 */
const keptRuns = shallowRef<KeptRun[]>([])

/**
 * Whether a frozen run is drawn over the same output times as the figure now.
 *
 * A run of another grid is not drawn: its values belong to other times, and a curve of them
 * against this x would be a lie rather than a comparison. It happens where the variant was
 * switched under the frozen runs, which the page clears, and nowhere else.
 *
 * @param run the frozen run
 * @param x the output times of the figure now
 * @returns whether the run is drawn
 */
function overSameTimes(run: KeptRun, x: number[]): boolean {
  return run.x.length === x.length && run.x.every((one, index) => one === x[index])
}

/**
 * Get the lines of a curve at every value of the scan of an answer, in the order of the scan.
 *
 * The answer of a scan grids over the knob of the scan alone, so a row of a curve is the line of
 * a value; a point which did not integrate is a line of `NaN`, which is no line at all.
 *
 * @param answer the answer of a scan
 * @param id the id of the curve
 * @returns one line per value of the scan
 */
function scanLines(answer: SimulateResponse, id: string): number[][] {
  const failed = new Set(answer.status.failed)
  return (answer.curves[id] ?? []).map((row, index) =>
    row.map((value) => (failed.has(index) || typeof value !== 'number' ? Number.NaN : value)),
  )
}

/**
 * Get the legend entries of the two ranges of a curve at the level of an answer.
 *
 * The band of the draws is the range of the model curve over the uncertainty of the parameters,
 * and the prediction band the range a new observation falls in by the fitted noise of the
 * observations, both at the quantiles of the level, e.g. `model (5-95 %)` and
 * `observations (5-95 %)` of a level of 0.9, as the static figures of sbmlsim name them.
 *
 * @param level the share the ranges cover
 * @returns the entries
 */
function bandKeyOf(level: number): BandKey {
  const percent = (share: number): string => String(Number((100 * share).toPrecision(6)))
  const quantiles = `${percent((1 - level) / 2)}-${percent((1 + level) / 2)} %`
  return { band: `model (${quantiles})`, prediction: `observations (${quantiles})` }
}

/**
 * The reference bands of the panel as the figure draws them, in the order the
 * panel declares them; none for a panel which declares none.
 */
const referenceBands = computed<ReferenceBand[]>(() =>
  (declaration.value?.bands ?? []).map((one) => ({
    low: one.low,
    high: one.high,
    label: one.label,
  })),
)

/**
 * The figure as it is drawn now without the frame of its value axis, `null`
 * while there is nothing to draw.
 */
const drawnPlot = computed<PlotSpec | null>(() => {
  const answer = grid.value
  if (answer === null) {
    return null
  }
  const scan = drawnScan.value
  const columns = scan === null ? interpolate(answer, knobValues.value) : {}
  const bands = scan === null ? interpolateBands(answer, knobValues.value) : {}
  const predictions = scan === null ? interpolatePredictions(answer, knobValues.value) : {}
  const series = drawnCurves.value.map((one): Series => {
    const band = bands[one.id]
    const prediction = predictions[one.id]
    const lines = scan === null ? undefined : scanLines(answer, one.id)
    const drawn = {
      id: one.id,
      label: one.label,
      scale: one.scale,
      // a figure of a scan draws the lines of a curve, its values are those of the first value
      values: lines === undefined ? (columns[one.id] ?? []) : (lines[0] ?? []),
      ...(band === undefined ? {} : { band }),
      ...(prediction === undefined ? {} : { prediction }),
      ...(lines === undefined ? {} : { lines }),
    }
    return one.unit === null || one.unit === '' ? drawn : { ...drawn, unit: one.unit }
  })
  const spec: PlotSpec = {
    x: answer.x,
    xLabel: xLabel.value,
    yLabel: yLabel.value,
    series,
    width: figureWidth.value,
    height: reservedHeight.value,
    minPlotHeight: minPlotHeight.value,
    logY: logY.value,
    ...(referenceBands.value.length === 0 ? {} : { bands: referenceBands.value }),
    // the key names the ranges of the answer, at every position of the knobs: a curve of the
    // answer with a prediction band, which a position where it has no value still carries
    ...(answer.uncertainty === null ||
    answer.uncertainty === undefined ||
    !series.some((one) => one.prediction !== undefined)
      ? {}
      : { bandKey: bandKeyOf(answer.uncertainty.level) }),
    ...(yEnds.value.low === undefined && yEnds.value.high === undefined
      ? {}
      : { yEnds: yEnds.value }),
    ...(xEnd.value === null ? {} : { xEnd: xEnd.value }),
    ...(measure.value === null ? {} : { measure: measure.value }),
    ...(fontSizes.value === null ? {} : { fontSizes: fontSizes.value }),
  }
  // a figure of a scan draws no frozen run, whose dashes would read as curves of the scan
  const kept: FrozenRun[] =
    scan !== null
      ? []
      : keptRuns.value
          .filter((run) => overSameTimes(run, answer.x))
          .map((run) => ({ rank: run.rank, label: run.label, values: run.values }))
  const withScan =
    scan === null
      ? spec
      : {
          ...spec,
          scan: { shares: scan.shares, labels: scan.labels },
        }
  const withFrozen = kept.length > 0 ? { ...withScan, frozen: kept } : withScan
  const points = drawnData.value
  const legends = declaredLegends.value
  const whole = legends.some((one) => one.length > 0)
    ? { ...withFrozen, declaredLegends: legends }
    : withFrozen
  return points.length > 0 ? { ...whole, points } : whole
})

/** The frame of the value axis, with what it was taken for. */
interface HeldFrame {
  /** The declaration it was taken for. */
  declaration: PanelDeclaration | null
  /** Whether it was taken for a logarithmic axis. */
  log: boolean
  /** The frame, `null` while nothing was drawn. */
  limits: Limits | null
}

/**
 * The frame of the value axis: what the figure draws now, held still while a
 * reader moves a knob (`nextFrame` of `frame.ts`).
 *
 * The frame follows the curves as they are drawn at the state of the knobs,
 * the lines of a scan of the page, the band of an uncertainty, the frozen runs,
 * the study data which is shown and the reference bands (`drawnExtent`), and
 * not the whole grid of a run, so a scenario which moves the gridded knob to a
 * small dose draws its curve in the axis of that dose. It grows at once to fit
 * what is drawn and shrinks only where that uses less than half of it, so a
 * drag of a knob does not move the axis at every step. It is taken again from
 * what is drawn for a new declaration, a variant among them, and when the
 * reader switches the scale of the axis, whose frames do not compare. A
 * declared end of the axis wins over it in the renderer (`yEnds`).
 */
const frame = computed<HeldFrame>((previous) => {
  const spec = drawnPlot.value
  const current = declaration.value
  const log = logY.value
  const same = previous?.declaration === current && previous.log === log
  const limits = nextFrame(
    same ? previous.limits : null,
    spec === null ? null : drawnExtent(spec),
    log,
  )
  return same && previous.limits === limits ? previous : { declaration: current, log, limits }
})

/** The figure as it is drawn now, `null` while there is nothing to draw. */
const plot = computed<PlotSpec | null>(() => {
  const spec = drawnPlot.value
  const held = frame.value.limits
  return spec === null || held === null ? spec : { ...spec, yLimits: held }
})

/**
 * The lines the figure draws, each with the colour it is drawn in: a line per curve, or a line
 * per curve and value of a scan, which the readout, the text of a screen reader and the table of
 * the parameters name. A line of a scan is the curve at that value, read by the text of the
 * value after the label of its curve where the figure draws more than one curve.
 */
const drawnLines = computed<DrawnLine[]>(() => {
  const spec = plot.value
  if (spec === null) {
    return []
  }
  const scan = spec.scan
  const count = spec.series.length
  if (scan === undefined) {
    return spec.series.map((one, position) => ({
      id: one.id,
      curve: one.id,
      label: one.label,
      ...(one.unit === undefined ? {} : { unit: one.unit }),
      values: one.values,
      colour: seriesColour(position, count),
    }))
  }
  return spec.series.flatMap((one) =>
    scan.shares.map((share, line) => {
      const value = scan.labels[line] ?? ''
      return {
        id: `${one.id}@${String(line)}`,
        curve: one.id,
        label: count > 1 ? `${one.label} · ${value}` : value,
        ...(one.unit === undefined ? {} : { unit: one.unit }),
        values: one.lines?.[line] ?? [],
        colour: shareColour(share),
      }
    }),
  )
})

/**
 * The layout of the figure which is drawn, `null` while there is none.
 *
 * It is the layout the renderer draws from, so the crosshair and the readout
 * are placed on the figure which is there; a figure which cannot be laid out is
 * `null` and not an exception, for the reason `svg` is empty rather than
 * throwing.
 */
const geometry = computed<PlotGeometry | null>(() => {
  try {
    const spec = plot.value
    return spec === null ? null : plotGeometry(spec)
  } catch {
    return null
  }
})

/**
 * The places the labels of the reference bands were written at when the figure was drawn last,
 * `null` before the first draw. The figure is drawn again with them, so a label keeps its place
 * while a reader drags a knob unless the curves come to run through it and another place is free
 * (`PlotSpec.bandLabelPlaces`). It is no reactive state: it is what the last draw left and never a
 * reason to draw again.
 */
let bandLabelPlaces: BandLabelPlaces | null = null

/**
 * The figure as one inline SVG element, empty while there is nothing to draw.
 *
 * A figure which cannot be built is empty and not an exception: the render of
 * the element must not depend on a payload being well formed, or a hole in a
 * guard would take the whole panel down and with it the error line which is
 * the one thing a reader could still be told.
 */
const svg = computed<string>(() => {
  try {
    const spec = plot.value
    if (spec === null) {
      return ''
    }
    const drawn = plotFigure(bandLabelPlaces === null ? spec : { ...spec, bandLabelPlaces })
    bandLabelPlaces = drawn.bandLabelPlaces
    return drawn.svg
  } catch {
    return ''
  }
})

/**
 * The height the figure of the panel is laid out at, decided by its declaration and its width.
 *
 * A legend below a low plot grows the figure (`minPlotHeight`), so the height a figure takes is
 * known only from what it draws. The card keeps one height from the first frame to the last, so
 * the height is decided before the first answer, from a figure of the declared curves, study
 * data and labels over the declared end of the simulation: where that figure grows, the panel
 * lays its figure out at that height and `RESERVE_SLACK` more, which holds what the answer may
 * add to it (the unit of an axis the endpoint resolves, the tick labels of the values), so the
 * figure the answer draws is as tall and its plot at least as high as the least height. A
 * figure which does not grow keeps the height of its width (`figureHeight`).
 */
const reservedHeight = computed<number>(() => {
  const base = figureHeight.value
  const current = declaration.value
  const curves = drawnCurves.value
  if (current === null || curves.length === 0) {
    return base
  }
  try {
    const legends = declaredLegends.value
    const end = current.simulation.end
    const unit = current.simulation.x_unit
    const grown = plotGeometry({
      x: [0, end > 0 ? end : 1],
      xLabel: unit === null || unit === '' ? `${xLabel.value} [h]` : `${xLabel.value} [${unit}]`,
      yLabel: yLabel.value,
      series: curves.map((one) => ({
        id: one.id,
        label: one.label,
        scale: one.scale,
        values: [0, 1],
        ...(one.unit === null || one.unit === '' ? {} : { unit: one.unit }),
      })),
      width: figureWidth.value,
      height: base,
      minPlotHeight: minPlotHeight.value,
      logY: false,
      ...(legends.some((one) => one.length > 0) ? { declaredLegends: legends } : {}),
      ...(measure.value === null ? {} : { measure: measure.value }),
      ...(fontSizes.value === null ? {} : { fontSizes: fontSizes.value }),
    }).height
    return grown > base ? grown + RESERVE_SLACK : base
  } catch {
    return base
  }
})

/** The height the figure is drawn at: the one of the figure which is drawn, else the reserved one. */
const drawnHeight = computed<number>(() => geometry.value?.height ?? reservedHeight.value)

/** Whether there is an answer to draw whose figure could not be built. */
const drawFailed = computed<boolean>(() => grid.value !== null && svg.value === '')

/**
 * Whether the answer which is drawn is of another state than the one the
 * knobs and the attributes show, after a run which failed.
 *
 * While runs answer, the figure runs behind a moved knob by a debounce and a
 * round trip at most. A run which failed leaves the answer before it, which may
 * be of another value of a knob it does not grid over: a knob of the host,
 * which the host keeps moving, or a control which was released into the
 * failure. Such a figure would show a state no control shows, so it is not
 * drawn, and the error line says that the panel cannot show the state it is
 * set to. The next run which answers draws it again; the knob the drawn answer
 * grids over is read out of the grid and never makes a figure stale. The
 * endpoint, the model, the panel and the variant, the other inputs of a run,
 * start the panel again when they change (`restart`), so no answer of another
 * one is held as current: a switch of the variant whose first run fails has
 * dropped its figure (`dropped`) and says the same.
 */
const stale = computed<boolean>(() => {
  const answer = grid.value
  if (failure.value !== null && answer === null && dropped.value) {
    return true
  }
  if (failure.value === null || answer === null) {
    return false
  }
  // a scan which was switched on, off or to other values is a state the answer is not of
  const drawnKey =
    drawnScan.value === null ? '' : JSON.stringify([drawnScan.value.knob, drawnScan.value.values])
  if (drawnKey !== scanKey.value) {
    return true
  }
  const swept = new Set(answer.dims.map((dim) => dim.id))
  return axes.value.some(
    (axis) =>
      !swept.has(axis.id) &&
      drawnValue(axis.id) !== (ownValue(knobValues.value, axis.id) ?? axis.default),
  )
})

/** The line a reader is shown about a failure, empty while nothing failed. */
const errorMessage = computed<string>(() => {
  if (failure.value !== null) {
    const line = failureText(failure.value, failedReason.value)
    return stale.value ? `${line} ${STALE_MESSAGE}` : line
  }
  return drawFailed.value ? FAILURE_MESSAGES.internal : ''
})

/**
 * What a reader is not shown of the drawn run because its points did not integrate, empty for
 * nothing: a failed point is no number in any curve (`failedRunLine`).
 *
 * A scan draws a line per value of its knob, a point of the grid each, so it names the values
 * whose lines are missing. Else the curves are read at the state of the knobs between the points
 * of the grid (`interpolate`), which a failed point leaves without a number where it is a corner
 * of that state, so a figure without a finite value says that nothing ran at these settings, and
 * a figure the failed points do not reach says nothing, until the knobs reach them.
 */
const failedPoints = computed<string>(() => {
  const answer = grid.value
  if (answer === null || answer.status.failed.length === 0) {
    return ''
  }
  const scan = drawnScan.value
  const drawn =
    scan !== null ||
    Object.values(interpolate(answer, knobValues.value)).some((column) =>
      column.some(Number.isFinite),
    )
  return failedRunLine(
    {
      failed: answer.status.failed,
      points: answer.status.points,
      scan: scan === null ? null : scan.labels,
      drawn,
    },
    PANEL_FAILED,
  )
})

/** The significant digits a parameter of the table is written with. */
const PK_DIGITS = 3

/** One row of the table of the parameters: a curve and what it reads. */
interface PkRow {
  /** The id of the curve, the key of the row. */
  id: string
  /** The label of the curve, as its legend carries it. */
  label: string
  /** The colour of the curve, as the figure draws it. */
  colour: string
  /** The peak of the curve with its unit. */
  cmax: string
  /** The time of the peak with the time unit of the panel. */
  tmax: string
  /** The area under the curve over the window, with its unit. */
  auc: string
  /** The half-life of the terminal phase, empty for a curve without one. */
  thalf: string
}

/**
 * The unit of an area under a curve: the unit of the curve times the time.
 *
 * A curve without a unit gives the time alone, and a panel which delivers its
 * times without a unit gives the unit of the curve alone, so the column states
 * what it has rather than a product of a unit and nothing.
 */
function areaUnit(unit: string | null): string {
  const time = grid.value?.units.x ?? ''
  if (unit === null || unit === '') {
    return time === '' ? '' : time
  }
  return time === '' ? unit : `${unit}·${time}`
}

/** Write a parameter with its unit, empty for a parameter the curve has not. */
function written(value: number | null, unit: string): string {
  if (value === null) {
    return ''
  }
  const number = shortNumber(value, PK_DIGITS)
  return unit === '' ? number : `${number} ${unit}`
}

/**
 * The parameters of every curve the panel draws, for the table under it.
 *
 * They are read off the curve of the position the knobs are at, the one a
 * reader sees, so the table moves with the figure. A curve which no analysis
 * describes - one which stays at zero, one of fewer than two points - leaves
 * no row, and a panel whose curves leave none states no table at all.
 */
const pkRows = computed<PkRow[]>(() => {
  const answer = grid.value
  if (answer === null || stale.value || declaration.value?.panel.pk !== true) {
    return []
  }
  // a line per curve, or per curve and value of a scan, as the figure draws them
  const rows: PkRow[] = []
  for (const one of drawnLines.value) {
    const parameters: PkParameters | null = pkOf(answer.x, one.values)
    if (parameters === null) {
      continue
    }
    const unit = one.unit ?? null
    rows.push({
      id: one.id,
      label: one.label,
      colour: one.colour,
      cmax: written(parameters.cmax, unit ?? ''),
      tmax: written(parameters.tmax, grid.value?.units.x ?? ''),
      auc: written(parameters.auc, areaUnit(unit)),
      thalf: written(parameters.thalf, grid.value?.units.x ?? ''),
    })
  }
  return rows
})

/** Whether the table drawn is the one of the figure the panel holds. */
const pkHeld = computed<boolean>(() => pkRows.value.length === 0 && held.value !== '')

/** The rows of the table drawn: those of the figure, or those of the figure the panel holds. */
const shownPk = computed<PkRow[]>(() => (pkHeld.value ? heldPk.value : pkRows.value))

const footer = computed<string>(() => {
  const answer = grid.value
  // the footer names the run of the figure, and a stale figure is not drawn
  if (answer === null || stale.value) {
    return ''
  }
  const parts = [
    answer.provenance.engine,
    // the hash names the run, as the footer of an app names its model
    `run ${answer.spec_hash.slice(0, HASH_SHOWN)}`,
    `${shortNumber(answer.provenance.seconds, SECOND_DIGITS)} s`,
  ].filter((one) => one !== '' && one !== ' s')
  if (fromStore.value) {
    parts.push('stored')
  }
  return parts.join(FOOTER_SEPARATOR)
})

/** The line of the run a reader sees, which a compact panel leaves to its page. */
const shownFooter = computed<string>(() => (props.compact ? '' : footer.value))

/**
 * Get the parts of a line of the run, which it draws each on one line.
 *
 * @param line the line, its parts joined by `FOOTER_SEPARATOR`
 * @returns its parts
 */
function footerParts(line: string): string[] {
  return line.split(FOOTER_SEPARATOR)
}

/** The line of the run of the variant before a switch, as `shownFooter`. */
const shownHeldFoot = computed<string>(() => (props.compact ? '' : heldFoot.value))

/**
 * Get the index of the grid nearest to a pixel of the x axis, by scanning it.
 *
 * @param xs the x of the figure, the output times of the run
 * @param drawn the layout of the figure
 * @param at the pixel, in the coordinates of the figure
 * @returns the index of the nearest x, `null` for a figure without one
 */
function scanNearest(xs: number[], drawn: PlotGeometry, at: number): number | null {
  let found: number | null = null
  let best = Number.POSITIVE_INFINITY
  for (const [index, value] of xs.entries()) {
    if (!Number.isFinite(value)) {
      continue
    }
    const distance = Math.abs(drawn.xAt(value) - at)
    if (distance < best) {
      best = distance
      found = index
    }
  }
  return found
}

/**
 * Get the index of the grid nearest to a pixel of the x axis.
 *
 * The x of a run is sorted and its axis is linear in the pixels, so the pixel
 * is turned back into an x by the two ends of the grid and the x is found by
 * halving: eleven comparisons on a grid of two thousand points instead of two
 * thousand, on every movement of the pointer. A grid which is not sorted, not
 * finite at its ends or drawn on an axis of no width is scanned instead, so a
 * payload which breaks the assumption is answered by the slow way and never by
 * a wrong index. Ties keep the lower index, as the scan does; a grid which
 * holds one x twice, which the output of a run does not, may answer with the
 * later of the two.
 *
 * @param xs the x of the figure, the output times of the run
 * @param drawn the layout of the figure
 * @param at the pixel, in the coordinates of the figure
 * @returns the index of the nearest x, `null` for a figure without one
 */
function nearestIndex(xs: number[], drawn: PlotGeometry, at: number): number | null {
  const last = xs.length - 1
  const first = xs[0]
  const end = xs[last]
  if (first === undefined || end === undefined || !(end > first)) {
    return scanNearest(xs, drawn, at)
  }
  const p0 = drawn.xAt(first)
  const p1 = drawn.xAt(end)
  if (!Number.isFinite(p0) || !Number.isFinite(p1) || !(p1 > p0)) {
    return scanNearest(xs, drawn, at)
  }
  const wanted = first + ((at - p0) * (end - first)) / (p1 - p0)
  let low = 0
  let high = last
  while (high - low > 1) {
    const middle = (low + high) >> 1
    const value = xs[middle]
    if (value === undefined || !Number.isFinite(value)) {
      return scanNearest(xs, drawn, at)
    }
    if (value <= wanted) {
      low = middle
    } else {
      high = middle
    }
  }
  const below = xs[low]
  const above = xs[high]
  if (below === undefined || above === undefined || above < below) {
    return scanNearest(xs, drawn, at)
  }
  return Math.abs(drawn.xAt(above) - at) < Math.abs(drawn.xAt(below) - at) ? high : low
}

/**
 * Get the colour of a curve for the overlay of the readout.
 *
 * The figure writes the public tokens of the ramp, which the panel declares
 * for the figure alone (`.figure-svg`); the dot on the crosshair and the
 * swatch of the box sit beside the figure, so they read the private tokens the
 * public ones are taken from, which carry what the page set and the colour of
 * its scheme alike.
 *
 * @param colour the colour of the curve in the figure
 * @returns the same colour of the private tokens
 */
function overlayColour(colour: string): string {
  return colour.replaceAll('--sbmlsim-ramp-', '--_ramp-')
}

/**
 * Write a value of the readout with its unit.
 *
 * @param value the value, `undefined` for a curve which has none here
 * @param unit its unit, `null` or empty for values which carry none
 * @returns the value as short text with its unit, `NO_VALUE` for one which is
 *   no finite number, i.e. a point of the grid which did not integrate
 */
function readoutValue(value: number | undefined, unit: string | null): string {
  if (value === undefined || !Number.isFinite(value)) {
    return NO_VALUE
  }
  const shown = shortNumber(value, READOUT_DIGITS)
  return unit === null || unit === '' ? shown : `${shown} ${unit}`
}

/**
 * Write the row which says how many rows the box has no room for.
 *
 * @param more how many rows are not shown
 * @returns the text of that row
 */
function moreText(more: number): string {
  return `+${String(more)} more`
}

/**
 * Get the room the box of the readout needs.
 *
 * @param time the x which is read out, with its unit
 * @param rows the rows of the readout
 * @param more how many rows the box will not show, 0 for a box which shows all
 * @param font the size of its font in pixels, as the page resolved it
 * @returns the pixels of its widest row with its padding and its border, its
 *   labels measured in the font of the panel and its values and its time in
 *   the mono font, each by the measure of the page and by the table of the
 *   renderer where the page has none
 */
function readoutRoom(time: string, rows: ReadoutRow[], more: number, font: number): number {
  const label = measure.value ?? tableMeasure
  const value = monoMeasure.value ?? tableMeasure
  const swatch = READOUT_SWATCH + READOUT_ROW_GAP
  let most = value(time, font)
  for (const one of rows) {
    const text = label(one.label, font) + value(one.value, font)
    most = Math.max(most, swatch + text + READOUT_COLUMN)
  }
  if (more > 0) {
    most = Math.max(most, swatch + label(moreText(more), font))
  }
  return (READOUT_PAD + READOUT_BORDER) * 2 + most
}

/**
 * The readout at the cursor, `null` while the pointer is not over the plot box.
 *
 * It costs no request and no interpolation of its own: the values are the ones
 * of the curves which are drawn, at the index of the grid nearest to the
 * cursor. The box is placed next to the crosshair and never leaves the plot
 * box: it flips to the other side where it would pass the right edge, and it is
 * clamped at the top and at the bottom.
 *
 * A box of a plot box too short for its rows shows the rows it has room for and
 * says how many it does not (`+N more`), as a legend label too long for its
 * column ends in an ellipsis: nothing is cut in half and nothing goes missing
 * without being counted. The markers on the crosshair are drawn for every curve
 * whatever the box shows, so the figure itself never loses a value.
 */
const readout = computed<Readout | null>(() => {
  const at = pointer.value
  const drawn = geometry.value
  const spec = plot.value
  if (at === null || drawn === null || spec === null || props.hover === 'off') {
    return null
  }
  const x0 = at.left + drawn.box.x0 * at.scale
  const x1 = at.left + drawn.box.x1 * at.scale
  const y0 = at.top + drawn.box.y0 * at.scale
  const y1 = at.top + drawn.box.y1 * at.scale
  if (at.x < x0 || at.x > x1 || at.y < y0 || at.y > y1 || !(x1 > x0) || !(y1 > y0)) {
    return null
  }
  const index = nearestIndex(spec.x, drawn, (at.x - at.left) / at.scale)
  const time = index === null ? undefined : spec.x[index]
  if (index === null || time === undefined) {
    return null
  }
  const line = at.left + drawn.xAt(time) * at.scale
  const rows = drawnLines.value.map((one): ReadoutRow => {
    const value = one.values[index]
    const pixel =
      value === undefined || !drawn.drawable(value) ? null : at.top + drawn.yAt(value) * at.scale
    return {
      id: one.id,
      label: one.label,
      colour: overlayColour(one.colour),
      value: readoutValue(value, one.unit ?? null),
      dot: pixel === null || pixel < y0 || pixel > y1 ? null : pixel,
    }
  })
  const shownTime = readoutValue(time, grid.value?.units.x ?? null)
  const row = at.font * READOUT_LINE
  const chrome = (READOUT_PAD + READOUT_BORDER) * 2 + row
  const fits = Math.floor((y1 - y0 - chrome) / row)
  const room = clamp(fits, 0, rows.length)
  const shown = room < rows.length ? rows.slice(0, Math.max(0, room - 1)) : rows
  const more = rows.length - shown.length
  const width = Math.min(
    Math.max(readoutRoom(shownTime, shown, more, at.font), READOUT_MIN),
    Math.max(READOUT_MIN, x1 - x0),
  )
  const wantedHeight = chrome + row * (shown.length + (more > 0 ? 1 : 0))
  const height = Math.min(wantedHeight, y1 - y0)
  const after = line + READOUT_GAP
  const wanted = after + width <= x1 ? after : line - READOUT_GAP - width
  return {
    line,
    lineTop: y0,
    lineHeight: y1 - y0,
    left: clamp(wanted, x0, Math.max(x0, x1 - width)),
    top: clamp(at.y - height / 2, y0, Math.max(y0, y1 - height)),
    width,
    height,
    row,
    time: shownTime,
    rows,
    shown,
    more,
  }
})

/**
 * The numbers of the box of the readout its own style carries.
 *
 * The box is placed by the script and drawn by the stylesheet, and both read
 * these: the style of the box names them as custom properties, so a change of
 * one of the constants moves the measurement and the drawing together.
 */
const readoutStyle = {
  pad: READOUT_PAD,
  border: READOUT_BORDER,
  swatch: READOUT_SWATCH,
  gap: READOUT_ROW_GAP,
}

/**
 * The text a screen reader is given for the point of the readout of the keyboard.
 *
 * It is the readout as words, every curve and not only the rows the box has
 * room for, and it is built from the figure alone, so it is there where
 * nothing could be measured as well.
 */
const cursorText = computed<string>(() => {
  const spec = plot.value
  const index = cursor.value ?? 0
  const time = spec?.x[index]
  if (spec === null || time === undefined) {
    return ''
  }
  const rows = drawnLines.value.map(
    (one) => `${one.label} ${readoutValue(one.values[index], one.unit ?? null)}`,
  )
  return `${readoutValue(time, grid.value?.units.x ?? null)}: ${rows.join(', ')}`
})

/**
 * The summary of the figure a screen reader is given with the readout of the
 * keyboard: per curve its highest value and when, and its value at the end.
 */
const figureSummary = computed<string>(() => {
  const spec = plot.value
  if (spec === null) {
    return ''
  }
  const unit = grid.value?.units.x ?? null
  const lines = drawnLines.value.map((one) => {
    let peak: number | null = null
    for (const [index, value] of one.values.entries()) {
      const best = peak === null ? undefined : one.values[peak]
      if (Number.isFinite(value) && (best === undefined || value > best)) {
        peak = index
      }
    }
    const last = spec.x.length - 1
    const highest =
      peak === null
        ? 'no value'
        : `highest ${readoutValue(one.values[peak], one.unit ?? null)} at ` +
          readoutValue(spec.x[peak], unit)
    return (
      `${one.label}: ${highest}, ${readoutValue(one.values[last], one.unit ?? null)} at ` +
      `${readoutValue(spec.x[last], unit)}.`
    )
  })
  return `${lines.join(' ')} ${KEYBOARD_HINT}`
})

/** The name of the readout of the keyboard, the title of the figure it reads. */
const cursorLabel = computed<string>(() => {
  const spec = plot.value
  return spec === null ? '' : `Values of ${figureTitle(spec)}`
})

/** The markers where the crosshair crosses the curves, none without a readout. */
const dots = computed<Dot[]>(() =>
  (readout.value?.rows ?? []).flatMap((one) =>
    one.dot === null ? [] : [{ id: one.id, colour: one.colour, at: one.dot }],
  ),
)

/**
 * Get the points a grid over a knob runs.
 *
 * @param axis the knob
 * @returns the choices of a choice knob and the declared steps of a range
 *   knob, each bounded by the `grid` limit the endpoint states
 */
function gridPoints(axis: PanelAxis): number {
  const limit = declaration.value?.limits.grid ?? 1
  const wanted = axis.kind === 'choice' ? axis.choices.length : axis.steps
  return Math.round(clamp(Number.isFinite(wanted) ? wanted : 1, 1, Math.max(1, limit)))
}

/**
 * Get the knob a run grids over.
 *
 * @param declared the declaration of the panel
 * @returns the id of its first range knob, else of its first knob of any kind,
 *   `null` for a panel without a knob at all
 */
function firstGridded(declared: PanelDeclaration): string | null {
  const knobs = knobsOf(declared)
  const ranged = knobs.find((one) => one.kind === 'range')
  return (ranged ?? knobs[0])?.id ?? null
}

/**
 * Get whether the y axis of a panel starts logarithmic.
 *
 * The axis is one, so it follows the curves only when every one of them asks
 * for it; the toggle is there for every other case. The host may ask for the
 * axis of a panel whose curves all share one scale (`log`).
 *
 * @param declared the declaration of the panel
 * @returns whether the axis starts logarithmic
 */
function initialLog(declared: PanelDeclaration): boolean {
  return askedLog(declared, props.log === undefined ? undefined : props.log === 'true')
}

/**
 * Get the axis a panel takes when its host asks for one.
 *
 * One axis for curves of two scales cannot be asked for, so only a panel whose curves share one
 * scale follows the host; every other panel keeps the axis its declaration gives it.
 *
 * @param declared the declaration of the panel
 * @param asked the scale the host asks for, `undefined` for none
 * @returns whether the axis is logarithmic
 */
function askedLog(declared: PanelDeclaration, asked: boolean | undefined): boolean {
  const curves = curvesOf(declared)
  const own = curves.length > 0 && curves.every((one) => one.scale === 'log')
  const alike = curves.length > 0 && curves.every((one) => one.scale === curves[0]?.scale)
  return asked !== undefined && alike ? asked : own
}

/**
 * Set the scale of the y axis, as a click on the switch of the panel does, for a host which sets
 * the axis of every panel at once (the page switch of an app). It differs from the attribute
 * `log` in that it also moves a panel whose own switch was flipped since the attribute was set.
 *
 * @param on whether the axis is logarithmic
 */
function setLog(on: boolean): void {
  const declared = declaration.value
  if (declared !== null) {
    logY.value = askedLog(declared, on)
  }
}

/**
 * The draws a request asks for, `0` for a run without a band.
 *
 * The declaration of the panel says what its model carries and what a request
 * which names no number gets; the attribute of the host overrides it and is
 * held to the sample the endpoint has, so a page may ask for fewer draws than
 * the declaration and never for more than exist.
 */
const requestedDraws = computed<number>(() => {
  // a panel whose model carries no uncertainty is `null`, and a scan draws no band
  const declared = declaration.value?.simulation.uncertainty
  if (declared === undefined || declared === null || scanned.value !== null) {
    return 0
  }
  const wanted = props.draws
  if (wanted === undefined || !Number.isFinite(wanted)) {
    return Math.max(0, Math.min(Math.trunc(declared.draws), Math.trunc(declared.max_draws)))
  }
  return Math.max(0, Math.min(Math.trunc(wanted), Math.trunc(declared.max_draws)))
})

/**
 * Get the body of a simulation at the values the knobs have now.
 *
 * @param gridId the knob the run grids over, `null` for a run of one point
 * @returns the values of every other knob and the points of that one
 */
function bodyFor(gridId: string | null): SimulateRequest {
  // built of entries, so every knob id is a property of its own, `__proto__` among them
  const fixed: [string, number][] = []
  const over: [string, number | number[]][] = []
  const scan = scanned.value
  for (const axis of axes.value) {
    if (scan !== null && axis.id === scan.knob) {
      // the grid of a scan is its values, which the service runs as they are given
      over.push([axis.id, [...scan.values]])
      continue
    }
    if (axis.id === gridId) {
      over.push([axis.id, gridPoints(axis)])
      continue
    }
    const value = ownValue(knobValues.value, axis.id)
    fixed.push([axis.id, value === undefined || !Number.isFinite(value) ? axis.default : value])
  }
  return bodyOf(Object.fromEntries(fixed), Object.fromEntries(over))
}

/**
 * Get the body of a simulation of the values and the grid of a run.
 *
 * @param fixed the value of every knob the run does not grid over
 * @param over the points of the knob it grids over
 * @returns the body, with the variant the panel is given
 */
function bodyOf(
  fixed: Record<string, number>,
  over: Record<string, number | number[]>,
): SimulateRequest {
  const draws = requestedDraws.value
  return {
    values: fixed,
    grid: over,
    ...(props.variant === '' ? {} : { variant: props.variant }),
    ...(draws > 0 ? { draws } : {}),
  }
}

/**
 * Tell the page that something failed.
 *
 * @param kind what failed, a short machine string
 * @param reason the reason the endpoint gave, `null` for none
 */
function announce(kind: FailureKind, reason: string | null): void {
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-error', {
      detail: failureDetail(kind, reason),
      bubbles: true,
      composed: true,
    }),
  )
}

/**
 * Draw the stored answer of the `fallback` while nothing else is drawn.
 *
 * This is the one place a stored answer becomes the figure, so it is also the
 * one place which says what state that figure is read at: the values the panel
 * declares (`drawnValues`), since the payload of a stored answer carries the
 * provenance of its run and no knob values.
 *
 * @param answer the stored answer
 */
function drawStored(answer: SimulateResponse): void {
  if (grid.value !== null) {
    return
  }
  grid.value = answer
  drawnValues.value = null
  drawnScan.value = null
  held.value = ''
  fromStore.value = true
}

/**
 * Resolve a failure into the state a reader sees.
 *
 * @param error the error which was caught anywhere in the element
 */
function fail(error: unknown): void {
  const kind = failureKind(error)
  if (kind === 'aborted') {
    return
  }
  failure.value = kind
  failedReason.value = failureReason(error)
  held.value = ''
  heldFoot.value = ''
  heldDeclaration.value = null
  const keep = stored.value
  if (keep !== null) {
    drawStored(keep)
  }
  announce(kind, failedReason.value)
}

/**
 * Run a request once more where that can help.
 *
 * @param run the request
 * @returns its answer
 * @throws PanelRequestError of the last try
 */
async function attempt<T>(run: () => Promise<T>): Promise<T> {
  let last: unknown
  for (let index = 0; index < ATTEMPTS; index += 1) {
    try {
      return await run()
    } catch (error) {
      last = error
      if (!RETRIED.has(failureKind(error))) {
        break
      }
    }
  }
  throw last instanceof Error ? last : new PanelRequestError('internal', last)
}

/** Stop the request in flight and the one which is scheduled. */
function stopWork(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  flight?.abort()
  flight = null
}

/**
 * Run a simulation and draw its answer.
 *
 * @param gridId the knob the run grids over, `null` for a run of one point
 */
async function simulate(asked: string | null): Promise<void> {
  const talking = client
  if (talking === null) {
    return
  }
  const gridId = gridOf(asked)
  if (frozen.value) {
    // a run asked for while the panel is frozen - the first one of a
    // declaration which arrived after a freeze - is the one `activate()` runs
    owed = gridId
    return
  }
  stopWork()
  const controller = new AbortController()
  flight = controller
  const own = (sequence += 1)
  gridded.value = gridId
  pending.value = true
  // the state of the run, taken once for the request and for the answer
  // alike: the body is built here and not in the closure below, which is
  // called again for a second attempt and would otherwise send the state of
  // whatever the controls hold by then, and the answer is drawn at the state
  // it was run at however the controls moved while it was in flight
  const sent = { ...knobValues.value }
  const sentScan = scanned.value
  const body = bodyFor(gridId)
  try {
    const answer = await attempt(() =>
      talking.simulate(props.model, props.panel, body, controller.signal),
    )
    if (own !== sequence) {
      return
    }
    // a declaration whose value axis holds its study data draws its first
    // figure once the data has arrived or failed to (`framing`), whichever run
    // answers first, so the axis is laid out once over both
    await framing
    if (own !== sequence) {
      return
    }
    grid.value = answer
    drawnValues.value = sent
    drawnScan.value =
      sentScan !== null && answer.dims.some((dim) => dim.id === sentScan.knob) ? sentScan : null
    fromStore.value = false
    failure.value = null
    failedReason.value = null
    dropped.value = false
    held.value = ''
    heldFoot.value = ''
    host?.dispatchEvent(
      new CustomEvent('sbmlsim-result', {
        detail: {
          panel: props.panel,
          provenance: answer.provenance,
          draws: body.draws ?? 0,
          // the most a run of the panel may ask for, the sample of its endpoint (`0` for a
          // model without uncertainty), which the draws control of an app is bounded by
          max_draws: Math.max(
            0,
            Math.trunc(declaration.value?.simulation.uncertainty?.max_draws ?? 0),
          ),
          spec_hash: answer.spec_hash,
          values: sent,
        },
        bubbles: true,
        composed: true,
      }),
    )
  } catch (error) {
    if (own === sequence) {
      fail(error)
    }
  } finally {
    if (own === sequence) {
      pending.value = false
      flight = null
    }
  }
}

/**
 * Schedule a simulation of a released knob.
 *
 * A scheduled simulation which is superseded is cancelled and not raced, so a
 * reader who moves three knobs in a row pays one run and not three.
 *
 * @param gridId the knob the run grids over
 */
function schedule(gridId: string | null): void {
  if (timer !== null) {
    clearTimeout(timer)
  }
  gridded.value = gridOf(gridId)
  timer = setTimeout(() => {
    timer = null
    void simulate(gridId)
  }, DEBOUNCE)
}

/**
 * Read the study data of the panel, once for the life of the element.
 *
 * Its failure is not shown and not announced: the curves are what a reader
 * asked for, the overlay is a help on top of them, and a panel which cannot
 * draw it is a panel which draws its curves.
 *
 * It is one request per declaration, which no movement of a knob supersedes,
 * so a run does not stop it; a freeze, a start for another variant, model or
 * panel and the removal of the element do (`stopData`), so a request the
 * service sheds is not sent again behind them, and a freeze owes the read to
 * the next `activate()` (`dataOwed`).
 *
 * @param declared the declaration of the panel
 * @returns when the data arrived or failed to
 */
async function loadData(declared: PanelDeclaration): Promise<void> {
  const talking = client
  if (talking === null || props.data === 'off' || dataOf(declared).length === 0) {
    return
  }
  const own = generation
  const controller = new AbortController()
  dataFlight = controller
  try {
    const series = await attempt(() =>
      talking.data(props.model, props.panel, controller.signal, props.variant),
    )
    // the data of a declaration the panel no longer draws is no data of its figure
    if (own === generation) {
      study.value = series
    }
  } catch {
    // a panel whose study data cannot be read is a panel of its curves alone
  } finally {
    if (dataFlight === controller) {
      dataFlight = null
    }
  }
}

/**
 * Stop the read of the study data in flight.
 *
 * @returns whether a read was stopped
 */
function stopData(): boolean {
  const stopped = dataFlight !== null
  dataFlight?.abort()
  dataFlight = null
  return stopped
}

/**
 * Get whether the study data a declaration states can move the value axis of its figure.
 *
 * The value axis holds the study data the panel may draw (`frame`) unless the
 * declaration fixes both of its ends, on a logarithmic axis two positive ones.
 * The first figure of a declaration whose axis the data can move waits for the
 * data (`framing`), so the figure is laid out once and does not jump when the
 * data arrives after the run; a panel whose axis is fixed, or which reads no
 * data, draws its curves as soon as they run.
 *
 * @param declared the declaration of the panel
 * @returns whether its first figure waits for its study data
 */
function framedBy(declared: PanelDeclaration): boolean {
  if (props.data === 'off' || dataOf(declared).length === 0) {
    return false
  }
  const texts = declared.panel
  const low = texts.y_min
  const high = texts.y_max
  const fixed =
    typeof low === 'number' &&
    Number.isFinite(low) &&
    typeof high === 'number' &&
    Number.isFinite(high) &&
    (!initialLog(declared) || low > 0)
  return !fixed
}

/**
 * Read the declaration of the panel and run its first simulation.
 *
 * @returns when the first figure was drawn or the failure was resolved
 */
async function load(kept: Record<string, number> = {}): Promise<void> {
  const talking = client
  if (talking === null) {
    return
  }
  const own = generation
  const read = (reading += 1)
  try {
    const controller = new AbortController()
    flight = controller
    const declared = await attempt(() =>
      talking.panel(props.model, props.panel, controller.signal, props.variant),
    )
    if (own !== generation || read !== reading) {
      return
    }
    flight = null
    declaration.value = declared
    heldDeclaration.value = null
    knobValues.value = withHost(knobsOf(declared), (one) => {
      const value = ownValue(kept, one.id)
      return value !== undefined && validValue(one, value) ? snapValue(one, value) : one.default
    })
    logY.value = initialLog(declared)
    const data = loadData(declared)
    framing = framedBy(declared) ? data : Promise.resolve()
    await Promise.all([simulate(firstGridded(declared)), data])
  } catch (error) {
    fail(error)
  }
}

/**
 * Read the stored answer of the `fallback` and draw it while nothing else is.
 *
 * Its failure is not shown: a stored answer is a convenience of the page, and
 * a panel whose endpoint answers never needed it.
 *
 * @returns when the stored answer arrived or failed to
 */
async function loadStored(): Promise<void> {
  const talking = client
  if (talking === null || props.fallback === '') {
    return
  }
  const own = generation
  try {
    const answer = await talking.stored(props.fallback)
    if (own !== generation) {
      return
    }
    stored.value = answer
    drawStored(answer)
  } catch {
    // a page without a usable fallback is a page which shows the live answer
  }
}

/**
 * Measure the element.
 *
 * @param width the width an observer reported, `null` to read it off the element
 */
function setWidth(width: number | null): void {
  const found = width ?? root.value?.clientWidth ?? 0
  measured.value = Number.isFinite(found) && found > 0 ? found : 0
}

/** Read the width of the element off the element itself. */
function remeasure(): void {
  setWidth(null)
}

/**
 * Start following the width of the element.
 *
 * `ResizeObserver` is absent in some test environments and in old hosts, where
 * the element follows the window instead and never throws.
 */
function observe(): void {
  remeasure()
  if (observer !== null || listening) {
    return
  }
  const box = root.value
  if ('ResizeObserver' in globalThis) {
    observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      setWidth(typeof width === 'number' && width > 0 ? width : null)
    })
    if (box !== null) {
      observer.observe(box)
    }
    return
  }
  window.addEventListener('resize', remeasure)
  listening = true
}

/** Stop following the width of the element. */
function unobserve(): void {
  observer?.disconnect()
  observer = null
  if (listening) {
    window.removeEventListener('resize', remeasure)
  }
  listening = false
}

/**
 * Take the movement of a knob: interpolate and redraw, never fetch.
 *
 * @param axis the knob
 * @param value the value its control was moved to
 */
function onInput(axis: PanelAxis, value: number): void {
  knobValues.value = { ...knobValues.value, [axis.id]: value }
}

/**
 * Take the release of a knob: schedule a simulation unless the grid covers it.
 *
 * @param axis the knob
 * @param value the value its control was released at
 */
function onChange(axis: PanelAxis, value: number): void {
  knobValues.value = { ...knobValues.value, [axis.id]: value }
  if (frozen.value || !runsFor(axis.id)) {
    return
  }
  schedule(axis.id)
}

/**
 * Get whether a release of a knob runs a simulation.
 *
 * A knob the drawn grid covers is read out of it, unless the run before
 * failed: the answer which is drawn is then of another state of the other
 * knobs than the one the controls show, and only a run can draw that state.
 *
 * @param id the id of the knob
 * @returns whether a run is scheduled for it
 */
function runsFor(id: string): boolean {
  return failure.value !== null || id !== gridded.value
}

/**
 * Get the value of every knob the panel declares at the values of its host.
 *
 * A knob the host owns takes the value of the host and every other knob the
 * value it is given, which is its default when the panel starts or is reset
 * and the value its control holds when the host lets a knob go again.
 *
 * @param knobs the knobs of the declaration
 * @param own the value of every knob which is no knob of the host
 * @returns the value of every knob by its id
 */
function withHost(knobs: PanelAxis[], own: (axis: PanelAxis) => number): Record<string, number> {
  const given = ownedValues.value
  // a value of the host which is a number of the knob to the last bits is sent as that number
  return Object.fromEntries(
    knobs.map((one) => {
      const value = ownValue(given, one.id)
      return [one.id, value === undefined ? own(one) : snapValue(one, value)]
    }),
  )
}

/**
 * Take a change of the knobs the host owns as a release of each of them.
 *
 * A knob which the host moved is a knob a reader moved somewhere else on the
 * page, so it is taken as the release of the panel's own control would be
 * (`runsFor`): a knob the drawn grid covers is read out of it and costs
 * nothing, and any other knob which moved schedules one run, which grids over
 * it, so its next movement costs nothing either; after a failed run every move
 * runs again. Several knobs which moved at once are one run. A host which
 * writes its values on every movement of a slider pays one run for the first
 * movement of a knob no grid covers and none after it.
 *
 * A knob the host owned and owns no more, because the attribute no longer
 * names it or cannot be read, is the panel's own again and goes back to its
 * declared default, which is the knob of a panel which was never given it.
 *
 * @param given the value of every knob the host owns, by its id
 * @param before the value of every knob the host owned before
 */
function takeHostValues(given: Record<string, number>, before: Record<string, number>): void {
  const declared = declaration.value
  if (declared === null) {
    return
  }
  let changed = false
  let moved: string | null = null
  const next = { ...knobValues.value }
  for (const axis of knobsOf(declared)) {
    const owned = Object.hasOwn(given, axis.id)
    const released = !owned && Object.hasOwn(before, axis.id)
    const hosted = owned ? given[axis.id] : undefined
    const value =
      hosted !== undefined ? snapValue(axis, hosted) : released ? axis.default : undefined
    if (value === undefined || value === next[axis.id]) {
      continue
    }
    Object.defineProperty(next, axis.id, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    })
    changed = true
    if (runsFor(axis.id)) {
      moved = axis.id
    }
  }
  if (changed) {
    knobValues.value = next
  }
  if (moved !== null) {
    if (frozen.value) {
      owed = moved
    } else {
      schedule(moved)
    }
  }
}

/**
 * Read the size of the font the readout is drawn in, in pixels.
 *
 * The box of the readout is placed in script and drawn by the stylesheet, and
 * both read the same size: the one the page resolved for the box the figure
 * sits in, which carries the small font of the design. An environment which
 * computes no style, e.g. the one the tests run in, gives the size of the
 * design.
 *
 * @param box the element the figure and the overlay sit in
 * @returns the size in pixels, the one of the design where none can be read
 */
function fontSizeOf(box: HTMLElement): number {
  const size = Number.parseFloat(globalThis.getComputedStyle(box).fontSize)
  return Number.isFinite(size) && size > 0 ? size : READOUT_FONT
}

/**
 * Read where a pointer is, in the pixels of the box the overlay is drawn in.
 *
 * Nothing here assumes that there is a pointer, that it carries coordinates or
 * that anything was measured: a device which only taps, an event without
 * coordinates and an environment which measures no box all give `null`, which
 * is a figure without a readout and never an exception.
 *
 * @param event the pointer event
 * @returns where the pointer is, `null` where that cannot be told
 */
function pointerState(event: Event): PointerState | null {
  // the guards below are what makes this cast safe, and `instanceof PointerEvent` is not an
  // option: a page and a test may send a plain `Event` which carries the coordinates all the same
  const { clientX, clientY } = event as Partial<PointerEvent>
  const drawn = geometry.value
  const box = plotted.value
  const figure = box?.querySelector('svg') ?? null
  if (typeof clientX !== 'number' || typeof clientY !== 'number' || !Number.isFinite(clientX)) {
    return null
  }
  if (!Number.isFinite(clientY) || drawn === null || box === null || figure === null) {
    return null
  }
  const inner = figure.getBoundingClientRect()
  const outer = box.getBoundingClientRect()
  if (!(inner.width > 0) || !(drawn.width > 0)) {
    return null
  }
  const local = pixelsOf(box, outer)
  return {
    x: (clientX - outer.left) / local,
    y: (clientY - outer.top) / local,
    left: (inner.left - outer.left) / local,
    top: (inner.top - outer.top) / local,
    scale: inner.width / local / drawn.width,
    font: fontSizeOf(box),
  }
}

/**
 * Get the pixels of the screen per pixel of the box the overlay is drawn in.
 *
 * The overlay is placed in the pixels of its box, and a page may scale that
 * box: a deck of reveal.js scales its slides to the window. What is measured
 * on the screen is turned into the pixels of the box with this, so the
 * crosshair sits on the point it reads out on a scaled slide as well.
 *
 * @param box the box of the overlay
 * @param outer its rectangle on the screen
 * @returns the ratio, 1 where the box has no size of its own (no layout)
 */
function pixelsOf(box: HTMLElement, outer: DOMRect): number {
  const ratio = outer.width / box.offsetWidth
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

/**
 * Take the movement of a pointer over the figure.
 *
 * @param event the `pointermove` event
 */
function onPointerMove(event: Event): void {
  pointer.value = props.hover === 'off' ? null : pointerState(event)
}

/** Take the pointer off the figure, which takes the readout with it. */
function onPointerLeave(): void {
  pointer.value = cursor.value === null ? null : cursorState(cursor.value)
}

/**
 * Get where the readout of the keyboard is, as a pointer at its point would be.
 *
 * @param index the index of the x it is at
 * @returns the state of a pointer on the crosshair of that x, in the middle of
 *   the plot box, `null` where nothing could be measured
 */
function cursorState(index: number): PointerState | null {
  const drawn = geometry.value
  const box = plotted.value
  const figure = box?.querySelector('svg') ?? null
  const time = plot.value?.x[index]
  if (drawn === null || box === null || figure === null || time === undefined) {
    return null
  }
  const inner = figure.getBoundingClientRect()
  const outer = box.getBoundingClientRect()
  if (!(inner.width > 0) || !(drawn.width > 0)) {
    return null
  }
  const local = pixelsOf(box, outer)
  const scale = inner.width / local / drawn.width
  const left = (inner.left - outer.left) / local
  const top = (inner.top - outer.top) / local
  return {
    x: left + drawn.xAt(time) * scale,
    y: top + ((drawn.box.y0 + drawn.box.y1) / 2) * scale,
    left,
    top,
    scale,
    font: fontSizeOf(box),
  }
}

/**
 * Move the readout of the keyboard to a point of the grid.
 *
 * @param index the index of the x, which is kept on the grid
 */
function moveCursor(index: number): void {
  const count = plot.value?.x.length ?? 0
  if (count === 0) {
    return
  }
  cursor.value = clamp(Math.round(index), 0, count - 1)
  pointer.value = props.hover === 'off' ? null : cursorState(cursor.value)
}

/**
 * Take a key on the figure: the arrow keys move its readout along the x of the grid.
 *
 * A key the readout acts on stops at the figure, so a deck does not turn the
 * slide under a reader who reads the values; every other key reaches the host.
 *
 * @param event the `keydown` event
 */
function onFigureKey(event: KeyboardEvent): void {
  const count = plot.value?.x.length ?? 0
  const at = cursor.value ?? 0
  const page = Math.max(1, Math.round(count / 10))
  const moves: Record<string, number> = {
    ArrowRight: at + 1,
    ArrowUp: at + 1,
    ArrowLeft: at - 1,
    ArrowDown: at - 1,
    PageUp: at + page,
    PageDown: at - page,
    Home: 0,
    End: count - 1,
  }
  const next = moves[event.key]
  if (next === undefined || count === 0) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  moveCursor(next)
}

/** Show the readout of the keyboard where it was, at the first point the first time. */
function onFigureFocus(): void {
  moveCursor(cursor.value ?? 0)
}

/** Take the readout of the keyboard off the figure with its focus. */
function onFigureBlur(): void {
  cursor.value = null
  pointer.value = null
}

/**
 * Take the toggle of the scale of the y axis, which is drawn and never run.
 *
 * @param event the `change` event of the toggle
 */
function onLog(event: Event): void {
  const target = event.target
  if (target instanceof HTMLInputElement) {
    logY.value = target.checked
  }
}

/**
 * Start the panel: read its declaration, its stored answer and its first grid.
 *
 * A second call lifts a freeze, starts following the width again and does
 * what the freeze dropped (`owed`), so a deck which mounts a slide lazily calls
 * it whenever the slide is shown, and one which passes over a slide while the
 * panel reads its declaration, its data or its first run finds it drawn when
 * it comes back.
 *
 * @returns when the first figure was drawn or the failure was resolved; it
 *   never rejects
 */
async function activate(): Promise<void> {
  frozen.value = false
  const due = owed
  owed = undefined
  if (started) {
    await nextTick()
    observe()
    const declared = declaration.value
    let data: Promise<void> = Promise.resolve()
    if (dataOwed && declared !== null) {
      // the data a freeze stopped is read again, and a first figure the data
      // holds the axis of waits for it as it did before the freeze
      dataOwed = false
      data = loadData(declared)
      framing = framedBy(declared) ? data : Promise.resolve()
    }
    await Promise.all([due === undefined ? Promise.resolve() : resume(due), data])
    return
  }
  started = true
  active.value = true
  client = new PanelClient(props.endpoint, props.timeout)
  await nextTick()
  observe()
  // the knobs of a switch of the variant which a frozen panel took keep the
  // values they show, as the switch of a live panel keeps them (`restart`)
  await Promise.all([loadStored(), load({ ...knobValues.value })])
}

/**
 * Do again what a freeze dropped (`owed`).
 *
 * A declaration which was not read is read, which runs the first simulation of
 * it; the run of a panel whose declaration is in is run. A stopped request is
 * no failure, so nothing a freeze did leaves the panel in a state no reader can
 * get it out of.
 *
 * @param gridId the knob the dropped run grids over
 * @returns when the figure was drawn or the failure was resolved
 */
async function resume(gridId: string | null): Promise<void> {
  const declared = declaration.value
  if (declared === null) {
    await load({ ...knobValues.value })
    return
  }
  await simulate(gridId)
}

/**
 * Start the panel again for other attributes of what it runs.
 *
 * The endpoint, the model, the panel and the variant are what a declaration, a
 * run and the study data are of, so an answer of the ones before is no figure
 * of these: everything read of them is dropped and read again, and a read of
 * the start before which arrives late is dropped as well (`generation`). The
 * declaration of a panel may differ by the variant - its titles, its knobs, its
 * study data, its derived values - so a switch of the variant reads it again
 * like a switch of the panel does, and no figure is ever drawn with the
 * declaration of one variant and the data or the knobs of another. Such a
 * switch keeps the value of every knob of the panel's own which the new
 * declaration declares and takes, and says, should its first run fail, that
 * the figure of the settings shown cannot be drawn (`dropped`); the stored
 * answer of the `fallback`, which is of the declared variant, is read again
 * only for that variant. A panel which was not started yet reads them when it
 * is; a frozen panel reads them when it is activated again.
 *
 * @param variant whether it is a switch of the variant alone
 */
function restart(variant = false): void {
  if (!started) {
    return
  }
  const kept = variant ? { ...knobValues.value } : {}
  const current = svg.value !== '' && !stale.value && !fromStore.value
  const shown = current ? svg.value : held.value
  held.value = variant ? shown : ''
  heldFoot.value = variant ? (current ? footer.value : heldFoot.value) : ''
  heldPk.value = variant ? (current ? pkRows.value : heldPk.value) : []
  heldDeclaration.value = variant ? (declaration.value ?? heldDeclaration.value) : null
  dropped.value = variant && (dropped.value || (grid.value !== null && !fromStore.value))
  stopWork()
  stopData()
  dataOwed = false
  sequence += 1
  generation += 1
  pending.value = false
  declaration.value = null
  grid.value = null
  stored.value = null
  study.value = null
  // the controls of a switch of the variant keep the values they show until the
  // declaration of the new one arrives, which keeps the ones it takes
  knobValues.value = kept
  drawnValues.value = {}
  fromStore.value = false
  failure.value = null
  failedReason.value = null
  gridded.value = null
  pointer.value = null
  if (frozen.value) {
    // `activate()` starts the panel from scratch, which owes it nothing else
    started = false
    owed = undefined
    return
  }
  client = new PanelClient(props.endpoint, props.timeout)
  void Promise.all([variant && props.variant !== '' ? Promise.resolve() : loadStored(), load(kept)])
}

/**
 * Stop every pending request and freeze the knobs.
 *
 * What is drawn stays drawn; `activate()` lifts the freeze.
 */
function freeze(): void {
  if (started && (flight !== null || timer !== null)) {
    owed = gridded.value
  }
  if (stopData()) {
    dataOwed = true
  }
  stopWork()
  sequence += 1
  pending.value = false
  frozen.value = true
  pointer.value = null
  unobserve()
}

/**
 * Put every knob back to the value its declaration states.
 *
 * A knob the host owns (`values`) is no knob of the panel's to put back and
 * keeps the value of the host. The scale of the y axis goes back to the one
 * the curves declare as well. A
 * simulation is only run when the grid is no longer the one the panel started
 * with, since every other case is read out of the grid which is already here.
 */
function reset(): void {
  const declared = declaration.value
  if (declared === null) {
    return
  }
  knobValues.value = withHost(knobsOf(declared), (one) => one.default)
  logY.value = initialLog(declared)
  const first = firstGridded(declared)
  if (failure.value !== null || first !== gridded.value) {
    if (frozen.value) {
      owed = first
    } else {
      schedule(first)
    }
  }
}

watch(drawFailed, (failed) => {
  if (failed) {
    fail(new PanelRequestError('internal'))
  }
})

/*
 * A panel which was started with `data="off"` made no request for its study
 * data. A page which switches the attribute on afterwards asks for the same
 * thing a page which carried it from the start asks for, so it gets the one
 * request of the element here, and a panel whose data already arrived keeps it.
 */
watch(
  () => props.data,
  (wanted) => {
    const declared = declaration.value
    if (wanted !== 'off' && declared !== null && study.value === null) {
      void loadData(declared)
    }
  },
)

/*
 * The knobs of the host move as the host writes them. A text which says the
 * same values again, and a text which says none, moves nothing, so a host which
 * writes the attribute of every panel whenever one of its knobs moves costs a
 * panel which does not declare that knob nothing.
 */
watch(ownedValues, (given, before) => {
  takeHostValues(given, before)
})

/*
 * An attribute `values` which cannot be read is said once per text, on the
 * console, as a series the figure leaves out is: it is a mistake of the page
 * which wrote it and no failure of the panel, which is drawn as it is without
 * the attribute, so it is no `sbmlsim-error` and no line of the panel.
 */
watch(
  hosted,
  (read) => {
    if (read.kind === 'malformed') {
      console.warn(
        `sbmlsim-panel ${props.panel}: the attribute "values" ${read.reason}, so it is ` +
          'ignored; it is a JSON object of knob id to number.',
      )
    }
  },
  { immediate: true },
)

watch(
  () => props.log,
  () => {
    if (declaration.value !== null) {
      logY.value = initialLog(declaration.value)
    }
  },
)

/*
 * A scan which is switched on, off or to other values is another run: the grid of a scan is its
 * values, and the grid of a panel without one is its first knob again, as when it started. A
 * frozen panel owes it as it owes a movement of a knob, and a panel which has not read its
 * declaration runs the scan of the attribute with its first run.
 */
watch(scanKey, () => {
  const declared = declaration.value
  if (declared === null) {
    return
  }
  const next = gridOf(firstGridded(declared))
  if (frozen.value) {
    owed = next
    return
  }
  schedule(next)
})

/*
 * An attribute `scan` which cannot be read is said once per text, on the console, as one of
 * `values` is, and the panel draws as without it.
 */
watch(
  scanRead,
  (read) => {
    if (read.kind === 'malformed') {
      console.warn(
        `sbmlsim-panel ${props.panel}: the attribute "scan" ${read.reason}, so it is ` +
          'ignored; it is a JSON object of a knob id and its values.',
      )
    }
  },
  { immediate: true },
)

/*
 * The draws a request asks for are part of what a run answers, so a page which
 * moves them runs the panel again: the band of a figure is the draws of the
 * number the page states now and never the ones of a number before it, and a
 * page which turns them off is a figure without a band. The declaration and the
 * study data are untouched, so it is a run and no restart, and a frozen panel
 * owes it as it owes a movement of a knob.
 *
 * A declaration which arrives brings the draws of its own along, which its
 * first run already asks for (`load`), so it is no movement of the draws: a
 * run of it here would supersede that first run and ask for the same answer
 * twice.
 */
watch([requestedDraws, declaration], ([, declared], [, before]) => {
  if (declared === null || declared !== before) {
    return
  }
  if (frozen.value) {
    owed = gridded.value
    return
  }
  schedule(gridded.value)
})

watch(
  () => [props.endpoint, props.model, props.panel],
  () => {
    restart()
  },
)

/*
 * The declaration of a panel may differ by the variant, so another variant
 * starts the panel again: its declaration and its study data are read for
 * that variant and its first run is of them (`restart`).
 */
watch(
  () => props.variant,
  () => {
    restart(true)
  },
)

onMounted(() => {
  if (props.auto) {
    void activate()
  }
})

onBeforeUnmount(() => {
  stopWork()
  stopData()
  unobserve()
  phoneQuery?.removeEventListener('change', onPhoneChange)
})

/**
 * The answer of the last simulation of this panel, a copy, or `null`.
 *
 * A readout which computes something of its own from the curves a panel drew - a table of
 * parameters, a ratio, a sum - reads it here rather than simulating the same run again: the
 * `panel` and the `values` of the `sbmlsim-result` event say which run answered and at which
 * state of the controls, and this is that run. It is a copy, so what a reader does with it
 * cannot reach what the panel draws, and it is `null` before the first answer, for a failure
 * and for the stored fallback of a declaration, which is no simulation.
 */
function result(): SimulateResponse | null {
  return grid.value === null ? null : structuredClone(toRaw(grid.value))
}

/**
 * The figure this panel draws, or `null` while it draws nothing.
 *
 * The grid of the last run read at the position of the controls (`interpolate`), which is the
 * figure itself: a readout which computes something of its own from the curves a panel drew
 * takes them here, and gets the one curve per id the reader sees rather than the rows of a grid
 * to pick from. `bands` carries the band of every curve which has one, read at that same
 * position, so a readout states the same range the figure shades. `sbmlsim-shown` says when it
 * changed, after a run and after a movement of a knob the grid covers, and `result()` is the
 * run behind it.
 */
function drawn(): DrawnFigure | null {
  const answer = grid.value
  if (answer === null) {
    return null
  }
  return {
    x: [...answer.x],
    curves: interpolate(answer, knobValues.value),
    bands: interpolateBands(answer, knobValues.value),
    predictions: interpolatePredictions(answer, knobValues.value),
    values: { ...knobValues.value },
    units: { ...answer.units },
    provenance: structuredClone(toRaw(answer.provenance)),
    spec_hash: answer.spec_hash,
  }
}

/*
 * Announce what the panel draws, whenever it changes: the answer of a run, the movement of a
 * knob the drawn grid covers, which fetches nothing, and the stored fallback of a declaration.
 * It is `post` so a listener which reads `drawn()` reads the state the figure was drawn at, and
 * it says no more than which panel and at which position, since a listener which wants the
 * curves asks for them.
 */
watch(
  [grid, knobValues],
  () => {
    if (grid.value === null) {
      return
    }
    host?.dispatchEvent(
      new CustomEvent('sbmlsim-shown', {
        detail: { panel: props.panel, values: { ...knobValues.value } },
        bubbles: true,
        composed: true,
      }),
    )
  },
  { flush: 'post' },
)

/*
 * Announce the scale of the y axis whenever it is set, so a host which draws a switch of every
 * panel (the shell of an app) shows the state the panels are in: the declared scale, a flip of
 * the own switch of the panel, the scale a host asked for.
 */
watch(
  [logY, declaration],
  () => {
    if (declaration.value === null) {
      return
    }
    host?.dispatchEvent(
      new CustomEvent('sbmlsim-scale', {
        detail: { panel: props.panel, log: logY.value },
        bubbles: true,
        composed: true,
      }),
    )
  },
  { flush: 'post' },
)

/*
 * Announce whether `reset()` would change something a reader sees, and whether the panel draws
 * what its declaration states, whenever either changes and when a declaration is read, so a host
 * which draws a reset of every panel (the shell of an app) draws it as one with nothing to do
 * exactly where there is nothing to put back.
 */
watch(
  [resettable, pristine, declaration],
  () => {
    if (declaration.value === null) {
      return
    }
    host?.dispatchEvent(
      new CustomEvent('sbmlsim-resettable', {
        detail: { panel: props.panel, resettable: resettable.value, pristine: pristine.value },
        bubbles: true,
        composed: true,
      }),
    )
  },
  { flush: 'post' },
)

/**
 * Keep the curves as they are drawn now, to read the ones which come against them.
 *
 * The run is kept with the output times it was drawn over, so a figure of other times, which is
 * a variant switched under it, does not draw it. A panel which has drawn nothing keeps nothing
 * and says so, which is how a page learns that there was no run to freeze.
 *
 * @param id the id of the run, which the page gives every panel it freezes at once
 * @param rank its place in the order of the runs of the page, from 1, which picks its dash
 * @param label its entry in the legend, the state of the knobs the page read
 * @returns whether a run was kept, never for a panel which draws a scan
 */
function keep(id: number, rank: number, label: string): boolean {
  const spec = plot.value
  // a scan is a family of lines and no run to read another against, so it is not kept
  if (spec === null || spec.series.length === 0 || spec.scan !== undefined) {
    return false
  }
  const values: Record<string, number[]> = {}
  for (const one of spec.series) {
    values[one.id] = [...one.values]
  }
  keptRuns.value = [
    ...keptRuns.value.filter((run) => run.id !== id),
    { id, rank, label, x: [...spec.x], values },
  ]
  return true
}

/**
 * Drop one run a reader froze.
 *
 * @param id the id of the run, which `keep` was given
 */
function drop(id: number): void {
  keptRuns.value = keptRuns.value.filter((run) => run.id !== id)
}

/** Drop every run a reader froze, which a page does when it leaves or switches its variant. */
function clearKept(): void {
  keptRuns.value = []
}

defineExpose({ activate, freeze, reset, result, drawn, setLog, keep, drop, clearKept })
</script>

<template>
  <div
    v-if="active"
    ref="root"
    part="panel"
    class="panel"
    :class="[`layout-${drawnLayout}`, { frozen: frozen, compact: props.compact }]"
  >
    <header v-if="title !== '' || subtitle !== ''" class="head">
      <component :is="headingTag" v-if="title !== ''" :id="TITLE_ID" class="title">{{
        title
      }}</component>
      <p v-if="subtitle !== ''" class="subtitle">{{ subtitle }}</p>
    </header>
    <div class="body">
      <div
        v-if="!props.compact || drawnAxes.length > 0"
        class="controls"
        :class="{ 'control-row': drawnLayout !== 'sidebar' }"
        role="group"
        :aria-labelledby="title !== '' ? TITLE_ID : undefined"
        :aria-label="title !== '' ? undefined : 'Simulation settings'"
        @keydown="keepControlKeys($event)"
      >
        <KnobControl
          v-for="axis of drawnAxes"
          :key="axis.id"
          :gutter="iconGutter(drawnAxes.map((one) => one.icon))"
          :axis="axis"
          :value="ownValue(knobValues, axis.id) ?? axis.default"
          :disabled="frozen || declaration === null"
          @input="onInput(axis, $event)"
          @change="onChange(axis, $event)"
        />
        <!-- disabled with the knobs while no declaration is read, the first one or
             the one of a variant a reader switched to: a toggle made then would be
             undone by the declaration, which sets the axis it declares -->
        <div v-if="!props.compact" class="options">
          <div class="control-line">
            <label class="toggle">
              <input
                type="checkbox"
                name="logarithmic"
                :checked="logY"
                :disabled="frozen || declaration === null"
                @change="onLog($event)"
              />
              <span>logarithmic y</span>
            </label>
            <ResetButton
              :disabled="frozen || declaration === null"
              :idle="!resettable"
              @reset="reset()"
            />
          </div>
        </div>
      </div>
      <div
        part="figure"
        class="figure"
        :class="{ 'with-pk': shownPk.length > 0 }"
        :style="{ minHeight: `${drawnHeight}px` }"
        :aria-busy="pending ? 'true' : 'false'"
      >
        <!-- the figure is the readout of the keyboard as well: a slider over the
             x of the grid, whose value is the readout as words, so a reader
             without a pointer reads every value of every curve -->
        <div
          v-if="svg !== '' && !stale"
          ref="plotted"
          class="plot"
          role="slider"
          tabindex="0"
          aria-orientation="horizontal"
          :aria-label="cursorLabel"
          :aria-describedby="SUMMARY_ID"
          aria-valuemin="0"
          :aria-valuemax="Math.max(0, (plot?.x.length ?? 1) - 1)"
          :aria-valuenow="cursor ?? 0"
          :aria-valuetext="cursorText"
          @pointermove="onPointerMove($event)"
          @pointerleave="onPointerLeave()"
          @pointercancel="onPointerLeave()"
          @keydown="onFigureKey($event)"
          @focus="onFigureFocus()"
          @blur="onFigureBlur()"
        >
          <!-- eslint-disable-next-line vue/no-v-html -- the renderer builds this string itself and escapes every text of it -->
          <div class="figure-svg" v-html="svg"></div>
          <div v-if="readout !== null" class="cursor" aria-hidden="true">
            <div
              class="crosshair"
              :style="{
                left: `${readout.line}px`,
                top: `${readout.lineTop}px`,
                height: `${readout.lineHeight}px`,
              }"
            ></div>
            <div
              v-for="dot of dots"
              :key="dot.id"
              class="dot"
              :style="{ left: `${readout.line}px`, top: `${dot.at}px`, background: dot.colour }"
            ></div>
            <div
              class="readout"
              :style="{
                left: `${readout.left}px`,
                top: `${readout.top}px`,
                width: `${readout.width}px`,
                height: `${readout.height}px`,
                '--readout-pad': `${readoutStyle.pad}px`,
                '--readout-border': `${readoutStyle.border}px`,
                '--readout-line': `${readout.row}px`,
                '--readout-swatch': `${readoutStyle.swatch}px`,
                '--readout-gap': `${readoutStyle.gap}px`,
              }"
            >
              <p class="readout-time">{{ readout.time }}</p>
              <p v-for="row of readout.shown" :key="row.id" class="readout-row">
                <span class="readout-swatch" :style="{ background: row.colour }"></span>
                <span class="readout-label">{{ row.label }}</span>
                <span class="readout-value">{{ row.value }}</span>
              </p>
              <p v-if="readout.more > 0" class="readout-row readout-more">
                {{ moreText(readout.more) }}
              </p>
            </div>
          </div>
        </div>
        <!-- the figure of the variant before a switch, held until the new one is drawn;
             the renderer built the string and escaped every text of it -->
        <!-- eslint-disable vue/no-v-html -->
        <div
          v-else-if="held !== ''"
          class="figure-svg held"
          inert
          aria-hidden="true"
          v-html="held"
        ></div>
        <!-- eslint-enable vue/no-v-html -->
        <p v-else-if="errorMessage === ''" class="pending">Loading the panel</p>
        <!-- hidden: a screen reader reads it as the description of the slider,
             which an element with `hidden` still is, and not a second time as
             text after it -->
        <p v-if="svg !== '' && !stale" :id="SUMMARY_ID" hidden>
          {{ figureSummary }}
        </p>
        <!-- the table of the figure, or of the figure of the variant before a
             switch, dimmed, inert and hidden from a reader as that figure is; in a
             box of its own which scrolls it sideways where its columns are wider
             than the panel, so a card on a phone never widens the page (#64) -->
        <div v-if="shownPk.length > 0" class="pk-scroll">
          <table
            part="pk"
            class="pk"
            :class="{ held: pkHeld }"
            :inert="pkHeld"
            :aria-hidden="pkHeld ? 'true' : undefined"
          >
            <caption>
              Pharmacokinetic parameters of the curves shown
            </caption>
            <thead>
              <tr>
                <th scope="col">curve</th>
                <th scope="col">C<sub>max</sub></th>
                <th scope="col">t<sub>max</sub></th>
                <th scope="col">AUC</th>
                <th scope="col">t<sub>1/2</sub></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row of shownPk" :key="row.id">
                <th scope="row">
                  <span class="pk-swatch" :style="{ background: row.colour }"></span>
                  <span>{{ row.label }}</span>
                </th>
                <td>{{ row.cmax }}</td>
                <td>{{ row.tmax }}</td>
                <td>{{ row.auc }}</td>
                <td>{{ row.thalf }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <div
      v-if="
        errorMessage !== '' || failedPoints !== '' || shownFooter !== '' || shownHeldFoot !== ''
      "
      part="foot"
      class="foot"
    >
      <p v-if="errorMessage !== ''" class="error" role="alert">{{ errorMessage }}</p>
      <p v-else-if="failedPoints !== ''" class="error" role="status">{{ failedPoints }}</p>
      <!-- the parts of the line break between them and never inside one, so a narrow card
           wraps the line at a separator and not inside `sbmlsim-core 0.51.1` or `0.42 s`, and
           the separator vanishes at the break, so a line neither starts nor ends with one
           (`separated.css`) -->
      <p v-if="shownFooter !== ''" class="provenance separated">
        <span class="separated-parts"
          ><template v-for="(one, index) in footerParts(shownFooter)" :key="index"
            ><template v-if="index > 0">{{ ' ' }}</template
            ><span class="provenance-part separated-part">{{ one }}</span></template
          ></span
        >
      </p>
      <!-- the provenance of the figure of the variant before a switch, which the
           panel holds, dimmed and hidden from a reader as that figure is -->
      <p v-else-if="shownHeldFoot !== ''" class="provenance separated held" aria-hidden="true">
        <span class="separated-parts"
          ><template v-for="(one, index) in footerParts(shownHeldFoot)" :key="index"
            ><template v-if="index > 0">{{ ' ' }}</template
            ><span class="provenance-part separated-part">{{ one }}</span></template
          ></span
        >
      </p>
    </div>
  </div>
</template>

<style src="./theme.css"></style>
<style src="./separated.css"></style>

<style>
/*
 * The host carries the box of the element and nothing else. Every colour and
 * every piece of typography is declared on `.panel` below, because a rule of
 * the page which matches the element - `* { color: red }`, `section * { }`,
 * `sbmlsim-panel { }` - beats a declaration of this tree on the host, and
 * everything in the panel would inherit the value of the page.
 *
 * `color-scheme` is what the colours of `theme.css` resolve against and what
 * the browser draws the native widgets of the controls with - the arrow of a
 * select, the box of a checkbox, the face of a button. Without `theme` the
 * host declares none and inherits the one of the page, so the panel is light
 * on a light page and dark on a page which declares itself dark, whatever the
 * system of the reader is; `theme="light"` and `theme="dark"` set it on the
 * host (`theme.css`).
 */
:host {
  display: block;
}

/*
 * The panel reads the private tokens of `theme.css`, which carry what a page
 * set anywhere above the element and the table of the design as their
 * fallback. Its typography and its colour are declared here and not on
 * `:host`, so a rule of the page which matches the element cannot hand them
 * to everything in the panel by inheritance.
 */
/*
 * The panel is a column of three parts, its head, its body and its foot (the
 * error line and the provenance), and each names the row it is (`grid-row`),
 * which does nothing in the column it is drawn in alone. The shell of an app
 * lays the panel out as a subgrid of the rows of its grid (`::part(panel)`), so
 * the heads of the panels of a row of the app share one row, the bodies the
 * next and the feet the last one, and the plots of a row line up whatever the
 * lines of the titles above them and whatever sits below them.
 */
.panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  /* the panel paints the surface of its scheme, so its text, which is of the
   * same scheme, is never read against a page of the other one */
  background: var(--_bg);
  color: var(--_fg);
  font-family: var(--_font);
  font-size: var(--_font-size);
  font-style: normal;
  font-weight: 400;
  line-height: 1.45;
  text-align: left;
  text-transform: none;
  letter-spacing: normal;
}

/* one card of a wall of readouts: its head and its figure, nothing between them */
.panel.compact {
  gap: 4px;
}

.panel.compact .title {
  font-size: 14px;
}

.panel.compact .body {
  gap: 8px;
}

.head {
  display: flex;
  grid-row: 1;
  flex-direction: column;
  gap: 2px;
}

.title {
  margin: 0;
  color: var(--_fg);
  font-size: 15px;
  font-weight: 600;
}

.subtitle {
  margin: 0;
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

.body {
  display: flex;
  grid-row: 2;
  gap: 16px;
  align-items: flex-start;
}

.foot {
  display: flex;
  grid-row: 3;
  flex-direction: column;
  gap: 8px;
}

/* the figure holds the table of the parameters under the plot, which is why it
 * is a column there: the panel is three rows of the subgrid of a card (the
 * head, the body and the foot), so everything a panel draws under its plot
 * belongs inside the body and never beside it */
.figure.with-pk {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

/* the box of the table, which scrolls it sideways inside the panel where its columns do not fit,
 * and never the page (#64): its width is the panel's and not the table's, since it contributes
 * no width of its own to the panel (`contain: inline-size`), which a phone would widen */
.pk-scroll {
  contain: inline-size;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

/* the table of the pharmacokinetic parameters, under the figure: the numbers
 * are read down a column, so they are right aligned and of the figures of the
 * monospace of the page, and the row of a curve carries its colour */
.pk {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--_font-size-small);
}

.pk caption {
  padding-bottom: 4px;
  color: var(--_fg-soft);
  text-align: left;
}

.pk th,
.pk td {
  padding: 3px 8px 3px 0;
  border-bottom: 1px solid var(--_line);
  text-align: right;
  white-space: nowrap;
}

.pk thead th {
  color: var(--_fg-soft);
  font-weight: 400;
}

/* the column of the curves is read as text and is left aligned, head and all;
 * the columns of the numbers are read down and are right aligned */
.pk thead th:first-child {
  text-align: left;
}

.pk tbody th {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 400;
  text-align: left;
}

.pk td {
  font-family: var(--_font-mono);
  font-variant-numeric: tabular-nums;
}

.pk-swatch {
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.layout-sidebar .body {
  flex-direction: row;
}

.layout-sidebar .controls {
  display: flex;
  flex: 0 0 200px;
  flex-direction: column;
  gap: 10px;
  width: 200px;
}

.layout-sidebar .knob {
  flex: 0 0 auto;
  width: 100%;
}

.layout-stacked .body,
.layout-toolbar .body {
  flex-direction: column;
}

/* the controls above or below the figure are a row of controls (`control.css`),
 * which places the options on the line of the selects beside knobs and at the
 * top of a line of their own by the layout alone */
.layout-stacked .controls,
.layout-toolbar .controls {
  width: 100%;
  /* the gap under the last line of the row is the gap of the body */
  margin-bottom: calc(-1 * var(--_line-gap));
}

.layout-stacked .figure {
  order: -1;
}

.options .control-line {
  display: flex;
  gap: 12px;
  align-items: center;
  height: var(--_control-height);
}

.toggle {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
}

.toggle input {
  margin: 0;
  accent-color: var(--_accent);
}

/* the figure of the variant before a switch, which is no figure of the state
 * the controls show: dimmed and taking no pointer */
.held {
  opacity: 0.35;
  pointer-events: none;
}

/* the figure sits at the top of its box: the cards of a row of an app share the height of
   their bodies, which the tallest figure decides (a legend below a low plot grows a figure,
   `minPlotHeight`), and every plot of the row then starts at the same height; what the box
   shows while there is no figure is centred in it */
.figure {
  display: flex;
  flex: 1 1 auto;
  align-items: flex-start;
  justify-content: center;
  min-width: 0;
}

.figure > .pending {
  align-self: center;
}

/*
 * The figure writes `var(--sbmlsim-fg, ...)` and `var(--sbmlsim-ramp-1, ...)`
 * itself, because its tokens are the ones of a report and a page which copies
 * the SVG out of here keeps them. This is the one place inside the shadow root
 * where a public name is declared, and it reads the private token of each, so
 * a value a page set above the element reaches the figure as well.
 */
.figure-svg {
  --sbmlsim-figure-bg: var(--_figure-bg);
  --sbmlsim-fg: var(--_fg);
  --sbmlsim-fg-soft: var(--_fg-soft);
  --sbmlsim-font: var(--_font);
  --sbmlsim-font-size: var(--_font-size);
  --sbmlsim-font-size-small: var(--_font-size-small);
  --sbmlsim-axis-width: var(--_axis-width);
  --sbmlsim-curve-width: var(--_curve-width);
  --sbmlsim-data-width: var(--_data-width);
  --sbmlsim-band-fill: var(--_band-fill);
  --sbmlsim-prediction-fill: var(--_prediction-fill);
  --sbmlsim-ramp-1: var(--_ramp-1);
  --sbmlsim-ramp-2: var(--_ramp-2);
  --sbmlsim-ramp-3: var(--_ramp-3);
  --sbmlsim-ramp-4: var(--_ramp-4);
  --sbmlsim-ramp-5: var(--_ramp-5);
  --sbmlsim-ramp-6: var(--_ramp-6);

  width: 100%;
}

.figure-svg svg {
  display: block;
  max-width: 100%;
  height: auto;
}

/*
 * The box the figure and the overlay of the cursor share. The overlay is laid
 * out in its pixels and takes no pointer event of its own, so the readout
 * never stands between the pointer and the figure it reads out. It carries the
 * font of the readout, which the script reads off it, so the size which places
 * the box and the size which draws it are the same size.
 */
.plot {
  position: relative;
  width: 100%;
  min-width: 0;
  font-size: var(--_font-size-small);
}

.cursor {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.crosshair {
  position: absolute;
  width: 0;
  border-left: 1px dashed var(--_fg-soft);
}

.dot {
  position: absolute;
  width: 7px;
  height: 7px;
  margin: -4px 0 0 -4px;
  border: 1px solid var(--_bg-card);
  border-radius: 50%;
}

/*
 * The box of the readout. Every number which places it the script hands to it
 * as a custom property, so the box which was measured and the box which is
 * drawn are built of one set of numbers, which no stylesheet can drift from.
 */
.readout {
  position: absolute;
  box-sizing: border-box;
  padding: var(--readout-pad);
  overflow: hidden;
  border: var(--readout-border) solid var(--_line);
  border-radius: 6px;
  background: var(--_bg-card);
  box-shadow: var(--_shadow);
  color: var(--_fg);
  line-height: var(--readout-line);
}

.readout-time {
  margin: 0;
  color: var(--_fg-soft);
  font-family: var(--_font-mono);
  white-space: nowrap;
}

.readout-row {
  display: flex;
  gap: var(--readout-gap);
  align-items: center;
  margin: 0;
}

/* the row is counted with the room of a swatch, so it starts where a label does */
.readout-more {
  padding-left: calc(var(--readout-swatch) + var(--readout-gap));
  color: var(--_fg-soft);
  /* the row is one line of the box: a card too narrow to hold it must not
     wrap it onto a second line, which the box has no room for, so it is
     cut with an ellipsis as a label of the rows above it is */
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.readout-swatch {
  flex: 0 0 auto;
  width: var(--readout-swatch);
  height: var(--readout-swatch);
  border-radius: 50%;
}

.readout-label {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.readout-value {
  margin-left: auto;
  font-family: var(--_font-mono);
  white-space: nowrap;
}

.pending {
  margin: 0;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
}

.error {
  margin: 0;
  color: var(--_error);
  font-size: var(--_font-size);
}

.provenance {
  margin: 0;
  color: var(--_fg-soft);
  font-family: var(--_font-mono);
  font-size: var(--_font-size-small);
  /* a line which wraps in a narrow card wraps into two lines of about one length, and does
     not leave the seconds of the run alone on the second */
  text-wrap: balance;
}

.frozen .controls {
  opacity: 0.6;
}

:focus-visible {
  outline: 2px solid var(--_accent);
  outline-offset: 2px;
}
</style>
