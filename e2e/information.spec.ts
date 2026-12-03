import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The identifiers of the citation, the DOI and the licenses of an app are tokens which never
// break inside: a url of a DOI moves to the next line whole (`https://doi.org/10.5281/zenodo.`
// and `15427418` at 1440 px, hctz-model of pkdb_models) and the name of a license keeps its
// hyphen (`CC BY-` and `SA 4.0` at 390 px), while the prose around them wraps between its words.
// The app of the HCTZ demo is served with the citation, the DOI and the licenses of the release
// of hctz-model, which showed both.

/** The route of the app of the HCTZ demo. */
const APP = /\/api\/models\/hctz\/app(\?.*)?$/
/** The citation of hctz-model, whose url broke inside its DOI. */
const CITATION =
  'Schwaiger, A. & König, M. (2026). Physiologically based pharmacokinetic/pharmacodynamic ' +
  '(PBPK/PD) model of hydrochlorothiazide. Zenodo. https://doi.org/10.5281/zenodo.15427418'
/** The licenses of hctz-model, whose name broke at its hyphen in the footer of a phone. */
const LICENSES = ['Source Code: MIT', 'Documentation: CC BY-SA 4.0', 'Models: CC BY-SA 4.0']

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** The tokens of the citation, the DOI and the licenses, each on one line. */
const ONE_LINE: [string, number][] = [
  ['https://doi.org/10.5281/zenodo.15427418', 1],
  ['10.5281/zenodo.15427418', 1],
  ['MIT', 1],
  ['CC BY-SA 4.0', 1],
  ['CC BY-SA 4.0', 1],
]

/** Open the app of the HCTZ demo at a width in a scheme, with the facts of hctz-model. */
async function open(page: Page, width: number, scheme: 'light' | 'dark'): Promise<void> {
  await page.setViewportSize({ width, height: 900 })
  await page.emulateMedia({ colorScheme: scheme })
  await page.route(APP, async (route) => {
    const response = await route.fetch()
    const app = (await response.json()) as Record<string, unknown>
    await route.fulfill({
      response,
      json: { ...app, citation: CITATION, doi: '10.5281/zenodo.15427418', licenses: LICENSES },
    })
  })
  await page.goto('/demo/app.html')
  await expect(
    shell(page).locator('sbmlsim-panel').first().locator('svg path').first(),
  ).toBeVisible()
}

/** Every token of a part with the lines it is laid out on: the distinct tops of its text. */
async function tokenLines(part: Locator): Promise<[string, number][]> {
  return part.evaluate((root) => {
    const lines: [string, number][] = []
    for (const token of root.querySelectorAll('.url, .license')) {
      const range = document.createRange()
      range.selectNodeContents(token)
      const tops = new Set(
        [...range.getClientRects()]
          .filter((rect) => rect.width > 0)
          .map((rect) => Math.round(rect.top)),
      )
      lines.push([token.textContent.trim(), tops.size])
    }
    return lines
  })
}

for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`keeps the DOI and every license on one line each, at ${String(width)} px in the ${scheme} scheme`, async ({
      page,
    }) => {
      await open(page, width, scheme)
      // the footer under the panels of a page
      const footer = shell(page).locator('[part="footer"]')
      await expect(footer).toBeVisible()
      expect(await tokenLines(footer)).toEqual(ONE_LINE)
      // the information view
      await shell(page).getByRole('button', { name: 'Information', exact: true }).click()
      const information = shell(page).locator('[part="information"]')
      await expect(information.locator('[part="information-licenses"]')).toBeVisible()
      expect(await tokenLines(information)).toEqual(ONE_LINE)
      // the link of the DOI is underlined as a link, also as a token of its line
      const link = information.locator('[part="information-doi"] a .url')
      expect(await link.evaluate((one) => getComputedStyle(one).textDecorationLine)).toBe(
        'underline',
      )
      // the prose around the tokens still wraps: the citation is more than one line on a phone
      if (width === 390) {
        const lines = await information
          .locator('[part="information-citation"]')
          .evaluate((one) => Math.round(one.getBoundingClientRect().height))
        expect(lines).toBeGreaterThan(60)
      }
      // and nothing scrolls sideways
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true)
    })
  }
}
