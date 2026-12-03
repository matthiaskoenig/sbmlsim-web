# Contracts

The elements read seven versioned JSON contracts and nothing else. `src/contract.ts` of the library is the only place which knows the shape of a payload, and the service of sbmlsim writes them ([The contracts](https://matthiaskoenig.github.io/sbmlsim/serve/#the-contracts) of its documentation).

| contract             | payloads                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| `panel/2`            | the declaration of a panel (`PanelDeclaration`) and the answer of a run (`SimulateResponse`)          |
| `paneldata/1`        | the study data drawn under its curves (`PanelDataResponse`)                                           |
| `app/1`              | the pages of the panels of a model (`AppDeclaration`)                                                 |
| `mappanel/1`         | the declaration of a map panel (`MapDeclaration`)                                                     |
| `livefigure/2`       | the declaration of a live figure (`LiveDeclaration`) and the answer of a run (`LiveSimulateResponse`) |
| `populationpanel/1`  | the declaration of a population panel (`PopulationDeclaration`)                                       |
| `populationresult/1` | the answer of a run of its patients at one value of its scan (`PopulationResponse`)                   |

## What a reader may rely on

- **The version.** Every payload carries it as `contract`, and the client refuses a payload of another version, of none or of one which is no version (`checkContract`, the failure `contract`). An earlier version of a contract is refused as every other one, with an error which names the version received and the one expected: there is no reading of an older payload, so a declaration of `panel/1`, of a service or a bundle of sbmlsim 0.65.1 or earlier, is a failure of the contract.
- **Plain JSON.** Objects, arrays, numbers, strings and `null`, where `null` is "no unit" and "no value" and nothing else; JSON carries no `NaN`, so a point which did not integrate is `null` in the curves of a grid and its flat index is in `status.failed`.
- **The ids are data.** The ids of the models, panels, knobs, curves and series come from the payloads, so no model and no entity of a model is built into the library.
- **An added field keeps the version.** A payload may grow a field within its version, so the client ignores the fields it does not know; a field which is removed or changes its meaning is a new version (`panel/3`).
- **The shape is checked before it is read.** A body which carries its version but not the fields of its payload is the failure `body`, so every reader of a checked body reads it without a guard of its own.

## `panel/2`: the declaration of a panel

`GET /api/models/{model}/panels/{panel}?variant=` answers a `PanelDeclaration`:

| field        | what it is                                                                                                                                                                                                                                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`   | `"panel/2"`                                                                                                                                                                                                                                                                                                                        |
| `panel`      | the texts and the limits of the axes: `id`, `title`, `subtitle`, `x_label`, `y_label` (the units are appended by the renderer), `y_min`, `y_max`, `x_max` (`null` for an axis which frames what is drawn)                                                                                                                          |
| `axes`       | the knobs in the order they are shown, each an axis of a grid (below)                                                                                                                                                                                                                                                              |
| `curves`     | the curves in the order they are drawn: `id` (a selection of the model and the key of its values in a grid), `label`, `unit`, `scale` (`linear` or `log`)                                                                                                                                                                          |
| `data`       | the study data drawn under the curves: `id`, `label`, `curve`, `dataset`, the columns `x`, `y`, `yerr`, the rows `sel`, the state of the knobs it was measured under `at`, `conversion`, `unit`                                                                                                                                    |
| `simulation` | the simulation every point of a grid runs: `variant`, `end` (in the time unit of the model), `points` (output steps, a run answers one time more), `x_unit`, `preinit` (the pre-initialization which is no knob), `derived` (formulas of the knobs by the entity they set, which the endpoint evaluates and a renderer never does) |
| `limits`     | the bounds of the endpoint: the largest `end`, the most `points`, `knobs`, points of a `grid` and `curves`                                                                                                                                                                                                                         |
| `bands`      | the reference bands of the value axis, at most four, each `low`, `high` and `label`, in the unit the curves share (e.g. `{"low": 5.0, "high": 15.0, "label": "Therapeutic range"}`); empty for a panel without them                                                                                                                |

A reference band (`PanelBand`) is a range of the value axis a reader reads the curves against, e.g. the therapeutic range of a concentration. The panel draws it as a shaded band across the plot, beneath the curves and the study data, in a muted fill of the colour of the text, with its label inside it at the left, the right or the centre of the plot, centred on the band or along its top or bottom edge, at the first place the curves, the markers and the bands of the curves leave free, and where none inside it is free just above the band or else just below it, inside the plot (the place they run through least where every place is crossed, at the left on a tie); the value axis always holds it (a declared `y_min` or `y_max` wins and cuts it), and it has no legend entry.

A knob (`PanelAxis`) is `id`, `label`, `target` (the entity it sets, `null` for a knob the derived values read), `unit`, `kind` (`range` of bounds `min` and `max`, or `choice`), `steps` (the points a grid over a range knob runs by default), `choices` (the choices of a choice knob, or the named stops of a range knob, each a `label` and a `value`) and `default`. A knob may name an `icon`, one of `KNOB_ICONS` (`liver`, `kidney`, `heart`, `blood-flow`, `scalpel`, `body-weight`, `age`, `sex`, `pill`, `clock`, `food`, `drug-interaction`, `gene`, `temperature`, `pump`, `oxygen`), which the control of the knob draws left of its label; a knob without one carries no `icon`, and a name the library does not know draws none, so the icon is presentational and a reader which ignores it draws the same curves.

## `panel/2`: a simulation

`POST /api/models/{model}/panels/{panel}/simulate` takes a `SimulateRequest`:

```json
{ "values": { "dose": 25 }, "grid": { "egfr": 5 }, "variant": "male" }
```

`values` are the knobs by id in the units of the knobs (a knob left out runs at its default), `grid` the points of the knobs a run grids over (a knob of the grid takes no value), and `variant` the variant to simulate. The points of a knob of the grid are a count, whose values are the ones a grid over the knob runs, or, since sbmlsim 0.62 and sbmlsim-core 0.56, the values themselves, `{ "grid": { "crcl": [110, 45, 10] } }`, each a value of the knob and given once: this is how a panel runs the values of a scan of its page, one request for every value. The elements grid over one knob per request. The answer is a `SimulateResponse`:

| field        | what it is                                                                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`   | `"panel/2"`                                                                                                                                                                                                       |
| `dims`       | the axes of the grid, each `id`, `label`, `unit` and the `values` it covered; empty for a run of one point                                                                                                        |
| `x`          | the output times of every row                                                                                                                                                                                     |
| `curves`     | the rows of every curve by its id, one row per point of `dims` in C order (the last axis fastest), `null` where a point failed                                                                                    |
| `status`     | `ok`, the number of `points` and the flat indices of the points which `failed`                                                                                                                                    |
| `units`      | the unit of every curve and, under `x`, of the times; `null` for no unit                                                                                                                                          |
| `spec_hash`  | the sha256 of the resolved request, an opaque string which identifies what was simulated                                                                                                                          |
| `provenance` | `model`, `panel`, `model_sha256` of the SBML (empty for an answer which simulated none, e.g. a live figure of study data alone), `variant` (resolved), `engine`, `sbmlsim` (its version), `seconds` and `created` |

`interpolate(grid, at)` of the library reads a position between the points of such a grid, multilinear over its axes and clamped to their ends; a failed point gives `NaN` for the positions it bounds and touches no neighbour it does not bound.

## `paneldata/1`

`GET /api/models/{model}/panels/{panel}/data?variant=` answers the series a panel declares, in its order (`series`, empty for a panel without data). A series (`PanelDataSeries`) is `id`, `label`, the points `x` and `y`, the error of every value `yerr` (`null` for a point or a series without one), `x_unit` and `unit` (the units of the curve it sits under) and the number of subjects behind every point `count`.

## `app/1`

`GET /api/models/{model}/app?variant=` answers the `AppDeclaration` of a model, a 404 for a model without an app:

| field                         | what it is                                                                                                                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`                    | `"app/1"`                                                                                                                                                                          |
| `title`, `subtitle`           | the model as it is shown                                                                                                                                                           |
| `pages`                       | the pages in their order: `id`, `title`, the ids of its `panels`, its `scenarios` (each `id`, `label` and the `values` of the knobs it sets) and its `scan`                        |
| `variants`                    | the variants a reader switches between, each `id` and `label`; empty for the default variant alone                                                                                 |
| `citation`, `doi`, `licenses` | the texts of the provenance footer                                                                                                                                                 |
| `shared`                      | the knobs the panels of each page share, by page: the `knob` (a `PanelAxis`) and the `panels` (`id`, `title`) which declare it                                                     |
| `heads`                       | the panels of each page with their `id`, `title` and `subtitle`, by page, which the shell lays the cards out with before a panel has read anything                                 |
| `variant`                     | the id of the variant the app answers: the one of `?variant=`, else the default variant of the model                                                                               |
| `information_figure`          | the drawing of the model the information view shows, a data URL of its SVG (`data:image/svg+xml;base64,...`), `null` without; since sbmlsim 0.64, and absent from an older service |

Since sbmlsim 0.69 a page carries `controls`, where a page of the figure draws the controls of the knobs of the regions of its drawing: `both` (the regions and the card beside the drawing), `figure` (the regions alone) or `knobs` (the card alone); a page of an older service carries none and a text the library does not know is read as `both`, so `app/1` keeps its version. Since sbmlsim 0.62 a page may carry `scan`, the knobs a reader may scan on it, each the `knob` (a knob of `shared` of the page), its `values` (in the unit of the knob and in the order their curves are coloured; the service resolves the stops of the knob or a count of points over its range into them) and `on` (true for the scan the page opens with, absent otherwise); a page without a scan carries no `scan`.

`shared` and `heads` are derived by the service from the declarations of the panels and are no part of the declaration of the app. Since sbmlsim 0.60 a head carries the `kind` of its part, `panel`, `map`, `figure` or `population`, which decides the element the shell places (a head without one is a panel), and the figure of the app carries `knobs` (the ids of the knobs a region opens, by the key of the region) and `values` (the knob whose value is printed beside a region).

## `mappanel/1`

`GET /api/models/{model}/maps/{map}?variant=` answers the declaration of a map panel: `map` (`id`, `title`, `subtitle` and the `time` its maps show first, `null` for the end), the `geometry` (`rings` of every polygon, their `ids`, the `outline` and the `marks`), the `readouts` (each `id`, `label`, `unit`, a target per polygon in the order of the ids and a `scale`, a `ColorScale` of the renderer whose `null` ends are the range of the data), the knobs as `axes`, the `simulation`, the templates `curves_of_zone` and the `limits`. `POST .../maps/{map}/simulate` with `{ values?, variant? }` answers a `panel/1` simulation of one point, the curve of every selection the map reads, and, since sbmlsim 0.62 and sbmlsim-core 0.56, with `{ values?, grid?, variant? }` one of a grid, a row per point: a map runs the values of a scan of its page in one request. Draws are a 422.

## `livefigure/2`

The version 2 adds the bindings over points; a body of `livefigure/1` is refused with a `ContractError` naming both versions.

`GET /api/models/{model}/figures/{figure}?variant=` answers the declaration of a live figure: `figure` (`id`, `title`), the `spec` (`figure/1`, whose bound elements carry no data), the `bindings` (each `element`, `x`, `y`, `unit`, `yerr` and either a `simulation`, the key of the simulation which draws the element, or, with `simulation: null`, `points`, a non-empty list of keys, and `at`, a finite time: the element is then one curve over the points, a value of each simulation read at that time), the `simulations` by their keys, the knobs as `axes` and the `limits`. `POST .../figures/{figure}/simulate` with `{ values?, variant? }` answers `{ contract, spec_hash, elements, provenance, status }`: per bound element the `simulation` (`null` for a curve over points, with its `points`), its `x` and `y` (`null` for a value which is no finite number), `x_unit` and `unit`, and `status` `{ ok, simulations, failed }`, the keys of the simulations which did not run.

## `populationpanel/1` and `populationresult/1`

`GET /api/models/{model}/populations/{id}?variant=` answers the declaration of a population panel (`PopulationDeclaration`): `panel` (`id`, `title`, `subtitle`), the knobs as `axes`, of which a knob with `optional: true` may be unknown (a knob which is not optional carries no `optional`, as on every other contract), the `simulation` of every patient, the `population` (`n` patients of a `seed`, their `draws`, the `measured` quantities and the formulas of the `targets`), the `scan` (`knob`, a range knob, and its `values`), the `scalars` (`id`, `formula`, `unit`, `label`), the `plots` (a box plot `{ kind: 'box', scalar, y_label, y_min, y_max }` of a scalar over the values of the scan, a histogram `{ kind: 'histogram', draw, bins, x_label }` of a draw) and the `limits`. The formulas are evaluated by the endpoint and never by the library.

`POST .../populations/{id}/simulate` with `{ values?, scan, variant? }` runs the patients at one value of the scan, so a page sends one request per value, at most `POPULATION_CONCURRENCY` (4) at once, and draws the values which have answered. An optional knob which is unknown is sent as `null`, a knob left out runs at its default (an optional one unknown), and the knob of the scan takes no value. The answer, of the contract `populationresult/1`, is `{ contract, spec_hash, scan, scalars, draws, units, provenance, status }`: the value of every patient per scalar and per draw, the unit of every scalar and `status` `{ ok, patients, failed }`. A patient in `failed` is one the engine refused, `null` in every scalar and draw; a patient which integrated may still be `null` in a scalar whose reduction is undefined for it, which is no failure.

A box is drawn over the finite values of its scalar, a value of the scan without one leaves its slot empty, and the failed patients are counted from `status.failed` alone. Every value of the scan is a slot of its own: a request which fails marks its slot with the reason the endpoint gave and leaves it empty, while the other values keep arriving and drawing; only a new state of the knobs stops every request, and no answer of a stopped state is drawn. The histograms show the draws of the last answered value, which are the draws of every value as long as no distribution of the population reads the knob of the scan.
