/**
 * The longest text drawn as Markdown. The densest text of this length, one-letter list items, takes about 0.4 s to
 * draw; at twice the length it takes up to 3 s. The longest entry of a card is about a third of it.
 */
const READING_LENGTH = 32 * 1024;

/** Whether an entry's text uses the Markdown renderer and its image allowlist. */
export function readsAsMarkdown(source: string): boolean {
  return source !== '' && source.length <= READING_LENGTH;
}
