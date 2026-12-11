import { defineConfig } from '@playwright/test'

/** The port of the endpoint, which also serves the pages. */
const PORT = process.env.E2E_PORT ?? '8791'
/**
 * The path of python of the service: the module of the dashboards of the tests, before a path the
 * environment sets, which it keeps.
 */
const PYTHONPATH = [`${process.cwd()}/e2e/models`, process.env.PYTHONPATH ?? '']
  .filter((one) => one !== '')
  .join(':')
/** The checkout of the python package, which `scripts/e2e.mjs` has checked. */
const REPO = process.env.SBMLSIM_REPO ?? '../sbmlsim'

// The tests drive the Chrome which is installed (`channel: 'chrome'`) instead
// of a browser which playwright downloads. The pages are staged by
// `scripts/stage-demo.mjs` and served by the endpoint itself with `--static`,
// so a page and its API are one origin.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    headless: true,
  },
  // every test in the Chrome which is installed, and the sliders, whose thumb every browser draws
  // at its own size natively, in the WebKit of playwright as well (`e2e/slider.spec.ts`)
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'webkit', use: { browserName: 'webkit' }, testMatch: /slider\.spec\.ts/ },
  ],
  webServer: {
    command:
      // the dashboards and the studies of the end to end tests are modules of this repository
      // (`e2e/models/`), which python finds on its path
      `node scripts/stage-demo.mjs && cd "${REPO}" && ` +
      `PYTHONPATH="${PYTHONPATH}" uv run python -m sbmlsim.serve ` +
      `--model hctz=examples.panels.hctz:PROJECT ` +
      // the declaration of the HCTZ panels in two variants, a device of the
      // demo which serves one SBML file twice
      `--model hctz_variants=examples.panels.hctz_variants:PROJECT_VARIANTS ` +
      // the map panel, the drawing of knobs and the live figure of a toy lobule
      `--model lobule=examples.panels.lobule:PROJECT ` +
      `--model explorer=examples.panels.explorer:PROJECT ` +
      // the dashboards of the end to end tests, built of the toy lobule (`e2e/models/dashboard.py`)
      `--model dashboard=dashboard:PROJECT ` +
      // sixteen series of study data under one curve and the drawing of an information view
      // (`e2e/models/studies.py`)
      `--model studies=studies:PROJECT ` +
      // two live figures of one plot in the cards of a row and a dashboard whose knobs its
      // drawing opens (`e2e/models/figures.py`)
      `--model figures=figures:PROJECT ` +
      // the named stops of the sliders of a card, dense and apart (`e2e/models/stops.py`)
      `--model stops=stops:PROJECT ` +
      // the patterns of the apps of pkdb_models: error bars below 0 and dose stops (`e2e/models/apps.py`)
      `--model apps=apps:PROJECT ` +
      // the tab rows of the creatinine, indocyanine green and rapamycin apps of pkdb_models
      `--model creatinine=apps:CREATININE --model icg=apps:ICG --model rapamycin=apps:RAPAMYCIN ` +
      // a map panel of the toy lobule whose runs fail at a choice of a knob (`e2e/models/failing.py`)
      `--model failing=failing:PROJECT ` +
      // the population panel of a toy clearance of a dye, whose payloads the contract fixture holds
      `--model population=examples.panels.population:PROJECT ` +
      `--host 127.0.0.1 --port ${PORT} ` +
      `--static "${process.cwd()}/.site"`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
