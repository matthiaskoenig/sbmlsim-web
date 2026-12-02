import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The studies of a model (`e2e/models/studies.py`, served by the endpoint of the tests,
// `demo/studies.html`): a panel of sixteen series of study data under its one curve and one of ten,
// whose markers tell every series apart, and an app whose information view shows a drawing of the
// model of about 900 kB, which sbmlsim answers as a data URL.

/** The page of the studies. */
const PAGE = '/demo/studies.html'
/** The widths every view is checked at: a phone and a desktop. */
const WIDTHS = [390, 1440]
/** The series of the larger panel, every one under the one curve. */
const SERIES = 16
/** The aspect of the drawing, 800 by 400 px. */
const ASPECT = 2

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** Open the page at a width and wait until both panels have drawn their curve and their markers. */
async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(PAGE)
  await expect(shell(page).locator('sbmlsim-panel path.curve')).toHaveCount(2)
  await expect(shell(page).locator('sbmlsim-panel g.points')).toHaveCount(SERIES + 10)
}

/**
 * The look of every marker and every swatch of a panel: the element, its paint and its outline
 * relative to its first point, rounded to a pixel: of every element of a selector, or of the
 * first element of another selector inside each of them.
 */
async function looks(panel: Locator, selector: string, child = ''): Promise<string[]> {
  return panel.locator(selector).evaluateAll(
    (found, inner) =>
      found.map((one) => {
        const element = inner === '' ? one : one.querySelector(inner)
        if (element === null) {
          return ''
        }
        const style = element.getAttribute('style') ?? ''
        if (element.tagName === 'circle') {
          return `circle ${style} ${element.getAttribute('r') ?? ''}`
        }
        const numbers = (element.getAttribute('d')?.match(/-?[\d.]+/g) ?? []).map(Number)
        const [x0 = 0, y0 = 0] = numbers
        const outline = numbers.map((one, index) => Math.round(one - (index % 2 === 0 ? x0 : y0)))
        return `${element.tagName} ${style} ${outline.join(' ')}`
      }),
    child,
  )
}

for (const width of WIDTHS) {
  test(`tells the sixteen series under one curve apart, in the plot and the legend, at ${String(width)} px`, async ({
    page,
  }) => {
    await open(page, width)
    const panel = shell(page).locator('sbmlsim-panel').nth(1)
    // the first marker of every series, in their order
    const markers = await looks(panel, 'g.points', '.marker')
    expect(markers).toHaveLength(SERIES)
    expect(new Set(markers).size).toBe(SERIES)
    // the legend draws the shapes of the plot, series by series
    const swatches = await looks(panel, '.legend-entry :is(circle, path).swatch')
    expect(swatches).toEqual(markers)
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width)
  })

  test(`shows the drawing of the model in the information view at its aspect, at ${String(width)} px`, async ({
    page,
  }) => {
    await open(page, width)
    // the panels are drawn and no image of the drawing exists yet: the view is made when it is
    // opened, so a large drawing keeps nothing of the first page from being painted
    await expect(shell(page).locator('img')).toHaveCount(0)
    await shell(page).getByRole('button', { name: 'Information', exact: true }).click()
    const image = shell(page).getByRole('img', { name: 'Hydrochlorothiazide studies' })
    await expect(image).toBeVisible()
    await expect(image).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/)
    await expect(image).toHaveAttribute('decoding', 'async')
    await expect(image).toHaveAttribute('loading', 'lazy')
    // decoded, as wide as the content of the view and at the aspect of the drawing
    await expect.poll(() => image.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBe(800)
    const { box, content } = await image.evaluate((one: HTMLImageElement) => {
      const view = one.closest('.information')
      const style = view === null ? null : getComputedStyle(view)
      const padding =
        style === null ? 0 : parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const border =
        style === null ? 0 : parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
      const rect = one.getBoundingClientRect()
      return {
        box: { width: rect.width, height: rect.height },
        content: (view?.getBoundingClientRect().width ?? 0) - padding - border,
      }
    })
    expect(box.width).toBeCloseTo(content, 0)
    expect(box.width / box.height).toBeCloseTo(ASPECT, 1)
    // the drawing comes first, before the citation, and the page scrolls nowhere sideways
    await expect(shell(page).locator('.information > :first-child')).toHaveClass(
      'information-figure',
    )
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width)
  })
}

test('shows no drawing in the information view of an app without one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/demo/app.html')
  await shell(page).getByRole('button', { name: 'Information', exact: true }).click()
  await expect(shell(page).locator('.information')).toBeVisible()
  await expect(shell(page).locator('.information img')).toHaveCount(0)
  await expect(shell(page).locator('[part="information-figure"]')).toHaveCount(0)
})
