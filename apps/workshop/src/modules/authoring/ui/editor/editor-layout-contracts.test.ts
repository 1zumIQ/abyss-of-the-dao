import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('authoring editor layout contracts', () => {
  it('fits the desktop sidebar inside the viewport below the site header', () => {
    const shell = source('../../../shell/ui/shell.css');
    const editor = source('./editor.css');

    expect(shell).toContain('--workshop-header-block-size: 3.8125rem;');
    expect(editor).toContain('--ed-viewport-content-block-size: calc(');
    expect(editor).toContain('max-height: var(--ed-viewport-content-block-size);');
    expect(editor).toContain('min-height: var(--ed-viewport-content-block-size);');
    expect(editor).not.toContain('min-height: calc(100dvh - 5rem - var(--space-4));');
  });

  it('keeps the entry return bar mobile-only so desktop columns share a top edge', () => {
    const entries = source('./entries/entries.css');

    expect(entries).toMatch(/\.c-entries-detail__bar\s*\{[^}]*display: none;/u);
    expect(entries).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-entries-detail__bar\s*\{[\s\S]*?display: flex;/u,
    );
  });

  it('keeps the narrow editor toolbar readable without clipping status or package identity', () => {
    const editor = source('./editor.css');

    expect(editor).toContain(
      'grid-template-columns: auto minmax(10rem, 18rem) minmax(0, 1fr) auto auto;',
    );
    expect(editor).toContain('grid-template-columns: 2.75rem minmax(0, 1fr) auto auto;');
    expect(editor).toMatch(/\.c-ed-save--compact\s*\{[^}]*white-space: nowrap;/u);
    expect(editor).toMatch(
      /\.c-ed-heading__id > code\.c-truncate\s*\{[^}]*white-space: normal;[^}]*overflow-wrap: anywhere;/u,
    );
    expect(editor).toMatch(
      /\.c-ed-topbar__select > \[data-slot="native-select"\]\s*\{[^}]*height: 2\.75rem;/u,
    );
  });

  it('uses the Workshop gold hierarchy without framing the whole toolbar', () => {
    const editor = source('./editor.css');

    expect(editor).toMatch(/\.c-ed-topbar\s*\{[^}]*border: 0;[^}]*var\(--gold\)/u);
    expect(editor).toMatch(/\.c-ed-topbar::before\s*\{[^}]*var\(--gold-bright\)/u);
    expect(editor).toMatch(
      /\.c-ed-topbar__select > \[data-slot="native-select"\]\s*\{[^}]*border-color: var\(--line-gold\);[^}]*color: var\(--gold-bright\);/u,
    );
    expect(editor).toMatch(/\.c-ed-topbar__issues\s*\{[^}]*border-color: transparent;/u);
  });

  it('renders Registry search results as an anchored, scrollable combobox popup', () => {
    const relations = source('./relations/RelationsEditor.tsx');
    const styles = source('./relations/relations.css');

    expect(relations).toContain('role="combobox"');
    expect(relations).toContain('role="listbox"');
    expect(relations).toContain('role="option"');
    expect(styles).toMatch(/\.c-relations-picker__results\s*\{[^}]*position: absolute;/u);
    expect(styles).toContain('max-height: min(24rem, 50dvh);');
    expect(styles).toContain('overflow-y: auto;');
  });
});
