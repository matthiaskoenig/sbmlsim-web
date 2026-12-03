/**
 * The renderer of the figures of sbmlsim-core, which a page registers.
 *
 * A map panel and a live figure are drawn by the renderer of sbmlsim-core (`plot.wasm` and its
 * interaction layer `figure.mjs`), the one renderer of the static figures of sbmlsim, so a figure
 * of a report and its live version are one drawing. This library does not carry the renderer:
 * the page which hosts the elements loads it and registers it, as it registers an endpoint
 * `local:<name>`, and the app of a model which sbmlsim writes does so from the bytes it embeds:
 *
 *     sbmlsimWeb.registerRenderer(
 *       sbmlsimCore.loadPlot(bytes).then((plot) => ({
 *         plot,
 *         attachFigure: sbmlsimCore.attachFigure,
 *         boxStats: sbmlsimCore.boxStats,
 *         histogram: sbmlsimCore.histogram,
 *       })),
 *     )
 *
 * An element which needs it waits for the registration as long as its timeout lets it, so the
 * order of the scripts of a page does not matter.
 *
 * The interaction layer styles the state of a figure (a hidden group, a dimmed one, the read-out)
 * with a stylesheet it puts into the head of the document, which does not reach into a shadow
 * root: an element copies it into its own root (`adoptFigureStyle`).
 */

/** The renderer of the figures, the `Plot` of `sbmlsim-core/plot` as far as this library calls it. */
export interface Plot {
  /** The colour of every value on a scale, `missing` for a value without one. */
  colors(request: { scale: object; values: (number | null)[]; missing?: string }): string[]
  /** The SVG of a spec. */
  render(spec: object): string
  /**
   * The geometry of a spec, the rectangle of every plot, which a population panel measures its
   * tick labels with; absent in a renderer which carries none, whose labels are estimated.
   */
  geometry?(spec: object): { plots: { id: string; rect: { x: number; width: number } }[] }
}

/** A drawn figure, the `FigureHandle` of `sbmlsim-core/figure` as far as this library calls it. */
export interface FigureHandle {
  /** Draw a new spec, recolouring polygons in place where only their values or scale changed. */
  update(spec: object): void
  /** Remove the listeners, leaving the static figure. */
  dispose(): void
}

/**
 * The statistics of the box of a sample, the `BoxStats` of the mark `box` of the spec `figure/1`,
 * as `boxStats` of `sbmlsim-core/summary` gives them.
 */
export interface BoxStats {
  /** The lower whisker. */
  low_whisker: number
  /** The first quartile. */
  q1: number
  /** The median. */
  median: number
  /** The third quartile. */
  q3: number
  /** The upper whisker. */
  high_whisker: number
  /** The values beyond the whiskers, in the order of the sample. */
  outliers: number[]
}

/**
 * What a page registers: the renderer, the function which attaches a figure and the summaries of
 * a sample which a population panel draws.
 *
 * The summaries are optional, so a page which registered the renderer before population panels
 * (sbmlsim-core 0.64 and earlier) keeps working: its panels, map panels and live figures draw, and
 * a population panel shows the reason it does not.
 */
export interface Renderer {
  /** The renderer, `loadPlot(...)` of `sbmlsim-core/plot`. */
  plot: Plot
  /** `attachFigure` of `sbmlsim-core/figure`. */
  attachFigure: (
    container: Element,
    plot: Plot,
    spec: object,
    options?: Record<string, unknown>,
  ) => FigureHandle
  /**
   * `boxStats` of `sbmlsim-core/summary` (0.65.0 and later): the box of a sample whose values
   * which are not finite are left out, `null` for a sample without a finite value.
   */
  boxStats?: (values: (number | null)[]) => BoxStats | null
  /**
   * `histogram` of `sbmlsim-core/summary` (0.65.0 and later): `bins` bins of equal width over
   * the range of the finite values of a sample, `null` for a sample without one.
   */
  histogram?: (
    values: (number | null)[],
    bins?: number,
  ) => { edges: number[]; counts: number[] } | null
}

/** The id of the stylesheet the interaction layer of sbmlsim-core puts into the document. */
export const FIGURE_STYLE_ID = 'sbmlsim-figure-style'

/** The event of the interaction layer of a pick of a polygon. */
export const PICK_EVENT = 'sbmlsim-pick'

let registered: Renderer | null = null
let failed: unknown = null
const waiting = new Set<{ resolve: (renderer: Renderer) => void; reject: (e: unknown) => void }>()

/**
 * Register the renderer of the figures.
 *
 * @param renderer the renderer, or a promise of it, which the elements wait for; a later call
 *   replaces it for the elements which ask after it
 */
export function registerRenderer(renderer: Renderer | Promise<Renderer>): void {
  failed = null
  void Promise.resolve(renderer).then(
    (one) => {
      registered = one
      for (const wait of waiting) {
        wait.resolve(one)
      }
      waiting.clear()
    },
    (error: unknown) => {
      failed = error
      for (const wait of waiting) {
        wait.reject(error)
      }
      waiting.clear()
    },
  )
}

/**
 * Get the renderer, waiting for its registration.
 *
 * @param signal stops the wait
 * @returns the renderer
 * @throws the reason of the signal when it stops the wait, and the error of a registration which
 *   failed
 */
export function renderer(signal?: AbortSignal): Promise<Renderer> {
  if (registered !== null) {
    return Promise.resolve(registered)
  }
  if (failed !== null) {
    return Promise.reject(
      failed instanceof Error ? failed : new Error('The registration of the renderer failed.'),
    )
  }
  return new Promise<Renderer>((resolve, reject) => {
    const wait = {
      resolve: (one: Renderer) => {
        signal?.removeEventListener('abort', stop)
        resolve(one)
      },
      reject: (error: unknown) => {
        signal?.removeEventListener('abort', stop)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    }
    const stop = (): void => {
      waiting.delete(wait)
      reject(signal?.reason instanceof Error ? signal.reason : new Error('stopped'))
    }
    if (signal?.aborted === true) {
      stop()
      return
    }
    signal?.addEventListener('abort', stop, { once: true })
    waiting.add(wait)
  })
}

/**
 * Get the renderer, waiting for its registration at most a while.
 *
 * @param ms the most milliseconds to wait
 * @param signal stops the wait
 * @returns the renderer, `null` where none was registered in time or its registration failed
 * @throws the reason of the signal when it stops the wait
 */
export async function rendererWithin(ms: number, signal?: AbortSignal): Promise<Renderer | null> {
  const controller = new AbortController()
  const stop = (): void => {
    controller.abort()
  }
  signal?.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, ms)
  try {
    return await renderer(controller.signal)
  } catch (error) {
    if (signal?.aborted === true) {
      throw error
    }
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/**
 * Copy the stylesheet of the interaction layer into a shadow root, once.
 *
 * @param root the shadow root of an element which drew a figure
 */
export function adoptFigureStyle(root: ShadowRoot | null): void {
  if (root === null) {
    return
  }
  if (root.getElementById(FIGURE_STYLE_ID) !== null) {
    return
  }
  const style = document.getElementById(FIGURE_STYLE_ID)
  if (style === null) {
    return
  }
  const copy = document.createElement('style')
  copy.id = FIGURE_STYLE_ID
  copy.textContent = style.textContent
  root.append(copy)
}

/** Forget the renderer, for the tests. */
export function resetRenderer(): void {
  registered = null
  failed = null
  waiting.clear()
}
