import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { findBrokenSourceReferences } from '../docs/markdown';
import { listRepositoryFiles } from '../path-inventory';

const root = resolve(import.meta.dirname, '../../..');

// Any source can name a document, so this suite reads every source file and,
// unlike the Markdown checks, needs no path inventory: its inputs list them all.
describe('source references to documentation', () => {
  it('names a document and heading only where they exist', () => {
    const findings = findBrokenSourceReferences(root, listRepositoryFiles(root));

    expect(findings.map(({ file, line, message }) => `${file}:${line} ${message}`)).toEqual([]);
  });
});
