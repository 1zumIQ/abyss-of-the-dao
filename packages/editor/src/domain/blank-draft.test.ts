import { describe, expect, it } from 'vitest';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  createBlankAuthoringDraft,
  WORKSHOP_INITIAL_RELEASE_VERSION,
} from './blank-draft';

describe('blank Workshop authoring draft', () => {
  it('creates the canonical incomplete first-release draft', () => {
    expect(createBlankAuthoringDraft('雪景增强')).toEqual({
      version: WORKSHOP_INITIAL_RELEASE_VERSION,
      displayName: '雪景增强',
      summary: '',
      tags: [],
      dependencies: {},
      conflicts: {},
      contentVersion: dymodTestContentVersion,
      entries: {},
      openingPresets: {},
      ordering: {
        worldbookOrder: [],
        regexOrder: [],
        styleOrder: [],
        openingPresetOrder: [],
        scriptOrder: [],
      },
      readme: null,
      styles: {},
      assets: {},
    });
  });

  it('validates display names through the shared draft schema', () => {
    expect(() => createBlankAuthoringDraft('e\u0301')).toThrow();
  });
});
