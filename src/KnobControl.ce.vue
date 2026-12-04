<script setup lang="ts">
/*
 * The control of one knob: its label, and a slider with its value or a select
 * of its choices. A range knob with named stops - the stages of a renal
 * impairment over a clearance - draws a select of its stops above its slider:
 * the two are one control under one visible label, the slider named by the
 * label and the select by the label and the words `named value`, both
 * reachable with the keyboard. Picking a stop moves the slider to it, and a
 * slider moved onto a stop shows that stop in the select; a value which is no
 * stop shows the entry `custom`, which is drawn only then and cannot be
 * picked. A range knob without stops is drawn as it always was.
 *
 * The slider moves freely (`step="any"`), so its thumb sits exactly at the
 * value of the knob, a stop or a default which lies on no ladder of steps
 * included, and the control puts a drag onto the knob itself: onto the nearest
 * value of the ladder of its step or a declared value (`nearestValue`), and the
 * keys onto the next one (`keyedValue`).
 *
 * It is the one control of a knob wherever the knob is drawn, inside a panel
 * and above the grid of an app (`SbmlsimApp.ce.vue`), so a reader cannot tell
 * from the control which element drew it. It is a component of the element
 * which draws it and no custom element of its own: it lives in the shadow root
 * of that element, which takes its stylesheet in with it (`*.ce.vue`), so its
 * label points at its input inside one root.
 *
 * An optional knob (a knob of a population panel whose value may not be known,
 * e.g. a liver volume which was not measured) draws a switch `unknown` on the
 * line of its label, beside its control: on, the default, the knob is unknown,
 * its control takes no movement and its readout is empty, since the switch
 * beside its label says `unknown` once; off, it is known at the value of its
 * control, its lower bound as any other, which the readout shows in the room
 * it kept, so nothing moves when the switch flips. The switch
 * is named by the label of the knob and the word `unknown`.
 *
 * A knob which names an icon (`PanelAxis.icon`, one of `KNOB_ICONS`) draws it
 * left of its label, in the colour of the label and as high as about its
 * capitals, centred on them, so a reader sees what the knob changes - a liver,
 * a pump - before reading it. The icon is an image named by its name, e.g.
 * `blood flow`, which takes no focus and leaves the name of the control the
 * label alone; a knob without an icon, or with a name this library does not
 * know, draws its label as it always did, with no room kept for one.
 *
 * A knob a page may scan (`AppPage.scan`) draws a scan button at the end of the line of its label,
 * an icon of curves which part (`ScanIcon.ce.vue`) named `scan` and the label of the knob, which
 * says whether the scan is on (`aria-pressed`): a press switches the scan of the knob on, or off
 * where it is on, and says so (`scan`); its owner decides what is scanned. While the page scans a
 * range knob, its slider shows the values of the scan as marks on its track, each in the colour
 * the figures draw the value in, in place of a thumb at a value no figure draws.
 *
 * Where its owner asks for them (`ticks`), the named stops of a range knob are named one way, never
 * twice. Where every two of them are at least `TICK_TARGET` apart on the travel of the thumb, they
 * are ticks under the slider and no select: each tick a target of its own which a click moves the
 * knob to, labelled with the label of its stop (its number alone where the label is the number and
 * the unit the label of the knob names), and where not every label fits, the first and the last
 * stop and then the stop farthest from those taken keep theirs (`thinnedLabels`), the others their
 * tick; the arrow keys move the slider from stop to stop. Where stops lie closer, a phone or dense
 * stops, the select of the stops names every one and the slider draws no ticks. The ticks are no
 * control of their own for a screen reader, which hears the stop in the value of the slider.
 *
 * It holds no state: it shows the value it is given and says what a reader did,
 * `input` while a slider is dragged and `change` when it is released or a
 * choice is picked, which is the difference between reading a grid and asking
 * for a run, and `unknown` when the switch of an optional knob is flipped.
 */

import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { PropType } from 'vue'

import type { PanelAxis, PanelChoice } from './contract'
import KnobIcon from './KnobIcon.ce.vue'
import ScanIcon from './ScanIcon.ce.vue'
import { iconOf } from './icons'
import {
  KNOB_DIGITS,
  choiceAt,
  controlValue,
  keyedValue,
  knobLabel,
  nearestValue,
  sameValue,
  readoutChars,
  readoutText,
  stopsOf,
  thinnedLabels,
  thumbCentres,
  stopNumber,
  tickLabelBoxes,
  tickText,
  ticksFit,
} from './knob'

/** The value of the entry of the select of the stops which says the value is no stop. */
const CUSTOM = 'custom'
/** The value a select shows while the page scans its knob, which no value of a knob is. */
const SCANNED = 'scanned'
/** What the readout of an optional knob says while its value is unknown. */
const UNKNOWN = 'unknown'

const props = defineProps({
  /** The knob. */
  axis: { type: Object as PropType<PanelAxis>, required: true },
  /** The value the control shows, in the unit of the knob. */
  value: { type: Number, required: true },
  /** Whether the control takes no movement, e.g. of a frozen panel. */
  disabled: { type: Boolean, default: false },
  /** The id of a text which says what the control sets, none without. */
  describedBy: { type: String, default: undefined },
  /**
   * Whether the page scans the knob: the control takes no movement and shows that the knob is
   * scanned in place of a value, since the figures draw every value of the scan and none of them
   * is the value of the control.
   */
  scanned: { type: Boolean, default: false },
  /**
   * Other values the knob is set to, e.g. by the examples of a page, which the readout of a range
   * knob reserves its width for as for the values of its slider.
   */
  more: { type: Array as PropType<number[]>, default: () => [] },
  /**
   * Whether an optional knob is unknown: its control takes no movement and its readout is empty,
   * the switch saying `unknown`. Ignored for a knob which is not optional, whose value is always
   * known.
   */
  unknown: { type: Boolean, default: false },
  /** Whether the page may scan the knob, which draws its scan button. */
  scannable: { type: Boolean, default: false },
  /**
   * The values of the scan of the knob while it is on, each with the colour the figures draw it
   * in, which the slider of a range knob shows as marks on its track; none without.
   */
  marks: { type: Array as PropType<ScanMark[]>, default: () => [] },
  /** Whether the named stops of a range knob are drawn as ticks with labels under its slider. */
  ticks: { type: Boolean, default: false },
  /**
   * Whether the label keeps the room of an icon where the knob has none: the knob is one of a
   * group some knobs of which have an icon (`iconGutter`), so the texts of their labels line up.
   */
  gutter: { type: Boolean, default: false },
})

/** A value of a scan the slider marks: the value and its colour. */
export interface ScanMark {
  /** The value, in the unit of the knob. */
  value: number
  /** The colour the figures draw it in, any colour of CSS. */
  colour: string
}

const emit = defineEmits<{
  /** The slider is being dragged to a value. */
  input: [value: number]
  /** The slider was released at a value, or a choice was picked. */
  change: [value: number]
  /** The switch of an optional knob was flipped: whether the knob is unknown now. */
  unknown: [on: boolean]
  /** The scan button was pressed: the scan of the knob on, or off where it is on. */
  scan: []
}>()

/**
 * Get the place of a value on the slider of the knob, from 0 at its minimum to 1 at its maximum,
 * clamped, which a mark and a tick are drawn at.
 *
 * @param value the value
 * @returns the share of the track
 */
function shareOf(value: number): number {
  const low = props.axis.min ?? 0
  const high = props.axis.max ?? 1
  return high > low ? Math.min(1, Math.max(0, (value - low) / (high - low))) : 0
}

/**
 * Get the style which places a mark or a tick on the track of the slider: the centre of the thumb
 * at that value, which travels from the margin of the slider and half a thumb inside one end to
 * as far inside the other (`--_inset`).
 *
 * @param value the value
 * @returns the style
 */
function placed(value: number): Record<string, string> {
  return {
    left: `calc(var(--_inset) + (100% - 2 * var(--_inset)) * ${String(shareOf(value))})`,
  }
}

/** The name of the scan button: `scan` and the label of the knob without its unit. */
const scanName = computed<string>(() => `scan ${props.axis.label}`)

/** The title of the scan button, which says what a press does. */
const scanTitle = computed<string>(() =>
  props.scanned
    ? `Switch the scan of ${props.axis.label} off`
    : `Scan ${props.axis.label}: a curve per value`,
)

/** Whether the line of the label is a head with a switch or a button beside the label. */
const headed = computed<boolean>(() => props.axis.optional === true || props.scannable)

/** The value the slider is dragged to, `null` while it shows the value it is given. */
const dragged = ref<number | null>(null)

// a value given is the one the slider shows
watch(
  () => props.value,
  () => {
    dragged.value = null
  },
)

/** The track of the slider, whose width decides whether the stops are ticks. */
const trackBox = useTemplateRef<HTMLElement>('trackBox')

/** The width of the track of the slider as it is laid out, 0 before it is. */
const trackWidth = ref(0)

/** The width of the thumb of the slider (`--_thumb` of `range.css`), 16px where it is not read. */
const thumbWidth = ref(16)

/** The margin of the slider inside its track, as `.knob-row input` sets it. */
const SLIDER_MARGIN = 2

/** The share of the track of every named stop of a range knob. */
const stopShares = computed<number[]>(() => stopsOf(props.axis).map((one) => shareOf(one.value)))

/** The centre of the tick of every named stop, in px from the start of the track. */
const stopCentres = computed<number[]>(() =>
  thumbCentres(stopShares.value, trackWidth.value - 2 * SLIDER_MARGIN, thumbWidth.value).map(
    (one) => one + SLIDER_MARGIN,
  ),
)

/**
 * The stops the slider draws as ticks: where its owner asks for them and every two of them are a
 * target apart on the track as it is laid out; none before it is, and none where they are closer,
 * where the select of the stops names them.
 */
const ticked = computed<PanelChoice[]>(() =>
  props.ticks && props.axis.kind === 'range' && trackWidth.value > 0 && ticksFit(stopCentres.value)
    ? stopsOf(props.axis)
    : [],
)

/** Whether the select of the stops is drawn: for a knob with stops which are no ticks. */
const stopsSelect = computed<boolean>(() => stops.value.length > 0 && ticked.value.length === 0)

/** The box of the labels of the ticks, whose overlaps are measured. */
const ticksBox = useTemplateRef<HTMLElement>('ticksBox')

/**
 * The positions of the labels of the ticks which are left out, since they would run into a label
 * drawn before them (`thinnedLabels`); a state of the control, so a render of its classes keeps it.
 */
const crowded = ref<number[]>([])

/** The width of the label of every tick as it is laid out, in px; empty before they are. */
const labelWidths = ref<number[]>([])

/**
 * Where the label of every tick is drawn, in px from the start of the track: centred on its tick
 * and shifted inside the track where it would reach past one of its ends (`tickLabelBoxes`); empty
 * before the labels are laid out, when they are aligned by their share of the track (`tickAlign`).
 */
const labelBoxes = computed<[number, number][]>(() =>
  labelWidths.value.length === ticked.value.length && trackWidth.value > 0
    ? tickLabelBoxes(
        stopCentres.value,
        labelWidths.value,
        SLIDER_MARGIN,
        trackWidth.value - SLIDER_MARGIN,
      )
    : [],
)

/**
 * Get the width of an element as it is laid out, in the px of the page and not of a transform of
 * one of its ancestors (a slide which scales the app), which a box of the client is.
 *
 * @param element the element
 * @returns its width, 0 for an element which is not laid out
 */
function laidOutWidth(element: HTMLElement): number {
  const width = parseFloat(getComputedStyle(element).width)
  return Number.isFinite(width) ? width : 0
}

/**
 * Measure the track and the thumb of the slider and the labels of its ticks, shift a label which
 * would reach past an end of the track inside it, and leave out the labels of the ticks which do
 * not fit beside the others, so the labels never overlap and never leave the track however narrow
 * the slider is. A label left out keeps its box, so the labels are measured whatever was left out
 * before, and where they are drawn is computed from their widths and their ticks, never read back
 * from where they were drawn.
 */
function fitTicks(): void {
  const track = trackBox.value
  if (track !== null) {
    const width = laidOutWidth(track)
    if (width > 0 && Math.abs(width - trackWidth.value) >= 0.5) {
      trackWidth.value = width
    }
    const input = track.querySelector('input')
    const thumb =
      input === null ? Number.NaN : parseFloat(getComputedStyle(input).getPropertyValue('--_thumb'))
    if (Number.isFinite(thumb) && thumb > 0 && thumb !== thumbWidth.value) {
      thumbWidth.value = thumb
    }
  }
  const box = ticksBox.value
  if (box === null) {
    return
  }
  const widths: number[] = []
  for (const label of box.querySelectorAll<HTMLElement>('.knob-tick-label')) {
    const width = laidOutWidth(label)
    if (width === 0) {
      // not laid out yet, e.g. in a page which is hidden: measured again when it is
      return
    }
    widths.push(width)
  }
  const before = labelWidths.value
  if (
    widths.length !== before.length ||
    widths.some((one, index) => Math.abs(one - (before[index] ?? 0)) >= 0.5)
  ) {
    labelWidths.value = widths
  }
  const boxes = tickLabelBoxes(
    stopCentres.value,
    widths,
    SLIDER_MARGIN,
    trackWidth.value - SLIDER_MARGIN,
  )
  const kept = thinnedLabels(stopCentres.value, boxes)
  const left = boxes.map((_, index) => index).filter((index) => !kept.has(index))
  if (left.join() !== crowded.value.join()) {
    crowded.value = left
  }
}

const ticksResized =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(() => {
        fitTicks()
      })

// other stops are other labels, and a font which arrives late another width of them
watch(ticked, () => {
  void nextTick(fitTicks)
})

for (const box of [trackBox, ticksBox]) {
  watch(box, (now, before) => {
    if (before) {
      ticksResized?.unobserve(before)
    }
    if (now) {
      ticksResized?.observe(now)
      void nextTick(fitTicks)
    }
  })
}

onMounted(() => {
  for (const box of [trackBox.value, ticksBox.value]) {
    if (box !== null) {
      ticksResized?.observe(box)
    }
  }
  fitTicks()
  // a font which arrives after the first layout is another width of the labels; a page whose
  // document has no font set, or a stub of one, measures them as they are
  const fonts = (document as { fonts?: { ready?: Promise<unknown> } }).fonts
  if (props.ticks && stops.value.length > 0 && fonts?.ready !== undefined) {
    void fonts.ready.then(fitTicks)
  }
})

onBeforeUnmount(() => {
  ticksResized?.disconnect()
})

/**
 * Get where the label of a tick is aligned to its tick before the labels are laid out: at its
 * start at the minimum end of the track, at its end at the maximum end, centred anywhere else.
 * Once they are, every label is placed by its width (`labelPlace`).
 *
 * @param value the value of the stop
 * @returns the class of its alignment
 */
function tickAlign(value: number): string {
  const share = shareOf(value)
  return share <= 0.08 ? 'start' : share >= 0.92 ? 'end' : 'middle'
}

/**
 * Get the style which places the label of a tick where `labelBoxes` puts it, relative to its tick.
 *
 * @param index the position of the stop among the ticks
 * @returns the style, none before the labels are laid out
 */
function labelPlace(index: number): Record<string, string> {
  const placedBox = labelBoxes.value[index]
  const centre = stopCentres.value[index]
  if (placedBox === undefined || centre === undefined) {
    return {}
  }
  return { left: `${String(placedBox[0] - centre)}px`, right: 'auto', transform: 'none' }
}

/**
 * Move the knob to a stop a reader clicked under the slider.
 *
 * @param value the value of the stop
 */
function pickTick(value: number): void {
  if (locked.value || sameValue(value, props.value)) {
    return
  }
  emit('input', value)
  emit('change', value)
}

/**
 * The accessible name of a control of a knob with an icon: its label. The image of the icon is in
 * the label, which would add its name to the name of the control; the control is named by the
 * label as it is written instead, as the control of a knob without an icon is.
 */
const controlName = computed<string | undefined>(() =>
  iconOf(props.axis.icon) === null ? undefined : knobLabel(props.axis),
)

/** Whether the knob may be unknown, which draws the switch. */
const optional = computed<boolean>(() => props.axis.optional === true)

/** Whether the knob is unknown now: an optional knob whose switch is on. */
const unknownNow = computed<boolean>(() => optional.value && props.unknown)

/** Whether the control takes no movement. */
const locked = computed<boolean>(() => props.disabled || props.scanned || unknownNow.value)

/** What the readout and the slider say in place of a value, empty for the value itself. */
const instead = computed<string>(() => (props.scanned ? SCANNED : unknownNow.value ? UNKNOWN : ''))

/**
 * What the readout of a range knob shows: `scanned` while the page scans the knob, nothing while
 * an optional knob is unknown, which the switch beside its label says once, else the value.
 */
const readout = computed<string>(() => {
  if (props.scanned) {
    return SCANNED
  }
  if (unknownNow.value) {
    return ''
  }
  // at a stop named by its number, the readout is that number, as its tick writes it: a stop of
  // `4400 mg` at 4395.9 mg reads `4400` beside its tick and not `4396`; a number longer than the
  // readout of the value would be is not, since the readout keeps the width of that (`rooms`)
  const written = readoutText(props.value, KNOB_DIGITS)
  const stop = choiceAt(stops.value, props.value)
  const named = stop === null ? null : stopNumber(props.axis, stop)
  return named !== null && named.length <= written.length ? named : written
})

/**
 * Get the id of the control, which its label points at.
 *
 * @returns an id which is unique inside the shadow root it is drawn in, where
 *   a knob id is drawn once
 */
function controlId(): string {
  return `knob-${props.axis.id}`
}

/** The named stops of a range knob, none for a choice knob or a range knob without. */
const stops = computed<PanelChoice[]>(() => stopsOf(props.axis))

/**
 * The texts the readout of the value of a range knob keeps its width for, which it lays out
 * unseen in the cell of its value (`knob-room`), so the readout is as wide as the widest of them
 * in the font it is drawn in, whatever that font is: the longest value it can show, written as
 * that many zeros, which are as wide as any figure in tabular figures and wider than a point or a
 * sign, and `scanned` while the page scans the knob, so the slider keeps its width wherever its
 * value moves; an unknown optional knob shows nothing in that room, so the slider keeps its width
 * when its switch flips.
 */
const rooms = computed<string[]>(() => [
  '0'.repeat(readoutChars(props.axis, KNOB_DIGITS, props.more)),
  ...(props.scanned ? [SCANNED] : []),
])

/**
 * What the slider says to a screen reader: its value as the readout beside it writes it, and the
 * stop it is at, e.g. `110, normal`, so a reader of the slider alone hears the stage as a reader
 * of the select does; the value alone off a stop. A slider without it would say the value of the
 * input itself, all of its digits, e.g. `2.83764008888889` where the readout shows `2.838`.
 */
const valueText = computed<string>(() => {
  const at = choiceAt(stops.value, props.value)
  const written = readoutText(props.value, KNOB_DIGITS)
  return at === null ? written : `${written}, ${at.label}`
})

/** The value the select of the stops shows: the stop the knob is at, else `custom`. */
const stopShown = computed<string>(() => {
  const at = choiceAt(stops.value, props.value)
  return at === null ? CUSTOM : String(at.value)
})

/**
 * Get the id of the select of the stops.
 *
 * @returns an id which is unique inside the shadow root it is drawn in
 */
function stopsId(): string {
  return `knob-${props.axis.id}-stops`
}

/**
 * Get the name of the select of the stops: the label of the knob and the words
 * `named value`. It is given as text (`aria-label`) and not by reference to the
 * label (`aria-labelledby`): a browser checks a reference of a form field
 * against the ids of the document, never of the shadow root the field and the
 * label are drawn in, and reports every such field as one whose name points
 * nowhere (Chrome, "An aria-labelledby attribute doesn't match any element id").
 *
 * @returns the accessible name of the select
 */
function stopsName(): string {
  return `${knobLabel(props.axis)} named value`
}

/**
 * Get the id of the switch of the unknown state of an optional knob.
 *
 * @returns an id which is unique inside the shadow root it is drawn in
 */
function unknownId(): string {
  return `knob-${props.axis.id}-unknown`
}

/**
 * Get the name of the switch of the unknown state: the label of the knob without its unit and
 * the word `unknown`, e.g. `liver volume unknown`, given as text as the name of the select of the
 * stops (`stopsName`).
 *
 * @returns the accessible name of the switch
 */
function unknownName(): string {
  return `${props.axis.label} ${UNKNOWN}`
}

/**
 * Give the label of an optional knob its whole text as its title while the line of its label cuts
 * it, which happens only where its column is narrower than the label and the switch beside it
 * (`.control-row` of `control.css` gives the column the room the line asks for where the row has
 * it), and no title where the whole label is shown, which would repeat it.
 *
 * @param event the `pointerenter` event of the label
 */
function titleIfCut(event: PointerEvent): void {
  const label = event.currentTarget
  if (!(label instanceof HTMLElement)) {
    return
  }
  if (label.scrollWidth > label.clientWidth) {
    label.title = label.textContent.trim()
  } else {
    label.removeAttribute('title')
  }
}

/**
 * Say that the switch of the unknown state was flipped.
 *
 * @param event the `change` event of the switch
 */
function flip(event: Event): void {
  const target = event.target
  if (target instanceof HTMLInputElement) {
    emit('unknown', target.checked)
  }
}

/**
 * Say what a reader did with the control.
 *
 * @param kind `input` for a movement, `change` for a release
 * @param event the event of the control
 */
function say(kind: 'input' | 'change', event: Event): void {
  const value = controlValue(event)
  if (value === null) {
    return
  }
  if (kind === 'input') {
    emit('input', value)
  } else {
    emit('change', value)
  }
}

/**
 * Say what a reader did with the slider, at the value of the knob it was moved to.
 *
 * The slider moves freely, so the value it reports is put onto the knob and
 * the slider is put there as well: its thumb is where the value is which the
 * panel is drawn at and its line shows.
 *
 * @param kind `input` for a movement, `change` for a release
 * @param event the event of the slider
 */
function slide(kind: 'input' | 'change', event: Event): void {
  const value = controlValue(event)
  if (value === null) {
    return
  }
  const taken = nearestValue(props.axis, value)
  const slider = event.target as HTMLInputElement
  if (Number(slider.value) !== taken) {
    slider.value = String(taken)
  }
  // the track is filled up to the thumb while it is dragged, whether or not the owner gives the
  // value back before the release
  dragged.value = kind === 'input' ? taken : null
  if (kind === 'input') {
    emit('input', taken)
  } else {
    emit('change', taken)
  }
}

/**
 * Move the slider by a key, onto the ladder of its step and the declared values.
 *
 * A key the knob acts on moves it as the browser moves a slider, with an
 * `input` and a `change`; every other key is left to the browser and the page.
 *
 * @param event the `keydown` event of the slider
 */
function key(event: KeyboardEvent): void {
  const value = keyedValue(props.axis, props.value, event.key)
  if (value === null) {
    return
  }
  event.preventDefault()
  if (sameValue(value, props.value)) {
    return
  }
  ;(event.target as HTMLInputElement).value = String(value)
  emit('input', value)
  emit('change', value)
}
</script>

<template>
  <div
    class="knob"
    :class="{ stopped: stops.length > 0, unknown: unknownNow, optional, scannable }"
  >
    <!-- the line of the label, with the switch of the unknown state of an optional knob and the
         scan button of a knob the page may scan -->
    <div v-if="headed" class="knob-head">
      <label class="knob-label" :for="controlId()" @pointerenter="titleIfCut($event)"
        ><KnobIcon :name="props.axis.icon ?? null" :gutter="props.gutter" />{{
          knobLabel(props.axis)
        }}</label
      >
      <label v-if="optional" class="knob-unknown">
        <input
          :id="unknownId()"
          type="checkbox"
          role="switch"
          :checked="props.unknown"
          :aria-label="unknownName()"
          :disabled="props.disabled"
          @change="flip($event)"
        />
        <span aria-hidden="true">{{ UNKNOWN }}</span>
      </label>
      <button
        v-if="props.scannable"
        type="button"
        class="knob-scan"
        :aria-label="scanName"
        :aria-pressed="props.scanned ? 'true' : 'false'"
        :title="scanTitle"
        :disabled="props.disabled"
        @click="emit('scan')"
      >
        <span class="knob-scan-box"><ScanIcon /></span>
      </button>
    </div>
    <label v-else class="knob-label" :for="controlId()"
      ><KnobIcon :name="props.axis.icon ?? null" :gutter="props.gutter" />{{
        knobLabel(props.axis)
      }}</label
    >
    <!-- the controls of the knob, under the line of its label -->
    <div class="knob-body">
      <template v-if="props.axis.kind === 'range'">
        <template v-if="stopsSelect">
          <select
            :id="stopsId()"
            class="knob-select"
            :value="instead !== '' ? instead : stopShown"
            :aria-label="stopsName()"
            :aria-describedby="props.describedBy"
            :disabled="locked"
            @change="say('change', $event)"
          >
            <option v-if="instead !== ''" :value="instead" disabled>{{ instead }}</option>
            <option v-else-if="stopShown === CUSTOM" :value="CUSTOM" disabled>custom</option>
            <option v-for="stop of stops" :key="stop.label" :value="String(stop.value)">
              {{ stop.label }}
            </option>
          </select>
        </template>
        <div class="knob-row" :class="{ ticked: ticked.length > 0 }">
          <span ref="trackBox" class="knob-track">
            <input
              :id="controlId()"
              type="range"
              :min="props.axis.min ?? 0"
              :max="props.axis.max ?? 1"
              step="any"
              :aria-label="controlName"
              :value="props.value"
              :style="{ '--_share': String(shareOf(dragged ?? props.value)) }"
              :class="{ scanned: props.scanned }"
              :aria-valuetext="instead !== '' ? instead : valueText"
              :aria-describedby="props.describedBy"
              :disabled="locked"
              @input="slide('input', $event)"
              @change="slide('change', $event)"
              @keydown="key($event)"
            />
            <!-- the values of the scan of the knob on its track, in their colours -->
            <span
              v-if="props.scanned && props.marks.length > 0"
              class="knob-marks"
              aria-hidden="true"
            >
              <span class="knob-marks-line"></span>
              <span
                v-for="mark of props.marks"
                :key="mark.value"
                class="knob-mark"
                :style="{ ...placed(mark.value), background: mark.colour }"
              ></span>
            </span>
          </span>
          <span class="knob-readout">
            <output class="knob-value" :for="controlId()" aria-live="off">{{ readout }}</output>
            <span v-for="room of rooms" :key="room" class="knob-room" aria-hidden="true">{{
              room
            }}</span>
          </span>
          <!-- the named stops as ticks under the slider, a click on a tick or its label moves the
               knob there -->
          <span v-if="ticked.length > 0" ref="ticksBox" class="knob-ticks" aria-hidden="true">
            <span
              v-for="(stop, index) of ticked"
              :key="stop.label"
              class="knob-tick"
              :class="[
                tickAlign(stop.value),
                {
                  at: !props.scanned && sameValue(stop.value, props.value),
                  locked,
                  crowded: crowded.includes(index),
                },
              ]"
              :style="placed(stop.value)"
              :title="stop.label"
              @click="pickTick(stop.value)"
            >
              <span class="knob-tick-mark"></span>
              <span class="knob-tick-label" :style="labelPlace(index)">{{
                tickText(props.axis, stop)
              }}</span>
            </span>
          </span>
        </div>
      </template>
      <select
        v-else
        :id="controlId()"
        class="knob-select"
        :value="instead !== '' ? instead : props.value"
        :aria-label="controlName"
        :aria-describedby="props.describedBy"
        :disabled="locked"
        @change="say('change', $event)"
      >
        <option v-if="instead !== ''" :value="instead" disabled>{{ instead }}</option>
        <option v-for="choice of props.axis.choices" :key="choice.label" :value="choice.value">
          {{ choice.label }}
        </option>
      </select>
    </div>
  </div>
</template>

<style src="./control.css"></style>

<style>
@import './range.css';

/*
 * The label, the select and the size of the control are the ones of
 * `control.css`, which the select of the scenarios of a page shares; the row
 * of a slider and its value are the control of a knob alone.
 */
.knob-row {
  /* the centre of the thumb of the slider at an end of its track: the margin of the input, 2px,
     and half the thumb, which `range.css` draws `--_thumb` wide in every browser */
  --_inset: calc(2px + var(--_thumb) / 2);

  display: flex;
  gap: 8px;
  align-items: center;
  min-height: var(--_control-height);
}

.knob-row input {
  flex: 1 1 auto;
  margin: 2px;
  min-width: 0;
}

/* the track of the slider, which places the marks of a scan and the ticks of the stops on the
   travel of its thumb (`--_inset`) */
.knob-track {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  min-width: 0;
}

/* the slider of a scanned knob keeps its room and draws no thumb at a value no figure draws: its
   track shows the values of the scan instead */
input.scanned {
  visibility: hidden;
}

/* the marks of a scan, over the track; the ramp under the public names a mark writes
   (`shareColour`), as the legend of the scan exports it, so a mark has the colour of its curves in
   either scheme */
.knob-marks {
  --sbmlsim-ramp-1: var(--_ramp-1);
  --sbmlsim-ramp-2: var(--_ramp-2);
  --sbmlsim-ramp-3: var(--_ramp-3);
  --sbmlsim-ramp-4: var(--_ramp-4);
  --sbmlsim-ramp-5: var(--_ramp-5);
  --sbmlsim-ramp-6: var(--_ramp-6);

  position: absolute;
  inset: 0;
  pointer-events: none;
}

.knob-marks-line {
  position: absolute;
  top: 50%;
  right: var(--_inset);
  left: var(--_inset);
  height: 2px;
  border-radius: 1px;
  background: var(--_line);
  transform: translateY(-50%);
}

.knob-mark {
  position: absolute;
  top: 50%;
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  border: 2px solid var(--_bg-card);
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

/* a slider with ticks: the slider and its readout on a line, the ticks under the slider */
.knob-row.ticked {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  row-gap: 0;
}

.knob-ticks {
  position: relative;
  grid-column: 1;
  height: 1.6em;
  margin-top: -4px;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
  line-height: 1.2;
}

.knob-tick {
  position: absolute;
  top: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 0;
  height: 100%;
  cursor: pointer;
}

/* the target of a tick: as wide as the least distance of two ticks, `TICK_TARGET`, around it */
.knob-tick::before {
  position: absolute;
  top: -8px;
  bottom: 0;
  left: -12px;
  width: 24px;
  content: '';
}

.knob-tick-mark {
  width: 1px;
  height: 4px;
  background: currentColor;
}

.knob-tick-label {
  position: absolute;
  top: 5px;
  white-space: nowrap;
}

.knob-tick.middle .knob-tick-label {
  transform: translateX(-50%);
}

.knob-tick.start .knob-tick-label {
  left: calc(var(--_inset) * -1 + 2px);
}

.knob-tick.end .knob-tick-label {
  right: calc(var(--_inset) * -1 + 2px);
}

.knob-tick.at {
  color: var(--_fg);
}

.knob-tick.locked {
  cursor: default;
}

.knob-tick.crowded .knob-tick-label {
  visibility: hidden;
}

/* the scan button at the end of the line of the label: a box of the icon of 20 px, reached on a
   target of 24 px which the negative margins take back from the line, so the line of the label is
   as high as the one of a knob without a button, in the colour of the label
   while off and filled with the accent while the scan of the knob is on */
.knob-scan {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 24px;
  height: 24px;
  margin: -6px -2px -6px 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--_fg-soft);
  cursor: pointer;
}

.knob-scan-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  border: 1px solid var(--_line);
  border-radius: 5px;
  background: var(--_bg-card);
}

.knob-scan-box .scan-icon {
  width: 14px;
  height: 14px;
}

.knob-scan:hover:not(:disabled, [aria-pressed='true']) .knob-scan-box {
  border-color: var(--_accent);
  color: var(--_accent);
}

.knob-scan[aria-pressed='true'] .knob-scan-box {
  border-color: var(--_accent);
  background: var(--_accent);
  color: var(--_bg-card);
}

.knob-scan:focus-visible {
  outline: none;
}

.knob-scan:focus-visible .knob-scan-box {
  outline: 2px solid var(--_accent);
  outline-offset: 1px;
}

.knob-scan:disabled {
  cursor: default;
  opacity: 0.6;
}

/* the line of the label of an optional knob: the label, and the switch of its unknown state at
   the end of the line, in the size and colour of the label and no taller than its line, so the
   label sits where the labels of the other knobs of the row sit */
.knob-head {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  margin-bottom: 4px;
}

.knob-head .knob-label {
  overflow: hidden;
  margin-bottom: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* the switch is reached on a line of 24 px, the least target of WCAG 2.5.8, which the padding
   gives it and the negative margin takes back from the line of the label */
.knob-unknown {
  display: inline-flex;
  flex: none;
  gap: 4px;
  align-items: center;
  margin: -4px 0;
  padding: 4px 0;
  min-height: 24px;
  box-sizing: border-box;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
  line-height: 1.45;
  cursor: pointer;
}

.knob-unknown input {
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: var(--_accent);
  cursor: pointer;
}

/* the slider of an unknown knob keeps its place and its value, dimmed: it is what the knob is set
   to once a reader switches it known */
.unknown .knob-row input {
  opacity: 0.4;
}

/*
 * The readout of the value of a range knob, of every kind of knob and in every element which
 * draws one, in the font of the text of the element and its small size, as the label above it and
 * the select beside it, in tabular figures, so a value does not jitter while it is dragged: every
 * figure is as wide as every other. It is as wide as the widest text it keeps its width for
 * (`rooms`), which it lays out unseen in the cell of its value, so the slider beside it never
 * narrows as the value moves; a value of a magnitude no known value has widens it rather than run
 * out of it.
 */
.knob-readout {
  display: inline-grid;
  flex: none;
  justify-items: end;
  color: var(--_fg);
  font-family: inherit;
  font-size: var(--_font-size-small);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.knob-readout > * {
  grid-area: 1 / 1;
}

.knob-room {
  visibility: hidden;
}

.knob-value {
  font: inherit;
  text-align: right;
}
</style>
