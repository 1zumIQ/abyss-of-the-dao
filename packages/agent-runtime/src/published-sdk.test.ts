import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { readAgentSdkManifest, readAgentSdkTrustedFiles, type AgentSdkBucket, type PublishedAgentSdk } from '@daoyuan/agent-runtime/published-sdk';
import { agentSdkDescriptorShape, agentSdkManifestShape } from '@daoyuan/agent-runtime/sdk';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const descriptorSchema = z.object(agentSdkDescriptorShape);
const manifestSchema = descriptorSchema.extend(agentSdkManifestShape);
type Manifest = z.infer<typeof manifestSchema>;
const manifest: Manifest = {
  contract: 3,
  network: { allow: ['registry.npmjs.org'] },
  revision,
  trusted: ['AGENTS.md'],
};
const sdk: PublishedAgentSdk<z.infer<typeof descriptorSchema>, Manifest> = {
  name: 'Test SDK',
  prefix: (commit) => `test/sdk/${commit}/`,
  definition: {
    contract: 3,
    descriptorSchema,
    manifestCodec: {
      encode: (data) => ({ schemaVersion: 1, data }),
      safeDecode(value) {
        const parsed = z.object({ schemaVersion: z.literal(1), data: manifestSchema }).safeParse(value);
        return parsed.success ? { success: true, data: parsed.data } : { success: false };
      },
    },
  },
};

function bucketWith(json: () => Promise<unknown>): AgentSdkBucket {
  return { get: async () => ({ json, text: async () => '' }) };
}

describe('readAgentSdkManifest', () => {
  it('returns the published manifest of the commit', async () => {
    await expect(readAgentSdkManifest(bucketWith(async () => ({ schemaVersion: 1, data: manifest })), sdk, revision))
      .resolves.toEqual(manifest);
  });

  it('reads a manifest that is not JSON as no publication', async () => {
    const bucket = bucketWith(() => Promise.reject(new SyntaxError('Unexpected token')));
    await expect(readAgentSdkManifest(bucket, sdk, revision)).resolves.toBeNull();
  });

  it.each([
    ['not_published', { get: async () => null }],
    ['manifest_unusable', bucketWith(() => Promise.reject(new SyntaxError('Unexpected token')))],
    ['manifest_unusable', bucketWith(async () => ({ schemaVersion: 1, data: { ...manifest, contract: 4 } }))],
  ] as const)('refuses an Agent its files as %s', async (reason, bucket) => {
    await expect(readAgentSdkTrustedFiles(bucket, sdk, revision)).rejects.toMatchObject({ reason });
  });

  it('fails with the storage error when the manifest body cannot be read', async () => {
    const readFailure = new Error('Network connection lost');
    await expect(readAgentSdkManifest(bucketWith(() => Promise.reject(readFailure)), sdk, revision))
      .rejects.toBe(readFailure);
  });
});
