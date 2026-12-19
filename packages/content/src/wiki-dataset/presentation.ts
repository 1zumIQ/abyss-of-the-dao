/**
 * How a Workshop entry's fields are shown once. A page already shows the
 * title, and aliases beside it, so the body's own title heading and keywords
 * that only repeat a name add nothing. Schema-free, for server and browser.
 */

function sameText(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/u;
// An ATX heading: its text without the opening and optional closing hashes.
const HEADING_PATTERN = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/u;

/**
 * The Markdown body without headings that only repeat the entry's title.
 * Headings inside fenced code stay.
 */
export function wikiEntryBodyWithoutTitleHeadings(body: string, title: string): string {
  const kept: string[] = [];
  let fence: string | null = null;
  let dropped = false;
  for (const line of body.split('\n')) {
    const opening = FENCE_PATTERN.exec(line)?.[1];
    if (fence !== null) {
      if (opening !== undefined && opening.startsWith(fence)) fence = null;
    } else if (opening !== undefined) {
      fence = opening;
    } else {
      const heading = HEADING_PATTERN.exec(line)?.[1];
      if (heading !== undefined && sameText(heading, title)) {
        dropped = true;
        continue;
      }
    }
    // A removed heading takes the blank lines that followed it.
    if (dropped && line.trim() === '') continue;
    dropped = false;
    kept.push(line);
  }
  return kept.join('\n').replace(/^\n+/u, '');
}

/** Keywords that say something the title and aliases do not. */
export function distinctWikiEntryKeywords(entry: Readonly<{
  title: string;
  aliases: readonly string[];
  keywords: readonly string[];
}>): string[] {
  const shown = [entry.title, ...entry.aliases];
  return entry.keywords.filter((keyword) => !shown.some((name) => sameText(name, keyword)));
}

/**
 * One label per image: its theme as authored when that names it, a number
 * when every image has the same theme, and the theme with a number when only
 * some repeat.
 */
export function wikiEntryImageLabels(images: readonly Readonly<{ theme: string }>[]): string[] {
  const counts = new Map<string, number>();
  for (const { theme } of images) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  const seen = new Map<string, number>();
  return images.map(({ theme }, index) => {
    if (counts.size === 1 && images.length > 1) return String(index + 1);
    if (counts.get(theme) === 1) return theme;
    // Reserve literal labels before numbering duplicates, including later images.
    let ordinal = (seen.get(theme) ?? 0) + 1;
    while (counts.get(`${theme} ${ordinal}`) === 1) ordinal++;
    seen.set(theme, ordinal);
    return `${theme} ${ordinal}`;
  });
}
