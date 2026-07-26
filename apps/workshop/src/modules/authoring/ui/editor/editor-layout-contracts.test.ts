import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('authoring editor layout contracts', () => {
  it('allows the document root to shrink without creating a mobile horizontal scrollbar', () => {
    const globals = source('../../../../app/globals.css');

    expect(globals).not.toContain('min-width: 20rem;');
    expect(globals).toMatch(/html\s*\{[^}]*min-width: 0;/u);
    expect(globals).toMatch(/body\s*\{[^}]*min-width: 0;/u);
    expect(globals).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?html,\s*body\s*\{[^}]*scrollbar-width: none;/u,
    );
    expect(globals).toMatch(
      /html::-webkit-scrollbar,\s*body::-webkit-scrollbar\s*\{[^}]*display: none;/u,
    );
  });

  it('fits the desktop sidebar inside the viewport below the site header', () => {
    const shell = source('../../../shell/ui/shell.css');
    const editor = source('./editor.css');

    expect(shell).toContain('--workshop-header-block-size: 3.8125rem;');
    expect(editor).toContain('--ed-viewport-content-block-size: calc(');
    expect(editor).toContain('max-height: var(--ed-viewport-content-block-size);');
    expect(editor).toContain('min-height: var(--ed-viewport-content-block-size);');
    expect(editor).not.toContain('min-height: calc(100dvh - 5rem - var(--space-4));');
  });

  it('keeps text inputs and non-icon buttons on one compact editor height', () => {
    const editor = source('./editor.css');

    expect(editor).toContain('--ed-form-control-block-size: 2rem;');
    expect(editor).toMatch(
      /\.c-ed-shell \.c-ed-content input:is\([\s\S]*?\),\s*\.c-ed-shell \.c-ed-content \[data-slot="button"\]:not\(\[data-size\^="icon"\]\)\s*\{[^}]*height: var\(--ed-form-control-block-size\);[^}]*min-height: var\(--ed-form-control-block-size\);/u,
    );
  });

  it('keeps the entry return bar mobile-only so desktop columns share a top edge', () => {
    const entries = source('./entries/entries.css');

    expect(entries).toMatch(/\.c-entries-detail__bar\s*\{[^}]*display: none;/u);
    expect(entries).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-entries-detail__bar\s*\{[\s\S]*?display: flex;/u,
    );
  });

  it('keeps the narrow editor toolbar readable without clipping status or package identity', () => {
    const shell = source('./DraftEditorShell.tsx');
    const editor = source('./editor.css');

    expect(shell).toContain('<div className="c-ed-heading__line">');
    expect(shell.indexOf('c-ed-heading__badges')).toBeLessThan(
      shell.indexOf('<CopyPackageId packageId='),
    );
    expect(editor).toMatch(
      /\.c-ed-heading__line\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;[^}]*align-items: center;/u,
    );
    expect(editor).toContain(
      'grid-template-columns: auto minmax(10rem, 18rem) minmax(0, 1fr) auto auto;',
    );
    expect(editor).toContain(
      'grid-template-columns: var(--ed-topbar-control-block-size) minmax(0, 1fr) auto auto;',
    );
    expect(editor).toMatch(/\.c-ed-save--compact\s*\{[^}]*white-space: nowrap;/u);
    expect(editor).toMatch(
      /\.c-ed-heading__id > code\.c-truncate\s*\{[^}]*white-space: normal;[^}]*overflow-wrap: anywhere;/u,
    );
    expect(editor).toMatch(
      /\.c-ed-topbar__select > \[data-slot="native-select"\]\s*\{[^}]*height: var\(--ed-topbar-control-block-size\);/u,
    );
  });

  it('prefetches editor sections only after desktop or mobile navigation intent', () => {
    const navigation = source('./EditorSectionNav.tsx');
    const select = source('./EditorSectionSelect.tsx');

    expect(navigation).toContain('prefetch={prefetch}');
    expect(navigation).toContain('onFocus={signalIntent}');
    expect(navigation).toContain('onPointerEnter={signalIntent}');
    expect(navigation).toContain('onTouchStart={signalIntent}');
    expect(navigation).toContain('useLinkStatus');
    expect(select.indexOf('router.prefetch(href);')).toBeLessThan(
      select.indexOf('router.push(href);'),
    );
  });

  it('uses a compact neutral frame without a highlighted top edge or excess title spacing', () => {
    const shell = source('./DraftEditorShell.tsx');
    const issues = source('./AuthoringIssuesDrawer.tsx');
    const editor = source('./editor.css');

    expect(editor).toMatch(
      /\.c-ed-topbar\s*\{[^}]*--ed-topbar-control-block-size: 2\.25rem;[^}]*padding: var\(--space-1\);[^}]*border: 0\.0625rem solid var\(--line\);[^}]*border-radius: var\(--radius-sm\);/u,
    );
    expect(editor).not.toContain('.c-ed-topbar::before');
    expect(editor).toMatch(
      /@media \(max-width: 63\.999rem\)[\s\S]*?\.c-ed-shell\s*\{[^}]*gap: var\(--space-3\);[^}]*\}[\s\S]*?\.c-ed-side__body\s*\{[^}]*padding-block-start: 0;/u,
    );
    expect(editor).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-ed-shell\s*\{[^}]*gap: var\(--space-2\);/u,
    );
    expect(editor).toMatch(
      /\.c-ed-topbar__select > \[data-slot="native-select"\]\s*\{[^}]*border-color: var\(--line-gold\);[^}]*color: var\(--gold-bright\);/u,
    );
    expect(shell).toContain(
      '<EditorBackLink appearance="ghost" className="c-ed-topbar__back" />',
    );
    expect(issues).toContain("variant={compact ? 'ghost' : 'outline'}");
    expect(editor).not.toMatch(/\.c-ed-topbar__back\s*\{[^}]*background:/u);
    expect(editor).not.toMatch(/\.c-ed-topbar__back:hover\s*\{[^}]*background:/u);
    expect(editor).not.toMatch(/\.c-ed-topbar__issues\s*\{[^}]*background:/u);
    expect(editor).not.toMatch(
      /\.c-ed-topbar__issues:hover:not\(:disabled\)\s*\{[^}]*background:/u,
    );
    expect(editor).toMatch(/\.c-ed-topbar__issues\s*\{[^}]*border-color: transparent;/u);
  });

  it('renders Registry search results as an anchored, scrollable combobox popup', () => {
    const relations = source('./relations/RelationsEditor.tsx');
    const styles = source('./relations/relations.css');

    expect(relations).toContain('role="combobox"');
    expect(relations).toContain('role="listbox"');
    expect(relations).toContain('role="option"');
    expect(styles).toMatch(/\.c-relations-add__results\s*\{[^}]*position: absolute;/u);
    expect(styles).toContain('max-height: min(24rem, 50dvh);');
    expect(styles).toContain('overflow-y: auto;');
  });
});
