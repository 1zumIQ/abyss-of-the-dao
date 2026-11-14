import { builtinEntryIdSchema } from '@daoyuan/domain/card-manifest';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import semver from 'semver';
import { z } from 'zod';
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
import { workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualComponentV1,
  type LocalPreviewActualEntryV1,
  type LocalPreviewActualPackageV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewAvailableComponentV1,
  type LocalPreviewComponentImplementationV1,
  type LocalPreviewManagedEntryKindV1,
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
import type { HydratedReleaseDocumentClosureV1 } from './release-document-closure';

const componentIdSchema = z.string()
  .min(1)
  .max(160)
  .regex(/^daoyuan\.[^\s:]+$/u);
const managedEntryIdSchema = z.union([
  entryIdSchema,
  builtinEntryIdSchema.min(1).max(160),
]);
const actionIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);

export const localPreviewResolutionDiagnosticCodes = [
  'DEPENDENCY_UNSATISFIABLE',
  'DEPENDENCY_CONFLICT',
  'DEPENDENCY_CYCLE',
  'HARD_EXCLUSION_REQUIRED',
  'HARD_PIN_UNAVAILABLE',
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

export type LocalPreviewProposedEntryV1 = Readonly<{
  entryId: string;
  kind: LocalPreviewManagedEntryKindV1;
  enabled: boolean | null;
  effectiveEnabled: boolean | null;
  defaultEnabled: boolean | null;
  implementationPeerEntryId?: string | null;
  /** Whether this exact proposed entry can be changed without guessing a local source. */
  editable: boolean;
  source: 'actual' | 'release-default';
}>;

type LocalPreviewProposedComponentV1 = Readonly<{
  kind: 'component';
  id: string;
  version: string;
  required: boolean;
  implementation?: LocalPreviewComponentImplementationV1 | null;
  entries: readonly LocalPreviewProposedEntryV1[];
}>;

export type LocalPreviewPackageProvenanceV1 = 'actual' | 'user' | 'solver';

export type LocalPreviewProposedPackageV1 = Readonly<{
  kind: 'package';
  id: string;
  packageType: WorkshopPackageType;
  version: string | null;
  artifactSha256: string | null;
  availability:
    | 'available'
    | 'yanked'
    | 'withdrawn'
    | 'not-in-snapshot'
    | 'artifact-mismatch'
    | 'unresolved';
  installationOwnership: 'manual' | 'automatic';
  entries: readonly LocalPreviewProposedEntryV1[];
  provenance: LocalPreviewPackageProvenanceV1;
}>;

type LocalPreviewPackageHardPinV1 = Readonly<{
  packageId: string;
  version: string;
}>;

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

export type LocalPreviewProposalSnapshotV1 = Readonly<{
  actual: LocalPreviewActualStateV1 | null;
  components: readonly LocalPreviewProposedComponentV1[];
  packages: readonly LocalPreviewProposedPackageV1[];
  hardPins: readonly LocalPreviewPackageHardPinV1[];
  hardExclusions: readonly string[];
  componentExclusions: readonly string[];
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

// A proposal installs a release, so it names only the entries the host installs.
const exactReleaseEntrySchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  kind: installableWorkshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  defaultEnabled: z.boolean(),
});

const localPreviewExactReleaseSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  entries: z.array(exactReleaseEntrySchemaV1),
}).superRefine((release, context) => {
  if (workshopPackageTypeOf(release.packageId) !== release.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match its ID namespace',
    });
  }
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

export type LocalPreviewResolvedPackageSelectionV1 = z.infer<
  typeof localPreviewResolvedPackageSelectionSchemaV1
>;

const localPreviewResolvedComponentSelectionSchemaV1 = z.strictObject({
  componentId: componentIdSchema,
  version: packageVersionSchema,
});

export type LocalPreviewResolvedComponentSelectionV1 = z.infer<
  typeof localPreviewResolvedComponentSelectionSchemaV1
>;

const resolutionDiagnosticCodeSchema = z.enum(localPreviewResolutionDiagnosticCodes);
const stableDiagnosticCodesSchema = z.array(resolutionDiagnosticCodeSchema);

export const localPreviewResolutionResultSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('resolved'),
    components: z.array(localPreviewResolvedComponentSelectionSchemaV1),
    packages: z.array(localPreviewResolvedPackageSelectionSchemaV1),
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

const LocalPreviewResolutionRequestSchemaVersion = 1 as const;

const localPreviewComponentCandidateSchemaV1 = z.strictObject({
  componentId: componentIdSchema,
  version: packageVersionSchema,
});

const localPreviewImplementationPreferenceSchemaV1 = z.strictObject({
  preferredComponentId: componentIdSchema,
  version: packageVersionSchema,
  candidateComponentIds: z.array(componentIdSchema).length(2),
});

export const localPreviewResolutionRequestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(LocalPreviewResolutionRequestSchemaVersion),
  actionId: actionIdSchema,
  sessionRevision: z.number().int().nonnegative().safe(),
  operation: z.enum(['reconcile', 'repair']),
  coreVersion: packageVersionSchema.nullable(),
  availableComponents: z.array(localPreviewComponentCandidateSchemaV1).max(128),
  rootComponents: z.array(componentIdSchema).max(128),
  preferredComponents: z.array(componentIdSchema).max(128),
  excludedComponents: z.array(componentIdSchema).max(128),
  implementationPreferences: z.array(
    localPreviewImplementationPreferenceSchemaV1,
  ).max(16),
  packages: z.array(z.strictObject({
    packageId: packageIdSchemaV1,
    installedPreference: packageVersionSchema.nullable(),
    proposedVersion: packageVersionSchema.nullable(),
    hardPin: packageVersionSchema.nullable(),
    provenance: z.enum(['actual', 'user', 'solver']),
  })).max(10_000),
  hardExclusions: z.array(packageIdSchemaV1).max(10_000),
}).superRefine((request, context) => {
  for (const [key, values] of [
    [
      'availableComponents',
      request.availableComponents.map(({ componentId }) => componentId),
    ],
    ['rootComponents', request.rootComponents],
    ['preferredComponents', request.preferredComponents],
    ['excludedComponents', request.excludedComponents],
    [
      'implementationPreferences',
      request.implementationPreferences.map(({ preferredComponentId }) => (
        preferredComponentId
      )),
    ],
    ['packages', request.packages.map(({ packageId }) => packageId)],
    ['hardExclusions', request.hardExclusions],
  ] as const) {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', path: [key], message: `${key} must be unique` });
    }
  }
  const availableIds = new Set(request.availableComponents.map(({ componentId }) => (
    componentId
  )));
  const rootIds = new Set(request.rootComponents);
  const preferredIds = new Set(request.preferredComponents);
  const excludedIds = new Set(request.excludedComponents);
  if (
    request.preferredComponents.some((componentId) => !availableIds.has(componentId))
    || request.rootComponents.some((componentId) => excludedIds.has(componentId))
    || request.preferredComponents.some((componentId) => (
      rootIds.has(componentId) || excludedIds.has(componentId)
    ))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['preferredComponents'],
      message: 'Component roots, preferences, and exclusions must be coherent',
    });
  }
  for (const [index, preference] of request.implementationPreferences.entries()) {
    if (
      new Set(preference.candidateComponentIds).size !== 2
      || !preference.candidateComponentIds.includes(preference.preferredComponentId)
      || preference.candidateComponentIds.some((componentId) => (
        !availableIds.has(componentId)
        || rootIds.has(componentId)
        || preferredIds.has(componentId)
        || excludedIds.has(componentId)
      ))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['implementationPreferences', index],
        message: 'Implementation preference must name two distinct available peers',
      });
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
    }),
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
    Promise<LocalPreviewReleaseDefaultsResultV1>;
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
  addPackageActionSchemaV1,
  z.strictObject({
    kind: z.literal('select-exact-release'),
    release: localPreviewExactReleaseSchemaV1,
  }),
  pinPackageActionSchemaV1,
  removePackageActionSchemaV1,
  unlockPackageActionSchemaV1,
  z.strictObject({
    kind: z.literal('package-batch'),
    actions: z.array(localPreviewPackageBatchMemberSchemaV1)
      .min(1)
      .max(REGISTRY_PREVIEW_MAX_RELEASES)
      .refine((actions) => new Set(actions.map(packageBatchMemberId)).size === actions.length),
  }),
  z.strictObject({
    kind: z.literal('select-component'),
    componentId: componentIdSchema,
  }),
  z.strictObject({
    kind: z.literal('set-component-selection'),
    componentId: componentIdSchema,
    selected: z.boolean(),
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
export const localPreviewDirectSwitchActionSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('set-owner-activation'),
      target: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('component'), id: componentIdSchema }),
        z.object({ kind: z.literal('package'), id: packageIdSchemaV1 }),
      ]),
      enabled: z.boolean(),
    }),
    z.object({
      kind: z.literal('set-entry-enabled'),
      owner: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('component'), id: componentIdSchema }),
        z.object({ kind: z.literal('package'), id: packageIdSchemaV1 }),
      ]),
      entryId: managedEntryIdSchema,
      enabled: z.boolean(),
    }),
    z.object({
      kind: z.literal('reset-node-switch-defaults'),
      target: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('component'), id: componentIdSchema }),
        z.object({ kind: z.literal('package'), id: packageIdSchemaV1 }),
      ]),
    }),
    z.object({
      kind: z.literal('reset-entry-switch-default'),
      owner: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('component'), id: componentIdSchema }),
        z.object({ kind: z.literal('package'), id: packageIdSchemaV1 }),
      ]),
      entryId: managedEntryIdSchema,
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
  | 'COMPONENT_UNAVAILABLE'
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

function proposedEffectiveEnabled(
  kind: LocalPreviewManagedEntryKindV1,
  enabled: boolean | null,
  execution: LocalExecutionGatesV1,
): boolean | null {
  return resolveLocalEntryEffectiveEnabledV1(kind, enabled, execution);
}

function withProposedEntryEnabled(
  entry: LocalPreviewProposedEntryV1,
  enabled: boolean | null,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedEntryV1 {
  return Object.freeze({
    ...entry,
    enabled,
    effectiveEnabled: proposedEffectiveEnabled(
      entry.kind,
      enabled,
      execution,
    ),
  });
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
  return Object.freeze({
    actual: state.actual,
    components: state.components,
    packages: state.packages,
    hardPins: state.hardPins,
    hardExclusions: state.hardExclusions,
    componentExclusions: state.componentExclusions,
    resolution: state.resolution,
  });
}

function proposedEntryFromActual(
  entry: LocalPreviewActualEntryV1,
  execution: LocalExecutionGatesV1,
  owner: 'component' | 'package',
): LocalPreviewProposedEntryV1 {
  const editable = entry.enabled !== null && (entry.bindingStatus === 'exact'
    || entry.bindingStatus === 'outdated'
    || entry.bindingStatus === 'modified'
    || entry.bindingStatus === 'recognized'
    || (owner === 'component' && entry.bindingStatus === 'unverified'));
  return Object.freeze({
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    effectiveEnabled: proposedEffectiveEnabled(
      entry.kind,
      entry.enabled,
      execution,
    ),
    defaultEnabled: entry.defaultEnabled,
    implementationPeerEntryId: entry.implementationPeerEntryId ?? null,
    editable,
    source: 'actual',
  });
}

function proposedComponentFromActual(
  component: LocalPreviewActualComponentV1,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedComponentV1 {
  return Object.freeze({
    kind: 'component',
    id: component.id,
    version: component.version,
    required: component.required,
    implementation: component.implementation ?? null,
    entries: Object.freeze(component.entries.map((entry) => (
      proposedEntryFromActual(entry, execution, 'component')
    ))),
  });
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

function createState(input: Readonly<{
  actual: LocalPreviewActualStateV1 | null;
  components: readonly LocalPreviewProposedComponentV1[];
  packages: readonly LocalPreviewProposedPackageV1[];
  hardPins: readonly LocalPreviewPackageHardPinV1[];
  hardExclusions: readonly string[];
  componentExclusions: readonly string[];
  resolution: LocalPreviewProposalResolutionStateV1;
  sessionRevision: number;
  usedActionIds: readonly string[];
  undoStack: readonly LocalPreviewProposalUndoFrameV1[];
}>): LocalPreviewProposalStateV1 {
  if (!Number.isSafeInteger(input.sessionRevision) || input.sessionRevision < 0) {
    fail('RESOLUTION_RESULT_INVALID');
  }
  return deepFreezeLocalPreviewValue({
    ...input,
    components: [...input.components].sort((left, right) => (
      compareUtf16CodeUnits(left.id, right.id)
    )),
    packages: [...input.packages],
    hardPins: [...input.hardPins].sort((left, right) => (
      compareUtf16CodeUnits(left.packageId, right.packageId)
    )),
    hardExclusions: [...new Set(input.hardExclusions)].sort(compareUtf16CodeUnits),
    componentExclusions: [...new Set(input.componentExclusions)]
      .sort(compareUtf16CodeUnits),
    usedActionIds: [...new Set(input.usedActionIds)].sort(compareUtf16CodeUnits),
    undoStack: [...input.undoStack],
  }) as LocalPreviewProposalStateV1;
}

export function createLocalPreviewProposalStateV1(
  actual: LocalPreviewActualStateV1 | null = null,
): LocalPreviewProposalStateV1 {
  return createState({
    actual,
    components: actual?.components.map((component) => (
      proposedComponentFromActual(component, actual)
    )) ?? [],
    packages: actual?.packages.map((pkg) => (
      proposedPackageFromActual(pkg, actual)
    )) ?? [],
    hardPins: [],
    hardExclusions: [],
    componentExclusions: [],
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
  const parsed = localPreviewExactReleaseSchemaV1.safeParse({
    packageId: pkg.id,
    packageType: pkg.packageType,
    version: pkg.version,
    artifactSha256: pkg.artifactSha256,
    entries,
  });
  return parsed.success ? parsed.data : null;
}

/**
 * Rebases one exact PackageRelease by stable entryId. Existing switches are
 * carried, new entries use release defaults, and removed entries disappear.
 */
export function rebaseLocalPreviewExactReleaseV1(
  current: LocalPreviewProposedPackageV1 | null,
  targetInput: LocalPreviewExactReleaseV1,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedPackageV1 {
  const target = localPreviewExactReleaseSchemaV1.parse(targetInput);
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
        effectiveEnabled: proposedEffectiveEnabled(
          entry.kind,
          enabled,
          execution,
        ),
        defaultEnabled: entry.defaultEnabled,
        implementationPeerEntryId: null,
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
    installationOwnership: current?.installationOwnership ?? 'manual',
    entries,
    provenance: current?.provenance ?? 'user',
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
  const merged = base.packages.map((actualPackage) => {
    const prior = priorPackages.get(actualPackage.id);
    priorPackages.delete(actualPackage.id);
    const pin = pins.get(actualPackage.id);
    if (!prior || !pin || prior.version === null || prior.version === actualPackage.version) {
      return actualPackage;
    }
    const target = releaseFromProposedPackage(prior);
    if (!target) return actualPackage;
    return Object.freeze({
      ...rebaseLocalPreviewExactReleaseV1(
        actualPackage,
        target,
        actual,
      ),
      provenance: 'actual' as const,
    });
  });

  return createState({
    actual,
    components: base.components,
    packages: [
      ...merged,
      ...[...priorPackages.values()].map((pkg) => (
        withProposedPackageExecution(pkg, actual)
      )),
    ],
    hardPins: state.hardPins,
    hardExclusions: state.hardExclusions,
    componentExclusions: state.componentExclusions,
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

function implementationIsAddressable(
  implementation: LocalPreviewComponentImplementationV1,
): boolean {
  return implementation.observation.kind !== 'unavailable';
}

function selectAvailableImplementation(
  components: readonly LocalPreviewProposedComponentV1[],
  availableComponents: readonly LocalPreviewAvailableComponentV1[],
  targetComponentId: string,
  execution: LocalExecutionGatesV1,
): readonly LocalPreviewProposedComponentV1[] {
  const target = availableComponents.find(({ id }) => id === targetComponentId);
  if (!target) fail('COMPONENT_UNAVAILABLE');
  const implementation = target.implementation ?? null;
  if (implementation === null || !implementationIsAddressable(implementation)) {
    fail('NODE_NOT_EDITABLE');
  }
  const groupIds = new Set([
    implementation.sourceComponentId,
    implementation.generatedComponentId,
  ]);
  const group = components.filter(({ id }) => groupIds.has(id));
  if (
    group.length !== 1
    || group[0]?.implementation?.sourceComponentId
      !== implementation.sourceComponentId
    || group[0]?.implementation?.generatedComponentId
      !== implementation.generatedComponentId
    || !implementationIsAddressable(group[0].implementation)
  ) {
    fail('NODE_NOT_EDITABLE');
  }
  const current = group[0]!;
  if (current.id === target.id) return components;
  const currentEntries = new Map(current.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const replacement: LocalPreviewProposedComponentV1 = Object.freeze({
    kind: 'component',
    id: target.id,
    version: target.version,
    required: target.required,
    implementation,
    entries: Object.freeze(target.entries.map((entry) => {
      const prior = currentEntries.get(entry.implementationPeerEntryId ?? entry.entryId);
      const enabled = prior?.enabled ?? entry.defaultEnabled;
      return Object.freeze({
        entryId: entry.entryId,
        kind: entry.kind,
        enabled,
        effectiveEnabled: proposedEffectiveEnabled(
          entry.kind,
          enabled,
          execution,
        ),
        defaultEnabled: entry.defaultEnabled,
        implementationPeerEntryId: entry.implementationPeerEntryId ?? null,
        editable: prior?.editable === true,
        source: prior?.source ?? 'release-default',
      });
    })),
  });
  return Object.freeze([
    ...components.filter(({ id }) => !groupIds.has(id)),
    replacement,
  ].sort((left, right) => compareUtf16CodeUnits(left.id, right.id)));
}

/**
 * Card replacement restores the source Regex but can leave installed packages
 * intact. Recover their required implementation on every authenticated read,
 * independently of unrelated package conflicts or an earlier core version.
 * Actual content stays observed; the replacement remains a proposed apply.
 */
export function restoreLocalPreviewCharacterInjectionV1(
  state: LocalPreviewProposalStateV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): LocalPreviewProposalStateV1 {
  const { legacy, workshop } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds;
  const current = state.components.find(({ id }) => id === legacy);
  const available = state.actual?.availableComponents ?? [];
  const target = available.find(({ id }) => id === workshop);
  if (!closure || current?.implementation?.observation.kind !== 'reviewed' || !target?.addressable) {
    return state;
  }
  const selectedPackages = new Map(state.packages.map((pkg) => [pkg.id, pkg]));
  const required = closure.releases.some(({ packageId, version, document }) => {
    const selected = selectedPackages.get(packageId);
    const range = document.dependencies[workshop];
    return selected?.version === version
      && selected.artifactSha256 === document.artifact.sha256
      && range !== undefined
      && semver.satisfies(target.version, range);
  });
  if (!required) return state;
  return Object.freeze({
    ...state,
    components: selectAvailableImplementation(
      state.components,
      available,
      workshop,
      executionGates(state.actual),
    ),
  });
}

function proposedComponentFromAvailable(
  candidate: LocalPreviewAvailableComponentV1,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedComponentV1 {
  if (
    !candidate.addressable
    || candidate.implementation != null
  ) {
    fail('NODE_NOT_EDITABLE');
  }
  return Object.freeze({
    kind: 'component',
    id: candidate.id,
    version: candidate.version,
    required: candidate.required,
    implementation: null,
    entries: Object.freeze(candidate.entries.map((entry) => {
      const observed = proposedEntryFromActual(entry, execution, 'component');
      if (!observed.editable) return observed;
      return Object.freeze({
        ...observed,
        enabled: entry.defaultEnabled,
        effectiveEnabled: proposedEffectiveEnabled(entry.kind, entry.defaultEnabled, execution),
        source: 'release-default' as const,
      });
    })),
  });
}

function selectAvailableComponent(
  components: readonly LocalPreviewProposedComponentV1[],
  availableComponents: readonly LocalPreviewAvailableComponentV1[],
  targetComponentId: string,
  execution: LocalExecutionGatesV1,
): readonly LocalPreviewProposedComponentV1[] {
  const target = availableComponents.find(({ id }) => id === targetComponentId);
  if (!target) fail('COMPONENT_UNAVAILABLE');
  if (target.implementation != null) {
    return selectAvailableImplementation(
      components,
      availableComponents,
      targetComponentId,
      execution,
    );
  }
  const replacement = proposedComponentFromAvailable(target, execution);
  return Object.freeze([
    ...components.filter(({ id }) => id !== targetComponentId),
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

function replaceOwnerEntries(
  state: Pick<LocalPreviewProposalSnapshotV1, 'components' | 'packages'>,
  owner: Readonly<{ kind: 'component' | 'package'; id: string }>,
  update: (
    entries: readonly LocalPreviewProposedEntryV1[],
  ) => readonly LocalPreviewProposedEntryV1[],
): Pick<LocalPreviewProposalSnapshotV1, 'components' | 'packages'> {
  const collection = owner.kind === 'component' ? state.components : state.packages;
  const current = collection.find(({ id }) => id === owner.id);
  if (!current) fail('NODE_UNKNOWN');
  const entries = Object.freeze(update(current.entries));
  const replacement = Object.freeze({
    ...current,
    entries,
  });
  return owner.kind === 'component'
    ? {
        components: state.components.map((component) => (
          component.id === current.id
            ? replacement as LocalPreviewProposedComponentV1
            : component
        )),
        packages: state.packages,
      }
    : {
        components: state.components,
        packages: state.packages.map((pkg) => (
          pkg.id === current.id
            ? replacement as LocalPreviewProposedPackageV1
            : pkg
        )),
      };
}

type PackageSelectionDraft = Readonly<{
  packages: readonly LocalPreviewProposedPackageV1[];
  hardPins: readonly LocalPreviewPackageHardPinV1[];
  hardExclusions: readonly string[];
}>;

function packageBatchMemberId(action: LocalPreviewPackageBatchMemberV1): string {
  return action.kind === 'pin-package' ? action.selection.packageId : action.packageId;
}

/** Applies one package action to the selection; a batch folds these in order. */
function applyPackageAction(
  actualState: LocalPreviewActualStateV1 | null,
  draft: PackageSelectionDraft,
  action: LocalPreviewPackageBatchMemberV1,
): PackageSelectionDraft {
  let { packages, hardPins, hardExclusions } = draft;
  switch (action.kind) {
    case 'add-package': {
      const existing = packages.find(({ id }) => id === action.packageId);
      if (existing) fail('PACKAGE_ALREADY_SELECTED');
      const actual = actualState?.packages.find(
        ({ id }) => id === action.packageId,
      );
      if (actual && actual.packageType !== action.packageType) {
        fail('RESOLUTION_RESULT_INVALID');
      }
      const included = actual && actualState
        ? proposedPackageFromActual(actual, actualState)
        : Object.freeze({
            kind: 'package' as const,
            id: action.packageId,
            packageType: action.packageType,
            version: null,
            artifactSha256: null,
            availability: 'unresolved' as const,
            installationOwnership: 'manual' as const,
            entries: Object.freeze([]),
            provenance: 'user' as const,
          });
      packages = Object.freeze([
        ...packages,
        Object.freeze({ ...included, installationOwnership: 'manual' as const }),
      ]);
      hardExclusions = hardExclusions.filter((id) => id !== action.packageId);
      break;
    }
    case 'pin-package': {
      const current = packages.find(({ id }) => id === action.selection.packageId) ?? null;
      const actual = actualState?.packages.some(({ id }) => (
        id === action.selection.packageId
      )) ?? false;
      packages = replacePackage(packages, Object.freeze({
        kind: 'package' as const,
        id: action.selection.packageId,
        packageType: action.selection.packageType,
        version: action.selection.version,
        artifactSha256: action.selection.artifactSha256,
        availability: 'available' as const,
        installationOwnership: 'manual' as const,
        entries: current?.entries ?? Object.freeze([]),
        provenance: actual ? 'actual' as const : current?.provenance ?? 'user' as const,
      }));
      hardPins = Object.freeze([
        ...hardPins.filter(({ packageId }) => packageId !== action.selection.packageId),
        Object.freeze({
          packageId: action.selection.packageId,
          version: action.selection.version,
        }),
      ]);
      hardExclusions = hardExclusions.filter((id) => id !== action.selection.packageId);
      break;
    }
    case 'remove-package': {
      const removed = packages.find(({ id }) => id === action.packageId);
      if (!removed) fail('NODE_UNKNOWN');
      packages = packages.filter(({ id }) => id !== action.packageId);
      hardPins = hardPins.filter(({ packageId }) => packageId !== action.packageId);
      if (
        removed.provenance === 'actual'
        || removed.provenance === 'solver'
      ) {
        hardExclusions = Object.freeze([...hardExclusions, action.packageId]);
      }
      break;
    }
    case 'unlock-package': {
      if (!packages.some(({ id }) => id === action.packageId)) fail('NODE_UNKNOWN');
      hardPins = hardPins.filter(({ packageId }) => packageId !== action.packageId);
      break;
    }
  }
  return { packages, hardPins, hardExclusions };
}

function applyDirectAction(
  state: LocalPreviewProposalStateV1,
  action: LocalPreviewProposalActionV1 | LocalPreviewDirectSwitchActionV1,
  options: Readonly<{ allowUnsupportedSwitchMutation?: boolean }> = {},
): LocalPreviewProposalSnapshotV1 {
  if (
    state.actual?.cardContext === 'unsupported-card'
    && !(
      options.allowUnsupportedSwitchMutation === true
      && (
        action.kind === 'set-owner-activation'
        || action.kind === 'set-entry-enabled'
        || action.kind === 'reset-node-switch-defaults'
        || action.kind === 'reset-entry-switch-default'
      )
    )
  ) {
    fail('CARD_CONTEXT_UNSUPPORTED');
  }

  let components = state.components;
  let packages = state.packages;
  let hardPins = state.hardPins;
  let hardExclusions = state.hardExclusions;
  let componentExclusions = state.componentExclusions;
  const execution = executionGates(state.actual);

  switch (action.kind) {
    case 'add-package':
    case 'pin-package':
    case 'remove-package':
    case 'unlock-package':
      ({ packages, hardPins, hardExclusions } = applyPackageAction(
        state.actual,
        { packages, hardPins, hardExclusions },
        action,
      ));
      break;
    case 'package-batch':
      for (const member of action.actions) {
        ({ packages, hardPins, hardExclusions } = applyPackageAction(
          state.actual,
          { packages, hardPins, hardExclusions },
          member,
        ));
      }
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
        installationOwnership: 'manual',
        provenance: state.actual?.packages.some(({ id }) => id === migrated.id)
          ? 'actual'
          : 'user',
      }));
      hardPins = Object.freeze([
        ...hardPins.filter(({ packageId }) => packageId !== action.release.packageId),
        Object.freeze({
          packageId: action.release.packageId,
          version: action.release.version,
        }),
      ]);
      hardExclusions = hardExclusions.filter((id) => id !== action.release.packageId);
      break;
    }
    case 'select-component': {
      components = selectAvailableComponent(
        components,
        state.actual?.availableComponents ?? [],
        action.componentId,
        execution,
      );
      componentExclusions = componentExclusions.filter(
        (componentId) => componentId !== action.componentId,
      );
      break;
    }
    case 'set-component-selection': {
      const available = state.actual?.availableComponents ?? [];
      const target = available.find(({ id }) => id === action.componentId);
      if (!target) fail('COMPONENT_UNAVAILABLE');
      if (target.implementation != null) fail('NODE_NOT_EDITABLE');
      if (action.selected) {
        components = selectAvailableComponent(
          components,
          available,
          action.componentId,
          execution,
        );
        componentExclusions = componentExclusions.filter(
          (componentId) => componentId !== action.componentId,
        );
      } else {
        const current = components.find(({ id }) => id === action.componentId);
        if (!current) fail('NODE_UNKNOWN');
        if (current.required) fail('NODE_REQUIRED');
        components = components.filter(({ id }) => id !== action.componentId);
        componentExclusions = Object.freeze([
          ...componentExclusions,
          action.componentId,
        ]);
      }
      break;
    }
    case 'set-owner-activation': {
      if (action.target.kind === 'component') {
        const current = components.find(({ id }) => id === action.target.id);
        if (!current) fail('NODE_UNKNOWN');
        requireEditableEntries(current.entries);
        if (current.implementation == null) fail('ACTION_INVALID');
        const entries = Object.freeze(current.entries.map((entry) => (
          withProposedEntryEnabled(
            entry,
            action.enabled ? entry.defaultEnabled : false,
            execution,
          )
        )));
        components = components.map((component) => component.id === current.id
          ? Object.freeze({
              ...component,
              entries,
            })
          : component);
      } else {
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
          ? Object.freeze({
              ...pkg,
              entries,
            })
          : pkg);
      }
      break;
    }
    case 'set-entry-enabled': {
      const collection = action.owner.kind === 'component' ? components : packages;
      const owner = collection.find(({ id }) => id === action.owner.id);
      if (!owner) fail('NODE_UNKNOWN');
      const entry = owner.entries.find(({ entryId }) => entryId === action.entryId);
      if (!entry) fail('ENTRY_UNKNOWN');
      if (!isEntrySwitchEditable(entry)) {
        fail('ENTRY_NOT_EDITABLE');
      }
      ({ components, packages } = replaceOwnerEntries(
        { components, packages },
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
      const collection = owner.kind === 'component' ? components : packages;
      const current = collection.find(({ id }) => id === owner.id);
      if (!current) fail('NODE_UNKNOWN');
      if (!current.entries.some(isEntrySwitchEditable)) fail('NODE_NOT_EDITABLE');
      ({ components, packages } = replaceOwnerEntries(
        { components, packages },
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
      const collection = owner.kind === 'component' ? components : packages;
      const current = collection.find(({ id }) => id === owner.id);
      if (!current) fail('NODE_UNKNOWN');
      const entry = current.entries.find(({ entryId }) => entryId === action.entryId);
      if (!entry) fail('ENTRY_UNKNOWN');
      if (!isEntrySwitchEditable(entry)) {
        fail('ENTRY_NOT_EDITABLE');
      }
      ({ components, packages } = replaceOwnerEntries(
        { components, packages },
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
    case 'repair':
      break;
  }

  return deepFreezeLocalPreviewValue({
    actual: state.actual,
    components,
    packages,
    hardPins,
    hardExclusions,
    componentExclusions,
    resolution: uncheckedResolution(),
  }) as LocalPreviewProposalSnapshotV1;
}

function applyDirectSwitchAction(
  state: LocalPreviewProposalStateV1,
  action: LocalPreviewDirectSwitchActionV1,
): LocalPreviewProposalSnapshotV1 {
  return applyDirectAction(state, action, {
    allowUnsupportedSwitchMutation: true,
  });
}

/** Commits one runtime-only switch mutation without invoking candidate search. */
export function applyLocalPreviewDirectSwitchActionV1(
  state: LocalPreviewProposalStateV1,
  input: Readonly<{
    actionId: string;
    action: LocalPreviewDirectSwitchActionV1;
  }>,
): LocalPreviewProposalStateV1 {
  const actionId = actionIdSchema.safeParse(input.actionId);
  const action = localPreviewDirectSwitchActionSchemaV1.safeParse(input.action);
  if (!actionId.success || !action.success) fail('ACTION_INVALID');
  if (state.usedActionIds.includes(actionId.data)) fail('ACTION_ID_REUSED');

  const direct = applyDirectSwitchAction(state, action.data);
  const frame: LocalPreviewProposalUndoFrameV1 = Object.freeze({
    actionId: actionId.data,
    before: snapshot(state),
  });
  return createState({
    ...direct,
    resolution: state.actual?.cardContext === 'unsupported-card'
      ? Object.freeze({
          status: 'incomplete' as const,
          diagnosticCodes: Object.freeze([]),
          incompleteReason: 'resolution-incomplete' as const,
        })
      : state.resolution,
    sessionRevision: state.sessionRevision + 1,
    usedActionIds: [...state.usedActionIds, actionId.data],
    undoStack: [...state.undoStack, frame],
  });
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
  const implementationPreferences = new Map<string, LocalPreviewResolutionRequestV1[
    'implementationPreferences'
  ][number]>();
  for (const component of direct.components) {
    const implementation = component.implementation ?? null;
    if (implementation === null || !implementationIsAddressable(implementation)) continue;
    const candidateComponentIds = [
      implementation.sourceComponentId,
      implementation.generatedComponentId,
    ].sort(compareUtf16CodeUnits);
    implementationPreferences.set(implementationGroupKey(implementation), {
      preferredComponentId: component.id,
      version: component.version,
      candidateComponentIds,
    });
  }
  const availableComponents = direct.actual?.availableComponents ?? [];
  const explicitComponentRoot = action.kind === 'select-component'
    || (action.kind === 'set-component-selection' && action.selected)
    ? availableComponents.find(({ id }) => id === action.componentId)
    : undefined;
  const rootComponents = new Set(availableComponents
    .filter(({ required }) => required)
    .map(({ id }) => id));
  if (
    explicitComponentRoot !== undefined
    && explicitComponentRoot.implementation == null
  ) {
    rootComponents.add(explicitComponentRoot.id);
  }
  const preferredComponents = direct.components
    .filter(({ id, implementation, required }) => (
      implementation == null
      && !required
      && !rootComponents.has(id)
      && !direct.componentExclusions.includes(id)
    ))
    .map(({ id }) => id)
    .sort(compareUtf16CodeUnits);
  return deepFreezeLocalPreviewValue({
    schemaVersion: LocalPreviewResolutionRequestSchemaVersion,
    actionId,
    sessionRevision: state.sessionRevision + 1,
    operation: action.kind === 'repair' ? 'repair' : 'reconcile',
    coreVersion: direct.actual?.coreVersion ?? null,
    availableComponents: availableComponents
      .filter(({ addressable, preservable }) => addressable || preservable)
      .map(({ id, version }) => ({ componentId: id, version })),
    rootComponents: [...rootComponents].sort(compareUtf16CodeUnits),
    preferredComponents,
    excludedComponents: direct.componentExclusions,
    implementationPreferences: [...implementationPreferences.values()]
      .sort((left, right) => compareUtf16CodeUnits(
        left.preferredComponentId,
        right.preferredComponentId,
      )),
    packages: direct.packages.map((pkg) => ({
      packageId: pkg.id,
      installedPreference: installed.get(pkg.id) ?? null,
      proposedVersion: pkg.version,
      hardPin: pins.get(pkg.id) ?? null,
      provenance: pkg.provenance,
    })),
    hardExclusions: direct.hardExclusions,
  }) as LocalPreviewResolutionRequestV1;
}

function implementationGroupKey(
  implementation: LocalPreviewComponentImplementationV1,
): string {
  return `${implementation.sourceComponentId}\u0000${implementation.generatedComponentId}`;
}

function assertResolvedComponentSelections(
  direct: LocalPreviewProposalSnapshotV1,
  selections: readonly LocalPreviewResolvedComponentSelectionV1[],
  action: LocalPreviewProposalActionV1,
): void {
  const availableById = new Map((direct.actual?.availableComponents ?? []).map(
    (component) => [component.id, component] as const,
  ));
  const requiredIds = new Set((direct.actual?.availableComponents ?? [])
    .filter(({ required }) => required)
    .map(({ id }) => id));
  const explicitComponentId = action.kind === 'select-component'
    || (action.kind === 'set-component-selection' && action.selected)
    ? action.componentId
    : null;
  if (
    explicitComponentId !== null
    && availableById.get(explicitComponentId)?.implementation == null
  ) {
    requiredIds.add(explicitComponentId);
  }
  const implementationCandidates = new Map<string, string>();
  for (const component of direct.components) {
    const implementation = component.implementation ?? null;
    if (implementation === null || !implementationIsAddressable(implementation)) continue;
    const key = implementationGroupKey(implementation);
    implementationCandidates.set(implementation.sourceComponentId, key);
    implementationCandidates.set(implementation.generatedComponentId, key);
  }
  const selectedById = new Map<string, LocalPreviewResolvedComponentSelectionV1>();
  const selectedImplementationGroups = new Set<string>();

  for (const selection of selections) {
    if (selectedById.has(selection.componentId)) fail('RESOLUTION_RESULT_INVALID');
    const component = availableById.get(selection.componentId);
    if (
      !component
      || component.version !== selection.version
      || (!component.addressable && !component.preservable)
      || direct.componentExclusions.includes(component.id)
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
    selectedById.set(selection.componentId, selection);

    const implementation = component.implementation ?? null;
    if (implementation === null || !implementationIsAddressable(implementation)) continue;
    const groupKey = implementationGroupKey(implementation);
    if (selectedImplementationGroups.has(groupKey)) fail('RESOLUTION_RESULT_INVALID');
    selectedImplementationGroups.add(groupKey);
  }

  for (const componentId of requiredIds) {
    if (!selectedById.has(componentId)) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
  for (const groupKey of new Set(implementationCandidates.values())) {
    if (!selectedImplementationGroups.has(groupKey)) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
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
    const selected = byPackageId.get(pin.packageId);
    const directPackage = direct.packages.find(({ id }) => id === pin.packageId);
    if (
      selected?.version !== pin.version
      || (
        directPackage?.version === selected.version
        && directPackage.artifactSha256 !== null
        && directPackage.artifactSha256 !== selected.artifactSha256
      )
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
  for (const pkg of direct.packages) {
    const selected = byPackageId.get(pkg.id);
    if (
      selected?.version === pkg.version
      && pkg.artifactSha256 !== null
      && selected.artifactSha256 !== pkg.artifactSha256
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
  const actualIds = new Set((direct.actual?.packages ?? []).map(({ id }) => id));
  for (const packageId of actualIds) {
    if (
      !direct.hardExclusions.includes(packageId)
      && !byPackageId.has(packageId)
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
  for (const pkg of direct.packages) {
    if (
      pkg.provenance === 'user'
      && !byPackageId.has(pkg.id)
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
}

function assertHydratedReleaseDefaults(
  selections: readonly LocalPreviewResolvedPackageSelectionV1[],
  releases: readonly LocalPreviewExactReleaseV1[],
): void {
  const selectionsById = new Map(selections.map((selection) => (
    [selection.packageId, selection] as const
  )));
  const releasesById = new Map<string, LocalPreviewExactReleaseV1>();
  for (const release of releases) {
    if (releasesById.has(release.packageId)) fail('RESOLUTION_RESULT_INVALID');
    releasesById.set(release.packageId, release);
    const selection = selectionsById.get(release.packageId);
    if (
      !selection
      || selection.packageType !== release.packageType
      || selection.version !== release.version
      || selection.artifactSha256 !== release.artifactSha256
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
  if (releasesById.size !== selectionsById.size) fail('RESOLUTION_RESULT_INVALID');
}

function applyResolvedSelection(
  direct: LocalPreviewProposalSnapshotV1,
  releases: readonly LocalPreviewExactReleaseV1[],
): readonly LocalPreviewProposedPackageV1[] {
  assertResolvedPackageSelections(direct, releases);
  const currentById = new Map(direct.packages.map((pkg) => [pkg.id, pkg] as const));
  const actualIds = new Set((direct.actual?.packages ?? []).map(({ id }) => id));
  return Object.freeze([...releases]
    .map((release): LocalPreviewProposedPackageV1 => {
      const current = currentById.get(release.packageId) ?? null;
      const migrated = rebaseLocalPreviewExactReleaseV1(
        current,
        release,
        executionGates(direct.actual),
      );
      return Object.freeze({
        ...migrated,
        installationOwnership: current?.installationOwnership ?? 'automatic',
        provenance: actualIds.has(release.packageId)
          ? 'actual'
          : current?.provenance === 'user'
            ? 'user'
            : 'solver',
      });
    }));
}

function applyResolvedComponentSelections(
  direct: LocalPreviewProposalSnapshotV1,
  selections: readonly LocalPreviewResolvedComponentSelectionV1[],
  action: LocalPreviewProposalActionV1,
): readonly LocalPreviewProposedComponentV1[] {
  assertResolvedComponentSelections(direct, selections, action);
  let components: readonly LocalPreviewProposedComponentV1[] = direct.components.filter(({ implementation }) => (
    implementation != null
  ));
  const directById = new Map(direct.components.map((component) => (
    [component.id, component] as const
  )));
  for (const selection of [...selections]
    .sort((left, right) => compareUtf16CodeUnits(left.componentId, right.componentId))) {
    const target = direct.actual?.availableComponents.find(
      ({ id }) => id === selection.componentId,
    );
    if (!target) fail('RESOLUTION_RESULT_INVALID');
    if (
      target.implementation !== null
      && target.implementation !== undefined
      && implementationIsAddressable(target.implementation)
    ) {
      components = selectAvailableImplementation(
        components,
        direct.actual?.availableComponents ?? [],
        selection.componentId,
        executionGates(direct.actual),
      );
      continue;
    }
    const current = directById.get(selection.componentId);
    components = Object.freeze([
      ...components,
      current ?? proposedComponentFromAvailable(
        target,
        executionGates(direct.actual),
      ),
    ]);
  }
  return Object.freeze([...components].sort((left, right) => (
    compareUtf16CodeUnits(left.id, right.id)
  )));
}

export type PreparedLocalPreviewProposalActionV1 = Readonly<{
  actionId: string;
  action: LocalPreviewProposalActionV1;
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
  state: LocalPreviewProposalStateV1,
  input: Readonly<{
    actionId: string;
    action: LocalPreviewProposalActionV1;
    resolver: LocalPreviewResolverPortV1;
  }>,
): Promise<PreparedLocalPreviewProposalActionV1> {
  const actionId = actionIdSchema.safeParse(input.actionId);
  const action = localPreviewProposalActionSchemaV1.safeParse(input.action);
  if (!actionId.success || !action.success) fail('ACTION_INVALID');
  if (state.usedActionIds.includes(actionId.data)) {
    fail('ACTION_ID_REUSED');
  }

  const direct = applyDirectAction(state, action.data);
  const result = localPreviewResolutionResultSchemaV1.parse(await input.resolver.resolve(
    resolutionRequest(state, direct, actionId.data, action.data),
  ));
  if (result.status === 'resolved') {
    assertResolvedComponentSelections(direct, result.components, action.data);
    assertResolvedPackageSelections(direct, result.packages);
  }
  return deepFreezeLocalPreviewValue({
    actionId: actionId.data,
    action: action.data,
    before: state,
    direct,
    result,
  }) as PreparedLocalPreviewProposalActionV1;
}

/** Commits a prepared action only after its selected release defaults are known. */
export function commitPreparedLocalPreviewProposalActionV1(
  prepared: PreparedLocalPreviewProposalActionV1,
  releaseDefaults: LocalPreviewReleaseDefaultsResultV1 | null,
): LocalPreviewProposalStateV1 {
  const { actionId, action, before, direct, result } = prepared;
  const hydrated = releaseDefaults === null
    ? null
    : localPreviewReleaseDefaultsResultSchemaV1.parse(releaseDefaults);
  if (result.status === 'resolved' && hydrated === null) {
    fail('RESOLUTION_RESULT_INVALID');
  }
  if (result.status === 'resolved' && hydrated?.status === 'complete') {
    assertHydratedReleaseDefaults(result.packages, hydrated.releases);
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
  const components = result.status === 'resolved' && hydrated?.status === 'complete'
    ? applyResolvedComponentSelections(direct, result.components, action)
    : direct.components;
  const frame: LocalPreviewProposalUndoFrameV1 = Object.freeze({
    actionId,
    before: snapshot(before),
  });
  return createState({
    ...direct,
    components,
    packages,
    resolution,
    sessionRevision: before.sessionRevision + 1,
    usedActionIds: [...before.usedActionIds, actionId],
    undoStack: [...before.undoStack, frame],
  });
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
  const prepared = await prepareLocalPreviewProposalActionV1(state, input);
  const hydrated = prepared.result.status === 'resolved'
    ? await input.releaseDefaults.hydrate(prepared.result.packages)
    : null;
  return commitPreparedLocalPreviewProposalActionV1(prepared, hydrated);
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

/**
 * Drops the newest undo frame while keeping the committed state. The Worker
 * commits a no-op repair with the same domain function and then discards its
 * frame here so the domain stack stays in lockstep with the Worker's own undo
 * stack, which skips recording the same commit.
 */
export function discardLastLocalPreviewProposalUndoFrameV1(
  state: LocalPreviewProposalStateV1,
): LocalPreviewProposalStateV1 {
  if (state.undoStack.length === 0) return state;
  return createState({
    ...state,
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

function proposedComponentEqual(
  left: LocalPreviewProposedComponentV1,
  right: LocalPreviewProposedComponentV1,
): boolean {
  return left.kind === right.kind
    && left.id === right.id
    && left.version === right.version
    && left.required === right.required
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
    // Solver reasons are frozen deterministic structures; serialized
    // comparison is equivalent to field-wise equality here.
    return JSON.stringify(left.reasons) === JSON.stringify(right.reasons);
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
  return left.components.length === right.components.length
    && left.components.every((component, index) => (
      proposedComponentEqual(component, right.components[index]!)
    ))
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
