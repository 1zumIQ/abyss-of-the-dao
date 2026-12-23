import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@daoyuan/workshop-governance/access/server';
import {
  WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY,
  evaluateWorkshopAccessFlag,
  evaluateWorkshopEditorScriptsFlag,
  evaluateWorkshopScriptReviewFlag,
} from '@/platform/providers/cloudflare/access-flag';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

describe('Workshop Cloudflare Flagship evaluation', () => {
  const reporter = vi.fn();
  beforeEach(() => {
    reporter.mockClear();
    installWorkshopFailureReporter(reporter);
  });
  afterEach(() => installWorkshopFailureReporter(() => undefined));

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
    )).rejects.toMatchObject({
      _tag: 'WorkshopFlagEvaluationError', reason: 'evaluation_failed', flagKey: WORKSHOP_ACCESS_FLAG_KEY, code: 'FLAG_NOT_FOUND',
    });
    // The access check itself fails, so its caller reports it.
    expect(reporter).not.toHaveBeenCalled();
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

  it('turns a feature off when its flag cannot be evaluated, and says which flag', async () => {
    const outage = new Error('Flagship outage');
    const flags = { getBooleanDetails: vi.fn().mockRejectedValue(outage) };

    await expect(evaluateWorkshopScriptReviewFlag(flags)).resolves.toBe(false);
    expect(reporter).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cause: outage }),
      expect.objectContaining({
        level: 'warning',
        operation: 'evaluate_feature_flag',
        errorProjection: { kind: 'WorkshopFlagEvaluationError', reason: 'evaluation_rejected', field: 'workshop-script-review' },
      }),
      undefined,
    );
  });
});
