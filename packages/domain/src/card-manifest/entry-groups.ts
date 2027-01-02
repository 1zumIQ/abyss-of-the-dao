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
  /** This resource is read by a controller. Only an individual switch should activate it directly. */
  skipEnableAll?: boolean;
}>;

export type CardEntryGroupAction = 'enable-all' | 'disable-all' | 'restore-defaults';

/** The only rule for both offering an action and applying it. Null leaves the switch untouched. */
function switchChange(action: CardEntryGroupAction, member: CardEntryGroupMemberState) {
  if (!member.editable || member.enabled === null) return null;
  if (action === 'enable-all' && member.skipEnableAll) return null;
  const enabled = action === 'restore-defaults' ? member.effectiveDefault : action === 'enable-all';
  return enabled === member.enabled ? null : enabled;
}

export type CardEntryGroupSummary = Readonly<{
  enabledCount: number;
  totalCount: number;
  unavailableEntryIds: readonly string[];
  canEnableAll: boolean;
  canDisableAll: boolean;
  canRestoreDefaults: boolean;
}>;

/** Compute the available actions without building three lists of edits for every group. */
export function summarizeCardEntryGroup(members: readonly CardEntryGroupMemberState[]): CardEntryGroupSummary {
  const unavailableEntryIds: string[] = [];
  let enabledCount = 0;
  let canEnableAll = false;
  let canDisableAll = false;
  let canRestoreDefaults = false;
  for (const member of members) {
    if (member.enabled === null) unavailableEntryIds.push(member.entryId);
    if (member.enabled) enabledCount++;
    canEnableAll ||= switchChange('enable-all', member) !== null;
    canDisableAll ||= switchChange('disable-all', member) !== null;
    canRestoreDefaults ||= switchChange('restore-defaults', member) !== null;
  }
  return { enabledCount, totalCount: members.length, unavailableEntryIds, canEnableAll, canDisableAll, canRestoreDefaults };
}

/** Group actions produce ordinary switch edits. No group selection is persisted. */
export function planCardEntryGroupSwitches(
  action: CardEntryGroupAction,
  members: readonly CardEntryGroupMemberState[],
): readonly Readonly<{ entryId: string; enabled: boolean }>[] {
  const edits = [];
  for (const member of members) {
    const enabled = switchChange(action, member);
    if (enabled !== null) edits.push({ entryId: member.entryId, enabled });
  }
  return edits;
}
