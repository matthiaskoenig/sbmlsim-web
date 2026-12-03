import { expect, test } from '@playwright/test'
import type { Locator, Page, Route } from '@playwright/test'

// The population panel of the toy clearance of a dye of sbmlsim (`examples/panels/population.py`)
// on its own and in the app of its model (`demo/population.html`), served by the endpoint and drawn
// by the renderer of sbmlsim-core with its summaries. The runs of the values of the scan are held
// back and refused at the route of the page (`page.route`), so every state is seen as a reader
// sees it: idle before any answer, running with some answered, done, and the next state of a knob.

/** The page of the population. */
const PAGE = '/demo/population.html'
/** The route of a run of the population. */
const SIMULATE = '**/api/models/population/populations/risk/simulate'
/** The values of the scan of the population. */
const VALUES = [0.1, 0.5, 0.9]
/** The widths the element is checked at: a phone, a tablet and a desktop. */
const WIDTHS = [390, 768, 1440]

/** The runs a page holds back, by the value of the scan. */
interface Gate {
  /** The routes held back. */
  held: { scan: number; route: Route }[]
  /** The values of the scan whose runs are held back. */
  holding: Set<number>
  /** The values of the scan whose runs are refused, with the reason. */
  refusing: Map<number, string>
  /** Changes the scalars of every answer, none for the answers as they are. */
  scaling: ((value: number) => number) | null
}

/** Put a gate in front of the runs of a page. */
async function gate(page: Page): Promise<Gate> {
  const one: Gate = { held: [], holding: new Set(), refusing: new Map(), scaling: null }
  await page.route(SIMULATE, async (route) => {
    const { scan } = route.request().postDataJSON() as { scan: number }
    if (one.holding.has(scan)) {
      one.held.push({ scan, route })
    } else {
      await answer(one, scan, route)
    }
  })
  return one
}

/** Answer a run: refused where the gate refuses its value, else by the endpoint. */
async function answer(one: Gate, scan: number, route: Route): Promise<void> {
  const reason = one.refusing.get(scan)
  if (reason !== undefined) {
    await route.fulfill({ status: 422, json: { detail: reason } })
  } else if (one.scaling !== null) {
    // the answer of the endpoint with the scalar `R15` scaled, e.g. into labels of six characters
    const response = await route.fetch()
    if (!response.ok()) {
      // a busy service: the answer as it is, which the client sends again
      await route.fulfill({ response })
      return
    }
    const body = (await response.json()) as { scalars: Record<string, (number | null)[]> }
    const scale = one.scaling
    body.scalars.R15 = (body.scalars.R15 ?? []).map((value) =>
      value === null ? null : scale(value),
    )
    await route.fulfill({ response, json: body })
  } else {
    await route.continue()
  }
}

/** Let the runs of some values of the scan through, and stop holding them. */
async function release(one: Gate, values: number[]): Promise<void> {
  for (const value of values) {
    one.holding.delete(value)
  }
  const going = one.held.filter((held) => values.includes(held.scan))
  one.held = one.held.filter((held) => !values.includes(held.scan))
  for (const held of going) {
    // a run of a state which was left is stopped by the page, and answered into nothing
    await answer(one, held.scan, held.route).catch(() => undefined)
  }
}

/** The element of the population. */
function population(page: Page): Locator {
  return page.locator('sbmlsim-population')
}

/** The text of the progress line. */
async function progress(page: Page): Promise<string> {
  return (await population(page).locator('[part=progress]').textContent()) ?? ''
}

/** The height of the element and the place of every axis line of its figure on screen. */
async function layout(page: Page): Promise<{ height: number; axes: string[] }> {
  const height = (await population(page).boundingBox())?.height ?? 0
  const axes = await population(page)
    .locator('.drawn svg [data-axis] .charton-axis-line path')
    .evaluateAll((paths) =>
      paths.map((path) => {
        const box = path.getBoundingClientRect()
        return [box.left, box.top, box.width, box.height].map((one) => one.toFixed(1)).join(' ')
      }),
    )
  return { height, axes }
}

/**
 * The contrast of the text of an element on the surface it is drawn on, as WCAG computes it: the
 * colour of the text and the first opaque background of it or of an ancestor, across shadow roots.
 */
async function contrast(element: Locator): Promise<number> {
  return element.evaluate((one) => {
    const rgb = (text: string): number[] => (text.match(/[\d.]+/g) ?? []).map(Number)
    const luminance = ([r = 0, g = 0, b = 0]: number[]): number => {
      const channel = (value: number): number => {
        const c = value / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const text = getComputedStyle(one)
    let surface: number[] = [255, 255, 255]
    for (let at: Element | null = one; at !== null;) {
      const background = rgb(getComputedStyle(at).backgroundColor)
      if (background.length >= 3 && (background[3] ?? 1) >= 1) {
        surface = background
        break
      }
      const root = at.getRootNode()
      at = at.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }
    const [high, low] = [luminance(rgb(text.color)), luminance(surface)].sort((a, b) => b - a)
    return (((high ?? 0) + 0.05) / ((low ?? 0) + 0.05)) * Number(text.opacity)
  })
}

/** Open the page at a width with a gate in front of its runs. */
async function open(page: Page, width: number, holding: number[], query = ''): Promise<Gate> {
  await page.setViewportSize({ width, height: 900 })
  const one = await gate(page)
  for (const value of holding) {
    one.holding.add(value)
  }
  await page.goto(`${PAGE}${query}`)
  return one
}

for (const width of WIDTHS) {
  test(`keeps its height and the area of its plots from idle to running to done, at ${String(width)} px`, async ({
    page,
  }) => {
    const one = await open(page, width, VALUES)
    await expect.poll(() => one.held.length).toBe(VALUES.length)
    await expect.poll(() => progress(page)).toContain('0 of 3 values')
    const idle = await layout(page)
    expect(idle.axes.length).toBeGreaterThan(0)
    await release(one, [0.1])
    await expect.poll(() => progress(page)).toContain('1 of 3 values')
    const running = await layout(page)
    await release(one, [0.5, 0.9])
    await expect.poll(() => progress(page)).toMatch(/^3 of 3 values/)
    const done = await layout(page)
    expect(running).toEqual(done)
    expect(idle).toEqual(done)
    // the next state of a knob, while it runs: the frame of the state before, cleared
    for (const value of VALUES) {
      one.holding.add(value)
    }
    const slider = population(page).locator('#knob-bw')
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => progress(page)).toContain('simulating')
    await expect.poll(() => one.held.length).toBe(VALUES.length)
    expect(await layout(page)).toEqual(done)
    await release(one, VALUES)
    await expect.poll(() => progress(page)).toMatch(/^3 of 3 values/)
    expect(await layout(page)).toEqual(done)
  })
}

for (const width of WIDTHS) {
  test(`keeps the height of a failed state over the next state of a knob, at ${String(width)} px`, async ({
    page,
  }) => {
    // the phone in the dark scheme, the others in the light one
    const one = await open(page, width, [], width === 390 ? '?theme=dark' : '?theme=light')
    one.refusing.set(0.9, 'a resection of 90 % leaves too little liver')
    await expect.poll(() => progress(page)).toMatch(/^2 of 3 values 1 value refused/)
    const failed = await layout(page)
    await expect(population(page).locator('[part=foot] .error')).toHaveCount(1)
    // the next state runs: the line of the failure of the state before keeps its room
    for (const value of VALUES) {
      one.holding.add(value)
    }
    await population(page).locator('#knob-bw').focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => one.held.length).toBe(VALUES.length)
    await expect.poll(() => progress(page)).toContain('simulating')
    await expect(population(page).locator('[part=foot] .error.kept')).toHaveCount(1)
    expect(await layout(page)).toEqual(failed)
    // the kept line reads at a contrast of text on its surface
    expect(
      await contrast(population(page).locator('[part=foot] .error.kept')),
    ).toBeGreaterThanOrEqual(4.5)
    await release(one, VALUES)
    await expect.poll(() => progress(page)).toMatch(/^2 of 3 values 1 value refused/)
    await expect(population(page).locator('[part=foot] .error.kept')).toHaveCount(0)
    expect(await layout(page)).toEqual(failed)
  })
}

for (const width of WIDTHS) {
  test(`keeps the area of plots of labels of six characters over the next state, at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    const one = await gate(page)
    one.scaling = (value) => value * 0.003 - 0.0005
    await page.goto(PAGE)
    await expect.poll(() => progress(page)).toMatch(/^3 of 3 values/)
    const labels = await population(page)
      .locator('.drawn svg [data-axis="y"] .charton-tick-label text')
      .allTextContents()
    expect(labels.some((label) => label.replace('\u2212', '-').length >= 6)).toBe(true)
    const done = await layout(page)
    for (const value of VALUES) {
      one.holding.add(value)
    }
    await population(page).locator('#knob-bw').focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => one.held.length).toBe(VALUES.length)
    expect(await layout(page)).toEqual(done)
    await release(one, [0.5])
    await expect.poll(() => progress(page)).toContain('1 of 3 values')
    expect(await layout(page)).toEqual(done)
    await release(one, VALUES)
    await expect.poll(() => progress(page)).toMatch(/^3 of 3 values/)
    expect(await layout(page)).toEqual(done)
  })
}

test('names a refused value in the card of the app, in the drawing and for a screen reader', async ({
  page,
}) => {
  const one = await open(page, 1440, [], '?app')
  one.refusing.set(0.9, 'ValueError: a resection of 90 % leaves too little liver')
  await expect(population(page).locator('[part=foot] .error')).toHaveText(
    'resection 0.9: The simulation endpoint refused the request: a resection of 90 % leaves too little liver.',
  )
  await expect(population(page).locator('[part=progress]')).toContainText('1 value refused')
  // the mark of the refused value in both box plots, with its tooltip
  const marks = population(page).locator('[data-element^="box-"][data-element$="-failed-2"]')
  await expect(marks).toHaveCount(2)
  await expect(marks.first()).toContainText('refused')
  await expect(marks.first().locator('title')).toContainText('resection 0.9 refused')
  // a screen reader reads the drawing as one named image and the refused value in the list
  await expect(population(page).getByRole('img', { name: /^Boxes of / })).toBeVisible()
  await expect(population(page).getByRole('list', { name: 'Values without an answer' }))
    .toMatchAriaSnapshot(`
    - list "Values without an answer":
      - listitem: "resection 0.9 refused: The simulation endpoint refused the request: a resection of 90 % leaves too little liver."
  `)
  // the shell keeps its page
  await expect(page.locator('sbmlsim-app').locator('.tab[aria-current=page]')).toHaveText(
    'Population',
  )
})
