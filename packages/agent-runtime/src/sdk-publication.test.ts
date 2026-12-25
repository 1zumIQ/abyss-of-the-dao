import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { agentSdkDescriptorShape, agentSdkManifestShape, type AgentSdkDefinition } from '@daoyuan/agent-runtime/sdk';
import { publishAgentSdk, type AgentSdkPublishDependencies } from '@daoyuan/agent-runtime/sdk-publication';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const descriptorSchema = z.object({ ...agentSdkDescriptorShape, references: z.string() });
const manifestSchema = descriptorSchema.extend(agentSdkManifestShape);
const sdk: AgentSdkDefinition<z.infer<typeof descriptorSchema>, z.infer<typeof manifestSchema>> = {
  contract: 2,
  descriptorSchema,
  manifestCodec: {
    encode: (data) => ({ schemaVersion: 1, data: manifestSchema.parse(data) }),
    safeDecode: () => ({ success: false }),
  },
};
const descriptor = { contract: 2, references: 'references/builtin', network: { allow: [] } };

function dependencies(files: Readonly<Record<string, string>> = {
  'sdk.json': JSON.stringify(descriptor),
  'AGENTS.md': '# Agent',
}) {
  const written = new Map<string, string>();
  const deps = {
    resolveCommit: vi.fn(async () => revision),
    readFileAtCommit: vi.fn(async (_commit: string, path: string) => files[path]!),
    listTrusted: vi.fn(async () => ['templates/lore.md', 'AGENTS.md']),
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

function publish(apply: boolean, deps: AgentSdkPublishDependencies) {
  return publishAgentSdk({
    sdk,
    target: 'preview',
    bucket: 'private-bucket',
    prefix: (commit) => `task/sdk/${commit}/`,
    commit: 'main',
    apply,
  }, deps);
}

describe('publishAgentSdk', () => {
  it('only reports the plan without apply', async () => {
    const { deps } = dependencies();
    await expect(publish(false, deps)).resolves.toEqual({
      revision, bucket: 'private-bucket', prefix: `task/sdk/${revision}/`, trustedFiles: 2, applied: false,
    });
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.exportCommit).not.toHaveBeenCalled();
  });

  it('uploads the archive and trusted files under the task\'s prefix, then the manifest of its own descriptor', async () => {
    const { deps, written } = dependencies();
    await publish(true, deps);
    const [objects, manifest] = deps.upload.mock.calls[0]!;
    expect(objects.map(({ key }) => key)).toEqual([
      `task/sdk/${revision}/sdk.tar.gz`,
      `task/sdk/${revision}/AGENTS.md`,
      `task/sdk/${revision}/templates/lore.md`,
    ]);
    expect(manifest.key).toBe(`task/sdk/${revision}/MANIFEST.json`);
    expect(JSON.parse(written.get('MANIFEST.json')!)).toEqual({
      schemaVersion: 1,
      data: { ...descriptor, revision, trusted: ['AGENTS.md', 'templates/lore.md'] },
    });
  });

  it.each([
    ['another contract', { 'sdk.json': JSON.stringify({ ...descriptor, contract: 1 }), 'AGENTS.md': '# Agent' }, 'contract 1'],
    ['a descriptor without the task\'s own fields', { 'sdk.json': JSON.stringify({ contract: 2, network: { allow: [] } }), 'AGENTS.md': '# Agent' }, 'references'],
    ['oversized instructions', { 'sdk.json': JSON.stringify(descriptor), 'AGENTS.md': 'x'.repeat(64 * 1024 + 1) }, 'too large'],
  ])('refuses a commit with %s', async (_case, files, message) => {
    const { deps } = dependencies(files);
    await expect(publish(true, deps)).rejects.toThrow(message);
    expect(deps.upload).not.toHaveBeenCalled();
  });
});
