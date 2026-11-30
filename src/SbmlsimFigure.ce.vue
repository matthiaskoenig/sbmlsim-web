<script setup lang="ts">
/*
 * The figure of a model, which is the control of its app: a reader clicks an
 * organ of the drawing and the element reports the key path of what was
 * clicked, the app opens the panels of it (`AppFigure.panels`).
 *
 * The drawing is the svg of the declaration, inserted as markup. It is trusted:
 * it comes from the model package which assembles the app, the same origin as
 * the panel declarations and the model, and it is not sanitized, which is a
 * recorded decision and not an oversight. The elements of it which matter carry
 * `data-k`; the key path of an element is the keys of it and of its ancestors
 * joined from the outside in, `li` or `li/sub:gli`.
 *
 * One delegated listener reads a click. The longest path of the clicked element
 * which opens a panel wins, so an element of a group whose own path is not in
 * the map falls back to the group, and a click on an element without a key, or
 * one whose paths open nothing (a decoration), reports nothing. The elements
 * which open something are drawn as controls, a pointer, a focus ring and the
 * keys of a button, and the ones which open nothing are not. The nesting of
 * controls is deliberate, a chip inside an organ is genuinely its own control,
 * and at most two deep. A key path is joined with `/`, so a key which contains
 * one is ambiguous. The paths in
 * `marked`, the readouts on screen, are drawn marked and say so as
 * `aria-pressed`, which is how the figure shows the state of the dashboard; the
 * element only draws what it is told and the app decides what a click does, so
 * a click on a marked path is reported like any other one.
 *
 * A model drawing is dense and wide, and in the column of a page its labels are
 * small, so the element shows it at the size of the window in a dialog: the
 * button in the corner of the figure opens it, and so does a click on the
 * drawing which opens no panel, which is every place of it that is not a
 * control. A click on a control of the enlarged drawing reports its path and
 * closes the dialog, so a reader aims at an organ in the large drawing and
 * lands back on the panels it opened; a click beside the drawing, the close
 * button and Escape close it as well. The drawing is not copied into the
 * dialog, it moves there and back (`Teleport`), so the ids inside the svg stay
 * unique, the controls and the marks are the ones the page decorated, and one
 * listener serves both places.
 *
 * The dialog fits the drawing into the window where its labels stay legible
 * there, and draws it at the size its package drew it where they would not, on
 * a phone and on a narrow window: the drawing is then wider than the dialog,
 * which pans over it with a finger or the wheel, and the button beside the close
 * button switches between the two sizes. A drawing at its own size opens centred
 * on what it draws (`contentCentre`), the organs of a body and not the empty
 * corner of its backdrop. The buttons are in the head of the dialog, above the
 * drawing and not over it. A drawing whose labels are drawn smaller than a
 * reader reads opens larger than its own size, at the scale which brings its
 * labels of the middle size to `READABLE` (`readableScale`).
 *
 * On a phone the drawing in the page is a preview of itself: where the figure
 * is narrower than `NARROW` and draws the drawing at less than `LEGIBLE` of its
 * size, a finger cannot aim at an organ whose label it cannot read, so a tap
 * anywhere on it enlarges it, the caption says so, and the organ is picked in
 * the enlarged drawing, which opens centred on where the tap landed (`isPreview`). A press of the keyboard and a click of a
 * screen reader, a click of no pointer (`detail` 0), still pick the control
 * they are on, since they name it and do not aim at it.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useHost, watch } from 'vue'
import type { PropType } from 'vue'

import type { AppFigure } from './contract'
import { contentCentre, isPreview, readableScale } from './geometry'

/** The attribute of the drawing which carries the key of an element. */
const KEY = 'data-k'

/** The separator of the keys of a path. */
const SEPARATOR = '/'

/** The class of an element which opens a panel. */
const LIVE = 'k-live'

/** The class of an element whose path is on screen. */
const MARKED = 'k-marked'

const props = defineProps({
  /** The figure of the app, `null` for none: the element draws nothing then. */
  figure: { type: Object as PropType<AppFigure | null>, default: null },
  /** The key paths whose readouts are on screen, drawn marked. */
  marked: { type: Array as PropType<string[]>, default: () => [] },
  /**
   * The names of the key paths, which the drawing itself does not carry: the accessible name of
   * a control, the key path where there is none.
   */
  labels: { type: Object as PropType<Record<string, string>>, default: () => ({}) },
})

const host = useHost()

/** The wrapper the drawing is inserted into. */
const drawing = ref<HTMLElement | null>(null)

/** The dialog which holds the drawing while it is enlarged. */
const overlay = ref<HTMLDialogElement | null>(null)

/** The box inside the dialog the drawing moves into. */
const stage = ref<HTMLElement | null>(null)

/** The box of the figure the drawing leaves while it is enlarged. */
const frame = ref<HTMLElement | null>(null)

/** The height the frame held when the drawing left it, in px. */
const held = ref(0)

/** Whether the drawing is shown at the size of the window. */
const enlarged = ref(false)

/** The name of the button which enlarges the drawing. */
const ENLARGE = 'Enlarge the figure'

/** The name of the button which closes the enlarged drawing. */
const CLOSE = 'Close the figure'

/** The name of the button which draws the enlarged drawing at the size its package drew it. */
const ACTUAL = 'Show the figure at a readable size'

/** The name of the button which fits the enlarged drawing into the window. */
const FIT = 'Fit the figure into the window'

/**
 * The smallest scale the enlarged drawing is fitted into the window at: a drawing which would be
 * smaller is drawn at its own size and panned instead, since its labels, which a package draws
 * at 8 to 12 px, are no longer read below about three quarters of that.
 */
const LEGIBLE = 0.75

/**
 * The size of a label which is read on a screen, in px: the enlarged drawing is drawn at least at
 * the scale which brings its labels of the middle size to it.
 */
const READABLE = 11

/**
 * The width of a figure below which it is on a phone, in px, the width below which the app lays
 * its pages out for a phone: a drawing shrunk into it is a preview which a tap enlarges.
 */
const NARROW = 480

/** The room the dialog leaves beside the drawing, its padding and its border, in px. */
const OVERLAY_EDGE = 26

/** The room the dialog leaves above and below the drawing, with its head, in px (`--_overlay-chrome`). */
const OVERLAY_CHROME = 72

/** The size the package drew the drawing at, in px, `null` before it is drawn. */
const natural = ref<{ width: number; height: number } | null>(null)

/** Whether the enlarged drawing is drawn at a readable size and panned, else fitted into the window. */
const actual = ref(false)

/** The scale the enlarged drawing is drawn at where it is not fitted, at least its own size. */
const scale = ref(1)

/** Whether the drawing in the page is a preview of itself, which a tap enlarges (`isPreview`). */
const preview = ref(false)

/**
 * Where a tap on the preview landed, as fractions of the width and the height of the drawing,
 * which the enlarged drawing opens centred on: the organ a reader tapped and its label, and not
 * the middle of the drawing. `null` where the drawing was enlarged otherwise.
 */
const aim = ref<{ x: number; y: number } | null>(null)

/**
 * Read the size the package drew the drawing at: the width and the height of its svg in px, or
 * of its `viewBox` where it has none.
 *
 * @returns the size, `null` for a drawing which states none
 */
function sizeOfDrawing(): { width: number; height: number } | null {
  const svg = drawing.value?.querySelector('svg') ?? null
  if (svg === null) {
    return null
  }
  const length = (name: string): number => {
    const text = svg.getAttribute(name)?.trim() ?? ''
    return /^[\d.]+(px)?$/.test(text) ? Number.parseFloat(text) : Number.NaN
  }
  const box = (svg.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const width = Number.isFinite(length('width')) ? length('width') : (box[2] ?? Number.NaN)
  const height = Number.isFinite(length('height')) ? length('height') : (box[3] ?? Number.NaN)
  return width > 0 && height > 0 ? { width, height } : null
}

/**
 * Whether the drawing fitted into the window is drawn too small to read: the scale of the
 * dialog, `min(96vw, 1800px)` wide and `94vh` high with its head, below `LEGIBLE`.
 *
 * @param size the size the package drew the drawing at
 * @returns whether it is drawn at its own size instead
 */
function tooSmallToFit(size: { width: number; height: number }): boolean {
  const width = Math.min(0.96 * window.innerWidth, 1800) - OVERLAY_EDGE
  const height = 0.94 * window.innerHeight - OVERLAY_CHROME
  return Math.min(width / size.width, height / size.height) < LEGIBLE
}

/**
 * Read the font sizes of the labels of the drawing, in px of the drawing at its own size: of the
 * labels of its controls, which a reader aims at, or of every label of a drawing whose controls
 * have none.
 *
 * @returns the sizes, empty for a drawing without labels
 */
function labelSizes(): number[] {
  const svg = drawing.value?.querySelector('svg') ?? null
  if (svg === null) {
    return []
  }
  // a font size is one of the units of the drawing, which its viewBox maps onto its own size
  const box = (svg.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const units = box[2] ?? Number.NaN
  const width = natural.value?.width ?? Number.NaN
  const factor = units > 0 && width > 0 ? width / units : 1
  const controls = svg.querySelectorAll(`.${LIVE} text`)
  const texts = controls.length > 0 ? controls : svg.querySelectorAll('text')
  return [...texts].map((one) => Number.parseFloat(getComputedStyle(one).fontSize) * factor)
}

/** Read whether the drawing in the page is a preview of itself, from the width of the figure. */
function measure(): void {
  const width = frame.value?.getBoundingClientRect().width ?? 0
  preview.value = isPreview(width, sizeOfDrawing()?.width ?? 0, NARROW, LEGIBLE)
}

/** The key paths which open at least one panel. */
const opening = computed<Set<string>>(
  () =>
    new Set(
      Object.entries(props.figure?.panels ?? {})
        .filter(([, ids]) => ids.length > 0)
        .map(([path]) => path),
    ),
)

/**
 * Get the keys of an element and of its ancestors up to the wrapper.
 *
 * @param element the element
 * @returns the keys from the outside in, empty for an element inside none
 */
function keysOf(element: Element | null): string[] {
  const keys: string[] = []
  for (let one = element; one !== null && one !== drawing.value; one = one.parentElement) {
    const key = one.getAttribute(KEY)
    if (key !== null) {
      keys.unshift(key)
    }
  }
  return keys
}

/**
 * Get the path an element opens, the longest one of its keys which opens a panel.
 *
 * @param element the element
 * @returns the path, `null` where none of them does
 */
function opened(element: Element | null): string | null {
  const keys = keysOf(element)
  for (let length = keys.length; length > 0; length -= 1) {
    const path = keys.slice(0, length).join(SEPARATOR)
    if (opening.value.has(path)) {
      return path
    }
  }
  return null
}

/**
 * Report a path to the page.
 *
 * @param key the key path
 */
function select(key: string): void {
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-figure-select', {
      detail: { key },
      bubbles: true,
      composed: true,
    }),
  )
}

/**
 * Show the drawing at the size of the window.
 *
 * The figure keeps the height the drawing had while it is away, so the page
 * behind the dialog does not jump and the caption stays where it was.
 */
function enlarge(): void {
  if (props.figure !== null) {
    held.value = frame.value?.getBoundingClientRect().height ?? 0
    natural.value = sizeOfDrawing()
    scale.value = readableScale(labelSizes(), READABLE)
    actual.value = natural.value !== null && tooSmallToFit(natural.value)
    enlarged.value = true
  }
}

/**
 * Pan the stage to where the drawing starts to be read: where a tap on the preview landed, else
 * the centre of what it draws, where it is drawn at a readable size and wider or taller than the
 * stage, its corner where it is fitted.
 */
function place(): void {
  const box = stage.value
  if (box === null) {
    return
  }
  const svg = box.querySelector('svg')
  if (!actual.value || svg === null) {
    box.scrollTo({ left: 0, top: 0 })
    return
  }
  const outer = svg.getBoundingClientRect()
  const tapped = aim.value
  aim.value = null
  // the parts of the drawing, inside a group which wraps all of it
  let parts = [...svg.children].filter((one) => one.getBoundingClientRect().width > 0)
  while (parts.length === 1 && parts[0]?.tagName.toLowerCase() === 'g') {
    parts = [...parts[0].children]
  }
  const centre =
    tapped === null
      ? contentCentre(
          parts.map((one) => one.getBoundingClientRect()),
          outer,
        )
      : { x: outer.left + tapped.x * outer.width, y: outer.top + tapped.y * outer.height }
  const frame = box.getBoundingClientRect()
  // the point of the content of the stage the centre is at, which the stage scrolls to its middle;
  // the stage keeps a scroll inside its content
  box.scrollTo({
    left: Math.max(
      0,
      centre.x - frame.left - box.clientLeft + box.scrollLeft - box.clientWidth / 2,
    ),
    top: Math.max(0, centre.y - frame.top - box.clientTop + box.scrollTop - box.clientHeight / 2),
  })
}

/** Switch the enlarged drawing between a readable size and the size which fits the window. */
function rescale(): void {
  aim.value = null
  actual.value = !actual.value
  // once the drawing is drawn at the size it switched to
  void nextTick(place)
}

/** Put the drawing back into the figure of the page. */
function shrink(): void {
  aim.value = null
  enlarged.value = false
}

/**
 * Take a click anywhere in the drawing, enlarged or in the page.
 *
 * A click which opens no panel enlarges the drawing, and closes it where it is
 * enlarged already; a click on a control reports its path and leaves the
 * drawing in the figure of the page. A click of a pointer on a preview, a
 * drawing on a phone, enlarges it wherever it lands.
 *
 * @param event the click
 */
function click(event: MouseEvent): void {
  if (!enlarged.value && event.detail > 0) {
    measure()
    if (preview.value) {
      const box = drawing.value?.querySelector('svg')?.getBoundingClientRect()
      aim.value =
        box === undefined || box.width <= 0 || box.height <= 0
          ? null
          : {
              x: Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1),
              y: Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1),
            }
      enlarge()
      return
    }
  }
  const key = opened(event.target instanceof Element ? event.target : null)
  if (key === null) {
    if (enlarged.value) {
      shrink()
    } else {
      enlarge()
    }
    return
  }
  select(key)
  shrink()
}

/**
 * Take a click of the dialog itself, which is the room beside the drawing.
 *
 * @param event the click
 */
function beside(event: MouseEvent): void {
  if (event.target === overlay.value) {
    shrink()
  }
}

/**
 * Take a key of the keyboard, which acts as a press on a focused control of the drawing.
 *
 * @param event the key
 */
function press(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  const target = event.target instanceof Element ? event.target : null
  const key = target?.classList.contains(LIVE) === true ? opened(target) : null
  if (key !== null) {
    event.preventDefault()
    select(key)
    shrink()
  }
}

/** Draw what the element is told: which elements are controls and which are marked. */
function decorate(): void {
  const root = drawing.value
  if (root === null) {
    return
  }
  const marked = new Set(props.marked)
  for (const element of root.querySelectorAll(`[${KEY}]`)) {
    const path = keysOf(element).join(SEPARATOR)
    const live = opening.value.has(path)
    element.classList.toggle(LIVE, live)
    element.classList.toggle(MARKED, live && marked.has(path))
    if (live) {
      element.setAttribute('role', 'button')
      element.setAttribute('aria-label', props.labels[path] ?? path)
      element.setAttribute('tabindex', '0')
      element.setAttribute('aria-pressed', marked.has(path) ? 'true' : 'false')
    } else {
      for (const attribute of ['role', 'tabindex', 'aria-pressed', 'aria-label']) {
        element.removeAttribute(attribute)
      }
    }
  }
}

// shallow: the app replaces the three, and a deep watch would walk the whole svg string
watch(() => [props.figure, props.marked, props.labels] as const, decorate, { flush: 'post' })

// after the drawing moved, so the dialog is shown with the drawing already in it
watch(
  enlarged,
  (open) => {
    const dialog = overlay.value
    if (dialog === null) {
      return
    }
    if (open && !dialog.open) {
      dialog.showModal()
      place()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  },
  { flush: 'post' },
)

// a figure which is taken away leaves no dialog open
watch(
  () => props.figure,
  (figure) => {
    if (figure === null) {
      shrink()
    }
  },
)

// the preview follows the width of the figure, which a window or the column of the page changes
const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)

watch(
  frame,
  (one, before) => {
    if (before !== null) {
      resized?.unobserve(before)
    }
    if (one !== null) {
      resized?.observe(one)
    }
  },
  { flush: 'post' },
)

watch(() => props.figure, measure, { flush: 'post' })

onMounted(() => {
  decorate()
  measure()
})

onBeforeUnmount(() => {
  resized?.disconnect()
})
</script>

<template>
  <figure v-if="props.figure" class="figure" part="figure">
    <!-- before the drawing, so its box is there when the drawing moves into it -->
    <dialog
      ref="overlay"
      class="overlay"
      part="overlay"
      :aria-label="props.figure.title"
      @close="shrink"
      @click="beside"
    >
      <!-- the head of the dialog: the title of the figure and its buttons, above the stage and
           not over the drawing, which they would hide a corner of -->
      <div class="head" part="overlay-head">
        <span class="head-title">{{ props.figure.title }}</span>
        <button
          v-if="natural !== null"
          type="button"
          class="button scale"
          part="scale"
          :aria-label="actual ? FIT : ACTUAL"
          :title="actual ? FIT : ACTUAL"
          :aria-pressed="actual ? 'true' : 'false'"
          @click="rescale"
        >
          <svg v-if="actual" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.4 10.4l4 4M5 7h4" />
          </svg>
          <svg v-else viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.4 10.4l4 4M7 5v4M5 7h4" />
          </svg>
        </button>
        <!-- the dialog opens with the focus here and not on the stage, which a browser makes a
             stop of the keyboard since it scrolls, or on the first organ of the drawing -->
        <button
          type="button"
          class="button close"
          part="close"
          autofocus
          :aria-label="CLOSE"
          :title="CLOSE"
          @click="shrink"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
          </svg>
        </button>
      </div>
      <div
        ref="stage"
        class="stage"
        part="stage"
        :class="{ actual: actual && natural !== null }"
        :style="
          actual && natural !== null
            ? {
                '--_drawn-width': `${natural.width * scale}px`,
                '--_drawn-height': `${natural.height * scale}px`,
              }
            : undefined
        "
      ></div>
    </dialog>
    <div
      ref="frame"
      class="frame"
      :class="{ preview }"
      :style="enlarged ? { minHeight: `${held}px` } : undefined"
    >
      <Teleport :to="stage" :disabled="!enlarged">
        <!-- eslint-disable vue/no-v-html -- trusted markup of the model package, see the comment above -->
        <div
          ref="drawing"
          class="drawing"
          part="drawing"
          role="group"
          :aria-label="props.figure.title"
          @click="click"
          @keydown="press"
          v-html="props.figure.svg"
        ></div>
        <!-- eslint-enable vue/no-v-html -->
      </Teleport>
      <button
        type="button"
        class="button zoom"
        part="zoom"
        :aria-label="ENLARGE"
        :title="ENLARGE"
        @click="enlarge"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.4 10.4l4 4M7 5v4M5 7h4" />
        </svg>
      </button>
    </div>
    <figcaption class="caption">
      <span class="title">{{ props.figure.title }}</span>
      <span v-if="props.figure.credit" class="credit">{{ props.figure.credit }}</span>
      <!-- what a tap on a preview does; a screen reader has the button of the corner, which says
           it, and picks a control of the drawing as it is -->
      <span v-if="preview" class="hint" part="hint" aria-hidden="true" @click="enlarge">
        <svg viewBox="0 0 16 16" focusable="false">
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.4 10.4l4 4M7 5v4M5 7h4" />
        </svg>
        <span class="hint-touch">Tap to enlarge</span>
        <span class="hint-pointer">Click to enlarge</span>
      </span>
    </figcaption>
  </figure>
</template>

<style src="./theme.css"></style>

<style>
.figure {
  display: block;
  margin: 0;
  color: var(--_fg);
  font-family: var(--sbmlsim-font, inherit);
  font-size: var(--_font-size-small);
}

.drawing svg {
  display: block;
  width: 100%;
  height: auto;
}

/* only what opens a panel is drawn as a control */
.drawing .k-live {
  cursor: pointer;
}

/* a pointer over a control is a soft glow of the text colour, a hint and no state */
.drawing .k-live:hover {
  filter: drop-shadow(0 0 3px var(--_fg-soft));
}

.drawing .k-live:focus-visible {
  outline: 2px solid var(--_accent);
  outline-offset: 2px;
}

/*
 * A path which is on screen is a halo in the accent around the element as a
 * whole, two shadows so it reads at normal zoom, where the hover is a single
 * soft neutral one: the two differ in colour, which is what tells the organ on
 * screen from the one under the pointer. The mark must never depend on the
 * kinds of shape children a group happens to contain. A `data-k` group is a
 * label, an icon, a box and every arrow inside it, and anything applied per
 * child, a stroke for one, repaints the internals of the drawing, so it stays
 * a filter of the element, which leaves every stroke and fill as the model
 * package drew it.
 */
.drawing .k-marked,
.drawing .k-marked:hover {
  filter: drop-shadow(0 0 2px var(--_accent)) drop-shadow(0 0 2px var(--_accent));
}

/* a filter is dropped where the colours are forced, so the mark and the hover are outlines there */
@media (forced-colors: active) {
  .drawing .k-live:hover {
    outline: 1px dashed CanvasText;
  }

  .drawing .k-marked,
  .drawing .k-marked:hover {
    outline: 3px solid Highlight;
    outline-offset: 1px;
  }
}

.caption {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-top: 4px;
}

.credit {
  color: var(--_fg-soft);
}

/* the hint of a preview, at the end of the line of the caption */
.hint {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  margin-inline-start: auto;
  color: var(--_fg-soft);
  cursor: zoom-in;
}

.hint svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.4;
  stroke-linecap: round;
}

/* a finger taps, a pointer clicks */
.hint-touch {
  display: none;
}

@media (pointer: coarse) {
  .hint-touch {
    display: inline;
  }

  .hint-pointer {
    display: none;
  }
}

/* a preview is enlarged by a tap anywhere, so its controls are drawn as the rest of it */
.frame.preview .drawing,
.frame.preview .drawing .k-live {
  cursor: zoom-in;
}

.frame.preview .drawing .k-live:hover {
  filter: none;
}

.frame.preview .drawing .k-marked,
.frame.preview .drawing .k-marked:hover {
  filter: drop-shadow(0 0 2px var(--_accent)) drop-shadow(0 0 2px var(--_accent));
}

/* the drawing and the button which enlarges it, which sits in the corner of the figure */
.frame {
  position: relative;
}

.button {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  color: var(--_fg-soft);
  cursor: pointer;
}

.button:hover,
.button:focus-visible {
  color: var(--_fg);
  border-color: var(--_accent);
}

.button:focus-visible {
  outline: 2px solid var(--_accent);
  outline-offset: 2px;
}

.button svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.4;
  stroke-linecap: round;
}

.zoom {
  position: absolute;
  inset-block-start: 4px;
  inset-inline-end: 4px;
  opacity: 0.7;
}

.zoom:hover,
.zoom:focus-visible {
  opacity: 1;
}

/*
 * The enlarged drawing: a dialog of the window, with the drawing fitted into it
 * so that no part of it is cut off and the labels are read at the size the
 * model package drew them, or, where that fit would draw them too small, at
 * that size in a stage which pans (`actual`). The stage scrolls and not the
 * dialog, so its buttons stay in its corner. No viewport unit of the width of
 * the page is used elsewhere in the element, but the dialog is the window and
 * not the column it sits in, so it is measured in them.
 */
.overlay {
  /* the height of the dialog which is no drawing: its padding, its border and its head */
  --_overlay-chrome: 72px;

  box-sizing: border-box;
  width: min(96vw, 1800px);
  max-width: 96vw;
  max-height: 94vh;
  padding: 12px;
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  color: var(--_fg);
  overflow: hidden;
}

.overlay[open] {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.overlay::backdrop {
  background: rgb(0 0 0 / 60%);
}

.head {
  display: flex;
  flex: none;
  gap: 8px;
  align-items: center;
}

.head-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stage {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

/* the stage is a stop of the keyboard where it pans, whose arrows scroll it */
.stage:focus-visible {
  outline: 2px solid var(--_accent);
  outline-offset: -2px;
}

/* in the dialog the drawing fits the window, where in the page it fills its column */
.overlay .drawing svg {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: calc(94vh - var(--_overlay-chrome));
  margin: 0 auto;
}

/* or it is drawn at a readable size, its own or larger, which the stage pans over */
.overlay .stage.actual .drawing {
  width: var(--_drawn-width);
}

.overlay .stage.actual .drawing svg {
  width: var(--_drawn-width);
  height: var(--_drawn-height);
  max-width: none;
  max-height: none;
}
</style>
