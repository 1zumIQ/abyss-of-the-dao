import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('authoring release layout contracts', () => {
  it('aligns validation title, status, and actions in one desktop header row', () => {
    const workspace = source('./VersionSubmissionWorkspace.tsx');
    const styles = source('./release.css');

    expect(workspace).toContain(
      '<div className="c-panel__head c-release-validation__head">',
    );
    expect(workspace.indexOf('c-release-validation__controls')).toBeLessThan(
      workspace.indexOf('c-panel__body c-release-validation__body'),
    );
    expect(styles).toMatch(
      /\.c-release-validation__head\s*\{[^}]*grid-template-areas:\s*"title status actions"\s*"meta meta meta";/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__heading,\s*\.c-release-validation__controls\s*\{[^}]*display: contents;/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__controls > \[data-slot="badge"\]\s*\{[^}]*grid-area: status;[^}]*justify-self: end;/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__head\s*\{[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
  });

  it('keeps status beside the mobile title and actions on their own touch row', () => {
    const styles = source('./release.css');

    expect(styles).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-release-validation__head\s*\{[^}]*grid-template-areas:\s*"title status"\s*"meta meta"\s*"actions actions";/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__body\s*\{[^}]*gap: var\(--space-3\);[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__findings \.c-ed-issues__item\s*\{[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
    expect(styles).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-release-validation__actions \[data-slot="button"\]\s*\{[^}]*flex: 1 1 auto;/u,
    );
  });
});
