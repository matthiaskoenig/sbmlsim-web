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

/** The natural width of the drawing, in px. */
const DRAWING_WIDTH = 800

/** Open the information view of the studies at a width in a scheme. */
async function openInformation(page: Page, width: number, scheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await open(page, width)
  await shell(page).getByRole('button', { name: 'Information', exact: true }).click()
  const image = shell(page).locator('[part="information-figure"] > img')
  await expect
    .poll(() => image.evaluate((one: HTMLImageElement) => one.naturalWidth))
    .toBe(DRAWING_WIDTH)
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`the drawing at full size on a phone, in the ${scheme} scheme`, () => {
    test.use({ hasTouch: true })

    test(`opens on a tap at its natural size, pans, and closes with its button at 390 px`, async ({
      page,
    }) => {
      await openInformation(page, 390, scheme)
      // the affordance: a button with a name on the corner of the drawing, inside the page
      const button = shell(page).getByRole('button', { name: 'Open the drawing at full size' })
      await expect(button).toBeVisible()
      const corner = await button.boundingBox()
      expect((corner?.x ?? 0) + (corner?.width ?? 0)).toBeLessThanOrEqual(390)
      await shell(page).locator('[part="information-figure"] > img').tap()
      const dialog = shell(page).locator('[part="information-overlay"]')
      await expect(dialog).toBeVisible()
      // over the whole window
      const box = await dialog.boundingBox()
      expect(box).toEqual({ x: 0, y: 0, width: 390, height: 900 })
      // the drawing at its natural size, wider than the window, which the stage pans over in
      // both directions and lets two fingers zoom
      const stage = dialog.locator('[part="information-overlay-stage"]')
      const drawn = await stage.locator('img').boundingBox()
      expect(drawn?.width).toBeCloseTo(DRAWING_WIDTH, 0)
      expect((drawn?.width ?? 0) / (drawn?.height ?? 1)).toBeCloseTo(ASPECT, 1)
      const pan = await stage.evaluate((one) => {
        const style = getComputedStyle(one)
        return {
          overflow: style.overflow,
          touch: style.touchAction,
          wider: one.scrollWidth > one.clientWidth,
        }
      })
      // (`pan-x pan-y pinch-zoom`, which Chrome computes as its shorthand)
      expect(pan).toEqual({ overflow: 'auto', touch: 'manipulation', wider: true })
      await stage.evaluate((one) => {
        one.scrollLeft = 200
      })
      expect(await stage.evaluate((one) => one.scrollLeft)).toBe(200)
      // the plate of the drawing: none in a light scheme, white in a dark one
      const plate = await stage
        .locator('img')
        .evaluate((one) => getComputedStyle(one).backgroundColor)
      expect(plate).toBe(scheme === 'light' ? 'rgba(0, 0, 0, 0)' : 'rgb(255, 255, 255)')
      // the focus on the visible close button, which closes it, and the page does not scroll
      const close = dialog.getByRole('button', { name: 'Close the drawing' })
      await expect(close).toBeVisible()
      await expect(close).toBeFocused()
      await close.tap()
      await expect(dialog).toHaveCount(0)
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 390)
    })
  })
}

for (const width of WIDTHS) {
  test(`opens the drawing at full size by its button and closes it with Escape, at ${String(width)} px`, async ({
    page,
  }) => {
    await openInformation(page, width, 'light')
    const button = shell(page).getByRole('button', { name: 'Open the drawing at full size' })
    await button.focus()
    await page.keyboard.press('Enter')
    const dialog = shell(page).locator('[part="information-overlay"]')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Close the drawing' })).toBeFocused()
    // at its natural size, or as wide as the stage where that is wider
    const stage = dialog.locator('[part="information-overlay-stage"]')
    const room = await stage.evaluate((one) => {
      const style = getComputedStyle(one)
      return one.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    })
    const drawn = await stage.locator('img').boundingBox()
    expect(drawn?.width).toBeCloseTo(Math.max(DRAWING_WIDTH, room), 0)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // the focus is back on the button which opened it
    await expect(button).toBeFocused()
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
