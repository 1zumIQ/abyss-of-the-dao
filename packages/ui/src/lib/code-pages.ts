/** What a code viewer draws, highlights and lets a reader search at once. */
export const CODE_PAGE_LENGTH = 64 * 1024;

type CodePage = Readonly<{ source: string; startLine: number }>;

/**
 * Cuts code into pages of at most `CODE_PAGE_LENGTH` UTF-16 units, at line ends. A longer
 * line is cut inside, never through a surrogate pair, and its next page keeps
 * its line number. Joined, the pages are the code with the line ends between
 * them left out.
 */
export function codePages(source: string): readonly CodePage[] {
  const pages: CodePage[] = [];
  let start = 0;
  let startLine = 1;
  while (source.length - start > CODE_PAGE_LENGTH) {
    const lineEnd = source.lastIndexOf('\n', start + CODE_PAGE_LENGTH);
    let end = lineEnd > start ? lineEnd : start + CODE_PAGE_LENGTH;
    if (end !== lineEnd && /[\uD800-\uDBFF]/.test(source[end - 1]!)) end -= 1;
    const page = source.slice(start, end);
    pages.push({ source: page, startLine });
    startLine += page.split('\n').length - (end === lineEnd ? 0 : 1);
    start = end === lineEnd ? end + 1 : end;
  }
  pages.push({ source: source.slice(start), startLine });
  return pages;
}
