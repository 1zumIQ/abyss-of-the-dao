import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@/modules/access/server/provider';
import { evaluateWorkshopAccessFlag } from '@/platform/providers/cloudflare/access-flag';

describe('Workshop Cloudflare Flagship evaluation', () => {
  it.each([
    ['allows', true],
    ['denies', false],
  ])('%s from the boolean flag value', async (_name, value) => {
    const getBooleanDetails = vi.fn().mockResolvedValue({
      flagKey: WORKSHOP_ACCESS_FLAG_KEY,
      value,
      variant: value ? 'on' : 'off',
    });

    await expect(evaluateWorkshopAccessFlag(
      { getBooleanDetails },
      'opaque-verified-discord-id',
    )).resolves.toBe(value);

    expect(getBooleanDetails).toHaveBeenCalledWith(
      WORKSHOP_ACCESS_FLAG_KEY,
      false,
      { userId: 'opaque-verified-discord-id' },
    );
  });

  it('fails closed when Flagship reports an evaluation error', async () => {
    const getBooleanDetails = vi.fn().mockResolvedValue({
      flagKey: WORKSHOP_ACCESS_FLAG_KEY,
      value: false,
      errorCode: 'FLAG_NOT_FOUND',
      errorMessage: 'Flag not found',
    });

    await expect(evaluateWorkshopAccessFlag(
      { getBooleanDetails },
      'opaque-verified-discord-id',
    )).rejects.toThrow('Cloudflare Flagship evaluation failed: FLAG_NOT_FOUND');
  });
});
