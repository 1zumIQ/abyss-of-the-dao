/**
 * One member of an Entry Group as a configuration preview sees it. `enabled`
 * is the member's native switch in the previewed state, or null when the
 * entry cannot be located on the card (unavailable). `effectiveDefault` is the
 * author default after every installed patch to it.
 */
export type CardEntryGroupMemberState = Readonly<{
  entryId: string;
  enabled: boolean | null;
  editable: boolean;
  effectiveDefault: boolean;
}>;

export type CardEntryGroupSummary = Readonly<{
  enabledCount: number;
  totalCount: number;
  unavailableEntryIds: readonly string[];
}>;

/** The enabled count, total count and unavailable members a group shows. */
export function summarizeCardEntryGroup(
  members: readonly CardEntryGroupMemberState[],
): CardEntryGroupSummary {
  return {
    enabledCount: members.filter(({ enabled }) => enabled === true).length,
    totalCount: members.length,
    unavailableEntryIds: members.filter(({ enabled }) => enabled === null).map(({ entryId }) => entryId),
  };
}

export type CardEntryGroupAction = 'enable-all' | 'disable-all' | 'restore-defaults';

/**
 * The switch edits one group action previews: every editable, available
 * member whose switch differs from what the action sets. Turning all on or
 * off sets every such member; restoring defaults applies each member's own
 * effective default, so a default-off EJS resource stays off. The result is a
 * batch of ordinary switch edits: nothing about the group is ever persisted,
 * and editing one member afterwards changes only that switch.
 */
export function planCardEntryGroupSwitches(
  action: CardEntryGroupAction,
  members: readonly CardEntryGroupMemberState[],
): readonly Readonly<{ entryId: string; enabled: boolean }>[] {
  return members.flatMap((member) => {
    if (!member.editable || member.enabled === null) return [];
    const enabled = action === 'enable-all'
      ? true
      : action === 'disable-all' ? false : member.effectiveDefault;
    return enabled === member.enabled ? [] : [{ entryId: member.entryId, enabled }];
  });
}
