import { describe, expect, it } from 'vitest';

import { workshopRevalidationSmoke } from './provision';

const context = { workspaceRoot: '/nonexistent', repositoryRoot: '/nonexistent', environment: {}, log: () => undefined, signal: new AbortController().signal };

describe('workshopRevalidationSmoke', () => {
  it('rejects a partial scoped run before reading credentials', () => {
    // The usage line is the CLI's operator-facing contract; there is no error code.
    expect(() => workshopRevalidationSmoke.command({ target: 'preview', page: '/workshop' })).toThrow('requires --target');
  });

  it('blocks without the target Cloudflare deployment input', async () => {
    const command = workshopRevalidationSmoke.command({ target: 'preview' });
    await expect(workshopRevalidationSmoke.prepare(command, context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/workshop/.env.cloudflare.preview'],
    });
  });
});
