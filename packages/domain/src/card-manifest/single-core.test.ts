import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_CURRENT_SCHEMA_VERSION,
  canonicalizeCardManifest,
  cardEntryGroupsOf,
  cardManifestCodec,
  cardManifestDataSchemaV2,
  computeCardManifestHash,
  computeDecodedCardManifestHash,
  decodePersistedCardManifest,
  normalizeCardManifest,
  type CardManifestData,
  type CardManifestDataV1,
} from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

const v1 = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
const [mvuUpdate, taoyou, statusbar] = v1.entries;
const MVU_UPDATE = 'daoyuan.worldbook.mvu_update';
const TAOYOU = 'daoyuan.character.桃幽';
const STATUSBAR = 'daoyuan.regex.mvu_statusbar';
const GENERATED = 'daoyuan.regex.mvu_statusbar.workshop';
const MOBILE = 'daoyuan.regex.mvu_statusbar_mobile';

function currentManifest(overrides: Partial<CardManifestData> = {}): CardManifestData {
  return {
    coreVersion: v1.coreVersion,
    source: v1.source,
    entries: v1.entries.flatMap((entry) => (entry.provenance === 'source-backed' ? [entry] : [])),
    entryGroups: [{
      id: 'daoyuan.worldbook.core.mvu',
      displayName: 'MVU',
      description: 'Variable updates and their status bar.',
      memberEntryIds: [MVU_UPDATE, STATUSBAR],
    }, {
      id: 'daoyuan.桃花灼灼',
      displayName: '桃花灼灼',
      description: '',
      // An entry may belong to several groups.
      memberEntryIds: [TAOYOU, MVU_UPDATE],
    }],
    ...overrides,
  };
}

/**
 * A v1 manifest as the shipped generator wrote it: a build-generated Workshop
 * Regex derived from a source Regex, in its own component and beside it.
 */
function v1WithGeneratedRegex(): CardManifestDataV1 {
  if (statusbar?.provenance !== 'source-backed' || statusbar.kind !== 'regex' || !statusbar.tavernRegex) {
    throw new Error('Expected the fixture status bar Regex');
  }
  const generated = {
    entryId: GENERATED,
    kind: 'regex' as const,
    provenance: 'build-generated' as const,
    defaultEnabled: statusbar.tavernRegex.enabled,
    derivedFromEntryId: STATUSBAR,
    tavernRegex: { ...statusbar.tavernRegex, replaceString: '<workshop />' },
  };
  // A second source Regex whose generated body shares its component.
  const mobileId = '7c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
  const mobile = {
    ...statusbar,
    entryId: MOBILE,
    sourceBinding: { ...statusbar.sourceBinding, sourceId: mobileId, sourceName: 'MVU状态栏手机' },
    tavernRegex: { ...statusbar.tavernRegex, id: mobileId, scriptName: 'MVU状态栏手机' },
  };
  const mobileGenerated = {
    ...generated,
    entryId: `${MOBILE}.workshop`,
    derivedFromEntryId: MOBILE,
    tavernRegex: { ...mobile.tavernRegex, replaceString: '<workshop />' },
  };
  return cardManifestCodec.encode({
    ...v1,
    components: [
      ...v1.components.map((component) => (
        component.id === 'daoyuan.regex.core.mvu.statusbar'
          ? { ...component, memberEntryIds: [...component.memberEntryIds, MOBILE, mobileGenerated.entryId] }
          : component
      )),
      {
        id: 'daoyuan.regex.workshop_character_injection',
        displayName: 'Workshop injection',
        description: '',
        required: false,
        memberEntryIds: [GENERATED],
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
      },
    ],
    entries: [...v1.entries, mobile, generated, mobileGenerated],
  }).data;
}

describe('CardManifest v2', () => {
  it('reads one core of source-backed entries and its Entry Groups', () => {
    const manifest = currentManifest();
    expect(cardManifestDataSchemaV2.parse(manifest)).toEqual(manifest);
  });

  it.each([
    ['a duplicate entry ID', { entries: [...currentManifest().entries, currentManifest().entries[0]!] }, ['entries', 3, 'entryId']],
    ['a source entry with two identities', {
      entries: [...currentManifest().entries, { ...mvuUpdate!, entryId: 'daoyuan.worldbook.mvu_update_alias' }],
    }, ['entries', 3, 'sourceBinding', 'sourceId']],
    ['a duplicate group ID', {
      entryGroups: [...currentManifest().entryGroups, currentManifest().entryGroups[0]!],
    }, ['entryGroups', 2, 'id']],
    ['a group member the card does not have', {
      entryGroups: [{ ...currentManifest().entryGroups[0]!, memberEntryIds: ['daoyuan.worldbook.不存在'] }],
    }, ['entryGroups', 0, 'memberEntryIds', 0]],
    ['a group with the core ID', {
      entryGroups: [{ ...currentManifest().entryGroups[0]!, id: 'daoyuan.core' }],
    }, ['entryGroups', 0, 'id']],
    ['a member listed twice in one group', {
      entryGroups: [{ ...currentManifest().entryGroups[0]!, memberEntryIds: [MVU_UPDATE, MVU_UPDATE] }],
    }, ['entryGroups', 0, 'memberEntryIds', 1]],
  ] as const)('rejects %s', (_name, overrides, path) => {
    const result = cardManifestDataSchemaV2.safeParse(currentManifest(overrides as unknown as Partial<CardManifestData>));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(path);
  });

  it('rejects an empty group, a component and a build-generated entry', () => {
    const generated = v1WithGeneratedRegex().entries.find(({ entryId }) => entryId === GENERATED);
    for (const invalid of [
      currentManifest({ entryGroups: [{ ...currentManifest().entryGroups[0]!, memberEntryIds: [] }] }),
      { ...currentManifest(), components: v1.components },
      { ...currentManifest(), entries: [...currentManifest().entries, generated] },
    ]) {
      expect(cardManifestDataSchemaV2.safeParse(invalid).success).toBe(false);
    }
  });

  it('admits each entry kind only from the entry-content version that introduced it', () => {
    const script = {
      entryId: 'daoyuan.script.wiki',
      kind: 'script' as const,
      provenance: 'source-backed' as const,
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'script' as const,
        sourceId: '5d7b1a43-0d9c-4f5e-9a4b-1f2e3d4c5b6a',
        sourceName: 'Wiki',
        contentHash: `sha256:${'e'.repeat(64)}`,
      },
    };
    const withScript = currentManifest({ entries: [...currentManifest().entries, script] });

    expect(cardManifestDataSchemaV2.safeParse(withScript).success).toBe(false);
    expect(cardManifestDataSchemaV2.safeParse({ ...withScript, contentVersion: 2 }).success).toBe(true);
  });

  it('lists the groups of an entry in manifest order', () => {
    expect(cardEntryGroupsOf(currentManifest(), MVU_UPDATE).map(({ id }) => id))
      .toEqual(['daoyuan.worldbook.core.mvu', 'daoyuan.桃花灼灼']);
    expect(cardEntryGroupsOf(currentManifest(), STATUSBAR).map(({ id }) => id))
      .toEqual(['daoyuan.worldbook.core.mvu']);
  });
});

describe('normalizing a shipped v1 CardManifest', () => {
  const normalized = normalizeCardManifest(decodePersistedCardManifest({
    schemaVersion: 1,
    data: v1WithGeneratedRegex(),
  }));

  it('keeps every source-backed entry and drops the build-generated ones', () => {
    expect(normalized.entries.map(({ entryId }) => entryId)).toEqual([MVU_UPDATE, TAOYOU, STATUSBAR, MOBILE]);
    expect(normalized.entries.slice(0, 3)).toEqual([mvuUpdate, taoyou, statusbar]);
    expect(normalized.entries.every(({ provenance }) => provenance === 'source-backed')).toBe(true);
  });

  it('seeds one Entry Group per component with source-backed members, keeping its identity', () => {
    expect(normalized.entryGroups).toEqual([
      { id: 'daoyuan.worldbook.core.mvu', displayName: 'daoyuan.worldbook.core.mvu', description: '', memberEntryIds: [MVU_UPDATE] },
      // The generated member of a mixed component disappears with its entry.
      { id: 'daoyuan.regex.core.mvu.statusbar', displayName: 'daoyuan.regex.core.mvu.statusbar', description: '', memberEntryIds: [STATUSBAR, MOBILE] },
      { id: 'daoyuan.桃花灼灼', displayName: 'daoyuan.桃花灼灼', description: '', memberEntryIds: [TAOYOU] },
    ]);
  });

  it('yields a valid single-core manifest', () => {
    expect(cardManifestDataSchemaV2.parse(normalized)).toEqual(normalized);
    expect(normalized).not.toHaveProperty('components');
  });

  it('reads a v2 manifest as published', () => {
    const manifest = currentManifest();
    expect(normalizeCardManifest(decodePersistedCardManifest({
      schemaVersion: CARD_MANIFEST_CURRENT_SCHEMA_VERSION,
      data: manifest,
    }))).toEqual(manifest);
  });
});

describe('CardManifest hash of the envelope as published', () => {
  const sha256 = (canonical: string) => `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;

  it('keeps the hash of a v1 envelope whatever its normalized form', async () => {
    const envelope = { schemaVersion: 1, data: v1WithGeneratedRegex() };
    const canonical = canonicalizeCardManifest(envelope);
    const hash = await computeCardManifestHash(envelope);

    expect(JSON.parse(canonical)).toEqual(envelope);
    expect(hash).toBe(sha256(canonical));
    await expect(computeDecodedCardManifestHash(decodePersistedCardManifest(envelope))).resolves.toBe(hash);
    // The same card published as v2 is a different manifest identity.
    await expect(computeCardManifestHash({
      schemaVersion: CARD_MANIFEST_CURRENT_SCHEMA_VERSION,
      data: normalizeCardManifest(decodePersistedCardManifest(envelope)),
    })).resolves.not.toBe(hash);
  });

  it('hashes a v2 envelope as published, schema version included', async () => {
    const envelope = { schemaVersion: CARD_MANIFEST_CURRENT_SCHEMA_VERSION, data: currentManifest() };
    const canonical = canonicalizeCardManifest(envelope);

    expect(JSON.parse(canonical)).toEqual(envelope);
    await expect(computeCardManifestHash(envelope)).resolves.toBe(sha256(canonical));
  });

  it('rejects an envelope version no writer published', () => {
    expect(() => decodePersistedCardManifest({ schemaVersion: 3, data: currentManifest() })).toThrow();
    expect(() => decodePersistedCardManifest({ schemaVersion: 1, data: currentManifest() })).toThrow();
  });
});
