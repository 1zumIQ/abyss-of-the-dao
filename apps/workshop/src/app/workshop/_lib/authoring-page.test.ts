import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';

import {
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
  assertWorkshopBrowserJsonSize,
} from '@/platform/browser-json';

import { assertAuthoringBrowserProps } from './authoring-page';

describe('Workshop authoring RSC prop budget', () => {
  it('checks the composed Client Component props instead of only each read model', () => {
    const individuallySafeText = 'x'.repeat(
      Math.floor(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES * 0.6),
    );
    const initial = { text: individuallySafeText };
    const related = { text: individuallySafeText };

    expect(assertWorkshopBrowserJsonSize(initial)).toBe(initial);
    expect(assertWorkshopBrowserJsonSize(related)).toBe(related);
    expect(() => assertAuthoringBrowserProps({ initial, related })).toThrow(
      'The Workshop browser JSON response exceeds its safe byte budget',
    );
  });

  it('checks the Draft shell after editor and findings projections are composed', () => {
    const layoutSource = readFileSync(
      new URL('../drafts/[draftId]/layout.tsx', import.meta.url),
      'utf8',
    );

    expect(layoutSource).toContain(
      'const props = assertAuthoringBrowserProps({ editor, initialFindings: findings });',
    );
    expect(layoutSource).toContain('<DraftEditorShell {...props}>');
  });
});
