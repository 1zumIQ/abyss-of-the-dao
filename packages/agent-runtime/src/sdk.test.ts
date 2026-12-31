import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  agentSdkDescriptorShape,
  agentSdkHostAllowed,
  agentSdkInstructionsTooLarge,
  agentSdkManifestShape,
  compatibleAgentSdkManifest,
  type AgentSdkDefinition,
} from '@daoyuan/agent-runtime/sdk';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const descriptorSchema = z.object({ ...agentSdkDescriptorShape, flavor: z.string() });
const manifestSchema = descriptorSchema.extend(agentSdkManifestShape);
type Manifest = z.infer<typeof manifestSchema>;
const sdk: AgentSdkDefinition<z.infer<typeof descriptorSchema>, Manifest> = {
  contract: 3,
  descriptorSchema,
  manifestCodec: {
    encode: (data) => ({ schemaVersion: 1, data }),
    safeDecode(value) {
      const parsed = z.object({ schemaVersion: z.literal(1), data: manifestSchema }).safeParse(value);
      return parsed.success ? { success: true, data: parsed.data } : { success: false };
    },
  },
};
const manifest: Manifest = {
  contract: 3,
  flavor: 'plain',
  network: { allow: ['registry.npmjs.org'] },
  revision,
  trusted: ['AGENTS.md', 'docs/rules.md'],
};

describe('compatibleAgentSdkManifest', () => {
  it('returns the manifest of that commit under this contract', () => {
    expect(compatibleAgentSdkManifest(sdk, { schemaVersion: 1, data: manifest }, revision)).toEqual(manifest);
  });

  it.each([
    ['another commit', { ...manifest, revision: 'a'.repeat(40) }],
    ['another contract', { ...manifest, contract: 4 }],
    ['no instructions among its trusted files', { ...manifest, trusted: ['docs/rules.md'] }],
    ['a trusted path that leaves the publication', { ...manifest, trusted: ['AGENTS.md', '../escape.md'] }],
    ['a wildcard allowlist', { ...manifest, network: { allow: ['*'] } }],
  ])('refuses a manifest with %s', (_case, data) => {
    expect(compatibleAgentSdkManifest(sdk, { schemaVersion: 1, data }, revision)).toBeNull();
  });

  it('refuses an unreadable value', () => {
    expect(compatibleAgentSdkManifest(sdk, null, revision)).toBeNull();
  });
});

describe('agentSdkInstructionsTooLarge', () => {
  it('measures the instructions in UTF-8 bytes', () => {
    expect(agentSdkInstructionsTooLarge('x'.repeat(64 * 1024))).toBe(false);
    expect(agentSdkInstructionsTooLarge('x'.repeat(64 * 1024 + 1))).toBe(true);
    expect(agentSdkInstructionsTooLarge('道'.repeat(22_000))).toBe(true);
  });
});

describe('agentSdkHostAllowed', () => {
  const allow = ['registry.npmjs.org', '*.jsdelivr.net'];

  it('matches exact hosts and subdomains of a wildcard', () => {
    for (const host of ['registry.npmjs.org', 'REGISTRY.npmjs.org', 'cdn.jsdelivr.net', 'a.b.jsdelivr.net']) {
      expect(agentSdkHostAllowed(host, allow)).toBe(true);
    }
  });

  it('refuses lookalikes and hosts that are not listed', () => {
    for (const host of ['evil.example', 'registry.npmjs.org.evil.example', 'jsdelivr.net', 'evil-jsdelivr.net']) {
      expect(agentSdkHostAllowed(host, allow)).toBe(false);
    }
  });
});
