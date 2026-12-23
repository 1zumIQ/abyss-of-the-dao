import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { parseCloudflareDeployedVersion } from './wrangler-output';

type Line =
  | Readonly<{ kind: 'deploy'; versionId: string }>
  | Readonly<{ kind: 'other'; text: string }>;

// Wrangler's ND-JSON records, plus the blank lines appended or joined output files carry.
const lineArb: fc.Arbitrary<Line> = fc.oneof(
  fc.uuid().map((versionId) => ({ kind: 'deploy' as const, versionId })),
  fc.oneof(
    fc.uuid().map((versionId) => JSON.stringify({ type: 'version-upload', version: 1, version_id: versionId })),
    fc.constant(JSON.stringify({ type: 'wrangler-session', version: 1 })),
    fc.constant(JSON.stringify({ type: 'deploy', version: 1, version_id: 'not-a-uuid' })),
    fc.constantFrom('', ' ', '\t', '\r'),
  ).map((text) => ({ kind: 'other' as const, text })),
);

describe('Wrangler deployed version', () => {
  it('names the last deploy record in any ND-JSON output and fails without one', () => {
    fc.assert(
      fc.property(fc.array(lineArb, { maxLength: 8 }), fc.constantFrom('\n', '\r\n'), (lines, newline) => {
        const output = lines.map((line) => (
          line.kind === 'deploy' ? JSON.stringify({ type: 'deploy', version: 1, version_id: line.versionId }) : line.text
        )).join(newline);
        const deploys = lines.filter((line) => line.kind === 'deploy');
        if (deploys.length === 0) {
          expect(() => parseCloudflareDeployedVersion(output)).toThrow('does not identify a deployed Worker version');
        } else {
          expect(parseCloudflareDeployedVersion(output)).toBe(deploys.at(-1)!.versionId);
        }
      }),
      { numRuns: 200, seed: 20261213 },
    );
  });
});
