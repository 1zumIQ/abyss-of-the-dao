import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  descriptionTextSchema,
  displayLabelSchema,
  displayTextSchema,
  packageVersionSchema,
  semverRangeSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  packageIdSchemaV1,
  managedEntryIdSchemaV1,
  cardDataNameSchemaV1,
  cardComponentIdSchemaV1,
  managedEntryKindSchemaV1,
  packageTypeSchemaV1,
  resolutionNodeIdSchemaV1,
  resolverIssueSchemaV1,
  resolverRequestDataSchemaV1,
  resolvedResponseDataSchemaV1,
  selectedNodeRefSchemaV1,
} from '@/modules/resolution/domain';

import { workshopConfigurationErrorCodes } from './errors';

export const WorkshopConfigurationSchemaVersion = 1 as const;
export const WorkshopConfigurationProtocolSchemaVersion = 1 as const;
export const MAX_WORKSHOP_CONFIGURATION_BYTES = 1024 * 1024;
export const MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE = 50;
export const MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES = 16 * 1024 * 1024;
export const MAX_WORKSHOP_CONFIGURATION_UPGRADE_PLAN_BYTES =
  3 * MAX_WORKSHOP_CONFIGURATION_BYTES;
export const DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE = 20;
export const MAX_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE = 50;
export const MAX_WORKSHOP_CONFIGURATION_CURSOR_CHARS = 512;
export const MAX_WORKSHOP_CONFIGURATION_UPGRADE_TARGETS = 100;

export const workshopConfigurationIdSchema = z.uuidv7();
export const workshopConfigurationRevisionSchema = z.number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER)
  .safe();
export const workshopConfigurationPayloadBytesSchema = z.number()
  .int()
  .positive()
  .max(MAX_WORKSHOP_CONFIGURATION_BYTES)
  .safe();

// Configuration intent deliberately owns its version lineage even though V1
// reuses the resolver request data shape. This lets either contract evolve
// without treating persisted user state as an HTTP resolver request forever.
export const configurationRootIntentDataSchemaV1 = resolverRequestDataSchemaV1;
export const configurationRootIntentEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationSchemaVersion,
  configurationRootIntentDataSchemaV1,
);
export const configurationRootIntentCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationSchemaVersion,
  dataSchema: configurationRootIntentDataSchemaV1,
  persistedSchema: configurationRootIntentEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

// Only successful resolver closures are durable configuration state. Failed
// attempts are returned to the caller and never replace the last valid closure.
export const configurationResolvedClosureDataSchemaV1 = resolvedResponseDataSchemaV1;
export const configurationResolvedClosureEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationSchemaVersion,
  configurationResolvedClosureDataSchemaV1,
);
export const configurationResolvedClosureCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationSchemaVersion,
  dataSchema: configurationResolvedClosureDataSchemaV1,
  persistedSchema: configurationResolvedClosureEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const createConfigurationCommandDataSchemaV1 = z.object({
  cardDataName: cardDataNameSchemaV1,
});
export const createConfigurationCommandEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  createConfigurationCommandDataSchemaV1,
);
export const createConfigurationCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: createConfigurationCommandDataSchemaV1,
  persistedSchema: createConfigurationCommandEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const patchConfigurationCommandDataSchemaV1 = z.object({
  configurationId: workshopConfigurationIdSchema,
  expectedRevision: workshopConfigurationRevisionSchema,
  rootIntent: configurationRootIntentEnvelopeSchemaV1,
});
export const patchConfigurationCommandEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  patchConfigurationCommandDataSchemaV1,
);
export const patchConfigurationCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: patchConfigurationCommandDataSchemaV1,
  persistedSchema: patchConfigurationCommandEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const deleteConfigurationCommandDataSchemaV1 = z.object({
  configurationId: workshopConfigurationIdSchema,
  expectedRevision: workshopConfigurationRevisionSchema,
});
export const deleteConfigurationCommandEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  deleteConfigurationCommandDataSchemaV1,
);
export const deleteConfigurationCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: deleteConfigurationCommandDataSchemaV1,
  persistedSchema: deleteConfigurationCommandEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const upgradePackageIdsSchemaV1 = z.array(packageIdSchemaV1)
  .min(1)
  .max(MAX_WORKSHOP_CONFIGURATION_UPGRADE_TARGETS)
  .superRefine((packageIds, context) => {
    if (new Set(packageIds).size !== packageIds.length) {
      context.addIssue({ code: 'custom', message: 'Upgrade package IDs must be unique' });
    }
  });

export const planConfigurationUpgradeCommandDataSchemaV1 = z.object({
  configurationId: workshopConfigurationIdSchema,
  expectedRevision: workshopConfigurationRevisionSchema,
  packageIds: upgradePackageIdsSchemaV1,
});
export const planConfigurationUpgradeCommandEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  planConfigurationUpgradeCommandDataSchemaV1,
);
export const planConfigurationUpgradeCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: planConfigurationUpgradeCommandDataSchemaV1,
  persistedSchema: planConfigurationUpgradeCommandEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const applyConfigurationUpgradeCommandDataSchemaV1 = z.object({
  ...planConfigurationUpgradeCommandDataSchemaV1.shape,
  expectedPlanHash: sha256Schema,
});
export const applyConfigurationUpgradeCommandEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  applyConfigurationUpgradeCommandDataSchemaV1,
);
export const applyConfigurationUpgradeCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: applyConfigurationUpgradeCommandDataSchemaV1,
  persistedSchema: applyConfigurationUpgradeCommandEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const preservedEntryMigrationSchemaV1 = z.object({
  status: z.literal('preserved'),
  entryId: managedEntryIdSchemaV1,
  kind: z.enum(['worldbook', 'character', 'regex']),
  beforeEnabled: z.boolean(),
  afterEnabled: z.boolean(),
});
const addedEntryMigrationSchemaV1 = z.object({
  status: z.literal('added'),
  entryId: managedEntryIdSchemaV1,
  kind: z.enum(['worldbook', 'character', 'regex']),
  afterEnabled: z.boolean(),
});
const removedEntryMigrationSchemaV1 = z.object({
  status: z.literal('removed'),
  entryId: managedEntryIdSchemaV1,
  kind: z.enum(['worldbook', 'character', 'regex']),
  beforeEnabled: z.boolean(),
});
export const configurationUpgradeEntryMigrationSchemaV1 = z.discriminatedUnion(
  'status',
  [
    preservedEntryMigrationSchemaV1,
    addedEntryMigrationSchemaV1,
    removedEntryMigrationSchemaV1,
  ],
);

const upgradeEntryMigrationsSchemaV1 = z.array(
  configurationUpgradeEntryMigrationSchemaV1,
).superRefine((entries, context) => {
  if (new Set(entries.map(({ entryId }) => entryId)).size !== entries.length) {
    context.addIssue({ code: 'custom', message: 'Upgrade entry IDs must be unique' });
  }
});

export const configurationUpgradeChangeSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('version_changed'),
    packageId: packageIdSchemaV1,
    fromVersion: packageVersionSchema,
    fromArtifactSha256: sha256Schema,
    toVersion: packageVersionSchema,
    toArtifactSha256: sha256Schema,
    entryMigrations: upgradeEntryMigrationsSchemaV1,
  }).refine(
    (change) => change.fromVersion !== change.toVersion
      || change.fromArtifactSha256 !== change.toArtifactSha256,
    'An upgrade change must select a different immutable release',
  ),
  z.object({
    kind: z.literal('added'),
    packageId: packageIdSchemaV1,
    toVersion: packageVersionSchema,
    toArtifactSha256: sha256Schema,
    entryMigrations: upgradeEntryMigrationsSchemaV1,
  }),
  z.object({
    kind: z.literal('removed'),
    packageId: packageIdSchemaV1,
    fromVersion: packageVersionSchema,
    fromArtifactSha256: sha256Schema,
    entryMigrations: upgradeEntryMigrationsSchemaV1,
  }),
]);

const configurationUpgradeLoadOrderSchemaV1 = z.array(selectedNodeRefSchemaV1).min(1)
  .superRefine((nodes, context) => {
    const keys = nodes.map(({ kind, id }) => `${kind}:${id}`);
    if (new Set(keys).size !== keys.length) {
      context.addIssue({ code: 'custom', message: 'Upgrade load-order nodes must be unique' });
    }
  });

export const configurationUpgradeGraphRelationSchemaV1 = z.object({
  declaredBy: selectedNodeRefSchemaV1,
  target: selectedNodeRefSchemaV1,
  range: semverRangeSchema,
});

const upgradeGraphRelationsSchemaV1 = z.array(
  configurationUpgradeGraphRelationSchemaV1,
).superRefine((relations, context) => {
  const keys = relations.map(({ declaredBy, target, range }) => (
    `${declaredBy.kind}:${declaredBy.id}>${target.kind}:${target.id}@${range}`
  ));
  if (new Set(keys).size !== keys.length) {
    context.addIssue({ code: 'custom', message: 'Upgrade graph relations must be unique' });
  }
});

export const configurationUpgradeGraphDiffSchemaV1 = z.object({
  loadOrder: z.object({
    before: configurationUpgradeLoadOrderSchemaV1,
    after: configurationUpgradeLoadOrderSchemaV1,
    changed: z.boolean(),
  }).superRefine((loadOrder, context) => {
    const before = loadOrder.before.map(({ kind, id }) => `${kind}:${id}`);
    const after = loadOrder.after.map(({ kind, id }) => `${kind}:${id}`);
    const changed = before.length !== after.length
      || before.some((node, index) => node !== after[index]);
    if (loadOrder.changed !== changed) {
      context.addIssue({ code: 'custom', message: 'Upgrade load-order change flag is inconsistent' });
    }
  }),
  dependencies: z.object({
    added: upgradeGraphRelationsSchemaV1,
    removed: upgradeGraphRelationsSchemaV1,
  }),
  conflicts: z.object({
    added: upgradeGraphRelationsSchemaV1,
    removed: upgradeGraphRelationsSchemaV1,
  }),
});

export const configurationUpgradePlanDataSchemaV1 = z.object({
  configurationId: workshopConfigurationIdSchema,
  baseRevision: workshopConfigurationRevisionSchema,
  baseClosureHash: sha256Schema,
  catalogHash: sha256Schema,
  packageIds: upgradePackageIdsSchemaV1,
  changes: z.array(configurationUpgradeChangeSchemaV1).min(1),
  graphDiff: configurationUpgradeGraphDiffSchemaV1,
  nextRootIntent: configurationRootIntentEnvelopeSchemaV1,
  nextClosure: configurationResolvedClosureEnvelopeSchemaV1,
});
export const configurationUpgradePlanEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  configurationUpgradePlanDataSchemaV1,
);
export const configurationUpgradePlanCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: configurationUpgradePlanDataSchemaV1,
  persistedSchema: configurationUpgradePlanEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const configurationUpgradePlanResultSchemaV1 = z.object({
  plan: configurationUpgradePlanEnvelopeSchemaV1,
  planHash: sha256Schema,
});

export const workshopConfigurationSummarySchemaV1 = z.object({
  configurationId: workshopConfigurationIdSchema,
  revision: workshopConfigurationRevisionSchema,
  coreVersion: packageVersionSchema,
  cardManifestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/u),
  enabledComponentCount: z.number().int().nonnegative().safe(),
  activePackageCount: z.number().int().nonnegative().safe(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

const OPAQUE_CONFIGURATION_CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/u;

export const opaqueWorkshopConfigurationCursorSchemaV1 = z.string()
  .min(1)
  .max(MAX_WORKSHOP_CONFIGURATION_CURSOR_CHARS)
  .regex(OPAQUE_CONFIGURATION_CURSOR_PATTERN);

export const workshopConfigurationListQueryDataSchemaV1 = z.object({
  cursor: opaqueWorkshopConfigurationCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE)
    .default(DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE),
});
export const workshopConfigurationListQueryEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationListQueryDataSchemaV1,
);
export const workshopConfigurationListQueryCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: workshopConfigurationListQueryDataSchemaV1,
  persistedSchema: workshopConfigurationListQueryEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const workshopConfigurationDetailSchemaV1 = z.object({
  ...workshopConfigurationSummarySchemaV1.shape,
  rootIntent: configurationRootIntentEnvelopeSchemaV1,
  rootIntentHash: sha256Schema,
  rootIntentBytes: workshopConfigurationPayloadBytesSchema,
  lastValidClosure: configurationResolvedClosureEnvelopeSchemaV1,
  closureHash: sha256Schema,
  closureBytes: workshopConfigurationPayloadBytesSchema,
  catalogHash: sha256Schema,
});

export const workshopConfigurationEntryPresentationSchemaV1 = z.object({
  entryId: managedEntryIdSchemaV1,
  kind: managedEntryKindSchemaV1,
  sourceName: displayTextSchema,
  managementPath: z.string().min(1).max(512).nullable(),
  defaultEnabled: z.boolean(),
  currentEnabled: z.boolean(),
  safePreview: z.string().max(280).nullable(),
});

const configurationPresentationNodeShapeV1 = {
  displayName: displayLabelSchema,
  description: descriptionTextSchema,
  enabled: z.boolean(),
  dependencies: z.array(z.object({
    targetId: resolutionNodeIdSchemaV1,
    range: semverRangeSchema,
  })),
  conflicts: z.array(z.object({
    targetId: resolutionNodeIdSchemaV1,
    range: semverRangeSchema,
  })),
  entries: z.array(workshopConfigurationEntryPresentationSchemaV1),
} as const;

export const workshopConfigurationPresentationNodeSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('component'),
      id: cardComponentIdSchemaV1,
      effectiveVersion: packageVersionSchema,
      ...configurationPresentationNodeShapeV1,
    }),
    z.object({
      kind: z.literal('package'),
      id: packageIdSchemaV1,
      packageType: packageTypeSchemaV1,
      version: packageVersionSchema,
      artifactSha256: sha256Schema,
      ...configurationPresentationNodeShapeV1,
    }),
  ],
);

export const workshopConfigurationPresentationSchemaV1 = z.object({
  nodes: z.array(workshopConfigurationPresentationNodeSchemaV1),
});

export const workshopConfigurationReadModelSchemaV1 = z.object({
  configuration: workshopConfigurationDetailSchemaV1,
  presentation: workshopConfigurationPresentationSchemaV1,
});

export const workshopConfigurationBootstrapSchemaV1 = z.object({
  coreVersion: packageVersionSchema,
  cardManifestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/u),
  rootIntent: configurationRootIntentEnvelopeSchemaV1,
  lastValidClosure: configurationResolvedClosureEnvelopeSchemaV1,
  catalogHash: sha256Schema,
  presentation: workshopConfigurationPresentationSchemaV1,
});

export const workshopConfigurationQuotaSchemaV1 = z.object({
  activeConfigurationCount: z.number().int().nonnegative().safe(),
  persistedEnvelopeBytes: z.number().int().nonnegative().safe(),
  maxActiveConfigurations: z.literal(MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE),
  maxPersistedEnvelopeBytes: z.literal(
    MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  ),
  exceeded: z.boolean(),
}).superRefine((quota, context) => {
  const exceeded = quota.activeConfigurationCount > quota.maxActiveConfigurations
    || quota.persistedEnvelopeBytes > quota.maxPersistedEnvelopeBytes;
  if (quota.exceeded !== exceeded) {
    context.addIssue({
      code: 'custom',
      path: ['exceeded'],
      message: 'Workshop configuration quota status is inconsistent',
    });
  }
});

export const workshopConfigurationListDataSchemaV1 = z.object({
  configurations: z.array(workshopConfigurationSummarySchemaV1)
    .max(MAX_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE),
  nextCursor: opaqueWorkshopConfigurationCursorSchemaV1.nullable(),
  quota: workshopConfigurationQuotaSchemaV1,
});

export const workshopConfigurationDeletionResultSchemaV1 = z.object({
  configurationId: workshopConfigurationIdSchema,
  deletedRevision: workshopConfigurationRevisionSchema,
});

export const workshopConfigurationDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationReadModelSchemaV1,
);
export const workshopConfigurationBootstrapResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationBootstrapSchemaV1,
);
export const workshopConfigurationListResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationListDataSchemaV1,
);
export const workshopConfigurationDeletionResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationDeletionResultSchemaV1,
);
export const workshopConfigurationUpgradePlanResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  configurationUpgradePlanResultSchemaV1,
);

export const workshopConfigurationTransportErrorCodeSchemaV1 = z.enum([
  'INVALID_REQUEST',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'AUTHENTICATION_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'SERVICE_UNAVAILABLE',
]);
export const workshopConfigurationHttpErrorCodeSchemaV1 = z.union([
  workshopConfigurationTransportErrorCodeSchemaV1,
  z.enum(workshopConfigurationErrorCodes),
]);
export const workshopConfigurationErrorResponseDataSchemaV1 = z.object({
  code: workshopConfigurationHttpErrorCodeSchemaV1,
  message: z.string().min(1).max(256),
  issues: z.array(resolverIssueSchemaV1),
  currentRevision: workshopConfigurationRevisionSchema.optional(),
});
export const workshopConfigurationErrorResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationErrorResponseDataSchemaV1,
);

export type ConfigurationRootIntentDataV1 = z.infer<
  typeof configurationRootIntentDataSchemaV1
>;
export type ConfigurationRootIntentEnvelopeV1 = z.infer<
  typeof configurationRootIntentEnvelopeSchemaV1
>;
export type ConfigurationResolvedClosureDataV1 = z.infer<
  typeof configurationResolvedClosureDataSchemaV1
>;
export type ConfigurationResolvedClosureEnvelopeV1 = z.infer<
  typeof configurationResolvedClosureEnvelopeSchemaV1
>;
export type WorkshopConfigurationSummaryV1 = z.infer<
  typeof workshopConfigurationSummarySchemaV1
>;
export type WorkshopConfigurationListDataV1 = z.infer<
  typeof workshopConfigurationListDataSchemaV1
>;
export type WorkshopConfigurationListQueryV1 = z.infer<
  typeof workshopConfigurationListQueryEnvelopeSchemaV1
>;
export type WorkshopConfigurationDeletionResultV1 = z.infer<
  typeof workshopConfigurationDeletionResultSchemaV1
>;
export type WorkshopConfigurationDetailV1 = z.infer<
  typeof workshopConfigurationDetailSchemaV1
>;
export type WorkshopConfigurationPresentationV1 = z.infer<
  typeof workshopConfigurationPresentationSchemaV1
>;
export type WorkshopConfigurationReadModelV1 = z.infer<
  typeof workshopConfigurationReadModelSchemaV1
>;
export type WorkshopConfigurationBootstrapV1 = z.infer<
  typeof workshopConfigurationBootstrapSchemaV1
>;
export type ConfigurationUpgradePlanResultV1 = z.infer<
  typeof configurationUpgradePlanResultSchemaV1
>;
export type CreateConfigurationCommandV1 = z.infer<
  typeof createConfigurationCommandEnvelopeSchemaV1
>;
export type PatchConfigurationCommandV1 = z.infer<
  typeof patchConfigurationCommandEnvelopeSchemaV1
>;
export type DeleteConfigurationCommandV1 = z.infer<
  typeof deleteConfigurationCommandEnvelopeSchemaV1
>;
export type PlanConfigurationUpgradeCommandV1 = z.infer<
  typeof planConfigurationUpgradeCommandEnvelopeSchemaV1
>;
export type ApplyConfigurationUpgradeCommandV1 = z.infer<
  typeof applyConfigurationUpgradeCommandEnvelopeSchemaV1
>;
export type ConfigurationUpgradePlanDataV1 = z.infer<
  typeof configurationUpgradePlanDataSchemaV1
>;
export type ConfigurationUpgradeGraphDiffV1 = z.infer<
  typeof configurationUpgradeGraphDiffSchemaV1
>;
export type ConfigurationUpgradeGraphRelationV1 = z.infer<
  typeof configurationUpgradeGraphRelationSchemaV1
>;
export type ConfigurationUpgradePlanEnvelopeV1 = z.infer<
  typeof configurationUpgradePlanEnvelopeSchemaV1
>;
export type WorkshopConfigurationHttpErrorCode = z.infer<
  typeof workshopConfigurationHttpErrorCodeSchemaV1
>;
