import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const styles = readFileSync(
  fileURLToPath(new URL('./review.css', import.meta.url)),
  'utf8',
);

describe('review layout contracts', () => {
  it('keeps the compact diff tabs horizontally scrollable without a vertical scrollbar', () => {
    expect(styles).toMatch(
      /\.c-review-compact__tabs\s*\{[^}]*overflow-x: auto;[^}]*overflow-y: hidden;/u,
    );
  });

  it('keeps value-row keys visible before truncating values', () => {
    expect(styles).toMatch(
      /\.c-review-compact__row--value \.c-review-compact__pointer\s*\{[^}]*max-width: 60%;[^}]*flex: 0 0 auto;/u,
    );
    expect(styles).toMatch(
      /\.c-review-compact__row--value \.c-review-compact__values\s*\{[^}]*flex: 1 1 0;[^}]*justify-content: flex-end;/u,
    );
  });
});
