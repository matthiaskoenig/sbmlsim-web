<script setup lang="ts">
/*
 * The scan of a page of an app, in its card of settings (`SbmlsimApp.ce.vue`): which knob a
 * reader scans, over which of its values, and the legend of those values.
 *
 * A select names the knob which is scanned, `none` for no scan. The values of the scan are its
 * legend: a chip per value, a swatch in the colour every panel of the page draws the value in and
 * the value with its unit, which a click switches off and on again, at least one staying on, so a
 * reader scans the values they want to read against each other. A scan of more values than a
 * legend lists (`SCAN_LEGEND_LIMIT`) is a colour bar instead, the rule of the lines over a
 * dimension of sbmlsim, with the first and the last value under it. A page which shows a map or a
 * live figure, which draw one state at a time, gets a select of the value they show.
 *
 * Nothing of the card moves when a reader switches a scan on, off or to another knob: the values
 * of every scan of the page are laid out in one cell, each over the others and every one but the
 * one shown hidden, so the cell is as tall as the scan of the most lines, and the legend of a scan
 * which is off is drawn with it, idle, so a reader sees what a scan would draw before switching it
 * on. It holds no state: its owner says what is on and it says what a reader picked.
 */

import { computed } from 'vue'
import type { PropType } from 'vue'

import { knobLabel } from './knob'
import { shareColour } from './plot'
import { SCAN_LEGEND_LIMIT, scanShares } from './scan'
import type { ScanChoice } from './scan'

/** The value of the select which is no scan, which no knob id is. */
const NONE = ''

/** The note a scan which is on adds, which says what it leaves out. */
const NOTE = 'No bands and no frozen runs while a scan is on.'

const props = defineProps({
  /** The scans of the page, in the order the page declares them. */
  scans: { type: Array as PropType<ScanChoice[]>, required: true },
  /** The knob id of the scan which is on, empty for none. */
  active: { type: String, default: '' },
  /** The values of the scan which is on that are on, all of them without. */
  on: { type: Array as PropType<number[] | undefined>, default: undefined },
  /** The value the maps and the live figures of the page show, `null` for the first one. */
  shown: { type: Number as PropType<number | null>, default: null },
  /** Whether the page shows a map or a live figure, which draw one value of a scan. */
  maps: { type: Boolean, default: false },
  /** Whether the control takes no pick, e.g. while the app is read again. */
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits<{
  /** A reader picked the knob to scan, by its id, or no scan (an empty id). */
  pick: [knob: string]
  /** A reader switched a value of the scan off or on again. */
  toggle: [value: number]
  /** A reader picked the value the maps show. */
  show: [value: number]
}>()

/** The scan whose values are drawn: the one which is on, else the first one, idle. */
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

/**
 * The colours of the bar of a scan of more values than a legend lists, one band per value.
 *
 * @param scan the scan
 * @returns the `linear-gradient` of the bands, hard stops between them
 */
function barOf(scan: ScanChoice): string {
  const count = scan.values.length
  const bands = scan.values.map((_, index) => {
    const from = (index / count) * 100
    const to = ((index + 1) / count) * 100
    const colour = colourOf(scan, index)
    return `${colour} ${from.toFixed(2)}% ${to.toFixed(2)}%`
  })
  return `linear-gradient(to right, ${bands.join(', ')})`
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
 * Say which knob a reader picked.
 *
 * @param event the `change` event of the select
 */
function pickKnob(event: Event): void {
  const target = event.target
  if (target instanceof HTMLSelectElement) {
    emit('pick', target.value)
  }
}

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
</script>

<template>
  <div class="scan" role="group" aria-label="Scan of the page" part="settings-scan">
    <label class="scan-pick">
      <span class="scan-label">scan</span>
      <select
        name="scan"
        class="scan-select"
        :value="scanning ? props.active : NONE"
        :disabled="props.disabled"
        @change="pickKnob($event)"
      >
        <option :value="NONE">none</option>
        <option v-for="one of props.scans" :key="one.knob.id" :value="one.knob.id">
          {{ knobLabel(one.knob) }}
        </option>
      </select>
    </label>
    <!-- the values of every scan in one cell, each over the others, so the cell keeps the height
         of the scan of the most lines and nothing moves when the scan changes -->
    <div class="scan-values">
      <div
        v-for="one of props.scans"
        :key="one.knob.id"
        class="scan-legend"
        :class="{ idle: !scanning, hidden: one !== drawn }"
        :aria-hidden="one !== drawn ? 'true' : undefined"
      >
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
            <span class="scan-text">{{ one.labels[index] }}</span>
          </button>
        </template>
        <div
          v-else
          class="scan-bar"
          role="img"
          :aria-label="`${one.values.length} values of ${one.knob.label}`"
        >
          <span class="scan-gradient" :style="{ background: barOf(one) }"></span>
          <span class="scan-ends">
            <span>{{ one.labels[0] }}</span>
            <span>{{ one.values.length }} values</span>
            <span>{{ one.labels[one.labels.length - 1] }}</span>
          </span>
        </div>
      </div>
    </div>
    <label v-if="props.maps" class="scan-pick scan-shown" :class="{ idle: !scanning }">
      <span class="scan-label">maps at</span>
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
    <span
      class="scan-note"
      :class="{ hidden: !scanning }"
      :aria-hidden="scanning ? undefined : 'true'"
    >
      {{ NOTE }}
    </span>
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

/* every scan of the page in the one cell, so the cell is as tall as the scan of the most lines */
.scan-values {
  display: grid;
  flex: 1 1 260px;
  min-width: 0;
}

.scan-legend {
  display: flex;
  flex-wrap: wrap;
  grid-area: 1 / 1;
  gap: 6px;
  align-items: center;
  min-width: 0;
}

.scan-legend.hidden {
  visibility: hidden;
}

.scan-legend.idle,
.scan-shown.idle {
  opacity: 0.6;
}

.scan-chip {
  display: inline-flex;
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

.scan-gradient {
  height: 10px;
  border-radius: 2px;
}

.scan-ends {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.scan-note.hidden {
  visibility: hidden;
}
</style>
