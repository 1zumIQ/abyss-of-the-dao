import { describe, expect, it, vi } from 'vitest';

type MockFlagDeclaration = Readonly<{
  key: string;
  adapter: Readonly<{
    config: Readonly<{ reportValue: boolean }>;
  }>;
  options: readonly Readonly<{ value: boolean; label: string }>[];
  defaultValue?: unknown;
}>;

type MockFlagEvaluation = Readonly<{
  identify: Readonly<{
    user: Readonly<{ id: string }>;
  }>;
  request: Request;
}>;

const mocks = vi.hoisted(() => {
  const adapter = Object.freeze({
    config: Object.freeze({ reportValue: false }),
  });
  const run = vi.fn(async () => true);
  const createAdapter = vi.fn(() => adapter);
  return {
    adapter,
    run,
    createAdapter,
    createVercelAdapter: vi.fn(() => createAdapter),
    flag: vi.fn(() => Object.freeze({ run })),
  };
});

vi.mock('@flags-sdk/vercel', () => ({
  createVercelAdapter: mocks.createVercelAdapter,
}));

vi.mock('flags/next', () => ({
  flag: mocks.flag,
}));

import {
  evaluateWorkshopAccessFlag,
  workshopAccessFlagProvider,
  WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY,
} from '@/platform/providers/vercel/production-access';

describe('Workshop Vercel Flag declaration', () => {
  it('uses only the verified entity and a sanitized server request', async () => {
    await expect(evaluateWorkshopAccessFlag(
      'opaque-verified-subject',
      'configured-for-test',
    )).resolves.toBe(true);

    expect(WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY)
      .toBe('workshop-production-access');
    expect(mocks.createVercelAdapter)
      .toHaveBeenCalledWith('configured-for-test');
    expect(mocks.createAdapter).toHaveBeenCalledOnce();
    expect(mocks.flag).toHaveBeenCalledOnce();
    const [declaration] = mocks.flag.mock.calls[0] as unknown as [
      MockFlagDeclaration,
    ];
    expect(declaration).toMatchObject({
      key: 'workshop-production-access',
      adapter: mocks.adapter,
      options: [
        { value: false, label: 'Blocked' },
        { value: true, label: 'Allowed' },
      ],
    });
    expect(declaration).not.toHaveProperty('defaultValue');
    expect(declaration.adapter.config.reportValue).toBe(false);

    expect(mocks.run).toHaveBeenCalledOnce();
    const [evaluation] = mocks.run.mock.calls[0] as unknown as [
      MockFlagEvaluation,
    ];
    expect(evaluation.identify).toEqual({
      user: { id: 'opaque-verified-subject' },
    });
    expect(evaluation.identify).not.toHaveProperty('profile');
    expect(evaluation.request).toBeInstanceOf(Request);
    const evaluationRequest = evaluation.request as Request;
    expect(evaluationRequest.method).toBe('GET');
    expect(new URL(evaluationRequest.url)).toMatchObject({
      hostname: 'workshop.daoyuan.invalid',
      pathname: '/workshop',
      search: '',
    });
    expect([...evaluationRequest.headers]).toEqual([]);
    expect(evaluationRequest.headers.get('cookie')).toBeNull();
    expect(evaluationRequest.headers.get('vercel-flag-overrides')).toBeNull();
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['surrounding whitespace', ' configured-for-test '],
  ])('rejects a %s FLAGS SDK key', async (_name, flags) => {
    await expect(workshopAccessFlagProvider.evaluate(
      'opaque-verified-subject',
      { FLAGS: flags },
    )).rejects.toThrow('Vercel Flags is not configured');
    expect(mocks.createVercelAdapter).not.toHaveBeenCalled();
    expect(mocks.flag).not.toHaveBeenCalled();
  });
});
