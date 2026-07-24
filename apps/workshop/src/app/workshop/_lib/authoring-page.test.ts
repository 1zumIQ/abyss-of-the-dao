import { describe, expect, it } from 'vitest';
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

  it('keeps findings out of the Draft shell Flight payload', () => {
    const layoutSource = readFileSync(
      new URL('../(private)/drafts/[draftId]/layout.tsx', import.meta.url),
      'utf8',
    );

    expect(layoutSource).toContain(
      'const props = assertAuthoringBrowserProps({ editor });',
    );
    expect(layoutSource).toContain('<DraftEditorShell {...props}>');
    expect(layoutSource).not.toContain('initialFindings');
    expect(layoutSource).not.toContain('loadValidationFindings');
  });
});
