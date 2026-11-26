import { createParser, parseAsArrayOf, parseAsString } from 'nuqs';

export const commaSeparatedStrings = parseAsArrayOf(parseAsString);

// nuqs reserves %2C for a comma in a list item. Escape a world's own
// percent signs before nuqs escapes its commas, and undo that step last.
export const commaSeparatedWorlds = parseAsArrayOf(createParser({
  parse: (world) => world.replaceAll('%25', '%'),
  serialize: (world) => world.replaceAll('%', '%25'),
}));
