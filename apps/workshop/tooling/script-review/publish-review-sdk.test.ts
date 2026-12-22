import { describe, expect, it, vi } from 'vitest';

import type { AgentSdkPublishDependencies } from '@daoyuan/agent-runtime/sdk-publication';

import { publishAgentSdkCommit } from '../agent-sdk/wrangler-publication';
import { reviewSdkSource } from './publish-review-sdk';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const prefix = `script-review/references/${revision}/`;
const descriptor = {
  contract: 2,
  tavernHelper: { revision: 'e71c990607f6c92127151b1f8dad6c79fa03966e', packageVersion: '4.11.3' },
  network: { allow: ['registry.npmjs.org'] },
};

function dependencies(files: Readonly<Record<string, string>> = {
  'sdk.json': JSON.stringify(descriptor),
  'AGENTS.md': '# Agent',
}) {
  const written = new Map<string, string>();
  const deps = {
    resolveCommit: vi.fn(async () => revision),
    readFileAtCommit: vi.fn(async (_commit: string, path: string) => files[path]!),
    listTrusted: vi.fn(async () => ['docs/rules.md', 'AGENTS.md']),
    exportCommit: vi.fn(async (_commit: string, trusted: readonly string[]) => ({
      archive: '/tmp/sdk.tar.gz',
      trusted: trusted.map((path) => ({ path, file: `/tmp/trusted/${path}` })),
    })),
    upload: vi.fn<AgentSdkPublishDependencies['upload']>(async () => undefined),
    writeTemporary: vi.fn(async (name: string, content: string) => {
      written.set(name, content);
      return `/tmp/${name}`;
    }),
    log: vi.fn(),
  } satisfies AgentSdkPublishDependencies;
  return { deps, written };
}

describe('Review SDK publication', () => {
  it('only reports the plan without --apply', async () => {
    const { deps } = dependencies();
    await publishAgentSdkCommit(reviewSdkSource, { target: 'preview', commit: 'main', apply: false }, deps);
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(
      `PLAN preview: the archive and 2 trusted files to daoyuan-workshop-preview-private/${prefix}`,
    );
  });

  it('uploads the archive and trusted files, then the manifest that marks the publication complete', async () => {
    const { deps, written } = dependencies();
    await publishAgentSdkCommit(reviewSdkSource, { target: 'production', commit: 'main', apply: true }, deps);

    const [objects, manifest] = deps.upload.mock.calls[0]!;
    expect(objects.map(({ key }) => key)).toEqual([
      `${prefix}sdk.tar.gz`,
      `${prefix}AGENTS.md`,
      `${prefix}docs/rules.md`,
    ]);
    expect(manifest).toEqual({ key: `${prefix}MANIFEST.json`, file: '/tmp/MANIFEST.json' });
    expect(JSON.parse(written.get('MANIFEST.json')!)).toEqual({
      schemaVersion: 1,
      data: { ...descriptor, revision, trusted: ['AGENTS.md', 'docs/rules.md'] },
    });
  });

  it('can publish a pinned contract 1 commit for rollback', async () => {
    const { deps } = dependencies({ 'sdk.json': JSON.stringify({ ...descriptor, contract: 1 }), 'AGENTS.md': '# Earlier SDK' });
    await expect(publishAgentSdkCommit(reviewSdkSource, { target: 'preview', commit: 'main', apply: false }, deps)).resolves.toMatchObject({ revision, applied: false });
  });

  it.each([
    ['another contract', { 'sdk.json': JSON.stringify({ ...descriptor, contract: 9 }), 'AGENTS.md': '# Agent' }, 'contract 9'],
    ['oversized instructions', { 'sdk.json': JSON.stringify(descriptor), 'AGENTS.md': 'x'.repeat(64 * 1024 + 1) }, 'too large'],
  ])('refuses a commit with %s', async (_case, files, message) => {
    // Operator-facing refusals with no code; the phrase names what the commit lacks.
    const { deps } = dependencies(files);
    await expect(publishAgentSdkCommit(reviewSdkSource, { target: 'preview', commit: 'main', apply: true }, deps)).rejects.toThrow(message);
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it('refuses a commit that is not on the main branch', async () => {
    const { deps } = dependencies();
    const refusal = new Error('not on the main branch');
    deps.resolveCommit.mockRejectedValueOnce(refusal);
    await expect(publishAgentSdkCommit(reviewSdkSource, { target: 'preview', commit: 'topic', apply: true }, deps)).rejects.toBe(refusal);
    expect(deps.upload).not.toHaveBeenCalled();
  });
});
