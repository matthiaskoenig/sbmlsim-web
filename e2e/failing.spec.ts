import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The map panel of the toy lobule with a knob whose choice `singular` no run integrates
// (`e2e/models/failing.py`), served by the endpoint and drawn by the renderer of sbmlsim-core,
// which the page registers (`demo/failing.html`): the endpoint answers such a run with points
// without a number, and the panel says what it does not show, as a panel of curves does.

/** The page of the failing map. */
const PAGE = '/demo/failing.html'
/** The colour of a polygon without a value. */
const MISSING = '#d3d3d3'
/** The widths a page is checked at: a desktop and a phone. */
const WIDTHS = [1280, 390]
/** The line of a run of the knobs which did not integrate. */
const NOTHING = 'The simulation did not run at these settings; the maps show no value.'

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** The map panel. */
function map(page: Page): Locator {
  return shell(page).locator('sbmlsim-map-panel')
}

/** The line of the points of the run which did not integrate. */
function line(page: Page): Locator {
  return map(page).locator('.foot [role="status"]')
}

/** The select of the knob which fails the run, in the card of the page. */
function knob(page: Page): Locator {
  return shell(page).getByRole('combobox', { name: 'oxygen of half the uptake' })
}

/** The fills of the polygons of the oxygen of the map panel, of its map `suffix`. */
async function fills(page: Page, suffix = ''): Promise<string[]> {
  return map(page)
    .locator(`[data-element="o2${suffix}-map"] [data-index]`)
    .evaluateAll((paths) => paths.map((one) => one.getAttribute('fill') ?? ''))
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`says that the maps show no value at a setting no run integrates, in the ${scheme} scheme at ${String(width)} px`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 900 })
      await page.goto(PAGE)
      await expect(map(page).locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
      await expect.poll(async () => (await fills(page)).includes(MISSING)).toBe(false)
      await expect(line(page)).toHaveCount(0)

      await knob(page).selectOption({ label: 'singular' })
      await expect(line(page)).toHaveText(NOTHING)
      await expect.poll(async () => (await fills(page)).every((one) => one === MISSING)).toBe(true)
      // the line is the colour of a failure, a status and no alert, and the run is still named
      // under it, inside the panel on a phone as on a desktop
      const colour = await line(page).evaluate((one) => getComputedStyle(one).color)
      expect(colour).toBe(scheme === 'light' ? 'rgb(196, 61, 0)' : 'rgb(255, 146, 43)')
      await expect(map(page).locator('.foot .provenance')).toBeVisible()
      const inside = await map(page).evaluate((element) => {
        const foot = element.shadowRoot?.querySelector('.foot')
        return foot !== null && foot !== undefined && foot.scrollWidth <= foot.clientWidth
      })
      expect(inside).toBe(true)

      // a setting which runs draws its maps again, without the line
      await knob(page).selectOption({ label: 'measured' })
      await expect(line(page)).toHaveCount(0)
      await expect.poll(async () => (await fills(page)).includes(MISSING)).toBe(false)
    })
  }

  test(`names the value of a scan which did not run at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(PAGE)
    await expect(map(page).locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
    await shell(page).getByRole('button', { name: 'scan oxygen of half the uptake' }).click()
    await expect(line(page)).toHaveText(
      'One of the 3 values of the scan did not run (singular · -0.2 mmol/l); its maps show no value.',
    )
    // the maps of the values which ran are drawn, the one of the value which did not is not
    await expect.poll(async () => (await fills(page, '-0')).includes(MISSING)).toBe(false)
    await expect
      .poll(async () => (await fills(page, '-2')).every((one) => one === MISSING))
      .toBe(true)
  })
}
