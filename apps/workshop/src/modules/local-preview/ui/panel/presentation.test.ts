import { describe, expect, it } from 'vitest';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';

import { localPreviewMessages } from '@/modules/local-preview/ui/messages';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import { workshopPreviewSessionStatus, type WorkshopPreviewState } from './presentation';

function translator(locale: Locale) {
  return (key: keyof typeof localPreviewMessages.en, params?: MessageParameters) => (
    translate(localPreviewMessages, locale, key, params)
  );
}

function previewState(
  analysis: WorkshopPreviewState['analysis'],
  projection: WorkshopPreviewState['projection'] = createEmptyLocalPreviewProjectionV1('pending-card-context'),
): WorkshopPreviewState {
  return {
    analysis,
    readOnly: false,
    card: null,
    undoDepth: 0,
    packageIntentDirection: null,
    projection,
  };
}

describe('Workshop preview session status', () => {
  it('presents a session-only analysis state in the active locale', () => {
    const state = previewState({ status: 'no-verdict', verdict: null, reason: 'check-incomplete' });
    expect(workshopPreviewSessionStatus(state, translator('en')).label).toBe('Checks incomplete');
    expect(workshopPreviewSessionStatus(state, translator('zh'))).toEqual({
      label: '检查没有完成',
      detail: '部分内容加载失败，请重试。',
      tone: 'neutral',
    });
  });

  it('summarizes warnings from the overlay state in the active locale', () => {
    const base = createEmptyLocalPreviewProjectionV1('pending-card-context');
    const state = previewState({ status: 'verdict', verdict: 'valid-with-warnings', reason: null }, {
      ...base,
      graph: {
        ...base.graph,
        verdict: { status: 'verdict', verdict: 'valid-with-warnings', reason: null, diagnosticCodes: ['MODIFIED_LOCAL_CONTENT'] },
      },
      overlay: {
        ...base.overlay,
        state: 'warning',
        items: [{
          code: 'MODIFIED_LOCAL_CONTENT',
          severity: 'warning',
          nodeIds: [],
          edgeIds: [],
          unresolvedRelationIds: [],
          explanations: [],
          details: [],
          omittedDetailCount: 0,
        }],
      },
    });
    expect(workshopPreviewSessionStatus(state, translator('en')).detail).toBe('1 items need attention');
    expect(workshopPreviewSessionStatus(state, translator('zh'))).toEqual({
      label: '检查通过',
      detail: '1 项内容需要留意',
      tone: 'warning',
    });
  });
});
