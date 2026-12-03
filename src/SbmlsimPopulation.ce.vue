<script setup lang="ts">
/*
 * `<sbmlsim-population>`: a population panel of a model (`populationpanel/1`).
 *
 * The panel runs its virtual patients at every value of the scan of one of its knobs, one request
 * per value (`populationresult/1`), and draws its plots: the box of every scalar at every value
 * of the scan which has answered, and the histogram of every drawn quantity. The figure is drawn
 * by the renderer of sbmlsim-core, which the page registers with the summaries of a sample
 * (`registerRenderer` with `boxStats` and `histogram`), from the spec `./population` writes, one
 * plot per row on a phone and two from `NARROW` on.
 *
 * The knobs are the panel's own and never a shell's: every knob but the knob of the scan, whose
 * values the figure is drawn over. An optional knob, a quantity a reader may not know, starts
 * unknown and is sent as `null` until a reader switches it known (`KnobControl.ce.vue`).
 *
 * A state of the knobs sends its requests at most `POPULATION_CONCURRENCY` at once (`runQueue`),
 * and every answer draws its box as it arrives. Every value of the scan is a slot of its own: a
 * request which fails marks its own value with its reason, which the foot says in plain words
 * (`failureText`, at most `REASON_LENGTH` characters of the reason and never a stack), while the
 * others keep arriving. Only a change of the knobs stops a state: one `AbortController` per state,
 * whose signal goes down to the client, so every request in flight stops at once, and nothing of a
 * state which was left is drawn, also not an answer which arrives after it.
 *
 * A patient the engine refused is counted as failed, from the status of the answer; a scalar
 * which is `null` for a patient which integrated is a reduction without a value and no failure.
 * The progress line says how many values of the scan answered, how many were refused and how many
 * patients of the answers failed.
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
import type { PanelAxis, PopulationDeclaration, PopulationResponse } from './contract'
import KnobControl from './KnobControl.ce.vue'
import { drawableKnob, keepControlKeys, ownValue, sameValue } from './knob'
import { NARROW, fontsOf } from './map'
import {
  DEFAULT_HEADING,
  drawnOverflow,
  givenHead,
  headingTagOf,
  resolvedColours,
  runItems,
  surfaceColour,
} from './part'
import {
  NO_SUMMARIES,
  POPULATION_CONCURRENCY,
  POPULATION_TOKENS,
  ROW_HEIGHT,
  drawnAxes,
  plotRooms,
  WAITING,
  drawsPopulations,
  failedValues,
  markId,
  populationProgress,
  populationRequest,
  populationSpec,
  runQueue,
} from './population'
import type {
  FailedValue,
  PlotAxes,
  PlotRooms,
  PopulationColors,
  PopulationSlot,
} from './population'
import { adoptFigureStyle, rendererWithin } from './renderer'
import type { FigureHandle, Renderer } from './renderer'
import ResetButton from './ResetButton.ce.vue'

type ThemeName = 'auto' | 'light' | 'dark'

/** The message of a page which registered no renderer of the figures, or a broken one. */
const NO_RENDERER = 'The population cannot be drawn in this page.'

/** The namespace of the elements of an SVG. */
const SVG = 'http://www.w3.org/2000/svg'

/** The word of the readout of a knob whose value is unknown (`KnobControl.ce.vue`). */
const UNKNOWN_WORD = 'unknown'

/** The least width a spec is drawn at, in px. */
const MIN_WIDTH = 160

/** The least milliseconds the element waits for the page to register the renderer. */
const MIN_RENDERER_WAIT = 2000

/** The width before anything was measured, in px. */
const DEFAULT_WIDTH = 640

const props = defineProps({
  /** The base URL of the endpoint, or `local:<name>`. */
  endpoint: { type: String, default: '' },
  /** The id of the model. */
  model: { type: String, default: '' },
  /** The id of the population panel. */
  panel: { type: String, default: '' },
  /** The variant whose declaration it is and which runs, the default one without. */
  variant: { type: String, default: '' },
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
})

const host = useHost()
const figureBox = useTemplateRef<HTMLElement>('figureBox')
const frame = useTemplateRef<HTMLElement>('frame')
const root = useTemplateRef<HTMLElement>('root')

/** The declaration, `null` until it was read. */
const declaration = shallowRef<PopulationDeclaration | null>(null)
/** The outcome of every value of the scan of the state drawn, `null` for one not settled. */
const slots = shallowRef<(PopulationSlot | null)[]>([])
/** Whether the requests of a state are on their way. */
const pending = ref(false)
/** What failed before any value could run, `null` for nothing. */
const failure = ref<FailureKind | 'renderer' | 'summaries' | null>(null)
/** The reason the endpoint gave for that failure, `null` for none (`plainReason`). */
const failedReason = ref<string | null>(null)
/**
 * The lines of the failures of the state before, which the foot shows, dimmed, while the next
 * state runs without a failure of its own; none once it settled.
 */
const keptLines = ref<string[]>([])
/** The values of the knobs a reader moved, by their ids. */
const own = ref<Record<string, number>>({})
/** The optional knobs a reader switched known, by their ids. */
const known = ref<Record<string, boolean>>({})
/** The width of the figure, in px. */
const width = ref(0)
/** Whether the panel was started. */
const active = ref(false)
/** The px the renderer drew the figure wider than its box. */
const overflow = ref(0)
/** A change of the scheme of the page, which the colours of the figure follow. */
const schemeChanges = ref(0)

let plot: Renderer | null = null
let handle: FigureHandle | null = null
/**
 * The axes of every plot which drew data, by its id (`drawnAxes`), which a plot of a running state
 * keeps until its data arrive, so a release clears the marks of the figure and not its frame.
 */
let previous: Record<string, PlotAxes> = {}
/**
 * The rooms of the tick labels of every plot so far, by the size of the font of the ticks they
 * were measured at and the id of the plot (`plotRooms`), which only grow, so a plot which once
 * drew a wider label keeps its margin for the life of the panel.
 */
let rooms: Record<number, Record<string, PlotRooms>> = {}
/** The controller of the state of the knobs whose requests are on their way. */
let flight: AbortController | null = null

const client = computed(() => new PanelClient(props.endpoint, props.timeout))

const headingTag = computed(() => headingTagOf(props.headingLevel))

/** The head shown: the declaration's, else the one the app gives. */
const shownHead = computed(() => {
  const declared = declaration.value
  if (declared !== null) {
    return { title: declared.panel.title, subtitle: declared.panel.subtitle }
  }
  return givenHead(props.head) ?? { title: '', subtitle: '' }
})

/** The knobs a reader sets: every knob which can be drawn but the knob of the scan. */
const shownAxes = computed<PanelAxis[]>(() => {
  const declared = declaration.value
  return (declared?.axes ?? []).filter(
    (one: unknown) => drawableKnob(one) && one.id !== declared?.scan.knob,
  )
})

/**
 * Get whether a knob is unknown: an optional knob a reader has not switched known.
 *
 * @param axis the knob
 * @returns whether it is sent as `null`
 */
function isUnknown(axis: PanelAxis): boolean {
  return axis.optional === true && known.value[axis.id] !== true
}

/**
 * The characters the readout of every knob keeps: the word `unknown` where a knob is optional,
 * so the sliders of a column of knobs end at one place whichever of them may be unknown.
 */
const readoutRoom = computed<number>(() =>
  shownAxes.value.some((one) => one.optional === true) ? UNKNOWN_WORD.length : 0,
)

/** Whether every knob is at its default, an optional one unknown. */
const pristine = computed(() =>
  shownAxes.value.every(
    (one) =>
      (one.optional !== true || isUnknown(one)) &&
      sameValue(ownValue(own.value, one.id) ?? one.default, one.default),
  ),
)

/**
 * The state of the knobs a request sends: the value of every knob, `null` for an optional one
 * which is unknown, whatever value its control holds.
 */
const state = computed<Record<string, number | null>>(() =>
  Object.fromEntries(
    shownAxes.value.map((axis): [string, number | null] => [
      axis.id,
      isUnknown(axis) ? null : (ownValue(own.value, axis.id) ?? axis.default),
    ]),
  ),
)

/** How far the requests of the state drawn are. */
const progress = computed(() => populationProgress(slots.value))

/** The width the figure is drawn in. */
const drawnWidth = computed<number>(() => (width.value > 0 ? width.value : DEFAULT_WIDTH))

/** Whether the panel is laid out for a phone. */
const narrow = computed<boolean>(() => drawnWidth.value < NARROW)

/**
 * The colours of the figure in the scheme of the page, the tokens of the element resolved where
 * it is drawn, its canvas the surface it is drawn on (the panel, or the card of an app around
 * it), which the edges of the bins and the box behind the word of a failed value are; none where
 * they do not resolve, which draws the colours of the light scheme.
 *
 * @returns the colours, `undefined` where one does not resolve
 */
function colours(): PopulationColors | undefined {
  // read, so the spec is written again when the scheme of the page changes
  if (schemeChanges.value < 0) {
    return undefined
  }
  const [box, histogram, canvas, refused] = resolvedColours(root.value, [
    POPULATION_TOKENS.box,
    POPULATION_TOKENS.histogram,
    POPULATION_TOKENS.canvas,
    POPULATION_TOKENS.refused,
  ])
  return box === undefined ||
    histogram === undefined ||
    canvas === undefined ||
    refused === undefined
    ? undefined
    : { box, histogram, canvas: surfaceColour(root.value) ?? canvas, refused }
}

/** The spec of the figure, `null` before the declaration and without the summaries. */
const spec = computed<Record<string, unknown> | null>(() => {
  const declared = declaration.value
  if (declared === null || plot === null || !drawsPopulations(plot)) {
    return null
  }
  const colors = colours()
  return populationSpec(
    {
      declaration: declared,
      slots: declared.scan.values.map((_, index) => slots.value[index] ?? null),
      width: Math.max(MIN_WIDTH, drawnWidth.value - overflow.value),
      running: pending.value,
      previous,
      rooms: rooms[fontsOf(Math.max(MIN_WIDTH, drawnWidth.value - overflow.value)).tick] ?? {},
      ...(colors === undefined ? {} : { colors }),
    },
    plot,
  ) as Record<string, unknown>
})

/** The height the figure keeps: the one of its spec, a row of plots before it. */
const reserved = computed<number>(() => {
  const height = spec.value?.height
  if (typeof height === 'number') {
    return height
  }
  return narrow.value ? ROW_HEIGHT.narrow : ROW_HEIGHT.wide
})

/**
 * The label of the knob of the scan without its unit, which the lines of the failures name the
 * values by, whose texts carry the unit.
 */
const scanLabel = computed<string>(() => {
  const declared = declaration.value
  const knob = declared?.axes.find((one) => one.id === declared.scan.knob)
  return knob === undefined ? '' : knob.label
})

/** The values of the scan of the state drawn whose request failed. */
const failed = computed<FailedValue[]>(() =>
  declaration.value === null ? [] : failedValues(declaration.value, slots.value),
)

/**
 * The name of the drawing, the plots it draws: e.g. `Boxes of R15 and risk over resection;
 * histograms of FUPTAKE and LIVVOLKG`.
 */
const figureName = computed<string>(() => {
  const declared = declaration.value
  if (declared === null) {
    return ''
  }
  const list = (names: string[]): string =>
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`
  const boxes = declared.plots.flatMap((one) =>
    one.kind === 'box'
      ? [
          one.y_label !== ''
            ? one.y_label
            : (declared.scalars.find((scalar) => scalar.id === one.scalar)?.label ?? one.scalar),
        ]
      : [],
  )
  const bins = declared.plots.flatMap((one) =>
    one.kind === 'histogram' ? [one.x_label !== '' ? one.x_label : one.draw] : [],
  )
  return [
    ...(boxes.length > 0 ? [`Boxes of ${list(boxes)} over ${scanLabel.value}`] : []),
    ...(bins.length > 0 ? [`histograms of ${list(bins)}`] : []),
  ].join('; ')
})

/**
 * Count values in words.
 *
 * @param count how many
 * @returns e.g. `1 value`, `2 values`
 */
function valueCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'value' : 'values'}`
}

/**
 * The parts of the progress line, empty before the first state: the values of the scan which
 * answered, the ones the endpoint refused and the ones which failed otherwise (a network, a
 * timeout), and the runs of the patients of the answers the engine refused, a patient of the
 * population once per answered value.
 */
const progressItems = computed<string[]>(() => {
  const now = progress.value
  if (now.total === 0) {
    return []
  }
  const refused = failed.value.filter((one) => one.word === 'refused').length
  const other = failed.value.length - refused
  // the values are the ones of the axis of every box plot below, which names the knob
  return [
    ...(pending.value ? [WAITING] : []),
    `${String(now.answered)} of ${valueCount(now.total)}`,
    ...(refused > 0 ? [`${valueCount(refused)} refused`] : []),
    ...(other > 0 ? [`${valueCount(other)} failed`] : []),
    ...(now.patients > 0 ? [`${String(now.failed)} of ${String(now.patients)} runs failed`] : []),
  ]
})

/**
 * The lines of the failures: the one of a failure before any value ran, else one per line of a
 * failure of the values of the scan, in the order of the scan, which names the values it is the
 * line of and gives the words of the kind and the reason the endpoint gave (`failureText`), e.g.
 * `resection 0.5, 0.9: The simulation endpoint refused the request: …`, never a stack.
 */
const failureLines = computed<string[]>(() => {
  const kind = failure.value
  if (kind === 'renderer') {
    return [NO_RENDERER]
  }
  if (kind === 'summaries') {
    return [NO_SUMMARIES]
  }
  if (kind !== null) {
    return [failureLine(kind, failedReason.value)]
  }
  const byLine = new Map<string, string[]>()
  for (const one of failed.value) {
    byLine.set(one.line, [...(byLine.get(one.line) ?? []), one.text])
  }
  const knob = scanLabel.value
  const lines = [...byLine].map(([line, texts]) =>
    `${knob} ${texts.join(', ')}: ${line}`.trimStart(),
  )
  // the next state keeps the lines of the state before until a failure of its own or until it
  // settled, so a release of a failed state does not take their height away
  return lines.length === 0 && pending.value ? keptLines.value : lines
})

/** Whether the lines of the failures shown are the ones of the state before. */
const failuresKept = computed<boolean>(
  () => failure.value === null && failed.value.length === 0 && failureLines.value.length > 0,
)

/** The items of the line of the run of the last answer, none before one. */
const runLine = computed<string[]>(() => {
  const answers = slots.value.filter(
    (one): one is { kind: 'answer'; answer: PopulationResponse } => one?.kind === 'answer',
  )
  const last = answers.at(-1)?.answer
  return last === undefined ? [] : runItems(last.provenance, last.spec_hash)
})

/**
 * Say an event of the element.
 *
 * @param name the name of the event
 * @param detail its detail
 */
function say(name: string, detail: unknown): void {
  host?.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
}

/** Draw the spec, attaching it on the first draw, narrower where the renderer drew it wider. */
function draw(): void {
  const box = figureBox.value
  const drawn = spec.value
  if (plot === null || box === null) {
    return
  }
  if (drawn === null) {
    handle?.dispose()
    handle = null
    box.replaceChildren()
    return
  }
  try {
    if (handle === null) {
      handle = plot.attachFigure(box, plot.plot, drawn, { select: false, toggle: false })
      adoptFigureStyle(host?.shadowRoot ?? null)
    } else {
      handle.update(drawn)
    }
  } catch {
    failure.value = 'renderer'
    return
  }
  previous = { ...previous, ...drawnAxes(drawn) }
  const size = (drawn.fonts as { tick?: unknown } | undefined)?.tick
  if (typeof size === 'number') {
    rooms = { ...rooms, [size]: { ...rooms[size], ...plotRooms(drawn) } }
  }
  nameMarks(box)
  const wider = drawnOverflow(box, drawnWidth.value)
  if (wider > 0 && drawnWidth.value - overflow.value - wider >= MIN_WIDTH) {
    overflow.value += wider
  }
}

/**
 * Get the name of a failed value of the scan: its value, its word and the line of its failure,
 * e.g. `resection 0.9 refused: The simulation endpoint refused the request: …`.
 *
 * @param one the failed value
 * @returns the name, which its tooltip and the list for a screen reader give
 */
function markName(one: FailedValue): string {
  return `${one.label} ${one.word}: ${one.line}`
}

/**
 * Name the drawing and the marks of its failed values. The renderer draws the figure as one
 * image (`role="img"`, whose children a screen reader does not read), which gets the name of the
 * plots; a mark gets its name as a tooltip (`<title>`), and a screen reader reads the failed
 * values in the list beside the drawing.
 *
 * @param box the box the figure is drawn in
 */
function nameMarks(box: HTMLElement): void {
  const declared = declaration.value
  if (declared === null) {
    return
  }
  box.querySelector(':scope > svg')?.setAttribute('aria-label', figureName.value)
  for (const plotted of declared.plots) {
    if (plotted.kind !== 'box') {
      continue
    }
    for (const one of failed.value) {
      const mark = box.querySelector(`[data-element="${markId(plotted.scalar, one.index)}"]`)
      if (mark === null) {
        continue
      }
      const title = mark.querySelector(':scope > title') ?? document.createElementNS(SVG, 'title')
      title.textContent = markName(one)
      mark.prepend(title)
    }
  }
}

/**
 * Take the outcome of a value of the scan of a state: drawn when the state is still the one on
 * its way, dropped otherwise. It never throws, since it is called back by the queue.
 *
 * @param controller the controller of the state
 * @param slot the outcome
 * @param index the position of the value in the scan
 */
function settle(controller: AbortController, slot: PopulationSlot, index: number): void {
  try {
    if (flight !== controller || controller.signal.aborted) {
      return
    }
    const next = slots.value.slice()
    next[index] = slot
    slots.value = next
    if (slot.kind === 'answer') {
      say('sbmlsim-result', {
        panel: props.panel,
        provenance: slot.answer.provenance,
        spec_hash: slot.answer.spec_hash,
      })
    }
  } catch {
    // an outcome which cannot be taken leaves its slot empty, and the queue goes on
  }
}

/** Run the patients at every value of the scan at the state of the knobs. */
async function simulate(): Promise<void> {
  const declared = declaration.value
  if (declared === null || failure.value === 'renderer' || failure.value === 'summaries') {
    return
  }
  flight?.abort()
  const controller = new AbortController()
  flight = controller
  const values = declared.scan.values
  const knobs = state.value
  const variant = props.variant
  keptLines.value = failureLines.value
  slots.value = values.map(() => null)
  failure.value = null
  failedReason.value = null
  pending.value = true
  try {
    await runQueue(
      values,
      (value) =>
        client.value.simulatePopulation(
          props.model,
          props.panel,
          populationRequest(declared, knobs, value, variant),
          controller.signal,
        ),
      POPULATION_CONCURRENCY,
      controller.signal,
      (slot, _value, index) => {
        settle(controller, slot, index)
      },
    )
  } catch {
    // a queue which a new state stopped: the new state draws
  } finally {
    if (flight === controller) {
      flight = null
      pending.value = false
      keptLines.value = []
      const refused = slots.value.find((one) => one?.kind === 'failure')
      if (refused?.kind === 'failure') {
        say('sbmlsim-error', failureDetail(refused.failure, refused.reason))
      }
    }
  }
}

/** Read the declaration and the renderer, draw the empty plots and run. */
async function load(): Promise<void> {
  flight?.abort()
  const controller = new AbortController()
  flight = controller
  pending.value = true
  try {
    const [declared, found] = await Promise.all([
      client.value.population(props.model, props.panel, controller.signal, props.variant),
      rendererWithin(Math.max(props.timeout, MIN_RENDERER_WAIT), controller.signal),
    ])
    if (flight !== controller) {
      return
    }
    plot = found
    failure.value = found === null ? 'renderer' : drawsPopulations(found) ? null : 'summaries'
    failedReason.value = null
    slots.value = declared.scan.values.map(() => null)
    previous = {}
    rooms = {}
    keptLines.value = []
    declaration.value = declared
  } catch (error) {
    if (flight !== controller) {
      return
    }
    const kind = failureKind(error)
    if (kind !== 'aborted') {
      failure.value = kind
      failedReason.value = failureReason(error)
      say('sbmlsim-error', failureDetail(kind, failedReason.value))
    }
    return
  } finally {
    if (flight === controller) {
      flight = null
      pending.value = false
    }
  }
  await nextTick()
  draw()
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

/** Stop every request. */
function freeze(): void {
  flight?.abort()
  flight = null
  pending.value = false
}

/** Put every knob back to its default, an optional one unknown. */
function reset(): void {
  if (!pristine.value) {
    own.value = {}
    known.value = {}
    void simulate()
  }
}

/** The answers of the state drawn, a copy, in the order of the scan; `null` for a value without. */
function result(): (PopulationResponse | null)[] {
  return slots.value.map((one) => (one?.kind === 'answer' ? structuredClone(one.answer) : null))
}

/** Take a movement of a control; a release runs. */
function onKnob(axis: PanelAxis, value: number, release: boolean): void {
  own.value = { ...own.value, [axis.id]: value }
  if (release) {
    void simulate()
  }
}

/** Take a flip of the switch of the unknown state of an optional knob: a new state, one run. */
function onUnknown(axis: PanelAxis, unknown: boolean): void {
  known.value = { ...known.value, [axis.id]: !unknown }
  void simulate()
}

watch(spec, draw, { flush: 'post' })

// another variant has its own declaration
watch(
  () => props.variant,
  () => {
    if (active.value) {
      freeze()
      slots.value = []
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
          overflow.value = 0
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
  handle?.dispose()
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
        aria-label="Settings of the patients"
        @keydown="keepControlKeys($event)"
      >
        <KnobControl
          v-for="axis of shownAxes"
          :key="axis.id"
          :axis="axis"
          :value="ownValue(own, axis.id) ?? axis.default"
          :unknown="isUnknown(axis)"
          :min-chars="readoutRoom"
          :disabled="declaration === null"
          @input="onKnob(axis, $event, false)"
          @change="onKnob(axis, $event, true)"
          @unknown="onUnknown(axis, $event)"
        />
        <div class="options">
          <div class="control-line">
            <ResetButton :disabled="declaration === null" :idle="pristine" @reset="reset()" />
          </div>
        </div>
      </div>
      <div ref="frame" part="figure" class="figure" :class="{ narrow }">
        <p
          part="progress"
          class="progress separated"
          :class="{ hidden: progressItems.length === 0 }"
          aria-live="polite"
        >
          <span class="separated-parts"
            ><template v-for="(one, index) in progressItems" :key="index"
              ><template v-if="index > 0">{{ ' ' }}</template
              ><span class="separated-part">{{ one }}</span></template
            ></span
          >
        </p>
        <!-- busy while the requests run: the progress line above is outside, so its updates are
             announced -->
        <div
          class="plots restyled"
          :style="{ minHeight: `${String(reserved)}px` }"
          :aria-busy="pending ? 'true' : 'false'"
        >
          <div ref="figureBox" class="drawn"></div>
          <!-- the failed values for a screen reader, which reads the drawing as one image and
               none of its marks -->
          <ul
            v-if="failed.length > 0"
            class="visually-hidden"
            aria-label="Values without an answer"
          >
            <li v-for="one of failed" :key="one.index">{{ markName(one) }}</li>
          </ul>
        </div>
      </div>
    </div>
    <div part="foot" class="foot">
      <!-- the lines of the state before, kept while the next state runs, are no alert and are
           hidden from a screen reader, which hears a failure when it is new; a line of their own
           key, so a new failure is a new alert -->
      <p
        v-for="(line, index) in failureLines"
        :key="`${failuresKept ? 'kept' : 'now'}-${String(index)}`"
        class="error"
        :class="{ kept: failuresKept }"
        :role="failuresKept ? undefined : 'alert'"
        :aria-hidden="failuresKept ? 'true' : undefined"
      >
        {{ line }}
      </p>
      <!-- the line of the run keeps its room before an answer, so the element keeps its height
           when the first answer arrives and when a release clears the answers -->
      <p
        class="provenance separated run-line"
        :class="{ hidden: runLine.length === 0 }"
        :aria-hidden="runLine.length === 0 ? 'true' : undefined"
      >
        <span class="separated-parts"
          ><template v-for="(one, index) in runLine" :key="index"
            ><template v-if="index > 0">{{ ' ' }}</template
            ><span class="provenance-part separated-part">{{ one }}</span></template
          ><span v-if="runLine.length === 0" class="separated-part">&nbsp;</span></span
        >
      </p>
    </div>
  </div>
</template>

<!-- the styles of the files the parts share, imported by one block (`SbmlsimMapPanel.ce.vue`) -->
<style>
@import './part.css';
@import './separated.css';
@import './theme.css';

/* a text a screen reader reads and the page does not show */
.visually-hidden {
  position: absolute;
  overflow: hidden;
  clip-path: inset(50%);
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
}

/* the box of the plots holds the list of their failed values */
.plots {
  position: relative;
}

/* the progress line above the plots: the values of the scan which answered, the refused ones and
   the failed patients, in the type of the line of a run; it keeps its line before the first
   state, so the plots do not move when it appears */
.progress {
  min-height: calc(var(--_font-size-small) * 1.45);
  margin: 0;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
}

/* the lines of the failures of the state before, while the next state runs: in the soft text of
   the scheme and in italics, which reads as of before at a contrast of text (4.5:1 and more in
   either scheme), where an opacity of the colour of an error would fall below it */
.error.kept {
  color: var(--_fg-soft);
  font-style: italic;
}

.progress.hidden,
.run-line.hidden {
  visibility: hidden;
}
</style>
