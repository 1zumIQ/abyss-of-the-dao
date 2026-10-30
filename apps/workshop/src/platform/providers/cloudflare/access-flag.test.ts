import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@daoyuan/workshop-governance/access/server';
import {
  WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY,
  evaluateWorkshopAccessFlag,
  evaluateWorkshopEditorScriptsFlag,
  evaluateWorkshopScriptReviewFlag,
} from '@/platform/providers/cloudflare/access-flag';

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
    )).rejects.toThrow('Cloudflare Flagship evaluation failed');
  });

  it.each([true, false])('reads Editor script availability %s from its environment-wide flag', async (value) => {
    const getBooleanDetails = vi.fn().mockResolvedValue({
      flagKey: WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY,
      value,
      variant: value ? 'on' : 'off',
    });

    await expect(evaluateWorkshopEditorScriptsFlag({ getBooleanDetails })).resolves.toBe(value);
    expect(getBooleanDetails).toHaveBeenCalledExactlyOnceWith('workshop-editor-scripts', false, undefined);
  });

  it.each([
    ['an unavailable binding', undefined],
    ['an evaluation error', {
      getBooleanDetails: vi.fn().mockResolvedValue({ value: true, errorCode: 'FLAG_NOT_FOUND' }),
    }],
    ['a rejected evaluation', {
      getBooleanDetails: vi.fn().mockRejectedValue(new Error('Flagship outage')),
    }],
  ])('closes Editor script entrypoints on %s', async (_name, flags) => {
    await expect(evaluateWorkshopEditorScriptsFlag(flags)).resolves.toBe(false);
  });

  it.each([true, false])('reads Script Review availability %s from its environment-wide flag', async (value) => {
    const getBooleanDetails = vi.fn().mockResolvedValue({ value, variant: value ? 'on' : 'off' });

    await expect(evaluateWorkshopScriptReviewFlag({ getBooleanDetails })).resolves.toBe(value);
    expect(getBooleanDetails).toHaveBeenCalledExactlyOnceWith('workshop-script-review', false, undefined);
  });

  it.each([
    ['an unavailable binding', undefined],
    ['a missing key', {
      getBooleanDetails: vi.fn().mockResolvedValue({ value: true, errorCode: 'FLAG_NOT_FOUND' }),
    }],
    ['a rejected evaluation', {
      getBooleanDetails: vi.fn().mockRejectedValue(new Error('Flagship outage')),
    }],
  ])('turns Script Review off on %s', async (_name, flags) => {
    await expect(evaluateWorkshopScriptReviewFlag(flags)).resolves.toBe(false);
  });
});
