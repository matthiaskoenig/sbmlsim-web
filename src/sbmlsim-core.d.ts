/**
 * The modules of the JavaScript host of sbmlsim-core the tests draw with, a dependency of the
 * development alone: a page registers the renderer (`registerRenderer`), the library imports
 * nothing of it. The types are the ones of `Plot` and `FigureHandle` of `./renderer`, which an
 * ambient module cannot import.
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
