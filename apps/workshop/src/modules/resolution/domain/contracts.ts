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
  sha256Schema,
} from '@/modules/content/domain';
import {
  packageIdSchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  semverRangeSchema,
} from '@/modules/content/domain';

export const ResolverRequestSchemaVersion = 2 as const;
export const TrustedCatalogSnapshotSchemaVersion = 2 as const;
export const ResolverResponseSchemaVersion = 2 as const;
export const ResolverVersion = 2 as const;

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

export const retainedPackageSelectionSchemaV2 = z.object({
  kind: z.literal('retain-exact'),
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
});

export const rootPackageSelectionSchemaV2 = z.union([
  packageSelectionRequestSchemaV1,
  retainedPackageSelectionSchemaV2,
]);

export const requestedPackageSchemaV2 = z.object({
  id: packageIdSchemaV1,
  selection: rootPackageSelectionSchemaV2,
});

export const candidatePackageSelectionSchemaV2 = z.object({
  id: packageIdSchemaV1,
  selection: packageSelectionRequestSchemaV1,
});

export const replaceableComponentPreferenceSchemaV2 = z.object({
  preferredComponentId: selectableCardComponentIdSchemaV1,
  candidateComponentIds: z.array(selectableCardComponentIdSchemaV1)
    .min(2)
    .superRefine((ids, context) => {
      unique(ids, (id) => id, context, 'Replaceable candidate CardComponent IDs must be unique');
    }),
}).superRefine((preference, context) => {
  if (!preference.candidateComponentIds.includes(preference.preferredComponentId)) {
    context.addIssue({
      code: 'custom',
      path: ['preferredComponentId'],
      message: 'The preferred CardComponent must belong to its replaceable candidate group',
    });
  }
});

export const resolverRequestDataSchemaV2 = z.object({
  cardDataName: cardDataNameSchemaV1,
  retainedComponentIds: z.array(selectableCardComponentIdSchemaV1)
    .superRefine((ids, context) => {
      unique(ids, (id) => id, context, 'Retained CardComponent IDs must be unique');
    }),
  replaceableComponentPreferences: z.array(replaceableComponentPreferenceSchemaV2)
    .superRefine((preferences, context) => {
      unique(
        preferences,
        ({ preferredComponentId }) => preferredComponentId,
        context,
        'Preferred CardComponent IDs must be unique',
      );
      const candidates = preferences.flatMap(({ candidateComponentIds }) => candidateComponentIds);
      unique(
        candidates,
        (id) => id,
        context,
        'A CardComponent may belong to only one replaceable candidate group',
      );
    }),
  packages: z.array(requestedPackageSchemaV2).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Requested package IDs must be unique');
  }),
  candidateSelections: z.array(candidatePackageSelectionSchemaV2)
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
  const retainedComponentIds = new Set(request.retainedComponentIds);
  for (const [groupIndex, preference] of request.replaceableComponentPreferences.entries()) {
    for (const candidateComponentId of preference.candidateComponentIds) {
      if (retainedComponentIds.has(candidateComponentId)) {
        context.addIssue({
          code: 'custom',
          path: ['replaceableComponentPreferences', groupIndex, 'candidateComponentIds'],
          message: 'Replaceable CardComponents cannot also be retained hard roots',
        });
        break;
      }
    }
  }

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

export const resolverRequestEnvelopeSchemaV2 = createEnvelopeSchema(
  ResolverRequestSchemaVersion,
  resolverRequestDataSchemaV2,
);

export const resolverRequestCodec = createVersionedEnvelopeCodec({
  schemaVersion: ResolverRequestSchemaVersion,
  dataSchema: resolverRequestDataSchemaV2,
  persistedSchema: resolverRequestEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

const builtinEntryDefinitionSchemaV1 = z.object({
  entryId: builtinEntryIdSchemaV1,
  kind: managedEntryKindSchemaV1,
  defaultEnabled: z.boolean(),
});

const packageEntryDefinitionSchemaV1 = z.object({
  entryId: entryIdSchema,
  kind: managedEntryKindSchemaV1,
  defaultEnabled: z.boolean(),
});

export const trustedCardComponentSchemaV1 = z.object({
  id: cardComponentIdSchemaV1,
  required: z.boolean(),
  dependencies: relationMapSchemaV1,
  conflicts: relationMapSchemaV1,
  entries: z.array(builtinEntryDefinitionSchemaV1)
    .superRefine((entries, context) => {
      unique(entries, ({ entryId }) => entryId, context, 'CardComponent entry IDs must be unique');
    }),
});

export const trustedCardManifestSchemaV1 = z.object({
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

export const trustedPackageReleaseSchemaV1 = z.object({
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
  entries: z.array(packageEntryDefinitionSchemaV1)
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

export const trustedCatalogSnapshotDataSchemaV2 = createTrustedCatalogSnapshotDataSchema(
  trustedPackageSchemaV2,
);

export const trustedCatalogSnapshotEnvelopeSchemaV2 = createEnvelopeSchema(
  TrustedCatalogSnapshotSchemaVersion,
  trustedCatalogSnapshotDataSchemaV2,
);

export const trustedCatalogSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: TrustedCatalogSnapshotSchemaVersion,
  dataSchema: trustedCatalogSnapshotDataSchemaV2,
  persistedSchema: trustedCatalogSnapshotEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

export const resolverIssueCodeSchemaV2 = z.enum([
  'CARD_NAME_UNRECOGNIZED',
  'CORE_VERSION_UNSUPPORTED',
  'REQUESTED_PACKAGE_UNAVAILABLE',
  'PINNED_RELEASE_UNAVAILABLE',
  'RETAINED_RELEASE_UNAVAILABLE',
  'PACKAGE_EXCLUDED',
  'REPLACEABLE_COMPONENT_GROUP_INVALID',
  'DEPENDENCY_TARGET_UNAVAILABLE',
  'DEPENDENCY_RANGE_UNSATISFIED',
  'NO_COMPATIBLE_RELEASE',
  'NODE_CONFLICT',
  'DEPENDENCY_CYCLE',
  'CORE_UNREACHABLE',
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

export const resolverIssueSchemaV2 = z.discriminatedUnion('code', [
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
  z.object({
    ...resolverIssueBaseShape,
    code: z.literal('REPLACEABLE_COMPONENT_GROUP_INVALID'),
    componentIds: z.array(selectableCardComponentIdSchemaV1).min(2),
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

export const selectedPackageReasonSchemaV2 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pinned') }),
  z.object({ kind: z.literal('retained-exact') }),
  z.object({ kind: z.literal('highest-available') }),
  z.object({
    kind: z.literal('constrained'),
    rejectedHigherCandidates: z.array(z.object({
      version: packageVersionSchema,
      issues: z.array(resolverIssueSchemaV2).min(1),
    })).min(1).superRefine((candidates, context) => {
      unique(candidates, ({ version }) => version, context, 'Rejected candidate versions must be unique');
    }),
  }),
]);

export const resolvedComponentSchemaV2 = z.object({
  id: cardComponentIdSchemaV1,
  required: z.boolean(),
  effectiveVersion: packageVersionSchema,
});

export const resolvedPackageSchemaV2 = z.object({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  blobIds: z.array(blobIdSchema).superRefine((ids, context) => {
    unique(ids, (id) => id, context, 'Resolved package Blob IDs must be unique');
  }),
  selection: selectedPackageReasonSchemaV2,
}).superRefine(validatePackageType);

export const resolvedCoreSchemaV1 = z.object({
  id: z.literal('daoyuan.core'),
  version: packageVersionSchema,
  cardManifestHash: cardManifestHashSchemaV1,
});

export const failedCoreSchemaV1 = resolvedCoreSchemaV1.omit({ id: true });

export const resolvedResponseDataSchemaV2 = z.object({
  status: z.literal('resolved'),
  resolverVersion: z.literal(ResolverVersion),
  core: resolvedCoreSchemaV1,
  components: z.array(resolvedComponentSchemaV2).superRefine((components, context) => {
    unique(components, ({ id }) => id, context, 'Resolved CardComponent IDs must be unique');
  }),
  packages: z.array(resolvedPackageSchemaV2).superRefine((packages, context) => {
    unique(packages, ({ id }) => id, context, 'Resolved package IDs must be unique');
  }),
  loadOrder: z.array(selectedNodeRefSchemaV1).superRefine((nodes, context) => {
    unique(nodes, ({ kind, id }) => `${kind}:${id}`, context, 'Load-order nodes must be unique');
  }),
}).superRefine((response, context) => {
  const componentById = new Map(response.components.map((component) => (
    [component.id, component]
  )));
  const selectedPackageIds = new Set(response.packages.map(({ id }) => id));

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

  const selectedNodeKeys = new Set([
    ...response.components.map(({ id }) => `component:${id}`),
    ...[...selectedPackageIds].map((id) => `package:${id}`),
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

export const failedResponseDataSchemaV2 = z.object({
  status: z.literal('failed'),
  resolverVersion: z.literal(ResolverVersion),
  core: failedCoreSchemaV1.optional(),
  issues: z.array(resolverIssueSchemaV2).min(1),
});

export const resolverResponseDataSchemaV2 = z.discriminatedUnion('status', [
  resolvedResponseDataSchemaV2,
  failedResponseDataSchemaV2,
]);

export const resolverResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  ResolverResponseSchemaVersion,
  resolverResponseDataSchemaV2,
);

export const resolverResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: ResolverResponseSchemaVersion,
  dataSchema: resolverResponseDataSchemaV2,
  persistedSchema: resolverResponseEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

export type ResolverRequestDataV2 = z.infer<typeof resolverRequestDataSchemaV2>;
export type TrustedCatalogSnapshotDataV2 = z.infer<typeof trustedCatalogSnapshotDataSchemaV2>;
export type TrustedCardManifestV1 = z.infer<typeof trustedCardManifestSchemaV1>;
export type TrustedPackageV2 = z.infer<typeof trustedPackageSchemaV2>;
export type TrustedPackageReleaseV1 = z.infer<typeof trustedPackageReleaseSchemaV1>;
export type TrustedPackageReleaseV2 = z.infer<typeof trustedPackageReleaseSchemaV2>;
export type ResolverIssueV2 = z.infer<typeof resolverIssueSchemaV2>;
export type SelectedNodeRefV1 = z.infer<typeof selectedNodeRefSchemaV1>;
export type ResolverResponseDataV2 = z.infer<typeof resolverResponseDataSchemaV2>;
export type ResolvedResponseDataV2 = z.infer<typeof resolvedResponseDataSchemaV2>;
export type FailedResponseDataV2 = z.infer<typeof failedResponseDataSchemaV2>;
