/**
 * sbmlsim-web: the renderer of the interactive panels of an SBML model.
 *
 * Importing this module registers the custom elements `<sbmlsim-panel>`, `<sbmlsim-app>`,
 * `<sbmlsim-figure>`, `<sbmlsim-map-panel>`, `<sbmlsim-live-figure>` and `<sbmlsim-population>`,
 * so a page loads one script and writes one tag. The registration is a no-op where
 * the tag name is taken already, which is what a page which loads the library
 * twice does, and it does nothing at all where there is no `customElements` at
 * all, which is what node and a server side render are; `register(tagName)` is
 * there for a page which wants the element under a name of its own.
 *
 * The library speaks the versioned contracts of an sbmlsim endpoint
 * (`panel/2`, `paneldata/1`, `app/1`, `mappanel/1`, `livefigure/2`,
 * `populationpanel/1`, `populationresult/1`) and nothing else: see `./contract`.
 * A map panel, a live figure and a population panel are drawn by the renderer
 * of sbmlsim-core, which a page registers (`registerRenderer`), a population
 * panel with its summaries of a sample (`boxStats`, `histogram`).
 * `PanelClient` is the one place which calls `fetch`, or the function a page
 * registered for an endpoint `local:<name>` (`registerEndpoint`), which
 * answers the routes inside the page, e.g. on a simulator in a Web Worker;
 * `interpolate` reads a position between the points of a grid which was
 * fetched once, `plotSvg` draws the figure as one inline SVG string in the
 * tokens of `./theme.css`, which a host loads to get the design system and
 * overrides token by token.
 */

import { defineCustomElement } from 'vue'

import type { AppFigure, PanelAxis, SimulateResponse } from './contract'
import type { DrawnFigure } from './interpolate'
import SbmlsimApp from './SbmlsimApp.ce.vue'
import SbmlsimFigure from './SbmlsimFigure.ce.vue'
import SbmlsimLiveFigure from './SbmlsimLiveFigure.ce.vue'
import SbmlsimMapPanel from './SbmlsimMapPanel.ce.vue'
import SbmlsimPanel from './SbmlsimPanel.ce.vue'
import SbmlsimPopulation from './SbmlsimPopulation.ce.vue'
import {
  APP_TAG,
  FIGURE_TAG,
  LIVE_TAG,
  MAP_TAG,
  PANEL_TAG,
  POPULATION_TAG,
  placeFigureTag,
  placeLiveTag,
  placeMapTag,
  placePanelTag,
  placePopulationTag,
} from './tags'

export {
  CONTRACTS,
  ContractError,
  KNOB_ICONS,
  checkContract,
  figureOf,
  kindOf,
  shownPanels,
  showsFigure,
} from './contract'
export type {
  AppDeclaration,
  AppFigure,
  AppPage,
  AppVariant,
  Band,
  ContractVersion,
  ColorScale,
  CurveScale,
  FigureSpec,
  Grid,
  GridAxis,
  HealthResponse,
  KnobIcon,
  KnobKind,
  LiveBinding,
  LiveDeclaration,
  LiveElement,
  LiveSimulateResponse,
  MapDeclaration,
  MapGeometry,
  MapMark,
  MapReadout,
  ModelSummary,
  ModelsResponse,
  ObservationNoise,
  PanelAxis,
  PanelBand,
  PanelChange,
  PanelSteadyState,
  LinearConversion,
  PanelChoice,
  PanelCurve,
  PanelDataDeclaration,
  PanelDataResponse,
  PanelDataSeries,
  PanelDeclaration,
  PanelLimits,
  PanelSimulation,
  PanelSummary,
  PanelTexts,
  PanelUncertainty,
  PanelsResponse,
  PartKind,
  DrawHistogram,
  LogNormalDraw,
  MultivariateNormalDraw,
  NormalDraw,
  PanelPopulation,
  PanelScalar,
  PanelScanAxis,
  PopulationDeclaration,
  PopulationDraw,
  PopulationLimits,
  PopulationLookup,
  PopulationMeasured,
  PopulationParameter,
  PopulationPlot,
  PopulationRequest,
  PopulationResponse,
  PopulationStatus,
  PopulationTable,
  ScalarBoxPlot,
  Provenance,
  Scenario,
  SharedKnob,
  SharedPanel,
  SimulateRequest,
  SimulateResponse,
  Status,
  Uncertainty,
} from './contract'
export {
  DEFAULT_TIMEOUT,
  FAILURE_MESSAGES,
  LOCAL_PREFIX,
  PanelClient,
  PanelRequestError,
  failureKind,
  registerEndpoint,
} from './client'
export type { EndpointFetch, FailureKind } from './client'
export {
  DRAWING_BINDINGS,
  DRAWING_EFFECTS,
  bindingStyle,
  rampColour,
  readBinding,
  rotationRate,
} from './drawing'
export type { DrawingBinding, DrawingEffect, Stop } from './drawing'
export { interpolate, interpolateBands, interpolatePredictions } from './interpolate'
export { filledSpec, fittedSpec } from './live'
export {
  MISSING,
  SPEEDS,
  frameAt,
  framesOf,
  mapSpec,
  playStep,
  scaleOf,
  valuesAt,
  zoneCurves,
  zoneSpec,
} from './map'
export type { MapRun, MapState, ZoneState } from './map'
export { PICK_EVENT, registerRenderer } from './renderer'
export type { BoxStats, FigureHandle, Plot, Renderer } from './renderer'
export {
  COUNT_LABEL,
  DARK_COLORS,
  LIGHT_COLORS,
  NO_SUMMARIES,
  POPULATION_CONCURRENCY,
  POPULATION_TOKENS,
  drawsPopulations,
  populationProgress,
  populationRequest,
  populationSpec,
  requestValues,
  runQueue,
} from './population'
export type {
  PopulationColors,
  PopulationProgress,
  PopulationSlot,
  PopulationState,
  QueueSlot,
} from './population'
export type { DrawnBand, DrawnFigure } from './interpolate'
export { canvasMeasure, fontOf } from './measure'
export type { FigureFont } from './measure'
export {
  FROZEN_RUNS,
  drawnExtent,
  frozenDash,
  plotFigure,
  plotGeometry,
  plotSvg,
  seriesColour,
  tableMeasure,
} from './plot'
export type {
  AxisEnds,
  BandKey,
  BandLabelPlace,
  BandLabelPlaces,
  FrozenRun,
  Limits,
  PlotBox,
  PlotFigure,
  PlotGeometry,
  PlotSpec,
  Points,
  ReferenceBand,
  Series,
  SeriesBand,
  TextMeasure,
} from './plot'

export { APP_TAG, FIGURE_TAG, LIVE_TAG, MAP_TAG, PANEL_TAG, POPULATION_TAG }

/**
 * `<sbmlsim-panel>` as a page sees it: an element with its methods, which
 * `document.querySelector('sbmlsim-panel')` gives a TypeScript host.
 */
export interface SbmlsimPanelHTMLElement extends HTMLElement {
  /** Start the panel, or lift a freeze and do what it dropped. */
  activate(): Promise<void>
  /** Stop every pending request and freeze the knobs. */
  freeze(): void
  /** Put every knob back to the value its declaration states. */
  reset(): void
  /**
   * Set the scale of the y axis as a click on the switch of the panel does, where its curves
   * share one scale.
   *
   * @param on whether the axis is logarithmic
   */
  setLog(on: boolean): void
  /**
   * The answer of the last simulation of this panel, a copy, or `null`.
   *
   * `null` before the first answer, for a failure and for the stored fallback of a
   * declaration, which is no simulation. A readout which computes something of its own from
   * the curves a panel drew reads it here rather than running the same simulation again.
   */
  result(): SimulateResponse | null
  /**
   * The figure this panel draws, one curve per id at the position of its controls, or `null`.
   *
   * The grid of the last run read where the knobs stand, which is the figure itself.
   * `sbmlsim-shown` says when it changed.
   */
  drawn(): DrawnFigure | null
}

/** `<sbmlsim-app>` as a page sees it, an element which is driven by its attributes alone. */
export type SbmlsimAppHTMLElement = HTMLElement

/**
 * `<sbmlsim-figure>` as a page sees it: the drawing of a model, which is driven by its
 * properties and reports a click as `sbmlsim-figure-select`, `detail: { key }`, and a movement
 * of a control of a region of knobs as `sbmlsim-figure-knob`, `detail: { knob, value, release }`.
 */
export interface SbmlsimFigureHTMLElement extends HTMLElement {
  /** The figure of the app, `null` for none. */
  figure: AppFigure | null
  /** The key paths whose readouts are on screen, drawn marked. */
  marked: string[]
  /** The names of the key paths, the accessible names of the controls; the key path without one. */
  labels: Record<string, string>
  /** The declarations of the knobs the regions of the drawing open (`AppFigure.knobs`). */
  knobs: PanelAxis[]
  /** The values of those knobs by their ids, which the regions print and their controls show. */
  settings: Record<string, number>
}

/**
 * `<sbmlsim-map-panel>`, `<sbmlsim-live-figure>` and `<sbmlsim-population>` as a page sees them:
 * elements of the attributes of a panel (`endpoint`, `model`, `panel`, `variant`, `values`,
 * `head`, `timeout`, `heading-level`, `auto`; a population takes no `values`, its knobs are its
 * own) and its methods `activate()`, `freeze()` and `reset()`, which dispatch `sbmlsim-result` and
 * `sbmlsim-error` as a panel does.
 */
export interface SbmlsimPartHTMLElement extends HTMLElement {
  /** Start the element, or lift a freeze. */
  activate(): Promise<void>
  /** Stop every pending request, and the play of a map. */
  freeze(): void
  /** Put every knob the element draws back to its default. */
  reset(): void
}

/**
 * The class of a custom element of the package, which the browser builds an
 * element of; it is typed as the element a page sees and not as the class of
 * vue it is built with, so the types of the package import nothing of vue,
 * which every bundle inlines.
 */
export interface ElementClass<Element extends HTMLElement> {
  new (): Element
  readonly prototype: Element
}

/**
 * Type the class of a custom element vue built as the element a page sees.
 *
 * @param built the class
 * @returns the same class
 */
function elementClass<Element extends HTMLElement>(
  built: CustomElementConstructor,
): ElementClass<Element> {
  return built as ElementClass<Element>
}

declare global {
  interface HTMLElementTagNameMap {
    'sbmlsim-panel': SbmlsimPanelHTMLElement
    'sbmlsim-app': SbmlsimAppHTMLElement
    'sbmlsim-figure': SbmlsimFigureHTMLElement
    'sbmlsim-map-panel': SbmlsimPartHTMLElement
    'sbmlsim-live-figure': SbmlsimPartHTMLElement
    'sbmlsim-population': SbmlsimPartHTMLElement
  }
}

/**
 * The class of `<sbmlsim-panel>`, a custom element with a shadow root.
 *
 * It carries the attributes `endpoint`, `model`, `panel`, `layout`, `theme`,
 * `hover`, `data`, `fallback`, `timeout`, `heading-level`, `variant`, `values`,
 * `draws`, `auto`, `log`, `head` and `size` and the methods `activate()`, `freeze()`,
 * `reset()` and `setLog()`. It dispatches
 * `sbmlsim-error` when a request failed and `sbmlsim-result`, with the
 * `provenance` and the `spec_hash` of the answer, when a simulation succeeded:
 * never for a failure and never for a stored fallback, which is no simulation.
 */
export const SbmlsimPanelElement = elementClass<SbmlsimPanelHTMLElement>(
  defineCustomElement(SbmlsimPanel),
)

/**
 * The class of `<sbmlsim-app>`, the shell of the app of a model.
 *
 * It carries the attributes `endpoint`, `model`, `page`, `selection`, `theme`, `timeout`,
 * `draws` and `heading-level`, and it dispatches `sbmlsim-error` when the app could not be
 * read, `sbmlsim-page`, with the id of the page, when a reader switches the
 * page, and `sbmlsim-selection`, with the ids of the panels shown, when the selection changes. It places the panels under the tag `register` was called with, so the
 * panel has to be registered under it where the shell is used.
 */
export const SbmlsimAppElement = elementClass<SbmlsimAppHTMLElement>(
  defineCustomElement(SbmlsimApp),
)

/**
 * The class of `<sbmlsim-figure>`, the drawing of a model as the control of its app.
 *
 * It carries the properties `figure`, `marked` and `labels` and dispatches `sbmlsim-figure-select` with
 * the `key` path of the element a reader clicked, where that opens a panel.
 */
export const SbmlsimFigureElement = elementClass<SbmlsimFigureHTMLElement>(
  defineCustomElement(SbmlsimFigure),
)

/** The class of `<sbmlsim-map-panel>`, the map panel of a model (`mappanel/1`). */
export const SbmlsimMapPanelElement = elementClass<SbmlsimPartHTMLElement>(
  defineCustomElement(SbmlsimMapPanel),
)

/** The class of `<sbmlsim-live-figure>`, a live figure of a model (`livefigure/2`). */
export const SbmlsimLiveFigureElement = elementClass<SbmlsimPartHTMLElement>(
  defineCustomElement(SbmlsimLiveFigure),
)

/**
 * The class of `<sbmlsim-population>`, a population panel of a model (`populationpanel/1`): the
 * box of every scalar of its virtual patients at every value of the scan of one of its knobs and
 * the histograms of their draws, one request per value of the scan.
 */
export const SbmlsimPopulationElement = elementClass<SbmlsimPartHTMLElement>(
  defineCustomElement(SbmlsimPopulation),
)

/**
 * Define one element, unless its tag is taken or there is nothing to define it in.
 *
 * @param tagName the tag
 * @param build builds a class of its own for another tag, since a class of a
 *   custom element belongs to one tag
 * @returns whether this call defined it
 */
function define(tagName: string, build: () => CustomElementConstructor): boolean {
  if (typeof customElements === 'undefined' || customElements.get(tagName) !== undefined) {
    return false
  }
  customElements.define(tagName, build())
  return true
}

/**
 * Register the elements with the browser.
 *
 * @param tagName the tag to register the panel under, `PANEL_TAG` without
 * @param appTagName the tag to register the shell of an app under, `APP_TAG`
 *   without; a class of a custom element belongs to one tag, so another tag is
 *   given a class of its own, built from the same component; the shells place
 *   their panels under `tagName`, which a shell reads when it is created, so a
 *   second call changes what the shells built after it place and leaves the
 *   ones already on the page as they are
 * @param figureTagName the tag to register the figure of a model under, `FIGURE_TAG` without
 * @param mapTagName the tag to register a map panel under, `MAP_TAG` without
 * @param liveTagName the tag to register a live figure under, `LIVE_TAG` without
 * @param populationTagName the tag to register a population panel under, `POPULATION_TAG` without
 * @returns whether this call registered any of them; `false` for tags which
 *   are taken already and for an environment without custom elements, in both
 *   of which the call changes nothing
 */
export function register(
  tagName: string = PANEL_TAG,
  appTagName: string = APP_TAG,
  figureTagName: string = FIGURE_TAG,
  mapTagName: string = MAP_TAG,
  liveTagName: string = LIVE_TAG,
  populationTagName: string = POPULATION_TAG,
): boolean {
  placePanelTag(tagName)
  placeFigureTag(figureTagName)
  placeMapTag(mapTagName)
  placeLiveTag(liveTagName)
  placePopulationTag(populationTagName)
  const panel = define(tagName, () =>
    tagName === PANEL_TAG ? SbmlsimPanelElement : defineCustomElement(SbmlsimPanel),
  )
  const shell = define(appTagName, () =>
    appTagName === APP_TAG ? SbmlsimAppElement : defineCustomElement(SbmlsimApp),
  )
  const figure = define(figureTagName, () =>
    figureTagName === FIGURE_TAG ? SbmlsimFigureElement : defineCustomElement(SbmlsimFigure),
  )
  const map = define(mapTagName, () =>
    mapTagName === MAP_TAG ? SbmlsimMapPanelElement : defineCustomElement(SbmlsimMapPanel),
  )
  const live = define(liveTagName, () =>
    liveTagName === LIVE_TAG ? SbmlsimLiveFigureElement : defineCustomElement(SbmlsimLiveFigure),
  )
  const population = define(populationTagName, () =>
    populationTagName === POPULATION_TAG
      ? SbmlsimPopulationElement
      : defineCustomElement(SbmlsimPopulation),
  )
  return panel || shell || figure || map || live || population
}

register()
