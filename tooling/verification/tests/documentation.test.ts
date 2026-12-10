import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  type DocumentationFinding,
  findBrokenLinks,
  findBrokenSourceReferences,
  findUnknownScripts,
  headingAnchors,
  listRepositoryFiles,
  markdownLinks,
  vendoredSkillDirectories,
} from '../docs/markdown';

const root = resolve(import.meta.dirname, '../../..');
const files = listRepositoryFiles(root);
const vendored = vendoredSkillDirectories(root);

/** Decision records and feature specifications keep the commands of the day they were written. */
const HISTORICAL = /^docs\/(?:archive|compose|decisions)\//u;

const located = (findings: readonly DocumentationFinding[]) =>
  findings.map(({ file, line, message }) => `${file}:${line} ${message}`);

describe('repository documentation', () => {
  it('links only to files and headings that exist', () => {
    expect(located(findBrokenLinks(root, files, vendored))).toEqual([]);
  });

  it('is named by sources only where the document and its heading exist', () => {
    expect(located(findBrokenSourceReferences(root, files))).toEqual([]);
  });

  it('names only pnpm scripts that exist where the command runs', () => {
    const current = files.filter((file) =>
      file.endsWith('.md') && !HISTORICAL.test(file) && !vendored.some((directory) => file.startsWith(directory)));

    expect(located(findUnknownScripts(root, files, current))).toEqual([]);
  });
});

describe('heading anchors', () => {
  it.each([
    ['## Checks by change', 'checks-by-change'],
    ['### 2.1 Classify lifecycle before compatibility', '21-classify-lifecycle-before-compatibility'],
    ['## `daoyuan` CLI: flags & exit codes', 'daoyuan-cli-flags--exit-codes'],
    ['## Wiki [Datasets](./datasets.md) design', 'wiki-datasets-design'],
    ['## 适用范围 and scope', '适用范围-and-scope'],
    ['## snake_case_name stays', 'snake_case_name-stays'],
  ])('reads %s as #%s', (heading, anchor) => {
    expect([...headingAnchors(`${heading}\n`)]).toEqual([anchor]);
  });

  it('numbers a repeated heading', () => {
    expect([...headingAnchors('## Rollback\n\ntext\n\n## Rollback\n')]).toEqual(['rollback', 'rollback-1']);
  });

  it('ignores a heading-like line inside a fenced block', () => {
    expect([...headingAnchors('```sh\n# not a heading\n```\n\n# Real\n')]).toEqual(['real']);
  });
});

describe('Markdown links', () => {
  it('reads inline links, images and reference definitions with their lines', () => {
    const links = markdownLinks('See [a](./a.md#x "A").\n\n![shot](img/shot.png)\n\n[ref]: ../b.md\n');

    expect(links).toEqual([
      { target: './a.md#x', line: 1 },
      { target: 'img/shot.png', line: 3 },
      { target: '../b.md', line: 5 },
    ]);
  });

  it('ignores a link written inside a code span or a fenced block', () => {
    const links = markdownLinks('Write `[text](./missing.md)`.\n\n```md\n[text](./also-missing.md)\n```\n');

    expect(links).toEqual([]);
  });
});
