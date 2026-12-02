/**
 * The frame of the value axis of a panel: what the figure draws now, held
 * still while a reader moves a knob.
 *
 * The frame follows the curves which are drawn - the state the knobs are at,
 * the lines of an active scan of the page, the band of an active uncertainty,
 * the study data which is shown and the reference bands - and not every point
 * a run covered, so a scenario which moves a knob to a small dose draws its
 * curve in the axis of that dose and not of the largest one of the grid. An
 * axis which fitted every state exactly would move under a reader who drags a
 * knob, though, and redraw the curve at one height with other numbers on the
 * axis, so the frame has hysteresis (`nextFrame`): it grows at once to fit what
 * is drawn, and shrinks only where what is drawn uses less than half of it,
 * and then to fit. A linear frame ends on nice values (`snap`), so a frame
 * which grows grows in steps a reader can follow; the renderer derives the
 * axis from it with its margin and its ticks, and on a logarithmic axis with
 * the rule of the decades (`LOG_DECADES`), which the frame applies before it
 * compares, so it compares what the axis shows.
 *
 * A declared end of the axis (`y_min`, `y_max`) is no frame and wins over it in
 * the renderer.
 */

import { LOG_DECADES, niceStep } from './plot'
import type { Limits } from './plot'

/** The share of its frame what is drawn uses at least, below which the frame shrinks. */
export const SHRINK_BELOW = 0.5

/** The steps a nice end of a linear frame is a multiple of, per span (`niceStep`). */
const SNAP_STEPS = 5

/**
 * Get the part of an extent a logarithmic axis shows: at most `LOG_DECADES`
 * below its largest value.
 *
 * @param extent the extent, both ends positive
 * @returns the extent with its lower end raised to the decades the axis shows
 */
function shown(extent: Limits): Limits {
  return { low: Math.max(extent.low, extent.high / 10 ** LOG_DECADES), high: extent.high }
}

/**
 * Get a linear frame which ends on nice values around an extent.
 *
 * @param extent the extent
 * @returns its ends moved out to the multiples of a nice step of its span, the
 *   extent itself where it has no span
 */
export function snap(extent: Limits): Limits {
  const span = extent.high - extent.low
  if (!(span > 0) || !Number.isFinite(span)) {
    return extent
  }
  const step = niceStep(span, SNAP_STEPS)
  return {
    low: Math.floor(extent.low / step + 1e-9) * step,
    high: Math.ceil(extent.high / step - 1e-9) * step,
  }
}

/**
 * Get the frame of the value axis after the figure changed what it draws.
 *
 * @param held the frame the axis holds now, `null` for none (a first figure,
 *   or one whose axis changed its scale)
 * @param drawn the extent of what the figure draws now (`drawnExtent`),
 *   `null` for nothing
 * @param log whether the axis is logarithmic, where both extents are positive
 * @returns the frame: the held one where it holds what is drawn and what is
 *   drawn uses at least `SHRINK_BELOW` of it, grown to hold what is drawn
 *   where it did not, and fitted to what is drawn where it uses less; the held
 *   one, `null` included, where nothing is drawn
 */
export function nextFrame(held: Limits | null, drawn: Limits | null, log: boolean): Limits | null {
  if (drawn === null) {
    return held
  }
  const now = log ? shown(drawn) : drawn
  const fit = log ? now : snap(now)
  if (held === null) {
    return fit
  }
  let grown = held
  if (!(held.low <= now.low && now.high <= held.high)) {
    const union = { low: Math.min(held.low, now.low), high: Math.max(held.high, now.high) }
    grown = log ? shown(union) : snap(union)
  }
  const span = (limits: Limits): number =>
    log ? Math.log10(limits.high / limits.low) : limits.high - limits.low
  const frameSpan = span(grown)
  // a logarithmic frame which grew by more than its decades cuts its lower end away, and where
  // that cuts what is drawn now, the frame is the one of what is drawn
  if (now.low < grown.low || (frameSpan > 0 && span(now) < SHRINK_BELOW * frameSpan)) {
    return fit
  }
  return grown
}
