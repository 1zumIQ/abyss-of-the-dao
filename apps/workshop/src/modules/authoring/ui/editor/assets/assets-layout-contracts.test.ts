import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const styles = readFileSync(
  fileURLToPath(new URL('./assets.css', import.meta.url)),
  'utf8',
);

describe('authoring assets layout contracts', () => {
  it('keeps editor panels denser than shared presentation panels', () => {
    expect(styles).toMatch(
      /\.c-assets > \.c-panel > \.c-panel__head\s*\{[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
    expect(styles).toMatch(
      /\.c-assets > \.c-panel > \.c-panel__body\s*\{[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
    expect(styles).toMatch(
      /\.c-assets > \.c-panel \.c-empty\s*\{[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
  });

  it('aligns the new CSS input and action in the same explicit grid row', () => {
    expect(styles).toMatch(
      /\.c-assets-style-create\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/u,
    );
    expect(styles).toMatch(
      /\.c-assets-style-create__field > \[data-slot="input"\]\s*\{[^}]*grid-row: 2;/u,
    );
    expect(styles).toMatch(
      /\.c-assets-style-create > \[data-slot="button"\]\s*\{[^}]*height: 2rem;[^}]*grid-row: 2;[^}]*align-self: stretch;/u,
    );
  });

  it('does not enlarge standard form controls on mobile', () => {
    expect(styles).not.toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-assets-(?:upload|style-create)[^{]*\[data-slot="(?:button|input)"\][^{]*\{[^}]*min-height: 2\.75rem;/u,
    );
  });
});
