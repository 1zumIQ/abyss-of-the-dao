import {
  DAOYUAN_CORE_COMPONENT_ID,
  cardComponentIdSchema,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  blobIdSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageIdSchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  semverRangeSchema,
  sha256Schema,
} from '@/modules/content/domain';

export const ResolverRequestSchemaVersion = 1 as const;
export const TrustedCatalogSnapshotSchemaVersion = 2 as const;
export const ResolverResponseSchemaVersion = 1 as const;
export const ResolverVersion = 1 as const;

export { packageIdSchemaV1, packageTypeSchemaV1 };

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

export const cardDataNameSchemaV1 = z.string()
  .min(1)
  .max(256)
  .pipe(normalizedTextSchema);

export const cardComponentIdSchemaV1 = cardComponentIdSchema;

export const selectableCardComponentIdSchemaV1 = cardComponentIdSchemaV1.refine(
  (componentId) => componentId !== DAOYUAN_CORE_COMPONENT_ID,
  { message: 'daoyuan.core cannot be selected explicitly' },
);

export const cardManifestHashSchemaV1 = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const resolutionNodeIdSchemaV1 = z.union([
  cardComponentIdSchemaV1,
  packageIdSchemaV1,
]);

export const builtinEntryIdSchemaV1 = z.string()
  .min(1)
  .max(160)
  .regex(/^daoyuan\.(?:worldbook|character|regex)\.[^\s:]+$/u)
  .pipe(normalizedTextSchema);

export const managedEntryIdSchemaV1 = z.union([
  builtinEntryIdSchemaV1,
  entryIdSchema,
]);
export const managedEntryKindSchemaV1 = z.enum(['worldbook', 'character', 'regex']);

const relationMapSchemaV1 = z.record(z.string().min(1), semverRangeSchema)
  .superRefine((relations, context) => {
    for (const targetId of Object.keys(relations)) {
      if (!resolutionNodeIdSchemaV1.safeParse(targetId).success) {
        context.addIssue({
          code: 'custom',
          path: [targetId],
          message: 'Relation target must be a known CardComponent or package ID',
        });
      }
    }
  });

export const dependencyDeclarationSchemaV1 = z.object({
  declaredById: resolutionNodeIdSchemaV1,
  targetId: resolutionNodeIdSchemaV1,
  range: semverRangeSchema,
});

export const packageSelectionRequestSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('solve') }),
  z.object({
    kind: z.literal('pin'),
    version: packageVersionSchema,
    artifactSha256: sha256Schema,
  }),
]);

export const requestedPackageSchemaV1 = z.object({
  id: packageIdSchemaV1,
  selection: packageSelectionRequestSchemaV1,
});

export const disabledPackageSchemaV1 = z.object({
  id: packageIdSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
});

export const entryStateInputSchemaV1 = z.object({
  entryId: managedEntryIdSchemaV1,
  enabled: z.boolean(),
});

export const completeEntryStatesSchemaV1 = z.array(entryStateInputSchemaV1)
  .superRefine((entries, context) => {
    unique(entries, ({ entryId }) => entryId, context, 'Entry state IDs must be unique');
  });

export const entryStateSourceSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('component'),
    coreVersion: packageVersionSchema,
    cardManifestHash: cardManifestHashSchemaV1,
  }),
  z.object({
    kind: z.literal('package'),
    version: packageVersionSchema,
    artifactSha256: sha256Schema,
  }),
]);

export const entryPolicySchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('preserve-current'),
    source: entryStateSourceSchemaV1,
    entries: completeEntryStatesSchemaV1,
  }),
  z.object({
    kind: z.literal('migrate-package-release'),
    fromVersion: packageVersionSchema,
    fromArtifactSha256: sha256Schema,
    entries: completeEntryStatesSchemaV1,
  }),
  z.object({ kind: z.literal('reset-to-defaults') }),
]);

export const requestedEntryPolicySchemaV1 = z.object({
  ownerId: resolutionNodeIdSchemaV1,
  policy: entryPolicySchemaV1,
});

export const resolverRequestDataSchemaV1 = z.object({
  cardDataName: cardDataNameSchemaV1,
  enabledComponentIds: z.array(selectableCardComponentIdSchemaV1)
    .superRefine((ids, context) => {
      unique(ids, (id) => id, context, 'Enabled CardComponent IDs must be unique');
    }),
  disabledComponentIds: z.array(selectableCardComponentIdSchemaV1).default([])
    .superRefine((ids, context) => {
      unique(ids, (id) => id, context, 'Disabled CardComponent IDs must be unique');
    }),
  packages: z.array(requestedPackageSchemaV1).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Requested package IDs must be unique');
  }),
  candidateSelections: z.array(requestedPackageSchemaV1).default([])
    .superRefine((selections, context) => {
      unique(
        selections,
        ({ id }) => id,
        context,
        'Candidate selection package IDs must be unique',
      );
    }),
  disabledPackages: z.array(disabledPackageSchemaV1).default([])
    .superRefine((packages, context) => {
      unique(packages, ({ id }) => id, context, 'Disabled package IDs must be unique');
    }),
  entryPolicies: z.array(requestedEntryPolicySchemaV1)
    .superRefine((policies, context) => {
      unique(policies, ({ ownerId }) => ownerId, context, 'Entry policy owners must be unique');
    }),
}).superRefine((request, context) => {
  const enabledComponentIds = new Set(request.enabledComponentIds);
  for (const [index, id] of request.disabledComponentIds.entries()) {
    if (enabledComponentIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['disabledComponentIds', index],
        message: 'A CardComponent cannot be enabled and explicitly disabled at the same time',
      });
    }
  }

  const activePackageIds = new Set(request.packages.map(({ id }) => id));
  const candidateSelectionIds = new Set(request.candidateSelections.map(({ id }) => id));
  for (const [index, { id }] of request.disabledPackages.entries()) {
    if (activePackageIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['disabledPackages', index, 'id'],
        message: 'A package cannot be active and explicitly disabled at the same time',
      });
    }
    if (candidateSelectionIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['disabledPackages', index, 'id'],
        message: 'A package cannot have a candidate selection and be explicitly disabled',
      });
    }
  }
  for (const [index, { id }] of request.candidateSelections.entries()) {
    if (activePackageIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['candidateSelections', index, 'id'],
        message: 'A root package cannot also declare a dependency candidate selection',
      });
    }
  }
});

export const resolverRequestEnvelopeSchemaV1 = createEnvelopeSchema(
  ResolverRequestSchemaVersion,
  resolverRequestDataSchemaV1,
);

export const resolverRequestCodec = createVersionedEnvelopeCodec({
  schemaVersion: ResolverRequestSchemaVersion,
  dataSchema: resolverRequestDataSchemaV1,
  persistedSchema: resolverRequestEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const strictBuiltinEntryDefinitionSchemaV1 = z.strictObject({
  entryId: builtinEntryIdSchemaV1,
  kind: managedEntryKindSchemaV1,
  defaultEnabled: z.boolean(),
});

const strictPackageEntryDefinitionSchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  kind: managedEntryKindSchemaV1,
  defaultEnabled: z.boolean(),
});

export const trustedCardComponentSchemaV1 = z.strictObject({
  id: cardComponentIdSchemaV1,
  required: z.boolean(),
  dependencies: relationMapSchemaV1,
  conflicts: relationMapSchemaV1,
  entries: z.array(strictBuiltinEntryDefinitionSchemaV1)
    .superRefine((entries, context) => {
      unique(entries, ({ entryId }) => entryId, context, 'CardComponent entry IDs must be unique');
    }),
});

export const trustedCardManifestSchemaV1 = z.strictObject({
  coreVersion: packageVersionSchema,
  cardManifestHash: cardManifestHashSchemaV1,
  components: z.array(trustedCardComponentSchemaV1)
    .min(1)
    .superRefine((components, context) => {
      unique(components, ({ id }) => id, context, 'CardManifest component IDs must be unique');

      const core = components.find(({ id }) => id === 'daoyuan.core');
      if (!core || !core.required) {
        context.addIssue({
          code: 'custom',
          path: ['components'],
          message: 'CardManifest must contain the required daoyuan.core component',
        });
      }

      const unexpectedRequiredIndex = components.findIndex(({ id, required }) => (
        id !== 'daoyuan.core' && required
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

export const trustedPackageReleaseSchemaV1 = z.strictObject({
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
  entries: z.array(strictPackageEntryDefinitionSchemaV1)
    .superRefine((entries, context) => {
      unique(entries, ({ entryId }) => entryId, context, 'Release entry IDs must be unique');
    }),
});

export const trustedPackageReleaseAvailabilitySchemaV2 = z.enum([
  'available',
  'yanked',
]);

export const trustedPackageReleaseSchemaV2 = trustedPackageReleaseSchemaV1.extend({
  availability: trustedPackageReleaseAvailabilitySchemaV2,
});

const validatePackageType = (
  value: { id: string; type: z.infer<typeof packageTypeSchemaV1> },
  context: z.RefinementCtx,
) => {
  if (!value.id.startsWith(`${value.type}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its ID namespace',
    });
  }
};

export const unavailableReasonSchemaV1 = z.enum(['soft_deleted', 'not_published']);
export const requestedPackageUnavailableReasonSchemaV1 = z.enum([
  'soft_deleted',
  'not_published',
  'unknown',
]);
export const pinnedReleaseUnavailableReasonSchemaV1 = z.enum([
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
  return z.strictObject({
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
  return z.strictObject({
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

export const availableTrustedPackageSchemaV1 = createAvailableTrustedPackageSchema(
  trustedPackageReleaseSchemaV1,
);

export const unavailableTrustedPackageSchemaV1 = createUnavailableTrustedPackageSchema(
  trustedPackageReleaseSchemaV1,
);

export const trustedPackageSchemaV1 = z.discriminatedUnion('availability', [
  availableTrustedPackageSchemaV1,
  unavailableTrustedPackageSchemaV1,
]);

export const availableTrustedPackageSchemaV2 = createAvailableTrustedPackageSchema(
  trustedPackageReleaseSchemaV2,
);

export const unavailableTrustedPackageSchemaV2 = createUnavailableTrustedPackageSchema(
  trustedPackageReleaseSchemaV2,
);

export const trustedPackageSchemaV2 = z.discriminatedUnion('availability', [
  availableTrustedPackageSchemaV2,
  unavailableTrustedPackageSchemaV2,
]);

function createTrustedCatalogSnapshotDataSchema<
  PackageSchema extends z.ZodType<{ id: string }>,
>(packageSchema: PackageSchema) {
  return z.object({
    cardManifests: z.array(trustedCardManifestSchemaV1)
      .superRefine((manifests, context) => {
        unique(manifests, ({ coreVersion }) => coreVersion, context, 'Core versions must be unique');
        unique(manifests, ({ cardManifestHash }) => cardManifestHash, context, 'CardManifest hashes must be unique');
      }),
    packages: z.array(packageSchema).superRefine((packages, context) => {
      unique(packages, ({ id }) => id, context, 'Catalog package IDs must be unique');
    }),
  });
}

export const trustedCatalogSnapshotDataSchemaV1 = createTrustedCatalogSnapshotDataSchema(
  trustedPackageSchemaV1,
);

export const trustedCatalogSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  trustedCatalogSnapshotDataSchemaV1,
);

export const trustedCatalogSnapshotDataSchemaV2 = createTrustedCatalogSnapshotDataSchema(
  trustedPackageSchemaV2,
);

export const trustedCatalogSnapshotEnvelopeSchemaV2 = createEnvelopeSchema(
  TrustedCatalogSnapshotSchemaVersion,
  trustedCatalogSnapshotDataSchemaV2,
);

export const trustedCatalogSnapshotPersistedEnvelopeSchema = z.discriminatedUnion(
  'schemaVersion',
  [
    trustedCatalogSnapshotEnvelopeSchemaV1,
    trustedCatalogSnapshotEnvelopeSchemaV2,
  ],
);

function migrateTrustedCatalogSnapshotDataV1(
  data: z.infer<typeof trustedCatalogSnapshotDataSchemaV1>,
): z.infer<typeof trustedCatalogSnapshotDataSchemaV2> {
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: data.cardManifests,
    packages: data.packages.map((workshopPackage) => ({
      ...workshopPackage,
      releases: workshopPackage.releases.map((release) => ({
        ...release,
        availability: 'available' as const,
      })),
    })),
  });
}

/**
 * Normalizes historical in-memory snapshot data embedded in older validation
 * records. Persisted envelopes must still be decoded with the versioned codec.
 */
export function decodeTrustedCatalogSnapshotData(
  value: unknown,
): z.infer<typeof trustedCatalogSnapshotDataSchemaV2> {
  const current = trustedCatalogSnapshotDataSchemaV2.safeParse(value);
  if (current.success) return current.data;
  return migrateTrustedCatalogSnapshotDataV1(
    trustedCatalogSnapshotDataSchemaV1.parse(value),
  );
}

function hasCurrentReleaseAvailability(
  data:
  | z.infer<typeof trustedCatalogSnapshotDataSchemaV1>
  | z.infer<typeof trustedCatalogSnapshotDataSchemaV2>,
): data is z.infer<typeof trustedCatalogSnapshotDataSchemaV2> {
  return data.packages.every((workshopPackage) => (
    workshopPackage.releases.every((release) => 'availability' in release)
  ));
}

/** Normalizes an already-decoded trusted historical snapshot for pure domain use. */
export function normalizeTrustedCatalogSnapshotData(
  data:
  | z.infer<typeof trustedCatalogSnapshotDataSchemaV1>
  | z.infer<typeof trustedCatalogSnapshotDataSchemaV2>,
): z.infer<typeof trustedCatalogSnapshotDataSchemaV2> {
  return hasCurrentReleaseAvailability(data)
    ? data
    : migrateTrustedCatalogSnapshotDataV1(data);
}

const trustedCatalogSnapshotCurrentCodec = createVersionedEnvelopeCodec({
  schemaVersion: TrustedCatalogSnapshotSchemaVersion,
  dataSchema: trustedCatalogSnapshotDataSchemaV2,
  persistedSchema: trustedCatalogSnapshotPersistedEnvelopeSchema,
  migrate: (persisted) => persisted.schemaVersion === 1
    ? migrateTrustedCatalogSnapshotDataV1(persisted.data)
    : persisted.data,
});

export const trustedCatalogSnapshotCodec = Object.freeze({
  ...trustedCatalogSnapshotCurrentCodec,
  encode(data: unknown) {
    return trustedCatalogSnapshotCurrentCodec.encode(
      decodeTrustedCatalogSnapshotData(data),
    );
  },
  encodeJson(data: unknown) {
    return trustedCatalogSnapshotCurrentCodec.encodeJson(
      decodeTrustedCatalogSnapshotData(data),
    );
  },
});

export const resolverIssueCodeSchemaV1 = z.enum([
  'CARD_NAME_UNRECOGNIZED',
  'CORE_VERSION_UNSUPPORTED',
  'REQUESTED_PACKAGE_UNAVAILABLE',
  'PINNED_RELEASE_UNAVAILABLE',
  'DEPENDENCY_TARGET_UNAVAILABLE',
  'DEPENDENCY_RANGE_UNSATISFIED',
  'NO_COMPATIBLE_RELEASE',
  'NODE_CONFLICT',
  'DEPENDENCY_CYCLE',
  'CORE_UNREACHABLE',
  'ENTRY_STATE_MISMATCH',
]);

export const entryStateMismatchReasonSchemaV1 = z.enum([
  'missing_policy',
  'unexpected_policy',
  'source_mismatch',
  'entry_set_mismatch',
  'migration_source_unavailable',
  'migration_target_not_newer',
  'policy_not_applicable',
  'disabled_dependency_required',
  'disabled_source_unavailable',
]);

export const resolverDecisionSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

const resolverIssueBaseShape = {
  message: labelSchema.max(1_000),
  decisionTrail: z.array(resolverDecisionSchemaV1)
    .superRefine((decisions, context) => {
      unique(decisions, ({ packageId }) => packageId, context, 'Decision trail package IDs must be unique');
    }),
  dependencyPath: z.array(dependencyDeclarationSchemaV1),
} as const;

export const resolverIssueSchemaV1 = z.discriminatedUnion('code', [
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('CARD_NAME_UNRECOGNIZED'),
    cardDataName: cardDataNameSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('CORE_VERSION_UNSUPPORTED'),
    coreVersion: packageVersionSchema,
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
    nodeId: resolutionNodeIdSchemaV1,
  }),
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('ENTRY_STATE_MISMATCH'),
    ownerId: resolutionNodeIdSchemaV1,
    reason: entryStateMismatchReasonSchemaV1,
  }),
]);

export const componentNodeRefSchemaV1 = z.object({
  kind: z.literal('component'),
  id: cardComponentIdSchemaV1,
});

export const packageNodeRefSchemaV1 = z.object({
  kind: z.literal('package'),
  id: packageIdSchemaV1,
});

export const selectedNodeRefSchemaV1 = z.discriminatedUnion('kind', [
  componentNodeRefSchemaV1,
  packageNodeRefSchemaV1,
]);

export const selectedPackageReasonSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pinned') }),
  z.object({ kind: z.literal('highest-available') }),
  z.object({
    kind: z.literal('constrained'),
    rejectedHigherCandidates: z.array(z.object({
      version: packageVersionSchema,
      issues: z.array(resolverIssueSchemaV1).min(1),
    })).min(1).superRefine((candidates, context) => {
      unique(candidates, ({ version }) => version, context, 'Rejected candidate versions must be unique');
    }),
  }),
]);

export const resolvedComponentSchemaV1 = z.object({
  id: cardComponentIdSchemaV1,
  required: z.boolean(),
  enabled: z.boolean(),
  effectiveVersion: packageVersionSchema,
});

export const resolvedPackageSchemaV1 = z.object({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  blobIds: z.array(blobIdSchema).superRefine((ids, context) => {
    unique(ids, (id) => id, context, 'Resolved package Blob IDs must be unique');
  }),
  selection: selectedPackageReasonSchemaV1,
}).superRefine(validatePackageType);

export const resolvedDisabledPackageSchemaV1 = z.object({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  blobIds: z.array(blobIdSchema).superRefine((ids, context) => {
    unique(ids, (id) => id, context, 'Disabled package Blob IDs must be unique');
  }),
}).superRefine(validatePackageType);

export const resolvedEntryStateSchemaV1 = z.object({
  owner: selectedNodeRefSchemaV1,
  entryId: managedEntryIdSchemaV1,
  kind: managedEntryKindSchemaV1,
  enabled: z.boolean(),
});

export const resolvedCoreSchemaV1 = z.object({
  id: z.literal('daoyuan.core'),
  version: packageVersionSchema,
  cardManifestHash: cardManifestHashSchemaV1,
});

export const failedCoreSchemaV1 = resolvedCoreSchemaV1.omit({ id: true });

export const resolvedResponseDataSchemaV1 = z.object({
  status: z.literal('resolved'),
  resolverVersion: z.literal(ResolverVersion),
  core: resolvedCoreSchemaV1,
  components: z.array(resolvedComponentSchemaV1).superRefine((components, context) => {
    unique(components, ({ id }) => id, context, 'Resolved CardComponent IDs must be unique');
  }),
  packages: z.array(resolvedPackageSchemaV1).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Resolved package IDs must be unique');
  }),
  disabledPackages: z.array(resolvedDisabledPackageSchemaV1).default([])
    .superRefine((packages, context) => {
      unique(packages, ({ id }) => id, context, 'Disabled package IDs must be unique');
    }),
  entryStates: z.array(resolvedEntryStateSchemaV1)
    .superRefine((entries, context) => {
      unique(
        entries,
        ({ owner, entryId }) => `${owner.kind}:${owner.id}:${entryId}`,
        context,
        'Resolved entry states must be unique per owner',
      );
    }),
  loadOrder: z.array(selectedNodeRefSchemaV1).superRefine((nodes, context) => {
    unique(nodes, ({ kind, id }) => `${kind}:${id}`, context, 'Load-order nodes must be unique');
  }),
}).superRefine((response, context) => {
  const componentById = new Map(response.components.map((component) => (
    [component.id, component]
  )));
  const activePackageIds = new Set(response.packages.map(({ id }) => id));
  const disabledPackageIds = new Set(response.disabledPackages.map(({ id }) => id));

  const coreComponent = componentById.get('daoyuan.core');
  if (!coreComponent) {
    context.addIssue({
      code: 'custom',
      path: ['components'],
      message: 'Resolved CardComponents must contain daoyuan.core',
    });
  } else {
    if (!coreComponent.required) {
      context.addIssue({
        code: 'custom',
        path: ['components', response.components.indexOf(coreComponent), 'required'],
        message: 'The resolved daoyuan.core component must be required',
      });
    }
    if (!coreComponent.enabled) {
      context.addIssue({
        code: 'custom',
        path: ['components', response.components.indexOf(coreComponent), 'enabled'],
        message: 'The resolved daoyuan.core component must be enabled',
      });
    }
  }

  for (const [index, component] of response.components.entries()) {
    if (component.effectiveVersion !== response.core.version) {
      context.addIssue({
        code: 'custom',
        path: ['components', index, 'effectiveVersion'],
        message: 'Resolved CardComponent versions must match the resolved core version',
      });
    }
  }

  for (const id of disabledPackageIds) {
    if (activePackageIds.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['disabledPackages'],
        message: 'A resolved package cannot also be explicitly disabled',
      });
    }
  }

  const activeNodeKeys = new Set([
    ...response.components
      .filter(({ enabled }) => enabled)
      .map(({ id }) => `component:${id}`),
    ...response.packages.map(({ id }) => `package:${id}`),
  ]);
  const loadOrderKeys = new Set(response.loadOrder.map(({ kind, id }) => `${kind}:${id}`));
  for (const [index, { kind, id }] of response.loadOrder.entries()) {
    if (!activeNodeKeys.has(`${kind}:${id}`)) {
      context.addIssue({
        code: 'custom',
        path: ['loadOrder', index],
        message: 'Load order may contain only enabled CardComponents and active packages',
      });
    }
  }
  for (const key of activeNodeKeys) {
    if (!loadOrderKeys.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['loadOrder'],
        message: 'Load order must contain every enabled CardComponent and active package',
      });
      break;
    }
  }

  for (const [index, { owner, enabled }] of response.entryStates.entries()) {
    if (owner.kind === 'component') {
      const component = componentById.get(owner.id);
      if (!component) {
        context.addIssue({
          code: 'custom',
          path: ['entryStates', index, 'owner'],
          message: 'Resolved entry owner must reference a projected CardComponent',
        });
      } else if (!component.enabled && enabled) {
        context.addIssue({
          code: 'custom',
          path: ['entryStates', index, 'enabled'],
          message: 'Disabled CardComponent entries must all be disabled',
        });
      }
      continue;
    }

    if (!activePackageIds.has(owner.id) && !disabledPackageIds.has(owner.id)) {
      context.addIssue({
        code: 'custom',
        path: ['entryStates', index, 'owner'],
        message: 'Resolved entry owner must reference an active or disabled package',
      });
    } else if (disabledPackageIds.has(owner.id) && enabled) {
      context.addIssue({
        code: 'custom',
        path: ['entryStates', index, 'enabled'],
        message: 'Disabled package entries must all be disabled',
      });
    }
  }
});

export const failedResponseDataSchemaV1 = z.object({
  status: z.literal('failed'),
  resolverVersion: z.literal(ResolverVersion),
  core: failedCoreSchemaV1.optional(),
  issues: z.array(resolverIssueSchemaV1).min(1),
});

export const resolverResponseDataSchemaV1 = z.discriminatedUnion('status', [
  resolvedResponseDataSchemaV1,
  failedResponseDataSchemaV1,
]);

export const resolverResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  ResolverResponseSchemaVersion,
  resolverResponseDataSchemaV1,
);

export const resolverResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: ResolverResponseSchemaVersion,
  dataSchema: resolverResponseDataSchemaV1,
  persistedSchema: resolverResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type ResolverRequestDataV1 = z.infer<typeof resolverRequestDataSchemaV1>;
export type TrustedCatalogSnapshotDataV1 = z.infer<typeof trustedCatalogSnapshotDataSchemaV1>;
export type TrustedCatalogSnapshotDataV2 = z.infer<typeof trustedCatalogSnapshotDataSchemaV2>;
export type TrustedCardManifestV1 = z.infer<typeof trustedCardManifestSchemaV1>;
export type TrustedPackageV1 = z.infer<typeof trustedPackageSchemaV1>;
export type TrustedPackageV2 = z.infer<typeof trustedPackageSchemaV2>;
export type TrustedPackageReleaseV1 = z.infer<typeof trustedPackageReleaseSchemaV1>;
export type TrustedPackageReleaseV2 = z.infer<typeof trustedPackageReleaseSchemaV2>;
export type ResolverIssueV1 = z.infer<typeof resolverIssueSchemaV1>;
export type SelectedNodeRefV1 = z.infer<typeof selectedNodeRefSchemaV1>;
export type ResolverResponseDataV1 = z.infer<typeof resolverResponseDataSchemaV1>;
export type ResolvedResponseDataV1 = z.infer<typeof resolvedResponseDataSchemaV1>;
export type FailedResponseDataV1 = z.infer<typeof failedResponseDataSchemaV1>;
