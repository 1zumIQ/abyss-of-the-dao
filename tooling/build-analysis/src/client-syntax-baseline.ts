import { parse } from 'acorn';

// ES2022 is the newest syntax every declared Wiki/Workshop browser baseline
// parses (Chrome/Edge 111, Firefox 128, Safari 16.4); see
// docs/architecture/compatibility.md. A newer construct, such as the RegExp
// `v` flag, fails the whole chunk at parse time on a supported browser.
const CLIENT_SYNTAX_ECMA_VERSION = 2022;

export type ClientChunk = Readonly<{ fileName: string; code: string }>;

export function findClientSyntaxViolations(chunks: readonly ClientChunk[]): string[] {
  return chunks.flatMap(({ fileName, code }) => {
    try {
      parse(code, { ecmaVersion: CLIENT_SYNTAX_ECMA_VERSION, sourceType: 'module' });
      return [];
    } catch (error) {
      return [`${fileName}: ${error instanceof Error ? error.message : String(error)}`];
    }
  });
}
