/** What the programs share that draw in SVG. */

/** One piece of a drawing for each of so many. */
export const repeat = (count: number, draw: (index: number) => string) => Array.from({ length: count }, (_, index) => draw(index)).join('');
/** Colours that run into each other from the left to the right, or from the top down. */
export const wash = (name: string, colours: readonly string[], down = false) => `<linearGradient id="${name}" x2="${down ? 0 : 1}" y2="${down ? 1 : 0}">
  ${colours.map((colour, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`).join('')}
</linearGradient>`;
