import { createParser, parseAsArrayOf } from 'nuqs';

// Commas separate factions in published characters. Only a world may
// contain a comma of its own; other facets keep literal text such as %2C.
export const commaSeparatedStrings = createParser<string[]>({
  parse: (query) => query === '' ? [] : query.split(','),
  serialize: (values) => values.join(','),
});

// nuqs reserves %2C for a comma in a list item. Escape a world's own
// percent signs before nuqs escapes its commas, and undo that step last.
export const commaSeparatedWorlds = parseAsArrayOf(createParser({
  parse: (world) => world.replaceAll('%25', '%'),
  serialize: (world) => world.replaceAll('%', '%25'),
}));
