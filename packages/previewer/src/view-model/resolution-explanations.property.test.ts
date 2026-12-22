import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isWellFormedUnicode } from '@daoyuan/schema/text';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import {
  localPreviewResolutionReasonSchemaV1,
  type LocalPreviewResolutionReasonV1,
} from '@daoyuan/previewer/domain/resolution-reason';

import {
  localPreviewResolutionExplanationFactMaxLengthV1,
  localPreviewResolutionExplanationListLimitV1,
  localPreviewResolutionExplanationNameMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';
import {
  createLocalPreviewResolutionExplanationsV1,
  type LocalPreviewResolutionExplanationV1,
} from './resolution-explanations';

const PACKAGE_IDS = [
  'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.source_extension',
  'mod:pub_v1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.target_extension',
  'dlc:daoyuan.withdrawn_extension',
] as const;
// The solver names the card's one core and packages; card components only as the conflicts of ineligible releases.
const NODE_IDS = [...PACKAGE_IDS, 'daoyuan.core'] as const;
const COMPONENT_IDS = ['daoyuan.realm.immortal', 'daoyuan.regex.workshop_character_injection'] as const;

const version = fc.oneof(
  fc.constantFrom('1.0.0', '2.0.0', '3.1.4'),
  // Canonical releases long enough to need compaction.
  fc.tuple(
    fc.integer({ min: 1e14, max: Number.MAX_SAFE_INTEGER }),
    fc.integer({ min: 1e14, max: Number.MAX_SAFE_INTEGER }),
    fc.nat({ max: Number.MAX_SAFE_INTEGER }),
  ).map((parts) => parts.join('.')),
);
const range = fc.oneof(
  fc.constantFrom('^2.0.0', '>=1.0.0 <2.0.0'),
  fc.integer({ min: 4, max: 10 }).map((count) => Array.from({ length: count }, (_, index) => `>=${index}.0.0`).join(' ')),
);
const versions = fc.array(version, { maxLength: 6 });
const nodeId = fc.constantFrom(...NODE_IDS);

const reason: fc.Arbitrary<LocalPreviewResolutionReasonV1> = fc.oneof(
  fc.record({ kind: fc.constant('presence' as const), nodeId, requirement: fc.constantFrom('presence' as const, 'hard-pin' as const), allowedVersions: versions }),
  fc.record({ kind: fc.constant('dependency' as const), sourceNodeId: nodeId, sourceVersions: versions, targetNodeId: nodeId, ranges: fc.array(range, { maxLength: 5 }), allowedVersions: versions }),
  fc.record({ kind: fc.constant('conflict' as const), sourceNodeId: nodeId, sourceVersion: version, targetNodeId: nodeId, range, targetVersions: versions }),
  fc.record({ kind: fc.constant('no-versions' as const), nodeId, allowedVersions: versions }),
  fc.record({ kind: fc.constant('dependency-cycle' as const), nodeIds: fc.array(nodeId, { minLength: 1, maxLength: 6 }) }),
  fc.record({
    kind: fc.constant('release-ineligible' as const),
    nodeId: fc.constantFrom(...PACKAGE_IDS),
    version,
    componentIds: fc.array(fc.constantFrom(...COMPONENT_IDS), { minLength: 1, maxLength: 5 }),
  }),
);

/** Display names around the name bound, with astral characters at the cut. */
const displayName = fc.oneof(
  fc.string({ unit: 'grapheme', minLength: 1, maxLength: 80 }),
  fc.integer({ min: 0, max: 4 }).map((pad) => `${'名'.repeat(localPreviewResolutionExplanationNameMaxLengthV1 - 2 + pad)}😀😀`),
);

function registryIndex(sourceName: string, targetName: string, componentName: string): VerifiedPinnedRegistryIndexV1 {
  const releases = (name: string) => ['3.1.4', '2.0.0', '1.0.0'].map((releaseVersion) => ({ version: releaseVersion, displayName: name }));
  return deepFreezeLocalPreviewValue({
    sourceSchemaVersion: 2,
    identity: { bytes: new Uint8Array([0x7b]), byteLength: 1, sha256: '1'.repeat(64), canonicalJson: '{}' },
    current: {
      schemaVersion: 2,
      cardManifests: [{
        coreVersion: '5.3.0',
        components: [{ id: COMPONENT_IDS[0], displayName: componentName, dependencies: {}, conflicts: {} }],
      }],
      packages: [
        { packageId: PACKAGE_IDS[0], availability: 'available', releases: releases(sourceName) },
        { packageId: PACKAGE_IDS[1], availability: 'available', releases: releases(targetName) },
        { packageId: PACKAGE_IDS[2], availability: 'withdrawn', releases: [] },
      ],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

function texts(explanation: LocalPreviewResolutionExplanationV1): Readonly<{ names: string[]; facts: string[]; lists: { items: readonly string[]; total: number }[] }> {
  const names: string[] = [];
  const facts: string[] = [];
  const lists: { items: readonly string[]; total: number }[] = [];
  const visit = (value: unknown, key: string | null): void => {
    if (typeof value === 'string') {
      if (key === 'name') names.push(value);
      // A node ID links the item: bounded as IDs, not compacted as facts.
      else if (key === 'nodeId') expect(NODE_IDS.map((id) => `${id === 'daoyuan.core' ? 'core' : 'package'}:${id}`)).toContain(value);
      else if (key !== 'kind' && key !== 'subject') facts.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
      return;
    }
    if (typeof value === 'object' && value !== null) {
      if ('items' in value && 'total' in value) lists.push(value as { items: readonly string[]; total: number });
      // Component IDs are listed whole, as the conflict names them: bounded as IDs, not compacted as facts.
      if (key === 'components') {
        for (const id of (value as { items: readonly string[] }).items) expect(id.length).toBeLessThanOrEqual(160);
        return;
      }
      for (const [childKey, child] of Object.entries(value)) visit(child, childKey);
    }
  };
  visit(explanation, null);
  return { names, facts, lists };
}

describe('resolution explanations', () => {
  it('bounds every name, fact and list, keeps text well-formed and accounts for every reason', () => {
    const input = fc.record({
      reasons: fc.array(reason, { maxLength: 12 }),
      hardPins: fc.array(fc.record({ packageId: fc.constantFrom(...PACKAGE_IDS), version }), { maxLength: 2 }),
      exclusions: fc.subarray([...NODE_IDS]),
      names: fc.tuple(displayName, displayName, displayName),
      withIndex: fc.boolean(),
    });
    fc.assert(fc.property(input, ({ reasons, hardPins, exclusions, names, withIndex }) => {
      for (const value of reasons) expect(localPreviewResolutionReasonSchemaV1.safeParse(value).success).toBe(true);
      const explanations = createLocalPreviewResolutionExplanationsV1({
        reasons,
        hardPins,
        hardExclusions: exclusions.filter((id) => id.includes(':')),
        registryIndex: withIndex ? registryIndex(...names) : null,
      });

      expect(explanations.length).toBeLessThanOrEqual(localPreviewViewModelProfileV1.diagnosticExplanations);
      const hidden = explanations.filter((explanation) => explanation.kind === 'hidden');
      expect(hidden.length).toBeLessThanOrEqual(1);
      if (hidden.length === 1) {
        expect(explanations.at(-1)).toBe(hidden[0]);
        expect(explanations.length - 1 + (hidden[0] as { count: number }).count).toBe(reasons.length);
      } else {
        expect(explanations).toHaveLength(reasons.length);
      }
      for (const explanation of explanations) {
        const { names: shownNames, facts, lists } = texts(explanation);
        for (const name of shownNames) {
          expect(name.length).toBeLessThanOrEqual(localPreviewResolutionExplanationNameMaxLengthV1);
          expect(isWellFormedUnicode(name)).toBe(true);
        }
        for (const fact of facts) {
          expect(fact.length).toBeLessThanOrEqual(localPreviewResolutionExplanationFactMaxLengthV1);
          expect(isWellFormedUnicode(fact)).toBe(true);
        }
        for (const list of lists) {
          expect(list.items.length).toBeLessThanOrEqual(Math.min(list.total, localPreviewResolutionExplanationListLimitV1));
        }
      }
    }), { numRuns: 200, seed: 0x7e5_0105 });
  });
});
