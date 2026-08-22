import { z } from 'zod';

import {
  entryIdSchema,
  packageIdSchemaV1,
  packageVersionSchema,
  sha256Schema,
} from '@/modules/content/domain';

import {
  deepFreezeLocalPreviewValue,
  localPreviewAppliedComponentEnabled,
  type LocalPreviewActualComponentV1,
  type LocalPreviewActualEntryV1,
  type LocalPreviewActualPackageV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewComponentImplementationObservationV1,
  type LocalPreviewManagedEntryKindV1,
} from './actual-state';
import {
  LOCAL_PREVIEW_RESOLUTION_REASON_LIMIT_V1,
  localPreviewResolutionReasonSchemaV1,
  type LocalPreviewResolutionReasonV1,
} from './resolution-reason';

const componentIdSchema = z.string()
  .min(1)
  .max(160)
  .regex(/^daoyuan\.[^\s:]+$/u);
const managedEntryIdSchema = z.union([
  entryIdSchema,
  z.string()
    .min(1)
    .max(160)
    .regex(/^daoyuan\.(?:worldbook|character|regex)\.[^\s:]+$/u),
]);
const actionIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);

export const localPreviewResolutionDiagnosticCodes = [
  'DEPENDENCY_UNSATISFIABLE',
  'DEPENDENCY_CONFLICT',
  'DEPENDENCY_CYCLE',
  'DISABLED_DEPENDENCY_REQUIRED',
  'UNAVAILABLE_DEPENDENCY_REQUIRED',
  'HARD_EXCLUSION_REQUIRED',
  'HARD_PIN_UNAVAILABLE',
  'RESOLUTION_RESULT_INVALID',
] as const;

export type LocalPreviewResolutionDiagnosticCode =
  typeof localPreviewResolutionDiagnosticCodes[number];

export const localPreviewResolutionIncompleteReasons = [
  'cancelled',
  'resource-exhausted',
  'network-incomplete',
  'client-profile-limit-exceeded',
  'resolution-incomplete',
] as const;

export type LocalPreviewResolutionIncompleteReason =
  typeof localPreviewResolutionIncompleteReasons[number];

export type LocalPreviewProposedEntryV1 = Readonly<{
  entryId: string;
  kind: LocalPreviewManagedEntryKindV1;
  enabled: boolean | null;
  defaultEnabled: boolean | null;
  implementationPeerEntryId?: string | null;
  /** Whether this exact proposed entry can be changed without guessing a local source. */
  editable: boolean;
  source: 'actual' | 'release-default';
}>;

export type LocalPreviewProposedComponentImplementationV1 =
  LocalPreviewComponentImplementationObservationV1 & Readonly<{
    /** Final reviewed implementation target; null preserves custom local content. */
    targetComponentId: string | null;
  }>;

export type LocalPreviewProposedComponentV1 = Readonly<{
  kind: 'component';
  id: string;
  version: string;
  required: boolean;
  enabled: boolean | null;
  implementation?: LocalPreviewProposedComponentImplementationV1 | null;
  entries: readonly LocalPreviewProposedEntryV1[];
}>;

/**
 * Projects the component's structural participation without changing its
 * entry-derived aggregate. An exact required component with no manifest
 * members is a participating graph node even though it has no switch state to
 * aggregate.
 */
export function localPreviewComponentResolutionEnabled(
  component: Readonly<{
    required: boolean;
    enabled: boolean | null;
    entries: readonly unknown[];
  }>,
): boolean | null {
  if (component.enabled !== null) return component.enabled;
  return component.required && component.entries.length === 0
    ? true
    : null;
}

export type LocalPreviewPackageProvenanceV1 = 'actual' | 'user' | 'solver';

export type LocalPreviewProposedPackageV1 = Readonly<{
  kind: 'package';
  id: string;
  packageType: 'dlc' | 'mod';
  version: string | null;
  artifactSha256: string | null;
  availability:
    | 'available'
    | 'yanked'
    | 'withdrawn'
    | 'not-in-snapshot'
    | 'artifact-mismatch'
    | 'unresolved';
  enabled: boolean | null;
  entries: readonly LocalPreviewProposedEntryV1[];
  provenance: LocalPreviewPackageProvenanceV1;
}>;

export type LocalPreviewPackageHardPinV1 = Readonly<{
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
    reasons?: readonly LocalPreviewResolutionReasonV1[];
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
  resolution: LocalPreviewProposalResolutionStateV1;
}>;

export type LocalPreviewProposalUndoFrameV1 = Readonly<{
  actionId: string;
  before: LocalPreviewProposalSnapshotV1;
}>;

export type LocalPreviewProposalStateV1 = LocalPreviewProposalSnapshotV1 & Readonly<{
  sessionRevision: number;
  usedActionIds: readonly string[];
  undoStack: readonly LocalPreviewProposalUndoFrameV1[];
}>;

const exactReleaseEntrySchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
  defaultEnabled: z.boolean(),
});

export const localPreviewExactReleaseSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: z.enum(['dlc', 'mod']),
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  entries: z.array(exactReleaseEntrySchemaV1),
}).superRefine((release, context) => {
  if (!release.packageId.startsWith(`${release.packageType}:`)) {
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

export const localPreviewResolvedPackageSelectionSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: z.enum(['dlc', 'mod']),
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
}).superRefine((release, context) => {
  if (!release.packageId.startsWith(`${release.packageType}:`)) {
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

const localPreviewResolvedComponentSelectionSchemaV2 = z.strictObject({
  componentId: componentIdSchema,
  version: packageVersionSchema,
});

export type LocalPreviewResolvedComponentSelectionV2 = z.infer<
  typeof localPreviewResolvedComponentSelectionSchemaV2
>;

const resolutionDiagnosticCodeSchema = z.enum(localPreviewResolutionDiagnosticCodes);
const stableDiagnosticCodesSchema = z.array(resolutionDiagnosticCodeSchema);

export const localPreviewResolutionResultSchemaV2 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('resolved'),
    components: z.array(localPreviewResolvedComponentSelectionSchemaV2),
    packages: z.array(localPreviewResolvedPackageSelectionSchemaV1),
    diagnosticCodes: stableDiagnosticCodesSchema,
  }),
  z.strictObject({
    status: z.literal('unsatisfiable'),
    packages: z.array(z.never()).max(0),
    diagnosticCodes: stableDiagnosticCodesSchema.min(1),
    reasons: z.array(localPreviewResolutionReasonSchemaV1)
      .max(LOCAL_PREVIEW_RESOLUTION_REASON_LIMIT_V1)
      .optional(),
  }),
  z.strictObject({
    status: z.literal('incomplete'),
    packages: z.array(z.never()).max(0),
    diagnosticCodes: stableDiagnosticCodesSchema,
    reason: z.enum(localPreviewResolutionIncompleteReasons),
  }),
]);

export type LocalPreviewResolutionResultV2 = z.infer<
  typeof localPreviewResolutionResultSchemaV2
>;

export const LocalPreviewResolutionRequestSchemaVersion = 2 as const;

const localPreviewResolutionComponentSchemaV2 = z.discriminatedUnion('mode', [
  z.strictObject({
    componentId: componentIdSchema,
    version: packageVersionSchema,
    mode: z.literal('fixed'),
    enabled: z.boolean().nullable(),
  }),
  z.strictObject({
    componentId: componentIdSchema,
    version: packageVersionSchema,
    mode: z.literal('implementation-choice'),
    /** True only when this action explicitly selected this reviewed target. */
    selected: z.boolean(),
  }),
  z.strictObject({
    componentId: componentIdSchema,
    version: packageVersionSchema,
    mode: z.literal('unavailable'),
  }),
]);

export const localPreviewResolutionRequestSchemaV2 = z.strictObject({
  schemaVersion: z.literal(LocalPreviewResolutionRequestSchemaVersion),
  actionId: actionIdSchema,
  sessionRevision: z.number().int().nonnegative().safe(),
  operation: z.enum(['reconcile', 'repair']),
  components: z.array(localPreviewResolutionComponentSchemaV2).max(128),
  packages: z.array(z.strictObject({
    packageId: packageIdSchemaV1,
    installedPreference: packageVersionSchema.nullable(),
    proposedVersion: packageVersionSchema.nullable(),
    hardPin: packageVersionSchema.nullable(),
    enabled: z.boolean().nullable(),
    provenance: z.enum(['actual', 'user', 'solver']),
  })).max(10_000),
  hardExclusions: z.array(packageIdSchemaV1).max(10_000),
}).superRefine((request, context) => {
  for (const [key, values] of [
    ['components', request.components.map(({ componentId }) => componentId)],
    ['packages', request.packages.map(({ packageId }) => packageId)],
    ['hardExclusions', request.hardExclusions],
  ] as const) {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', path: [key], message: `${key} must be unique` });
    }
  }
});

export type LocalPreviewResolutionRequestV2 = z.infer<
  typeof localPreviewResolutionRequestSchemaV2
>;

/** A thin, public-facts-only port for the browser-local Rust/WASM adapter. */
export type LocalPreviewResolverPortV2 = Readonly<{
  resolve(request: LocalPreviewResolutionRequestV2):
    Promise<LocalPreviewResolutionResultV2>;
}>;

export const localPreviewReleaseDefaultsResultSchemaV1 = z.discriminatedUnion(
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
export type LocalPreviewReleaseDefaultsPortV1 = Readonly<{
  hydrate(selections: readonly LocalPreviewResolvedPackageSelectionV1[]):
    Promise<LocalPreviewReleaseDefaultsResultV1>;
}>;

export const localPreviewProposalActionSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('add-package'),
    packageId: packageIdSchemaV1,
    packageType: z.enum(['dlc', 'mod']),
  }),
  z.strictObject({
    kind: z.literal('select-exact-release'),
    release: localPreviewExactReleaseSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('pin-package'),
    selection: localPreviewResolvedPackageSelectionSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('remove-package'),
    packageId: packageIdSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('unlock-package'),
    packageId: packageIdSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('set-node-enabled'),
    target: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('component'), id: componentIdSchema }),
      z.strictObject({ kind: z.literal('package'), id: packageIdSchemaV1 }),
    ]),
    enabled: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('set-entry-enabled'),
    owner: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('component'), id: componentIdSchema }),
      z.strictObject({ kind: z.literal('package'), id: packageIdSchemaV1 }),
    ]),
    entryId: managedEntryIdSchema,
    enabled: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('reset-node-switch-defaults'),
    target: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('component'), id: componentIdSchema }),
      z.strictObject({ kind: z.literal('package'), id: packageIdSchemaV1 }),
    ]),
  }),
  z.strictObject({
    kind: z.literal('reset-entry-switch-default'),
    owner: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('component'), id: componentIdSchema }),
      z.strictObject({ kind: z.literal('package'), id: packageIdSchemaV1 }),
    ]),
    entryId: managedEntryIdSchema,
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
      kind: z.literal('set-node-enabled'),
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

export type LocalPreviewProposalInvariantErrorCode =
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
  constructor(readonly code: LocalPreviewProposalInvariantErrorCode) {
    super('Local preview proposal invariant failed');
    this.name = 'LocalPreviewProposalInvariantError';
  }
}

function fail(code: LocalPreviewProposalInvariantErrorCode): never {
  throw new LocalPreviewProposalInvariantError(code);
}

function compareBinaryText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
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
    resolution: state.resolution,
  });
}

function proposedEntryFromActual(
  entry: LocalPreviewActualEntryV1,
  implementation: LocalPreviewComponentImplementationObservationV1 | null,
): LocalPreviewProposedEntryV1 {
  const editable = entry.bindingStatus === 'exact'
    || entry.bindingStatus === 'modified'
    || (
      implementation?.observation.kind === 'custom'
      && entry.bindingStatus === 'alternative'
    )
    || (entry.bindingStatus === 'recognized' && entry.enabled !== null);
  return Object.freeze({
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    defaultEnabled: entry.defaultEnabled,
    implementationPeerEntryId: entry.implementationPeerEntryId ?? null,
    editable,
    source: 'actual',
  });
}

function proposedComponentFromActual(
  component: LocalPreviewActualComponentV1,
): LocalPreviewProposedComponentV1 {
  const observedImplementation = component.implementation ?? null;
  const implementation = observedImplementation === null
    ? null
    : Object.freeze({
        ...observedImplementation,
        targetComponentId: observedImplementation.observation.kind === 'reviewed'
          ? observedImplementation.observation.componentId
          : null,
      });
  return Object.freeze({
    kind: 'component',
    id: component.id,
    version: component.version,
    required: component.required,
    enabled: component.enabled,
    implementation,
    entries: Object.freeze(component.entries.map((entry) => (
      proposedEntryFromActual(entry, observedImplementation)
    ))),
  });
}

function proposedPackageFromActual(
  pkg: LocalPreviewActualPackageV1,
): LocalPreviewProposedPackageV1 {
  return Object.freeze({
    kind: 'package',
    id: pkg.id,
    packageType: pkg.packageType,
    version: pkg.selectedRelease?.version ?? null,
    artifactSha256: pkg.selectedRelease?.artifactSha256 ?? null,
    availability: pkg.selectedRelease?.availability ?? 'unresolved',
    enabled: pkg.enabled,
    entries: Object.freeze(pkg.entries.map((entry) => (
      proposedEntryFromActual(entry, null)
    ))),
    provenance: 'actual',
  });
}

function createState(input: Readonly<{
  actual: LocalPreviewActualStateV1 | null;
  components: readonly LocalPreviewProposedComponentV1[];
  packages: readonly LocalPreviewProposedPackageV1[];
  hardPins: readonly LocalPreviewPackageHardPinV1[];
  hardExclusions: readonly string[];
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
      compareBinaryText(left.id, right.id)
    )),
    packages: [...input.packages].sort((left, right) => (
      compareBinaryText(left.id, right.id)
    )),
    hardPins: [...input.hardPins].sort((left, right) => (
      compareBinaryText(left.packageId, right.packageId)
    )),
    hardExclusions: [...new Set(input.hardExclusions)].sort(compareBinaryText),
    usedActionIds: [...new Set(input.usedActionIds)].sort(compareBinaryText),
    undoStack: [...input.undoStack],
  }) as LocalPreviewProposalStateV1;
}

export function createLocalPreviewProposalStateV1(
  actual: LocalPreviewActualStateV1 | null = null,
): LocalPreviewProposalStateV1 {
  return createState({
    actual,
    components: actual?.components.map(proposedComponentFromActual) ?? [],
    packages: actual?.packages.map(proposedPackageFromActual) ?? [],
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
 * Migrates one exact PackageRelease by stable entryId. Existing switches are
 * carried, new entries use release defaults, and removed entries disappear.
 */
export function migrateLocalPreviewExactReleaseV1(
  current: LocalPreviewProposedPackageV1 | null,
  targetInput: LocalPreviewExactReleaseV1,
): LocalPreviewProposedPackageV1 {
  const target = localPreviewExactReleaseSchemaV1.parse(targetInput);
  const currentEntries = new Map((current?.entries ?? []).map((entry) => (
    [entry.entryId, entry] as const
  )));
  const enabled = current?.enabled ?? true;
  const entries = Object.freeze([...target.entries]
    .sort((left, right) => compareBinaryText(left.entryId, right.entryId))
    .map((entry): LocalPreviewProposedEntryV1 => {
      const currentEntry = currentEntries.get(entry.entryId);
      const carriesLocalSwitch = currentEntry?.editable === true;
      return Object.freeze({
        entryId: entry.entryId,
        kind: entry.kind,
        enabled: enabled === false
          ? false
          : carriesLocalSwitch
            ? currentEntry.enabled ?? entry.defaultEnabled
            : entry.defaultEnabled,
        defaultEnabled: entry.defaultEnabled,
        implementationPeerEntryId: null,
        editable: true,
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
    enabled,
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
      ...migrateLocalPreviewExactReleaseV1(actualPackage, target),
      provenance: 'actual' as const,
    });
  });

  return createState({
    actual,
    components: base.components,
    packages: [...merged, ...priorPackages.values()],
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
  ].sort((left, right) => compareBinaryText(left.id, right.id)));
}

function deriveProposedNodeEnabled(
  entries: readonly LocalPreviewProposedEntryV1[],
): boolean | null {
  if (entries.some(({ enabled }) => enabled === true)) return true;
  if (entries.length > 0 && entries.every(({ enabled }) => enabled === false)) {
    return false;
  }
  return null;
}

function proposedOwnerEnabled(
  owner: LocalPreviewProposedComponentV1 | LocalPreviewProposedPackageV1,
  entries: readonly LocalPreviewProposedEntryV1[],
): boolean | null {
  return owner.kind === 'component' && owner.implementation != null
    ? owner.implementation.targetComponentId === null
      ? null
      : owner.implementation.targetComponentId === owner.id
    : deriveProposedNodeEnabled(entries);
}

function implementationIsAddressable(
  implementation: LocalPreviewProposedComponentImplementationV1,
): boolean {
  return implementation.observation.kind !== 'unavailable';
}

function selectComponentImplementation(
  components: readonly LocalPreviewProposedComponentV1[],
  target: LocalPreviewProposedComponentV1,
): readonly LocalPreviewProposedComponentV1[] {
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
    group.length !== 2
    || group.some((component) => (
      component.implementation == null
      || component.implementation.sourceComponentId
        !== implementation.sourceComponentId
      || component.implementation.generatedComponentId
        !== implementation.generatedComponentId
      || !implementationIsAddressable(component.implementation)
    ))
  ) {
    fail('NODE_NOT_EDITABLE');
  }
  return Object.freeze(components.map((component) => {
    if (!groupIds.has(component.id) || component.implementation == null) {
      return component;
    }
    const selected = component.id === target.id;
    return Object.freeze({
      ...component,
      enabled: selected,
      entries: Object.freeze(component.entries.map((entry) => Object.freeze({
        ...entry,
        editable: selected
          && entry.kind !== 'unknown'
          && entry.enabled !== null
          && entry.defaultEnabled !== null,
      }))),
      implementation: Object.freeze({
        ...component.implementation,
        targetComponentId: target.id,
      }),
    });
  }));
}

function requireEditableEntries(
  entries: readonly LocalPreviewProposedEntryV1[],
): void {
  if (
    entries.length === 0
    || entries.some(({ defaultEnabled, editable, kind }) => (
      defaultEnabled === null || !editable || kind === 'unknown'
    ))
  ) {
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

function replacePhysicalImplementationEntryEnabled(
  state: Pick<LocalPreviewProposalSnapshotV1, 'components' | 'packages'>,
  owner: LocalPreviewProposedComponentV1,
  entry: LocalPreviewProposedEntryV1,
  enabled: boolean,
): Pick<LocalPreviewProposalSnapshotV1, 'components' | 'packages'> {
  const implementation = owner.implementation ?? null;
  const peerEntryId = entry.implementationPeerEntryId ?? null;
  if (
    implementation === null
    || implementation.observation.kind !== 'custom'
    || peerEntryId === null
  ) {
    return replaceOwnerEntries(
      state,
      { kind: 'component', id: owner.id },
      (entries) => entries.map((candidate) => (
        candidate.entryId === entry.entryId
          ? Object.freeze({ ...candidate, enabled })
          : candidate
      )),
    );
  }

  const groupIds = new Set([
    implementation.sourceComponentId,
    implementation.generatedComponentId,
  ]);
  const group = state.components.filter(({ id }) => groupIds.has(id));
  if (group.length !== 2) fail('ENTRY_NOT_EDITABLE');
  const physicalEntryIds = new Set([entry.entryId, peerEntryId]);
  if (group.some((component) => (
    component.implementation?.observation.kind !== 'custom'
    || !component.entries.some(({ entryId }) => physicalEntryIds.has(entryId))
  ))) {
    fail('ENTRY_NOT_EDITABLE');
  }

  return {
    components: state.components.map((component) => {
      if (!groupIds.has(component.id)) return component;
      const entries = Object.freeze(component.entries.map((candidate) => (
        physicalEntryIds.has(candidate.entryId)
          ? Object.freeze({ ...candidate, enabled })
          : candidate
      )));
      return Object.freeze({
        ...component,
        enabled: proposedOwnerEnabled(component, entries),
        entries,
      });
    }),
    packages: state.packages,
  };
}

function applyDirectAction(
  state: LocalPreviewProposalStateV1,
  action: LocalPreviewProposalActionV1,
  options: Readonly<{ allowUnsupportedSwitchMutation?: boolean }> = {},
): LocalPreviewProposalSnapshotV1 {
  if (
    state.actual?.cardContext === 'unsupported-card'
    && !(
      options.allowUnsupportedSwitchMutation === true
      && (
        action.kind === 'set-node-enabled'
        || action.kind === 'set-entry-enabled'
      )
    )
  ) {
    fail('CARD_CONTEXT_UNSUPPORTED');
  }

  let components = state.components;
  let packages = state.packages;
  let hardPins = state.hardPins;
  let hardExclusions = state.hardExclusions;

  switch (action.kind) {
    case 'add-package': {
      const existing = packages.find(({ id }) => id === action.packageId);
      if (existing) fail('PACKAGE_ALREADY_SELECTED');
      packages = Object.freeze([...packages, Object.freeze({
        kind: 'package' as const,
        id: action.packageId,
        packageType: action.packageType,
        version: null,
        artifactSha256: null,
        availability: 'unresolved' as const,
        enabled: true,
        entries: Object.freeze([]),
        provenance: 'user' as const,
      })]);
      hardExclusions = hardExclusions.filter((id) => id !== action.packageId);
      break;
    }
    case 'select-exact-release': {
      const current = packages.find(({ id }) => id === action.release.packageId) ?? null;
      const migrated = migrateLocalPreviewExactReleaseV1(current, action.release);
      packages = replacePackage(packages, Object.freeze({
        ...migrated,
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
    case 'pin-package': {
      const current = packages.find(({ id }) => id === action.selection.packageId) ?? null;
      const actual = state.actual?.packages.some(({ id }) => (
        id === action.selection.packageId
      )) ?? false;
      packages = replacePackage(packages, Object.freeze({
        kind: 'package' as const,
        id: action.selection.packageId,
        packageType: action.selection.packageType,
        version: action.selection.version,
        artifactSha256: action.selection.artifactSha256,
        availability: 'available' as const,
        enabled: current?.enabled ?? true,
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
    case 'set-node-enabled': {
      if (action.target.kind === 'component') {
        const current = components.find(({ id }) => id === action.target.id);
        if (!current) fail('NODE_UNKNOWN');
        if (current.implementation != null) {
          if (!action.enabled) {
            if (current.implementation.targetComponentId === current.id) {
              fail('NODE_REQUIRED');
            }
            break;
          }
          components = selectComponentImplementation(components, current);
          break;
        }
        if (current.required && !action.enabled) fail('NODE_REQUIRED');
        requireEditableEntries(current.entries);
        const entries = Object.freeze(current.entries.map((entry) => Object.freeze({
          ...entry,
          enabled: action.enabled ? entry.defaultEnabled : false,
        })));
        components = components.map((component) => component.id === current.id
          ? Object.freeze({
              ...component,
              enabled: proposedOwnerEnabled(component, entries),
              entries,
            })
          : component);
      } else {
        const current = packages.find(({ id }) => id === action.target.id);
        if (!current) fail('NODE_UNKNOWN');
        requireEditableEntries(current.entries);
        const entries = Object.freeze(current.entries.map((entry) => Object.freeze({
          ...entry,
          enabled: action.enabled ? entry.defaultEnabled : false,
        })));
        packages = packages.map((pkg) => pkg.id === current.id
          ? Object.freeze({
              ...pkg,
              enabled: deriveProposedNodeEnabled(entries),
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
      const customImplementation = owner.kind === 'component'
        && owner.implementation?.observation.kind === 'custom';
      if (owner.enabled !== true && !customImplementation) fail('NODE_NOT_EDITABLE');
      const entry = owner.entries.find(({ entryId }) => entryId === action.entryId);
      if (!entry) fail('ENTRY_UNKNOWN');
      if (!entry.editable || entry.defaultEnabled === null || entry.kind === 'unknown') {
        fail('ENTRY_NOT_EDITABLE');
      }
      ({ components, packages } = owner.kind === 'component'
        ? replacePhysicalImplementationEntryEnabled(
            { components, packages },
            owner,
            entry,
            action.enabled,
          )
        : replaceOwnerEntries(
            { components, packages },
            action.owner,
            (entries) => entries.map((candidate) => (
              candidate.entryId === action.entryId
                ? Object.freeze({ ...candidate, enabled: action.enabled })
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
      if (
        current.kind === 'component'
        && current.implementation?.targetComponentId === null
      ) fail('NODE_NOT_EDITABLE');
      requireEditableEntries(current.entries);
      ({ components, packages } = replaceOwnerEntries(
        { components, packages },
        owner,
        (entries) => entries.map((entry) => Object.freeze({
          ...entry,
          enabled: entry.defaultEnabled,
        })),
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
      if (!entry.editable || entry.defaultEnabled === null || entry.kind === 'unknown') {
        fail('ENTRY_NOT_EDITABLE');
      }
      ({ components, packages } = current.kind === 'component'
        ? replacePhysicalImplementationEntryEnabled(
            { components, packages },
            current,
            entry,
            entry.defaultEnabled,
          )
        : replaceOwnerEntries(
            { components, packages },
            owner,
            (entries) => entries.map((candidate) => (
              candidate.entryId === action.entryId
                ? Object.freeze({ ...candidate, enabled: candidate.defaultEnabled })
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

/**
 * Commits one explicit switch mutation without invoking candidate search.
 * Every result stays resolution-incomplete because unsupported cards cannot
 * enter candidate search.
 */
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
    resolution: Object.freeze({
      status: 'incomplete',
      diagnosticCodes: Object.freeze([]),
      incompleteReason: 'resolution-incomplete',
    }),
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
): LocalPreviewResolutionRequestV2 {
  const pins = new Map(direct.hardPins.map((pin) => [pin.packageId, pin.version] as const));
  const installed = new Map((direct.actual?.packages ?? []).map((pkg) => (
    [pkg.id, pkg.selectedRelease?.version ?? null] as const
  )));
  return deepFreezeLocalPreviewValue({
    schemaVersion: LocalPreviewResolutionRequestSchemaVersion,
    actionId,
    sessionRevision: state.sessionRevision + 1,
    operation: action.kind === 'repair' ? 'repair' : 'reconcile',
    components: direct.components.map((component): LocalPreviewResolutionRequestV2[
      'components'
    ][number] => {
      const implementation = component.implementation ?? null;
      return implementation !== null
        && implementationIsAddressable(implementation)
        ? {
            componentId: component.id,
            version: component.version,
            mode: 'implementation-choice',
            selected: action.kind === 'set-node-enabled'
              && action.enabled
              && action.target.kind === 'component'
              && action.target.id === component.id,
          }
        : implementation?.observation.kind === 'unavailable'
          || localPreviewComponentResolutionEnabled(component) === null
          ? {
              componentId: component.id,
              version: component.version,
              mode: 'unavailable',
            }
          : {
              componentId: component.id,
              version: component.version,
              mode: 'fixed',
              enabled: localPreviewComponentResolutionEnabled(component),
            };
    }),
    packages: direct.packages.map((pkg) => ({
      packageId: pkg.id,
      installedPreference: installed.get(pkg.id) ?? null,
      proposedVersion: pkg.version,
      hardPin: pins.get(pkg.id) ?? null,
      enabled: pkg.enabled,
      provenance: pkg.provenance,
    })),
    hardExclusions: direct.hardExclusions,
  }) as LocalPreviewResolutionRequestV2;
}

function implementationGroupKey(
  implementation: Pick<
    LocalPreviewProposedComponentImplementationV1,
    'generatedComponentId' | 'sourceComponentId'
  >,
): string {
  return `${implementation.sourceComponentId}\u0000${implementation.generatedComponentId}`;
}

function assertResolvedComponentSelections(
  direct: LocalPreviewProposalSnapshotV1,
  selections: readonly LocalPreviewResolvedComponentSelectionV2[],
  requested: readonly LocalPreviewResolutionRequestV2['components'][number][],
): void {
  const directById = new Map(direct.components.map((component) => (
    [component.id, component] as const
  )));
  const selectedById = new Map<string, LocalPreviewResolvedComponentSelectionV2>();
  const selectedImplementationGroups = new Set<string>();

  for (const selection of selections) {
    if (selectedById.has(selection.componentId)) fail('RESOLUTION_RESULT_INVALID');
    const component = directById.get(selection.componentId);
    if (!component || component.version !== selection.version) {
      fail('RESOLUTION_RESULT_INVALID');
    }
    selectedById.set(selection.componentId, selection);

    const implementation = component.implementation ?? null;
    if (implementation === null || !implementationIsAddressable(implementation)) {
      continue;
    }
    const groupKey = implementationGroupKey(implementation);
    if (selectedImplementationGroups.has(groupKey)) fail('RESOLUTION_RESULT_INVALID');
    const group = direct.components.filter(({ id }) => (
      id === implementation.sourceComponentId
      || id === implementation.generatedComponentId
    ));
    if (
      group.length !== 2
      || group.some((member) => {
        const memberImplementation = member.implementation ?? null;
        return memberImplementation === null
          || !implementationIsAddressable(memberImplementation)
          || implementationGroupKey(memberImplementation) !== groupKey;
      })
    ) {
      fail('RESOLUTION_RESULT_INVALID');
    }
    selectedImplementationGroups.add(groupKey);
  }

  for (const component of direct.components) {
    const implementation = component.implementation ?? null;
    if (implementation !== null && implementationIsAddressable(implementation)) {
      continue;
    }
    const expected = implementation?.observation.kind === 'unavailable'
      ? false
      : localPreviewComponentResolutionEnabled(component);
    if (expected === null || selectedById.has(component.id) !== expected) {
      fail('RESOLUTION_RESULT_INVALID');
    }
  }
  for (const component of requested) {
    if (
      component.mode === 'implementation-choice'
      && component.selected
      && !selectedById.has(component.componentId)
    ) {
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
    .sort((left, right) => compareBinaryText(left.packageId, right.packageId))
    .map((release): LocalPreviewProposedPackageV1 => {
      const current = currentById.get(release.packageId) ?? null;
      const migrated = migrateLocalPreviewExactReleaseV1(current, release);
      return Object.freeze({
        ...migrated,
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
  selections: readonly LocalPreviewResolvedComponentSelectionV2[],
  requested: readonly LocalPreviewResolutionRequestV2['components'][number][],
): readonly LocalPreviewProposedComponentV1[] {
  assertResolvedComponentSelections(direct, selections, requested);
  let components = direct.components;
  for (const selection of [...selections]
    .sort((left, right) => compareBinaryText(left.componentId, right.componentId))) {
    const target = components.find(({ id }) => id === selection.componentId);
    const implementation = target?.implementation ?? null;
    if (
      !target
      || implementation === null
      || !implementationIsAddressable(implementation)
    ) {
      continue;
    }
    components = selectComponentImplementation(components, target);
  }
  return components;
}

export type PreparedLocalPreviewProposalActionV1 = Readonly<{
  actionId: string;
  before: LocalPreviewProposalStateV1;
  direct: LocalPreviewProposalSnapshotV1;
  request: LocalPreviewResolutionRequestV2;
  result: LocalPreviewResolutionResultV2;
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
    resolver: LocalPreviewResolverPortV2;
  }>,
): Promise<PreparedLocalPreviewProposalActionV1> {
  const actionId = actionIdSchema.safeParse(input.actionId);
  const action = localPreviewProposalActionSchemaV1.safeParse(input.action);
  if (!actionId.success || !action.success) fail('ACTION_INVALID');
  if (state.usedActionIds.includes(actionId.data)) {
    fail('ACTION_ID_REUSED');
  }

  const direct = applyDirectAction(state, action.data);
  const request = resolutionRequest(state, direct, actionId.data, action.data);
  const result = localPreviewResolutionResultSchemaV2.parse(
    await input.resolver.resolve(request),
  );
  if (result.status === 'resolved') {
    assertResolvedComponentSelections(direct, result.components, request.components);
    assertResolvedPackageSelections(direct, result.packages);
  }
  return deepFreezeLocalPreviewValue({
    actionId: actionId.data,
    before: state,
    direct,
    request,
    result,
  }) as PreparedLocalPreviewProposalActionV1;
}

/** Commits a prepared action only after its selected release defaults are known. */
export function commitPreparedLocalPreviewProposalActionV1(
  prepared: PreparedLocalPreviewProposalActionV1,
  releaseDefaults: LocalPreviewReleaseDefaultsResultV1 | null,
): LocalPreviewProposalStateV1 {
  const { actionId, before, direct, request, result } = prepared;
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
          ...(result.reasons === undefined ? {} : { reasons: result.reasons }),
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
    ? applyResolvedComponentSelections(direct, result.components, request.components)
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
    resolver: LocalPreviewResolverPortV2;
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

/** Commits applied entry switches into owner participation and clears history. */
export function acceptCurrentLocalPreviewProposalStateV1(
  state: LocalPreviewProposalStateV1,
): LocalPreviewProposalStateV1 {
  if (state.undoStack.length === 0) return state;
  return createState({
    ...state,
    components: state.components.map((component) => Object.freeze({
      ...component,
      enabled: localPreviewAppliedComponentEnabled(component),
    })),
    packages: state.packages.map((pkg) => Object.freeze({
      ...pkg,
      enabled: deriveProposedNodeEnabled(pkg.entries) ?? pkg.enabled,
    })),
    undoStack: [],
  });
}

function proposedEntryEqual(
  left: LocalPreviewProposedEntryV1,
  right: LocalPreviewProposedEntryV1,
): boolean {
  return left.entryId === right.entryId
    && left.kind === right.kind
    && left.enabled === right.enabled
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
    && left.enabled === right.enabled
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
    && left.enabled === right.enabled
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
    return JSON.stringify(left.reasons ?? []) === JSON.stringify(right.reasons ?? []);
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
