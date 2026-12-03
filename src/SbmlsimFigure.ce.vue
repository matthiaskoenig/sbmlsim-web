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
 *
 * ## Regions of knobs
 *
 * A region of the drawing may open knobs instead of panels (`AppFigure.knobs`): the pump of a
 * perfusion circuit opens the control of the flow. A region is named by a key path, as a panel
 * is opened, or by the id of an element of a drawing of the renderer of sbmlsim-core
 * (`data-element`), which carries no `data-k`. A click on it (Enter and Space on it focused)
 * opens the controls of its knobs, the controls a panel draws, next to it in a popover; where the
 * figure is narrower than `NARROW`, a phone, they open in a sheet at the bottom of the window
 * with controls of the full width, never in a popover which would leave the screen. The knobs are
 * the knobs of the page, which the shell owns: the element is given their declarations
 * (`knobs`) and their values (`settings`) and reports a movement of a control as
 * `sbmlsim-figure-knob`, `detail: { knob, value, release }`, so the controls of the region and
 * the ones of the page are one state. The value of a knob a region names (`AppFigure.values`) is
 * printed beside the region, above it, and follows every movement. A knob the page may scan
 * (`scans`) draws its scan button in the control of the region as in the card of the page, and a
 * press says `sbmlsim-figure-scan`, `detail: { knob }`, which the page takes as the press of the
 * button in its card, so the scan is one state as the values are.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useHost, watch } from 'vue'
import type { PropType } from 'vue'

import type { AppFigure, PanelAxis } from './contract'
import { contentCentre, isPreview, readableScale } from './geometry'
import KnobControl from './KnobControl.ce.vue'
import { bindingStyle, readBinding, rotationRate } from './drawing'
import { iconGutter } from './icons'
import { keepControlKeys, knobValueText, ownValue } from './knob'

/** The attribute of the drawing which carries the key of an element. */
const KEY = 'data-k'

/** The separator of the keys of a path. */
const SEPARATOR = '/'

/** The class of an element which opens a panel. */
const LIVE = 'k-live'

/** The class of an element whose path is on screen. */
const MARKED = 'k-marked'

/** The attribute of an element of a drawing of the renderer of sbmlsim-core, its id. */
const ELEMENT = 'data-element'

/** The class of the transparent box of a group which is a control, which takes its clicks. */
const HIT = 'k-hit'

/** The value beside a region of the knob the page scans, as its control says it. */
const SCANNED = 'scanned'

/** The class of the text of the value of a knob beside its region. */
const VALUE = 'k-value'

/** The room between a region and the popover of its knobs, in px. */
const POPOVER_GAP = 8

/** The width of the popover of the knobs of a region, in px. */
const POPOVER_WIDTH = 280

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
  /** The declarations of the knobs the regions of the drawing open, the knobs of the page. */
  knobs: { type: Array as PropType<PanelAxis[]>, default: () => [] },
  /** The values of those knobs, by their ids; the default of a knob without one. */
  settings: { type: Object as PropType<Record<string, number>>, default: () => ({}) },
  /**
   * The id of the knob the page scans, empty for none: its controls take no movement and its
   * value beside a region says that it is scanned, since the panels draw every value of the scan.
   */
  scanned: { type: String, default: '' },
  /** The ids of the knobs the page may scan, whose controls draw a scan button. */
  scans: { type: Array as PropType<string[]>, default: () => [] },
  /** The values of the scan which is on with their colours, which its slider marks. */
  marks: { type: Array as PropType<{ value: number; colour: string }[]>, default: () => [] },
})

const host = useHost()

/**
 * Say a press of the scan button of a knob of a region, which the page takes as the press of the
 * scan button of the knob in its card (`sbmlsim-figure-scan`, `detail: { knob }`).
 *
 * @param axis the knob
 */
function scanKnob(axis: PanelAxis): void {
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-figure-scan', {
      detail: { knob: axis.id },
      bubbles: true,
      composed: true,
    }),
  )
}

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

/** The knobs of the page by their ids. */
const knobById = computed<Map<string, PanelAxis>>(
  () => new Map(props.knobs.map((one) => [one.id, one])),
)

/** The knobs a region opens, by the key of the region, cut to the knobs of the page. */
const regionKnobs = computed<Record<string, PanelAxis[]>>(() =>
  Object.fromEntries(
    Object.entries(props.figure?.knobs ?? {}).flatMap(([key, ids]) => {
      const axes = ids.flatMap((id) => {
        const one = knobById.value.get(id)
        return one === undefined ? [] : [one]
      })
      return axes.length === 0 ? [] : [[key, axes]]
    }),
  ),
)

/** The knob whose value is printed beside a region, by the key of the region. */
const regionValues = computed<Record<string, PanelAxis>>(() =>
  Object.fromEntries(
    Object.entries(props.figure?.values ?? {}).flatMap(([key, id]) => {
      const one = knobById.value.get(id)
      return one === undefined ? [] : [[key, one]]
    }),
  ),
)

/**
 * Get the region of knobs an element is in: the longest key path of it which opens knobs, else the
 * nearest element of a drawing of the renderer whose id opens knobs.
 *
 * @param element the element
 * @param keys the regions to look for, by their keys
 * @returns the key of the region and its element, `null` for none
 */
function regionOf(
  element: Element | null,
  keys: Record<string, unknown>,
): { key: string; element: Element } | null {
  const chain: Element[] = []
  for (let one = element; one !== null && one !== drawing.value; one = one.parentElement) {
    chain.unshift(one)
  }
  const keyed = chain.filter((one) => one.hasAttribute(KEY))
  for (let length = keyed.length; length > 0; length -= 1) {
    const path = keyed
      .slice(0, length)
      .map((one) => one.getAttribute(KEY))
      .join(SEPARATOR)
    const last = keyed[length - 1]
    if (last !== undefined && Object.hasOwn(keys, path)) {
      return { key: path, element: last }
    }
  }
  for (const one of [...chain].reverse()) {
    const id = one.getAttribute(ELEMENT)
    if (id !== null && Object.hasOwn(keys, id)) {
      return { key: id, element: one }
    }
  }
  return null
}

/** The region whose knobs are open, `null` for none. */
const openRegion = ref<string | null>(null)

/** Whether the knobs of the open region are drawn in a sheet, on a phone, else a popover. */
const sheet = ref(false)

/** Where the popover is drawn in the frame, in px. */
const popoverAt = ref<{ left: number; top: number }>({ left: 0, top: 0 })

/** The sheet of the knobs of a region on a phone. */
const sheetDialog = ref<HTMLDialogElement | null>(null)

/** The popover of the knobs of a region. */
const popover = ref<HTMLElement | null>(null)

/** The knobs of the open region. */
const openKnobs = computed<PanelAxis[]>(() =>
  openRegion.value === null ? [] : (regionKnobs.value[openRegion.value] ?? []),
)

/** The title of the knobs of the open region, whose controls name each knob. */
const SETTINGS_TITLE = 'Settings'

/** The accessible name of the knobs of the open region, the labels of its knobs. */
const openTitle = computed<string>(() => openKnobs.value.map((one) => one.label).join(', '))

/**
 * Get the value of a knob of the page.
 *
 * @param axis the knob
 * @returns its value, its default without one
 */
function knobValue(axis: PanelAxis): number {
  return ownValue(props.settings, axis.id) ?? axis.default
}

/**
 * Open the knobs of a region: in a sheet on a phone, else in a popover beside the region.
 *
 * @param key the key of the region
 * @param element the element of the region, which the popover is placed beside
 */
function openKnobsOf(key: string, element: Element): void {
  shrink()
  const width = frame.value?.getBoundingClientRect().width ?? 0
  sheet.value = width > 0 && width < NARROW
  openRegion.value = key
  if (!sheet.value) {
    const box = frame.value?.getBoundingClientRect()
    const region = element.getBoundingClientRect()
    if (box !== undefined) {
      const room = Math.max(0, box.width - Math.min(POPOVER_WIDTH, box.width))
      const left = Math.min(Math.max(0, region.left - box.left), room)
      popoverAt.value = { left, top: Math.max(0, region.bottom - box.top + POPOVER_GAP) }
    }
  }
  void nextTick(() => {
    if (sheet.value) {
      const dialog = sheetDialog.value
      if (dialog !== null && !dialog.open) {
        dialog.showModal()
      }
    } else {
      popover.value?.querySelector<HTMLElement>('input, select')?.focus()
    }
  })
}

/** Close the knobs of the open region, and put the focus back on the region. */
function closeKnobs(): void {
  const key = openRegion.value
  openRegion.value = null
  if (sheetDialog.value?.open === true) {
    sheetDialog.value.close()
  }
  if (key !== null) {
    const region = [...(drawing.value?.querySelectorAll<HTMLElement>('[role=button]') ?? [])].find(
      (one) => one.dataset.region === key,
    )
    region?.focus()
  }
}

/**
 * Report a movement of a control of a region.
 *
 * @param axis the knob
 * @param value its value
 * @param release whether the control was released, which runs
 */
function moveKnob(axis: PanelAxis, value: number, release: boolean): void {
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-figure-knob', {
      detail: { knob: axis.id, value, release },
      bubbles: true,
      composed: true,
    }),
  )
}

/** Close the popover on a press of Escape. */
function popoverKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeKnobs()
    return
  }
  keepControlKeys(event)
}

/** Close the popover on a click outside of it and of its region. */
function outside(event: Event): void {
  if (openRegion.value === null || sheet.value) {
    return
  }
  const path = event.composedPath()
  if (popover.value !== null && path.includes(popover.value)) {
    return
  }
  const target = path[0] instanceof Element ? path[0] : null
  if (target !== null && regionOf(target, regionKnobs.value)?.key === openRegion.value) {
    return
  }
  openRegion.value = null
}

/** Take a click of the sheet itself, which is the room beside its controls. */
function besideSheet(event: MouseEvent): void {
  if (event.target === sheetDialog.value) {
    closeKnobs()
  }
}

/** Print the value of every knob a region names beside it, and update it. */
function printValues(): void {
  const root = drawing.value
  if (root === null) {
    return
  }
  for (const old of root.querySelectorAll(`.${VALUE}`)) {
    old.remove()
  }
  const svg = root.querySelector('svg')
  if (svg === null) {
    return
  }
  for (const [key, axis] of Object.entries(regionValues.value)) {
    const found = findRegion(key)
    if (found === null) {
      continue
    }
    const box = partsBox(found) ?? { x: 0, y: 0, width: 0, height: 0 }
    const own = found.querySelector('text')
    const size = Number.parseFloat(own?.getAttribute('font-size') ?? '') || 11
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text')
    text.setAttribute('class', VALUE)
    text.setAttribute('x', String(box.x + box.width / 2))
    text.setAttribute('y', String(box.y - size * 0.45))
    text.setAttribute('text-anchor', 'middle')
    text.setAttribute('font-size', String(size))
    text.setAttribute('data-knob', axis.id)
    text.textContent = axis.id === props.scanned ? SCANNED : knobValueText(axis, knobValue(axis))
    const parent = found.localName === 'g' ? found : (found.parentNode as Element | null)
    parent?.appendChild(text)
    keepInside(svg, text)
  }
}

/**
 * Move a value printed beside a region inside the drawing where it is wider than the room the
 * region leaves it at an edge, e.g. the label of a choice over a region at the left of the
 * drawing, which would be cut by the edge of the drawing.
 *
 * @param svg the drawing
 * @param text the value, centred on its region
 */
function keepInside(svg: SVGSVGElement, text: SVGTextElement): void {
  const view = svg.viewBox.baseVal as DOMRect | null
  if (view === null || view.width <= 0 || typeof text.getBBox !== 'function') {
    return
  }
  let box: DOMRect
  try {
    box = text.getBBox()
  } catch {
    return
  }
  // the glyphs of a bold text reach a little beyond its box of advances, so it keeps a margin of
  // a quarter of its size from the edge
  const margin = (Number.parseFloat(text.getAttribute('font-size') ?? '') || 11) / 4
  const left = view.x + margin - box.x
  const right = box.x + box.width - (view.x + view.width - margin)
  const shift = left > 0 ? left : right > 0 ? -right : 0
  if (shift !== 0) {
    text.setAttribute('x', String(Number(text.getAttribute('x')) + shift))
  }
}

/** The rotations of the elements of the drawing which turn with a knob, by their element. */
const rotations = new Map<Element, Animation>()

/** Whether the reader asks for reduced motion, which stops every rotation of the drawing. */
const reducedMotion =
  typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)')

/**
 * Apply the bindings of the drawing to the knobs of the page (`drawing.ts`): every bound element
 * takes the style of the value of its knob, the value the controls of the page show, and a
 * rotation turns at the rate of it, smoothly from one rate to the next (`updatePlaybackRate`), and
 * not at all where the reader asks for reduced motion. A binding of a knob the page does not have
 * or which cannot be read sets nothing.
 */
function applyBindings(): void {
  const root = drawing.value
  if (root === null) {
    return
  }
  const seen = new Set<Element>()
  for (const element of root.querySelectorAll<SVGElement>('[data-bind]')) {
    const binding = readBinding(element)
    if (binding === null) {
      continue
    }
    const axis = knobById.value.get(binding.knob) ?? null
    const value = axis === null ? Number.NaN : knobValue(axis)
    for (const [name, property] of Object.entries(bindingStyle(binding, axis, value))) {
      if (property === '') {
        element.style.removeProperty(name)
      } else {
        element.style.setProperty(name, property)
      }
    }
    if (binding.effect !== 'data-bind-speed' || typeof element.animate !== 'function') {
      continue
    }
    seen.add(element)
    const rate = axis === null || reducedMotion?.matches === true ? 0 : rotationRate(binding, value)
    let turning = rotations.get(element)
    if (turning === undefined) {
      turning = element.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], {
        duration: 1000,
        iterations: Infinity,
      })
      rotations.set(element, turning)
    }
    if (rate > 0) {
      turning.updatePlaybackRate(rate)
      turning.play()
    } else {
      turning.pause()
    }
  }
  // the rotations of elements a drawing which was replaced had
  for (const [element, turning] of rotations) {
    if (!seen.has(element)) {
      turning.cancel()
      rotations.delete(element)
    }
  }
}

/**
 * Find the element of a region by its key.
 *
 * @param key the key path or the id of an element of the renderer
 * @returns the element, `null` for none
 */
function findRegion(key: string): Element | null {
  const root = drawing.value
  if (root === null) {
    return null
  }
  for (const element of root.querySelectorAll(`[${KEY}]`)) {
    if (keysOf(element).join(SEPARATOR) === key) {
      return element
    }
  }
  for (const element of root.querySelectorAll(`[${ELEMENT}]`)) {
    if (element.getAttribute(ELEMENT) === key) {
      return element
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
 * drawing on a phone, enlarges it wherever it lands, except on a region of
 * knobs, whose sheet it opens at once: the controls of a knob are read in the
 * sheet whatever the size of the drawing, so the reader slides them with one
 * tap and not two.
 *
 * @param event the click
 */
function click(event: MouseEvent): void {
  if (!enlarged.value && event.detail > 0) {
    measure()
    const target = event.target instanceof Element ? event.target : null
    const knobs = preview.value ? regionOf(target, regionKnobs.value) : null
    if (knobs !== null) {
      openKnobsOf(knobs.key, knobs.element)
      return
    }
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
  const target = event.target instanceof Element ? event.target : null
  const region = regionOf(target, regionKnobs.value)
  if (region !== null) {
    openKnobsOf(region.key, region.element)
    return
  }
  const key = opened(target)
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
  const region =
    target?.classList.contains(LIVE) === true ? regionOf(target, regionKnobs.value) : null
  if (region !== null) {
    event.preventDefault()
    openKnobsOf(region.key, region.element)
    return
  }
  const key = target?.classList.contains(LIVE) === true ? opened(target) : null
  if (key !== null) {
    event.preventDefault()
    select(key)
    shrink()
  }
}

/** A box in a user space of the drawing. */
interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Get the box of an element of the drawing in the user space of its parent: `getBBox` measures
 * an element in its own user space, without its own `transform`, so a part placed by a
 * transform, e.g. the icon of an organ at `translate(305, 8)`, is mapped through it into the
 * space of its siblings, the box of its four corners.
 *
 * @param one the element
 * @returns the box, `null` for an element which draws nothing or cannot be measured
 */
function parentBox(one: Element): Box | null {
  const graphic = one as SVGGraphicsElement
  if (typeof graphic.getBBox !== 'function') {
    return null
  }
  const box = graphic.getBBox()
  if (!(box.width > 0 || box.height > 0)) {
    return null
  }
  // a browser has the list of the transforms of an element; a document without SVG may not
  const transforms = graphic.transform as SVGAnimatedTransformList | undefined
  const list = transforms?.baseVal as { consolidate?: () => SVGTransform | null } | undefined
  const matrix = typeof list?.consolidate === 'function' ? list.consolidate()?.matrix : undefined
  if (matrix === undefined) {
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }
  const xs: number[] = []
  const ys: number[] = []
  for (const x of [box.x, box.x + box.width]) {
    for (const y of [box.y, box.y + box.height]) {
      xs.push(matrix.a * x + matrix.c * y + matrix.e)
      ys.push(matrix.b * x + matrix.d * y + matrix.f)
    }
  }
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const right = Math.max(...xs)
  const bottom = Math.max(...ys)
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Get the box of the parts a region draws, in the user space its parts are placed in: of the
 * element in the space of its parent, or of the parts of a group in the space of the group,
 * each through its own transform (`parentBox`), without the box which takes its clicks (`HIT`)
 * and the value printed beside it (`VALUE`), so neither grows the box the other is placed
 * from, however often the figure is decorated and its values printed again. The box is tight
 * around what the region draws, so the focus outline of a group, which the box of its clicks is
 * part of, is the outline of its visible parts.
 *
 * @param element the element of the region
 * @returns the box, `null` for an element which draws nothing or cannot be measured
 */
function partsBox(element: Element): Box | null {
  const parts =
    element.localName === 'g'
      ? [...element.children]
          .filter((one) => !one.classList.contains(HIT) && !one.classList.contains(VALUE))
          .map(parentBox)
      : [parentBox(element)]
  const boxes = parts.filter((one): one is Box => one !== null)
  if (boxes.length === 0) {
    return null
  }
  const left = Math.min(...boxes.map((one) => one.x))
  const top = Math.min(...boxes.map((one) => one.y))
  const right = Math.max(...boxes.map((one) => one.x + one.width))
  const bottom = Math.max(...boxes.map((one) => one.y + one.height))
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : null
}

/**
 * Give every group which is a control a transparent box over its parts, which takes the clicks
 * inside it in every browser: an outline without a fill takes a click on its line alone, and
 * `pointer-events: bounding-box`, which would take the box, is a property of Chromium only.
 *
 * @param root the wrapper of the drawing
 */
function hitBoxes(root: HTMLElement): void {
  for (const old of root.querySelectorAll(`.${HIT}`)) {
    old.remove()
  }
  for (const group of root.querySelectorAll<SVGGElement>(`g.${LIVE}`)) {
    const box = partsBox(group)
    if (box === null) {
      continue
    }
    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    hit.setAttribute('class', HIT)
    for (const [name, value] of [
      ['x', box.x],
      ['y', box.y],
      ['width', box.width],
      ['height', box.height],
    ] as const) {
      hit.setAttribute(name, String(value))
    }
    hit.setAttribute('fill', 'none')
    hit.setAttribute('pointer-events', 'all')
    hit.setAttribute('aria-hidden', 'true')
    group.insertBefore(hit, group.firstChild)
  }
}

/** Draw what the element is told: which elements are controls and which are marked. */
function decorate(): void {
  const root = drawing.value
  if (root === null) {
    return
  }
  decorateControls(root)
  hitBoxes(root)
}

/**
 * Mark the controls of the drawing: the regions of knobs and the paths which open panels.
 *
 * @param root the wrapper of the drawing
 */
function decorateControls(root: HTMLElement): void {
  const marked = new Set(props.marked)
  for (const element of root.querySelectorAll<HTMLElement>(`[${KEY}], [${ELEMENT}]`)) {
    const keyed = element.hasAttribute(KEY)
    const path = keyed ? keysOf(element).join(SEPARATOR) : (element.getAttribute(ELEMENT) ?? '')
    const knobs = regionKnobs.value[path]
    if (knobs !== undefined) {
      element.classList.add(LIVE)
      element.classList.remove(MARKED)
      element.dataset.region = path
      element.setAttribute('role', 'button')
      element.setAttribute('tabindex', '0')
      element.setAttribute('aria-haspopup', 'dialog')
      element.setAttribute('aria-label', `Settings: ${knobs.map((one) => one.label).join(', ')}`)
      element.removeAttribute('aria-pressed')
      continue
    }
    if (element.dataset.region !== undefined) {
      delete element.dataset.region
      element.removeAttribute('aria-haspopup')
    }
    if (!keyed) {
      element.classList.remove(LIVE)
      for (const attribute of ['role', 'tabindex', 'aria-label']) {
        element.removeAttribute(attribute)
      }
      continue
    }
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

// shallow: the app replaces them, and a deep watch would walk the whole svg string
watch(
  () => [props.figure, props.marked, props.labels, props.knobs] as const,
  () => {
    decorate()
    printValues()
    applyBindings()
  },
  { flush: 'post' },
)

// the values beside the regions and the elements bound to the knobs follow every movement of a
// knob
watch(
  () => [props.settings, props.scanned] as const,
  () => {
    printValues()
    applyBindings()
  },
  { flush: 'post' },
)

// a figure taken away or replaced closes the knobs of a region
watch(
  () => props.figure,
  () => {
    if (openRegion.value !== null && regionKnobs.value[openRegion.value] === undefined) {
      closeKnobs()
    }
  },
)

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
  printValues()
  applyBindings()
  reducedMotion?.addEventListener('change', applyBindings)
  measure()
  document.addEventListener('pointerdown', outside, true)
})

onBeforeUnmount(() => {
  reducedMotion?.removeEventListener('change', applyBindings)
  for (const turning of rotations.values()) {
    turning.cancel()
  }
  rotations.clear()
  resized?.disconnect()
  document.removeEventListener('pointerdown', outside, true)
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
      <div
        v-if="openRegion !== null && !sheet"
        ref="popover"
        class="knob-pop"
        part="knobs"
        role="dialog"
        :aria-label="openTitle"
        :style="{ left: `${popoverAt.left}px`, top: `${popoverAt.top}px` }"
        @keydown="popoverKey"
      >
        <div class="knob-pop-head">
          <span class="knob-pop-title">{{ SETTINGS_TITLE }}</span>
          <button
            type="button"
            class="button"
            aria-label="Close the settings"
            title="Close the settings"
            @click="closeKnobs"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
            </svg>
          </button>
        </div>
        <KnobControl
          v-for="axis of openKnobs"
          :key="axis.id"
          :gutter="iconGutter(openKnobs.map((one) => one.icon))"
          :axis="axis"
          :value="knobValue(axis)"
          :scanned="axis.id === props.scanned"
          :scannable="props.scans.includes(axis.id)"
          :marks="axis.id === props.scanned ? props.marks : []"
          @input="moveKnob(axis, $event, false)"
          @change="moveKnob(axis, $event, true)"
          @scan="scanKnob(axis)"
        />
      </div>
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
    <!-- the knobs of a region on a phone: a sheet at the bottom of the window, of controls of
         the full width -->
    <dialog
      v-if="Object.keys(regionKnobs).length > 0"
      ref="sheetDialog"
      class="knob-sheet"
      part="knob-sheet"
      :aria-label="openTitle"
      @close="openRegion = null"
      @click="besideSheet"
      @keydown="keepControlKeys($event)"
    >
      <div class="knob-pop-head">
        <span class="knob-pop-title">{{ SETTINGS_TITLE }}</span>
        <button
          type="button"
          class="button"
          aria-label="Close the settings"
          title="Close the settings"
          @click="closeKnobs"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
          </svg>
        </button>
      </div>
      <div v-if="sheet" class="knob-sheet-controls">
        <KnobControl
          v-for="axis of openKnobs"
          :key="axis.id"
          :gutter="iconGutter(openKnobs.map((one) => one.icon))"
          :axis="axis"
          :value="knobValue(axis)"
          :scanned="axis.id === props.scanned"
          :scannable="props.scans.includes(axis.id)"
          :marks="axis.id === props.scanned ? props.marks : []"
          @input="moveKnob(axis, $event, false)"
          @change="moveKnob(axis, $event, true)"
          @scan="scanKnob(axis)"
        />
      </div>
    </dialog>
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
/* the value of a knob printed beside its region, in the accent of a value which can be changed */
.drawing .k-value {
  fill: var(--_accent);
  font-family: var(--_font);
  font-weight: 600;
  pointer-events: none;
}

/* the knobs of a region beside it, a card over the drawing */
.knob-pop {
  position: absolute;
  z-index: 3;
  display: flex;
  box-sizing: border-box;
  flex-direction: column;
  gap: 8px;
  width: min(280px, 100%);
  padding: 10px 12px 12px;
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  box-shadow:
    0 4px 12px light-dark(rgb(16 24 40 / 14%), rgb(0 0 0 / 50%)),
    0 1px 3px light-dark(rgb(16 24 40 / 10%), rgb(0 0 0 / 40%));
  color: var(--_fg);
  font-size: var(--_font-size);
  line-height: 1.45;
}

.knob-pop-head {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

.knob-pop-title {
  font-size: 13px;
  font-weight: 600;
}

/* the knobs of a region on a phone: a sheet of the width of the window at its bottom */
.knob-sheet {
  box-sizing: border-box;
  width: 100vw;
  max-width: 100vw;
  margin: auto 0 0;
  padding: 14px 16px calc(18px + env(safe-area-inset-bottom, 0px));
  border: 0;
  border-top: 1px solid var(--_line);
  border-radius: var(--_radius) var(--_radius) 0 0;
  background: var(--_bg-card);
  color: var(--_fg);
  font-family: var(--_font);
  font-size: 14px;
  line-height: 1.45;
}

.knob-sheet::backdrop {
  background: rgb(0 0 0 / 35%);
}

.knob-sheet-controls {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 10px;
}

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

/* only what opens a panel or knobs is drawn as a control; a part of a technical drawing is
   often an outline without a fill, which is a control over the whole of its box and not only
   over its lines: a group takes clicks on the box of its parts (`HIT`), a single shape on its
   inside as well as on its line */
.drawing .k-live {
  cursor: pointer;
}

.drawing .k-live:not(g) {
  pointer-events: all;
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
