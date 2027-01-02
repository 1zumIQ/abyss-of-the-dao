import { describe, expect, it } from 'vitest';

import {
  planCardEntryGroupSwitches,
  summarizeCardEntryGroup,
  type CardEntryGroupAction,
  type CardEntryGroupMemberState,
} from '@daoyuan/domain/card-manifest';

const CONTROLLER = 'daoyuan.worldbook.玄天界';
const resources = Array.from({ length: 9 }, (_, index) => `daoyuan.worldbook.玄天界_${index + 1}`);

/** The Xuantian group of an unmodified card: one default-on controller and nine default-off EJS resources. */
function xuantian(enabled: (entryId: string) => boolean | null): CardEntryGroupMemberState[] {
  return [CONTROLLER, ...resources].map((entryId) => ({
    entryId,
    enabled: enabled(entryId),
    editable: true,
    effectiveDefault: entryId === CONTROLLER,
  }));
}

function apply(
  members: readonly CardEntryGroupMemberState[],
  edits: readonly Readonly<{ entryId: string; enabled: boolean }>[],
): CardEntryGroupMemberState[] {
  const next = new Map(edits.map(({ entryId, enabled }) => [entryId, enabled]));
  return members.map((member) => ({ ...member, enabled: next.get(member.entryId) ?? member.enabled }));
}

describe('Entry Group summary', () => {
  it('shows the enabled count, total count and unavailable members', () => {
    const members = xuantian((entryId) => (
      entryId === resources[8] ? null : entryId === CONTROLLER || entryId === resources[0]
    ));
    expect(summarizeCardEntryGroup(members)).toEqual({
      enabledCount: 2,
      totalCount: 10,
      unavailableEntryIds: [resources[8]],
      canEnableAll: true,
      canDisableAll: true,
      canRestoreDefaults: true,
    });
  });
});

describe('Entry Group actions', () => {
  const allOff = xuantian(() => false);

  it('turns all ten members on', () => {
    const after = apply(allOff, planCardEntryGroupSwitches('enable-all', allOff));
    expect(summarizeCardEntryGroup(after).enabledCount).toBe(10);
  });

  it('skips controlled directories only when turning the group on', () => {
    const directory = { ...allOff[1]!, skipEnableAll: true };
    expect(planCardEntryGroupSwitches('enable-all', [directory, allOff[2]!])).toEqual([
      { entryId: resources[1], enabled: true },
    ]);
    const on = { ...directory, enabled: true };
    expect(planCardEntryGroupSwitches('enable-all', [on])).toEqual([]);
    for (const action of ['disable-all', 'restore-defaults'] as const) {
      expect(planCardEntryGroupSwitches(action, [on])).toEqual([{ entryId: directory.entryId, enabled: false }]);
    }
  });

  it('turns every member off', () => {
    const allOn = xuantian(() => true);
    expect(planCardEntryGroupSwitches('disable-all', allOn))
      .toEqual([CONTROLLER, ...resources].map((entryId) => ({ entryId, enabled: false })));
  });

  it('restores defaults: the controller on, the resources off and still available', () => {
    const someOn = xuantian((entryId) => entryId === resources[2]);
    expect(planCardEntryGroupSwitches('restore-defaults', someOn)).toEqual([
      { entryId: CONTROLLER, enabled: true },
      { entryId: resources[2], enabled: false },
    ]);
  });

  it('restores the effective default an installed patch sets', () => {
    const patched = allOff.map((member) => (
      member.entryId === resources[0] ? { ...member, effectiveDefault: true } : member
    ));
    expect(planCardEntryGroupSwitches('restore-defaults', patched)).toEqual([
      { entryId: CONTROLLER, enabled: true },
      { entryId: resources[0], enabled: true },
    ]);
  });

  it.each(['enable-all', 'disable-all', 'restore-defaults'] satisfies CardEntryGroupAction[])(
    '%s leaves unavailable and non-editable members untouched',
    (action) => {
      const members = xuantian(() => false).map((member, index) => (
        index === 1 ? { ...member, enabled: null }
          : index === 2 ? { ...member, editable: false, enabled: action !== 'enable-all' }
            : member
      ));
      const touched = planCardEntryGroupSwitches(action, members).map(({ entryId }) => entryId);
      expect(touched).not.toContain(resources[0]);
      expect(touched).not.toContain(resources[1]);
    },
  );

  it('lets a single edit after a group action change only that member', () => {
    const afterGroup = apply(allOff, planCardEntryGroupSwitches('enable-all', allOff));
    const afterEdit = apply(afterGroup, [{ entryId: resources[4]!, enabled: false }]);

    expect(summarizeCardEntryGroup(afterEdit).enabledCount).toBe(9);
    // The group keeps no state of its own: it is read back from its members.
    expect(planCardEntryGroupSwitches('enable-all', afterEdit)).toEqual([{ entryId: resources[4], enabled: true }]);
  });
});
