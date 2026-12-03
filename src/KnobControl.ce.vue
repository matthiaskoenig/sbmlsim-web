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
 * its control takes no movement and its readout says `unknown`; off, it is
 * known at the value of its control, its lower bound as any other. The switch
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
 * It holds no state: it shows the value it is given and says what a reader did,
 * `input` while a slider is dragged and `change` when it is released or a
 * choice is picked, which is the difference between reading a grid and asking
 * for a run, and `unknown` when the switch of an optional knob is flipped.
 */

import { computed } from 'vue'
import type { PropType } from 'vue'

import type { PanelAxis, PanelChoice } from './contract'
import KnobIcon from './KnobIcon.ce.vue'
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
   * Whether an optional knob is unknown: its control takes no movement and its readout says
   * `unknown`. Ignored for a knob which is not optional, whose value is always known.
   */
  unknown: { type: Boolean, default: false },
  /**
   * Other texts the readout of a range knob keeps its width for, e.g. the word `unknown` in every
   * knob of a panel which has an optional knob, so the sliders of a column end at one place.
   */
  reserve: { type: Array as PropType<string[]>, default: () => [] },
})

const emit = defineEmits<{
  /** The slider is being dragged to a value. */
  input: [value: number]
  /** The slider was released at a value, or a choice was picked. */
  change: [value: number]
  /** The switch of an optional knob was flipped: whether the knob is unknown now. */
  unknown: [on: boolean]
}>()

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
 * sign; `scanned` while the page scans the knob, `unknown` for an optional knob and the texts the
 * element reserves, so the slider keeps its width wherever its value moves.
 */
const rooms = computed<string[]>(() => [
  '0'.repeat(readoutChars(props.axis, KNOB_DIGITS, props.more)),
  ...(props.scanned ? [SCANNED] : []),
  ...(optional.value ? [UNKNOWN] : []),
  ...props.reserve,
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
  <div class="knob" :class="{ stopped: stops.length > 0, unknown: unknownNow, optional }">
    <!-- the line of the label, with the switch of the unknown state of an optional knob -->
    <div v-if="optional" class="knob-head">
      <label class="knob-label" :for="controlId()" @pointerenter="titleIfCut($event)"
        ><KnobIcon :name="props.axis.icon ?? null" />{{ knobLabel(props.axis) }}</label
      >
      <label class="knob-unknown">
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
    </div>
    <label v-else class="knob-label" :for="controlId()"
      ><KnobIcon :name="props.axis.icon ?? null" />{{ knobLabel(props.axis) }}</label
    >
    <!-- the controls of the knob, under the line of its label -->
    <div class="knob-body">
      <template v-if="props.axis.kind === 'range'">
        <template v-if="stops.length > 0">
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
        <div class="knob-row">
          <input
            :id="controlId()"
            type="range"
            :min="props.axis.min ?? 0"
            :max="props.axis.max ?? 1"
            step="any"
            :aria-label="controlName"
            :value="props.value"
            :class="{ scanned: props.scanned }"
            :aria-valuetext="instead !== '' ? instead : valueText"
            :aria-describedby="props.describedBy"
            :disabled="locked"
            @input="slide('input', $event)"
            @change="slide('change', $event)"
            @keydown="key($event)"
          />
          <span class="knob-readout">
            <output
              class="knob-value"
              :for="controlId()"
              aria-live="off"
              :class="{ unknown: unknownNow }"
              >{{ instead !== '' ? instead : readoutText(props.value, KNOB_DIGITS) }}</output
            >
            <span v-for="room of rooms" :key="room" class="knob-room" aria-hidden="true">{{
              room
            }}</span>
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
/*
 * The label, the select and the size of the control are the ones of
 * `control.css`, which the select of the scenarios of a page shares; the row
 * of a slider and its value are the control of a knob alone.
 */
.knob-row {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: var(--_control-height);
}

.knob-row input {
  flex: 1 1 auto;
  min-width: 0;
  accent-color: var(--_accent);
}

/* the slider of a scanned knob keeps its room and draws no thumb at a value no figure draws */
input.scanned {
  visibility: hidden;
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

/* the readout of an unknown knob says `unknown` in place of a value, in the soft text */
.knob-value.unknown {
  color: var(--_fg-soft);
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
