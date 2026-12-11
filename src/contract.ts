/**
 * The wire contracts of an sbmlsim endpoint: `panel/2`, `paneldata/1`, `app/1`,
 * `mappanel/1`, `livefigure/2`, `populationpanel/1` and `populationresult/1`.
 *
 * This module is the only place in this library which knows the shape of a
 * payload, and it knows nothing else: it imports nothing, it names no model and
 * no entity of a model, and every id (of a model, a panel, a knob, a curve or a
 * series) is data which comes from the payloads.
 *
 * `null` is the one way a payload says "no unit" and "no value": JSON carries no
 * `NaN`, so a point which did not integrate is `null` in the curves of a grid
 * and its flat index is in `status.failed`. A number which may be absent is
 * `null` here as well and never `undefined`.
 *
 * A payload may grow a field within its version, so a reader ignores the fields
 * it does not know; a field which is removed or changes its meaning is a new
 * version, which `checkContract` refuses, as it refuses every version before
 * the current one: there is no reading of an older payload, so a payload of
 * `panel/1`, of a service or a bundle of sbmlsim 0.65.1 or earlier, is a
 * failure of the contract and not a declaration without bands.
 */

/** The version of each of the contracts, as a payload carries it. */
export const CONTRACTS = {
  panel: 'panel/2',
  data: 'paneldata/1',
  app: 'app/1',
  map: 'mappanel/1',
  live: 'livefigure/2',
  population: 'populationpanel/1',
  populationResult: 'populationresult/1',
} as const

/**
 * The names of the icons a knob may name (`PanelAxis.icon`), the list
 * `KNOB_ICONS` of `sbmlsim.panel`, which refuses any other name in a
 * declaration. A name is data, the drawing of each is this library's
 * (`icons.ts`), and a name this library does not know draws no icon.
 */
export const KNOB_ICONS = [
  'liver',
  'kidney',
  'heart',
  'blood-flow',
  'scalpel',
  'body-weight',
  'age',
  'sex',
  'pill',
  'clock',
  'food',
  'drug-interaction',
  'gene',
  'temperature',
  'pump',
  'oxygen',
] as const

/** The name of an icon of a knob. */
export type KnobIcon = (typeof KNOB_ICONS)[number]

/** The version of one of the contracts, the `contract` of a payload. */
export type ContractVersion = (typeof CONTRACTS)[keyof typeof CONTRACTS]

/** A payload of a contract version this library does not speak. */
export class ContractError extends Error {
  /**
   * The `contract` of the payload as it carries it: a version for a payload
   * which states one, a value of another type for one which states something
   * which is no version, `undefined` for one which states none.
   */
  readonly contract: unknown
  /** The version which was expected. */
  readonly expected: string

  /**
   * Build the error of a payload which is not of the expected version.
   *
   * @param contract the `contract` of the payload, `undefined` for none
   * @param expected the version which was expected
   */
  constructor(contract: unknown, expected: string) {
    super(ContractError.of(contract, expected))
    this.name = 'ContractError'
    this.contract = contract
    this.expected = expected
  }

  /**
   * Get the message of a payload which is not of the expected version.
   *
   * @param contract the `contract` of the payload
   * @param expected the version which was expected
   * @returns the message, which names what the payload carries and what was
   *   expected, and says which of the two cases it is
   */
  private static of(contract: unknown, expected: string): string {
    const wanted = `'${expected}'`
    if (contract === undefined) {
      return `The payload carries no contract and is not of ${wanted}.`
    }
    if (typeof contract === 'string') {
      return `The payload is of the contract '${contract}' and not of ${wanted}.`
    }
    return (
      `The payload carries ${ContractError.shown(contract)} as its contract, which is ` +
      `no version, and is not of ${wanted}.`
    )
  }

  /**
   * Show the `contract` of a payload which is no version at all.
   *
   * @param contract the `contract` of the payload, which is no string
   * @returns what it carries where that is a value to show, and what kind of
   *   value it is otherwise
   */
  private static shown(contract: unknown): string {
    switch (typeof contract) {
      case 'number':
      case 'boolean':
      case 'bigint':
        return String(contract)
      case 'object':
        return contract === null ? 'null' : 'an object'
      default:
        return `a value of the type ${typeof contract}`
    }
  }
}

/**
 * Check that a body is of the expected contract version.
 *
 * @param body the parsed body of an answer of the endpoint
 * @param expected the version it has to carry, one of `CONTRACTS`; an earlier
 *   version of the contract is refused as every other one
 * @throws ContractError for a body of another version, for one whose `contract`
 *   is no version and for one which carries no `contract` at all, a body which
 *   is no object among them
 */
export function checkContract(body: unknown, expected: string): void {
  const contract =
    typeof body === 'object' && body !== null && 'contract' in body ? body.contract : undefined
  if (contract !== expected) {
    throw new ContractError(contract, expected)
  }
}

/** The scale of the axis a curve is drawn on. */
export type CurveScale = 'linear' | 'log'

/** The kind of a knob: bounds a reader moves over, or a list of choices. */
export type KnobKind = 'range' | 'choice'

/** One choice of a knob of the kind `choice`. */
export interface PanelChoice {
  /** The choice as it is shown. */
  label: string
  /** The value the knob sets, in the unit of the knob. */
  value: number
}

/**
 * A knob of a panel: a value a reader sets, and an axis of a grid.
 *
 * A knob sets an entity of the model, or none: a knob without a target is read
 * by the formulas of the derived values of its simulation
 * (`PanelSimulation.derived`), e.g. a creatinine clearance which derives the
 * renal function the model has. A renderer draws and sends both alike, by the
 * id of the knob, and reads no target.
 */
export interface PanelAxis {
  /** The id of the knob, the key of its value in a request and of its axis in a grid. */
  id: string
  /** The knob as it is shown. */
  label: string
  /** The entity of the model the knob sets, `null` for a knob the derived values read. */
  target: string | null
  /** The unit of its values, `null` for the unit of its target in the model. */
  unit: string | null
  /** `range` for a knob of bounds, `choice` for one of choices. */
  kind: KnobKind
  /** The smallest value of a range knob, `null` for a choice knob. */
  min: number | null
  /** The largest value of a range knob, `null` for a choice knob. */
  max: number | null
  /** The points a grid over a range knob runs by default. */
  steps: number
  /**
   * The choices of a choice knob in their order, and the named stops of a
   * range knob, e.g. the stages of a renal impairment over a clearance, each a
   * value inside its bounds; empty for a range knob without stops.
   */
  choices: PanelChoice[]
  /** The value the knob starts at. */
  default: number
  /**
   * Whether the value of the knob may be unknown, e.g. a liver volume which was not measured: a
   * knob of a population panel, which sets no target and which a request sends as `null` while it
   * is unknown; the formulas of the population then read its `default` and its flag of being
   * unknown. Absent, as on every knob of a panel, a map panel and a live figure, for a knob whose
   * value is always known.
   */
  optional?: boolean
  /**
   * The icon drawn left of the label, which says what the knob changes, e.g. `liver`: one of
   * `KNOB_ICONS`. It is presentational: a reader which ignores it draws the same curves. Absent, as
   * a dump of a knob without one leaves it out, for a knob without an icon; a name this library
   * does not know draws none.
   */
  icon?: string | null
}

/** A curve of a panel: one output of its simulation over the time. */
export interface PanelCurve {
  /** The id of the curve, a selection of the model and the key of its values in a grid. */
  id: string
  /** Its entry in the legend. */
  label: string
  /** The unit of its values, `null` for a selection the model gives no unit. */
  unit: string | null
  /** The scale its axis is drawn on. */
  scale: CurveScale
  /** The linear conversion of its values, `null` for none. */
  conversion?: LinearConversion | null
}

/** A linear conversion: a value is converted into `unit`, then delivered as `factor * value + offset`. */
export interface LinearConversion {
  /** The factor of the value. */
  factor: number
  /** The value added after the factor. */
  offset: number
  /** The unit the value is converted into first, `null` for the unit the model gives. */
  unit: string | null
}

/** The declaration of the study data drawn under a curve of a panel. */
export interface PanelDataDeclaration {
  /** The id of the series, the key of its values in the study data of the panel. */
  id: string
  /** The series as it is shown, e.g. the study it comes from. */
  label: string
  /** The curve it belongs under, `null` for the curve of its own id. */
  curve: string | null
  /** The id of the figure or the table of the study it comes from; it is no path. */
  dataset: string
  /** The column of the times. */
  x: string
  /** The column of the values. */
  y: string
  /** The column of the error of the values, `null` for a series without one. */
  yerr: string | null
  /**
   * The rows of the dataset the series is, by the value of a column of each, `null` for every row
   * of it; the value `null` of a column selects the rows without a value there.
   */
  sel: Record<string, string | null> | null
  /**
   * The state of the knobs the series was measured under, the value of every
   * knob it names, `null` for a series which was measured under none of them.
   *
   * A renderer draws the series only while the knobs are at that state, so the
   * data of one condition is never drawn under a curve of another; a knob the
   * state does not name is not constrained, and a series which names none is
   * drawn whatever the knobs are set to. Every knob it names is a knob of the
   * kind `choice` and every value one of the choices of its knob, which the
   * endpoint checks where a panel is declared.
   */
  at: Record<string, number> | null
  /** A quantity the values are multiplied by, `null` for none. */
  conversion: string | null
  /** The unit it is delivered in, `null` for the unit of its curve. */
  unit: string | null
}

/**
 * The uncertainty of the parameters of the model of a panel, which its curves
 * carry a band of.
 *
 * A model of a fit knows its parameters to an interval and not to a number,
 * and the uncertainty record of the model says to which: a sample of draws of
 * that record travels in the recipe of an endpoint, and this is what a
 * declaration says about it. An endpoint runs the first `draws` of that sample
 * (`SimulateRequest.draws`), which is what lets a reader turn the number up and
 * down and what makes the band of a release reproducible - no engine draws
 * anything of its own.
 */
export interface PanelUncertainty {
  /**
   * The draws a client asks for when its host names no number; a request which
   * names none runs no draw at all, since the draws are the work of the band.
   */
  draws: number
  /** The draws the sample of the endpoint holds, the most a request may ask for. */
  max_draws: number
  /** The share of the draws the band covers, e.g. `0.9` for the 5th to the 95th percentile. */
  level: number
  /**
   * The seed the sample of the endpoint was drawn with, the provenance of the
   * band: the fit the draws come from travels with an answer (`Uncertainty.fit`),
   * since it is a property of the model and not of the panel.
   */
  seed: number
}

/**
 * A dosing protocol of a panel: the dose of a knob, repeated at an interval.
 *
 * The endpoint gives the doses, a renderer only shows what the knobs say. The
 * first dose is the value of the knob `dose`, every further one adds it to the
 * `target` at the multiples of the knob `interval` before the knob `duration`
 * runs out, and an interval of 0 is a single dose.
 */
export interface PanelDosing {
  /** The entity of the model the doses are added to, the target of the knob `dose`. */
  target: string
  /** The id of the knob of the dose. */
  dose: string
  /** The id of the knob of the interval between two doses, 0 for a single dose. */
  interval: string
  /** The id of the knob of the time the doses are given, `null` until the end of the run. */
  duration: string | null
}

/** The simulation a panel runs, the same for every point of its grid. */
export interface PanelSimulation {
  /** The variant of the model, `null` for the default variant of its project. */
  variant: string | null
  /** The end of the simulation, in the time unit of the model. */
  end: number
  /** The output steps; a run answers one time more. */
  points: number
  /** The unit the time axis is delivered in, `null` for the time unit of the model. */
  x_unit: string | null
  /** The values of the pre-initialization which are no knob, by the entity they set. */
  preinit: Record<string, number>
  /**
   * The values the endpoint derives from the knobs, a formula of the knobs by
   * the entity it sets, empty for a panel which derives none; a renderer never
   * evaluates them, it sends the knobs and the endpoint does.
   */
  derived: Record<string, string>
  /**
   * The uncertainty of its parameters its curves carry a band of: `null` for a
   * panel whose model carries none.
   */
  uncertainty: PanelUncertainty | null
  /**
   * The dosing protocols of the panel, which the endpoint gives; empty for a
   * panel which doses none.
   */
  dosing: PanelDosing[]
  /** The time the simulation starts at, in the unit of the time of the model; 0 where absent. */
  start?: number
  /**
   * The timed changes of the simulation, each setting its target to its value at its time, in the
   * units of the model; empty or absent for a simulation without.
   */
  changes?: PanelChange[]
  /**
   * What the simulation outputs: `grid` the `points + 1` times from the start to the end,
   * `times` its `times`, `steps` the steps of the integrator; `grid` where absent.
   */
  output?: 'grid' | 'times' | 'steps'
  /** The output times of a simulation of the output `times`, in the unit of the time of the model. */
  times?: number[]
  /**
   * The steady state the simulation starts from, which the endpoint computes for every point;
   * `null` or absent for a simulation which starts from its initial state.
   */
  steady_state?: PanelSteadyState | null
  /** The shift added to the time of the result, in the time unit of the model; 0 where absent. */
  time_shift?: number
}

/** The steady state a simulation of a panel starts from. */
export interface PanelSteadyState {
  /** The absolute tolerance of its criterion. */
  absolute_tolerance: number
  /** The relative tolerance of its criterion. */
  relative_tolerance: number
  /** The longest time the model is integrated towards it, in the time unit of the model. */
  max_time: number
}

/** A timed change of a simulation: its target set to its value at its time, in the units of the model. */
export interface PanelChange {
  /** The time of the change. */
  time: number
  /** The entity of the model it sets. */
  target: string
  /** The value it sets. */
  value: number
}

/** The bounds of a declaration and of a request alike, which the endpoint states. */
export interface PanelLimits {
  /** The largest end of the simulation of a panel, in the time unit of its model. */
  end: number
  /** The most output steps of that simulation. */
  points: number
  /** The most knobs of a panel, which are the axes one request may grid over (8). */
  knobs: number
  /** The most points of one axis, and of the product of the axes of one request. */
  grid: number
  /** The most curves of a panel. */
  curves: number
}

/** The texts of a panel and the limits of its axes. */
export interface PanelTexts {
  /** The id of the panel, the one a request names. */
  id: string
  /** The title of the panel. */
  title: string
  /** The question the panel answers, empty for a panel without one. */
  subtitle: string
  /**
   * The label of the time axis, `time` for a panel which declares none.
   *
   * A renderer appends the unit the run delivers its time in (`x_unit`), as
   * it appends the one of the curves to `y_label`, so the unit is no part of it.
   */
  x_label: string
  /**
   * The label of the value axis, empty for a panel which declares none.
   *
   * A renderer names that axis after the curves then, and appends the unit
   * they share in either case, so the unit is no part of it.
   */
  y_label: string
  /**
   * The lower end of the value axis, in the unit of the curves, `null` for an
   * axis which frames what the panel draws there.
   *
   * A declared end is the end of the axis exactly, whatever a curve reaches,
   * so two states of the knobs are drawn against one axis and can be
   * compared; a curve beyond it is cut at the plot.
   */
  y_min: number | null
  /** The upper end of the value axis, as `y_min`, `null` for one which frames what is drawn. */
  y_max: number | null
  /**
   * The end of the time axis, in the unit it is delivered in (`x_unit`),
   * `null` for the end of the simulation; nothing beyond it is drawn.
   */
  x_max: number | null
  /**
   * Whether the panel states the pharmacokinetic parameters of its curves.
   *
   * A renderer reads them off the curves it draws (`pkOf`, the peak, its time,
   * the area under the curve and the half-life of the terminal phase) and
   * states them in a table under the figure, so a reader of a concentration
   * has the numbers of the exposure beside its shape. It is a declaration of
   * the panel and not of its model: a panel whose curves are no concentration
   * - an amount in the urine, a pressure - declares none.
   */
  pk: boolean
}

/**
 * A reference band of a panel: a range of the value axis a reader reads the
 * curves against, e.g. the therapeutic range of a concentration.
 *
 * It is drawn as a shaded band across the plot, beneath the curves and the
 * study data, with its label inside it, and the value axis always holds it. It
 * says nothing about a curve and has no entry in the legend.
 */
export interface PanelBand {
  /** The lower end of the band, in the unit the curves of the panel share. */
  low: number
  /** The upper end of the band, above `low`, in that unit. */
  high: number
  /** What the band is, as it is shown inside it. */
  label: string
}

/** The declaration of a panel, the `panel/2` payload a renderer draws from. */
export interface PanelDeclaration {
  /** The version of the payload, `CONTRACTS.panel`. */
  contract: string
  /** The texts of the panel. */
  panel: PanelTexts
  /** Its knobs in the order they are shown, which are the axes of a grid. */
  axes: PanelAxis[]
  /** Its curves in the order they are drawn. */
  curves: PanelCurve[]
  /** The study data drawn under its curves. */
  data: PanelDataDeclaration[]
  /** The simulation it runs. */
  simulation: PanelSimulation
  /** The limits of the endpoint, which a renderer reads instead of carrying its own. */
  limits: PanelLimits
  /**
   * The reference bands of the value axis, at most four, in the order they are
   * declared; empty for a panel without them.
   */
  bands: PanelBand[]
}

/** A request of a simulation of a panel: the knobs a reader set and the grid. */
export interface SimulateRequest {
  /** The value of a knob by its id, in the unit of the knob; a knob left out runs at its default. */
  values?: Record<string, number>
  /**
   * The points of a knob of the grid by its id: a count, whose values are the ones a grid over
   * the knob runs, or the values themselves, e.g. the values of a scan of a page (sbmlsim 0.62
   * and sbmlsim-core 0.56); a knob of the grid takes no value.
   */
  grid?: Record<string, number | number[]>
  /**
   * The draws of the uncertainty of the panel to run next to the curves, the
   * first ones of the sample of the endpoint; `0` or absent for a run without a
   * band, and more than the `max_draws` of the declaration is refused rather
   * than cut, so a page never states a band it did not get.
   */
  draws?: number
  /** The variant of the model to simulate; the one the panel declares without. */
  variant?: string
}

/** One axis of the grid a run covered. */
export interface GridAxis {
  /** The id of the knob of the axis. */
  id: string
  /** The knob as it is shown. */
  label: string
  /** The unit of the values, `null` for values which carry none. */
  unit: string | null
  /** The values of the knob the run covered, in their order. */
  values: number[]
}

/** The outcome of a run of a panel. */
export interface Status {
  /** Whether every point of the grid integrated. */
  ok: boolean
  /** The points of the grid, one for a run without a grid. */
  points: number
  /** The flat indices in C order of the points which did not integrate. */
  failed: number[]
}

/** Where the curves of an answer come from. */
export interface Provenance {
  /** The id of the model, the one the request named. */
  model: string
  /** The id of the panel. */
  panel: string
  /**
   * The sha256 of the SBML file which was simulated, empty for an answer
   * which simulated none, e.g. a live figure of study data alone.
   */
  model_sha256: string
  /**
   * The name of the SBML which was simulated: the variant the request asked
   * for, else the one the panel declares, else the first variant of the
   * project, which is its default. It is resolved, so an answer of a
   * simulation always names one.
   */
  variant: string | null
  /** The engine which integrated. */
  engine: string
  /** The version of sbmlsim which ran the simulation. */
  sbmlsim: string
  /** The seconds the run took in the service. */
  seconds: number
  /** When the run finished, an ISO 8601 timestamp in UTC. */
  created: string
}

/**
 * The grid of a run: one row per point of `dims` in C order, the last axis
 * fastest, and `x` the output times of every row.
 *
 * A value which did not integrate is `null` and the flat index of its point is
 * in `status.failed`, which is what `interpolate` reads.
 */
export interface Grid {
  /** The axes of the grid, empty for a run of one point. */
  dims: GridAxis[]
  /** The output times of every row. */
  x: number[]
  /** The rows of every curve by its id, one row per point of the grid. */
  curves: Record<string, (number | null)[][]>
  /** The outcome of the run. */
  status: Status
}

/**
 * The band of one curve of one point of a grid.
 *
 * The two percentiles of `Uncertainty.level` over the draws, point for point
 * of `Grid.x`. A draw which did not integrate is left out of them, and a point
 * of the grid which no draw integrated is a band of `null` values, as a curve
 * of such a point is a row of `null`.
 */
export interface Band {
  /** The low percentile, e.g. the 5th of a level of 0.9. */
  low: (number | null)[]
  /** The high percentile, e.g. the 95th of a level of 0.9. */
  high: (number | null)[]
}

/**
 * The uncertainty an answer carries: the draws which were run and what they say.
 *
 * The band travels for every point of the grid, so a reader who moves a knob of
 * the grid sees the band move with the curve rather than behind it. The curves
 * of the draws themselves travel for an answer of a single point only, where
 * their size is bounded: a client which wants more than a band - the
 * parameters of every draw, say - asks for the one position it wants them at.
 */
export interface Uncertainty {
  /** The draws which were run, the first ones of the sample of the endpoint. */
  draws: number
  /** The uncertainty record of the model they come from, the `fit` of the declaration. */
  fit: string
  /** The share of the draws the band covers, the `level` of the declaration. */
  level: number
  /** The band of every curve by its id, one per point of the grid in the order of `Grid.curves`. */
  band: Record<string, Band[]>
  /**
   * The curve of every draw by its id, one row per draw in the order of the
   * sample; absent for an answer of more than one point, and a row of `null`
   * for a draw which did not integrate.
   */
  curves?: Record<string, (number | null)[][]>
  /** The flat indices, point by draw in C order, of the draws which did not integrate. */
  failed: number[]
  /**
   * The fitted noise of the observations of every curve which has one, by its
   * id; empty or absent for a model whose adopted fit estimated no error model
   * and for an endpoint which answers none (sbmlsim 0.73 and before, sbmlsim-core
   * before 0.82).
   */
  noise?: Record<string, ObservationNoise>
  /**
   * The prediction band of every curve which has a fitted noise, by its id, one
   * per point of the grid in the order of `Grid.curves`: the two quantiles of
   * `level` of the mixture of that noise over the draws, where a new
   * observation falls. A time without a member of the mixture (no draw
   * integrated, or a value of a draw which is not positive for `log` noise) is
   * `null`. Absent for a curve without a fitted noise, which draws the band of
   * the draws alone.
   */
  prediction?: Record<string, Band[]>
}

/**
 * The fitted noise of the observations of a curve: the error model of the
 * group of its observable in the adopted fit, at its fitted values.
 *
 * Given the value `f` of a draw, an observation is `N(f, a^2)` (`additive`),
 * `N(f, (b f)^2)` (`proportional`), `N(f, a^2 + (b f)^2)` (`combined`) or
 * `ln y ~ N(ln f, s^2)` (`log`).
 */
export interface ObservationNoise {
  /** The error model. */
  kind: 'additive' | 'proportional' | 'combined' | 'log'
  /** The additive SD, in the unit of the curve; 0 where the kind has none. */
  a: number
  /** The proportional share; 0 where the kind has none. */
  b: number
  /** The SD of the logarithm; 0 where the kind has none. */
  s: number
  /** The error group of the fit the noise is the one of. */
  group: string
  /** The fit which estimated it. */
  fit: string
}

/** The answer of a simulation of a panel, the `panel/2` payload of a run. */
export interface SimulateResponse extends Grid {
  /** The version of the payload, `CONTRACTS.panel`. */
  contract: string
  /** The sha256 of the resolved request, which identifies what was simulated. */
  spec_hash: string
  /** The unit of every curve and, under `x`, of the times; `null` for no unit. */
  units: Record<string, string | null>
  /** Where the curves come from. */
  provenance: Provenance
  /**
   * The uncertainty of the run: `null` or absent for a request which asked for
   * no draw and for an endpoint which answers none.
   */
  uncertainty?: Uncertainty | null
}

/** One series of the study data of a panel, on the axis of its curve. */
export interface PanelDataSeries {
  /** The id of the series, the one of its declaration. */
  id: string
  /** The series as it is shown, e.g. the study it comes from. */
  label: string
  /** The times of the points, in the unit `x_unit` names. */
  x: number[]
  /** The values of the points, in the unit `unit` names. */
  y: number[]
  /** The error of every value, `null` for a point or a series without one. */
  yerr: (number | null)[] | null
  /** The unit of the times, `null` for times which carry none. */
  x_unit: string | null
  /** The unit of the values, `null` for values which carry none. */
  unit: string | null
  /** The number of subjects behind every point, `null` for a dataset without them. */
  count: number[] | null
}

/** The study data behind the curves of a panel, the `paneldata/1` payload. */
export interface PanelDataResponse {
  /** The version of the payload, `CONTRACTS.data`. */
  contract: string
  /** The series the panel declares in its order, empty for a panel without data. */
  series: PanelDataSeries[]
}

/** A named state of the knobs of a page, e.g. an example patient, which a reader picks. */
export interface Scenario {
  /** The id of the scenario, distinct within its page. */
  id: string
  /** The scenario as it is shown. */
  label: string
  /**
   * The value of every knob it sets, by the id of the knob, in the unit of the
   * knob; a knob it does not name keeps the value it has. Every knob it names
   * is a knob the panels of its page share (`AppDeclaration.shared`).
   */
  values: Record<string, number>
}

/** One page of the app of a model. */
export interface AppPage {
  /** The id of the page, the one a link of the app names. */
  id: string
  /** The page as it is shown, its entry in the navigation. */
  title: string
  /** The ids of its panels in the order they are shown. */
  panels: string[]
  /** The scenarios a reader picks the knobs of the page from, empty for a page without. */
  scenarios: Scenario[]
  /**
   * The size of the panels of the page: `regular`, or `small` for a page of many readouts side
   * by side.
   */
  size: PanelSize
  /**
   * Whether the page shows the figure of the app next to its panels.
   */
  figure: boolean
  /**
   * The ids of the panels of the page a reader sees before any click on the figure, empty for
   * none.
   */
  shown: string[]
  /**
   * The knobs of the page a reader may scan, one at a time, with the values each runs over;
   * absent, as for a page without a scan, is none.
   */
  scan?: PageScan[]
  /**
   * Where a page which shows the figure draws the controls of the knobs of the regions of its
   * drawing: `both` on the regions and in the card of the knobs beside the drawing, `figure` on
   * the regions alone, `knobs` in the card alone; absent, as from a service before it, and any
   * other text is `both`.
   */
  controls?: string
}

/**
 * A knob of a page a reader may scan: every panel of the page which declares it draws each of
 * its curves once per value, coloured by the value on one scale of the page.
 */
export interface PageScan {
  /** The id of the knob, a knob of `shared` of the page. */
  knob: string
  /**
   * The values of the scan in the unit of the knob and in the order their curves are drawn and
   * coloured, two or more, each once; the service resolves the stops of the knob or a count of
   * points over its range into them, so a shell never reads the rule which gave them.
   */
  values: number[]
  /** Whether the page opens with the scan on; absent is off. */
  on?: boolean
}

/**
 * The figure of an app, the drawing of its model a reader clicks to open panels.
 *
 * The `svg` is trusted markup of the model package which assembles the app, the same origin as
 * the declarations of the panels, and is not sanitized. Both ends refuse a blank drawing and a
 * blank title: a figure which draws nothing cannot be told from a broken render. The client
 * reads them as the service does, which was tightened in sbmlsim to match.
 */
export interface AppFigure {
  /** The drawing as svg markup. */
  svg: string
  /** The figure as it is shown. */
  title: string
  /** The credit of the drawing, empty for none. */
  credit: string
  /**
   * The panels a click opens, by the key path of the clicked element: the `data-k` attributes of
   * the drawing joined from the outside in with `/`, `li` or `li/sub:gli`. A key may open several
   * panels, a group of units is split into one panel per unit. An empty record is legitimate, a
   * drawing of decoration alone: it is shown and selects nothing.
   *
   * The ids need not be ids of the panels of a page, and neither does `AppPage.shown`: the client
   * reads them as they come and does not cross-validate. The service does, against the compiled
   * model, and refuses an app whose figure names a panel no page lists, so a consumer may rely on
   * the ids but treats one it cannot find as nothing to open.
   */
  panels: Record<string, string[]>
  /**
   * The knobs a click opens, by the key of a region of the drawing: a key path as for `panels`,
   * or the id of an element of a drawing of the renderer of sbmlsim-core (`data-element`). The
   * knobs are knobs of every page which shows the figure, which the shell of the page owns.
   */
  knobs: Record<string, string[]>
  /** The knob whose value is printed beside a region, by the key of the region, as `knobs`. */
  values: Record<string, string>
}

/**
 * Get the figure of an app.
 *
 * @param app the app
 * @returns its figure, `null` for an app without one
 */
export function figureOf(app: AppDeclaration): AppFigure | null {
  return app.figure
}

/**
 * Get whether a page shows the figure of the app.
 *
 * @param page the page
 * @returns whether it shows the figure
 */
export function showsFigure(page: AppPage): boolean {
  return page.figure
}

/**
 * Get the ids of the panels a page shows before any click on the figure.
 *
 * @param page the page
 * @returns the ids, empty for a page which names none
 */
export function shownPanels(page: AppPage): string[] {
  return page.shown
}

/** The size of the panels of a page, see `AppPage.size`. */
export type PanelSize = 'regular' | 'small'

/** One variant of the model of an app, which a reader switches to. */
export interface AppVariant {
  /** The id of the variant, a variant of the model. */
  id: string
  /** The variant as it is shown. */
  label: string
}

/** A panel a shared knob of a page sets. */
export interface SharedPanel {
  /** The id of the panel, one of the panels of the page. */
  id: string
  /** The title of the panel, which names it to a reader of the control. */
  title: string
}

/** A knob more than one panel of a page declares, which the page shows one control of. */
export interface SharedKnob {
  /** Its declaration, which every panel of `panels` declares alike. */
  knob: PanelAxis
  /** The panels of the page which declare it, in the order the page shows them. */
  panels: SharedPanel[]
}

/** The app of a model: the pages of its panels, the `app/1` payload. */
export interface AppDeclaration {
  /** The version of the payload, `CONTRACTS.app`. */
  contract: string
  /** The title of the app, the model as it is shown. */
  title: string
  /** What the model is, shown below the title. */
  subtitle: string
  /** The pages of the app in the order they are shown. */
  pages: AppPage[]
  /** The variants a reader switches between, empty for the default variant alone. */
  variants: AppVariant[]
  /** The citation of the model, shown in the provenance footer. */
  citation: string
  /** The DOI of the model, shown in that footer. */
  doi: string
  /** The licenses of the model and its data, shown in that footer. */
  licenses: string[]
  /**
   * The knobs the panels of a page share, by the id of the page, each in the
   * order the first panel which declares one lists them; empty for a page whose
   * panels share none. The service derives them from the panels, so they are
   * no part of the declaration of the app.
   */
  shared: Record<string, SharedKnob[]>
  /**
   * The panels of a page with their titles and subtitles, by the id of the
   * page, in the order the page shows them. They are the heads of the
   * declarations of the panels, which the shell lays the head of each card out
   * with before its panel has read its declaration; the service derives them
   * from the panels, so they are no part of the declaration of the app either.
   */
  heads: Record<string, PanelSummary[]>
  /**
   * The id of the variant the app answers: the one it was read in with
   * `?variant=`, else the default variant of the model, which an app read
   * without one is of. Its knobs, its scenarios and its heads are of that
   * variant.
   */
  variant: string
  /**
   * The figure of the app: `null` for an app without.
   */
  figure: AppFigure | null
  /**
   * The static figure of the information view as a data URL of its SVG
   * (`data:image/svg+xml;base64,...`), `null` for an app without one, which a
   * service from sbmlsim 0.64 writes. The client checks its type, and the
   * shell shows a data URL of an image as an image of that view and nothing
   * else, so an app of an older service, which leaves it out, is read as
   * before.
   */
  information_figure?: string | null
}

/** A model the endpoint serves, as it is listed. */
export interface ModelSummary {
  /** The id of the model, the one a request names. */
  id: string
  /** The model as it is shown. */
  title: string
}

/** The models the endpoint serves, in the order it serves them. */
export interface ModelsResponse {
  /** The version of the payload, `CONTRACTS.panel`. */
  contract: string
  /** The models. */
  models: ModelSummary[]
}

/** A panel of a model as it is listed, without its knobs and curves. */
export interface PanelSummary {
  /** The id of the panel, the one a request names. */
  id: string
  /** The title of the panel. */
  title: string
  /** The question the panel answers. */
  subtitle: string
  /**
   * What the id names: a panel of curves (`panel`), a map panel (`map`), a live figure
   * (`figure`) or a population panel (`population`).
   */
  kind: PartKind
  /**
   * The columns of plots a live figure is laid out in, which a service may say in the head so a
   * shell gives a figure of several columns a row of its own at its first paint; `null` (the head
   * of a panel and a map panel, sbmlsim 0.64) or absent (a service before it), the shell learns
   * them from the figure once it read its declaration (`sbmlsim-layout`).
   */
  columns?: number | null
}

/** What a part of a page is, which decides the element a shell places for it. */
export type PartKind = 'panel' | 'map' | 'figure' | 'population'

/**
 * Get what a part of a page is.
 *
 * @param head the head of the part the app names, `undefined` for none
 * @returns its kind, a panel for no head and for a kind this library does not know
 */
export function kindOf(head: PanelSummary | undefined): PartKind {
  const kind = head?.kind
  return kind === 'map' || kind === 'figure' || kind === 'population' ? kind : 'panel'
}

/**
 * A colour scale of the renderer of sbmlsim-core, the `ColorScale` of the spec `figure/1`.
 *
 * `low` and `high` are `null` in a declaration for the range of the data, which a renderer of a
 * map takes over the zones and the times of a run before it hands the scale on.
 */
export interface ColorScale {
  /** The name of a colour map of matplotlib in lower case, `null` for a map of `stops`. */
  name: string | null
  /** The colour map as positions from 0 to 1 and colours, empty for a named map. */
  stops: [number, string][]
  /** The value of the lower end, `null` for the smallest finite value of the data. */
  low: number | null
  /** The value of the upper end, `null` for the largest finite value of the data. */
  high: number | null
  /** The value at the middle of a diverging map, `null` without. */
  center: number | null
  /** Whether the scale is logarithmic. */
  log: boolean
  /** The exponent of a power scale, `null` for a linear one. */
  gamma: number | null
  /** The part of the colour map `low` takes. */
  start: number
  /** The part of the colour map `high` takes. */
  end: number
}

/** A point of a map which is marked, e.g. a portal triad or the central vein of a lobule. */
export interface MapMark {
  /** Its x. */
  x: number
  /** Its y. */
  y: number
  /** What it is. */
  label: string
}

/** The polygons a map colours, the zones of a lobule. */
export interface MapGeometry {
  /** The rings of every polygon, each ring of `[x, y]` points; a ring inside another a hole. */
  rings: [number, number][][][]
  /** The id of every polygon, in the order of `rings`. */
  ids: string[]
  /** The rings of the outline drawn over the polygons, none without. */
  outline: [number, number][][]
  /** The marks drawn over the polygons. */
  marks: MapMark[]
}

/** A readout of a map panel, one map: a selection of the run per polygon, coloured by a scale. */
export interface MapReadout {
  /** The id of the readout. */
  id: string
  /** The readout as it is shown. */
  label: string
  /** The unit its values are delivered in, `null` for the unit of the model. */
  unit: string | null
  /** The selection of the run of every polygon, in the order of the ids of the geometry. */
  targets: string[]
  /** Its colour scale, `null` for viridis over the range of the data. */
  scale: ColorScale | null
}

/** The declaration of a map panel, the payload `mappanel/1`. */
export interface MapDeclaration {
  /** The version of the payload, `CONTRACTS.map`. */
  contract: string
  /** Its texts and the first time its maps show, in the unit of its x; `null` for the end. */
  map: { id: string; title: string; subtitle: string; time: number | null }
  /** The polygons its readouts colour. */
  geometry: MapGeometry
  /** Its readouts, one map each, in the order they are shown. */
  readouts: MapReadout[]
  /** Its knobs. */
  axes: PanelAxis[]
  /** Its simulation. */
  simulation: PanelSimulation
  /**
   * The templates of the curves of a clicked zone: an id with `{target}` and a label which may
   * hold `{readout}` and `{zone}`, filled in per readout (`zoneCurves` of `./map`).
   */
  curves_of_zone: PanelCurve[]
  /** The limits of a request. */
  limits: Record<string, number>
}

/** An element of the spec of a live figure which a simulation draws. */
export interface LiveBinding {
  /** The id of a `curve` element of the spec. */
  element: string
  /** The key of the simulation which draws it, `null` for a curve over points. */
  simulation: string | null
  /** The keys of the simulations a curve over points reads one value of each, none otherwise. */
  points?: string[]
  /** The time at which a curve over points reads its simulations. */
  at?: number
  /** The selection of its x, `time`. */
  x: string
  /** The selection of its y. */
  y: string
  /** The unit its y is delivered in, `null` for the unit of the model. */
  unit: string | null
  /** The selection of its error, `null` without. */
  yerr: string | null
}

/** The declaration of a live figure, the payload `livefigure/2`. */
export interface LiveDeclaration {
  /** The version of the payload, `CONTRACTS.live`. */
  contract: string
  /** Its id and title. */
  figure: { id: string; title: string }
  /** The spec `figure/1` of the figure, whose bound elements carry no data. */
  spec: FigureSpec
  /** The elements its simulations draw. */
  bindings: LiveBinding[]
  /** Its simulations, by their keys. */
  simulations: Record<string, PanelSimulation>
  /** Its knobs. */
  axes: PanelAxis[]
  /** The limits of a request. */
  limits: Record<string, number>
}

/**
 * A spec `figure/1` of the renderer of sbmlsim-core, which this library hands on as it is and
 * reads only where it fills in data: the plots and their elements by id.
 */
export interface FigureSpec {
  /** `figure/1`. */
  contract: string
  /** Its width in pixels. */
  width: number
  /** Its height in pixels. */
  height: number
  /** Every other field of the spec. */
  [field: string]: unknown
}

/** The curve of a bound element of a live figure, of one simulation. */
export interface LiveElement {
  /** The key of the simulation, `null` for a curve over points. */
  simulation: string | null
  /** The keys of the simulations a curve over points reads, none otherwise. */
  points?: string[]
  /** The times, in `x_unit`; for a curve over points its x values. */
  x: number[]
  /** The values, in `unit`; `null` for a value which is no finite number. */
  y: (number | null)[]
  /** The unit of the times. */
  x_unit: string | null
  /** The unit of the values. */
  unit: string | null
}

/** The answer of a simulation of a live figure. */
export interface LiveSimulateResponse {
  /** The version of the payload, `CONTRACTS.live`. */
  contract: string
  /** The sha256 of the resolved request. */
  spec_hash: string
  /** The curve of every bound element, by the id of the element. */
  elements: Record<string, LiveElement>
  /** Where the answer comes from. */
  provenance: Provenance
  /** Whether every simulation ran, how many did and the keys of the ones which failed. */
  status: { ok: boolean; simulations: number; failed: string[] }
}

/**
 * A parameter of a distribution of a population: a number, or a formula of the knobs, which the
 * endpoint evaluates and a renderer never does.
 */
export type PopulationParameter = number | string

/** A normal distribution of a drawn quantity of a population, `mean + sd * z`. */
export interface NormalDraw {
  /** `normal`. */
  kind: 'normal'
  /** The name of the drawn quantity. */
  name: string
  /** The mean. */
  mean: PopulationParameter
  /** The standard deviation. */
  sd: PopulationParameter
}

/** A log-normal distribution of a drawn quantity, in the convention of scipy: `scale * exp(s * z)`. */
export interface LogNormalDraw {
  /** `lognormal`. */
  kind: 'lognormal'
  /** The name of the drawn quantity. */
  name: string
  /** The standard deviation of the logarithm. */
  s: PopulationParameter
  /** The median. */
  scale: PopulationParameter
}

/** The mean and the covariance of a multivariate normal. */
export interface PopulationTable {
  /** The means of the coordinates. */
  mean: number[]
  /** The covariance matrix, square and symmetric. */
  covariance: number[][]
}

/** The tables of a multivariate normal by the class of a knob. */
export interface PopulationLookup {
  /** The id of the knob the class is looked up by. */
  knob: string
  /** The upper bounds of the classes, right-closed; the last class is everything above. */
  edges: number[]
  /** One table per class, one more than the edges. */
  tables: PopulationTable[]
}

/** A multivariate normal of several drawn quantities, of one table or of a lookup of tables. */
export interface MultivariateNormalDraw {
  /** `multivariate_normal`. */
  kind: 'multivariate_normal'
  /** The names of the coordinates, in their order. */
  names: string[]
  /** The tables by the class of a knob, `null` for one table. */
  by: PopulationLookup | null
  /** The one table, `null` for a lookup. */
  table: PopulationTable | null
}

/** A distribution the patients of a population are drawn from. */
export type PopulationDraw = NormalDraw | LogNormalDraw | MultivariateNormalDraw

/** A drawn quantity which is known with an error when the optional knob its value reads is known. */
export interface PopulationMeasured {
  /** The name of the drawn quantity. */
  name: string
  /** The known value, a formula of the knobs. */
  value: string
  /** The coefficient of variation of the measurement. */
  cv: number
}

/** The virtual patients of a population panel: their number, their seed and their draws. */
export interface PanelPopulation {
  /** The patients. */
  n: number
  /** The seed of the scores of the patients, so every reader draws the same patients. */
  seed: number
  /** The distributions the patients are drawn from. */
  draws: PopulationDraw[]
  /** The quantities which are known with an error when their optional knob is known. */
  measured: PopulationMeasured[]
  /** The formula of every target of the model, by the target. */
  targets: Record<string, string>
}

/** The scan of a population panel: the values of one of its range knobs, one request each. */
export interface PanelScanAxis {
  /** The id of the knob, a range knob of the panel which is not optional. */
  knob: string
  /** The values of the scan, in the unit of the knob. */
  values: number[]
}

/** A scalar of a population panel: one value per patient of a run. */
export interface PanelScalar {
  /** The id of the scalar, the key of its values in an answer. */
  id: string
  /** Its formula, which the endpoint evaluates and a renderer never does. */
  formula: string
  /** The unit it is delivered in, `null` for its derived unit. */
  unit: string | null
  /** The scalar as it is shown, `null` for its id. */
  label: string | null
}

/** The box plot of a scalar of a population panel, one box per value of its scan. */
export interface ScalarBoxPlot {
  /** `box`. */
  kind: 'box'
  /** The id of the scalar. */
  scalar: string
  /** The label of the value axis, `''` for the label of the scalar. */
  y_label: string
  /** The lower limit of the value axis, `null` to fit it. */
  y_min: number | null
  /** The upper limit of the value axis, `null` to fit it. */
  y_max: number | null
}

/** The histogram of a drawn quantity of the patients of a population panel. */
export interface DrawHistogram {
  /** `histogram`. */
  kind: 'histogram'
  /** The name of the drawn quantity. */
  draw: string
  /** The bins, of equal width over the range of the drawn values. */
  bins: number
  /** The label of the axis of the values, `''` for the name of the draw. */
  x_label: string
}

/** A plot of a population panel. */
export type PopulationPlot = ScalarBoxPlot | DrawHistogram

/** The limits of a population panel, which a renderer reads instead of carrying its own. */
export interface PopulationLimits {
  /** The most patients. */
  draws: number
  /** The most scalars. */
  scalars: number
  /** The most values of a scan. */
  scan_values: number
  /** The most coordinates of a multivariate normal. */
  coordinates: number
  /** The most bins of a histogram. */
  bins: number
  /** The most knobs. */
  knobs: number
}

/**
 * The declaration of a population panel, the payload `populationpanel/1`.
 *
 * Every value of the scan is simulated with the same patients: their scores are fixed by the seed,
 * so their draws are the same at every value of the scan as long as no distribution reads the knob
 * of the scan (a parameter of a draw or the knob of a lookup), which the histograms of a renderer
 * assume when they show the draws of one answered value.
 */
export interface PopulationDeclaration {
  /** The version of the payload, `CONTRACTS.population`. */
  contract: string
  /** Its id and texts. */
  panel: { id: string; title: string; subtitle: string }
  /** Its knobs, the knob of the scan and the optional knobs among them. */
  axes: PanelAxis[]
  /** The simulation of every patient. */
  simulation: PanelSimulation
  /** Its virtual patients. */
  population: PanelPopulation
  /** The scan of one of its knobs. */
  scan: PanelScanAxis
  /** Its scalars, in their order. */
  scalars: PanelScalar[]
  /** Its plots, in their order. */
  plots: PopulationPlot[]
  /** The limits of a population. */
  limits: PopulationLimits
}

/** A request of a run of a population panel at one value of its scan. */
export interface PopulationRequest {
  /**
   * The value of a knob by its id, in the unit of the knob: `null` for an optional knob which is
   * unknown; a knob left out runs at its default, an optional one unknown. The knob of the scan
   * takes no value.
   */
  values?: Record<string, number | null>
  /** The value of the knob of the scan, one of the values of the scan. */
  scan: number
  /** The variant of the model to simulate; the default one without. */
  variant?: string
}

/** The outcome of a run of a population panel. */
export interface PopulationStatus {
  /** Whether every patient integrated. */
  ok: boolean
  /** The patients of the run. */
  patients: number
  /** The indices of the patients the engine refused, whose scalars and draws are `null`. */
  failed: number[]
}

/**
 * The answer of a run of a population panel, the payload `populationresult/1`.
 *
 * A value which is no finite number is `null`: every one of a patient in `status.failed`, and a
 * scalar of a patient which integrated whose reduction is undefined, so `null` alone never means
 * that a patient failed.
 */
export interface PopulationResponse {
  /** The version of the payload, `CONTRACTS.populationResult`. */
  contract: string
  /** The sha256 of the resolved request. */
  spec_hash: string
  /** The value of the knob of the scan. */
  scan: number
  /** The value of every patient by the id of the scalar, in the unit `units` names. */
  scalars: Record<string, (number | null)[]>
  /** The drawn value of every patient by the name of the draw. */
  draws: Record<string, (number | null)[]>
  /** The unit of every scalar by its id, `null` for one which carries none. */
  units: Record<string, string | null>
  /** Where the values come from. */
  provenance: Provenance
  /** The outcome of the run. */
  status: PopulationStatus
}

/** The panels a model declares, in the order it declares them. */
export interface PanelsResponse {
  /** The version of the payload, `CONTRACTS.panel`. */
  contract: string
  /** The id of the model. */
  model: string
  /** The panels, whose declaration is fetched one by one. */
  panels: PanelSummary[]
}

/** The answer of the health check of the endpoint. */
export interface HealthResponse {
  /** `ok` for an endpoint which is up. */
  status: string
  /** The version of sbmlsim which runs the simulations. */
  sbmlsim: string
  /** The number of models it serves. */
  models: number
}

/**
 * Check the binding of an element of a live figure: a string `simulation`, or `simulation: null`
 * with a non-empty array of strings `points` and a finite number `at`, and a string `y`.
 *
 * @param binding the parsed binding
 * @returns whether it is valid
 */
export function isBinding(binding: unknown): binding is LiveBinding {
  if (typeof binding !== 'object' || binding === null) {
    return false
  }
  const one = binding as Record<string, unknown>
  if (typeof one.element !== 'string' || typeof one.y !== 'string') {
    return false
  }
  if (typeof one.simulation === 'string') {
    return (
      (one.points === undefined ||
        one.points === null ||
        (Array.isArray(one.points) && one.points.length === 0)) &&
      (one.at ?? null) === null
    )
  }
  return (
    one.simulation === null &&
    Array.isArray(one.points) &&
    one.points.length > 0 &&
    one.points.every((key) => typeof key === 'string') &&
    typeof one.at === 'number' &&
    Number.isFinite(one.at)
  )
}
