import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { SCRIPT_REVIEW_PROJECT_DOCUMENTS } from './project-documents';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const generatedFile = fileURLToPath(new URL('./project-documents.ts', import.meta.url));

/** The project documents the Agent reads, and the sections of each that concern reviewing scripts. */
const SOURCES = [{
  source: 'docs/compose/spec/workshop-package-scripts.md',
  path: 'references/workshop-package-scripts.md',
  sections: [
    'Purpose and agreed scope',
    'Entry content and authoring',
    'Self-contained code policy',
    'Preview, installation and local state',
    'Native evidence',
  ],
}] as const;

/** The document's title and the named `##` sections, in document order. */
function extract(markdown: string, sections: readonly string[]): string {
  const [preamble, ...parts] = markdown.split(/^(?=## )/mu);
  const title = preamble!.split('\n')[0]!;
  const kept = parts.filter((part) => sections.includes(part.slice(3, part.indexOf('\n')).trim()));
  expect(kept).toHaveLength(sections.length);
  return [`${title}\n\n`, ...kept].join('').trimEnd().concat('\n');
}

function generate(): string {
  const documents = SOURCES.map(({ source, path, sections }) => ({
    path,
    content: extract(readFileSync(`${repositoryRoot}${source}`, 'utf8'), sections),
  }));
  return [
    "import 'server-only';",
    '',
    '// Generated from the project documents project-documents.test.ts names: after editing those',
    '// sections, run `UPDATE_SCRIPT_REVIEW_REFERENCES=1 pnpm --filter @daoyuan/script-review test:unit`.',
    '',
    '/** The project documents the review skill carries as resources, exactly as the repository states them. */',
    'export const SCRIPT_REVIEW_PROJECT_DOCUMENTS: readonly Readonly<{ path: string; content: string }>[] = Object.freeze([',
    ...documents.map((document) => `  Object.freeze(${JSON.stringify(document)}),`),
    ']);',
    '',
  ].join('\n');
}

describe('Script Review project documents', () => {
  it('carries the current review sections of each project document', () => {
    const expected = generate();
    if (process.env.UPDATE_SCRIPT_REVIEW_REFERENCES === '1') writeFileSync(generatedFile, expected);
    expect(readFileSync(generatedFile, 'utf8')).toBe(expected);
    expect(SCRIPT_REVIEW_PROJECT_DOCUMENTS.map(({ path }) => path)).toEqual(SOURCES.map(({ path }) => path));
  });
});
