/**
 * The text rules for catalog bodies, apart from any Markdown parser so the OG
 * image renderer can apply them to a shared fragment.
 */

/** Removes the indentation every non-blank line shares; an ideographic or no-break space indents too. */
export function dedentCatalogBody(text: string): string {
  let minIndent = Infinity;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const indent = line.match(/^[ \t\u00a0\u3000]*/u)![0].length;
    if (indent === 0) return text;
    minIndent = Math.min(minIndent, indent);
  }
  return Number.isFinite(minIndent)
    ? text.replace(new RegExp(`^[ \\t\\u00a0\\u3000]{${minIndent}}`, 'gm'), '')
    : text;
}

/** Plain spaces for no-break and ideographic ones, and a space between closing bold and the word after it. */
export function normalizeTypography(text: string): string {
  return text
    .replace(/[\u00a0\u3000]/gu, ' ')
    .replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2');
}
