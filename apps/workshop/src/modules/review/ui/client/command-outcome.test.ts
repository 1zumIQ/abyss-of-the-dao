import { describe, expect, it } from 'vitest';

import {
  executeReviewCommand,
  refreshReviewProjection,
} from './command-outcome';

describe('review command outcome phases', () => {
  it('keeps a committed command successful when projection refresh fails', async () => {
    const committed = Object.freeze({ decisionId: 'decision' });
    const refreshError = new Error('refresh unavailable');

    await expect(executeReviewCommand(async () => committed)).resolves.toEqual({
      status: 'committed',
      value: committed,
    });
    await expect(refreshReviewProjection(async () => {
      throw refreshError;
    })).resolves.toEqual({
      status: 'failed',
      error: refreshError,
    });
  });

});
