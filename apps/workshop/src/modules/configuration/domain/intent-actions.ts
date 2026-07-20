import {
  configurationRootIntentDataSchemaV1,
  type ConfigurationResolvedClosureDataV1,
  type ConfigurationRootIntentDataV1,
} from './contracts';

import type { SelectedNodeRefV1 } from '@/modules/resolution/domain';

type RequestedPackage = ConfigurationRootIntentDataV1['packages'][number];
type PackageSelection = RequestedPackage['selection'];
type RequestedEntryPolicy = ConfigurationRootIntentDataV1['entryPolicies'][number];
type PreserveEntryPolicy = Extract<
  RequestedEntryPolicy['policy'],
  { kind: 'preserve-current' }
>;

export type ConfigurationNodeActionV1 = SelectedNodeRefV1 & Readonly<{
  enabled: boolean;
}>;

export type ConfigurationEntryActionV1 = Readonly<{
  owner: SelectedNodeRefV1;
  entryId: string;
  enabled: boolean;
}>;

function compareBinary(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function withSortedUnique<Value extends string>(values: readonly Value[]): Value[] {
  return [...new Set(values)].sort(compareBinary);
}

function withoutOwner(
  intent: ConfigurationRootIntentDataV1,
  ownerId: string,
): RequestedEntryPolicy[] {
  return intent.entryPolicies.filter(({ ownerId: currentOwnerId }) => (
    currentOwnerId !== ownerId
  ));
}

function currentPackage(
  closure: ConfigurationResolvedClosureDataV1,
  packageId: string,
) {
  return closure.packages.find(({ id }) => id === packageId)
    ?? closure.disabledPackages.find(({ id }) => id === packageId);
}

function isNodeEnabled(
  closure: ConfigurationResolvedClosureDataV1,
  node: SelectedNodeRefV1,
): boolean {
  return node.kind === 'component'
    ? closure.components.some(({ id, enabled }) => id === node.id && enabled)
    : closure.packages.some(({ id }) => id === node.id);
}

function parseIntent(
  input: ConfigurationRootIntentDataV1,
): ConfigurationRootIntentDataV1 {
  return configurationRootIntentDataSchemaV1.parse(input);
}

function resetEntryPolicy(ownerId: string): RequestedEntryPolicy {
  return { ownerId, policy: { kind: 'reset-to-defaults' } };
}

function pinSelection(selected: Readonly<{
  version: string;
  artifactSha256: string;
}>): PackageSelection {
  return {
    kind: 'pin',
    version: selected.version,
    artifactSha256: selected.artifactSha256,
  };
}

function requestedPackage(
  id: RequestedPackage['id'],
  selection: PackageSelection,
): RequestedPackage {
  return { id, selection };
}

/**
 * Creates the complete resolver intent for a node transition.
 *
 * Disabling keeps an immutable package source so every member can remain
 * explicitly off. Re-enabling that package pins the same release; a package
 * that has never been selected uses `solve`, allowing the server to choose the
 * highest compatible release exactly once. Both component and package enable
 * transitions deliberately reset entries to their immutable source defaults.
 */
export function applyConfigurationNodeAction(
  intent: ConfigurationRootIntentDataV1,
  closure: ConfigurationResolvedClosureDataV1,
  action: ConfigurationNodeActionV1,
): ConfigurationRootIntentDataV1 {
  const wasEnabled = isNodeEnabled(closure, action);
  if (wasEnabled === action.enabled) return parseIntent(intent);

  if (action.kind === 'component') {
    const component = closure.components.find(({ id }) => id === action.id);
    if (!component) throw new TypeError(`Unknown CardComponent: ${action.id}`);
    if (action.id === 'daoyuan.core') {
      throw new TypeError('The required daoyuan.core component cannot be disabled');
    }

    const entryPolicies = withoutOwner(intent, action.id);
    return parseIntent({
      ...intent,
      enabledComponentIds: action.enabled
        ? withSortedUnique([...intent.enabledComponentIds, action.id])
        : intent.enabledComponentIds.filter((id) => id !== action.id),
      disabledComponentIds: action.enabled
        ? intent.disabledComponentIds.filter((id) => id !== action.id)
        : withSortedUnique([...intent.disabledComponentIds, action.id]),
      entryPolicies: action.enabled
        ? [...entryPolicies, resetEntryPolicy(action.id)]
            .sort((left, right) => compareBinary(left.ownerId, right.ownerId))
        : entryPolicies,
    });
  }

  const selected = currentPackage(closure, action.id);
  if (!action.enabled && !selected) {
    throw new TypeError(`Unknown selected package: ${action.id}`);
  }
  const entryPolicies = withoutOwner(intent, action.id);
  const packages = intent.packages.filter(({ id }) => id !== action.id);
  const candidateSelections = intent.candidateSelections.filter(({ id }) => (
    id !== action.id
  ));
  const disabledPackages = intent.disabledPackages.filter(({ id }) => id !== action.id);

  if (action.enabled) {
    return parseIntent({
      ...intent,
      packages: [
        ...packages,
        requestedPackage(
          action.id,
          selected ? pinSelection(selected) : { kind: 'solve' },
        ),
      ].sort((left, right) => compareBinary(left.id, right.id)),
      candidateSelections,
      disabledPackages,
      entryPolicies: [...entryPolicies, resetEntryPolicy(action.id)]
        .sort((left, right) => compareBinary(left.ownerId, right.ownerId)),
    });
  }

  return parseIntent({
    ...intent,
    packages,
    candidateSelections,
    disabledPackages: [...disabledPackages, {
      id: action.id,
      version: selected!.version,
      artifactSha256: selected!.artifactSha256,
    }].sort((left, right) => compareBinary(left.id, right.id)),
    entryPolicies,
  });
}

/**
 * Updates one ManagedEntry while carrying a complete, source-bound state set
 * for its owner. No graph field is changed by this operation.
 */
export function applyConfigurationEntryAction(
  intent: ConfigurationRootIntentDataV1,
  closure: ConfigurationResolvedClosureDataV1,
  action: ConfigurationEntryActionV1,
): ConfigurationRootIntentDataV1 {
  if (!isNodeEnabled(closure, action.owner)) {
    throw new TypeError(`Cannot edit entries for disabled node: ${action.owner.id}`);
  }

  const ownerEntries = closure.entryStates
    .filter(({ owner }) => (
      owner.kind === action.owner.kind && owner.id === action.owner.id
    ));
  if (!ownerEntries.some(({ entryId }) => entryId === action.entryId)) {
    throw new TypeError(`Unknown ManagedEntry: ${action.entryId}`);
  }

  const source: PreserveEntryPolicy['source'] = action.owner.kind === 'component'
    ? {
        kind: 'component' as const,
        coreVersion: closure.core.version,
        cardManifestHash: closure.core.cardManifestHash,
      }
    : (() => {
        const workshopPackage = closure.packages.find(({ id }) => id === action.owner.id);
        if (!workshopPackage) {
          throw new TypeError(`Unknown active package: ${action.owner.id}`);
        }
        return {
          kind: 'package' as const,
          version: workshopPackage.version,
          artifactSha256: workshopPackage.artifactSha256,
        };
      })();

  const entryPolicies = withoutOwner(intent, action.owner.id);
  const policy: PreserveEntryPolicy = {
    kind: 'preserve-current',
    source,
    entries: ownerEntries.map(({ entryId, enabled }) => ({
      entryId,
      enabled: entryId === action.entryId ? action.enabled : enabled,
    })).sort((left, right) => compareBinary(left.entryId, right.entryId)),
  };
  const nextPolicy: RequestedEntryPolicy = {
    ownerId: action.owner.id,
    policy,
  };
  return parseIntent({
    ...intent,
    entryPolicies: [...entryPolicies, nextPolicy]
      .sort((left, right) => compareBinary(left.ownerId, right.ownerId)),
  });
}
