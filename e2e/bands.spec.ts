import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The value axis of a panel and its reference bands, on the page `dose` of the HCTZ demo of sbmlsim
// (`examples/panels/hctz.py`): the axis follows the curves which are drawn, held still while they
// use more than half of it, and the reference bands of `panel/2` lie across the plot.
//
// The service of the tests is the pinned sbmlsim, whose panels declare no bands yet: the
// declaration of `dose_plasma` is answered here as the one of a service of `panel/2`, the one the
// service answers with the band of the contract added, so the client reads it from the wire as it
// reads one of a service which declares it.

/** The widths every view is checked at: a phone and a desktop. */
const WIDTHS = [390, 1440]

/** The band the declaration of `dose_plasma` carries, in the unit of its curve (`uM`). */
const BAND = { low: 0.5, high: 1, label: 'Therapeutic range' }

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** The panel of the plasma concentration over the dose. */
function plasma(page: Page): Locator {
  return shell(page).locator('sbmlsim-panel[panel="dose_plasma"]')
}

/** Answer the declaration of `dose_plasma` as one of `panel/2` with the band. */
async function withBand(page: Page): Promise<void> {
  // the declaration with or without a variant, and neither its simulation nor its data
  await page.route('**/api/models/hctz/panels/dose_plasma*', async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as Record<string, unknown>
    await route.fulfill({ response, json: { ...body, contract: 'panel/2', bands: [BAND] } })
  })
}

/** Open the page `dose` at a width in a scheme and wait for its plasma curve. */
async function open(page: Page, width: number, scheme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: 1000 })
  await page.goto('/demo/app.html')
  await shell(page).getByRole('button', { name: 'Dose', exact: true }).click()
  await expect(plasma(page).locator('path.curve')).toHaveCount(1)
}

/** The tick labels of the value axis of a panel, as numbers. */
async function valueTicks(panel: Locator): Promise<number[]> {
  const texts = await panel.locator('g.axis.y g.tick text').allTextContents()
  return texts.map(Number)
}

/** Set the dose of the page, the knob of its card, and let the panels draw it. */
async function dose(page: Page, value: number): Promise<void> {
  const slider = shell(page).getByRole('slider', { name: /^dose/ })
  await slider.evaluate((knob, to) => {
    if (knob instanceof HTMLInputElement) {
      knob.value = String(to)
      knob.dispatchEvent(new Event('input', { bubbles: true }))
      knob.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }, value)
  await expect(plasma(page).locator('[aria-busy="true"]')).toHaveCount(0)
}

for (const width of WIDTHS) {
  test(`follows the drawn curve with the value axis and holds it while it uses half, at ${String(width)} px`, async ({
    page,
  }) => {
    await open(page, width)
    await dose(page, 50)
    await expect.poll(async () => Math.max(...(await valueTicks(plasma(page))))).toBeGreaterThan(0)
    const large = Math.max(...(await valueTicks(plasma(page))))
    // two thirds of the dose: the curve uses more than half of the axis, which holds still
    await dose(page, 37.5)
    await expect.poll(async () => Math.max(...(await valueTicks(plasma(page))))).toBe(large)
    // a quarter of the dose: the axis shrinks to the curve of that dose and not of the largest
    await dose(page, 12.5)
    await expect
      .poll(async () => Math.max(...(await valueTicks(plasma(page)))))
      .toBeLessThan(large / 2)
    // and grows at once when the curve reaches past it
    await dose(page, 50)
    await expect.poll(async () => Math.max(...(await valueTicks(plasma(page))))).toBe(large)
  })

  for (const scheme of ['light', 'dark'] as const) {
    test(`lays a reference band across the plot in the ${scheme} scheme, at ${String(width)} px`, async ({
      page,
    }) => {
      await withBand(page)
      await open(page, width, scheme)
      const band = plasma(page).locator('g.reference-band')
      await expect(band).toHaveCount(1)
      await expect(band.locator('text')).toHaveText(BAND.label)
      // across the plot box, between the axis line at its left and the end of the x axis
      const rect = await band.locator('rect').boundingBox()
      const axis = await plasma(page).locator('g.axis.x line.axis-line').boundingBox()
      expect(rect).not.toBeNull()
      expect(axis).not.toBeNull()
      // (the box of the axis line holds its stroke, a pixel)
      expect(Math.abs((rect?.x ?? 0) - (axis?.x ?? 0))).toBeLessThanOrEqual(1)
      expect(Math.abs((rect?.width ?? 0) - (axis?.width ?? 0))).toBeLessThanOrEqual(1)
      // the label inside the band
      const label = await band.locator('text').boundingBox()
      expect(label?.y ?? 0).toBeGreaterThanOrEqual((rect?.y ?? 0) - 1)
      expect((label?.y ?? 0) + (label?.height ?? 0)).toBeLessThanOrEqual(
        (rect?.y ?? 0) + (rect?.height ?? 0) + 1,
      )
      // the colour of the text of the scheme at the low opacity of a reference
      const paint = await band.locator('rect').evaluate((one) => {
        const style = getComputedStyle(one)
        return { fill: style.fill, opacity: style.fillOpacity }
      })
      expect(paint.fill).toBe(scheme === 'light' ? 'rgb(27, 31, 36)' : 'rgb(230, 233, 238)')
      expect(paint.opacity).toBe('0.08')
      // beneath the curve and no entry of the legend
      const order = await plasma(page)
        .locator('g.data')
        .evaluate((data) =>
          [...data.children].map((one) => one.getAttribute('class') ?? one.tagName),
        )
      expect(order.indexOf('reference-band')).toBeLessThan(order.indexOf('curve'))
      await expect(plasma(page).locator('.legend-entry', { hasText: BAND.label })).toHaveCount(0)
      // the axis holds the band whatever the curve reaches
      expect(Math.max(...(await valueTicks(plasma(page))))).toBeGreaterThanOrEqual(BAND.high)
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width)
    })
  }
}

test('names every tab by its title with its spaces', async ({ page }) => {
  await page.goto('/demo/app.html')
  for (const name of ['Renal impairment', 'Dose', 'Patient', 'Dosing protocol', 'Information']) {
    await expect(shell(page).getByRole('button', { name, exact: true })).toHaveCount(1)
  }
})
