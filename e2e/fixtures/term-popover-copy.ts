/**
 * Accessible names from `packages/term-popover/src/markdown/messages.ts`,
 * keyed as it is. The catalog is not a public entry of the package, so it is
 * mirrored here the way `./app-copy` mirrors other private catalogs.
 */
const markdownMessages = {
  openEntry: 'Open entry',
  loreCategory: 'Lore - {category}',
} as const;

export function termPopoverMarkdown(
  key: keyof typeof markdownMessages,
  parameters: Readonly<Record<string, string>> = {},
): string {
  return markdownMessages[key].replace(/\{(\w+)\}/gu, (match, name: string) => parameters[name] ?? match);
}
