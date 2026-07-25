import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

const workspace = source('./VersionSubmissionWorkspace.tsx');
const styles = source('./release.css');

describe('authoring release layout contracts', () => {
  it('splits main content and the status rail into two dimensions on desktop', () => {
    expect(workspace).toContain('<div className="c-release__layout">');
    expect(workspace).toContain('<div className="c-release__main">');
    expect(workspace).toContain('<div className="c-release__aside">');
    expect(styles).toMatch(
      /\.c-release__layout\s*\{[^}]*display: grid;[^}]*align-items: start;[^}]*gap: var\(--space-4\);/u,
    );
    expect(styles).toMatch(
      /@media \(min-width: 64rem\)[\s\S]*?\.c-release__layout\s*\{[^}]*grid-template-areas:\s*"main aside"\s*"diff diff";[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(20rem, 26rem\);/u,
    );
    expect(styles).toMatch(
      /@media \(min-width: 64rem\)[\s\S]*?\.c-release__main\s*\{[^}]*grid-area: main;/u,
    );
    expect(styles).toMatch(
      /@media \(min-width: 64rem\)[\s\S]*?\.c-release__aside\s*\{[^}]*grid-area: aside;/u,
    );
    expect(styles).toMatch(
      /@media \(min-width: 64rem\)[\s\S]*?\.c-release-diff\s*\{[^}]*grid-area: diff;/u,
    );
  });

  it('caps the diff as a full-row scrollable preview with the embedded frame stripped', () => {
    expect(workspace).toContain('<section aria-labelledby="release-diff-title" className="c-panel c-release-diff">');
    expect(styles).toMatch(
      /\.c-release-diff__content\s*\{[^}]*max-height: min\(42rem, 75dvh\);[^}]*overflow: auto;/u,
    );
    expect(styles).toMatch(
      /\.c-release-diff \.c-review-section\s*\{[^}]*border: 0;[^}]*background: transparent;/u,
    );
    expect(styles).toMatch(
      /\.c-release-diff \.c-review-section__head\s*\{[^}]*display: none;/u,
    );
    expect(styles).toMatch(
      /\.c-release \.c-release-diff \.c-review-section__body\s*\{[^}]*padding: 0;/u,
    );
    expect(styles).toMatch(
      /\.c-release-diff \.c-stat\s*\{[^}]*padding: var\(--space-2\) var\(--space-3\);/u,
    );
    expect(styles).toMatch(
      /\.c-release-diff \.c-review-card,\s*\.c-release-diff \.c-review-change\s*\{[^}]*padding: var\(--space-2\) var\(--space-3\);/u,
    );
  });

  it('reuses the dashboard status progress instead of a bespoke step list', () => {
    expect(workspace).toContain(
      "import { DashboardStatusProgress } from '../../dashboard/DashboardStatusProgress';",
    );
    expect(workspace).toContain('<DashboardStatusProgress');
    expect(workspace).not.toContain('c-release-steps');
    expect(styles).not.toContain('.c-release-steps');
    expect(styles).not.toContain('.c-release-step');
  });

  it('keeps the anchored section ids used for navigation and aria', () => {
    for (const id of [
      'release-title',
      'release-pipeline-title',
      'release-rejection-title',
      'release-diff-title',
      'release-validation-title',
      'release-danger-title',
    ]) {
      expect(workspace).toContain(`id="${id}"`);
    }
  });

  it('aligns validation title, status, and actions by container width, not viewport', () => {
    expect(workspace).toContain(
      '<div className="c-panel__head c-release-validation__head">',
    );
    expect(workspace.indexOf('c-release-validation__controls')).toBeLessThan(
      workspace.indexOf('c-panel__body c-release-validation__body'),
    );
    expect(styles).toMatch(
      /\.c-release-validation\s*\{[^}]*container-type: inline-size;/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__head\s*\{[^}]*grid-template-areas:\s*"title status"\s*"meta meta"\s*"actions actions";/u,
    );
    expect(styles).toMatch(
      /@container \(min-width: 30rem\)[\s\S]*?\.c-release-validation__head\s*\{[^}]*grid-template-areas:\s*"title status actions"\s*"meta meta meta";/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__heading,\s*\.c-release-validation__controls\s*\{[^}]*display: contents;/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__controls > \[data-slot="badge"\]\s*\{[^}]*grid-area: status;[^}]*justify-self: end;/u,
    );
  });

  it('lets the validation actions fill the row in narrow panels only', () => {
    expect(styles).toMatch(
      /\.c-release-validation__actions \[data-slot="button"\]\s*\{[^}]*flex: 1 1 auto;/u,
    );
    expect(styles).toMatch(
      /@container \(min-width: 30rem\)[\s\S]*?\.c-release-validation__actions \[data-slot="button"\]\s*\{[^}]*flex: 0 0 auto;/u,
    );
  });

  it('stacks danger rows by container width with a compact single line above 30rem', () => {
    expect(styles).toMatch(
      /\.c-release-danger\s*\{[^}]*container-type: inline-size;/u,
    );
    expect(styles).toMatch(
      /\.c-release-danger__row\s*\{[^}]*grid-template-areas:\s*"copy"\s*"action";[^}]*padding: var\(--space-2\) var\(--space-3\);/u,
    );
    expect(styles).toMatch(
      /@container \(min-width: 30rem\)[\s\S]*?\.c-release-danger__row\s*\{[^}]*grid-template-areas:\s*"copy action";[^}]*grid-template-columns: minmax\(0, 1fr\) auto;[^}]*padding: var\(--space-2\) var\(--space-4\);/u,
    );
  });

  it('keeps panels denser than the shared shell primitives', () => {
    expect(styles).toMatch(
      /\.c-release \.c-panel__head,\s*\.c-release \.c-panel__body\s*\{[^}]*padding: var\(--space-3\) var\(--space-4\);/u,
    );
    expect(styles).toMatch(
      /\.c-release-validation__findings \.c-ed-issues__item\s*\{[^}]*padding: var\(--space-2\) var\(--space-3\);/u,
    );
  });

  it('keeps mobile touch targets at least 2.75rem tall', () => {
    expect(styles).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-release \[data-slot="button"\],\s*\.c-release-validation__retry\s*\{[^}]*min-height: 2\.75rem;/u,
    );
    expect(styles).toMatch(
      /@media \(max-width: 40rem\)[\s\S]*?\.c-release-validation__findings \.c-ed-issues__link\s*\{[^}]*min-height: 2\.75rem;/u,
    );
  });
});
