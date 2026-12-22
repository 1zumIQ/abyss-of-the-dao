import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import { WORKSHOP_TAVERN_PROTOCOL_LIMITS, workshopTavernMigrationSwitchesSchema } from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import {
  builtinEntryIdSchema,
  cardEntryGroupSchemaV1,
  DAOYUAN_CORE_ID,
  planCardEntryGroupSwitches,
  type CardEntryGroupMemberState,
} from '@daoyuan/domain/card-manifest';
import { z } from 'zod';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindSchemaAt,
} from '@daoyuan/domain/entry-content';

import { REGISTRY_PREVIEW_MAX_RELEASES } from '@daoyuan/domain/registry/snapshot';
import {
  entryIdSchema,
  sha256Schema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { cardDlcs, injectionId, injectionForCard, isBuiltinDlc, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualCoreV1,
  type LocalPreviewActualEntryV1,
  type LocalPreviewActualPackageV1,
  type LocalPreviewActualStateV1,
} from './actual-state';
import {
  resolveLocalEntryEffectiveEnabledV1,
  type LocalExecutionGatesV1,
} from './local-snapshot';
import {
  LOCAL_PREVIEW_RESOLUTION_REASON_LIMIT_V1,
  localPreviewResolutionReasonSchemaV1,
  type LocalPreviewResolutionReasonV1,
} from './resolution-reason';

const managedEntryIdSchema = z.union([
  entryIdSchema,
  builtinEntryIdSchema.min(1).max(160),
]);
export const actionIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);

export const localPreviewResolutionDiagnosticCodes = [
  'DEPENDENCY_UNSATISFIABLE',
  'DEPENDENCY_CONFLICT',
  'DEPENDENCY_CYCLE',
  'HARD_EXCLUSION_REQUIRED',
  'HARD_PIN_UNAVAILABLE',
  'RELEASE_INELIGIBLE',
  'RESOLUTION_RESULT_INVALID',
] as const;

export type LocalPreviewResolutionDiagnosticCode =
  typeof localPreviewResolutionDiagnosticCodes[number];

const localPreviewResolutionIncompleteReasons = [
  'cancelled',
  'resource-exhausted',
  'network-incomplete',
  'client-profile-limit-exceeded',
  'resolution-incomplete',
] as const;

type LocalPreviewResolutionIncompleteReason =
  typeof localPreviewResolutionIncompleteReasons[number];

export type LocalPreviewProposedEntryV1 = Pick<LocalPreviewActualEntryV1,
  'entryId' | 'kind' | 'enabled' | 'effectiveEnabled'
> & Readonly<{
  /** The effective author default: the published one after every selected patch to it. */
  defaultEnabled: boolean | null;
  /** Whether this exact proposed entry can be changed without guessing a local source. */
  editable: boolean;
  /** Kept only while a removal is pending in this preview. */
  enabledBeforeRemoval?: boolean;
  source: 'actual' | 'release-default';
}>;

/**
 * The card's single core in a proposal. It is always present for an exact
 * card. Its native switches and selected built-in DLCs can change.
 */
export type LocalPreviewProposedCoreV1 = Pick<LocalPreviewActualCoreV1, 'kind' | 'id' | 'version' | 'installedBuiltinDlcs'> & Readonly<{
  /**
   * The built-in DLCs the recorded membership or the user selects: the roots
   * of every solve. `installedBuiltinDlcs` is the solved membership, which adds
   * the built-ins a dependency pulled in and drops inherited bundles set aside
   * for a conflict. Absent, the two are the same.
   */
  selectedBuiltinDlcs?: readonly string[];
  entries: readonly LocalPreviewProposedEntryV1[];
}>;

export function selectedBuiltinDlcs(core: LocalPreviewProposedCoreV1 | null): readonly string[] {
  return core?.selectedBuiltinDlcs ?? core?.installedBuiltinDlcs ?? [];
}

/** Record a membership and its roots, keeping the roots only where they differ. */
function withBuiltinMembership(
  core: LocalPreviewProposedCoreV1,
  installed: Iterable<string>,
  selected: Iterable<string>,
): LocalPreviewProposedCoreV1 {
  const { selectedBuiltinDlcs: _selected, ...rest } = core;
  const installedBuiltinDlcs = [...new Set(installed)].sort(compareUtf16CodeUnits);
  const roots = [...new Set(selected)].sort(compareUtf16CodeUnits);
  return {
    ...rest,
    installedBuiltinDlcs,
    ...(!canonicalJsonEquals(roots, installedBuiltinDlcs) && { selectedBuiltinDlcs: roots }),
  };
}

export const packageProvenanceSchema = z.enum(['actual', 'user', 'solver']);
export type LocalPreviewPackageProvenanceV1 = z.infer<typeof packageProvenanceSchema>;

export const packageAvailabilitySchema = z.enum([
  'available', 'yanked', 'withdrawn', 'not-in-snapshot', 'artifact-mismatch', 'unresolved',
]);

export type LocalPreviewProposedPackageV1 = Pick<LocalPreviewActualPackageV1,
  'kind' | 'id' | 'packageType' | 'installationOwnership'
> & Readonly<{
  version: string | null;
  artifactSha256: string | null;
  availability: z.infer<typeof packageAvailabilitySchema>;
  entries: readonly LocalPreviewProposedEntryV1[];
  provenance: LocalPreviewPackageProvenanceV1;
}>;

type LocalPreviewPackageHardPinV1 = Readonly<Pick<LocalPreviewResolvedPackageSelectionV1, 'packageId' | 'version'>>;

/** An automatic pool can serve the card directly even when no other package requires it. */
export function isAutomaticDependency(pkg: LocalPreviewProposedPackageV1) {
  return pkg.installationOwnership === 'automatic' && pkg.id !== WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
}

function manualSelection(installed: boolean) {
  return { installationOwnership: 'manual', provenance: installed ? 'actual' : 'user' } as const;
}

export type LocalPreviewProposalResolutionStateV1 =
  | Readonly<{
    status: 'unchecked' | 'resolved';
    diagnosticCodes: readonly LocalPreviewResolutionDiagnosticCode[];
    incompleteReason: null;
  }>
  | Readonly<{
    status: 'unsatisfiable';
    diagnosticCodes: readonly LocalPreviewResolutionDiagnosticCode[];
    incompleteReason: null;
    reasons: readonly LocalPreviewResolutionReasonV1[];
  }>
  | Readonly<{
    status: 'incomplete';
    diagnosticCodes: readonly LocalPreviewResolutionDiagnosticCode[];
    incompleteReason: LocalPreviewResolutionIncompleteReason;
  }>;

export const localPreviewBundleSchema = z.object({
  packageId: z.string().max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier),
  /** The card's name for a preinstalled bundle; null for Workshop Injection, which the UI names. */
  displayName: z.string().nullable(),
  installed: z.boolean(),
  entries: z.array(z.object({
    entryId: z.string().max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier),
    name: z.string(),
    enabled: z.boolean().nullable(),
    editable: z.boolean(),
  })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

export type LocalPreviewBundle = ReadonlyData<z.infer<typeof localPreviewBundleSchema>>;

export const poolPlanSchema = z.enum(['suggested', 'static']);

export type LocalPreviewProposalSnapshotV1 = Readonly<{
  poolPlan?: z.infer<typeof poolPlanSchema>;
  actual: LocalPreviewActualStateV1 | null;
  core: LocalPreviewProposedCoreV1 | null;
  packages: readonly LocalPreviewProposedPackageV1[];
  hardPins: readonly LocalPreviewPackageHardPinV1[];
  hardExclusions: readonly string[];
  resolution: LocalPreviewProposalResolutionStateV1;
}>;

type LocalPreviewProposalUndoFrameV1 = Readonly<{
  actionId: string;
  before: LocalPreviewProposalSnapshotV1;
}>;

export type LocalPreviewProposalStateV1 = LocalPreviewProposalSnapshotV1 & Readonly<{
  sessionRevision: number;
  usedActionIds: readonly string[];
  undoStack: readonly LocalPreviewProposalUndoFrameV1[];
}>;

// A proposal installs a release, so it names only the physical entries the
// host installs: its additions. A replacement owns no entry or switch.
const exactReleaseEntrySchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  kind: installableWorkshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  defaultEnabled: z.boolean(),
});

const localPreviewResolvedPackageSelectionSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
}).superRefine((release, context) => {
  if (workshopPackageTypeOf(release.packageId) !== release.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match its ID namespace',
    });
  }
});

const localPreviewExactReleaseSchemaV1 = localPreviewResolvedPackageSelectionSchemaV1.safeExtend({
  entries: z.array(exactReleaseEntrySchemaV1),
}).superRefine((release, context) => {
  const ids = release.entries.map(({ entryId }) => entryId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: 'custom',
      path: ['entries'],
      message: 'Exact release entry IDs must be unique',
    });
  }
});

export type LocalPreviewExactReleaseV1 = z.infer<
  typeof localPreviewExactReleaseSchemaV1
>;

export type LocalPreviewResolvedPackageSelectionV1 = z.infer<
  typeof localPreviewResolvedPackageSelectionSchemaV1
>;

const resolutionDiagnosticCodeSchema = z.enum(localPreviewResolutionDiagnosticCodes);
const stableDiagnosticCodesSchema = z.array(resolutionDiagnosticCodeSchema);

export const localPreviewResolutionResultSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('resolved'),
    packages: z.array(localPreviewResolvedPackageSelectionSchemaV1),
    loadOrder: z.array(z.string()).optional(),
    diagnosticCodes: stableDiagnosticCodesSchema,
  }),
  z.strictObject({
    status: z.literal('unsatisfiable'),
    packages: z.array(z.never()).max(0),
    diagnosticCodes: stableDiagnosticCodesSchema.min(1),
    reasons: z.array(localPreviewResolutionReasonSchemaV1)
      .min(1)
      .max(LOCAL_PREVIEW_RESOLUTION_REASON_LIMIT_V1),
  }),
  z.strictObject({
    status: z.literal('incomplete'),
    packages: z.array(z.never()).max(0),
    diagnosticCodes: stableDiagnosticCodesSchema,
    reason: z.enum(localPreviewResolutionIncompleteReasons),
  }),
]);

export type LocalPreviewResolutionResultV1 = z.infer<
  typeof localPreviewResolutionResultSchemaV1
>;

export const localPreviewResolutionRequestSchemaV1 = z.strictObject({
  actionId: actionIdSchema,
  sessionRevision: z.number().int().nonnegative().safe(),
  operation: z.enum(['reconcile', 'repair']),
  coreVersion: packageVersionSchema.nullable(),
  packages: z.array(z.strictObject({
    packageId: packageIdSchemaV1,
    installedPreference: packageVersionSchema.nullable(),
    proposedVersion: packageVersionSchema.nullable(),
    hardPin: packageVersionSchema.nullable(),
    provenance: packageProvenanceSchema,
  })).max(10_000),
  hardExclusions: z.array(packageIdSchemaV1).max(10_000),
}).superRefine((request, context) => {
  for (const [key, values] of [
    ['packages', request.packages.map(({ packageId }) => packageId)],
    ['hardExclusions', request.hardExclusions],
  ] as const) {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', path: [key], message: `${key} must be unique` });
    }
  }
});

export type LocalPreviewResolutionRequestV1 = z.infer<
  typeof localPreviewResolutionRequestSchemaV1
>;

/** A thin, public-facts-only port for the browser-local Rust/WASM adapter. */
export type LocalPreviewResolverPortV1 = Readonly<{
  resolve(request: LocalPreviewResolutionRequestV1):
    Promise<LocalPreviewResolutionResultV1>;
}>;

const localPreviewReleaseDefaultsResultSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.object({
      status: z.literal('complete'),
      releases: z.array(localPreviewExactReleaseSchemaV1),
      /**
       * Built-in entries whose selected patches change their author default.
       * Release entries already carry their effective default.
       */
      coreDefaults: z.array(z.strictObject({
        entryId: managedEntryIdSchema,
        defaultEnabled: z.boolean(),
      })).default([]),
    }).transform(({ status, releases, coreDefaults }) => ({
      status, releases,
      defaults: new Map(coreDefaults.map(({ entryId, defaultEnabled }) =>
        [workshopEntryPatchTargetKey({ packageId: DAOYUAN_CORE_ID, entryId }), defaultEnabled])),
    })),
    z.object({
      status: z.literal('incomplete'),
      releases: z.array(z.never()).max(0),
      reason: z.enum([
        'cancelled',
        'network-incomplete',
        'client-profile-limit-exceeded',
        'resolution-incomplete',
      ]),
    }),
  ],
);

export type LocalPreviewReleaseDefaultsResultV1 = z.infer<
  typeof localPreviewReleaseDefaultsResultSchemaV1
>;

/** Authenticated ReleaseDocument hydration stays outside the WASM solver port. */
type LocalPreviewReleaseDefaultsPortV1 = Readonly<{
  hydrate(selections: readonly LocalPreviewResolvedPackageSelectionV1[]):
    Promise<z.input<typeof localPreviewReleaseDefaultsResultSchemaV1>>;
}>;

const addPackageActionSchemaV1 = z.strictObject({
  kind: z.literal('add-package'),
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
});
const pinPackageActionSchemaV1 = z.strictObject({
  kind: z.literal('pin-package'),
  selection: localPreviewResolvedPackageSelectionSchemaV1,
});
const removePackageActionSchemaV1 = z.strictObject({
  kind: z.literal('remove-package'),
  packageId: packageIdSchemaV1,
  // Cancelling a manual add leaves the package available to other roots.
  allowAsDependency: z.literal(true).optional(),
});
const unlockPackageActionSchemaV1 = z.strictObject({
  kind: z.literal('unlock-package'),
  packageId: packageIdSchemaV1,
});

/** The package actions a batch folds, in order, before its one solve. */
const localPreviewPackageBatchMemberSchemaV1 = z.discriminatedUnion('kind', [
  addPackageActionSchemaV1,
  pinPackageActionSchemaV1,
  removePackageActionSchemaV1,
  unlockPackageActionSchemaV1,
]);

export type LocalPreviewPackageBatchMemberV1 = z.infer<
  typeof localPreviewPackageBatchMemberSchemaV1
>;

const localPreviewProposalActionSchemaV1 = z.discriminatedUnion('kind', [
  ...localPreviewPackageBatchMemberSchemaV1.options,
  z.strictObject({
    kind: z.literal('select-exact-release'),
    release: localPreviewExactReleaseSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('package-batch'),
    actions: z.array(localPreviewPackageBatchMemberSchemaV1)
      .min(1)
      .max(REGISTRY_PREVIEW_MAX_RELEASES)
      .refine((actions) => new Set(actions.map(packageBatchMemberId)).size === actions.length),
  }),
  z.strictObject({ kind: z.literal('repair') }),
]);

export type LocalPreviewProposalActionV1 = z.infer<
  typeof localPreviewProposalActionSchemaV1
>;

/**
 * Direct switch mutations that remain meaningful for unsupported cards.
 *
 * This is intentionally a separate lineage from `LocalPreviewProposalActionV1`:
 * the latter represents actions followed by a resolver commit, while this
 * contract is the narrow no-candidate-search path permitted for an
 * `unsupported-card` and must leave the proposal in `resolution-incomplete`.
 */
const coreOwnerSchema = z.object({ kind: z.literal('core'), id: z.literal(DAOYUAN_CORE_ID) });
const packageOwnerSchema = z.object({ kind: z.literal('package'), id: packageIdSchemaV1 });
const entryOwnerSchema = z.discriminatedUnion('kind', [coreOwnerSchema, packageOwnerSchema]);

export const localPreviewDirectSwitchActionSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('set-owner-activation'),
      target: packageOwnerSchema,
      enabled: z.boolean(),
    }),
    z.object({
      kind: z.literal('set-entry-enabled'),
      owner: entryOwnerSchema,
      entryId: managedEntryIdSchema,
      enabled: z.boolean(),
    }),
    z.object({
      kind: z.literal('reset-node-switch-defaults'),
      target: entryOwnerSchema,
    }),
    z.object({
      kind: z.literal('reset-entry-switch-default'),
      owner: entryOwnerSchema,
      entryId: managedEntryIdSchema,
    }),
    /**
     * One Entry Group batch: the ordinary switch edits the group action
     * plans. Nothing about the group itself is kept.
     */
    z.object({
      kind: z.literal('apply-entry-group'),
      groupId: cardEntryGroupSchemaV1.shape.id,
      action: z.enum(['enable-all', 'disable-all', 'restore-defaults']),
    }),
    z.object({
      kind: z.literal('migrate-switches'),
      switches: workshopTavernMigrationSwitchesSchema,
    }),
  ],
);

export type LocalPreviewDirectSwitchActionV1 = z.infer<
  typeof localPreviewDirectSwitchActionSchemaV1
>;

type LocalPreviewProposalInvariantErrorCode =
  | 'ACTION_INVALID'
  | 'ACTION_ID_REUSED'
  | 'CARD_CONTEXT_UNSUPPORTED'
  | 'NODE_UNKNOWN'
  | 'PACKAGE_ALREADY_SELECTED'
  | 'NODE_REQUIRED'
  | 'NODE_NOT_EDITABLE'
  | 'ENTRY_UNKNOWN'
  | 'ENTRY_NOT_EDITABLE'
  | 'RESOLUTION_RESULT_INVALID';

export class LocalPreviewProposalInvariantError extends Error {
  constructor(readonly code: LocalPreviewProposalInvariantErrorCode, options?: ErrorOptions) {
    super('Local preview proposal invariant failed', options);
    this.name = 'LocalPreviewProposalInvariantError';
  }
}

function fail(code: LocalPreviewProposalInvariantErrorCode): never {
  throw new LocalPreviewProposalInvariantError(code);
}

const unknownExecutionGates: LocalExecutionGatesV1 = Object.freeze({
  regexExecution: null,
  scriptExecution: null,
});

function executionGates(
  actual: LocalPreviewActualStateV1 | null | undefined,
): LocalExecutionGatesV1 {
  return actual ?? unknownExecutionGates;
}

function withProposedEntryEnabled(
  entry: LocalPreviewProposedEntryV1,
  enabled: boolean | null,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedEntryV1 {
  const effectiveEnabled = resolveLocalEntryEffectiveEnabledV1(entry.kind, enabled, execution);
  if (entry.enabled === enabled && entry.effectiveEnabled === effectiveEnabled) return entry;
  return Object.freeze({ ...entry, enabled, effectiveEnabled });
}

function withProposedPackageExecution(
  pkg: LocalPreviewProposedPackageV1,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedPackageV1 {
  return Object.freeze({
    ...pkg,
    entries: Object.freeze(pkg.entries.map((entry) => (
      withProposedEntryEnabled(entry, entry.enabled, execution)
    ))),
  });
}

function stableDiagnosticCodes(
  codes: readonly LocalPreviewResolutionDiagnosticCode[],
): readonly LocalPreviewResolutionDiagnosticCode[] {
  const order = new Map(localPreviewResolutionDiagnosticCodes.map((code, index) => (
    [code, index] as const
  )));
  return Object.freeze([...new Set(codes)].sort((left, right) => (
    order.get(left)! - order.get(right)!
  )));
}

function uncheckedResolution(): LocalPreviewProposalResolutionStateV1 {
  return Object.freeze({
    status: 'unchecked',
    diagnosticCodes: Object.freeze([]),
    incompleteReason: null,
  });
}

function snapshot(state: LocalPreviewProposalStateV1): LocalPreviewProposalSnapshotV1 {
  const { sessionRevision: _revision, usedActionIds: _actions, undoStack: _undo, ...selection } = state;
  return Object.freeze(selection);
}

function proposedEntryFromActual(
  entry: LocalPreviewActualEntryV1,
  execution: LocalExecutionGatesV1,
  owner: 'core' | 'package',
): LocalPreviewProposedEntryV1 {
  const editable = entry.enabled !== null && (entry.bindingStatus === 'exact'
    || entry.bindingStatus === 'modified'
    || entry.bindingStatus === 'recognized'
    || (owner === 'core' && entry.bindingStatus === 'unverified'));
  return Object.freeze({
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    effectiveEnabled: resolveLocalEntryEffectiveEnabledV1(
      entry.kind,
      entry.enabled,
      execution,
    ),
    defaultEnabled: entry.defaultEnabled,
    editable,
    source: 'actual',
  });
}

function proposedCoreFromActual(
  core: LocalPreviewActualCoreV1,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedCoreV1 {
  const proposed: LocalPreviewProposedCoreV1 = {
    kind: 'core',
    id: DAOYUAN_CORE_ID,
    version: core.version,
    entries: Object.freeze(core.entries.map((entry) => (
      proposedEntryFromActual(entry, execution, 'core')
    ))),
  };
  const installed = core.installedBuiltinDlcs;
  if (installed === undefined) return Object.freeze(proposed);
  // A built-in only a dependency required is no root: it leaves with its last dependent.
  const automatic = new Set(core.automaticBuiltinDlcs);
  return Object.freeze(withBuiltinMembership(proposed, installed, installed.filter(id => !automatic.has(id))));
}

/** The installed built-ins no root selects: a dependency pulled them in. */
export function automaticBuiltinDlcs(core: LocalPreviewProposedCoreV1 | null): readonly string[] {
  const roots = new Set(selectedBuiltinDlcs(core));
  return (core?.installedBuiltinDlcs ?? []).filter(id => !roots.has(id));
}

function proposedPackageFromActual(
  pkg: LocalPreviewActualPackageV1,
  actual: LocalPreviewActualStateV1,
): LocalPreviewProposedPackageV1 {
  const execution: LocalExecutionGatesV1 = actual;
  // Capture's recovery diagnostic supplies the ledger provenance; recognized
  // defaults come from the authenticated release used by actual-state.
  const recoverMissing = actual.coverage.managedWorldbooks
    && actual.diagnostics.some(({ code }) => (
      code === 'TAVERN_INSTALLATION_RECOVERY_REQUIRED'
    ))
    && !pkg.diagnostics.some(({ effect }) => effect === 'blocking')
    && pkg.selectedRelease?.availability === 'available'
    && pkg.selectedRelease.artifactSha256 !== null;
  return Object.freeze({
    kind: 'package',
    id: pkg.id,
    packageType: pkg.packageType,
    version: pkg.selectedRelease?.version ?? null,
    artifactSha256: pkg.selectedRelease?.artifactSha256 ?? null,
    availability: pkg.selectedRelease?.availability ?? 'unresolved',
    installationOwnership: pkg.installationOwnership,
    entries: Object.freeze(pkg.entries.map((entry) => {
      const proposed = proposedEntryFromActual(entry, execution, 'package');
      return recoverMissing
        && entry.bindingStatus === 'recognized'
        && entry.enabled === null
        && entry.defaultEnabled !== null
        && entry.diagnostics.length === 0
        ? withProposedEntryEnabled({
            ...proposed,
            editable: true,
            source: 'release-default',
          }, entry.defaultEnabled, execution)
        : proposed;
    })),
    provenance: 'actual',
  });
}

function createState(input: LocalPreviewProposalStateV1): LocalPreviewProposalStateV1 {
  if (!Number.isSafeInteger(input.sessionRevision) || input.sessionRevision < 0) {
    fail('RESOLUTION_RESULT_INVALID');
  }
  return deepFreezeLocalPreviewValue(input);
}

export function commitLocalPreviewProposal(
  before: LocalPreviewProposalStateV1,
  actionId: string,
  next: LocalPreviewProposalSnapshotV1,
  recordUndo = true,
): LocalPreviewProposalStateV1 {
  return createState({
    ...next,
    sessionRevision: before.sessionRevision + 1,
    usedActionIds: [...before.usedActionIds, actionId],
    undoStack: recordUndo ? [...before.undoStack, { actionId, before: snapshot(before) }] : before.undoStack,
  });
}

/** Project logical membership onto the original primary-book switches. */
function projectBundleSwitches(
  actual: LocalPreviewActualStateV1 | null,
  core: LocalPreviewProposedCoreV1 | null,
  pendingRemoval = false,
): LocalPreviewProposedCoreV1 | null {
  const owners = actual?.core?.bundleOwners;
  if (!owners || !actual?.core || !core) return core;
  const selected = new Set(core.installedBuiltinDlcs);
  const originals = workshopEntriesById(actual.core.entries);
  return {
    ...core,
    entries: core.entries.map(entry => {
      const owner = owners[entry.entryId];
      if (!owner) return entry;
      if (!selected.has(owner.packageId)) {
        return {
          ...withProposedEntryEnabled(entry, entry.enabled === null ? null : false, actual),
          ...(pendingRemoval && entry.editable && entry.enabled !== null && { enabledBeforeRemoval: entry.enabled }),
          editable: false,
        };
      }
      if (entry.editable) return entry;
      const original = originals.get(entry.entryId);
      if (!original || !proposedEntryFromActual(original, actual, 'core').editable) return entry;
      const { enabledBeforeRemoval, ...rest } = entry;
      return { ...withProposedEntryEnabled(rest, enabledBeforeRemoval ?? entry.defaultEnabled, actual), editable: true };
    }),
  };
}

export function createLocalPreviewProposalStateV1(
  actual: LocalPreviewActualStateV1 | null = null,
): LocalPreviewProposalStateV1 {
  const core = actual?.core ? proposedCoreFromActual(actual.core, actual) : null;
  const packages = actual?.packages.map(pkg => proposedPackageFromActual(pkg, actual)) ?? [];
  return createState({
    actual,
    core: projectBundleSwitches(actual, core),
    packages,
    hardPins: [],
    hardExclusions: [],
    resolution: uncheckedResolution(),
    sessionRevision: 0,
    usedActionIds: [],
    undoStack: [],
  });
}

function releaseFromProposedPackage(
  pkg: LocalPreviewProposedPackageV1,
): LocalPreviewExactReleaseV1 | null {
  if (pkg.version === null || pkg.artifactSha256 === null) return null;
  const entries = pkg.entries.flatMap((entry) => (
    entry.kind === 'unknown' || entry.defaultEnabled === null
      ? []
      : [{
          entryId: entry.entryId,
          kind: entry.kind,
          defaultEnabled: entry.defaultEnabled,
        }]
  ));
  return {
    packageId: pkg.id,
    packageType: pkg.packageType,
    version: pkg.version,
    artifactSha256: pkg.artifactSha256,
    entries,
  };
}

/**
 * Rebases one exact PackageRelease by stable entryId. Existing switches are
 * carried, new entries use release defaults, and removed entries disappear.
 */
export function rebaseLocalPreviewExactReleaseV1(
  current: LocalPreviewProposedPackageV1 | null,
  target: LocalPreviewExactReleaseV1,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedPackageV1 {
  const currentEntries = new Map((current?.entries ?? []).map((entry) => (
    [entry.entryId, entry] as const
  )));
  const exactCurrentRelease = current?.id === target.packageId
    && current.packageType === target.packageType
    && current.version === target.version
    && current.artifactSha256 === target.artifactSha256;
  const entries = Object.freeze([...target.entries]
    .sort((left, right) => compareUtf16CodeUnits(left.entryId, right.entryId))
    .map((entry): LocalPreviewProposedEntryV1 => {
      const currentEntry = currentEntries.get(entry.entryId);
      const carriesObservedActualSwitch = exactCurrentRelease
        && currentEntry?.source === 'actual'
        && currentEntry.kind === entry.kind
        && typeof currentEntry.enabled === 'boolean';
      const carriesLocalSwitch = currentEntry?.editable === true
        || carriesObservedActualSwitch;
      const enabled = carriesLocalSwitch
        ? currentEntry.enabled ?? entry.defaultEnabled
        : entry.defaultEnabled;
      return Object.freeze({
        entryId: entry.entryId,
        kind: entry.kind,
        enabled,
        effectiveEnabled: resolveLocalEntryEffectiveEnabledV1(
          entry.kind,
          enabled,
          execution,
        ),
        defaultEnabled: entry.defaultEnabled,
        editable: carriesObservedActualSwitch
          ? currentEntry.editable
          : true,
        source: carriesLocalSwitch
          ? currentEntry.source
          : 'release-default',
      });
    }));
  return Object.freeze({
    kind: 'package',
    id: target.packageId,
    packageType: target.packageType,
    version: target.version,
    artifactSha256: target.artifactSha256,
    availability: 'available',
    installationOwnership: current?.installationOwnership ?? 'automatic',
    entries,
    provenance: current?.provenance ?? 'solver',
  });
}

/**
 * First card selection rebases existing package intent onto real local state.
 * Replacing an already selected card starts a fresh session epoch and drops all
 * adjustments, pins, exclusions, and undo frames.
 */
export function selectLocalPreviewActualStateV1(
  state: LocalPreviewProposalStateV1,
  actual: LocalPreviewActualStateV1,
): LocalPreviewProposalStateV1 {
  const base = createLocalPreviewProposalStateV1(actual);
  if (state.actual !== null) {
    return createState({
      ...snapshot(base),
      sessionRevision: state.sessionRevision + 1,
      usedActionIds: state.usedActionIds,
      undoStack: [],
    });
  }

  const priorPackages = new Map(state.packages.map((pkg) => [pkg.id, pkg] as const));
  const pins = new Map(state.hardPins.map((pin) => [pin.packageId, pin] as const));
  const excluded = new Set(state.hardExclusions);
  const merged = base.packages.filter(({ id }) => !excluded.has(id)).map((actualPackage) => {
    const prior = priorPackages.get(actualPackage.id);
    priorPackages.delete(actualPackage.id);
    const pin = pins.get(actualPackage.id);
    if (!prior || !pin || prior.version === null || prior.version === actualPackage.version) {
      return actualPackage;
    }
    const target = releaseFromProposedPackage(prior);
    if (!target) return actualPackage;
    return rebaseLocalPreviewExactReleaseV1(actualPackage, target, actual);
  });

  const packages = [
    ...merged,
    ...[...priorPackages.values()].map(pkg => withProposedPackageExecution(pkg, actual)),
  ];
  return createState({
    actual,
    core: projectBundleSwitches(actual, base.core),
    packages,
    hardPins: state.hardPins,
    hardExclusions: state.hardExclusions,
    resolution: uncheckedResolution(),
    sessionRevision: state.sessionRevision + 1,
    usedActionIds: state.usedActionIds,
    // Undo snapshots from the no-card epoch cannot safely restore card state.
    undoStack: [],
  });
}

/**
 * Replaces the provisional, Index-only actual baseline with its authenticated
 * ReleaseDocument-backed form before any post-import user action can run.
 */
export function hydrateLocalPreviewActualStateV1(
  state: LocalPreviewProposalStateV1,
  actual: LocalPreviewActualStateV1,
): LocalPreviewProposalStateV1 {
  if (state.actual === null || state.undoStack.length > 0) {
    fail('RESOLUTION_RESULT_INVALID');
  }
  const provisional = createState({
    ...snapshot(state),
    actual: null,
    sessionRevision: state.sessionRevision,
    usedActionIds: state.usedActionIds,
    undoStack: [],
  });
  return selectLocalPreviewActualStateV1(provisional, actual);
}

function replacePackage(
  packages: readonly LocalPreviewProposedPackageV1[],
  replacement: LocalPreviewProposedPackageV1,
): readonly LocalPreviewProposedPackageV1[] {
  return Object.freeze([
    ...packages.filter(({ id }) => id !== replacement.id),
    replacement,
  ].sort((left, right) => compareUtf16CodeUnits(left.id, right.id)));
}

function isEntrySwitchEditable(entry: LocalPreviewProposedEntryV1): boolean {
  return entry.editable && entry.enabled !== null
    && entry.defaultEnabled !== null && entry.kind !== 'unknown';
}

function requireEditableEntries(
  entries: readonly LocalPreviewProposedEntryV1[],
): void {
  if (entries.length === 0 || !entries.every(isEntrySwitchEditable)) {
    fail('NODE_NOT_EDITABLE');
  }
}

type EntryOwnerRef = Readonly<z.infer<typeof entryOwnerSchema>>;
type EntryCollections = Pick<LocalPreviewProposalSnapshotV1, 'core' | 'packages'>;

function ownerEntries(state: EntryCollections, owner: EntryOwnerRef): readonly LocalPreviewProposedEntryV1[] {
  const current = owner.kind === 'core'
    ? (state.core?.id === owner.id ? state.core : undefined)
    : state.packages.find(({ id }) => id === owner.id);
  if (!current) fail('NODE_UNKNOWN');
  return current.entries;
}

function replaceOwnerEntries(
  state: EntryCollections,
  owner: EntryOwnerRef,
  update: (
    entries: readonly LocalPreviewProposedEntryV1[],
  ) => readonly LocalPreviewProposedEntryV1[],
): EntryCollections {
  const entries = Object.freeze(update(ownerEntries(state, owner)));
  return owner.kind === 'core'
    ? { core: Object.freeze({ ...state.core!, entries }), packages: state.packages }
    : {
        core: state.core,
        packages: state.packages.map((pkg) => (
          pkg.id === owner.id ? Object.freeze({ ...pkg, entries }) : pkg
        )),
      };
}

/** The members of one Entry Group as the proposal currently has them. */
export function localPreviewEntryGroupMembersV1(
  state: Pick<LocalPreviewProposalSnapshotV1, 'actual' | 'core'>,
  groupId: string,
): readonly CardEntryGroupMemberState[] | null {
  const group = state.actual?.core?.entryGroups.find(({ id }) => id === groupId);
  if (group === undefined || state.core === null) return null;
  const entries = workshopEntriesById(state.core.entries);
  return Object.freeze(group.memberEntryIds.map((entryId) => {
    const entry = entries.get(entryId);
    return Object.freeze({
      entryId,
      enabled: entry?.enabled ?? null,
      editable: entry !== undefined && isEntrySwitchEditable(entry),
      effectiveDefault: entry?.defaultEnabled ?? false,
    });
  }));
}

type PackageSelectionDraft = Pick<LocalPreviewProposalSnapshotV1, 'core' | 'packages' | 'hardPins' | 'hardExclusions'>;

function packageBatchMemberId(action: LocalPreviewPackageBatchMemberV1): string {
  return action.kind === 'pin-package' ? action.selection.packageId : action.packageId;
}

function explicitBuiltinAdditions(
  action: LocalPreviewProposalActionV1 | LocalPreviewDirectSwitchActionV1,
): ReadonlySet<string> {
  const actions = action.kind === 'package-batch' ? action.actions : [action];
  return new Set(actions.flatMap(item =>
    item.kind === 'add-package' && isBuiltinDlc(item.packageId) ? [item.packageId] : []));
}

/** Apply a batch in order, materializing its lists only once for the solver. */
export function applyLocalPreviewPackageActionsV1(
  state: LocalPreviewProposalSnapshotV1,
  actions: readonly LocalPreviewPackageBatchMemberV1[],
): PackageSelectionDraft {
  const actual = new Map(state.actual?.packages.map((pkg) => [pkg.id, pkg]));
  let packages = new Map(state.packages.map((pkg) => [pkg.id, pkg]));
  const pins = new Map(state.hardPins.map((pin) => [pin.packageId, pin]));
  const exclusions = new Set(state.hardExclusions);
  const builtins = new Set(Object.values(state.actual?.core?.bundleOwners ?? {}).map(owner => owner.packageId));
  if (state.core && injectionForCard(state.core.version)) builtins.add(injectionId);
  const selectedBuiltins = new Set(selectedBuiltinDlcs(state.core));
  const installedBuiltins = new Set(state.core?.installedBuiltinDlcs);
  // Pinning sorts the selection. Later additions retain their insertion order.
  let lastPin: LocalPreviewPackageBatchMemberV1 | undefined;
  for (const action of actions) if (action.kind === 'pin-package') lastPin = action;
  for (const action of actions) {
    const id = packageBatchMemberId(action);
    if (builtins.has(id) && !packages.has(id)) {
      if (action.kind === 'add-package') {
        selectedBuiltins.add(id);
        installedBuiltins.add(id);
        exclusions.delete(id);
      } else if (action.kind === 'remove-package') {
        selectedBuiltins.delete(id);
        installedBuiltins.delete(id);
        if (!action.allowAsDependency) exclusions.add(id);
      } else fail('ACTION_INVALID');
      continue;
    }
    const current = packages.get(id);
    switch (action.kind) {
      case 'add-package': {
        if (current) fail('PACKAGE_ALREADY_SELECTED');
        const installed = actual.get(id);
        if (installed && installed.packageType !== action.packageType) fail('RESOLUTION_RESULT_INVALID');
        packages.set(id, installed && state.actual
          ? proposedPackageFromActual(installed, state.actual)
          : {
              kind: 'package',
              id,
              packageType: action.packageType,
              version: null,
              artifactSha256: null,
              availability: 'unresolved',
              ...manualSelection(false),
              entries: [],
            });
        exclusions.delete(id);
        break;
      }
      case 'pin-package': {
        const { version, artifactSha256, packageType } = action.selection;
        packages.set(id, {
          kind: 'package',
          id,
          packageType,
          version,
          artifactSha256,
          availability: 'available',
          ...manualSelection(actual.has(id)),
          entries: current?.entries ?? [],
        });
        if (action === lastPin) {
          packages = new Map([...packages].sort(([left], [right]) => compareUtf16CodeUnits(left, right)));
        }
        pins.set(id, { packageId: id, version });
        exclusions.delete(id);
        break;
      }
      case 'remove-package':
        if (!current) fail('NODE_UNKNOWN');
        packages.delete(id);
        pins.delete(id);
        if (!action.allowAsDependency) exclusions.add(id);
        break;
      case 'unlock-package':
        if (!current) fail('NODE_UNKNOWN');
        // An unlocked user choice stays a root even when it first arrived through a dependency.
        if (current.provenance === 'solver') packages.set(id, { ...current, ...manualSelection(false) });
        pins.delete(id);
        break;
    }
  }
  return {
    core: state.core && builtins.size
      ? withBuiltinMembership(state.core, installedBuiltins, selectedBuiltins)
      : state.core,
    packages: [...packages.values()],
    hardPins: [...pins.values()].sort((a, b) => compareUtf16CodeUnits(a.packageId, b.packageId)),
    hardExclusions: [...exclusions].sort(compareUtf16CodeUnits),
  };
}

function applyDirectAction(
  state: LocalPreviewProposalStateV1,
  action: LocalPreviewProposalActionV1 | LocalPreviewDirectSwitchActionV1,
): LocalPreviewProposalSnapshotV1 {
  let core = state.core;
  let packages = state.packages;
  let hardPins = state.hardPins;
  let hardExclusions = state.hardExclusions;
  const execution = executionGates(state.actual);

  switch (action.kind) {
    case 'add-package':
    case 'pin-package':
    case 'remove-package':
    case 'unlock-package':
    case 'package-batch':
      ({ core, packages, hardPins, hardExclusions } = applyLocalPreviewPackageActionsV1(
        state,
        action.kind === 'package-batch' ? action.actions : [action],
      ));
      break;
    case 'select-exact-release': {
      const current = packages.find(({ id }) => id === action.release.packageId) ?? null;
      const migrated = rebaseLocalPreviewExactReleaseV1(
        current,
        action.release,
        execution,
      );
      packages = replacePackage(packages, Object.freeze({
        ...migrated,
        ...manualSelection(state.actual?.packages.some(({ id }) => id === migrated.id) === true),
      }));
      hardPins = Object.freeze([
        ...hardPins.filter(({ packageId }) => packageId !== action.release.packageId),
        Object.freeze({
          packageId: action.release.packageId,
          version: action.release.version,
        }),
      ].sort((a, b) => compareUtf16CodeUnits(a.packageId, b.packageId)));
      hardExclusions = hardExclusions.filter((id) => id !== action.release.packageId);
      break;
    }
    case 'set-owner-activation': {
      if (action.target.kind !== 'package') fail('ACTION_INVALID');
      const current = packages.find(({ id }) => id === action.target.id);
      if (!current) fail('NODE_UNKNOWN');
      requireEditableEntries(current.entries);
      const entries = Object.freeze(current.entries.map((entry) => (
        withProposedEntryEnabled(
          entry,
          action.enabled ? entry.defaultEnabled : false,
          execution,
        )
      )));
      packages = packages.map((pkg) => pkg.id === current.id
        ? Object.freeze({ ...pkg, entries })
        : pkg);
      break;
    }
    case 'set-entry-enabled': {
      const entry = ownerEntries({ core, packages }, action.owner)
        .find(({ entryId }) => entryId === action.entryId);
      if (!entry) fail('ENTRY_UNKNOWN');
      if (!isEntrySwitchEditable(entry)) {
        fail('ENTRY_NOT_EDITABLE');
      }
      ({ core, packages } = replaceOwnerEntries(
        { core, packages },
        action.owner,
        (entries) => entries.map((candidate) => (
          candidate.entryId === action.entryId
            ? withProposedEntryEnabled(
                candidate,
                action.enabled,
                execution,
              )
            : candidate
        )),
      ));
      break;
    }
    case 'reset-node-switch-defaults': {
      const owner = action.target;
      if (!ownerEntries({ core, packages }, owner).some(isEntrySwitchEditable)) fail('NODE_NOT_EDITABLE');
      ({ core, packages } = replaceOwnerEntries(
        { core, packages },
        owner,
        (entries) => entries.map((entry) => isEntrySwitchEditable(entry) ? withProposedEntryEnabled(
          entry,
          entry.defaultEnabled,
          execution,
        ) : entry),
      ));
      break;
    }
    case 'reset-entry-switch-default': {
      const owner = action.owner;
      const entry = ownerEntries({ core, packages }, owner)
        .find(({ entryId }) => entryId === action.entryId);
      if (!entry) fail('ENTRY_UNKNOWN');
      if (!isEntrySwitchEditable(entry)) {
        fail('ENTRY_NOT_EDITABLE');
      }
      ({ core, packages } = replaceOwnerEntries(
        { core, packages },
        owner,
        (entries) => entries.map((candidate) => (
          candidate.entryId === action.entryId
            ? withProposedEntryEnabled(
                candidate,
                candidate.defaultEnabled,
                execution,
              )
            : candidate
        )),
      ));
      break;
    }
    case 'migrate-switches': {
      const actual = state.actual?.core;
      const edits = new Map<string, boolean>();
      for (const { entryId, enabled } of action.switches) {
        const owner = actual?.bundleOwners?.[entryId];
        if (owner && core?.installedBuiltinDlcs?.includes(owner.packageId)) edits.set(entryId, enabled);
      }
      if (edits.size === 0) break;
      ({ core, packages } = replaceOwnerEntries(
        { core, packages },
        { kind: 'core', id: DAOYUAN_CORE_ID },
        (entries) => entries.map(entry => {
          const enabled = edits.get(entry.entryId);
          return enabled === undefined || !isEntrySwitchEditable(entry) ? entry : withProposedEntryEnabled(entry, enabled, execution);
        }),
      ));
      break;
    }
    case 'apply-entry-group': {
      const members = localPreviewEntryGroupMembersV1({ actual: state.actual, core }, action.groupId);
      if (members === null) fail('NODE_UNKNOWN');
      if (!members.some(({ editable, enabled }) => editable && enabled !== null)) fail('NODE_NOT_EDITABLE');
      const edits = new Map(planCardEntryGroupSwitches(action.action, members).map(
        ({ entryId, enabled }) => [entryId, enabled] as const,
      ));
      ({ core, packages } = replaceOwnerEntries(
        { core, packages },
        { kind: 'core', id: DAOYUAN_CORE_ID },
        (entries) => entries.map((entry) => {
          const enabled = edits.get(entry.entryId);
          return enabled === undefined ? entry : withProposedEntryEnabled(entry, enabled, execution);
        }),
      ));
      break;
    }
    case 'repair':
      break;
    default:
      fail('ACTION_INVALID');
  }

  return deepFreezeLocalPreviewValue({
    actual: state.actual,
    core,
    packages,
    hardPins,
    hardExclusions,
    // A pool the user adds is no longer a suggestion, so a restored roster cannot drop it.
    poolPlan: explicitBuiltinAdditions(action).has(injectionId) ? undefined : state.poolPlan,
    resolution: uncheckedResolution(),
  }) as LocalPreviewProposalSnapshotV1;
}

/** Commits one runtime-only switch mutation without invoking candidate search. */
export function applyLocalPreviewDirectSwitchActionV1(
  state: LocalPreviewProposalStateV1,
  input: Readonly<{
    actionId: string;
    action: LocalPreviewDirectSwitchActionV1;
  }>,
): LocalPreviewProposalStateV1 {
  return commitLocalPreviewProposal(state, input.actionId, previewDirectSwitch(state, input));
}

/** Switches preserve the existing selection until the roster check decides whether to adjust it. */
export function previewDirectSwitch(
  state: LocalPreviewProposalStateV1,
  input: Parameters<typeof applyLocalPreviewDirectSwitchActionV1>[1],
): LocalPreviewProposalSnapshotV1 {
  const { actionId, action } = input;
  if (state.usedActionIds.includes(actionId)) fail('ACTION_ID_REUSED');
  return {
    ...applyDirectAction(state, action),
    poolPlan: state.poolPlan,
    resolution: state.actual?.cardContext === 'unsupported-card'
      ? Object.freeze({
          status: 'incomplete' as const,
          diagnosticCodes: Object.freeze([]),
          incompleteReason: 'resolution-incomplete' as const,
        })
      : state.resolution,
  };
}

function resolutionRequest(
  state: LocalPreviewProposalStateV1,
  direct: LocalPreviewProposalSnapshotV1,
  actionId: string,
  action: LocalPreviewProposalActionV1,
): LocalPreviewResolutionRequestV1 {
  const pins = new Map(direct.hardPins.map((pin) => [pin.packageId, pin.version] as const));
  const installed = new Map((direct.actual?.packages ?? []).map((pkg) => (
    [pkg.id, pkg.selectedRelease?.version ?? null] as const
  )));
  const builtins = new Set(Object.values(direct.actual?.core?.bundleOwners ?? {}).map(owner => owner.packageId));
  const roots = selectedBuiltinDlcs(direct.core);
  for (const id of roots) builtins.delete(id);
  return deepFreezeLocalPreviewValue({
    actionId,
    sessionRevision: state.sessionRevision + 1,
    operation: action.kind === 'repair' ? 'repair' : 'reconcile',
    coreVersion: direct.actual?.coreVersion ?? null,
    packages: [...roots.map(packageId => ({
      packageId, installedPreference: null, proposedVersion: direct.core!.version,
      hardPin: null, provenance: 'user' as const,
    })), ...direct.packages.map((pkg) => ({
      packageId: pkg.id,
      installedPreference: installed.get(pkg.id) ?? null,
      proposedVersion: pkg.version,
      hardPin: pins.get(pkg.id) ?? null,
      provenance: pkg.provenance,
    }))],
    hardExclusions: [...new Set([...direct.hardExclusions, ...builtins])],
  }) as LocalPreviewResolutionRequestV1;
}

function assertResolvedPackageSelections(
  direct: LocalPreviewProposalSnapshotV1,
  releases: readonly LocalPreviewResolvedPackageSelectionV1[],
): void {
  const byPackageId = new Map<string, LocalPreviewResolvedPackageSelectionV1>();
  for (const release of releases) {
    if (byPackageId.has(release.packageId)) fail('RESOLUTION_RESULT_INVALID');
    byPackageId.set(release.packageId, release);
  }
  for (const excluded of direct.hardExclusions) {
    if (byPackageId.has(excluded)) fail('RESOLUTION_RESULT_INVALID');
  }
  for (const pin of direct.hardPins) {
    if (byPackageId.get(pin.packageId)?.version !== pin.version) fail('RESOLUTION_RESULT_INVALID');
  }
  for (const pkg of direct.packages) {
    const selected = byPackageId.get(pkg.id);
    if (pkg.provenance === 'user' && !selected) fail('RESOLUTION_RESULT_INVALID');
    if (selected?.version === pkg.version && pkg.artifactSha256 !== null
      && selected.artifactSha256 !== pkg.artifactSha256) fail('RESOLUTION_RESULT_INVALID');
  }
  const excluded = new Set(direct.hardExclusions);
  for (const { id } of direct.actual?.packages ?? []) {
    if (id !== injectionId && !excluded.has(id) && !byPackageId.has(id)) fail('RESOLUTION_RESULT_INVALID');
  }
}

function assertHydratedReleaseDefaults(
  selections: readonly LocalPreviewResolvedPackageSelectionV1[],
  releases: readonly LocalPreviewExactReleaseV1[],
): void {
  const selectionsById = new Map(selections.map((selection) => (
    [selection.packageId, selection] as const
  )));
  for (const release of releases) {
    const selection = selectionsById.get(release.packageId);
    if (
      !selection
      || selection.packageType !== release.packageType
      || selection.version !== release.version
      || selection.artifactSha256 !== release.artifactSha256
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
    selectionsById.delete(release.packageId);
  }
  if (selectionsById.size) fail('RESOLUTION_RESULT_INVALID');
}

function applyResolvedSelection(
  direct: LocalPreviewProposalSnapshotV1,
  releases: readonly LocalPreviewExactReleaseV1[],
): readonly LocalPreviewProposedPackageV1[] {
  const currentById = new Map(direct.packages.map((pkg) => [pkg.id, pkg] as const));
  const execution = executionGates(direct.actual);
  return Object.freeze(releases.map(release =>
    rebaseLocalPreviewExactReleaseV1(currentById.get(release.packageId) ?? null, release, execution),
  ));
}

/**
 * The core with the effective defaults of the selected configuration: a
 * built-in entry's default is its published one unless a selected patch
 * changes it. Native switches are never changed here.
 */
function coreWithEffectiveDefaults(
  direct: LocalPreviewProposalSnapshotV1,
  defaults: ReadonlyMap<string, boolean>,
): LocalPreviewProposedCoreV1 | null {
  if (direct.core === null) return null;
  const published = new Map((direct.actual?.core?.entries ?? []).map((entry) => (
    [entry.entryId, entry.publishedDefaultEnabled ?? entry.defaultEnabled] as const
  )));
  return Object.freeze({
    ...direct.core,
    entries: Object.freeze(direct.core.entries.map((entry) => {
      const target = direct.actual?.core?.bundleOwners?.[entry.entryId]
        ?? { packageId: DAOYUAN_CORE_ID, entryId: entry.entryId };
      const defaultEnabled = defaults.get(workshopEntryPatchTargetKey(target))
        ?? published.get(entry.entryId) ?? entry.defaultEnabled;
      return defaultEnabled === entry.defaultEnabled ? entry : Object.freeze({ ...entry, defaultEnabled });
    })),
  });
}

export type TemporaryPackageConstraint = Readonly<{
  direct: LocalPreviewProposalSnapshotV1;
  action: Extract<LocalPreviewPackageBatchMemberV1, { kind: 'add-package' | 'pin-package' | 'remove-package' }>;
}>;

export type PreparedLocalPreviewProposalActionV1 = Readonly<{
  actionId: string;
  before: LocalPreviewProposalStateV1;
  direct: LocalPreviewProposalSnapshotV1;
  result: LocalPreviewResolutionResultV1;
}>;

/**
 * Runs candidate search without exposing or committing a partial selection.
 * The opaque result stays inside the Worker until its exact ReleaseDocuments
 * have been authenticated.
 */
export async function prepareLocalPreviewProposalActionV1(
  before: LocalPreviewProposalStateV1,
  input: Readonly<{
    actionId: string;
    resolver: LocalPreviewResolverPortV1;
    /** Built-in DLCs earlier actions explicitly added, which stay roots as the current action's do. */
    addedBuiltins?: Iterable<string>;
  } & ({ action: LocalPreviewProposalActionV1; direct?: never } | TemporaryPackageConstraint)>,
): Promise<PreparedLocalPreviewProposalActionV1> {
  const { actionId, action, resolver } = input;
  if (before.usedActionIds.includes(actionId)) fail('ACTION_ID_REUSED');
  if (before.actual?.cardContext === 'unsupported-card') fail('CARD_CONTEXT_UNSUPPORTED');
  const direct = input.direct ?? applyDirectAction(before, action);
  // A temporary pin or removal affects this solve alone. The committed snapshot keeps the user's choices.
  const selection = input.direct
    ? { ...direct, ...applyLocalPreviewPackageActionsV1(direct, [input.action]) }
    : direct;
  if (selection.packages.some(pkg => isBuiltinDlc(pkg.id)) || selection.hardPins.some(pin => isBuiltinDlc(pin.packageId))) {
    fail('RESOLUTION_RESULT_INVALID');
  }
  const request = resolutionRequest(before, selection, actionId, action);
  let result = await resolver.resolve(request);
  // Only propose removing conflicting inherited bundles. Explicit additions stay roots.
  // The solver reports one conflict per attempt, so exclude each in turn.
  if (result.status === 'unsatisfiable' && selection.actual?.core) {
    const inherited = selection.actual.core.installedBuiltinDlcs ?? [];
    const explicit = new Set([...explicitBuiltinAdditions(action), ...input.addedBuiltins ?? []]);
    const removable = new Set<string>();
    let attempt: LocalPreviewResolutionResultV1 = result;
    while (attempt.status === 'unsatisfiable' && removable.size < inherited.length) {
      const found = attempt.reasons.flatMap(reason =>
        reason.kind === 'conflict' && reason.targetNodeId !== injectionId && inherited.includes(reason.targetNodeId)
          && !explicit.has(reason.targetNodeId)
          && !removable.has(reason.targetNodeId) && selectedBuiltinDlcs(selection.core).includes(reason.targetNodeId)
          ? [reason.targetNodeId] : []);
      if (!found.length) break;
      for (const id of found) removable.add(id);
      attempt = await resolver.resolve({ ...request,
        packages: request.packages.filter(pkg => !removable.has(pkg.packageId)),
        hardExclusions: [...request.hardExclusions, ...removable],
      });
    }
    result = attempt;
  }
  if (result.status === 'resolved') assertResolvedPackageSelections(selection, result.packages);
  // The solved built-ins become the membership, which a legacy Ledger first records here.
  // The selection stays the roots, so a built-in a dependency pulled in and an
  // inherited bundle set aside for a conflict last only while their cause does.
  if (result.status === 'resolved' && result.loadOrder && direct.core && cardDlcs(direct.core.version).length) {
    const core = withBuiltinMembership(direct.core, result.loadOrder.filter(isBuiltinDlc), selectedBuiltinDlcs(direct.core));
    return { actionId, before, direct: { ...direct, core }, result };
  }
  return { actionId, before, direct, result };
}

/** Evaluate a selection without adding a second revision or undo frame for an optional solve. */
export function evaluateLocalPreviewSelection(
  { direct, result }: PreparedLocalPreviewProposalActionV1,
  hydrated: LocalPreviewReleaseDefaultsResultV1 | null,
): LocalPreviewProposalSnapshotV1 {
  if (result.status === 'resolved' && hydrated === null) {
    fail('RESOLUTION_RESULT_INVALID');
  }
  const diagnosticCodes = stableDiagnosticCodes(result.diagnosticCodes);
  const resolution: LocalPreviewProposalResolutionStateV1 = result.status === 'resolved'
    && hydrated?.status === 'incomplete'
    ? Object.freeze({
        status: 'incomplete',
        diagnosticCodes,
        incompleteReason: hydrated.reason,
      })
    : result.status === 'resolved'
    ? Object.freeze({ status: 'resolved', diagnosticCodes, incompleteReason: null })
    : result.status === 'unsatisfiable'
      ? Object.freeze({
          status: 'unsatisfiable',
          diagnosticCodes,
          incompleteReason: null,
          reasons: result.reasons,
        })
      : Object.freeze({
          status: 'incomplete',
          diagnosticCodes,
          incompleteReason: result.reason,
        });
  const packages = result.status === 'resolved' && hydrated?.status === 'complete'
    ? applyResolvedSelection(direct, hydrated.releases)
    : direct.packages;
  const core = result.status === 'resolved' && hydrated?.status === 'complete'
    ? coreWithEffectiveDefaults(direct, hydrated.defaults)
    : direct.core;
  return { ...direct, core: projectBundleSwitches(direct.actual, core, true), packages, resolution };
}

/** Executes one user action and commits one all-or-nothing resolver result. */
export async function executeLocalPreviewProposalActionV1(
  state: LocalPreviewProposalStateV1,
  input: Readonly<{
    actionId: string;
    action: LocalPreviewProposalActionV1;
    resolver: LocalPreviewResolverPortV1;
    releaseDefaults: LocalPreviewReleaseDefaultsPortV1;
  }>,
): Promise<LocalPreviewProposalStateV1> {
  const actionId = actionIdSchema.safeParse(input.actionId);
  const action = localPreviewProposalActionSchemaV1.safeParse(input.action);
  if (!actionId.success || !action.success) fail('ACTION_INVALID');
  const prepared = await prepareLocalPreviewProposalActionV1(state, {
    actionId: actionId.data, action: action.data, resolver: input.resolver,
  });
  const hydrated = prepared.result.status === 'resolved'
    ? localPreviewReleaseDefaultsResultSchemaV1.parse(await input.releaseDefaults.hydrate(prepared.result.packages))
    : null;
  if (hydrated?.status === 'complete') assertHydratedReleaseDefaults(prepared.result.packages, hydrated.releases);
  return commitLocalPreviewProposal(state, prepared.actionId, evaluateLocalPreviewSelection(prepared, hydrated));
}

/** Restores the whole prior action while advancing revision to stale old work. */
export function undoLocalPreviewProposalActionV1(
  state: LocalPreviewProposalStateV1,
): LocalPreviewProposalStateV1 {
  const frame = state.undoStack.at(-1);
  if (!frame) return state;
  return createState({
    ...frame.before,
    sessionRevision: state.sessionRevision + 1,
    usedActionIds: state.usedActionIds,
    undoStack: state.undoStack.slice(0, -1),
  });
}

function proposedEntryEqual(
  left: LocalPreviewProposedEntryV1,
  right: LocalPreviewProposedEntryV1,
): boolean {
  return left.entryId === right.entryId
    && left.kind === right.kind
    && left.enabled === right.enabled
    && left.effectiveEnabled === right.effectiveEnabled
    && left.defaultEnabled === right.defaultEnabled
    && left.enabledBeforeRemoval === right.enabledBeforeRemoval
    && left.editable === right.editable
    && left.source === right.source;
}

function proposedEntriesEqual(
  left: readonly LocalPreviewProposedEntryV1[],
  right: readonly LocalPreviewProposedEntryV1[],
): boolean {
  return left.length === right.length && left.every((entry, index) => (
    proposedEntryEqual(entry, right[index]!)
  ));
}

function proposedCoreEqual(
  left: LocalPreviewProposedCoreV1 | null,
  right: LocalPreviewProposedCoreV1 | null,
): boolean {
  if (left === null || right === null) return left === right;
  return left.version === right.version
    && canonicalJsonEquals(left.installedBuiltinDlcs ?? [], right.installedBuiltinDlcs ?? [])
    && canonicalJsonEquals(selectedBuiltinDlcs(left), selectedBuiltinDlcs(right))
    && proposedEntriesEqual(left.entries, right.entries);
}

function proposedPackageEqual(
  left: LocalPreviewProposedPackageV1,
  right: LocalPreviewProposedPackageV1,
): boolean {
  return left.kind === right.kind
    && left.id === right.id
    && left.packageType === right.packageType
    && left.version === right.version
    && left.artifactSha256 === right.artifactSha256
    && left.availability === right.availability
    && left.installationOwnership === right.installationOwnership
    && left.provenance === right.provenance
    && proposedEntriesEqual(left.entries, right.entries);
}

function resolutionStateEqual(
  left: LocalPreviewProposalResolutionStateV1,
  right: LocalPreviewProposalResolutionStateV1,
): boolean {
  if (left.status !== right.status) return false;
  if (left.incompleteReason !== right.incompleteReason) return false;
  if (left.diagnosticCodes.length !== right.diagnosticCodes.length) return false;
  if (left.diagnosticCodes.some((code, index) => code !== right.diagnosticCodes[index])) {
    return false;
  }
  if (left.status === 'unsatisfiable' && right.status === 'unsatisfiable') {
    return left.reasons === right.reasons || canonicalJsonEquals(left.reasons, right.reasons);
  }
  return true;
}

/**
 * Compares the proposal-derived parts of the projection-visible state. The
 * actual baseline is intentionally excluded: proposal actions never mutate it,
 * so `before` and a committed state always share the same actual. Undo frames
 * are only meaningful when a commit changed at least one compared part, so the
 * Worker skips recording no-op commits (e.g. a deterministic re-solve) against
 * this predicate together with its closure-equivalence check.
 */
export function localPreviewProposalVisibleStateEqualV1(
  left: LocalPreviewProposalSnapshotV1,
  right: LocalPreviewProposalSnapshotV1,
): boolean {
  return left.poolPlan === right.poolPlan && proposedCoreEqual(left.core, right.core)
    && left.packages.length === right.packages.length
    && left.packages.every((pkg, index) => (
      proposedPackageEqual(pkg, right.packages[index]!)
    ))
    && left.hardPins.length === right.hardPins.length
    && left.hardPins.every((pin, index) => {
      const other = right.hardPins[index]!;
      return pin.packageId === other.packageId && pin.version === other.version;
    })
    && left.hardExclusions.length === right.hardExclusions.length
    && left.hardExclusions.every((packageId, index) => (
      packageId === right.hardExclusions[index]
    ))
    && resolutionStateEqual(left.resolution, right.resolution);
}
