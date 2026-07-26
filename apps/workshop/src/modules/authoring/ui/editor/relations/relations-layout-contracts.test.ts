import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

const editor = source('./RelationsEditor.tsx');
const styles = source('./relations.css');

describe('relations editor layout contracts', () => {
  it('stacks dependencies above conflicts in one wider desktop column', () => {
    expect(editor).toContain("(['dependencies', 'conflicts'] as const)");
    expect(styles).toMatch(
      /@media \(min-width: 90rem\)[\s\S]*?\.c-relations__layout\s*\{[^}]*grid-template-areas: "lists preview";[^}]*grid-template-columns: minmax\(0, 2fr\) minmax\(0, 3fr\);/u,
    );
    expect(styles).toMatch(
      /@media \(min-width: 90rem\)[\s\S]*?\.c-relations__lists\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\);/u,
    );
  });
});
