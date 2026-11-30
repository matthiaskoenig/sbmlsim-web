/**
 * The geometry the elements read off the boxes of the dom: where a row of tabs which scrolls
 * steps to, and where the content of a drawing lies.
 *
 * Every function takes the boxes as plain numbers, as `getBoundingClientRect` gives them, and
 * touches no dom itself, so what it decides is tested without a layout.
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
 * The scroll of a row of tabs which steps it by whole tabs.
 *
 * A step forward brings the first tab which is not wholly in view, under the fade of the end or
 * beyond it, to the start of the view, just clear of its fade; a step back brings the last tab
 * which is not wholly in view at the start to the end of the view. An edge beyond which no tab
 * lies has no fade, and a step towards it does nothing. A row steps by the tabs it
 * shows and no tab is left cut mid-title by the step itself. A tab wider than the view, which no
 * step shows whole, is stepped past by the view less its fades.
 *
 * @param tabs the tabs of the row in their order
 * @param view the part of the row which is in view
 * @param fade the width of the fade at either edge of the view
 * @param forward whether the step goes towards the end of the row
 * @returns the px to scroll the row by, negative towards its start, 0 where nothing lies beyond
 */
export function tabStep(tabs: readonly Span[], view: Span, fade: number, forward: boolean): number {
  const start = view.left + fade
  const end = view.right - fade
  const room = Math.max(end - start, 0)
  if (forward) {
    // the fade of the end is drawn only where the row goes on beyond the view
    if (!tabs.some((one) => one.right > view.right + EDGE)) {
      return 0
    }
    const next = tabs.find((one) => one.right > end + EDGE)
    if (next === undefined) {
      return 0
    }
    const by = next.left - start
    return by > EDGE ? by : Math.max(room, EDGE)
  }
  if (!tabs.some((one) => one.left < view.left - EDGE)) {
    return 0
  }
  const before = [...tabs].reverse().find((one) => one.left < start - EDGE)
  if (before === undefined) {
    return 0
  }
  const by = before.right - end
  return by < -EDGE ? by : -Math.max(room, EDGE)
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
