// @vitest-environment node
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import build from './build';

const buildScriptAssets = vi.hoisted(() => vi.fn());

vi.mock('../../build/build-script-assets', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../build/build-script-assets')>(),
  buildScriptAssets,
}));

afterEach(() => {
  buildScriptAssets.mockReset();
});

describe('scripts.scripts.build', () => {
  it.each([
    ['preview', 'development'],
    ['prod', 'production'],
  ] as const)('reads the %s channel from the .env.%s files', async (channel, mode) => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'daoyuan-scripts-env-'));
    await writeFile(join(workspaceRoot, '.env.development'), 'DAOYUAN_ENV_FILE=development\n');
    await writeFile(join(workspaceRoot, '.env.production'), 'DAOYUAN_ENV_FILE=production\n');
    buildScriptAssets.mockResolvedValue({ channel, releaseId: 'release', generatedAt: '', assetOrigin: '', appOrigin: '' });
    const { context } = await createTestOperationContext({ workspaceRoot, environment: {} });

    await build.run({ channel }, context);

    expect(buildScriptAssets).toHaveBeenCalledWith(expect.objectContaining({
      channel,
      environment: expect.objectContaining({ DAOYUAN_ENV_FILE: mode }),
    }));
  });
});
