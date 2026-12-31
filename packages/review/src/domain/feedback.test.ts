import { describe, expect, it } from 'vitest';

import {
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';

import { reviewFeedbackSchemaV1 } from './feedback';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const runId = '01890d57-02d8-7cc1-98a1-123456789abc';

describe('review feedback', () => {
  it('shares coherent locators with explicitly sourced review feedback', () => {
    expect(validationLocatorSchemaV1.safeParse({
      area: 'readme',
      target: { kind: 'entry', entryId },
    }).success).toBe(false);
    expect(reviewFeedbackSchemaV1.safeParse({
      source: 'review',
      feedbackId: runId,
      code: 'review_revision_requested',
      message: 'Clarify this entry',
      locator: {
        area: 'entries',
        target: { kind: 'entry', entryId },
        pointer: '/content',
      },
      relatedLocators: [],
    }).success).toBe(true);
  });
});
