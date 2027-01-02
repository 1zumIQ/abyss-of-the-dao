/** @vitest-environment jsdom */

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { translate } from '@daoyuan/i18n/core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { configurationTestIds as ids, heavyConfigurationGraph } from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { useRepairFeedback } from './useRepairFeedback';

const clock = installEffectTestClock();
const adjusted = translate(localPreviewMessages, 'en', 'adjusted_automatically');
const nothingFound = translate(localPreviewMessages, 'en', 'automatic_resolution_attempted_no_adjustable_content_found');

function renderFeedback(initial: WorkshopPreviewContextValue = createPreviewContextFixture()) {
  return renderHook((preview: WorkshopPreviewContextValue) => useRepairFeedback(preview), { wrapper: clock.Provider, initialProps: initial });
}

describe('automatic resolution feedback', () => {
  it.each([
    ['applied', adjusted],
    ['unchanged', nothingFound],
  ] as const)('withdraws an %s result at once when a newer attempt fails', (outcome, text) => {
    const { result } = renderFeedback();
    act(() => result.current.report(outcome));
    expect(result.current.message).toBe(text);
    act(() => result.current.report('failed'));
    expect(result.current.message).toBeNull();
  });

  it('keeps the next success for its own full interval after a failure', async () => {
    const { result } = renderFeedback();
    act(() => result.current.report('applied'));
    await clock.advance('3 seconds');
    act(() => result.current.report('failed'));
    act(() => result.current.report('applied'));
    await clock.advance('4 seconds');
    expect(result.current.message).toBe(adjusted);
    await clock.advance('1 second');
    expect(result.current.message).toBeNull();
  });

  it('withdraws the result when another card replaces the one it was about', () => {
    const preview = createPreviewContextFixture();
    const { result, rerender } = renderFeedback(preview);
    act(() => result.current.report('applied'));
    rerender({ ...preview, state: { ...preview.state, baseline: preview.state.baseline + 1 } });
    expect(result.current.message).toBeNull();
  });

  it('counts what an applied adjustment leaves to resolve', () => {
    const projection = createEmptyLocalPreviewProjectionV1();
    const conflict = {
      code: 'DEPENDENCY_CONFLICT', severity: 'blocked', nodeIds: [ids.qingyun, ids.leijie], edgeIds: [], unresolvedRelationIds: [],
      details: [], omittedDetailCount: 0, explanations: [],
    } as const;
    // The conflict, and the item whose requirement is missing.
    const { result } = renderFeedback(createPreviewContextFixture({ projection: {
      ...projection,
      graph: heavyConfigurationGraph(),
      overlay: { ...projection.overlay, state: 'conflict', items: [conflict] } as unknown as typeof projection.overlay,
    } as unknown as WorkshopPreviewContextValue['state']['projection'] }));
    act(() => result.current.report('applied'));
    expect(result.current.message).toBe(translate(localPreviewMessages, 'en', 'repair.appliedRemaining', { count: 2 }));
  });
});
