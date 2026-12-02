import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The map panel, the drawing of knobs and the live figure of the toy lobule of sbmlsim
// (`examples/panels/lobule.py`), served by the endpoint and drawn by the renderer of sbmlsim-core,
// which the page registers (`demo/lobule.html`).

/** The page of the lobule. */
const PAGE = '/demo/lobule.html'
/** The colour of a polygon without a value. */
const MISSING = '#d3d3d3'
/** The widths a page is checked at: a desktop and a phone. */
const WIDTHS = { desktop: 1440, phone: 390 }
/** The least size of a text of a figure on screen, in px. */
const LEAST_TEXT = 11

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** Open the page at a width and show a page of the app by its title. */
async function open(page: Page, width: number, tab: string): Promise<void> {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(PAGE)
  await shell(page).getByRole('button', { name: tab, exact: true }).click()
}

/** The fills of the polygons of a readout of the map panel. */
async function fills(page: Page, readout: string): Promise<string[]> {
  return shell(page)
    .locator(`sbmlsim-map-panel [data-element="${readout}-map"] [data-index]`)
    .evaluateAll((paths) => paths.map((one) => one.getAttribute('fill') ?? ''))
}

/** The smallest size of a text of the svg of a figure as it is drawn on screen, in px. */
async function smallestText(figure: Locator): Promise<number> {
  return figure.evaluate((svg) => {
    const sizes = [...svg.querySelectorAll('text')]
      .filter((one) => one.getBoundingClientRect().height > 0 && one.textContent !== '')
      .map((one) => Number.parseFloat(getComputedStyle(one).fontSize) || 0)
    const scale = svg.getBoundingClientRect().width / Number(svg.getAttribute('width'))
    return Math.min(...sizes) * scale
  })
}

/** Whether the page scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
}

for (const [device, width] of Object.entries(WIDTHS)) {
  test.describe(`the lobule on a ${device}`, () => {
    test('draws the maps of a run, moves their time and shows the curves of a zone', async ({
      page,
    }) => {
      await open(page, width, 'Lobule')
      const map = shell(page).locator('sbmlsim-map-panel')
      await expect(map.locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
      await expect.poll(async () => (await fills(page, 'o2')).includes(MISSING)).toBe(false)
      const end = await fills(page, 'o2')
      const slider = map.locator('input.slider')
      await slider.fill('3')
      await expect(map.locator('output.now')).toHaveText('3 min')
      expect(await fills(page, 'o2')).not.toEqual(end)
      // a click on the band of a zone, at the left corner of its hexagon, picks it through the
      // outline and the marks drawn over the maps
      const band = map.locator('[data-element="o2-map"] [data-polygon="z12"]')
      const box = await band.boundingBox()
      await band.click({ position: { x: 1.5, y: (box?.height ?? 0) / 2 } })
      await expect(map.locator('.zone-title')).toHaveText('Zone z12')
      // and the keyboard picks a zone as well
      await map.locator('[data-element="atp-map"] [data-polygon="z3"]').focus()
      await page.keyboard.press('Enter')
      await expect(map.locator('.zone-title')).toHaveText('Zone z3')
      await map.locator('[data-element="o2-map"] [data-polygon="z12"]').focus()
      await page.keyboard.press('Enter')
      await expect(map.locator('[data-element="zone-[O2_z12]"] path').first()).toHaveAttribute(
        'd',
        /\S/,
      )
      for (const svg of await map.locator('.drawn > svg').all()) {
        expect(await smallestText(svg)).toBeGreaterThanOrEqual(LEAST_TEXT - 0.01)
      }
      expect(await scrollsSideways(page)).toBe(false)
    })

    test('opens the knobs of a part of the drawing beside it, or in a sheet', async ({ page }) => {
      await open(page, width, 'Perfusion')
      const figure = shell(page).locator('sbmlsim-figure')
      await expect(figure.locator('[data-k="pump"] .k-value')).toHaveText('1 ml/min')
      await figure.getByRole('button', { name: 'Settings: perfusate flow' }).click()
      if (width < 480) {
        await expect(figure.locator('dialog.knob-sheet')).toBeVisible()
        const box = await figure.locator('dialog.knob-sheet').boundingBox()
        expect(box?.width).toBe(width)
      } else {
        const pop = figure.locator('.knob-pop')
        await expect(pop).toBeVisible()
        const box = await pop.boundingBox()
        expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true)
      }
      const control = figure.getByRole('slider', { name: 'perfusate flow [ml/min]' })
      await control.focus()
      await control.press('End')
      await expect(figure.locator('[data-k="pump"] .k-value')).toHaveText('2 ml/min')
      expect(await scrollsSideways(page)).toBe(false)
    })

    test('draws a live figure and runs it again for a knob', async ({ page }) => {
      await open(page, width, 'Figures')
      const live = shell(page).locator('sbmlsim-live-figure')
      const curve = live.locator('[data-element="e3"] path').first()
      await expect(curve).toHaveAttribute('d', /\S/)
      const before = await curve.getAttribute('d')
      const knob = live.getByRole('slider', { name: /^inflow oxygen/ })
      await knob.focus()
      await knob.press('End')
      await expect.poll(() => curve.getAttribute('d')).not.toBe(before)
      // the study data, which no simulation draws, stays: one group of the curve, whatever group
      // of its error bars the renderer draws beside it (`sbmlsim-errors`)
      await expect(live.locator('[data-element="e6"]:not(.sbmlsim-errors)')).toHaveCount(1)
      expect(await smallestText(live.locator('.drawn > svg'))).toBeGreaterThanOrEqual(
        LEAST_TEXT - 0.01,
      )
      expect(await scrollsSideways(page)).toBe(false)
    })
  })
}

test('draws the marks of a map in the colours of a dark page', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(page, WIDTHS.desktop, 'Lobule')
  const map = shell(page).locator('sbmlsim-map-panel')
  await expect(map.locator('[data-element="o2-marks"] use').first()).toBeAttached()
  const fill = await map.evaluate((element) => {
    const root = element.shadowRoot
    const href = root?.querySelector('[data-element="o2-marks"] use')?.getAttribute('href') ?? ''
    return root?.getElementById(href.slice(1))?.getAttribute('fill')
  })
  // the card of the app the map sits on
  const surface = await shell(page).evaluate((element) => {
    const cell = element.shadowRoot?.querySelector('.cell')
    const rgb = cell === null || cell === undefined ? '' : getComputedStyle(cell).backgroundColor
    return `#${(rgb.match(/\d+/g) ?? [])
      .slice(0, 3)
      .map((one) => Number(one).toString(16).padStart(2, '0'))
      .join('')}`
  })
  const drawn = { fill, surface }
  // the surface of the card and never the white canvas of the light theme
  expect(drawn.fill).not.toBe('#ffffff')
  expect(drawn.fill).toBe(drawn.surface)
})

test('keeps the height of a live figure card when its first answer arrives', async ({ page }) => {
  // the answer of the figure waits, so the card is measured with its figure drawn and no run
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/figures/flow_figure/simulate', async (route) => {
    await held
    await route.continue()
  })
  await page.setViewportSize({ width: WIDTHS.desktop, height: 900 })
  await page.goto(PAGE)
  await shell(page).getByRole('button', { name: 'Figures', exact: true }).click()
  const live = shell(page).locator('sbmlsim-live-figure')
  await expect(live.locator('.drawn > svg')).toBeAttached()
  const cell = (): Promise<number> =>
    live.evaluate((element) => element.parentElement?.getBoundingClientRect().height ?? 0)
  await expect(live.locator('.provenance')).toHaveCount(0)
  const before = await cell()
  release()
  await expect(live.locator('.provenance')).toBeVisible()
  expect(await cell()).toBe(before)
})
