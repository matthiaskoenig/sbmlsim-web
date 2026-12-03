/**
 * The tags of the elements and the ones a shell places its parts under.
 *
 * It is a module of its own because both `index.ts`, which registers the
 * elements, and the shell, which places the panels, need it, and the shell
 * cannot import the index which imports it.
 */

/** The tag the panel is registered under unless a page asks for another one. */
export const PANEL_TAG = 'sbmlsim-panel'

/** The tag the shell of an app is registered under unless a page asks for another one. */
export const APP_TAG = 'sbmlsim-app'

/** The tag the figure of a model is registered under unless a page asks for another one. */
export const FIGURE_TAG = 'sbmlsim-figure'

/**
 * The tag the shells place their panels under, the one `register` was called
 * with last. A shell reads it once, when it is created, so a later call changes
 * what the shells built after it place and leaves the ones already on the page
 * as they are.
 */
let placed: string = PANEL_TAG

/**
 * Get the tag a shell places its panels under.
 *
 * @returns the tag of the panel as `register` registered it
 */
export function placedPanelTag(): string {
  return placed
}

/**
 * Set the tag a shell places its panels under.
 *
 * @param tagName the tag the panel is registered under
 */
export function placePanelTag(tagName: string): void {
  placed = tagName
}

/** The tag the shells place the figure of their model under, the one `register` was called with last. */
let placedFigure: string = FIGURE_TAG

/**
 * Get the tag a shell places its figure under.
 *
 * @returns the tag of the figure as `register` registered it
 */
export function placedFigureTag(): string {
  return placedFigure
}

/**
 * Set the tag a shell places its figure under.
 *
 * @param tagName the tag the figure is registered under
 */
export function placeFigureTag(tagName: string): void {
  placedFigure = tagName
}

/** The tag a map panel is registered under by default. */
export const MAP_TAG = 'sbmlsim-map-panel'

/** The tag a live figure is registered under by default. */
export const LIVE_TAG = 'sbmlsim-live-figure'

/** The tag the shells place a map panel under. */
let placedMap: string = MAP_TAG

/** The tag the shells place a live figure under. */
let placedLive: string = LIVE_TAG

/**
 * Get the tag a shell places a map panel under, which `register` set.
 *
 * @returns the tag
 */
export function placedMapTag(): string {
  return placedMap
}

/**
 * Set the tag a shell places a map panel under.
 *
 * @param tagName the tag
 */
export function placeMapTag(tagName: string): void {
  placedMap = tagName
}

/**
 * Get the tag a shell places a live figure under, which `register` set.
 *
 * @returns the tag
 */
export function placedLiveTag(): string {
  return placedLive
}

/**
 * Set the tag a shell places a live figure under.
 *
 * @param tagName the tag
 */
export function placeLiveTag(tagName: string): void {
  placedLive = tagName
}

/** The tag a population panel is registered under by default. */
export const POPULATION_TAG = 'sbmlsim-population'

/** The tag the shells place a population panel under. */
let placedPopulation: string = POPULATION_TAG

/**
 * Get the tag a shell places a population panel under, which `register` set.
 *
 * @returns the tag
 */
export function placedPopulationTag(): string {
  return placedPopulation
}

/**
 * Set the tag a shell places a population panel under.
 *
 * @param tagName the tag
 */
export function placePopulationTag(tagName: string): void {
  placedPopulation = tagName
}
