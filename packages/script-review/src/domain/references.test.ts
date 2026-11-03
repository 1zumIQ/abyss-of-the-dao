import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { describe, expect, it } from 'vitest';

import { scriptReviewSdkHostAllowed, scriptReviewSdkManifestCodec } from './references';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const helperRevision = 'e71c990607f6c92127151b1f8dad6c79fa03966e';
// Literal v1 bytes: decoding them proves published commits stay readable.
const frozenManifestV1 = `{"schemaVersion":1,"data":{"revision":"${revision}","contract":1,"tavernHelper":{"revision":"${helperRevision}","packageVersion":"4.11.3"},"network":{"allow":["registry.npmjs.org","*.jsdelivr.net"]},"trusted":["AGENTS.md","docs/workshop-package-scripts.md"]}}`;

describe('Script Review SDK manifest', () => {
  it('decodes frozen v1 manifest bytes', () => {
    expect(decodeFrozenBytes(scriptReviewSdkManifestCodec, frozenManifestV1).data).toEqual({
      revision,
      contract: 1,
      tavernHelper: { revision: helperRevision, packageVersion: '4.11.3' },
      network: { allow: ['registry.npmjs.org', '*.jsdelivr.net'] },
      trusted: ['AGENTS.md', 'docs/workshop-package-scripts.md'],
    });
  });

  it('round-trips, strips unknown fields and fails closed on a future version or a broken manifest', () => {
    const { data } = decodeFrozenBytes(scriptReviewSdkManifestCodec, frozenManifestV1);
    expect(scriptReviewSdkManifestCodec.decode(scriptReviewSdkManifestCodec.encode(data)).data).toEqual(data);
    expect(scriptReviewSdkManifestCodec.decode({ schemaVersion: 1, data: { ...data, publishedBy: 'x' } }).data)
      .toEqual(data);
    for (const broken of [
      { ...data, revision: 'main' },
      { ...data, trusted: ['docs/workshop-package-scripts.md'] },
      { ...data, trusted: ['AGENTS.md', '../escape.md'] },
      { ...data, network: { allow: ['*'] } },
      { ...data, network: { allow: ['localhost'] } },
    ]) {
      expect(scriptReviewSdkManifestCodec.safeDecode({ schemaVersion: 1, data: broken }).success).toBe(false);
    }
    expect(scriptReviewSdkManifestCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
  });
});

describe('Script Review SDK host allowlist', () => {
  const allow = ['registry.npmjs.org', '*.jsdelivr.net'];

  it('matches exact hosts and subdomains of a wildcard', () => {
    for (const host of ['registry.npmjs.org', 'REGISTRY.npmjs.org', 'cdn.jsdelivr.net', 'a.b.jsdelivr.net']) {
      expect(scriptReviewSdkHostAllowed(host, allow)).toBe(true);
    }
  });

  it('refuses lookalikes and hosts that are not listed', () => {
    for (const host of ['evil.example', 'registry.npmjs.org.evil.example', 'jsdelivr.net', 'evil-jsdelivr.net']) {
      expect(scriptReviewSdkHostAllowed(host, allow)).toBe(false);
    }
  });
});
