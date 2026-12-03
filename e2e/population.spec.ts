import { expect, test } from '@playwright/test'
import type { Locator, Page, Route } from '@playwright/test'

// The population panel of the toy clearance of a dye of sbmlsim (`examples/panels/population.py`)
// as a reader sees it, on both hosts: the service of the checkout of sbmlsim
// (`demo/population.html`) and the bundle the service exported, answered inside the page by the
// endpoint of sbmlsim-core in Web Workers (`demo/population-local.html`, the bundle staged by
// `scripts/stage-demo.mjs`). The runs reach the service or the engine as they are; the states a
// reader sees while runs are on their way, and the refusals of the endpoint as the element shows
// them, are `e2e/population-element.spec.ts`. The last tests drive the service itself where only
// it can show a behaviour: the runs of a state left behind are aborted, a value of the scan the
// service refuses is marked, and the element never sends more runs at once than the service
// admits of one model.

/** The hosts of the population: the service, and the bundle answered inside the page. */
const HOSTS = [
  { name: 'service', page: '/demo/population.html' },
  { name: 'bundle', page: '/demo/population-local.html' },
] as const
/** The page of the population on the service. */
const SERVICE = '/demo/population.html'
/** The route of the declaration of the population, with or without a variant. */
const DECLARATION = /\/api\/models\/population\/populations\/risk(\?.*)?$/
/** The route of a run of the population. */
const SIMULATE = '**/api/models/population/populations/risk/simulate'
/** The widths the population is shown at: a phone, a tablet and a desktop. */
const WIDTHS = [390, 768, 1440]
/** The box plots of the population, by the id of their scalar. */
const BOXES = ['R15', 'p']
/** The patients of the population, which every value of the scan runs. */
const PATIENTS = 16
/**
 * The colours of the tokens of `theme.css` a population is drawn in (`LIGHT_COLORS` and
 * `DARK_COLORS` of `src/population.ts`), the surface it is drawn on (`--_bg`, the drawing itself
 * transparent) and the background of the page of the demo, per scheme.
 */
const COLORS = {
  light: {
    box: '#3b5bdb',
    histogram: '#5b6472',
    surface: 'rgb(255, 255, 255)',
    page: 'rgb(255, 255, 255)',
  },
  dark: {
    box: '#748ffc',
    histogram: '#9aa4b2',
    surface: 'rgb(20, 23, 28)',
    page: 'rgb(13, 17, 23)',
  },
} as const

/** The element of the population. */
function population(page: Page): Locator {
  return page.locator('sbmlsim-population')
}

/** The text of the progress line. */
async function progress(page: Page): Promise<string> {
  return (await population(page).locator('[part=progress]').textContent()) ?? ''
}

/** The hash of the run the foot of the element names, `''` before a run. */
async function runHash(page: Page): Promise<string> {
  const foot = (await population(page).locator('[part=foot]').textContent()) ?? ''
  return /run ([0-9a-f]+)/.exec(foot)?.[1] ?? ''
}

/** The marks of the boxes of a box plot, as they are drawn. */
async function boxes(page: Page, scalar: string): Promise<string> {
  return population(page).locator(`[data-element="box-${scalar}-boxes"]`).innerHTML()
}

/** The bins of the histogram of a draw, as they are drawn. */
async function bins(page: Page, draw: string): Promise<string> {
  return population(page).locator(`[data-element="histogram-${draw}-bins"]`).innerHTML()
}

/** The tick labels of the axis of the values of the histogram of a draw. */
async function binTicks(page: Page, draw: string): Promise<string[]> {
  return population(page)
    .locator(`[data-plot="histogram-${draw}"] [data-axis="x"] .charton-tick-label text`)
    .allTextContents()
}

/**
 * The text Chrome logs for a response of the status 503: the service admits eight requests of one
 * model at once and sheds more with a 503 and a `Retry-After`, which the client sends again
 * (`src/client.ts`), so a shed request is no error of the page; the tests of the service run at
 * once, and their runs exceed the bound now and then.
 */
const SHED = 'the server responded with a status of 503 (Service Unavailable)'

/** The errors of the console of a page and its uncaught exceptions, from now on. */
function consoleErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes(SHED)) {
      errors.push(message.text())
    }
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

/** The first opaque background behind an element, of it or of an ancestor, across shadow roots. */
async function surface(element: Locator): Promise<string> {
  return element.evaluate((one) => {
    for (let at: Element | null = one; at !== null;) {
      const background = getComputedStyle(at).backgroundColor
      if (!/rgba\(.*, 0\)$/.test(background) && background !== 'transparent') {
        return background
      }
      const root = at.getRootNode()
      at = at.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }
    return ''
  })
}

/** Wait until every value of the scan of the population has its answer. */
async function done(page: Page, values = 3): Promise<void> {
  await expect
    .poll(() => progress(page), { timeout: 60_000 })
    .toMatch(new RegExp(`^${String(values)} of ${String(values)} values`))
}

/** Move a range knob to its upper bound with the keyboard, as a reader does. */
async function toUpperBound(page: Page, knob: string): Promise<void> {
  await population(page).locator(`#knob-${knob}`).focus()
  await page.keyboard.press('End')
}

/** Serve the declaration of the population with other values of its scan. */
async function scanOf(page: Page, values: number[]): Promise<void> {
  await page.route(DECLARATION, async (route) => {
    const response = await route.fetch()
    const declaration = (await response.json()) as { scan: { values: number[] } }
    declaration.scan.values = values
    await route.fulfill({ response, json: declaration })
  })
}

for (const host of HOSTS) {
  test.describe(`on the ${host.name}`, () => {
    test('draws three boxes per box plot and ends at 3 of 3 values', async ({ page }) => {
      const errors = consoleErrors(page)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(host.page)
      await done(page)
      expect(await progress(page)).toBe(`3 of 3 values 0 of ${String(3 * PATIENTS)} runs failed`)
      for (const scalar of BOXES) {
        // a box is its filled body and its outline: three outlines, one per value of the scan
        await expect(
          population(page).locator(
            `[data-element="box-${scalar}-boxes"] .charton-mark-polygon path[stroke]`,
          ),
        ).toHaveCount(3)
      }
      for (const draw of ['FUPTAKE', 'LIVVOLKG', 'LIVBFKG']) {
        await expect(
          population(page).locator(`[data-element="histogram-${draw}-bins"] path`),
        ).not.toHaveCount(0)
      }
      expect(errors).toEqual([])
    })

    test('moving body weight keeps the population, moving age draws other boxes', async ({
      page,
    }) => {
      const errors = consoleErrors(page)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(host.page)
      await done(page)
      const uptake = { bins: await bins(page, 'FUPTAKE'), ticks: await binTicks(page, 'FUPTAKE') }
      const first = {
        run: await runHash(page),
        R15: await boxes(page, 'R15'),
        p: await boxes(page, 'p'),
      }
      expect(first.run).not.toBe('')
      // body weight: a new run of the same patients, whose drawn uptake does not depend on it
      await toUpperBound(page, 'bw')
      await expect.poll(() => runHash(page)).not.toBe(first.run)
      await done(page)
      expect(await bins(page, 'FUPTAKE')).toBe(uptake.bins)
      expect(await binTicks(page, 'FUPTAKE')).toEqual(uptake.ticks)
      // and the same boxes: every volume and flow of the toy scales with body weight, so the
      // retention and the risk do not depend on it
      expect(await boxes(page, 'R15')).toBe(first.R15)
      expect(await boxes(page, 'p')).toBe(first.p)
      // age: the patients of another table of the liver, so other boxes, and the same uptake
      const second = await runHash(page)
      await toUpperBound(page, 'age')
      await expect.poll(() => runHash(page)).not.toBe(second)
      await done(page)
      expect(await boxes(page, 'R15')).not.toBe(first.R15)
      expect(await boxes(page, 'p')).not.toBe(first.p)
      expect(await bins(page, 'FUPTAKE')).toBe(uptake.bins)
      expect(await binTicks(page, 'FUPTAKE')).toEqual(uptake.ticks)
      expect(errors).toEqual([])
    })

    test('a measured liver volume instead of an unknown one moves the LIVVOLKG histogram', async ({
      page,
    }) => {
      const errors = consoleErrors(page)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(host.page)
      await done(page)
      const element = population(page)
      const unknown = element.locator('#knob-liver_volume-unknown')
      await expect(unknown).toBeChecked()
      await expect(element.locator('#knob-liver_volume')).toBeDisabled()
      const drawn = await binTicks(page, 'LIVVOLKG')
      // the switch off: the volume at its default, 1500 ml of 75 kg, measured within 5 %
      await unknown.click()
      await expect(unknown).not.toBeChecked()
      await expect.poll(() => binTicks(page, 'LIVVOLKG')).not.toEqual(drawn)
      await done(page)
      const measured = await binTicks(page, 'LIVVOLKG')
      // the draws of the patients of the population about 20 ml/kg within 5 %, narrower than the
      // draws of the table of the liver without a measurement, 15 to 23 ml/kg
      expect(drawn).toEqual(['15', '16', '17', '18', '19', '20', '21', '22', '23'])
      expect(measured).toEqual(['19', '19.5', '20', '20.5', '21', '21.5', '22'])
      // a value: 3000 ml of 75 kg, 40 ml/kg within 5 %
      await toUpperBound(page, 'liver_volume')
      await expect.poll(() => binTicks(page, 'LIVVOLKG')).not.toEqual(measured)
      await done(page)
      const ticks = (await binTicks(page, 'LIVVOLKG')).map(Number)
      expect(ticks).toEqual([38, 39, 40, 41, 42, 43, 44])
      expect(errors).toEqual([])
    })

    test('at 390 x 844 has no horizontal scroll and one readable plot per row', async ({
      page,
    }) => {
      const errors = consoleErrors(page)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(host.page)
      await done(page)
      const width = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ])
      expect(width[0]).toBeLessThanOrEqual(width[1] ?? 0)
      // every plot takes a row of its own, at one place
      const plots = await population(page)
        .locator('.drawn svg [data-plot]')
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect))
      expect(plots.length).toBe(5)
      for (const [k, plot] of plots.entries()) {
        expect(plot.left).toBeCloseTo(plots[0]?.left ?? 0, 0)
        if (k > 0) {
          expect(plot.top).toBeGreaterThanOrEqual(plots[k - 1]?.bottom ?? 0)
        }
      }
      // every text of the drawing, the tick labels and the titles of the axes, inside the box of
      // the drawing, the outermost svg, which clips it, on all four sides, and between the
      // viewports of the plots above and below it, so it reaches into no other plot; a plot does
      // not clip (`overflow: visible`), and the renderer lays a text out by the box of its font, so
      // the top tick label reaches 6.5 px above the viewport of its plot and a rotated title of the
      // value axis 2.7 px left of it, inside the drawing; and inside the screen, at a size which
      // reads on a phone
      const texts = await population(page)
        .locator('.drawn svg text')
        .evaluateAll((all) => {
          interface Box {
            left: number
            right: number
            top: number
            bottom: number
          }
          const rect = (box: Box): Box => ({
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
          })
          // the viewport of a plot on screen, its corners mapped by the matrix of the plot
          const viewport = (plot: SVGSVGElement): Box | null => {
            const matrix = plot.getScreenCTM()
            return matrix === null
              ? null
              : {
                  left: matrix.e,
                  top: matrix.f,
                  right: matrix.e + matrix.a * plot.width.baseVal.value,
                  bottom: matrix.f + matrix.d * plot.height.baseVal.value,
                }
          }
          return all
            .filter((one) => one.textContent.trim() !== '')
            .map((one) => {
              const plot = one.closest<SVGSVGElement>('svg[data-plot]')
              // the outermost svg, whose box clips the drawing
              let root = (one as SVGTextElement).ownerSVGElement
              while (root?.ownerSVGElement) {
                root = root.ownerSVGElement
              }
              const plots =
                root === null ? [] : [...root.querySelectorAll<SVGSVGElement>('svg[data-plot]')]
              const k = plot === null ? -1 : plots.indexOf(plot)
              const above = k > 0 ? plots[k - 1] : undefined
              const below = k >= 0 ? plots[k + 1] : undefined
              const own = plot === null ? null : viewport(plot)
              const drawing = root === null ? null : rect(root.getBoundingClientRect())
              return {
                text: one.textContent,
                box: rect(one.getBoundingClientRect()),
                drawing,
                // the room of the text: across the drawing, from the bottom of the plot above
                // (the top of the drawing for the first) to the top of the plot below
                room:
                  own === null || drawing === null
                    ? null
                    : {
                        left: drawing.left,
                        right: drawing.right,
                        top: above === undefined ? drawing.top : (viewport(above)?.bottom ?? NaN),
                        bottom:
                          below === undefined ? drawing.bottom : (viewport(below)?.top ?? NaN),
                      },
                size: parseFloat(getComputedStyle(one).fontSize),
              }
            })
        })
      expect(texts.length).toBeGreaterThan(20)
      const screen = { left: 0, right: 390, top: -Infinity, bottom: Infinity }
      for (const { text, box, room, drawing, size } of texts) {
        expect(room, text).not.toBeNull()
        expect(drawing, text).not.toBeNull()
        for (const outer of [room, drawing, screen]) {
          expect(box.left, text).toBeGreaterThanOrEqual((outer?.left ?? Infinity) - 0.5)
          expect(box.right, text).toBeLessThanOrEqual((outer?.right ?? -Infinity) + 0.5)
          expect(box.top, text).toBeGreaterThanOrEqual((outer?.top ?? Infinity) - 0.5)
          expect(box.bottom, text).toBeLessThanOrEqual((outer?.bottom ?? -Infinity) + 0.5)
        }
        expect(size, text).toBeGreaterThanOrEqual(11)
      }
      // the knobs inside the screen as well
      for (const box of await population(page)
        .locator('input[type=range]')
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect))) {
        expect(box.left).toBeGreaterThanOrEqual(0)
        expect(box.right).toBeLessThanOrEqual(390)
      }
      expect(errors).toEqual([])
    })

    for (const width of WIDTHS) {
      for (const scheme of ['light', 'dark'] as const) {
        test(`is drawn in the tokens of the ${scheme} scheme at ${String(width)} px`, async ({
          page,
        }, info) => {
          const errors = consoleErrors(page)
          await page.emulateMedia({ colorScheme: scheme })
          await page.setViewportSize({ width, height: 900 })
          await page.goto(host.page)
          await done(page)
          const colors = COLORS[scheme]
          const element = population(page)
          for (const scalar of BOXES) {
            for (const stroke of await element
              .locator(`[data-element="box-${scalar}-boxes"] .charton-mark-polygon path[stroke]`)
              .evaluateAll((all) => all.map((one) => one.getAttribute('stroke')))) {
              expect(stroke).toBe(colors.box)
            }
          }
          expect(
            await element
              .locator('[data-element="histogram-FUPTAKE-bins"] path')
              .first()
              .getAttribute('fill'),
          ).toBe(colors.histogram)
          // the drawing is transparent on the surface of the element, on the background of the page
          expect(await surface(element.locator('.drawn svg').first())).toBe(colors.surface)
          expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
            colors.page,
          )
          const path = info.outputPath(`population-${host.name}-${String(width)}-${scheme}.png`)
          await page.screenshot({ path, fullPage: true })
          await info.attach(`${host.name} ${String(width)} ${scheme}`, {
            path,
            contentType: 'image/png',
          })
          expect(errors).toEqual([])
        })
      }
    }
  })
}

/** The route of the bundle of the population the page answers itself from. */
const BUNDLE = '**/population/bundle.json'
/** The page of the population answered inside the page from its bundle. */
const LOCAL = '/demo/population-local.html'

/** The declaration of the population panel and the recipe of its runs, as a bundle has them. */
interface BundledPopulation {
  declaration: {
    axes: { id: string; label: string; unit: string | null }[]
    scan: { values: number[] }
  }
  run: { scan: { values: number[] } }
}

/**
 * Serve the bundle of the population with its declaration and the recipe of its runs changed, of
 * the empty key and of the key of the model alike, so the endpoint inside the page runs what the
 * element is told.
 */
async function bundleWith(page: Page, edit: (one: BundledPopulation) => void): Promise<void> {
  await page.route(BUNDLE, async (route) => {
    const response = await route.fetch()
    const bundle = (await response.json()) as {
      answers: Record<string, { populations?: Record<string, BundledPopulation> }>
    }
    for (const answers of Object.values(bundle.answers)) {
      const risk = answers.populations?.risk
      if (risk !== undefined) {
        edit(risk)
      }
    }
    await route.fulfill({ response, json: bundle })
  })
}

/** Name the optional knob of the population, the liver volume, otherwise. */
function relabelled(label: string, unit: string): (one: BundledPopulation) => void {
  return (one) => {
    const knob = one.declaration.axes.find((axis) => axis.id === 'liver_volume')
    if (knob === undefined) {
      throw new Error('the population has no knob liver_volume')
    }
    knob.label = label
    knob.unit = unit
  }
}

/** How the label of an optional knob is laid out on the line of its switch. */
async function headOf(
  page: Page,
  knob: string,
): Promise<{ cut: boolean; asks: number; row: number; columns: number; title: string | null }> {
  const label = population(page).locator(`label.knob-label[for="knob-${knob}"]`)
  await label.hover()
  return label.evaluate((one) => {
    const head = one.parentElement
    const row = head?.closest('.control-row')
    if (head === null || row === null || row === undefined) {
      throw new Error('the label is on no line of a row')
    }
    const style = getComputedStyle(head)
    const gap = Number.parseFloat(style.columnGap)
    const unknown = head.querySelector('.knob-unknown')?.getBoundingClientRect().width ?? 0
    // the width the line asks for: the whole label, the gap and the switch
    const range = document.createRange()
    range.selectNodeContents(one)
    const asks = range.getBoundingClientRect().width + gap + unknown
    const columns = getComputedStyle(row).gridTemplateColumns.split(' ').length
    return {
      cut: one.scrollWidth > one.clientWidth,
      asks,
      row: row.getBoundingClientRect().width,
      columns,
      title: one.getAttribute('title'),
    }
  })
}

test.describe('the controls and the axis of the scan of a population', () => {
  // at 820 px the row has room the columns of equal width would not give the label, at 1440 px
  // as well on the line of every knob
  for (const width of [820, 1440]) {
    test(`shows the whole label of an optional knob where the row has room for it, at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await bundleWith(page, relabelled('hepatic blood flow', 'ml/min'))
      await page.goto(LOCAL)
      await done(page)
      const head = await headOf(page, 'liver_volume')
      expect(head.cut).toBe(false)
      expect(head.title).toBeNull()
      if (width === 820) {
        // the row has the room, but columns of equal width would not give it to the label: four
        // columns of the three knobs and the Reset, 16 px apart, of at least 160 px each
        expect(head.columns).toBe(4)
        expect(head.asks).toBeGreaterThan((head.row - 3 * 16) / 4)
        expect(head.asks + 3 * 160 + 3 * 16).toBeLessThanOrEqual(head.row)
      }
    })
  }

  test('cuts the label of an optional knob only where the row has no room, and titles it with its text', async ({
    page,
  }) => {
    // a phone, whose row of two columns of at least 160 px has no room for the label and the
    // switch in a column
    await page.setViewportSize({ width: 390, height: 844 })
    const label = 'hepatic blood flow of the patient before the resection of the liver'
    await bundleWith(page, relabelled(label, 'ml/min'))
    await page.goto(LOCAL)
    await done(page)
    const head = await headOf(page, 'liver_volume')
    expect(head.cut).toBe(true)
    expect(head.asks).toBeGreaterThan(head.row - 16 - 160)
    expect(head.title).toBe(`${label} [ml/min]`)
  })

  for (const scheme of ['light', 'dark'] as const) {
    test(`labels every box of a scan of nine values at 390 px, in the ${scheme} scheme`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const values = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
      await bundleWith(page, (one) => {
        one.declaration.scan.values = values
        one.run.scan.values = values
      })
      await page.goto(`${LOCAL}?theme=${scheme}`)
      await done(page, values.length)
      for (const box of BOXES) {
        const ticks = population(page).locator(
          `[data-plot="box-${box}"] [data-axis="x"] .charton-tick-label text`,
        )
        await expect(ticks).toHaveText(values.map(String))
        // and no label covers another: each ends before the next begins
        const boxes = await ticks.evaluateAll((all) =>
          all.map((one) => {
            const rect = one.getBoundingClientRect()
            return { left: rect.left, right: rect.right }
          }),
        )
        for (const [k, one] of boxes.entries()) {
          if (k > 0) {
            expect(one.left).toBeGreaterThan(boxes[k - 1]?.right ?? 0)
          }
        }
      }
    })
  }
})

test('the bundle draws the boxes and histograms the service draws', async ({ browser }) => {
  const drawn: string[][] = []
  for (const host of HOSTS) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(host.page)
    await done(page)
    drawn.push(
      await population(page)
        .locator('[data-element]')
        .evaluateAll((all) =>
          all.map((one) => `${one.getAttribute('data-element') ?? ''} ${one.innerHTML}`),
        ),
    )
    await page.close()
  }
  expect(drawn[0]?.length).toBe(5)
  expect(drawn[1]).toEqual(drawn[0])
})

test.describe('on the service itself', () => {
  test('a knob moved while runs are on their way aborts them and never draws a stale box', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // the boxes of the next state, as a reader who waits for every answer sees them
    await page.goto(SERVICE)
    await done(page)
    const first = await boxes(page, 'R15')
    await toUpperBound(page, 'age')
    await expect.poll(() => boxes(page, 'R15')).not.toBe(first)
    await done(page)
    const next = { R15: await boxes(page, 'R15'), p: await boxes(page, 'p') }

    // again, with every run held back at the route until it is let through
    const held: { age: number; route: Route }[] = []
    await page.route(SIMULATE, (route) => {
      const { values } = route.request().postDataJSON() as { values: { age: number } }
      held.push({ age: values.age, route })
    })
    const aborted: number[] = []
    page.on('requestfailed', (request) => {
      if (request.url().endsWith('/simulate')) {
        aborted.push((request.postDataJSON() as { values: { age: number } }).values.age)
      }
    })
    await page.reload()
    await expect.poll(() => held.length).toBe(3)
    await toUpperBound(page, 'age')
    await expect.poll(() => held.length).toBe(6)
    // the runs of the state before are aborted, and the frame of the next state has no box
    await expect.poll(() => aborted.sort()).toEqual([50, 50, 50])
    for (const scalar of BOXES) {
      await expect(population(page).locator(`[data-element="box-${scalar}-boxes"]`)).toHaveCount(0)
    }
    expect(await progress(page)).toContain('0 of 3 values')
    // the answers of the next state draw its boxes, the ones of a reader who waited
    for (const one of held.filter((run) => run.age === 84)) {
      await one.route.continue()
    }
    await done(page)
    expect(await boxes(page, 'R15')).toBe(next.R15)
    expect(await boxes(page, 'p')).toBe(next.p)
  })

  test('a value of the scan the service refuses is marked and the failed runs are counted', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // a declaration with a value the service does not declare, which it refuses with a 422
    await scanOf(page, [0.1, 0.5, 0.7, 0.9])
    await page.goto(SERVICE)
    await expect
      .poll(() => progress(page), { timeout: 60_000 })
      .toBe(`3 of 4 values 1 value refused 0 of ${String(3 * PATIENTS)} runs failed`)
    await expect(population(page).locator('[part=foot] .error')).toContainText(
      "resection 0.7: The simulation endpoint refused the request: The value 0.7 of the scan of the knob 'resection'",
    )
    // the slot of the refused value is marked in both box plots, the others have their boxes
    const marks = population(page).locator('[data-element^="box-"][data-element$="-failed-2"]')
    await expect(marks).toHaveCount(2)
    await expect(marks.first()).toContainText('refused')
    for (const scalar of BOXES) {
      await expect(
        population(page).locator(
          `[data-element="box-${scalar}-boxes"] .charton-mark-polygon path[stroke]`,
        ),
      ).toHaveCount(3)
    }
  })

  test('sends at most four runs at once, so it never trips the bound of the service', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // sixteen values of the scan, the most a population declares, of which the service declares
    // three and refuses the others; every run answered by the service and held a moment after,
    // so the runs which the element sends at once overlap at the route
    const values = [
      0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9,
    ]
    await scanOf(page, values)
    let flight = 0
    let most = 0
    const statuses: number[] = []
    await page.route(SIMULATE, async (route) => {
      flight += 1
      most = Math.max(most, flight)
      try {
        const response = await route.fetch()
        statuses.push(response.status())
        await new Promise((resolve) => setTimeout(resolve, 150))
        await route.fulfill({ response })
      } finally {
        flight -= 1
      }
    })
    await page.goto(SERVICE)
    await expect
      .poll(() => progress(page), { timeout: 60_000 })
      .toBe(`3 of 16 values 13 values refused 0 of ${String(3 * PATIENTS)} runs failed`)
    expect(statuses.length).toBe(16)
    expect(statuses.filter((status) => status === 200).length).toBe(3)
    expect(statuses.filter((status) => status === 422).length).toBe(13)
    expect(most).toBe(4)
  })
})
