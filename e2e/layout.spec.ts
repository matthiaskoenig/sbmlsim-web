import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// Three layouts of an app the machine perfusion of pkdb_models (#628) showed:
//
// - a live figure of one plot in a card of half a page fills the card, its legend below it, and
//   is drawn at the width of the card with its text at its sizes (`e2e/models/figures.py`),
// - the small panels of a dashboard go two in a row on a phone (the dashboard of
//   `e2e/models/dashboard.py`), while the panels of a regular page keep one,
// - the card of the settings fits what it holds, also beside a drawing higher than it, and alone
//   beside the drawing it is centred on it (the page `circuit` of `e2e/models/figures.py`).

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** Whether the page scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
}

/** The box of an element, which the test needs to exist. */
async function boxOf(
  one: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await one.boundingBox()
  if (box === null) {
    throw new Error('the element is not drawn')
  }
  return box
}

/**
 * How a figure of an element is drawn: the width of its svg as it is laid out and as it is
 * drawn, the width of the box it is drawn in and the smallest font of its text, in px.
 */
async function drawing(element: Locator): Promise<{
  laid: number
  drawn: number
  height: number
  frame: number
  smallestFont: number
}> {
  return element.evaluate((host) => {
    const root = host.shadowRoot
    const frame = root?.querySelector('[part="figure"]')
    // the figure is the widest drawing of the box, which may hold the icon of a button as well
    const svg = [...(frame?.querySelectorAll('svg') ?? [])].sort(
      (a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width,
    )[0]
    if (svg === undefined || frame === null || frame === undefined) {
      throw new Error('the element draws no figure')
    }
    const fonts = [...svg.querySelectorAll('text')]
      .filter((one) => one.textContent.trim() !== '')
      .map((one) => Number.parseFloat(getComputedStyle(one).fontSize))
    return {
      laid: Number(svg.getAttribute('width')),
      drawn: svg.getBoundingClientRect().width,
      height: svg.getBoundingClientRect().height,
      frame: frame.getBoundingClientRect().width,
      smallestFont: Math.min(...fonts),
    }
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`draws a live figure of one plot at the width of its card of half a page, ${scheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/demo/figures.html')
    const figures = shell(page).locator('sbmlsim-live-figure')
    await expect(figures).toHaveCount(2)
    await expect(figures.nth(1).locator('[part="figure"] svg').first()).toBeVisible()
    // two cards of half a page side by side
    const [first, second] = [await boxOf(figures.nth(0)), await boxOf(figures.nth(1))]
    expect(Math.abs(first.y - second.y)).toBeLessThan(1)
    expect(first.width).toBeLessThan(620)
    for (const index of [0, 1]) {
      const one = await drawing(figures.nth(index))
      // the figure fills the box of its card, laid out at its width and not scaled to it
      expect(one.frame - one.laid).toBeLessThanOrEqual(3)
      expect(Math.abs(one.drawn - one.laid)).toBeLessThan(1)
      // at the aspect of the figure of the experiment, its legend below it
      expect(one.height).toBeGreaterThan(one.laid * 0.7)
      // and its text at its sizes, never stretched
      expect(one.smallestFont).toBeGreaterThanOrEqual(11)
      expect(one.smallestFont).toBeLessThanOrEqual(13)
    }
    expect(await scrollsSideways(page)).toBe(false)
  })
}

test('draws a live figure of one plot at the width of the card on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/demo/figures.html')
  const figure = shell(page).locator('sbmlsim-live-figure').first()
  await expect(figure.locator('[part="figure"] svg').first()).toBeVisible()
  const one = await drawing(figure)
  expect(one.frame - one.laid).toBeLessThanOrEqual(3)
  expect(Math.abs(one.drawn - one.laid)).toBeLessThan(1)
  expect(one.smallestFont).toBeGreaterThanOrEqual(11)
  expect(await scrollsSideways(page)).toBe(false)
})

for (const width of [360, 390]) {
  test(`puts the small panels of a dashboard two in a row on a phone of ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/demo/dashboard.html')
    // the app is the page, as the web app of a model is, whose shell is the phone less its own
    // padding: 328 px on a phone of 360 px
    await page.addStyleTag({ content: 'body { margin: 0; padding: 0 }' })
    const panels = shell(page).locator('.grid.small sbmlsim-panel')
    await expect(panels.first().locator('path.curve')).toHaveCount(1)
    await expect(panels.nth(1).locator('path.curve')).toHaveCount(1)
    const [first, second] = [await boxOf(panels.nth(0)), await boxOf(panels.nth(1))]
    // side by side, of one width, each of half the row
    expect(Math.abs(first.y - second.y)).toBeLessThan(1)
    expect(Math.abs(first.width - second.width)).toBeLessThan(1)
    expect(second.x).toBeGreaterThan(first.x + first.width)
    expect(first.width).toBeLessThan(width / 2)
    // each figure is laid out at the width of its card, its tick labels, its labels and its
    // legend at their sizes and not scaled down
    for (const index of [0, 1]) {
      const one = await drawing(panels.nth(index))
      expect(Math.abs(one.drawn - one.laid)).toBeLessThan(1)
      expect(one.smallestFont).toBeGreaterThanOrEqual(11)
    }
    expect(await scrollsSideways(page)).toBe(false)
  })
}

test('keeps one small panel in a row below a phone of 360 px', async ({ page }) => {
  // a shell of 308 px
  await page.setViewportSize({ width: 340, height: 900 })
  await page.goto('/demo/dashboard.html')
  await page.addStyleTag({ content: 'body { margin: 0; padding: 0 }' })
  const panels = shell(page).locator('.grid.small sbmlsim-panel')
  await expect(panels.nth(1).locator('path.curve')).toHaveCount(1)
  const [first, second] = [await boxOf(panels.nth(0)), await boxOf(panels.nth(1))]
  expect(second.y).toBeGreaterThan(first.y + first.height - 1)
})

test('keeps one regular panel in a row on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/demo/app.html')
  const panels = shell(page).locator('.grid sbmlsim-panel')
  await expect(panels.nth(1).locator('path.curve').first()).toBeVisible()
  const [first, second] = [await boxOf(panels.nth(0)), await boxOf(panels.nth(1))]
  expect(second.y).toBeGreaterThan(first.y + first.height - 1)
})

/** The bottom of the content of a card: the lowest child plus its padding and border, in px. */
async function contentBottom(card: Locator): Promise<number> {
  return card.evaluate((one) => {
    const style = getComputedStyle(one)
    const lowest = Math.max(
      ...[...one.children]
        .filter((child) => child.getBoundingClientRect().height > 0)
        .map((child) => child.getBoundingClientRect().bottom),
    )
    return (
      lowest + Number.parseFloat(style.paddingBottom) + Number.parseFloat(style.borderBottomWidth)
    )
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`fits the card of the settings to what it holds beside the drawing, ${scheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 1440, height: 1000 })
    // a dashboard of a card of the knobs and one of the settings beside the drawing
    await page.goto('/demo/dashboard.html')
    const settings = shell(page).locator('[part="settings"]')
    await expect(shell(page).locator('.grid.small sbmlsim-panel path.curve').first()).toBeVisible()
    expect(
      Math.abs(
        (await boxOf(settings)).y +
          (await boxOf(settings)).height -
          (await contentBottom(settings)),
      ),
    ).toBeLessThan(1.5)
    // the card alone beside a drawing higher than it: as high as what it holds, centred on it
    await page.goto('/demo/figures.html')
    await shell(page).getByRole('button', { name: 'Circuit', exact: true }).click()
    await expect(shell(page).locator('.grid.small sbmlsim-panel path.curve').first()).toBeVisible()
    const card = await boxOf(settings)
    const drawn = await boxOf(shell(page).locator('.stage > .figure'))
    expect(card.height).toBeLessThan(drawn.height)
    expect(Math.abs(card.y + card.height - (await contentBottom(settings)))).toBeLessThan(1.5)
    expect(Math.abs(card.y + card.height / 2 - (drawn.y + drawn.height / 2))).toBeLessThan(2)
  })
}

/** The box of the row of the tabs and of the current tab, in px of the page. */
async function currentTab(page: Page): Promise<{ row: DOMRect; tab: DOMRect; text: string }> {
  return page.locator('sbmlsim-app').evaluate((element) => {
    const row = element.shadowRoot?.querySelector('.nav')
    const tab = element.shadowRoot?.querySelector('.tab[aria-current=page]')
    return {
      row: (row?.getBoundingClientRect() ?? new DOMRect()).toJSON() as DOMRect,
      tab: (tab?.getBoundingClientRect() ?? new DOMRect()).toJSON() as DOMRect,
      text: tab?.textContent.trim() ?? '',
    }
  })
}

test.describe('the current tab', () => {
  for (const width of [320, 360]) {
    test(`stays in view when the window narrows to ${String(width)} px after it was picked`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto('/demo/app.html')
      const app = page.locator('sbmlsim-app')
      await app.getByRole('button', { name: 'Dosing protocol', exact: true }).click()
      await page.setViewportSize({ width, height: 900 })
      await expect
        .poll(async () => {
          const { row, tab } = await currentTab(page)
          return tab.left >= row.left - 1 && tab.right <= row.right + 1
        })
        .toBe(true)
      expect((await currentTab(page)).text).toBe('Dosing protocol')
      // and when it is picked on a phone, by a click and by the keyboard
      await app.getByRole('button', { name: 'Renal impairment', exact: true }).click()
      await app.getByRole('button', { name: 'Renal impairment', exact: true }).focus()
      for (let press = 0; press < 3; press += 1) {
        await page.keyboard.press('Tab')
      }
      await page.keyboard.press('Enter')
      await expect
        .poll(async () => {
          const { row, tab } = await currentTab(page)
          return tab.left >= row.left - 1 && tab.right <= row.right + 1
        })
        .toBe(true)
    })
  }
})
