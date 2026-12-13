import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The glimepiride example of the documentation (`docs/examples/glimepiride`), which
// `scripts/stage-demo.mjs` stages next to the demo. The page is static files - the bundle of
// the app, the engine of sbmlsim-core and the kernel of pkpdutils, all of them in the page -
// so the endpoint of these tests serves it and answers nothing of it.
//
// What is tested here is what no unit test reaches: the table of the parameters (`nca.mjs`)
// against the panels of a real browser, over the event which crosses the shadow root of the
// app and the WebAssembly module which analyses the curves, and the draws of the uncertainty of
// the fit - the band of the figures and the spread of the parameters - which are runs of the
// model in the page.

/** The page of the example. */
const PAGE = '/examples/glimepiride/app.html'

/** The row of a parameter of the table, by the name in its first cell. */
function parameter(page: Page, name: string): Locator {
  return page
    .locator('#pk-parameters tbody tr')
    .filter({ has: page.getByRole('rowheader', { name, exact: true }) })
}

/** The cell of one analyte of a row. */
function cell(row: Locator, analyte: number): Locator {
  return row.locator('td.pk-value').nth(analyte)
}

/** The number of one analyte of a row, as the table shows it. */
async function value(row: Locator, analyte: number): Promise<number> {
  return Number(await cell(row, analyte).locator('.pk-point').textContent())
}

/**
 * The range a screen reader is told of a spin button, read from the accessibility tree of the
 * browser, which is what reaches it, and not from the attributes of the field.
 */
async function spinbutton(
  page: Page,
  name: string,
): Promise<{ valuemin?: number; valuemax?: number; valuenow?: number }> {
  const session = await page.context().newCDPSession(page)
  try {
    const { nodes } = (await session.send('Accessibility.getFullAXTree')) as {
      nodes: {
        role?: { value?: string }
        name?: { value?: string }
        value?: { value?: unknown }
        properties?: { name: string; value: { value?: unknown } }[]
      }[]
    }
    const node = nodes.find((one) => one.role?.value === 'spinbutton' && one.name?.value === name)
    if (node === undefined) {
      throw new Error(`no spin button '${name}' in the accessibility tree`)
    }
    // the value of the node is the value now of a range, which Chrome states apart from it
    const range: { valuemin?: number; valuemax?: number; valuenow?: number } =
      node.value?.value === undefined ? {} : { valuenow: Number(node.value.value) }
    for (const one of node.properties ?? []) {
      if (one.name === 'valuemin' || one.name === 'valuemax' || one.name === 'valuenow') {
        range[one.name] = Number(one.value.value)
      }
    }
    return range
  } finally {
    await session.detach()
  }
}

/**
 * The band of a curve as it is painted: its fill, of its alpha and its opacity, over the surface of
 * the card of its panel, its contrast against that surface and its alpha.
 */
async function bandContrast(band: Locator): Promise<{ contrast: number; alpha: number }> {
  const painted = await band.evaluate((path) => {
    /** The channels and the alpha of a computed colour, `rgb()` or `color(srgb ...)`. */
    const read = (colour: string): number[] => {
      const numbers = (colour.match(/[\d.]+/g) ?? []).map(Number)
      const [r = 0, g = 0, b = 0] = numbers
      const alpha = numbers[3] ?? 1
      return colour.startsWith('color(srgb') ? [r * 255, g * 255, b * 255, alpha] : [r, g, b, alpha]
    }
    let node: Node | null = path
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
    const style = getComputedStyle(path)
    return { fill: read(style.fill), opacity: Number(style.fillOpacity), surface }
  })
  // the alpha of the fill and its opacity, whichever of the two carries the share
  const [r = 0, g = 0, b = 0, own = 1] = painted.fill
  const alpha = own * painted.opacity
  const shaded = [r, g, b].map(
    (value, index) => value * alpha + (painted.surface[index] ?? 0) * (1 - alpha),
  )
  const luminance = (rgb: number[]): number => {
    const [lr = 0, lg = 0, lb = 0] = rgb.map((value) => {
      const share = value / 255
      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
  }
  const [shade, ground] = [luminance(shaded), luminance(painted.surface)]
  return { contrast: (Math.max(shade, ground) + 0.05) / (Math.min(shade, ground) + 0.05), alpha }
}

test.describe('the glimepiride example', () => {
  test('analyses the curves it draws, in the page', async ({ page }) => {
    await page.goto(PAGE)
    const cmax = parameter(page, 'Cmax')
    // the first scan of the app fills the three columns of the table
    await expect(cell(cmax, 2).locator('.pk-point')).not.toHaveText('…', { timeout: 30_000 })

    // the peak of a 4 mg dose of the model, the one its figure draws, and the metabolites
    // under it; a row of the second block says what the terminal regression stood on
    expect(await value(cmax, 0)).toBeCloseTo(0.551, 2)
    expect(await value(cmax, 1)).toBeCloseTo(0.0707, 3)
    expect(await value(cmax, 2)).toBeCloseTo(0.041, 3)
    expect(await value(parameter(page, 'tmax'), 0)).toBeCloseTo(2.1, 1)
    await expect(parameter(page, 'terminal window').locator('td.pk-value').first()).toContainText(
      '50.0',
    )
    await expect(page.locator('#pk-parameters .pk-note')).toContainText('4.00 mg glimepiride')

    // the dose of the app is the knob its run grids over: moving it draws another curve out of
    // the grid and simulates nothing, and the table follows it all the same. The model is
    // linear in the dose, so half again the dose is half again the peak
    // the draws of the page are runs of their own and the only ones a movement may cost
    const simulations: (number | undefined)[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('/simulate')) {
        simulations.push((request.postDataJSON() as { draws?: number }).draws)
      }
    })
    const before = await value(cmax, 0)
    await page.locator('sbmlsim-app').evaluate((app) => {
      const knob = app.shadowRoot?.querySelector<HTMLInputElement>('#knob-dose')
      if (knob === null || knob === undefined) {
        throw new Error('the app draws no dose knob')
      }
      knob.value = '6'
      knob.dispatchEvent(new Event('input', { bubbles: true }))
      knob.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect(page.locator('#pk-parameters .pk-note')).toContainText('6.00 mg glimepiride')
    expect(await value(cmax, 0)).toBeCloseTo(1.5 * before, 2)
    // no panel ran anything: every simulation of the movement is a request of the draws of the
    // page, which the grid of a panel does not carry
    expect(simulations.filter((draws) => draws === undefined)).toEqual([])
  })

  test('shades the draws of the fit and states their spread', async ({ page }) => {
    await page.goto(PAGE)
    const cmax = parameter(page, 'Cmax')
    await expect(cell(cmax, 2).locator('.pk-point')).not.toHaveText('…', { timeout: 30_000 })

    // the draws are one number and its one control is the field of the settings card of the app:
    // the table has none of its own and follows the draws the panels ran with
    await expect(page.locator('#pk-draws')).toHaveCount(0)
    const draws = page.locator('sbmlsim-app input.draws')
    await expect(draws).toBeVisible()
    await expect(draws).toHaveValue('16')
    // a number of four digits fits the field beside its spin buttons: the client width of a
    // number input already leaves the spin buttons out, and the room is at least that text
    const room = await draws.evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input)
      const probe = document.createElement('span')
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${style.font}`
      probe.textContent = '1000'
      document.body.append(probe)
      const text = probe.getBoundingClientRect().width
      probe.remove()
      const inner =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      return { text, inner }
    })
    expect(room.inner).toBeGreaterThanOrEqual(room.text)
    // a screen reader is told the range of the field and where it stands in it: from no draw to
    // the 64 draws the sample of the bundle of the example holds (`max_draws` of its panels),
    // and not a range of 0 to 0
    await expect(draws).toHaveAttribute('max', '64')
    expect(await spinbutton(page, 'draws')).toEqual({ valuemin: 0, valuemax: 64, valuenow: 16 })

    // every figure of the app shades the band of those draws under its curve
    await expect(page.locator('sbmlsim-app .curve-band').first()).toBeAttached({
      timeout: 60_000,
    })
    expect(await page.locator('sbmlsim-app .curve-band').count()).toBeGreaterThanOrEqual(4)

    // and every cell of the table carries the spread of the draws and their box
    const peak = cell(cmax, 0)
    await expect(peak.locator('.pk-spread')).toContainText('±', { timeout: 60_000 })
    await expect(peak.locator('svg.pk-box rect')).toHaveCount(4)
    await expect(peak).toHaveAttribute('title', /16 draws: median/)
    // and the coefficient of variation of the draws, the standard deviation over their mean
    await expect(peak.locator('.pk-cv')).toContainText(/^CV \d/)
    // the metabolites come after it, each in a round trip of its own, and get theirs as well
    for (const column of [1, 2]) {
      const later = cell(cmax, column)
      await expect(later.locator('.pk-spread')).toContainText('±', { timeout: 60_000 })
      await expect(later.locator('.pk-cv')).toContainText(/^CV \d/)
      await expect(later.locator('svg.pk-box rect')).toHaveCount(4)
    }
    const note = page.locator('#pk-parameters .pk-note')
    await expect(note).toContainText('standard deviation of 16 draws')
    await expect(note).toContainText('90.0 % band')
    // the spread of a peak of this fit is a few percent of it and never zero
    const spread = Number((await peak.locator('.pk-spread').textContent())?.replace('± ', ''))
    expect(spread).toBeGreaterThan(0)
    expect(spread).toBeLessThan(await value(cmax, 0))

    // a reader who asks for more draws gets them, and for none gets no band at all
    await draws.fill('32')
    await draws.dispatchEvent('change')
    await expect(note).toContainText('standard deviation of 32 draws', { timeout: 60_000 })
    await draws.fill('0')
    await draws.dispatchEvent('change')
    await expect(note).toContainText('set the draws in the settings above the panels', {
      timeout: 60_000,
    })
    await expect(peak.locator('.pk-spread')).toHaveCount(0)
    await expect(page.locator('sbmlsim-app .curve-band')).toHaveCount(0, { timeout: 60_000 })
  })

  test('shades the band of the draws as clearly in the dark scheme as in the light one', async ({
    page,
  }) => {
    // the page follows the scheme of the system of the reader (`color-scheme: light dark`), so
    // one band is read in either scheme without a reload
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(PAGE)
    const band = page.locator('sbmlsim-app .curve-band').first()
    await expect(band).toBeAttached({ timeout: 60_000 })
    const light = await bandContrast(band)
    // the light scheme is as it was: 18 % of the colour of the curve
    expect(light.alpha).toBeCloseTo(0.18, 2)
    await page.emulateMedia({ colorScheme: 'dark' })
    const dark = await bandContrast(band)
    // 18 % of the light colour of the dark ramp on the dark surface was 1.2:1, against 1.47:1 of
    // its light counterpart on white, and barely visible
    expect(dark.contrast).toBeGreaterThanOrEqual(light.contrast)
  })
  test('fits the table in its card on a desktop and scrolls it inside the card on a phone', async ({
    page,
  }) => {
    const widths = (): Promise<{
      card: number
      cardScroll: number
      view: number
      table: number
      page: number
    }> =>
      page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('#pk-parameters')
        const view = card?.querySelector<HTMLElement>('.pk-scroll')
        if (card === null || view === null || view === undefined) {
          throw new Error('the page has no table of the parameters')
        }
        return {
          card: card.clientWidth,
          cardScroll: card.scrollWidth,
          view: view.clientWidth,
          table: view.scrollWidth,
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(PAGE)
    const cmax = parameter(page, 'Cmax')
    await expect(cell(cmax, 2).locator('.pk-point')).not.toHaveText('…', { timeout: 30_000 })
    // the table is written again once the draws of the position arrive, which replaces every row:
    // measured before, a row of the first table can be gone between two reads of it
    await expect(cell(cmax, 2).locator('.pk-spread')).toContainText('±', { timeout: 60_000 })
    // every column of the three analytes in view, nothing to scroll
    const wide = await widths()
    expect(wide.table).toBeLessThanOrEqual(wide.view)
    expect(wide.cardScroll).toBeLessThanOrEqual(wide.card)

    // a phone scrolls the table and neither the card nor the page, and keeps the name of a
    // parameter in view while the numbers scroll under it
    await page.setViewportSize({ width: 390, height: 844 })
    const narrow = await widths()
    expect(narrow.table).toBeGreaterThan(narrow.view)
    expect(narrow.cardScroll).toBeLessThanOrEqual(narrow.card)
    expect(narrow.page).toBe(0)
    const name = page.locator('#pk-parameters tbody th[scope="row"]').first()
    const before = await name.boundingBox()
    await page.locator('#pk-parameters .pk-scroll').evaluate((view) => {
      view.scrollLeft = 200
    })
    expect((await name.boundingBox())?.x).toBe(before?.x)
  })

  test('takes the table away while the app shows its information', async ({ page }) => {
    await page.goto(PAGE)
    const cmax = parameter(page, 'Cmax')
    await expect(cell(cmax, 2).locator('.pk-point')).not.toHaveText('…', { timeout: 30_000 })
    const table = page.locator('#pk-parameters')
    await expect(table).toBeVisible()

    // the table is of the plasma curves above it, which the information view does not show
    await page.locator('sbmlsim-app [part="information-tab"]').click()
    await expect(table).toBeHidden()

    // and it comes back with the next page the reader opens
    await page.locator('sbmlsim-app button.tab:not(.information-tab)').first().click()
    await expect(table).toBeVisible()
    await expect(cell(cmax, 2).locator('.pk-point')).not.toHaveText('…')
  })
})
