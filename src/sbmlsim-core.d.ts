/**
 * The modules of the JavaScript host of sbmlsim-core the tests draw and summarize with, a
 * dependency of the development alone: a page registers the renderer and its summaries
 * (`registerRenderer`), the library imports nothing of it. The types are the ones of `Plot`,
 * `FigureHandle` and `BoxStats` of `./renderer`, which an ambient module cannot import.
 */
declare module 'sbmlsim-core/plot' {
  export function loadPlot(source: Uint8Array | ArrayBuffer | string | URL): Promise<{
    colors(request: { scale: object; values: (number | null)[]; missing?: string }): string[]
    render(spec: object): string
  }>
}

declare module 'sbmlsim-core/figure' {
  export function attachFigure(
    container: Element,
    plot: unknown,
    spec: object,
    options?: Record<string, unknown>,
  ): { update(spec: object): void; dispose(): void }
}

declare module 'sbmlsim-core/summary' {
  export function boxStats(
    values: ArrayLike<number | null> & Iterable<number | null>,
    whis?: number,
  ): {
    low_whisker: number
    q1: number
    median: number
    q3: number
    high_whisker: number
    outliers: number[]
  } | null
  export function histogram(
    values: ArrayLike<number | null> & Iterable<number | null>,
    bins?: number,
  ): { edges: number[]; counts: number[] } | null
  export function percentile(sorted: ArrayLike<number>, q: number): number
  export const WHISKERS: number
  export const DEFAULT_BINS: number
}
