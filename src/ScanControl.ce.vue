<script setup lang="ts">
/*
 * The legend of the scan of a page of an app, in its card of settings (`SbmlsimApp.ce.vue`): the
 * knob a reader scans and the values it runs over.
 *
 * A reader switches a scan on and off with the scan button of the knob itself, beside its control
 * (`KnobControl.ce.vue`), one knob at a time. The values of the scan which is on are its legend:
 * the label of the knob with its unit, then a chip per value, a swatch in the colour every panel
 * of the page draws the value in and the value, which a click switches off and on again, at least
 * one staying on, so a reader scans the values they want to read against each other. A scan of more values than a
 * legend lists (`SCAN_LEGEND_LIMIT`) is a colour bar instead, the rule of the lines over a
 * dimension of sbmlsim, with the first and the last value under it. A page which shows a map or a
 * live figure, which draw one state at a time, gets a select of the value they show.
 *
 * Nothing of the card moves when a reader switches a scan on, off or to another knob: the legend
 * is one line under the select, the chips side by side in a row which scrolls sideways where they
 * do not fit, and the legends of every scan of the page are laid out in that one line, each over
 * the others and every one but the one shown hidden. While no scan is on, the line says how a
 * scan is switched on instead of showing chips of values no panel draws, so it is never an empty
 * line. The
 * select of the value a live figure shows is here only for a page of live figures without a map
 * panel, which has no time row of its own to put it in. It holds no state: its owner says what is
 * on and it says what a reader picked.
 */

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  useTemplateRef,
  watch,
} from 'vue'
import type { PropType } from 'vue'

import { knobLabel } from './knob'
import { shareColour } from './plot'
import { SCAN_LEGEND_LIMIT, scanChipText, scanShares } from './scan'
import type { ScanChoice } from './scan'
import ScanIcon from './ScanIcon.ce.vue'

/** What the line of the legend says while no scan is on, around the icon of the scan button. */
const HINT = ['Scan a knob with', 'beside it: a curve per value.'] as const

const props = defineProps({
  /** The scans of the page, in the order the page declares them. */
  scans: { type: Array as PropType<ScanChoice[]>, required: true },
  /** The knob id of the scan which is on, empty for none. */
  active: { type: String, default: '' },
  /** The values of the scan which is on that are on, all of them without. */
  on: { type: Array as PropType<number[] | undefined>, default: undefined },
  /** The value the maps and the live figures of the page show, `null` for the first one. */
  shown: { type: Number as PropType<number | null>, default: null },
  /**
   * Whether the control draws the select of the value the live figures of the page show: a page
   * of live figures and no map panel, whose time row has the select otherwise.
   */
  maps: { type: Boolean, default: false },
  /** Whether the control takes no pick, e.g. while the app is read again. */
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits<{
  /** A reader switched a value of the scan off or on again. */
  toggle: [value: number]
  /** A reader picked the value the maps show. */
  show: [value: number]
}>()

/** The scan whose values are laid out: the one which is on, else the first one, not shown. */
const drawn = computed<ScanChoice | null>(
  () => props.scans.find((one) => one.knob.id === props.active) ?? props.scans[0] ?? null,
)

/** Whether a scan is on. */
const scanning = computed<boolean>(() => props.scans.some((one) => one.knob.id === props.active))

/**
 * Get whether a value of a scan is on: every value of a scan which is off, and of the one which
 * is on the ones its owner names.
 *
 * @param scan the scan
 * @param value the value
 * @returns whether it is on
 */
function isOn(scan: ScanChoice, value: number): boolean {
  return scan.knob.id !== props.active || props.on === undefined || props.on.includes(value)
}

/**
 * Get the colour of a value of a scan: its position among all values of the scan on the ramp.
 *
 * @param scan the scan
 * @param index the position of the value
 * @returns the colour, a `var()` of the tokens
 */
function colourOf(scan: ScanChoice, index: number): string {
  return shareColour(scanShares(scan.values.length)[index] ?? 0)
}

/** The values the maps may show: the ones of the scan which is on that are on. */
const showable = computed<{ value: number; label: string }[]>(() => {
  const scan = drawn.value
  if (scan === null || !scanning.value) {
    return []
  }
  return scan.values
    .map((value, index) => ({ value, label: scan.labels[index] ?? '' }))
    .filter((one) => isOn(scan, one.value))
})

/**
 * Say which value the maps show.
 *
 * @param event the `change` event of the select
 */
function pickShown(event: Event): void {
  const target = event.target
  if (target instanceof HTMLSelectElement) {
    const value = Number(target.value)
    if (Number.isFinite(value)) {
      emit('show', value)
    }
  }
}

/**
 * Switch a value off or on, which a reader of a scan which is on does; the last value which is
 * on stays on, so a scan never draws nothing.
 *
 * @param scan the scan
 * @param value the value
 */
function toggle(scan: ScanChoice, value: number): void {
  if (!scanning.value || props.disabled || scan.knob.id !== props.active) {
    return
  }
  const left = scan.values.filter((one) => isOn(scan, one))
  if (left.length === 1 && left[0] === value) {
    return
  }
  emit('toggle', value)
}

/** The line of the legends, whose rows of chips scroll sideways where they do not fit. */
const valuesBox = useTemplateRef<HTMLElement>('valuesBox')

/** Which edges of the row of chips of each scan have chips beyond them, by the id of the knob. */
const cut = reactive<Record<string, { start: boolean; end: boolean }>>({})

/**
 * Read which edges of every row of chips have chips beyond them, which the row fades out at, so
 * a reader sees that the row goes on where it is cut.
 */
function measureCut(): void {
  const box = valuesBox.value
  if (box === null) {
    return
  }
  for (const row of box.querySelectorAll<HTMLElement>('.scan-legend[data-knob]')) {
    const knob = row.dataset.knob ?? ''
    const end = row.scrollWidth - row.clientWidth - row.scrollLeft
    cut[knob] = { start: row.scrollLeft > 1, end: end > 1 }
  }
}

/**
 * Bring a chip which takes the focus wholly into its row, which a browser leaves partly cut where
 * the chip was partly in view, so a reader of the keyboard sees the value he is on.
 *
 * @param event the `focusin` of the row
 */
function revealChip(event: FocusEvent): void {
  const chip = event.target
  if (chip instanceof HTMLElement && chip.classList.contains('scan-chip')) {
    chip.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

const resized =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(() => {
        measureCut()
      })

watch(
  () => [props.scans, props.active, props.on] as const,
  () => {
    void nextTick(measureCut)
  },
)

onMounted(() => {
  const box = valuesBox.value
  if (box !== null) {
    resized?.observe(box)
  }
  measureCut()
})

onBeforeUnmount(() => {
  resized?.disconnect()
})
</script>

<template>
  <div class="scan" role="group" aria-label="Scan of the page" part="settings-scan">
    <!-- the value the live figures show, on a line above the legend, where a scan which is
         switched on draws it -->
    <label v-if="props.maps" v-show="scanning" class="scan-pick scan-shown">
      <span class="scan-label">figures at</span>
      <select
        name="scan-shown"
        class="scan-select"
        :value="props.shown ?? showable[0]?.value"
        :disabled="props.disabled || !scanning"
        @change="pickShown($event)"
      >
        <option v-if="!scanning" value="">-</option>
        <option v-for="one of showable" :key="one.value" :value="one.value">
          {{ one.label }}
        </option>
      </select>
    </label>
    <!-- the values of every scan in one line, each over the others, and what a scan does while
         none is on, so the line keeps its height and nothing moves when the scan changes -->
    <div ref="valuesBox" class="scan-values">
      <span v-if="!scanning" class="scan-hint"
        >{{ HINT[0] }} <ScanIcon class="scan-hint-icon" /> {{ HINT[1] }}</span
      >
      <div
        v-for="one of props.scans"
        :key="one.knob.id"
        class="scan-legend"
        :data-knob="one.knob.id"
        :class="{
          hidden: !scanning || one !== drawn,
          'cut-start': cut[one.knob.id]?.start === true,
          'cut-end': cut[one.knob.id]?.end === true,
        }"
        :aria-hidden="!scanning || one !== drawn ? 'true' : undefined"
        @scroll.passive="measureCut()"
        @focusin="revealChip($event)"
      >
        <span class="scan-name">{{ knobLabel(one.knob) }}</span>
        <template v-if="one.values.length <= SCAN_LEGEND_LIMIT">
          <button
            v-for="(value, index) of one.values"
            :key="value"
            type="button"
            class="scan-chip"
            :class="{ off: !isOn(one, value) }"
            :aria-pressed="isOn(one, value) ? 'true' : 'false'"
            :aria-disabled="!scanning || one !== drawn ? 'true' : undefined"
            :tabindex="one === drawn && scanning ? undefined : -1"
            :title="`${knobLabel(one.knob)} ${one.labels[index] ?? ''}`"
            :disabled="props.disabled"
            @click="toggle(one, value)"
          >
            <span class="scan-swatch" :style="{ background: colourOf(one, index) }"></span>
            <span class="scan-text">{{ scanChipText(one.knob, value) }}</span>
          </button>
        </template>
        <div
          v-else
          class="scan-bar"
          role="img"
          :aria-label="`${one.values.length} values of ${one.knob.label}`"
        >
          <span class="scan-gradient">
            <span
              v-for="(value, index) of one.values"
              :key="value"
              class="scan-band"
              :style="{ background: colourOf(one, index) }"
            ></span>
          </span>
          <span class="scan-ends">
            <span>{{ one.labels[0] }}</span>
            <span>{{ one.values.length }} values</span>
            <span>{{ one.labels[one.labels.length - 1] }}</span>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
/* the scan of a page, a line of its own in the card of the settings; the ramp is exported under
   the public names a swatch writes (`shareColour`), as a panel exports it for its figure, so a
   swatch has the colour of its curves in either scheme */
.scan {
  --sbmlsim-ramp-1: var(--_ramp-1);
  --sbmlsim-ramp-2: var(--_ramp-2);
  --sbmlsim-ramp-3: var(--_ramp-3);
  --sbmlsim-ramp-4: var(--_ramp-4);
  --sbmlsim-ramp-5: var(--_ramp-5);
  --sbmlsim-ramp-6: var(--_ramp-6);

  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  min-width: 0;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
}

.scan-pick {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.scan-select {
  box-sizing: border-box;
  max-width: 220px;
  height: 26px;
  padding: 2px 6px;
  border: 1px solid var(--_line);
  border-radius: 6px;
  background: var(--_bg-card);
  color: var(--_fg);
  font: inherit;
}

/* the line of the legend: every scan of the page and the hint in its one cell,
   so the line is as tall as the tallest of them whatever is shown */
.scan-values {
  display: grid;
  flex: 1 0 100%;
  align-items: center;
  min-width: 0;
  /* as high as a line of controls of the card, which the select of the knob of the scan gave it
     before the scan buttons replaced it, so the gaps above and below it are the gap of the card */
  min-height: 24px;
}

/* the chips of a scan side by side, a row which scrolls sideways where they do not fit, so they
   never take a second line */
.scan-legend {
  display: flex;
  overflow-x: auto;
  grid-area: 1 / 1;
  gap: 6px;
  align-items: center;
  min-width: 0;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
}

/* a row cut at an edge fades out there, so a reader sees that it goes on beyond it */
.scan-legend.cut-end {
  mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent);
}

.scan-legend.cut-start {
  mask-image: linear-gradient(to left, #000 calc(100% - 32px), transparent);
}

.scan-legend.cut-start.cut-end {
  mask-image: linear-gradient(
    to right,
    transparent,
    #000 32px,
    #000 calc(100% - 32px),
    transparent
  );
}

/* the hint wraps rather than being cut where a host draws it larger than the line holds */
.scan-hint {
  grid-area: 1 / 1;
  min-width: 0;
}

/* the icon of the scan button in the hint, centred on its text; its negative margins keep it out
   of the height of the line, so the hint is as high as a line of text */
.scan-hint-icon {
  width: 14px;
  height: 14px;
  margin: -4px 0;
  vertical-align: middle;
}

/* the knob of the scan which is on, with its unit, before its values */
.scan-name {
  flex: none;
  /* the row of a scan comes to rest at its start, with the name of the knob, as at a chip */
  scroll-snap-align: start;
  color: var(--_fg-soft);
  white-space: nowrap;
}

.scan-legend.hidden {
  visibility: hidden;
}

.scan-chip {
  display: inline-flex;
  flex: none;
  scroll-snap-align: start;
  gap: 6px;
  align-items: center;
  max-width: 240px;
  padding: 2px 8px;
  border: 1px solid var(--_line);
  border-radius: 999px;
  background: var(--_bg-card);
  color: var(--_fg);
  font-family: inherit;
  font-size: var(--_font-size-small);
  line-height: 1.35;
  cursor: pointer;
}

.scan-chip[aria-disabled='true'] {
  cursor: default;
}

.scan-chip.off {
  color: var(--_fg-soft);
}

.scan-chip:hover:not([aria-disabled='true'], :disabled) {
  border-color: var(--_accent);
}

.scan-swatch {
  flex: none;
  width: 14px;
  height: 3px;
  border-radius: 2px;
}

.scan-chip.off .scan-swatch {
  opacity: 0.25;
}

.scan-text {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.scan-bar {
  display: grid;
  gap: 2px;
  width: min(100%, 320px);
}

/* a band of the colour of every value, in the order of the scan */
.scan-gradient {
  display: flex;
  overflow: hidden;
  height: 10px;
  border-radius: 2px;
}

.scan-band {
  flex: 1 1 0;
}

.scan-ends {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}
</style>
