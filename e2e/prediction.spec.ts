import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The prediction band of the observations of a curve whose adopted fit estimated an error model:
// a panel of midazolam by mouth with the log noise of its plasma concentrations
// (`demo/prediction.html`). The declaration and the answer are the ones of the service of sbmlsim
// with the prediction bands (sbmlsim#936, `e2e/fixtures/prediction/midazolam.py`), which the test
// serves to the page: the service of the pin answers no prediction band yet.

/** The page of the panel. */
const PAGE = '/demo/prediction.html'
/** The route of the declaration of the panel. */
const ROUTE = '**/api/models/midazolam/panels/po_plasma'
/** The widths a page is checked at: a desktop and a phone. */
const WIDTHS = [1280, 390]
/** The curves of the panel, both of a fitted noise. */
const CURVES = ['[Cveplasma_mid]', '[Cveplasma_mid1oh]']
/** The legend entries of the two ranges of a curve, at the level 0.9 of the answer. */
const KEY = ['model (5-95 %)', 'observations (5-95 %)']

/** A fixture of the service, read from its file. */
function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`fixtures/prediction/${name}.json`, import.meta.url), 'utf8'),
  ) as unknown
}

/** The panel of the page. */
function panel(page: Page): Locator {
  return page.locator('sbmlsim-panel')
}

/**
 * Serve the declaration and the answer of the service to the page, and count the runs.
 *
 * @param page the page
 * @returns the runs the panel asked for
 */
async function serve(page: Page): Promise<unknown[]> {
  const runs: unknown[] = []
  await page.route(ROUTE, (route) => route.fulfill({ json: fixture('declaration') }))
  await page.route(`${ROUTE}/simulate`, async (route) => {
    runs.push(route.request().postDataJSON())
    await route.fulfill({ json: fixture('answer') })
  })
  return runs
}

/** Open the page in a scheme at a width and wait for its prediction bands. */
async function open(page: Page, width: number, scheme: 'light' | 'dark'): Promise<unknown[]> {
  const runs = await serve(page)
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: 900 })
  await page.goto(PAGE)
  await expect(panel(page).locator('path.curve-prediction')).toHaveCount(CURVES.length)
  return runs
}

/** The share of a fill of a path over its surface and the contrast it shades the surface with. */
async function paint(path: Locator): Promise<{ alpha: number; contrast: number; stroke: number }> {
  const painted = await path.evaluate((element) => {
    /** The channels and the alpha of a computed colour, `rgb()` or `color(srgb ...)`. */
    const read = (colour: string): number[] => {
      const numbers = (colour.match(/[\d.]+/g) ?? []).map(Number)
      const [r = 0, g = 0, b = 0] = numbers
      const alpha = numbers[3] ?? 1
      return colour.startsWith('color(srgb') ? [r * 255, g * 255, b * 255, alpha] : [r, g, b, alpha]
    }
    let node: Node | null = element
    let surface = [255, 255, 255, 1]
    while (node !== null) {
      if (node instanceof Element) {
        const one = read(getComputedStyle(node).backgroundColor)
        if ((one[3] ?? 0) > 0) {
          surface = one
          break
        }
      }
      node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode
    }
    const style = getComputedStyle(element)
    return {
      fill: read(style.fill),
      opacity: Number(style.fillOpacity),
      stroke: read(style.stroke),
      surface,
    }
  })
  const luminance = (rgb: number[]): number => {
    const [lr = 0, lg = 0, lb = 0] = rgb.map((value) => {
      const share = value / 255
      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
  }
  const contrastOf = (colour: number[], alpha: number): number => {
    const shaded = colour
      .slice(0, 3)
      .map((value, index) => value * alpha + (painted.surface[index] ?? 0) * (1 - alpha))
    const [shade, ground] = [luminance(shaded), luminance(painted.surface)]
    return (Math.max(shade, ground) + 0.05) / (Math.min(shade, ground) + 0.05)
  }
  const alpha = (painted.fill[3] ?? 1) * painted.opacity
  return {
    alpha,
    contrast: contrastOf(painted.fill, alpha),
    stroke: contrastOf(painted.stroke, painted.stroke[3] ?? 1),
  }
}

/** The x of the first point of a path. */
async function firstX(path: Locator): Promise<number> {
  const d = (await path.getAttribute('d')) ?? ''
  return Number(/^M(-?[\d.]+)/.exec(d)?.[1])
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`shades the prediction band of every curve beneath its band, in the ${scheme} scheme at ${String(width)} px`, async ({
      page,
    }) => {
      await open(page, width, scheme)
      const figure = panel(page).locator('.figure-svg svg')
      // every prediction band beneath every band, and every band beneath every curve
      const order = await figure
        .locator('g.data')
        .evaluate((data) =>
          [...data.querySelectorAll('path')].map((one) => one.getAttribute('class') ?? ''),
        )
      expect(order.lastIndexOf('curve-prediction')).toBeLessThan(order.indexOf('curve-band'))
      expect(order.lastIndexOf('curve-band')).toBeLessThan(order.indexOf('curve'))
      for (const id of CURVES) {
        const outer = figure.locator(`path.curve-prediction[data-series="${id}"]`)
        const inner = figure.locator(`path.curve-band[data-series="${id}"]`)
        // in the colour of the curve, lighter than its band and still a shade of the surface
        const [prediction, band] = [await paint(outer), await paint(inner)]
        expect(prediction.alpha).toBeCloseTo(scheme === 'light' ? 0.1 : 0.22, 2)
        expect(band.alpha).toBeCloseTo(scheme === 'light' ? 0.18 : 0.36, 2)
        expect(prediction.contrast).toBeLessThan(band.contrast)
        expect(prediction.contrast).toBeGreaterThan(1.1)
        // the log noise has no member at the value 0 of the first time, a dose by mouth: the
        // prediction band starts at the second time, where the band starts at the first
        expect(await firstX(outer)).toBeGreaterThan(await firstX(inner))
      }
      // the legend names the two ranges, with swatches a reader sees
      const entries = figure.locator('.legend-entry')
      await expect(entries).toHaveText(['midazolam', '1-hydroxymidazolam', ...KEY])
      for (const id of ['band-key', 'prediction-key']) {
        const swatch = figure.locator(`.legend-entry[data-series="${id}"] rect.swatch`).last()
        const box = await swatch.boundingBox()
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(16)
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(8)
        // its outline is a line of the design, at least the contrast of a separator
        expect((await paint(swatch)).stroke).toBeGreaterThan(1.5)
      }
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width)
    })
  }
}

test('moves the prediction band with the knob, out of the grid of the answer', async ({ page }) => {
  const runs = await open(page, 1280, 'light')
  // a second run would follow the first within the debounce of the panel (120 ms)
  await page.waitForTimeout(500)
  expect(runs).toHaveLength(1)
  const outer = panel(page).locator('path.curve-prediction[data-series="[Cveplasma_mid]"]')
  const handed = (): Promise<unknown> =>
    panel(page).evaluate((element) => {
      const drawn = (
        element as unknown as {
          drawn(): { predictions: Record<string, { low: number[]; high: number[] }> } | null
        }
      ).drawn()
      const one = drawn?.predictions['[Cveplasma_mid]']
      return one === undefined ? null : { low: one.low.slice(0, 3), high: one.high.slice(0, 3) }
    })
  // the first time is a gap and no 0, which a readout of the page reads as such
  const at = (await handed()) as { low: (number | null)[]; high: (number | null)[] }
  expect(at.low[0]).toBeNaN()
  expect(at.low[1]).toBeGreaterThan(0)
  expect(at.high[1]).toBeGreaterThan(at.low[1] ?? 0)

  const slider = panel(page).getByRole('slider', { name: /^dose/ })
  await slider.evaluate((knob) => {
    if (knob instanceof HTMLInputElement) {
      knob.value = knob.min
      knob.dispatchEvent(new Event('input', { bubbles: true }))
      knob.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  // a third of the dose is a band of a third of the concentration (the kinetics of the model are
  // linear, so the axis which follows the curves draws it at the same pixels), read out of the
  // grid of the one run
  await expect
    .poll(async () => {
      const low = (await handed()) as { high: number[] }
      return (low.high[1] ?? 0) / (at.high[1] ?? 1)
    })
    .toBeCloseTo(1 / 3, 2)
  await expect(outer).toHaveAttribute('d', /^M/)
  await page.waitForTimeout(500)
  expect(runs).toHaveLength(1)
})
