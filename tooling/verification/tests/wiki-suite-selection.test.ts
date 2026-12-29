import { describe, expect, it } from 'vitest';

import { wikiSuitesSelecting } from '../../../e2e/fixtures/wiki-suite-selection';
import { wikiSuites } from '../../../e2e/fixtures/wiki-suites';

// Playwright lists the Wiki specs itself, so this reads the E2E workspace and
// the root Playwright configuration rather than Turbo's graph.
describe('Wiki suite selection', () => {
  it('reports a CLI failure even when no suite has produced a count', async () => {
    await expect(wikiSuitesSelecting(['--invalid-playwright-option'])).rejects.toMatchObject({
      cause: { code: 1 },
    });
  });

  it('sends a focused Wiki run only to the suites it selects tests in', async () => {
    expect(await wikiSuitesSelecting(['mobile-controls.spec.ts'])).toEqual(['fixtures']);
    // A line past the end of that same file must exclude fixtures, even in a mixed selection.
    expect(await wikiSuitesSelecting([
      'mobile-controls.spec.ts:999999',
      'locale-routing.spec.ts', 'gallery-query-state.spec.ts', 'gallery-modal-routing.spec.ts', 'modal-layout-parity.spec.ts',
    ])).toEqual(['pages', 'routing', 'layout', 'cross-zone']);
    expect(await wikiSuitesSelecting(['--grep', 'zz-no-test-has-this-title-zz'])).toEqual([]);
    expect(await wikiSuitesSelecting([])).toEqual(Object.keys(wikiSuites));
  }, 120_000);
});
