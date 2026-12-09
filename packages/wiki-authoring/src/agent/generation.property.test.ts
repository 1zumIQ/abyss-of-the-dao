import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  allocateWikiGenerationLanes,
  wikiGenerationWorkflowInputCodec,
  type WikiGenerationWorkflowInput,
} from '@daoyuan/wiki-authoring/agent/generation';

/** The design's shipped bounds: 64 entries per conversation, four Agents per package, twelve per v1 group. */
const GROUP_LIMIT = 64;
const LANE_LIMIT = 4;
const V1_GROUP_LIMIT = 12;

const entryId = (number: number) => `019b1022-8a8e-7a86-96e8-${number.toString(16).padStart(12, '0')}`;
const ids = (count: number) => Array.from({ length: count }, (_, index) => entryId(index + 1));

describe('allocateWikiGenerationLanes', () => {
  it('for every release of up to 1,100 entries, deals as few even groups of at most 64 as hold them round at most four lanes, in release order', () => {
    for (let count = 0; count <= 1_100; count += 1) {
      const entries = ids(count);
      const lanes = allocateWikiGenerationLanes(entries);
      const groupCount = lanes.reduce((total, groups) => total + groups.length, 0);
      // Group i sits on lane i mod lanes, so reading groups in that order restores the release order.
      const groups = Array.from({ length: groupCount }, (_, index) => lanes[index % lanes.length]![Math.floor(index / lanes.length)]!);
      const sizes = groups.map((group) => group.length);

      expect(groups.flat()).toEqual(entries);
      expect(groupCount).toBe(Math.ceil(count / GROUP_LIMIT));
      expect(lanes).toHaveLength(Math.min(LANE_LIMIT, groupCount));
      if (count > 0) {
        expect(Math.min(...sizes)).toBeGreaterThan(0);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(GROUP_LIMIT);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('wikiGenerationWorkflowInputCodec', () => {
  const uuidArb = fc.uuid({ version: 7 });
  const groupsArb = fc.array(
    fc.oneof(
      fc.integer({ min: 1, max: V1_GROUP_LIMIT }),
      fc.integer({ min: V1_GROUP_LIMIT + 1, max: GROUP_LIMIT }),
      fc.constantFrom(1, V1_GROUP_LIMIT, V1_GROUP_LIMIT + 1, GROUP_LIMIT),
    ).chain((size) => fc.uniqueArray(uuidArb, { minLength: size, maxLength: size })),
    { minLength: 1, maxLength: 4 },
  );
  const inputArb: fc.Arbitrary<WikiGenerationWorkflowInput> = fc.record({
    runId: uuidArb,
    lane: fc.integer({ min: 0, max: LANE_LIMIT - 1 }),
    packageId: fc.constantFrom('dlc:daoyuan.pack', 'mod:pub_v1_0123456789abcdef0123456789abcdef.other'),
    releaseId: uuidArb,
    version: fc.constantFrom('1.2.0', '0.1.0-beta.1'),
    actorProfileId: fc.option(uuidArb, { nil: null }),
    groups: groupsArb,
    rewrite: fc.boolean(),
    // Absent or true, as the start writes it.
    review: fc.constant(true as const),
  }, { requiredKeys: ['runId', 'lane', 'packageId', 'releaseId', 'version', 'actorProfileId', 'groups', 'rewrite'] });

  it('decodes what it writes, writing the shipped v1 exactly when no group exceeds twelve and nothing asks for review', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const encoded = wikiGenerationWorkflowInputCodec.encode(input);
        const fitsV1 = input.review === undefined && input.groups.every((group) => group.length <= V1_GROUP_LIMIT);

        expect(encoded.schemaVersion).toBe(fitsV1 ? 1 : 2);
        expect(wikiGenerationWorkflowInputCodec.decodeJson(JSON.stringify(encoded)).data).toEqual(input);
      }),
      { numRuns: 150, seed: 20261215 },
    );
  });
});
