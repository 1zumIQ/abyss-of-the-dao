import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const styles = readFileSync(
  fileURLToPath(new URL('./entries.css', import.meta.url)),
  'utf8',
);

describe('authoring entries layout contracts', () => {
  it('keeps the original field width and aligns a two-row control/default stack', () => {
    expect(styles).toMatch(
      /\.c-entries-advanced-field\s*\{[^}]*align-items: center;[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(10rem, 16rem\);[^}]*padding: var\(--space-2\) 0;/u,
    );
    expect(styles).toMatch(
      /\.c-entries-advanced-field__control\s*\{[^}]*align-content: center;[^}]*align-self: center;[^}]*justify-items: start;/u,
    );
    expect(styles).toMatch(
      /\.c-entries-advanced-field__default\s*\{[^}]*width: 100%;[^}]*justify-self: stretch;[^}]*text-align: end;[^}]*white-space: nowrap;/u,
    );
    expect(styles).toMatch(
      /\.c-entries-field-meta__range\s*\{[^}]*font-size: var\(--text-xs\);/u,
    );
  });

  it('returns advanced fields to one readable column on mobile', () => {
    expect(styles).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-entries-advanced-field\s*\{[^}]*align-items: start;[^}]*grid-template-columns: minmax\(0, 1fr\);[^}]*gap: var\(--space-2\);/u,
    );
    expect(styles).not.toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-entries-advanced-field__(?:control|default)\s*\{/u,
    );
  });
});
