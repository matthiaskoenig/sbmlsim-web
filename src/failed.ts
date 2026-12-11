/**
 * The line of a part whose run answered, but some of whose points did not integrate.
 *
 * A point which did not integrate is no error of the run: the endpoint answers it as `null` and
 * names its flat index in `status.failed`, and the part draws what the other points give. What a
 * reader is then not shown is said below the figure, in the same words by a panel and by a map
 * panel, each with the words of what it draws.
 */

/** What a part draws of a run whose points did not all integrate. */
export interface FailedRun {
  /** The flat indices of the points which did not integrate, as `status.failed` names them. */
  failed: readonly number[]
  /** The points of the run (`status.points`). */
  points: number
  /**
   * The values of the scan of the page the run is a grid of, as a reader reads them, in the
   * order of the grid; `null` for a run of no scan.
   */
  scan: readonly string[] | null
  /**
   * Whether the figure shows any value of the run at the state of the knobs; a scan, which names
   * its values which did not run, does not read it.
   */
  drawn: boolean
}

/** What a part does not draw of a run, in its own words. */
export interface FailedWords {
  /** Of a run of no scan which draws nothing. */
  nothing: string
  /** Of one value of a scan. */
  one: string
  /** Of some values of a scan. */
  some: string
  /** Of every value of a scan. */
  every: string
}

/** The words of a panel, which draws curves, and a line per value of a scan. */
export const PANEL_FAILED: FailedWords = {
  nothing: 'no curve is drawn',
  one: 'its line is not drawn',
  some: 'their lines are not drawn',
  every: 'no line is drawn',
}

/** The words of a map panel, which draws maps, and maps per value of a scan. */
export const MAP_FAILED: FailedWords = {
  nothing: 'the maps show no value',
  one: 'its maps show no value',
  some: 'their maps show no value',
  every: 'no map shows a value',
}

/**
 * Say what a reader is not shown of a run because its points did not integrate.
 *
 * A scan draws every value of its knob, so the line names the values which did not run, in the
 * order of the scan, where the scan labels the points of the run. A run of no scan is read at the
 * state of the knobs, so it says that nothing ran at these settings where the figure shows no
 * value, and nothing where the failed points are no part of what is drawn.
 *
 * @param run the failed points of the run and what is drawn of it
 * @param words what the part does not draw, in its words
 * @returns the line, empty for nothing to say
 */
export function failedRunLine(run: FailedRun, words: FailedWords): string {
  const failed = [...new Set(run.failed)].sort((a, b) => a - b)
  if (failed.length === 0) {
    return ''
  }
  const scan = run.scan
  if (scan === null) {
    return run.drawn ? '' : `The simulation did not run at these settings; ${words.nothing}.`
  }
  const values = run.points
  if (failed.length >= values) {
    return `None of the ${String(values)} values of the scan ran; ${words.every}.`
  }
  const labels = scan.length === values ? failed.map((index) => scan[index] ?? '') : []
  const named = labels.length === 0 ? '' : ` (${labels.join(', ')})`
  return failed.length === 1
    ? `One of the ${String(values)} values of the scan did not run${named}; ${words.one}.`
    : `${String(failed.length)} of the ${String(values)} values of the scan did not run${named}; ${words.some}.`
}
