import { describe, expect, it, vi } from 'vitest';

import { workshopDatabase } from './provision';

vi.mock('./remote-preflight', () => ({
  formatWorkshopRemotePreflightFailure: () => 'Workshop remote database preflight failed: REMOTE_PREFLIGHT_FAILED.',
  runWorkshopRemoteDatabasePreflight: vi.fn(async () => {
    throw new Error('connect ECONNREFUSED db.internal.example:5432');
  }),
}));

function context(workspaceRoot: string, environment: Readonly<Record<string, string>> = {}) {
  return { workspaceRoot, repositoryRoot: workspaceRoot, environment, log: () => undefined, signal: new AbortController().signal };
}

describe('workshopDatabase', () => {
  it('blocks without the target database file', async () => {
    await expect(workshopDatabase.connection('preview', 'migrate', context('/nonexistent'))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/workshop/.env.database.preview'],
    });
  });

  it('never reports driver messages from a failed preflight', async () => {
    const connection = await workshopDatabase.connection('preview', 'preflight', context(process.cwd(), {
      DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: new URL('../../.env.database.preview.example', import.meta.url).pathname,
    }));
    const failure = await workshopDatabase.preflight('preview', connection).catch((error: unknown) => error);
    // The reported message is the mocked formatter's output, so this checks which text is reported.
    expect(failure).toMatchObject({ status: 'failed', message: expect.stringContaining('REMOTE_PREFLIGHT_FAILED') });
    expect(JSON.stringify(failure)).not.toContain('db.internal.example');
    expect((failure as Error).message).not.toContain('db.internal.example');
  });
});
