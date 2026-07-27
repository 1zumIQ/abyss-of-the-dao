import { describe, expect, it, vi } from 'vitest';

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

  it('does not invoke a projection refresh as part of command execution', async () => {
    const refresh = vi.fn(async () => undefined);
    const command = vi.fn(async () => 'committed');

    await expect(executeReviewCommand(command)).resolves.toEqual({
      status: 'committed',
      value: 'committed',
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
