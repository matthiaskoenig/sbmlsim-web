import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

// The readout of the value of a knob is one style wherever a knob is drawn and of whatever kind
// it is: a plain range knob, a range knob with named stops, an optional knob known and unknown,
// in a panel, in the shell of an app and in a population panel. It is the font of the text of the
// element, the one of the label above it, in tabular figures, so a value does not jitter while it
// is dragged; the monospaced font of a platform differs from it (its zero slashed on linux) and
// made the readouts of one row look of two fonts.

/** The style of the readout of a knob, by the id of its knob. */
interface Readout {
  knob: string
  text: string
  family: string
  numeric: string
  size: string
  weight: string
  /** The font family of the label of the knob. */
  label: string
}

/** The readouts of every knob of the page, in every shadow root. */
async function readouts(page: Page): Promise<Readout[]> {
  return page.evaluate(() => {
    const found: Readout[] = []
    const walk = (root: Document | ShadowRoot): void => {
      for (const one of root.querySelectorAll('*')) {
        if (one.shadowRoot !== null) {
          walk(one.shadowRoot)
        }
        if (one instanceof HTMLOutputElement && one.classList.contains('knob-value')) {
          const style = getComputedStyle(one)
          const knob = one.htmlFor.value
          const label = one.closest('.knob')?.querySelector('.knob-label')
          found.push({
            knob,
            text: one.textContent.trim(),
            family: style.fontFamily,
            numeric: style.fontVariantNumeric,
            size: style.fontSize,
            weight: style.fontWeight,
            label: label === null || label === undefined ? '' : getComputedStyle(label).fontFamily,
          })
        }
      }
    }
    walk(document)
    return found
  })
}

/** Check that the readouts are of one style, the font of their labels in tabular figures. */
function oneStyle(all: Readout[]): void {
  expect(all.length).toBeGreaterThan(0)
  const first = all[0]
  for (const one of all) {
    expect(one.family, one.knob).toBe(first?.family)
    expect(one.family, one.knob).toBe(one.label)
    expect(one.family, one.knob).not.toMatch(/monospace/)
    expect(one.numeric, one.knob).toBe('tabular-nums')
    expect(one.size, one.knob).toBe(first?.size)
    expect(one.weight, one.knob).toBe(first?.weight)
  }
}

test('the readouts of every kind of knob of a population panel are of one style', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/demo/population-local.html')
  const element = page.locator('sbmlsim-population')
  await expect(element.locator('[part=progress]')).toHaveText(/^3 of 3 values/, {
    timeout: 60_000,
  })
  const unknown = await readouts(page)
  // the switch says `unknown`, once: the readout of an unknown knob shows no value
  expect(unknown.find((one) => one.knob === 'knob-liver_volume')?.text).toBe('')
  // the optional knob known prints its value as every other knob does
  await element.getByRole('switch', { name: 'liver volume unknown' }).click()
  await expect(element.locator('output[for="knob-liver_volume"]')).toHaveText('1500')
  const known = await readouts(page)
  oneStyle([...unknown, ...known])
  // and as the knobs of a panel do, whose element is another
  await page.goto('/demo/plain.html')
  await expect(page.locator('sbmlsim-panel svg path').first()).toBeVisible()
  const panel = await readouts(page)
  oneStyle([...known, ...panel])
})

for (const width of [390, 1440]) {
  test(`an unknown optional knob says unknown once and keeps its slider in place at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/demo/population-local.html')
    const element = page.locator('sbmlsim-population')
    await expect(element.locator('[part=progress]')).toHaveText(/^3 of 3 values/, {
      timeout: 60_000,
    })
    const knob = element.locator('.knob:has(#knob-liver_volume)')
    await expect(knob).toHaveText(/unknown/)
    const words = async (): Promise<number> =>
      (await knob.innerText()).split(/\s+/).filter((one) => one === 'unknown').length
    expect(await words()).toBe(1)
    await expect(element.locator('output[for="knob-liver_volume"]')).toHaveText('')
    const slider = element.locator('#knob-liver_volume')
    const before = await slider.boundingBox()
    await element.getByRole('switch', { name: 'liver volume unknown' }).click()
    await expect(element.locator('output[for="knob-liver_volume"]')).toHaveText('1500')
    expect(await words()).toBe(1)
    // the readout kept the room of the value, so the slider does not move or change its width
    expect(await slider.boundingBox()).toEqual(before)
    await element.getByRole('switch', { name: 'liver volume unknown' }).click()
    await expect(element.locator('output[for="knob-liver_volume"]')).toHaveText('')
    expect(await slider.boundingBox()).toEqual(before)
  })
}

test('the readouts of the knobs of an app and of a panel, with stops and without, are of one style', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/demo/app.html')
  await page.evaluate(() => {
    document.querySelector('sbmlsim-app')?.remove()
    const app = document.createElement('sbmlsim-app')
    app.setAttribute('endpoint', '')
    app.setAttribute('model', 'hctz')
    app.setAttribute('page', 'patient')
    document.body.append(app)
  })
  const app = page.locator('sbmlsim-app')
  await expect(app.locator('#knob-crcl-stops')).toBeVisible()
  await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
  // the knob of the creatinine clearance has named stops
  const stopped = await readouts(page)
  expect(stopped.map((one) => one.knob)).toContain('knob-crcl')
  // the knobs of a panel on a plain page have none
  await page.goto('/demo/plain.html')
  await expect(page.locator('sbmlsim-panel svg path').first()).toBeVisible()
  const plain = await readouts(page)
  oneStyle([...stopped, ...plain])
})
