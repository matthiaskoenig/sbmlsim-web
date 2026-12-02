/**
 * The order of the cards of a page of small panels, where a map panel or a live figure is wide
 * and takes a row of its own (`SbmlsimApp.ce.vue`, `.cell.wide`).
 *
 * A wide card declared in the middle of a row of small cards would end that row early and leave
 * its empty columns as a hole. The cards are put in the order they are drawn instead: a wide card
 * waits until the row it was declared in is full and comes after the small cards which fill it,
 * so the grid is filled row by row with no hole, and the order of the elements, which the focus
 * and a screen reader follow, is the order on screen (WCAG 2.4.3). A packing of the grid by the
 * browser (`grid-auto-flow: dense`) would fill the hole as well, but draw the cards in another
 * order than the one of the elements.
 */

/**
 * Get the cards of a page in the order they are drawn in a grid of a number of columns.
 *
 * @param ids the ids of the cards, in the order the page declares them
 * @param wide whether a card is wide, a row of its own
 * @param columns the columns of the grid
 * @returns the ids in the order of the rows: every small card in its declared order, a wide card
 *   at the start of the first row after the one it was declared in; the declared order in a grid
 *   of one column
 */
export function rowOrder(ids: string[], wide: (id: string) => boolean, columns: number): string[] {
  if (columns <= 1) {
    return [...ids]
  }
  const ordered: string[] = []
  let deferred: string[] = []
  let filled = 0
  for (const id of ids) {
    if (wide(id)) {
      if (filled === 0) {
        ordered.push(id)
      } else {
        deferred.push(id)
      }
      continue
    }
    ordered.push(id)
    filled += 1
    if (filled === columns) {
      filled = 0
      ordered.push(...deferred)
      deferred = []
    }
  }
  return [...ordered, ...deferred]
}
