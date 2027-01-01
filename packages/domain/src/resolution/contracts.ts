import {
  addUnadmittedEntryKindIssues,
  type CardManifestData,
  cardEntryOwner,
  resolverNodeIdSchema,
  sourceContentHashSchema,
  cardComponentIdSchema,
  builtinEntryIdSchema,
} from '@daoyuan/domain/card-manifest';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';
import {
  cardCoreVersionSchema,
} from '@daoyuan/content/versioning/card-identity';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  blobIdSchema,
  entryIdSchema,
  sha256Schema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import { cardDlcs, builtinDlcsForManifest, DAOYUAN_CORE_ID, isBuiltinDlc, workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryContentVersionHasOperations,
  workshopEntryKindSchemaAt,
  installableWorkshopEntryKindSchemaAt,
  workshopEntryContentVersionSchema,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';

const TrustedCatalogSnapshotSchemaVersion = 2 as const;
/**
 * The resolution semantics a response was computed with. Version 2 resolves
 * the card as one core: historical component relations are interpreted, a
 * release that conflicts with a card component is ineligible, and no
 * component is a node.
 */
export const ResolverVersion = 2 as const;

const unique = <Value>(
  values: readonly Value[],
  keyOf: (value: Value) => string,
  context: z.RefinementCtx,
  message: string,
) => {
  const keys = values.map(keyOf);
  if (new Set(keys).size !== keys.length) {
    context.addIssue({ code: 'custom', message });
  }
};

const builtinEntryIdSchemaV1 = z.string()
  .min(1)
  .max(160)
  .regex(/^daoyuan\.(?:worldbook|character|regex)\.[^\s:]+$/u)
  .pipe(normalizedTextSchema);

const managedEntryKindSchemaV1 = installableWorkshopEntryKindSchemaAt(1);

/** The relations a release declares, each to a card component or a package. */
export const relationMapSchemaV1 = z.record(z.string().min(1), semverRangeSchema)
  .superRefine((relations, context) => {
    for (const targetId of Object.keys(relations)) {
      if (!resolverNodeIdSchema.safeParse(targetId).success) {
        context.addIssue({
          code: 'custom',
          path: [targetId],
          params: { relation: 'target' },
          message: 'Relation target must be a known CardComponent or package ID',
        });
      }
    }
  });

export const dependencyDeclarationSchemaV1 = z.object({
  declaredById: resolverNodeIdSchema,
  targetId: resolverNodeIdSchema,
  range: semverRangeSchema,
});

const packageSelectionRequestSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('solve') }),
  z.object({
    kind: z.literal('pin'),
    version: packageVersionSchema,
    artifactSha256: sha256Schema,
  }),
]);

const retainedPackageSelectionSchemaV1 = z.object({
  kind: z.literal('retain-exact'),
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
});

const rootPackageSelectionSchemaV1 = z.union([
  packageSelectionRequestSchemaV1,
  retainedPackageSelectionSchemaV1,
]);

const requestedPackageSchemaV1 = z.object({
  id: packageIdSchemaV1,
  selection: rootPackageSelectionSchemaV1,
});

const candidatePackageSelectionSchemaV1 = z.object({
  id: packageIdSchemaV1,
  selection: packageSelectionRequestSchemaV1,
});

/**
 * One resolution: the exact core the registered card fixes, the packages to
 * install and how each is selected. The card contributes no other choice:
 * `daoyuan.core` is always the root, and only it and packages are nodes.
 */
export const resolverRequestDataSchema = z.object({
  coreVersion: cardCoreVersionSchema,
  packages: z.array(requestedPackageSchemaV1).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Requested package IDs must be unique');
  }),
  candidateSelections: z.array(candidatePackageSelectionSchemaV1)
    .superRefine((selections, context) => {
      unique(
        selections,
        ({ id }) => id,
        context,
        'Candidate selection package IDs must be unique',
      );
    }),
  excludedPackageIds: z.array(packageIdSchemaV1)
    .superRefine((ids, context) => {
      unique(ids, (id) => id, context, 'Excluded package IDs must be unique');
    }),
}).superRefine((request, context) => {
  const rootPackageIds = new Set(request.packages.map(({ id }) => id));
  const candidateSelectionIds = new Set(request.candidateSelections.map(({ id }) => id));
  for (const [index, { id }] of request.candidateSelections.entries()) {
    if (rootPackageIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['candidateSelections', index, 'id'],
        message: 'A root package cannot also declare a dependency candidate selection',
      });
    }
  }

  for (const [index, id] of request.excludedPackageIds.entries()) {
    if (rootPackageIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['excludedPackageIds', index],
        message: 'A root package cannot also be explicitly excluded',
      });
    }
    if (candidateSelectionIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['excludedPackageIds', index],
        message: 'An excluded package cannot declare a dependency candidate selection',
      });
    }
  }
});

const builtinEntryDefinitionSchemaV1 = z.object({
  entryId: builtinEntryIdSchemaV1,
  kind: managedEntryKindSchemaV1,
  defaultEnabled: z.boolean(),
});

/**
 * Release entry definitions whose kinds belong to one entry-content version.
 * From the first version with operations an entry states its own: an
 * addition restates its default switch, a replacement names its target.
 */
function packageEntrySchemaAt(version: WorkshopEntryContentVersion) {
  const identity = z.object({ entryId: entryIdSchema, kind: workshopEntryKindSchemaAt(version) });
  const addition = identity.extend({ defaultEnabled: z.boolean() });
  return workshopEntryContentVersionHasOperations(version)
    ? z.discriminatedUnion('operation', [
        addition.extend({ operation: z.literal('add') }),
        identity.extend({ operation: z.literal('replace'), target: workshopEntryPatchTargetSchema }),
      ])
    : addition;
}

type PackageEntry = z.output<ReturnType<typeof packageEntrySchemaAt>>;

/** An addition of a version without operations has no operation tag. */
export type TrustedPackageEntryDefinition =
  | Readonly<Extract<PackageEntry, { defaultEnabled: boolean }> & { operation?: 'add' }>
  | Readonly<Extract<PackageEntry, { operation: 'replace' }>>;

function packageEntryDefinitionsSchemaAt(version: WorkshopEntryContentVersion) {
  const entry: z.ZodType<TrustedPackageEntryDefinition> = packageEntrySchemaAt(version);
  return z.array(entry).superRefine((entries, context) => {
    unique(entries, ({ entryId }) => entryId, context, 'Release entry IDs must be unique');
  });
}

function trustedCardComponentSchemaAt(version: WorkshopEntryContentVersion) {
  return z.object({
    id: cardComponentIdSchema,
    required: z.boolean(),
    dependencies: relationMapSchemaV1,
    conflicts: relationMapSchemaV1,
    entries: z.array(builtinEntryDefinitionSchemaV1.extend({
      kind: installableWorkshopEntryKindSchemaAt(version),
      entryId: version === 1 ? builtinEntryIdSchemaV1 : builtinEntryIdSchema.min(1).max(160),
    }))
      .superRefine((entries, context) => {
        unique(entries, ({ entryId }) => entryId, context, 'CardComponent entry IDs must be unique');
      }),
  });
}

function trustedCardManifestSchemaAt(version: WorkshopEntryContentVersion) {
  return z.object({
    coreVersion: cardCoreVersionSchema,
    cardManifestHash: sourceContentHashSchema,
    components: z.array(trustedCardComponentSchemaAt(version))
      .min(1)
      .superRefine((components, context) => {
        unique(components, ({ id }) => id, context, 'CardManifest component IDs must be unique');

        const core = components.find(({ id }) => id === DAOYUAN_CORE_ID);
        if (!core || !core.required) {
          context.addIssue({
            code: 'custom',
            path: ['components'],
            message: 'CardManifest must contain the required daoyuan.core component',
          });
        }

        const unexpectedRequiredIndex = components.findIndex(({ id, required }) => (
          id !== DAOYUAN_CORE_ID && required
        ));
        if (unexpectedRequiredIndex !== -1) {
          context.addIssue({
            code: 'custom',
            path: [unexpectedRequiredIndex, 'required'],
            message: 'Only daoyuan.core may be a required CardComponent',
          });
        }

        const entryIds = components.flatMap(({ entries }) => entries.map(({ entryId }) => entryId));
        if (new Set(entryIds).size !== entryIds.length) {
          context.addIssue({
            code: 'custom',
            path: ['components'],
            message: 'CardManifest entry IDs must have a single component owner',
          });
        }
      }),
  });
}

export const trustedCardManifestSchemaV1 = trustedCardManifestSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).extend({
  contentVersion: workshopEntryContentVersionSchema.optional(),
}).superRefine((manifest, context) => {
  manifest.components.forEach(({ entries }, index) => {
    addUnadmittedEntryKindIssues(entries, manifest.contentVersion, context, ['components', index, 'entries']);
  });
});

export const trustedPackageReleaseBaseSchemaV1 = z.object({
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  blobIds: z.array(blobIdSchema).superRefine((ids, context) => {
    unique(ids, (id) => id, context, 'Release Blob IDs must be unique');
  }),
  dependencies: relationMapSchemaV1.refine(
    (relations) => Object.keys(relations).length > 0,
    'A release must declare at least one dependency',
  ),
  conflicts: relationMapSchemaV1,
  entries: packageEntryDefinitionsSchemaAt(1),
});

const trustedPackageReleaseAvailabilitySchemaV1 = z.enum([
  'available',
  'yanked',
]);

const trustedPackageReleaseSchemaV1 = trustedPackageReleaseBaseSchemaV1.extend({
  availability: trustedPackageReleaseAvailabilitySchemaV1,
});

/** Release entries of the current entry-content version. */
export const trustedPackageEntryDefinitionsSchema = packageEntryDefinitionsSchemaAt(
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
);

/**
 * Catalog v2 releases tag the entry-content version their entry kinds belong
 * to; v1 releases are entry-content 1.
 */
const trustedPackageReleaseSchemaV2 = byWorkshopEntryContentVersion((version) => trustedPackageReleaseBaseSchemaV1.extend({
  contentVersion: z.literal(version),
  entries: packageEntryDefinitionsSchemaAt(version),
  availability: trustedPackageReleaseAvailabilitySchemaV1,
}));

const validatePackageType = (
  value: { id: string; type: WorkshopPackageType },
  context: z.RefinementCtx,
) => {
  if (workshopPackageTypeOf(value.id) !== value.type) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its ID namespace',
    });
  }
};

const unavailableReasonSchemaV1 = z.enum(['soft_deleted', 'not_published']);
const requestedPackageUnavailableReasonSchemaV1 = z.enum([
  'soft_deleted',
  'not_published',
  'unknown',
]);
const pinnedReleaseUnavailableReasonSchemaV1 = z.enum([
  'version_missing',
  'artifact_mismatch',
  'package_unavailable',
]);

function uniqueReleaseVersions<Release extends { version: string }>(
  releases: readonly Release[],
  context: z.RefinementCtx,
) {
  unique(releases, ({ version }) => version, context, 'Package release versions must be unique');
}

function createAvailableTrustedPackageSchema<
  ReleaseSchema extends z.ZodType<{ version: string }>,
>(
  releaseSchema: ReleaseSchema,
) {
  return z.object({
    availability: z.literal('available'),
    id: packageIdSchemaV1,
    type: packageTypeSchemaV1,
    releases: z.array(releaseSchema)
      .min(1)
      .superRefine(uniqueReleaseVersions),
  }).superRefine(validatePackageType);
}

function createUnavailableTrustedPackageSchema<
  ReleaseSchema extends z.ZodType<{ version: string }>,
>(
  releaseSchema: ReleaseSchema,
) {
  return z.object({
    availability: z.literal('unavailable'),
    id: packageIdSchemaV1,
    type: packageTypeSchemaV1,
    reason: unavailableReasonSchemaV1,
    releases: z.array(releaseSchema).default([])
      .superRefine(uniqueReleaseVersions),
  }).superRefine((value, context) => {
    validatePackageType(value, context);
    if (value.reason === 'soft_deleted' && value.releases.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['releases'],
        message: 'A soft-deleted package must retain its immutable releases',
      });
    }
    if (value.reason === 'not_published' && value.releases.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['releases'],
        message: 'A package without a published release cannot retain release artifacts',
      });
    }
  });
}

const availableTrustedPackageSchemaV1 = createAvailableTrustedPackageSchema(
  trustedPackageReleaseSchemaV1,
);

const unavailableTrustedPackageSchemaV1 = createUnavailableTrustedPackageSchema(
  trustedPackageReleaseSchemaV1,
);

const trustedPackageSchemaV1 = z.discriminatedUnion('availability', [
  availableTrustedPackageSchemaV1,
  unavailableTrustedPackageSchemaV1,
]);

export const trustedPackageSchemaV2 = z.discriminatedUnion('availability', [
  createAvailableTrustedPackageSchema(trustedPackageReleaseSchemaV2),
  createUnavailableTrustedPackageSchema(trustedPackageReleaseSchemaV2),
]);

/**
 * A catalog's package list. A reader that parsed each package on its own
 * passes a schema that keeps those values, so only the list rule runs again.
 */
export function trustedCatalogPackageListSchema<
  PackageSchema extends z.ZodType<{ id: string }>,
>(packageSchema: PackageSchema) {
  return z.array(packageSchema).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Catalog package IDs must be unique');
  });
}

function createTrustedCatalogSnapshotDataSchema<
  PackageSchema extends z.ZodType<{ id: string }>,
>(packageSchema: PackageSchema, manifestSchema: z.ZodType<z.infer<typeof trustedCardManifestSchemaV1>> = trustedCardManifestSchemaV1) {
  return z.object({
    cardManifests: z.array(manifestSchema)
      .superRefine((manifests, context) => {
        unique(manifests, ({ coreVersion }) => coreVersion, context, 'Core versions must be unique');
        unique(manifests, ({ cardManifestHash }) => cardManifestHash, context, 'CardManifest hashes must be unique');
      }),
    packages: trustedCatalogPackageListSchema(packageSchema),
  });
}

const trustedCatalogSnapshotDataSchemaV1 = createTrustedCatalogSnapshotDataSchema(
  trustedPackageSchemaV1,
  trustedCardManifestSchemaAt(1),
);

/** Shipped catalog envelope frozen inside v1/v2 ValidationSnapshots and v1/v2 BuildPlans. */
export const trustedCatalogSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  trustedCatalogSnapshotDataSchemaV1,
);

/** Catalog v2 tags each release; its other members are unchanged. */
export const trustedCatalogSnapshotDataSchemaV2 = createTrustedCatalogSnapshotDataSchema(
  trustedPackageSchemaV2,
);

const trustedCatalogSnapshotEnvelopeSchemaV2 = createEnvelopeSchema(
  TrustedCatalogSnapshotSchemaVersion,
  trustedCatalogSnapshotDataSchemaV2,
);

/**
 * Frozen snapshots and plans keep the exact catalog envelope they hashed.
 * Readers decode either version; v1 releases read as entry-content 1.
 */
export const trustedCatalogSnapshotEnvelopeSchema = z.discriminatedUnion('schemaVersion', [
  trustedCatalogSnapshotEnvelopeSchemaV1,
  trustedCatalogSnapshotEnvelopeSchemaV2,
]);

function migrateTrustedCatalogSnapshotV1(
  data: z.infer<typeof trustedCatalogSnapshotDataSchemaV1>,
): TrustedCatalogSnapshotDataV2 {
  return {
    ...data,
    packages: data.packages.map((pkg) => ({
      ...pkg,
      releases: pkg.releases.map((release) => ({ ...release, contentVersion: 1 as const })),
    })),
  };
}

export const trustedCatalogSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: TrustedCatalogSnapshotSchemaVersion,
  dataSchema: trustedCatalogSnapshotDataSchemaV2,
  persistedSchema: trustedCatalogSnapshotEnvelopeSchema,
  migrate: (persisted) => migrateTrustedCatalogSnapshotV1(persisted.data),
});

const resolverDecisionSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

const resolverIssueBaseShape = {
  message: workshopNormalizedLabelSchema.max(1_000),
  decisionTrail: z.array(resolverDecisionSchemaV1)
    .superRefine((decisions, context) => {
      unique(decisions, ({ packageId }) => packageId, context, 'Decision trail package IDs must be unique');
    }),
  dependencyPath: z.array(dependencyDeclarationSchemaV1),
} as const;

export const resolverIssueSchema = z.discriminatedUnion('code', [
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('CORE_VERSION_UNSUPPORTED'),
    coreVersion: cardCoreVersionSchema,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('REQUESTED_PACKAGE_UNAVAILABLE'),
    packageId: packageIdSchemaV1,
    reason: requestedPackageUnavailableReasonSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('PINNED_RELEASE_UNAVAILABLE'),
    packageId: packageIdSchemaV1,
    version: packageVersionSchema,
    artifactSha256: sha256Schema,
    reason: pinnedReleaseUnavailableReasonSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('RETAINED_RELEASE_UNAVAILABLE'),
    packageId: packageIdSchemaV1,
    version: packageVersionSchema,
    artifactSha256: sha256Schema,
    reason: pinnedReleaseUnavailableReasonSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('PACKAGE_EXCLUDED'),
    packageId: packageIdSchemaV1,
    declaration: dependencyDeclarationSchemaV1,
  }),
  // A historical release that conflicts with a card component cannot be
  // installed. The issue names the exact release and every such component.
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('RELEASE_INELIGIBLE'),
    packageId: packageIdSchemaV1,
    version: packageVersionSchema,
    componentIds: z.array(cardComponentIdSchema).min(1),
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('DEPENDENCY_TARGET_UNAVAILABLE'),
    declaration: dependencyDeclarationSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('DEPENDENCY_RANGE_UNSATISFIED'),
    declaration: dependencyDeclarationSchemaV1,
    availableVersions: z.array(packageVersionSchema)
      .superRefine((versions, context) => {
        unique(versions, (version) => version, context, 'Available versions must be unique');
      }),
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('NO_COMPATIBLE_RELEASE'),
    packageId: packageIdSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('NODE_CONFLICT'),
    declarations: z.array(dependencyDeclarationSchemaV1).min(1),
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('DEPENDENCY_CYCLE'),
    declarations: z.array(dependencyDeclarationSchemaV1).min(1),
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('CORE_UNREACHABLE'),
    nodeId: resolverNodeIdSchema,
  }),
]);

export const coreNodeRefSchema = z.object({
  kind: z.literal('core'),
  id: z.literal(DAOYUAN_CORE_ID),
});

export const packageNodeRefSchemaV1 = z.object({
  kind: z.literal('package'),
  id: packageIdSchemaV1,
});

const selectedNodeRefSchema = z.discriminatedUnion('kind', [
  coreNodeRefSchema,
  packageNodeRefSchemaV1,
]);

const selectedPackageReasonSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pinned') }),
  z.object({ kind: z.literal('retained-exact') }),
  z.object({ kind: z.literal('highest-available') }),
  z.object({
    kind: z.literal('constrained'),
    rejectedHigherCandidates: z.array(z.object({
      version: packageVersionSchema,
      issues: z.array(resolverIssueSchema).min(1),
    })).min(1).superRefine((candidates, context) => {
      unique(candidates, ({ version }) => version, context, 'Rejected candidate versions must be unique');
    }),
  }),
]);

const resolvedExternalPackageSchema = z.object({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  blobIds: z.array(blobIdSchema).superRefine((ids, context) => {
    unique(ids, (id) => id, context, 'Resolved package Blob IDs must be unique');
  }),
  selection: selectedPackageReasonSchemaV1,
});

const resolvedPackageSchemaV1 = z.union([
  resolvedExternalPackageSchema.superRefine(validatePackageType),
  resolvedExternalPackageSchema.pick({ version: true, selection: true }).extend({
    id: packageIdSchemaV1.refine(isBuiltinDlc),
    type: z.literal('dlc'),
    builtin: z.literal(true),
  }),
]);

const resolvedCoreSchemaV1 = z.object({
  id: z.literal(DAOYUAN_CORE_ID),
  version: cardCoreVersionSchema,
  cardManifestHash: sourceContentHashSchema,
});

const failedCoreSchemaV1 = resolvedCoreSchemaV1.omit({ id: true });

/**
 * A resolved configuration: the core, every selected package and one load
 * order over exactly those nodes. Core compatibility establishes the card
 * version; it promises neither an active script nor a feature selection,
 * because native switches are outside resolution.
 */
export const resolvedResponseDataSchema = z.object({
  status: z.literal('resolved'),
  resolverVersion: z.literal(ResolverVersion),
  core: resolvedCoreSchemaV1,
  packages: z.array(resolvedPackageSchemaV1).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Resolved package IDs must be unique');
  }),
  loadOrder: z.array(selectedNodeRefSchema).superRefine((nodes, context) => {
    unique(nodes, ({ kind, id }) => `${kind}:${id}`, context, 'Load-order nodes must be unique');
  }),
}).superRefine((response, context) => {
  const selectedNodeKeys = new Set([
    `core:${response.core.id}`,
    ...response.packages.map(({ id }) => `package:${id}`),
  ]);
  const loadOrderKeys = new Set(response.loadOrder.map(({ kind, id }) => `${kind}:${id}`));
  for (const [index, { kind, id }] of response.loadOrder.entries()) {
    if (!selectedNodeKeys.has(`${kind}:${id}`)) {
      context.addIssue({
        code: 'custom',
        path: ['loadOrder', index],
        message: 'Load order may contain only selected installed nodes',
      });
    }
  }
  for (const key of selectedNodeKeys) {
    if (!loadOrderKeys.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['loadOrder'],
        message: 'Load order must contain every selected installed node',
      });
      break;
    }
  }
});

const failedResponseDataSchema = z.object({
  status: z.literal('failed'),
  resolverVersion: z.literal(ResolverVersion),
  core: failedCoreSchemaV1.optional(),
  issues: z.array(resolverIssueSchema).min(1),
});

export const resolverResponseDataSchema = z.discriminatedUnion('status', [
  resolvedResponseDataSchema,
  failedResponseDataSchema,
]);

// The request and response are one in-process call's arguments and result:
// the solver and its callers always come from one build, so they carry no
// Envelope or schema version. The catalog is frozen into ValidationSnapshots
// and BuildPlans and keeps its versioned codec.
export type ResolverRequest = z.infer<typeof resolverRequestDataSchema>;
export type TrustedCatalogSnapshotDataV2 = z.infer<typeof trustedCatalogSnapshotDataSchemaV2>;
export type TrustedCardManifestV1 = z.infer<typeof trustedCardManifestSchemaV1>;
export type TrustedPackageV2 = z.infer<typeof trustedPackageSchemaV2>;
export type TrustedPackageReleaseV2 = z.infer<typeof trustedPackageReleaseSchemaV2>;
export type ResolverIssue = z.infer<typeof resolverIssueSchema>;
export type SelectedNodeRef = z.infer<typeof selectedNodeRefSchema>;
export type ResolverResponse = z.infer<typeof resolverResponseDataSchema>;
export type ResolvedResponse = z.infer<typeof resolvedResponseDataSchema>;
export type FailedResponse = z.infer<typeof failedResponseDataSchema>;

type TrustedCardEntry = TrustedCardManifestV1['components'][number]['entries'][number];

/** An owner may be referenced only on cards which actually offer it. */
export function trustedCardOwnerIds(card: Pick<TrustedCardManifestV1, 'coreVersion' | 'cardManifestHash'>) {
  builtinDlcsForManifest(card.coreVersion, card.cardManifestHash);
  return [DAOYUAN_CORE_ID, ...cardDlcs(card.coreVersion).map(dlc => dlc.packageId)];
}

/** Every owner and package a relation may name in a frozen catalog. */
export function trustedRelationTargetIds(
  catalog: Readonly<{
    cardManifests: readonly Pick<TrustedCardManifestV1, 'coreVersion' | 'cardManifestHash'>[];
    packages: readonly Readonly<{ id: string }>[];
  }>,
): ReadonlySet<string> {
  return new Set([
    ...catalog.cardManifests.flatMap(trustedCardOwnerIds),
    ...catalog.packages.map(({ id }) => id),
  ]);
}

/** Frozen catalogs retain all physical entries. Only the pinned card defines ownership. */
export function trustedCardOwnerEntries(manifest: TrustedCardManifestV1, ownerId: string): readonly TrustedCardEntry[] {
  const card = { preinstalledDlcs: builtinDlcsForManifest(manifest.coreVersion, manifest.cardManifestHash) };
  return manifest.components.flatMap(({ entries }) =>
    entries.filter(({ entryId }) => cardEntryOwner(card, entryId) === ownerId));
}

/** Who holds a built-in entry on this exact card, or undefined when the card has no such entry. */
export function trustedCardEntryOwnerId(manifest: TrustedCardManifestV1, entryId: string): string | undefined {
  return manifest.components.some(({ entries }) => entries.some((entry) => entry.entryId === entryId))
    ? cardEntryOwner({ preinstalledDlcs: builtinDlcsForManifest(manifest.coreVersion, manifest.cardManifestHash) }, entryId)
    : undefined;
}

/** A single card inventory keeps the existing frozen catalog shape. */
export function trustedCardManifestOfCore(card: Readonly<{
  coreVersion: TrustedCardManifestV1['coreVersion'];
  cardManifestHash: string;
  contentVersion?: WorkshopEntryContentVersion;
  entries: readonly TrustedCardEntry[];
}>): TrustedCardManifestV1 {
  return trustedCardManifestSchemaV1.parse({
    coreVersion: card.coreVersion,
    cardManifestHash: card.cardManifestHash,
    ...(card.contentVersion === undefined ? {} : { contentVersion: card.contentVersion }),
    components: [{
      id: DAOYUAN_CORE_ID,
      required: true,
      dependencies: {},
      conflicts: {},
      entries: card.entries,
    }],
  });
}

/** Project the verified distribution for both validation and publication. */
export function trustedCardManifestFromDistribution(card: CardManifestData, cardManifestHash: string) {
  return trustedCardManifestOfCore({
    coreVersion: card.coreVersion,
    cardManifestHash,
    ...(card.contentVersion === undefined ? {} : { contentVersion: card.contentVersion }),
    entries: card.entries.map(({ entryId, kind, defaultEnabled }) => ({ entryId, kind, defaultEnabled })),
  });
}
