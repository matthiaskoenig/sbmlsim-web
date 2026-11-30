/**
 * The geometry the elements read off the boxes of the dom: where a row of tabs which scrolls
 * comes to rest and what of it is drawn, and where the content of a drawing lies.
 *
 * Every function takes the boxes as plain numbers, as the dom measures them, and touches no dom
 * itself, so what it decides is tested without a layout.
 */

/** The part of a box along one axis, in px of the window. */
export interface Span {
  /** The start of the box, its left edge. */
  left: number
  /** The end of the box, its right edge. */
  right: number
}

/** A box in px of the window, as `getBoundingClientRect` gives it. */
export interface Box extends Span {
  /** Its top edge. */
  top: number
  /** Its bottom edge. */
  bottom: number
}

/** The px within which two edges count as one, the fraction of a pixel of a scaled screen. */
const EDGE = 1

/**
 * The scroll positions a row of tabs comes to rest at: the start of every tab, the ones beyond the
 * last position the row scrolls to taken back to it. At the last one the row ends with its last
 * tab, at every other a tab begins at the start of the view.
 *
 * @param tabs the tabs, in px of the content of the row which scrolls, from its start
 * @param max the most the row scrolls, its content less its view
 * @returns the positions, ascending and each once
 */
export function tabStops(tabs: readonly Span[], max: number): number[] {
  const stops = tabs.map((one) => Math.min(Math.max(one.left, 0), Math.max(max, 0)))
  return [...new Set(stops.map((one) => Math.round(one * 100) / 100))].sort((a, b) => a - b)
}

/**
 * The scroll which steps a row of tabs by a view of whole tabs.
 *
 * A step forward brings the first tab which is not wholly in view to the start of the view; a
 * step back brings the tabs before the first one wholly in view into it, as many as fit, the first
 * of them at the start. Every step comes to rest at a stop of the row (`tabStops`), so a tab begins
 * at the start of the view, or the last tab ends at its end.
 *
 * @param tabs the tabs, in px of the content of the row which scrolls, from its start
 * @param scroll the scroll of the row
 * @param width the width of the view
 * @param max the most the row scrolls
 * @param forward whether the step goes towards the end of the row
 * @returns the scroll the step comes to rest at, `scroll` where nothing lies beyond that edge
 */
export function tabStep(
  tabs: readonly Span[],
  scroll: number,
  width: number,
  max: number,
  forward: boolean,
): number {
  const clamp = (one: number): number => Math.min(Math.max(one, 0), Math.max(max, 0))
  if (forward) {
    if (scroll >= max - EDGE) {
      return scroll
    }
    const next = tabs.findIndex((one) => one.right > scroll + width + EDGE)
    if (next < 0) {
      return clamp(max)
    }
    const target = tabs[next]?.left ?? max
    // a tab which already starts at the start of the view and is wider than it is stepped past
    return clamp(target > scroll + EDGE ? target : (tabs[next + 1]?.left ?? max))
  }
  if (scroll <= EDGE) {
    return scroll
  }
  const first = tabs.findIndex((one) => one.left >= scroll - EDGE)
  const before = first < 0 ? tabs.length - 1 : first - 1
  const end = tabs[before]
  if (before < 0 || end === undefined) {
    return 0
  }
  let start = before
  while (start > 0 && end.right - (tabs[start - 1]?.left ?? 0) <= width + EDGE) {
    start -= 1
  }
  return clamp(tabs[start]?.left ?? 0)
}

/**
 * The scroll which shows a tab whole, the least move from where the row is, at a stop of the row.
 *
 * @param tabs the tabs, in px of the content of the row which scrolls, from its start
 * @param index the tab to show
 * @param scroll the scroll of the row
 * @param width the width of the view
 * @param max the most the row scrolls
 * @returns the scroll, `scroll` where the tab is wholly in view already
 */
export function tabReveal(
  tabs: readonly Span[],
  index: number,
  scroll: number,
  width: number,
  max: number,
): number {
  const tab = tabs[index]
  if (tab === undefined) {
    return scroll
  }
  const clamp = (one: number): number => Math.min(Math.max(one, 0), Math.max(max, 0))
  if (tab.left < scroll - EDGE) {
    return clamp(tab.left)
  }
  if (tab.right > scroll + width + EDGE) {
    // the first stop at which the tab ends inside the view, a tab at the start of the view
    const stop = tabs.slice(0, index + 1).find((one) => tab.right - one.left <= width + EDGE)
    return clamp(stop?.left ?? tab.left)
  }
  return scroll
}

/**
 * The part of the view of a row of tabs which is drawn: from the start of the first tab wholly in
 * view to the end of the last one, so a tab cut by an edge of the view is not drawn at all. A view
 * without a whole tab, a tab wider than the view, is drawn whole.
 *
 * @param tabs the tabs, in px of the content of the row which scrolls, from its start
 * @param scroll the scroll of the row
 * @param width the width of the view
 * @returns the px hidden at the start and at the end of the view
 */
export function tabWindow(
  tabs: readonly Span[],
  scroll: number,
  width: number,
): { start: number; end: number } {
  const whole = tabs.filter(
    (one) => one.left >= scroll - EDGE && one.right <= scroll + width + EDGE,
  )
  const first = whole[0]
  const last = whole.at(-1)
  if (first === undefined || last === undefined) {
    return { start: 0, end: 0 }
  }
  return {
    start: Math.max(0, first.left - scroll),
    end: Math.max(0, scroll + width - last.right),
  }
}

/**
 * The centre of what a drawing draws, in px of the window.
 *
 * It is the centre of the box which holds every part of the drawing but a backdrop: a part which
 * covers the whole drawing, the background a package paints under it, is no content, and a part
 * which has no size, a definition or a style, is none either. A drawing of nothing else has the
 * centre of its own box.
 *
 * @param parts the boxes of the parts of the drawing, its children
 * @param outer the box of the drawing itself
 * @returns the centre of its content
 */
export function contentCentre(parts: readonly Box[], outer: Box): { x: number; y: number } {
  const content = parts.filter(
    (one) =>
      one.right - one.left > 0 &&
      one.bottom - one.top > 0 &&
      !(
        one.left <= outer.left + EDGE &&
        one.top <= outer.top + EDGE &&
        one.right >= outer.right - EDGE &&
        one.bottom >= outer.bottom - EDGE
      ),
  )
  const box =
    content.length === 0
      ? outer
      : {
          left: Math.min(...content.map((one) => one.left)),
          right: Math.max(...content.map((one) => one.right)),
          top: Math.min(...content.map((one) => one.top)),
          bottom: Math.max(...content.map((one) => one.bottom)),
        }
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
}

/**
 * The scale a drawing is read at: its own size, or larger where its labels are drawn smaller than
 * `readable`, so that the label of the middle size reaches it. The middle size and not the
 * smallest one: a drawing of a model names its parts in its larger labels and annotates them in
 * smaller ones, and a drawing scaled until its smallest annotation is `readable` would be panned
 * over a screen and more to read the name of a part.
 *
 * @param sizes the font sizes of the labels, in px of the drawing at its own size
 * @param readable the size a label is read at, in px of the window
 * @returns the scale, 1 for a drawing without labels or whose labels are `readable` already
 */
export function readableScale(sizes: readonly number[], readable: number): number {
  const known = sizes.filter((one) => Number.isFinite(one) && one > 0).sort((a, b) => a - b)
  if (known.length === 0) {
    return 1
  }
  const middle = known.length / 2
  const median =
    known.length % 2 === 1
      ? (known[Math.floor(middle)] ?? 0)
      : ((known[middle - 1] ?? 0) + (known[middle] ?? 0)) / 2
  return Math.max(1, readable / median)
}

/**
 * Whether a drawing in the page is a preview of itself, which a tap enlarges rather than reads:
 * where its box is the width of a phone and it is drawn smaller than `legible` of its own size,
 * so that a finger cannot aim at a part whose label it cannot read. A wider box keeps a click on
 * a part, which a pointer aims at in the drawing as it is.
 *
 * @param width the width the drawing is drawn at in the page, in px
 * @param natural the width the package drew it at, in px
 * @param narrow the width of a box below which it is on a phone, in px
 * @param legible the smallest scale its labels are read at
 * @returns whether it is a preview
 */
export function isPreview(
  width: number,
  natural: number,
  narrow: number,
  legible: number,
): boolean {
  return width > 0 && natural > 0 && width < narrow && width / natural < legible
}
