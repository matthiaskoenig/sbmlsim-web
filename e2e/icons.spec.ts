import { expect, test } from '@playwright/test'
import type { APIRequestContext, Locator, Page } from '@playwright/test'

import { KNOB_ICONS } from '../src/contract'

// The icon of a knob: a knob which names one draws it left of its label, as an image named by its
// name which takes no focus, a little taller than the label and centred on its capitals, and a
// knob without one draws its label as it always did, with no room kept. The demos of sbmlsim name
// icons: on the HCTZ app the dose a pill, the clearance and the renal function a kidney and the
// interval of the dosing protocol a clock, while its days name none; on the toy population the
// body weight, the age and the liver volume; on the toy lobule the pump of the perfusate and the
// oxygen of the inflow. sbmlsim refuses a name which is no name of its list, so no unknown name
// reaches a page: every icon its endpoint serves is one of `KNOB_ICONS`.

/** The models of the endpoint whose declarations the first test reads. */
const MODELS = ['hctz', 'lobule', 'population'] as const

/** The route of the declarations of a kind of part of a page. */
const ROUTES = {
  panel: 'panels',
  map: 'maps',
  figure: 'figures',
  population: 'populations',
} as const

/** Read a route of the endpoint as JSON. */
async function read(request: APIRequestContext, path: string): Promise<unknown> {
  const answer = await request.get(path)
  expect(answer.ok(), path).toBe(true)
  return answer.json()
}

/** Every value of a key `icon` in a JSON value. */
function icons(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value.flatMap(icons)
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, one]): unknown[] =>
      key === 'icon' ? [one] : icons(one),
    )
  }
  return []
}

/** Show a page of the HCTZ app of the demo. */
async function hctzApp(page: Page, shown: string): Promise<Locator> {
  await page.goto('/demo/app.html')
  await page.evaluate((id) => {
    document.querySelector('sbmlsim-app')?.setAttribute('page', id)
  }, shown)
  const app = page.locator('sbmlsim-app')
  await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
  return app
}

/** The geometry of the icon of a knob against the line of its label. */
interface Placed {
  icon: { top: number; bottom: number; left: number; width: number; height: number }
  /** The top and the baseline of the capitals of the label, from a measure of its text. */
  text: { top: number; bottom: number; left: number }
  line: number
  /** The top of the line of the label. */
  top: number
  color: string
  label: string
}

/** Measure the icon of the knob of a label against the text of the label. */
async function placed(label: Locator): Promise<Placed> {
  return label.evaluate((element) => {
    const icon = element.querySelector('.knob-icon')
    const text = [...element.childNodes].find(
      (one) => one.nodeType === Node.TEXT_NODE && (one.textContent ?? '').trim() !== '',
    )
    if (icon === null || text === undefined) {
      throw new Error('the label has no icon or no text')
    }
    const range = document.createRange()
    range.selectNodeContents(text)
    const box = range.getBoundingClientRect()
    const iconBox = icon.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      icon: {
        top: iconBox.top,
        bottom: iconBox.bottom,
        left: iconBox.left,
        width: iconBox.width,
        height: iconBox.height,
      },
      text: { top: box.top, bottom: box.bottom, left: box.left },
      line: element.getBoundingClientRect().height,
      top: element.getBoundingClientRect().top,
      color: getComputedStyle(icon).color,
      label: style.color,
    }
  })
}

test('every icon the endpoint serves is a name of the contract', async ({ request }) => {
  const served: unknown[] = []
  for (const model of MODELS) {
    const app = (await read(request, `/api/models/${model}/app`)) as {
      heads: Record<string, { id: string; kind: keyof typeof ROUTES | null }[]>
    }
    served.push(...icons(app))
    const parts = new Set(
      Object.values(app.heads)
        .flat()
        .map((head) => `${ROUTES[head.kind ?? 'panel']}/${head.id}`),
    )
    for (const part of parts) {
      served.push(...icons(await read(request, `/api/models/${model}/${part}`)))
    }
  }
  expect(served.length).toBeGreaterThan(0)
  for (const icon of served) {
    expect(KNOB_ICONS as readonly unknown[]).toContain(icon)
  }
  expect(new Set(served)).toEqual(
    new Set([
      'pill',
      'kidney',
      'clock',
      'pump',
      'oxygen',
      'body-weight',
      'age',
      'liver',
      'scalpel',
    ]),
  )
})

/** Get the left of the text of a label, in px of the page. */
async function textStart(label: Locator): Promise<number> {
  return label.evaluate((element) => {
    const text = [...element.childNodes].find(
      (one) => one.nodeType === Node.TEXT_NODE && (one.textContent ?? '').trim() !== '',
    )
    const range = document.createRange()
    range.selectNodeContents(text ?? element)
    return range.getBoundingClientRect().left
  })
}

for (const width of [390, 1440]) {
  test(`lines the labels of a group of knobs up, an icon or not, at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/demo/explorer.html')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('.knobs .knob-label')).toHaveCount(3)
    // the card: the flow names the pump, the protocol and the fraction no icon; in a column the
    // texts start together
    const card = app.locator('.knobs')
    const starts = await Promise.all(
      ['flow', 'medium', 'fraction'].map((id) =>
        textStart(card.locator(`label[for="knob-${id}"]`)),
      ),
    )
    const lefts = await Promise.all(
      ['flow', 'medium', 'fraction'].map(
        async (id) => (await card.locator(`label[for="knob-${id}"]`).boundingBox())?.x ?? 0,
      ),
    )
    for (const [index, start] of starts.entries()) {
      expect(start - (lefts[index] ?? 0)).toBeCloseTo((starts[0] ?? 0) - (lefts[0] ?? 0), 0)
    }
    // the reservoir opens two knobs of no icon: no room kept for one
    const figure = app.locator('sbmlsim-figure')
    await figure.getByRole('button', { name: /^Settings: medium change/ }).click()
    const medium = figure.locator('label[for="knob-medium"]')
    await expect(medium).toBeVisible()
    await expect(medium.locator('.knob-icon')).toHaveCount(0)
    expect(await textStart(medium)).toBeCloseTo((await medium.boundingBox())?.x ?? -1, 0)
  })
}

test('a knob which names an icon draws it and a knob which names none draws none', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const app = await hctzApp(page, 'dosing')
  const interval = app.locator('label[for="knob-interval"]').first()
  const days = app.locator('label[for="knob-days"]').first()
  await expect(interval.locator('.knob-icon')).toHaveCount(1)
  await expect(app.getByRole('img', { name: 'clock', exact: true }).first()).toBeVisible()
  await expect(app.getByRole('img', { name: 'pill', exact: true }).first()).toBeVisible()
  // the days of dosing name no icon: no image, but the room of one, since the other knobs of the
  // card have one, so the texts of the labels of the card line up
  await expect(days.getByRole('img')).toHaveCount(0)
  await expect(days.locator('.knob-icon-gap')).toHaveCount(1)
  await expect(days).toHaveText(/^days of dosing/)
  const indent = async (label: Locator): Promise<number> =>
    (await textStart(label)) - ((await label.boundingBox())?.x ?? 0)
  expect(await indent(days)).toBeCloseTo(await indent(interval), 0)
  // the icon takes no focus and leaves the name of the control the label alone
  await expect(app.locator('.knob-icon[tabindex], .knob-icon svg[tabindex]')).toHaveCount(0)
  await expect(app.getByRole('combobox', { name: 'dosing', exact: true }).first()).toBeVisible()
  await expect(
    app.getByRole('slider', { name: 'days of dosing [day]', exact: true }).first(),
  ).toBeVisible()
})

for (const width of ['390', '1440']) {
  test(`the icon sits on the capitals of its label at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width: Number(width), height: 900 })
    const app = await hctzApp(page, 'patient')
    for (const id of ['crcl', 'dose']) {
      const where = await placed(app.locator(`label[for="knob-${id}"]`).first())
      // as high as the small text and three pixels more, on whole pixels
      expect(where.icon.width, id).toBe(14)
      expect(where.icon.height, id).toBe(14)
      // a whole pixel below the top of the line of its label, which the page lays out
      expect(Number.isInteger(where.icon.top - where.top), id).toBe(true)
      // left of the text, four pixels apart
      expect(where.text.left - (where.icon.left + where.icon.width), id).toBeCloseTo(4, 0)
      // inside the line of the label, which it makes no taller, and centred on the text
      expect(where.line, id).toBeLessThan(17)
      const middle = (where.icon.top + where.icon.bottom) / 2
      const text = (where.text.top + where.text.bottom) / 2
      expect(Math.abs(middle - text), id).toBeLessThanOrEqual(1.5)
      // in the colour of the label
      expect(where.color, id).toBe(where.label)
    }
  })
}

test('the knobs of a population and of a map panel draw their icons', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/demo/population-local.html')
  const population = page.locator('sbmlsim-population')
  for (const name of ['body weight', 'age', 'liver']) {
    await expect(population.getByRole('img', { name, exact: true })).toBeVisible()
  }
  // the optional knob draws its icon on the line of its label and its switch
  const head = population.locator('.knob-head')
  await expect(head.locator('.knob-icon')).toHaveCount(1)
  await page.goto('/demo/lobule.html')
  const lobule = page.locator('sbmlsim-app')
  await expect(lobule.getByRole('img', { name: 'pump', exact: true }).first()).toBeVisible()
  await expect(lobule.getByRole('img', { name: 'oxygen', exact: true }).first()).toBeVisible()
})
