<script setup lang="ts">
/*
 * `<sbmlsim-live-figure>`: a live figure of a model (`livefigure/2`).
 *
 * A live figure is a figure of a simulation experiment whose curves a page simulates: its spec
 * `figure/1` is the spec of the static figure without the data of its bound elements, which the
 * runs of its simulations fill in. The element draws the spec with the renderer of sbmlsim-core,
 * which the page registers (`registerRenderer`), so the live figure and the static figure are one
 * drawing; the study data and every element no simulation draws are drawn as the experiment drew
 * them, before the first run as well.
 *
 * Its knobs are the ones of its declaration, drawn by the element unless its host owns them
 * (`values`, as a panel takes them), and a release of a control runs every simulation of the
 * figure at that state of the knobs on the endpoint, a pool of workers of the page for an
 * endpoint `local:<name>`; the answer is written into the bound elements and the figure is drawn
 * again with its legend, its toggles and its read-out kept.
 *
 * The figure is laid out for the width of the element: its fonts at their sizes, smaller in a
 * narrow box and never below 11 px, and on a phone its plots one below the other. The element
 * reserves the height of the figure before anything has arrived.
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
import type { FigureSpec, LiveDeclaration, LiveSimulateResponse, PanelAxis } from './contract'
import KnobControl from './KnobControl.ce.vue'
import { iconGutter } from './icons'
import { drawableKnob, keepControlKeys, ownValue, sameValue } from './knob'
import { filledSpec, fittedSpec } from './live'
import { NARROW } from './map'
import {
  DEFAULT_HEADING,
  drawnOverflow,
  givenHead,
  headingTagOf,
  hostedValues,
  requestValues,
  runItems,
} from './part'
import { adoptFigureStyle, rendererWithin } from './renderer'
import type { FigureHandle, Renderer } from './renderer'
import ResetButton from './ResetButton.ce.vue'

type ThemeName = 'auto' | 'light' | 'dark'

/** The message of a page which registered no renderer of the figures, or a broken one. */
const NO_RENDERER = 'The figure cannot be drawn in this page.'

/** The event a live figure says the columns of plots of its declaration with. */
const LAYOUT_EVENT = 'sbmlsim-layout'

/**
 * Get the columns of plots a spec of a figure is laid out in.
 *
 * @param spec the spec
 * @returns the columns of its grid, at least 1
 */
function declaredColumns(spec: FigureSpec): number {
  const grid = (spec as { grid?: { columns?: unknown } }).grid
  const columns = typeof grid?.columns === 'number' ? grid.columns : 1
  return Number.isFinite(columns) && columns > 1 ? Math.floor(columns) : 1
}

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
  /** The id of the live figure. */
  panel: { type: String, default: '' },
  /** The variant whose declaration it is, the default one without. */
  variant: { type: String, default: '' },
  /** The knobs the host owns, a JSON object of knob id to value. */
  values: { type: String, default: undefined },
  /** The head the app gives before the declaration is read, a JSON object. */
  head: { type: String, default: undefined },
  /** `light`, `dark` or `auto`, the scheme of the page. */
  theme: { type: String as PropType<ThemeName>, default: 'auto' },
  /** The milliseconds a request may take. */
  timeout: { type: Number, default: DEFAULT_TIMEOUT },
  /** The level of the title. */
  headingLevel: { type: Number, default: DEFAULT_HEADING },
  /** Whether the figure starts itself. */
  auto: { type: Boolean, default: false },
  /**
   * Whether the figure is drawn as one card of a wall of readouts, without the line of its run,
   * which the page says for every card at once (the shell of an app on a page of small panels).
   * It still shows its errors.
   */
  compact: { type: Boolean, default: false },
})

const host = useHost()
const box = useTemplateRef<HTMLElement>('box')
const frame = useTemplateRef<HTMLElement>('frame')

/** The declaration, `null` until it was read. */
const declaration = shallowRef<LiveDeclaration | null>(null)
/** The answer of the last run, `null` before the first one. */
const answer = shallowRef<LiveSimulateResponse | null>(null)
/** Whether a run is on its way. */
const pending = ref(false)
/** What failed, `null` for nothing. */
const failure = ref<FailureKind | 'renderer' | null>(null)
/** The reason the endpoint gave for the failure, `null` for none (`plainReason`). */
const failedReason = ref<string | null>(null)
/** The values of the knobs the figure draws, by their ids. */
const own = ref<Record<string, number>>({})
/** The width of the figure, in px. */
const width = ref(0)
/** Whether the figure was started. */
const active = ref(false)

let plot: Renderer | null = null
let handle: FigureHandle | null = null
let flight: AbortController | null = null
/** Whether the declaration is being read, whose first run the read starts itself. */
let loading = false

const client = computed(() => new PanelClient(props.endpoint, props.timeout))

const headingTag = computed(() => headingTagOf(props.headingLevel))

/** The head shown: the declaration's, else the one the app gives. */
const shownHead = computed(() => {
  const declared = declaration.value
  if (declared !== null) {
    return { title: declared.figure.title, subtitle: givenHead(props.head)?.subtitle ?? '' }
  }
  return givenHead(props.head) ?? { title: '', subtitle: '' }
})

/** The knobs of the figure which can be drawn. */
const axes = computed<PanelAxis[]>(() =>
  (declaration.value?.axes ?? []).filter((one: unknown) => drawableKnob(one)),
)

/** The knobs the host owns. */
const hosted = computed(() => hostedValues(props.values))

/** The knobs the figure draws a control of. */
const shownAxes = computed(() => axes.value.filter((one) => !Object.hasOwn(hosted.value, one.id)))

/** Whether every knob the figure draws is at its default. */
const pristine = computed(() =>
  shownAxes.value.every((one) =>
    sameValue(ownValue(own.value, one.id) ?? one.default, one.default),
  ),
)

/** The width of the box of the figure. */
const boxWidth = computed<number>(() => (width.value > 0 ? width.value : DEFAULT_WIDTH))

/** The px a legend right of a plot widened the figure by, which it is drawn narrower by. */
const overflow = ref(0)

/**
 * Whether the legends go below the figure, which is then drawn at the width of its box: where a
 * figure drawn narrower by its legends beside its plots would be narrower than `NARROW`, a width
 * at which a figure is laid out for a phone, the legends go below and the figure fills its box.
 */
const legendBelow = ref(false)

/** The width the spec of the figure asks for, the box less what its legends widen it by. */
const drawnWidth = computed<number>(() =>
  Math.max(MIN_WIDTH, boxWidth.value - 2 - (legendBelow.value ? 0 : overflow.value)),
)

/** The spec drawn: the declaration's with the curves of the last run, fitted to the width. */
const spec = computed(() => {
  const declared = declaration.value
  if (declared === null) {
    return null
  }
  return fittedSpec(
    filledSpec(declared.spec, answer.value?.elements ?? null),
    drawnWidth.value,
    legendBelow.value,
  )
})

/** The items of the line of the run. */
const runLine = computed<string[]>(() => {
  const one = answer.value
  return one === null ? [] : runItems(one.provenance, one.spec_hash)
})

/** The simulations of the last run which failed, as a reader reads them. */
const failedText = computed<string>(() => {
  const failed = answer.value?.status.failed ?? []
  if (failed.length === 0) {
    return ''
  }
  return failed.length === 1
    ? 'One simulation of the figure did not run at these settings; its curves are not drawn.'
    : `${String(failed.length)} simulations of the figure did not run at these settings; their curves are not drawn.`
})

/** The message of what failed, empty for nothing. */
const failureText = computed<string>(() => {
  const kind = failure.value
  if (kind === null) {
    return ''
  }
  return kind === 'renderer' ? NO_RENDERER : failureLine(kind, failedReason.value)
})

/** Draw the spec, attaching it on the first draw. */
function draw(): void {
  const target = box.value
  const next = spec.value
  if (plot === null || target === null || next === null) {
    return
  }
  try {
    if (handle === null) {
      handle = plot.attachFigure(target, plot.plot, next)
      adoptFigureStyle(host?.shadowRoot ?? null)
    } else {
      handle.update(next)
    }
    const wider = drawnOverflow(target, boxWidth.value - 2)
    if (wider > 0 && !legendBelow.value) {
      if (drawnWidth.value - wider >= NARROW) {
        overflow.value += wider
      } else {
        // beside its plots the legends leave a figure of a phone: they go below a figure which
        // fills the box instead
        legendBelow.value = true
      }
    }
  } catch {
    failure.value = 'renderer'
  }
}

/** Run every simulation of the figure at the state of its knobs. */
async function simulate(): Promise<void> {
  if (declaration.value === null) {
    return
  }
  flight?.abort()
  const controller = new AbortController()
  flight = controller
  pending.value = true
  try {
    const body = {
      values: requestValues(axes.value, hosted.value, own.value),
      ...(props.variant === '' ? {} : { variant: props.variant }),
    }
    const one = await client.value.simulateLive(props.model, props.panel, body, controller.signal)
    if (flight !== controller) {
      return
    }
    answer.value = one
    failure.value = plot === null ? 'renderer' : null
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
    }
  }
}

/** Read the declaration and the renderer, draw the figure and run. */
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
      client.value.live(props.model, props.panel, controller.signal, props.variant),
      rendererWithin(Math.max(props.timeout, MIN_RENDERER_WAIT), controller.signal),
    ])
    if (flight !== controller) {
      return
    }
    declaration.value = declared
    plot = found
    // the columns of plots the figure is laid out in, so a host gives a figure of several of them
    // the width they need instead of a column in which they go one below the other
    host?.dispatchEvent(
      new CustomEvent(LAYOUT_EVENT, {
        detail: { panel: props.panel, columns: declaredColumns(declared.spec) },
        bubbles: true,
        composed: true,
      }),
    )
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
  draw()
  // the values of the host from here on are a state of their own
  loading = false
  await simulate()
}

/** Start the figure, or lift a freeze. */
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

/** Put every knob the figure draws back to its default. */
function reset(): void {
  if (!pristine.value) {
    own.value = {}
    void simulate()
  }
}

/** The answer of the last run, a copy, `null` before the first one. */
function result(): LiveSimulateResponse | null {
  return answer.value === null ? null : structuredClone(answer.value)
}

/** Take a movement of an own control; a release runs. */
function onKnob(axis: PanelAxis, value: number, release: boolean): void {
  own.value = { ...own.value, [axis.id]: value }
  if (release) {
    void simulate()
  }
}

watch(spec, draw, { flush: 'post' })

// a change of the knobs of the host is a new state: one run
watch(
  () => JSON.stringify(requestValues(axes.value, hosted.value, {})),
  (now, before) => {
    if (active.value && !loading && declaration.value !== null && now !== before) {
      void simulate()
    }
  },
)

watch(
  () => props.variant,
  () => {
    if (active.value) {
      answer.value = null
      void load()
    }
  },
)

const resized =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => {
        const measured = entries[0]?.contentRect.width ?? 0
        if (measured > 0 && Math.abs(measured - width.value) >= 1) {
          width.value = Math.floor(measured)
          overflow.value = 0
          legendBelow.value = false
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
      const measured = one.getBoundingClientRect().width
      if (measured > 0) {
        width.value = Math.floor(measured)
      }
    }
  },
  { flush: 'post' },
)

onMounted(() => {
  if (props.auto) {
    void activate()
  }
})

onBeforeUnmount(() => {
  freeze()
  resized?.disconnect()
  handle?.dispose()
})

defineExpose({ activate, freeze, reset, result })
</script>

<template>
  <div v-if="active" part="panel" class="panel">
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
      <div ref="frame" part="figure" class="figure" :aria-busy="pending ? 'true' : 'false'">
        <div
          class="paper"
          :class="{ waiting: pending && answer !== null }"
          :style="{ minHeight: `${String(spec?.height ?? 0)}px` }"
        >
          <div ref="box" class="drawn"></div>
        </div>
      </div>
    </div>
    <!-- a compact figure has a foot for an error alone, so its card ends under its figure -->
    <div v-if="!props.compact || failureText !== '' || failedText !== ''" part="foot" class="foot">
      <p v-if="failureText !== ''" class="error" role="alert">{{ failureText }}</p>
      <p v-else-if="failedText !== ''" class="error" role="status">{{ failedText }}</p>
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
</style>
