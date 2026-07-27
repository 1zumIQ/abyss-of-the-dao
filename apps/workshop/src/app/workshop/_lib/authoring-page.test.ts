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

  it('shares one request-local editor bundle across the layout and leaf pages', () => {
    const loaderSource = readFileSync(
      new URL('./authoring-page.ts', import.meta.url),
      'utf8',
    );
    const routeSources = [
      '../(private)/drafts/[draftId]/layout.tsx',
      '../(private)/drafts/[draftId]/basic/page.tsx',
      '../(private)/drafts/[draftId]/entries/page.tsx',
      '../(private)/drafts/[draftId]/readme/page.tsx',
      '../(private)/drafts/[draftId]/assets/page.tsx',
      '../(private)/drafts/[draftId]/relations/page.tsx',
      '../(private)/drafts/[draftId]/release/page.tsx',
    ].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));

    expect(loaderSource).toContain(
      'export const loadEditorPageBundle = privateWorkshopPageLoader(cache(',
    );
    expect(loaderSource).toContain(
      'authoringRuntime().readModelRequestService.getEditorPageBundle(',
    );
    expect(routeSources.every((source) => (
      source.includes('loadEditorPageBundle(draftId)')
    ))).toBe(true);
    expect(routeSources.join('\n')).not.toMatch(
      /loadEditor(?:Shell|Basic|Relations|Readme|Assets)|loadEntry|loadStyle/u,
    );
  });
});
