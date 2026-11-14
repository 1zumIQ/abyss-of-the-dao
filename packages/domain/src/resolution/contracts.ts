import {
  DAOYUAN_CORE_COMPONENT_ID,
  cardComponentIdSchema,
  builtinEntryIdSchema,
} from '@daoyuan/domain/card-manifest';
import {
  cardCoreVersionSchema,
} from '@daoyuan/content/versioning/card-identity';
import {
  createEnvelopeSchema,
  createCurrentVersionedEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  blobIdSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  sha256Schema,
} from '@daoyuan/domain/mod-content';
import {
  packageIdSchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content';
import { workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindSchemaAt,
  installableWorkshopEntryKindSchemaAt,
  workshopEntryContentVersionSchema,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';

export const ResolverRequestSchemaVersion = 1 as const;
const TrustedCatalogSnapshotSchemaVersion = 2 as const;
export const ResolverResponseSchemaVersion = 1 as const;
export const ResolverVersion = 1 as const;

export { packageIdSchemaV1 };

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

export const cardComponentIdSchemaV1 = cardComponentIdSchema;
export const cardCoreVersionSchemaV1 = cardCoreVersionSchema;

export const selectableCardComponentIdSchemaV1 = cardComponentIdSchemaV1.refine(
  (componentId) => componentId !== DAOYUAN_CORE_COMPONENT_ID,
  { message: 'daoyuan.core cannot be selected explicitly' },
);

const cardManifestHashSchemaV1 = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const resolutionNodeIdSchemaV1 = z.union([
  cardComponentIdSchemaV1,
  packageIdSchemaV1,
]);

const builtinEntryIdSchemaV1 = z.string()
  .min(1)
  .max(160)
  .regex(/^daoyuan\.(?:worldbook|character|regex)\.[^\s:]+$/u)
  .pipe(normalizedTextSchema);

const managedEntryKindSchemaV1 = installableWorkshopEntryKindSchemaAt(1);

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

const replaceableComponentPreferenceSchemaV1 = z.object({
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

export const resolverRequestDataSchemaV1 = z.object({
  coreVersion: cardCoreVersionSchemaV1,
  retainedComponentIds: z.array(selectableCardComponentIdSchemaV1)
    .superRefine((ids, context) => {
      unique(ids, (id) => id, context, 'Retained CardComponent IDs must be unique');
    }),
  replaceableComponentPreferences: z.array(replaceableComponentPreferenceSchemaV1)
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

export const resolverRequestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ResolverRequestSchemaVersion,
  dataSchema: resolverRequestDataSchemaV1,
});

const builtinEntryDefinitionSchemaV1 = z.object({
  entryId: builtinEntryIdSchemaV1,
  kind: managedEntryKindSchemaV1,
  defaultEnabled: z.boolean(),
});

/** Release entry definitions whose kinds belong to one entry-content version. */
function packageEntryDefinitionsSchemaAt(version: WorkshopEntryContentVersion) {
  return z.array(z.object({
    entryId: entryIdSchema,
    kind: workshopEntryKindSchemaAt(version),
    defaultEnabled: z.boolean(),
  })).superRefine((entries, context) => {
    unique(entries, ({ entryId }) => entryId, context, 'Release entry IDs must be unique');
  });
}

function trustedCardComponentSchemaAt(version: WorkshopEntryContentVersion) {
  return z.object({
    id: cardComponentIdSchemaV1,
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
    coreVersion: cardCoreVersionSchemaV1,
    cardManifestHash: cardManifestHashSchemaV1,
    components: z.array(trustedCardComponentSchemaAt(version))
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
}

export const trustedCardManifestSchemaV1 = trustedCardManifestSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).extend({
  contentVersion: workshopEntryContentVersionSchema.optional(),
}).superRefine((manifest, context) => {
  const kinds = installableWorkshopEntryKindSchemaAt(manifest.contentVersion ?? 1);
  manifest.components.forEach((component, componentIndex) => component.entries.forEach((entry, entryIndex) => {
    if (!kinds.safeParse(entry.kind).success) {
      context.addIssue({
        code: 'custom',
        path: ['components', componentIndex, 'entries', entryIndex, 'kind'],
        message: 'Entry kind is not admitted by the manifest entry-content version',
      });
    }
  }));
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

function createTrustedCatalogSnapshotDataSchema<
  PackageSchema extends z.ZodType<{ id: string }>,
>(packageSchema: PackageSchema, manifestSchema: z.ZodType<z.infer<typeof trustedCardManifestSchemaV1>> = trustedCardManifestSchemaV1) {
  return z.object({
    cardManifests: z.array(manifestSchema)
      .superRefine((manifests, context) => {
        unique(manifests, ({ coreVersion }) => coreVersion, context, 'Core versions must be unique');
        unique(manifests, ({ cardManifestHash }) => cardManifestHash, context, 'CardManifest hashes must be unique');
      }),
    packages: z.array(packageSchema).superRefine((packages, context) => {
      unique(packages, ({ id }) => id, context, 'Catalog package IDs must be unique');
    }),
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
export const trustedCatalogSnapshotEnvelopeSchema = z.union([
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
  migrate: (persisted) => persisted.schemaVersion === 1
    ? migrateTrustedCatalogSnapshotV1(persisted.data)
    : persisted.data,
});

export const resolverIssueCodeSchemaV1 = z.enum([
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

const resolverDecisionSchemaV1 = z.object({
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
    code: z.literal('CORE_VERSION_UNSUPPORTED'),
    coreVersion: cardCoreVersionSchemaV1,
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

const selectedNodeRefSchemaV1 = z.discriminatedUnion('kind', [
  componentNodeRefSchemaV1,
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
      issues: z.array(resolverIssueSchemaV1).min(1),
    })).min(1).superRefine((candidates, context) => {
      unique(candidates, ({ version }) => version, context, 'Rejected candidate versions must be unique');
    }),
  }),
]);

const resolvedComponentSchemaV1 = z.object({
  id: cardComponentIdSchemaV1,
  required: z.boolean(),
  effectiveVersion: packageVersionSchema,
});

const resolvedPackageSchemaV1 = z.object({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  artifactSha256: sha256Schema,
  blobIds: z.array(blobIdSchema).superRefine((ids, context) => {
    unique(ids, (id) => id, context, 'Resolved package Blob IDs must be unique');
  }),
  selection: selectedPackageReasonSchemaV1,
}).superRefine(validatePackageType);

const resolvedCoreSchemaV1 = z.object({
  id: z.literal('daoyuan.core'),
  version: cardCoreVersionSchemaV1,
  cardManifestHash: cardManifestHashSchemaV1,
});

const failedCoreSchemaV1 = resolvedCoreSchemaV1.omit({ id: true });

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

const failedResponseDataSchemaV1 = z.object({
  status: z.literal('failed'),
  resolverVersion: z.literal(ResolverVersion),
  core: failedCoreSchemaV1.optional(),
  issues: z.array(resolverIssueSchemaV1).min(1),
});

export const resolverResponseDataSchemaV1 = z.discriminatedUnion('status', [
  resolvedResponseDataSchemaV1,
  failedResponseDataSchemaV1,
]);

export const resolverResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ResolverResponseSchemaVersion,
  dataSchema: resolverResponseDataSchemaV1,
});

export type ResolverRequestDataV1 = z.infer<typeof resolverRequestDataSchemaV1>;
export type TrustedCatalogSnapshotDataV2 = z.infer<typeof trustedCatalogSnapshotDataSchemaV2>;
export type TrustedCardManifestV1 = z.infer<typeof trustedCardManifestSchemaV1>;
export type TrustedPackageV2 = z.infer<typeof trustedPackageSchemaV2>;
export type TrustedPackageReleaseV2 = z.infer<typeof trustedPackageReleaseSchemaV2>;
export type ResolverIssueV1 = z.infer<typeof resolverIssueSchemaV1>;
export type SelectedNodeRefV1 = z.infer<typeof selectedNodeRefSchemaV1>;
export type ResolverResponseDataV1 = z.infer<typeof resolverResponseDataSchemaV1>;
export type ResolvedResponseDataV1 = z.infer<typeof resolvedResponseDataSchemaV1>;
export type FailedResponseDataV1 = z.infer<typeof failedResponseDataSchemaV1>;
