<script setup lang="ts">
/*
 * `<sbmlsim-map-panel>`: a map panel of a model (`mappanel/1`).
 *
 * The panel shows one map per readout, the polygons of a geometry (the zones of a lobule)
 * coloured by the value of the target of each polygon at the time of a slider, side by side over
 * one slider, with a colour bar per scale. The maps are drawn by the renderer of sbmlsim-core,
 * which the page registers (`registerRenderer`), from the specs `./map` writes, so a map in a page
 * and the map of a static figure are one drawing.
 *
 * A run is one simulation at the state of the knobs (a map runs no grid and no draws): the knobs
 * the panel draws itself and the ones its host owns (`values`, as a panel takes them). The
 * slider moves over the frames of the run (a time of a change is the state after it), and moving
 * it recolours the polygons in place without a new simulation. Play steps through the frames
 * of the run at a speed a reader picks, every tick a frame of the results; a run which a change
 * of the knobs starts during play stops it, draws no frame of the run before and plays the new
 * run from its first frame when it arrives, so frames of two states never mix.
 *
 * A click on a polygon (or Enter and Space on a focused one) selects its zone, drawn with an
 * outline on every map, and shows the curves of that zone (`curves_of_zone`, filled in as sbmlsim
 * fills them) in the card below the maps, with a line at the time of the slider. A zone stays
 * selected over a change of the knobs, and a zone selected while a run is on its way shows its
 * curves when the run arrives. Before the first run the maps are drawn in the colour of a
 * missing value, so the geometry is there and can be clicked at once.
 *
 * A scan of the page (the attribute `scan`, `scan.ts`) over a knob the map declares runs the map
 * as one grid of the values of the scan, a run of one state per value. The maps are small
 * multiples of it, titled with the knob of the scan and its unit once: one map of every readout
 * per value, titled with the value alone (its name where it has one, cut with `…` where it is
 * wider than its map), on one colour scale per readout over the runs of every value and with one
 * colour bar per readout under its maps, so a colour is one value of a readout in every map and
 * every map takes the whole width of its cell. Where the panel is laid out for a phone a readout
 * takes two columns of maps, up to four values, a last row of fewer maps centred under the
 * others; a scan of more values shows one value at a time there, picked in a segmented control
 * above the maps, the one the scan names (`shown`, the first value without), which the panel says
 * to its page (`sbmlsim-scan-show`). The curves of a zone are drawn at every value, in the colours
 * of the values on the scale of the page and in a line type per curve.
 *
 * The maps are laid out for the width of the element: as many side by side as have room and the
 * text of the figure at 11 px or more on a phone, and the element reserves the height of its maps
 * and of the card of a zone before anything has arrived, so nothing moves while it loads.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useHost,
  useTemplateRef,
  watch,
} from 'vue'
import type { PropType } from 'vue'

import {
  DEFAULT_TIMEOUT,
  PanelClient,
  failureDetail,
  failureKind,
  failureReason,
  failureText as failureLine,
} from './client'
import type { FailureKind } from './client'
import type { ColorScale, MapDeclaration, PanelAxis, SimulateResponse } from './contract'
import { MAP_FAILED, failedRunLine } from './failed'
import KnobControl from './KnobControl.ce.vue'
import { iconGutter } from './icons'
import { drawableKnob, keepControlKeys, knobLabel, ownValue, sameValue } from './knob'
import {
  NARROW,
  SPEEDS,
  frameAt,
  framesOf,
  mapSpec,
  playStep,
  scaleOf,
  zoneCurves,
  zoneLabels,
  zoneSpec,
} from './map'
import type { MapMultiples, MapRun } from './map'
import {
  DEFAULT_HEADING,
  drawnOverflow,
  givenHead,
  headingTagOf,
  hostedValues,
  partRamp,
  requestValues,
  resolvedColours,
  runItems,
} from './part'
import { seriesColour, shareColour } from './plot'
import { scanAttribute, scanChipText, scanOf } from './scan'
import type { ScanState } from './scan'
import { PICK_EVENT, adoptFigureStyle, rendererWithin } from './renderer'
import type { FigureHandle, Renderer } from './renderer'
import ResetButton from './ResetButton.ce.vue'

type ThemeName = 'auto' | 'light' | 'dark'

/** The message of a page which registered no renderer of the figures, or a broken one. */
const NO_RENDERER = 'The maps cannot be drawn in this page.'

/** The hint of the card of a zone before a reader selected one. */
const ZONE_HINT = 'Select a zone of a map to see its time courses.'

/** The measures of the estimate of the height of a panel before its declaration (`reserved`). */
const MAP_ROOM = 200
const BAR_ROOM = 72
const HEXAGON = Math.sqrt(3) / 2
const ROW_ROOM = 38
const TIME_ROOM = 42
const ZONE_ROOM = 46
const HINT_ROOM = 30

/** The widest a map with its colour bar is drawn in a compact panel, in px. */
const COMPACT_CELL = 300
/** The widest a map of the small multiples of a scan is drawn in a compact panel, in px. */
const MULTIPLE_CELL = 220
/** The least width of the card of a zone beside the maps of a compact panel, in px. */
const ZONE_BESIDE = 360
/** The room between the maps and the card of a zone beside them, in px. */
const BESIDE_GAP = 24

/** The event a map panel says with the value of a scan a reader picked for the maps to show. */
const SHOW_EVENT = 'sbmlsim-scan-show'

/** The least width a spec is drawn at, in px. */
const MIN_WIDTH = 160

/** The least milliseconds the element waits for the page to register the renderer. */
const MIN_RENDERER_WAIT = 2000

/** The width before anything was measured, in px. */
const DEFAULT_WIDTH = 640

/** The digits of a time of the slider. */
const TIME_DIGITS = 4

const props = defineProps({
  /** The base URL of the endpoint, or `local:<name>`. */
  endpoint: { type: String, default: '' },
  /** The id of the model. */
  model: { type: String, default: '' },
  /** The id of the map panel. */
  panel: { type: String, default: '' },
  /** The variant whose declaration it is and which runs, the default one without. */
  variant: { type: String, default: '' },
  /** The knobs the host owns, a JSON object of knob id to value. */
  values: { type: String, default: undefined },
  /**
   * The scan of the page, a JSON object of a knob and its values (`scan.ts`): a map which
   * declares the knob runs every value, shows the value the scan names (`shown`) and draws the
   * curves of a zone at every value; absent is none.
   */
  scan: { type: String, default: undefined },
  /** The head the app gives before the declaration is read, a JSON object. */
  head: { type: String, default: undefined },
  /** `light`, `dark` or `auto`, the scheme of the page. */
  theme: { type: String as PropType<ThemeName>, default: 'auto' },
  /** The milliseconds a request may take. */
  timeout: { type: Number, default: DEFAULT_TIMEOUT },
  /** The level of the title. */
  headingLevel: { type: Number, default: DEFAULT_HEADING },
  /** Whether the panel starts itself. */
  auto: { type: Boolean, default: false },
  /**
   * Whether the panel is drawn as one card of a wall of readouts, without the line of its run,
   * which the page says for every card at once (the shell of an app on a page of small panels).
   * It still shows its errors.
   */
  compact: { type: Boolean, default: false },
})

const host = useHost()
const mapsBox = useTemplateRef<HTMLElement>('mapsBox')
const zoneBox = useTemplateRef<HTMLElement>('zoneBox')
const frame = useTemplateRef<HTMLElement>('frame')
const root = useTemplateRef<HTMLElement>('root')

/** The declaration, `null` until it was read. */
const declaration = shallowRef<MapDeclaration | null>(null)
/** The answer of the last run, `null` before the first one. */
const answer = shallowRef<SimulateResponse | null>(null)
/** The scale of every readout over the last run. */
const scales = shallowRef<ColorScale[]>([])
/** The frame the slider is at, an index into `frames`. */
const at = ref(0)
/** The zone a reader selected, `null` for none. */
const selected = ref<string | null>(null)
/** Whether play is on. */
const playing = ref(false)
/** The speed of play, one of `SPEEDS`. */
const speed = ref<number>(1)
/** Whether a run is on its way. */
const pending = ref(false)
/** What failed, `null` for nothing. */
const failure = ref<FailureKind | 'renderer' | null>(null)
/** The reason the endpoint gave for the failure, `null` for none (`plainReason`). */
const failedReason = ref<string | null>(null)
/** The values of the knobs the panel draws, by their ids. */
const own = ref<Record<string, number>>({})
/** The width of the figure, in px. */
const width = ref(0)
/** Whether the panel was started. */
const active = ref(false)
/** The runs of the values of the scan the drawn answer belongs to, in its order; none without. */
const scanRuns = shallowRef<(SimulateResponse | null)[]>([])
/** The scan of `scanRuns`, `null` for an answer of no scan. */
const runScan = shallowRef<ScanState | null>(null)

let plot: Renderer | null = null
let mapsHandle: FigureHandle | null = null
let zoneHandle: FigureHandle | null = null
let flight: AbortController | null = null
/** Whether the declaration is being read, whose first run the read starts itself. */
let loading = false
let timer: ReturnType<typeof setTimeout> | null = null
/** Whether the run on its way was started during play, which plays it from its first frame. */
let replay = false

const client = computed(() => new PanelClient(props.endpoint, props.timeout))

const headingTag = computed(() => headingTagOf(props.headingLevel))

/** The head shown: the declaration's, else the one the app gives. */
const shownHead = computed(() => {
  const declared = declaration.value
  if (declared !== null) {
    return { title: declared.map.title, subtitle: declared.map.subtitle }
  }
  return givenHead(props.head) ?? { title: '', subtitle: '' }
})

/** The knobs of the panel which can be drawn. */
const axes = computed<PanelAxis[]>(() =>
  (declaration.value?.axes ?? []).filter((one: unknown) => drawableKnob(one)),
)

/** The knobs the host owns. */
const hosted = computed(() => hostedValues(props.values))

/** The knobs the panel draws a control of: the ones its host does not own. */
const shownAxes = computed(() => axes.value.filter((one) => !Object.hasOwn(hosted.value, one.id)))

/** Whether every knob the panel draws is at its default. */
const pristine = computed(() =>
  shownAxes.value.every((one) =>
    sameValue(ownValue(own.value, one.id) ?? one.default, one.default),
  ),
)

/** The run as the maps read it. */
const run = computed<MapRun | null>(() => {
  const one = answer.value
  return one === null ? null : { x: one.x, curves: one.curves }
})

/** The scan the map runs, `null` for none: the one of the attribute over a knob the map declares. */
const scanned = computed<ScanState | null>(() => scanOf(scanAttribute(props.scan), axes.value))

/** The knob and the values of the scan, which the runs are of; empty for none. */
const scanKey = computed<string>(() =>
  scanned.value === null ? '' : JSON.stringify([scanned.value.knob, scanned.value.values]),
)

/**
 * The value of the scan the maps show and its text, as the time row names it; `null` while the
 * map shows no scan.
 */
const scanShown = computed<{ label: string; text: string } | null>(() => {
  const scan = runScan.value
  const knob = axes.value.find((one) => one.id === scan?.knob)
  if (scan === null || knob === undefined) {
    return null
  }
  const index = Math.max(0, scan.values.indexOf(scan.shown ?? Number.NaN))
  return { label: knobLabel(knob), text: scan.labels[index] ?? '' }
})

/** The rows of the run which are frames of the slider. */
const frames = computed<number[]>(() => framesOf(run.value?.x ?? []))

/** The row of the run the maps show. */
const row = computed<number>(() => frames.value[at.value] ?? 0)

/** The unit of the time. */
const xUnit = computed<string | null>(() => answer.value?.units.x ?? null)

/** The time the maps show, `null` before the first run. */
const time = computed<number | null>(() => {
  const x = run.value?.x
  return x === undefined || x.length === 0 ? null : (x[row.value] ?? null)
})

/** The time as it is read. */
const timeText = computed<string>(() => {
  const value = time.value
  if (value === null) {
    return ''
  }
  const text = String(Number(value.toPrecision(TIME_DIGITS)))
  return xUnit.value === null ? text : `${text} ${xUnit.value}`
})

/** The unit of every readout as it is shown. */
const units = computed<(string | null)[]>(
  () =>
    declaration.value?.readouts.map(
      (one) => answer.value?.units[one.targets[0] ?? ''] ?? one.unit ?? null,
    ) ?? [],
)

/** The width the figures are drawn in. */
const drawnWidth = computed<number>(() => (width.value > 0 ? width.value : DEFAULT_WIDTH))

/** The most values of a scan whose maps a phone draws side by side, two columns of two rows. */
const NARROW_MULTIPLES = 4

/**
 * The small multiples of the maps of the scan the panel ran, `null` for none: a scan of two
 * values or more, but on a phone one of more than `NARROW_MULTIPLES`, which shows one value at a
 * time (`picksValue`).
 */
const multiples = computed<MapMultiples | null>(() => {
  const scan = runScan.value
  if (scan === null || scan.values.length < 2 || picksValue.value) {
    return null
  }
  // the value of a map is its title, its number alone where the knob is the title of the figure
  // with its unit, so a title is short enough for a map of a phone
  const axis = axes.value.find((one) => one.id === scan.knob)
  return {
    runs: scanRuns.value.map((one) => (one === null ? null : { x: one.x, curves: one.curves })),
    labels: scan.labels,
    ...(axis === undefined
      ? {}
      : {
          titles: scan.values.map((value) => scanChipText(axis, value)),
          title: knobLabel(axis),
        }),
  }
})

/**
 * Whether a reader picks the value of the scan the maps show, in a segmented control above them:
 * on a phone, for a scan of more values than its maps are drawn side by side for.
 */
const picksValue = computed<boolean>(() => {
  const scan = runScan.value
  return scan !== null && narrow.value && scan.values.length > NARROW_MULTIPLES
})

/** The px the renderer drew the maps and the curves of a zone wider than their box. */
const mapsOverflow = ref(0)
const zoneOverflow = ref(0)

/** Whether the panel is laid out for a phone. */
const narrow = computed<boolean>(() => drawnWidth.value < NARROW)

/**
 * The width the maps are drawn in, in px: the width of the figure, and in a compact panel, a card
 * of a wall of readouts, no more than `COMPACT_CELL` per map, so the maps of a row of the wall are
 * one row of maps of the size of a small card and not a few maps as wide as the wall.
 */
const mapsWidth = computed<number>(() => {
  const readouts = declaration.value?.readouts.length ?? 2
  if (!props.compact) {
    return drawnWidth.value
  }
  // the small multiples of a scan of a compact panel are a map of `MULTIPLE_CELL` per value, so
  // a wall of readouts keeps the card of a zone beside them
  return multiples.value === null
    ? Math.min(drawnWidth.value, readouts * COMPACT_CELL)
    : Math.min(drawnWidth.value, multiples.value.runs.length * MULTIPLE_CELL)
})

/**
 * Whether the card of a zone is beside the maps and not below them: in a compact panel whose
 * maps leave room for a card of `ZONE_BESIDE` px beside them.
 */
const beside = computed<boolean>(
  () => props.compact && drawnWidth.value - mapsWidth.value - BESIDE_GAP >= ZONE_BESIDE,
)

/**
 * Whether the card of a zone is drawn: always, but in a compact panel only once a reader selected
 * a zone, whose hint before is one line; a card of a wall of readouts keeps no room for a plot of
 * nothing. The card appears when a reader asks for it, below or beside the maps.
 */
const zoneCard = computed<boolean>(() => !props.compact || selected.value !== null)

/** The width the curves of a zone are drawn in, in px: the rest of a row beside the maps. */
const zoneWidth = computed<number>(() =>
  beside.value ? drawnWidth.value - BESIDE_GAP - mapsWidth.value : drawnWidth.value,
)

/** The spec of the maps. */
const mapsSpec = computed<Record<string, unknown> | null>(() => {
  const declared = declaration.value
  if (declared === null) {
    return null
  }
  return mapSpec({
    declaration: declared,
    run: run.value,
    scales:
      scales.value.length > 0 ? scales.value : declared.readouts.map((one) => scaleOf(one, null)),
    row: row.value,
    selected: selected.value,
    width: Math.max(MIN_WIDTH, mapsWidth.value - mapsOverflow.value),
    units: units.value,
    ...markColours(),
    ...(multiples.value === null ? {} : { multiples: multiples.value }),
    ...(typeof plot?.plot.geometry === 'function'
      ? { geometry: (spec: object) => plot?.plot.geometry?.(spec) ?? { plots: [] } }
      : {}),
  })
})

/**
 * The curves of the selected zone, each in the unit the run delivers it in, the one the panels
 * and the colour bars name, so one quantity has one spelling on a page.
 */
const zoned = computed(() =>
  declaration.value === null || selected.value === null
    ? []
    : zoneCurves(declaration.value, selected.value).map((curve) => ({
        ...curve,
        unit: answer.value?.units[curve.id] ?? curve.unit,
      })),
)

/** A change of the scheme of the page, which the colours of the curves of a zone follow. */
const schemeChanges = ref(0)

/** The spec of the curves of the selected zone, `null` without one. */
const zonesSpec = computed<Record<string, unknown> | null>(() =>
  zoned.value.length === 0
    ? null
    : zoneSpec({
        curves: zoned.value,
        run: run.value,
        time: time.value,
        xUnit: xUnit.value,
        width: Math.max(MIN_WIDTH, zoneWidth.value - zoneOverflow.value),
        labels: declaration.value === null ? {} : zoneLabels(declaration.value, delivered.value),
        colors: zoneColours(),
        ...zoneScan(),
      }),
)

/**
 * The scan the curves of a zone are drawn over: the run of every value with the colour of the
 * value on the ramp of the page in the scheme of the page; none for a map of no scan and where
 * the colours do not resolve.
 *
 * @returns the field `scan` of the spec of the zone, none without
 */
function zoneScan(): {
  scan?: { runs: (MapRun | null)[]; colors: string[]; labels: string[] }
} {
  const scan = runScan.value
  if (scan === null || schemeChanges.value < 0) {
    return {}
  }
  const colors = resolvedColours(
    root.value,
    scan.shares.map((share) => partRamp(shareColour(share))),
  ).filter((one): one is string => one !== undefined)
  if (colors.length !== scan.shares.length) {
    return {}
  }
  const runs = scanRuns.value.map((one) => (one === null ? null : { x: one.x, curves: one.curves }))
  return { scan: { runs, colors, labels: scan.labels } }
}

/** The units the run delivers its selections in, by their ids. */
const delivered = computed<Record<string, string | null>>(() => answer.value?.units ?? {})

/**
 * The colours of the curves of the selected zone: the ones a panel of curves gives its curves,
 * the ramp of the scheme of the page by their position, so the curves of a zone and a panel of
 * zones beside it are of one palette.
 */
function zoneColours(): string[] {
  // read, so the spec of the zone is written again when the scheme of the page changes
  if (schemeChanges.value < 0) {
    return []
  }
  const count = zoned.value.length
  const colours = resolvedColours(
    root.value,
    zoned.value.map((_, index) => partRamp(seriesColour(index, count))),
  ).filter((one): one is string => one !== undefined)
  return colours.length === count ? colours : []
}

/**
 * The colours of the marks of the geometry in the scheme of the page: the surface of a card and
 * the soft text, which the outline of the geometry is drawn in as well (`part.css`). The renderer
 * draws a mark as a copy of a symbol, which the stylesheet does not reach, so the colours are
 * resolved here and written into the spec.
 *
 * @returns the colours as the field `marks` of the spec of the maps, none where they do not resolve
 */
function markColours(): { marks?: { fill: string; edge: string } } {
  if (schemeChanges.value < 0) {
    return {}
  }
  const [fill, edge] = resolvedColours(root.value, ['var(--_bg-card)', 'var(--_fg-soft)'])
  return fill === undefined || edge === undefined ? {} : { marks: { fill, edge } }
}

/** The height the card of a zone keeps, so a click moves nothing below it. */
const zoneHeight = computed<number>(() => (narrow.value ? 200 : 230))

/**
 * The height the figure keeps before the declaration is read: the maps of two readouts side by
 * side at the width of the panel, the slider and the card of a zone, so the panel does not grow
 * by them when they are drawn, for the maps of a lobule exactly and of others about.
 */
const reserved = computed<number>(() => {
  if (declaration.value !== null) {
    return 0
  }
  const columns = mapsWidth.value < 2 * MAP_ROOM ? 1 : 2
  const map = Math.max(40, mapsWidth.value / columns - BAR_ROOM)
  const rows = 2 / columns
  const maps = rows * (map * HEXAGON + ROW_ROOM) + TIME_ROOM
  if (props.compact) {
    // the line of the hint of a zone, below the maps where there is no room beside them
    return Math.round(beside.value ? maps : maps + HINT_ROOM)
  }
  return Math.round(maps + zoneHeight.value + ZONE_ROOM)
})

/** The items of the line of the run. */
const runLine = computed<string[]>(() => {
  const one = answer.value
  return one === null ? [] : runItems(one.provenance, one.spec_hash)
})

/** The message of what failed, empty for nothing. */
const failureText = computed<string>(() => {
  const kind = failure.value
  if (kind === null) {
    return ''
  }
  return kind === 'renderer' ? NO_RENDERER : failureLine(kind, failedReason.value)
})

/**
 * What a reader is not shown of the drawn run because its points did not integrate, empty for
 * nothing, as a panel says it (`failedRunLine`): a scan names its values whose maps show no
 * value, and a run of the knobs, one point, says that nothing ran at these settings.
 */
const failedPoints = computed<string>(() => {
  const one = answer.value
  if (one === null) {
    return ''
  }
  const scan = runScan.value
  if (scan === null) {
    return failedRunLine(
      {
        failed: one.status.failed,
        points: one.status.points,
        scan: null,
        drawn: one.status.failed.length < one.status.points,
      },
      MAP_FAILED,
    )
  }
  const runs = scanRuns.value
  return failedRunLine(
    {
      failed: runs.flatMap((other, index) =>
        other === null || other.status.failed.length > 0 ? [index] : [],
      ),
      points: runs.length,
      scan: scan.labels,
      drawn: true,
    },
    MAP_FAILED,
  )
})

/** Stop play, also the play a run on its way would start. */
function stopPlay(): void {
  playing.value = false
  replay = false
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

/** Draw the next frame of play and plan the one after it. */
function tick(): void {
  timer = null
  if (!playing.value) {
    return
  }
  if (pending.value) {
    // a run on its way: play goes on from the first frame of its run when it arrives
    replay = true
    return
  }
  const last = frames.value.length - 1
  const { interval, stride } = playStep(frames.value.length, speed.value)
  const next = Math.min(last, at.value + stride)
  at.value = next
  if (next >= last) {
    stopPlay()
    return
  }
  timer = setTimeout(tick, interval)
}

/** Start play, from the first frame where the slider is at the end. */
function startPlay(): void {
  if (frames.value.length < 2) {
    return
  }
  playing.value = true
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  if (pending.value) {
    // pressed while a run is on its way: its run is played from its first frame when it
    // arrives, and no frame of the run before is drawn meanwhile
    replay = true
    return
  }
  if (at.value >= frames.value.length - 1) {
    at.value = 0
  }
  timer = setTimeout(tick, playStep(frames.value.length, speed.value).interval)
}

/** Switch play on and off. */
function togglePlay(): void {
  if (playing.value) {
    stopPlay()
  } else {
    startPlay()
  }
}

/** Take a new speed, which a running play continues at. */
function onSpeed(event: Event): void {
  const value = Number((event.target as HTMLSelectElement).value)
  if (SPEEDS.includes(value as (typeof SPEEDS)[number])) {
    speed.value = value
  }
}

/** Take a move of the slider: a frame, recoloured in place. */
function onSlider(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  if (Number.isInteger(value)) {
    stopPlay()
    at.value = Math.min(Math.max(value, 0), Math.max(0, frames.value.length - 1))
  }
}

/** Draw a spec into a box, attaching it on the first draw. */
function draw(
  box: HTMLElement | null,
  handle: FigureHandle | null,
  spec: Record<string, unknown> | null,
): FigureHandle | null {
  if (plot === null || box === null) {
    return handle
  }
  if (spec === null) {
    handle?.dispose()
    box.replaceChildren()
    return null
  }
  try {
    if (handle === null) {
      const attached = plot.attachFigure(box, plot.plot, spec, { select: false, toggle: false })
      adoptFigureStyle(host?.shadowRoot ?? null)
      return attached
    }
    handle.update(spec)
    return handle
  } catch {
    failure.value = 'renderer'
    return handle
  }
}

/**
 * Draw the maps, narrower where a legend or a bar right of a plot widened them beyond their box,
 * so their text is drawn at its size and not scaled down with the figure.
 */
function drawMaps(): void {
  mapsHandle = draw(mapsBox.value, mapsHandle, mapsSpec.value)
  titleCuts()
  const wider = drawnOverflow(mapsBox.value, mapsWidth.value)
  if (wider > 0 && mapsWidth.value - mapsOverflow.value - wider >= MIN_WIDTH) {
    mapsOverflow.value += wider
  }
}

/**
 * Give a title of a map of the small multiples which is cut to the width of its map (`…`) its
 * whole text as its title, which a pointer shows.
 */
function titleCuts(): void {
  const titles = multiples.value?.titles ?? multiples.value?.labels ?? []
  const svg = mapsBox.value?.querySelector('svg')
  if (svg === null || svg === undefined || titles.length === 0) {
    return
  }
  for (const text of svg.querySelectorAll('text')) {
    const shown = text.textContent.trim()
    if (!shown.endsWith('…') || text.querySelector('title') !== null) {
      continue
    }
    const start = shown.slice(0, -1).trimEnd()
    const whole = titles.find((one) => one !== shown && one.startsWith(start))
    if (whole !== undefined) {
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
      title.textContent = whole
      text.append(title)
    }
  }
}

/** Draw the curves of the zone, narrower where a legend widened them, as the maps. */
function drawZone(): void {
  zoneHandle = draw(zoneBox.value, zoneHandle, zonesSpec.value)
  const wider = drawnOverflow(zoneBox.value, zoneWidth.value)
  if (wider > 0 && zoneWidth.value - zoneOverflow.value - wider >= MIN_WIDTH) {
    zoneOverflow.value += wider
  }
}

/** Take a pick of a polygon: its zone is selected. */
function onPick(event: Event): void {
  const polygon = (event as CustomEvent<{ polygon?: unknown }>).detail.polygon
  if (typeof polygon === 'string' && declaration.value?.geometry.ids.includes(polygon) === true) {
    selected.value = polygon
  }
}

/** Clear the selected zone. */
function clearZone(): void {
  selected.value = null
}

/** Run the panel at the state of its knobs. */
async function simulate(): Promise<void> {
  const declared = declaration.value
  if (declared === null) {
    return
  }
  flight?.abort()
  const controller = new AbortController()
  flight = controller
  // a run started during play plays from its first frame, and no frame of the run before is
  // drawn meanwhile
  replay = replay || playing.value
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  pending.value = true
  try {
    const values = requestValues(axes.value, hosted.value, own.value)
    const variant = props.variant === '' ? {} : { variant: props.variant }
    // a scan is one request of a grid of its values over its knob, a row per value, as a panel
    // runs it; every other knob at the value it has
    const sent = scanned.value
    const sentKey = scanKey.value
    const body =
      sent === null
        ? { values, ...variant }
        : {
            values: Object.fromEntries(
              Object.entries(values).filter(([knob]) => knob !== sent.knob),
            ),
            grid: { [sent.knob]: [...sent.values] },
            ...variant,
          }
    const ran = await client.value.simulateMap(props.model, props.panel, body, controller.signal)
    if (flight !== controller) {
      return
    }
    // the value the maps show is the one shown now: a reader may have picked another value of
    // the same scan while the run was on its way, on these maps (`runScan`, also where the page
    // does not give the pick back) or on another map of the page (`scan`, which `showRun` takes
    // into `runScan` as well), which a run of the knobs the request was sent with does not undo
    const now = scanned.value
    const current = sent !== null && now !== null && scanKey.value === sentKey ? now : sent
    const shownNow = runScan.value
    const scan =
      current !== null &&
      shownNow !== null &&
      shownNow.knob === current.knob &&
      JSON.stringify(shownNow.values) === JSON.stringify(current.values)
        ? shownNow
        : current
    // the run of every value of a scan, one row each of every curve
    const answers =
      scan === null
        ? [ran]
        : scan.values.map((_, index): SimulateResponse => ({
            ...ran,
            dims: [],
            curves: Object.fromEntries(
              Object.entries(ran.curves).map(([id, rows]) => [id, [rows[index] ?? []]]),
            ),
            status: {
              ok: !ran.status.failed.includes(index),
              points: 1,
              failed: ran.status.failed.includes(index) ? [0] : [],
            },
          }))
    const picked = scan === null ? 0 : Math.max(0, scan.values.indexOf(scan.shown ?? Number.NaN))
    const one = answers[picked] ?? answers[0]
    if (one === undefined) {
      return
    }
    const shown = time.value
    answer.value = one
    runScan.value = scan
    scanRuns.value = scan === null ? [] : answers
    const others = scanRuns.value.map((other) =>
      other === null ? null : { x: other.x, curves: other.curves },
    )
    scales.value = declared.readouts.map((readout) => scaleOf(readout, run.value, others))
    failure.value = null
    if (replay) {
      at.value = 0
    } else {
      at.value = frameAt(frames.value, one.x, shown ?? declared.map.time)
    }
    host?.dispatchEvent(
      new CustomEvent('sbmlsim-result', {
        detail: { panel: props.panel, provenance: one.provenance, spec_hash: one.spec_hash },
        bubbles: true,
        composed: true,
      }),
    )
  } catch (error) {
    if (flight !== controller) {
      return
    }
    const kind = failureKind(error)
    if (kind === 'aborted') {
      return
    }
    failure.value = kind
    failedReason.value = failureReason(error)
    host?.dispatchEvent(
      new CustomEvent('sbmlsim-error', {
        detail: failureDetail(kind, failedReason.value),
        bubbles: true,
        composed: true,
      }),
    )
  } finally {
    if (flight === controller) {
      flight = null
      pending.value = false
      const again = replay
      replay = false
      if (again && answer.value !== null && failure.value === null) {
        playing.value = false
        startPlay()
      } else if (again) {
        stopPlay()
      }
    }
  }
}

/** Read the declaration and the renderer, draw the empty maps and run. */
async function load(): Promise<void> {
  loading = true
  try {
    await read()
  } finally {
    loading = false
  }
}

/** Read the declaration and the renderer, draw and run; the body of `load`. */
async function read(): Promise<void> {
  flight?.abort()
  const controller = new AbortController()
  flight = controller
  pending.value = true
  try {
    const [declared, found] = await Promise.all([
      client.value.map(props.model, props.panel, controller.signal, props.variant),
      rendererWithin(Math.max(props.timeout, MIN_RENDERER_WAIT), controller.signal),
    ])
    if (flight !== controller) {
      return
    }
    declaration.value = declared
    if (selected.value !== null && !declared.geometry.ids.includes(selected.value)) {
      selected.value = null
    }
    plot = found
    if (found === null) {
      failure.value = 'renderer'
    }
  } catch (error) {
    if (flight !== controller) {
      return
    }
    const kind = failureKind(error)
    if (kind !== 'aborted') {
      failure.value = kind
      failedReason.value = failureReason(error)
      host?.dispatchEvent(
        new CustomEvent('sbmlsim-error', {
          detail: failureDetail(kind, failedReason.value),
          bubbles: true,
          composed: true,
        }),
      )
    }
    return
  } finally {
    if (flight === controller) {
      flight = null
      pending.value = false
    }
  }
  await nextTick()
  drawMaps()
  // the values of the host from here on are a state of their own
  loading = false
  await simulate()
}

/** Start the panel, or lift a freeze. */
async function activate(): Promise<void> {
  active.value = true
  await nextTick()
  if (declaration.value === null) {
    await load()
  } else {
    await simulate()
  }
}

/** Stop every request and play. */
function freeze(): void {
  flight?.abort()
  flight = null
  pending.value = false
  replay = false
  stopPlay()
}

/** Put every knob the panel draws back to its default. */
function reset(): void {
  if (!pristine.value) {
    own.value = {}
    void simulate()
  }
}

/** The answer of the last run, a copy, `null` before the first one. */
function result(): SimulateResponse | null {
  return answer.value === null ? null : structuredClone(answer.value)
}

/** Take a movement of an own control; a release runs. */
function onKnob(axis: PanelAxis, value: number, release: boolean): void {
  own.value = { ...own.value, [axis.id]: value }
  if (release) {
    void simulate()
  }
}

watch(mapsSpec, drawMaps, { flush: 'post' })
watch(zonesSpec, drawZone, { flush: 'post' })

// a change of the knobs of the host is a new state: one run
watch(
  () => JSON.stringify(requestValues(axes.value, hosted.value, {})),
  (now, before) => {
    if (active.value && !loading && declaration.value !== null && now !== before) {
      void simulate()
    }
  },
)

// a scan of other values is other runs; another value shown of the same runs is none
watch(scanKey, (now, before) => {
  if (active.value && !loading && declaration.value !== null && now !== before) {
    void simulate()
  }
})

/**
 * Show another value of the scan on the maps, from the runs the panel has, without a request.
 *
 * @param shown the value
 */
function showRun(shown: number | undefined): void {
  const scan = runScan.value
  if (scan === null || shown === undefined || scanKey.value === '') {
    return
  }
  const index = scan.values.indexOf(shown)
  const one = scanRuns.value[index]
  if (index < 0 || one === undefined || one === null) {
    return
  }
  runScan.value = { ...scan, shown }
  answer.value = one
}

watch(() => scanned.value?.shown, showRun)

/**
 * Take the pick of the value of the scan the maps show on a phone: the maps show it at once, and
 * the panel says it (`SHOW_EVENT`), so the shell of an app shows it on every map and live figure
 * of the page, which give it back in the attribute `scan`.
 *
 * @param value the value of the segment a reader pressed
 */
function pickShown(value: number): void {
  if (!Number.isFinite(value)) {
    return
  }
  showRun(value)
  host?.dispatchEvent(
    new CustomEvent(SHOW_EVENT, { detail: { value }, bubbles: true, composed: true }),
  )
}

// another variant has its own declaration
watch(
  () => props.variant,
  () => {
    if (active.value) {
      stopPlay()
      answer.value = null
      scanRuns.value = []
      runScan.value = null
      scales.value = []
      void load()
    }
  },
)

const resized =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect.width ?? 0
        if (box > 0 && Math.abs(box - width.value) >= 1) {
          width.value = Math.floor(box)
          mapsOverflow.value = 0
          zoneOverflow.value = 0
        }
      })

watch(
  frame,
  (one, before) => {
    if (before !== null) {
      resized?.unobserve(before)
    }
    if (one !== null) {
      resized?.observe(one)
      const box = one.getBoundingClientRect().width
      if (box > 0) {
        width.value = Math.floor(box)
      }
    }
  },
  { flush: 'post' },
)

watch(mapsBox, (box, before) => {
  before?.removeEventListener(PICK_EVENT, onPick)
  box?.addEventListener(PICK_EVENT, onPick)
})

/** The query of a dark system, which a page of the scheme `light dark` follows. */
const darkQuery =
  typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null

/** Take a change of the scheme of the system. */
function onScheme(): void {
  schemeChanges.value += 1
}

watch(() => props.theme, onScheme, { flush: 'post' })

onMounted(() => {
  darkQuery?.addEventListener('change', onScheme)
  if (props.auto) {
    void activate()
  }
})

onBeforeUnmount(() => {
  darkQuery?.removeEventListener('change', onScheme)
  freeze()
  resized?.disconnect()
  mapsHandle?.dispose()
  zoneHandle?.dispose()
})

defineExpose({ activate, freeze, reset, result })
</script>

<template>
  <div v-if="active" ref="root" part="panel" class="panel">
    <header v-if="shownHead.title !== '' || shownHead.subtitle !== ''" class="head">
      <component :is="headingTag" v-if="shownHead.title !== ''" class="title">
        {{ shownHead.title }}
      </component>
      <p v-if="shownHead.subtitle !== ''" class="subtitle">{{ shownHead.subtitle }}</p>
    </header>
    <div class="body">
      <div
        v-if="shownAxes.length > 0"
        class="controls control-row"
        role="group"
        aria-label="Simulation settings"
        @keydown="keepControlKeys($event)"
      >
        <KnobControl
          v-for="axis of shownAxes"
          :key="axis.id"
          :gutter="iconGutter(shownAxes.map((one) => one.icon))"
          :axis="axis"
          :value="ownValue(own, axis.id) ?? axis.default"
          :disabled="declaration === null"
          @input="onKnob(axis, $event, false)"
          @change="onKnob(axis, $event, true)"
        />
        <div class="options">
          <div class="control-line">
            <ResetButton :disabled="declaration === null" :idle="pristine" @reset="reset()" />
          </div>
        </div>
      </div>
      <div
        ref="frame"
        part="figure"
        class="figure"
        :class="{ narrow, beside, compact: props.compact }"
        :style="{
          minHeight: `${String(reserved)}px`,
          gridTemplateColumns: beside ? `${String(mapsWidth)}px minmax(0, 1fr)` : undefined,
        }"
        :aria-busy="pending ? 'true' : 'false'"
      >
        <div
          class="maps restyled"
          :class="{ waiting: pending && answer !== null }"
          :style="{ minHeight: `${String(mapsSpec?.height ?? 0)}px` }"
        >
          <!-- the value the maps show where a phone draws one value of a long scan at a time: a
               segment per value, which says whether it is shown -->
          <div
            v-if="picksValue && runScan !== null && scanShown !== null"
            class="scan-values"
            role="group"
            :aria-label="`maps at ${scanShown.label}`"
          >
            <button
              v-for="(value, index) of runScan.values"
              :key="value"
              type="button"
              class="scan-value"
              :aria-pressed="(runScan.shown ?? runScan.values[0]) === value ? 'true' : 'false'"
              @click="pickShown(value)"
            >
              {{ runScan.labels[index] }}
            </button>
          </div>
          <div ref="mapsBox" class="drawn"></div>
        </div>
        <div v-if="declaration !== null" class="time" role="group" aria-label="Time of the maps">
          <button
            type="button"
            class="play"
            :aria-label="playing ? 'Pause' : 'Play'"
            :title="playing ? 'Pause' : 'Play'"
            :aria-pressed="playing ? 'true' : 'false'"
            :disabled="frames.length < 2"
            @click="togglePlay()"
          >
            <svg v-if="playing" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <rect x="4" y="3" width="3" height="10" />
              <rect x="9" y="3" width="3" height="10" />
            </svg>
            <svg v-else viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M5 3l8 5-8 5z" />
            </svg>
          </button>
          <input
            type="range"
            class="slider"
            name="time"
            aria-label="Time"
            min="0"
            :max="Math.max(0, frames.length - 1)"
            step="1"
            :value="at"
            :style="{ '--_share': String(frames.length > 1 ? at / (frames.length - 1) : 0) }"
            :aria-valuetext="timeText"
            :disabled="frames.length < 2"
            @input="onSlider($event)"
          />
          <output class="now" aria-live="off">{{ timeText }}</output>
          <label class="speed">
            <span class="speed-label">speed</span>
            <select name="speed" :value="speed" @change="onSpeed($event)">
              <option v-for="one in SPEEDS" :key="one" :value="one">{{ one }}×</option>
            </select>
          </label>
        </div>
        <section
          v-if="declaration !== null"
          class="zone"
          :aria-label="selected === null ? 'Zone' : `Zone ${selected}`"
        >
          <div class="zone-head">
            <template v-if="selected !== null">
              <span class="zone-title">Zone {{ selected }}</span>
              <span v-if="answer === null || pending" class="zone-state">waiting for the run</span>
              <button type="button" class="zone-clear" @click="clearZone()">Clear zone</button>
            </template>
            <span v-else-if="zoneCard" class="zone-title">Time courses of a zone</span>
            <!-- a compact panel says in one line what a click on a zone draws -->
            <span v-else class="zone-hint zone-line">{{ ZONE_HINT }}</span>
          </div>
          <div
            v-show="zoneCard"
            class="zone-plot"
            :class="selected === null ? 'empty' : 'restyled'"
            :style="{ minHeight: `${String(zoneHeight)}px` }"
          >
            <p v-if="selected === null" class="zone-hint">{{ ZONE_HINT }}</p>
            <div ref="zoneBox" class="drawn"></div>
          </div>
        </section>
      </div>
    </div>
    <!-- a compact panel has a foot for an error and the line of a run which did not integrate
         alone, so its card ends under its maps -->
    <div
      v-if="!props.compact || failureText !== '' || failedPoints !== ''"
      part="foot"
      class="foot"
    >
      <p v-if="failureText !== ''" class="error" role="alert">{{ failureText }}</p>
      <p v-else-if="failedPoints !== ''" class="error" role="status">{{ failedPoints }}</p>
      <p
        v-if="failureText === '' && runLine.length > 0 && !props.compact"
        class="provenance separated"
      >
        <span class="separated-parts"
          ><template v-for="(one, index) in runLine" :key="index"
            ><template v-if="index > 0">{{ ' ' }}</template
            ><span class="provenance-part separated-part">{{ one }}</span></template
          ></span
        >
      </p>
    </div>
  </div>
</template>

<!-- the styles of the files the parts share, imported by one block: a block of a file of its own
     (`src`) at a later position than the first is resolved before its component by the plugin of
     vue now and then, in a test and in a build, which then fails reading its `scoped` -->
<style>
@import './part.css';
@import './separated.css';
@import './theme.css';
@import './range.css';
</style>
