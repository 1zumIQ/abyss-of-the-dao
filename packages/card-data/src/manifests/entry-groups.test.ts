import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_CORE_ID,
  cardManifestDataSchemaV2,
  planCardEntryGroupSwitches,
  summarizeCardEntryGroup,
  type CardEntryGroupMemberState,
  type CardManifestData,
} from '@daoyuan/domain/card-manifest';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

import { loadPublishedCardCoreSnapshot } from './published';

const { coreVersions: CHARACTER_POOL_CORE_VERSIONS, componentIds, members } =
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
const GENERATED_ENTRY_IDS = new Set<string>(members.map(({ generatedEntryId }) => generatedEntryId));

function requireGroup(card: CardManifestData, groupId: string) {
  const group = card.entryGroups.find(({ id }) => id === groupId);
  if (!group) throw new Error(`Missing Entry Group ${groupId} in ${card.coreVersion}`);
  return group;
}

/** Each member as an unmodified card shows it: its switch at its default, editable and available. */
function membersAtDefaults(card: CardManifestData, groupId: string): CardEntryGroupMemberState[] {
  const entriesById = new Map(card.entries.map((entry) => [entry.entryId, entry] as const));
  return requireGroup(card, groupId).memberEntryIds.map((entryId) => {
    const entry = entriesById.get(entryId);
    if (!entry) throw new Error(`Unknown member ${entryId}`);
    return { entryId, enabled: entry.defaultEnabled, editable: true, effectiveDefault: entry.defaultEnabled };
  });
}

function applySwitches(
  members: readonly CardEntryGroupMemberState[],
  edits: readonly Readonly<{ entryId: string; enabled: boolean }>[],
): CardEntryGroupMemberState[] {
  const next = new Map(edits.map(({ entryId, enabled }) => [entryId, enabled] as const));
  return members.map((member) => ({ ...member, enabled: next.get(member.entryId) ?? member.enabled }));
}

describe.each(CARD_MANIFEST_CORE_VERSIONS)('the published card %s as the single core', (coreVersion) => {
  it('normalizes to core-owned, source-backed entries and Entry Groups', async () => {
    const { card } = await loadPublishedCardCoreSnapshot(coreVersion);

    expect(cardManifestDataSchemaV2.parse(card)).toEqual(card);
    expect(card.coreVersion).toBe(coreVersion);
    expect(card.entries.length).toBeGreaterThan(0);
    expect(card.entries.every(({ provenance }) => provenance === 'source-backed')).toBe(true);
    expect(card.entries.filter(({ entryId }) => GENERATED_ENTRY_IDS.has(entryId))).toEqual([]);
    // The core owns every entry; no group is the core or a former injection implementation.
    expect(card.entryGroups.map(({ id }) => id)).not.toContain(DAOYUAN_CORE_ID);
    expect(card.entryGroups.map(({ id }) => id)).not.toContain(componentIds.workshop);
    const entryIds = new Set(card.entries.map(({ entryId }) => entryId));
    for (const group of card.entryGroups) {
      expect(group.memberEntryIds.length).toBeGreaterThan(0);
      expect(group.memberEntryIds.every((entryId) => entryIds.has(entryId))).toBe(true);
    }
  });

  it('lists the eight source character-pool Regex as the legacy injection group exactly when it has pools', async () => {
    const { card } = await loadPublishedCardCoreSnapshot(coreVersion);
    const legacy = card.entryGroups.find(({ id }) => id === componentIds.legacy);

    if ((CHARACTER_POOL_CORE_VERSIONS as readonly string[]).includes(coreVersion)) {
      expect(legacy?.memberEntryIds).toEqual(members.map(({ sourceEntryId }) => sourceEntryId));
      const entriesById = new Map(card.entries.map((entry) => [entry.entryId, entry] as const));
      for (const { sourceEntryId } of members) {
        expect(entriesById.get(sourceEntryId)).toMatchObject({ kind: 'regex', provenance: 'source-backed' });
      }
    } else {
      expect(legacy).toBeUndefined();
    }
  });
});

describe('the Xuantian Entry Group of unmodified 5.6.0', () => {
  const XUANTIAN = 'daoyuan.realm.xuantian';

  it('has one default-on controller and nine default-off resources', async () => {
    const { card } = await loadPublishedCardCoreSnapshot('5.6.0');
    const members = membersAtDefaults(card, XUANTIAN);

    expect(members).toHaveLength(10);
    expect(members.filter(({ enabled }) => enabled)).toHaveLength(1);
    expect(members.filter(({ enabled }) => !enabled)).toHaveLength(9);
    expect(summarizeCardEntryGroup(members)).toEqual({
      enabledCount: 1,
      totalCount: 10,
      unavailableEntryIds: [],
      canEnableAll: true,
      canDisableAll: true,
      canRestoreDefaults: false,
    });
  });

  it('turns all ten on, and restoring defaults from all on leaves only the controller on', async () => {
    const { card } = await loadPublishedCardCoreSnapshot('5.6.0');
    const defaults = membersAtDefaults(card, XUANTIAN);
    const [controller] = defaults.filter(({ enabled }) => enabled);

    const turnAllOn = planCardEntryGroupSwitches('enable-all', defaults);
    expect(turnAllOn).toHaveLength(9);
    const allOn = applySwitches(defaults, turnAllOn);
    expect(summarizeCardEntryGroup(allOn).enabledCount).toBe(10);

    const restore = planCardEntryGroupSwitches('restore-defaults', allOn);
    expect(restore).toHaveLength(9);
    expect(restore.every(({ enabled }) => !enabled)).toBe(true);
    const restored = applySwitches(allOn, restore);
    expect(restored.filter(({ enabled }) => enabled).map(({ entryId }) => entryId))
      .toEqual([controller!.entryId]);
    expect(restored).toEqual(defaults);
  });
});
