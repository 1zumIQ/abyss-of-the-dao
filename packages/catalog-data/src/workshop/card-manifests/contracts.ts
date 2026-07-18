import {
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import {
  REGISTERED_VERSION_KEYS,
  extractDaoYuanCoreVersion,
  getCatalogVersionRegistration,
} from '@daoyuan/catalog/versioning';
import semver from 'semver';
import { z } from 'zod';

export const CARD_MANIFEST_SCHEMA_VERSION = 1 as const;
export const DAOYUAN_CORE_COMPONENT_ID = 'daoyuan.core' as const;

const normalizedTextSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value, {
    message: 'Text must use NFC normalization',
  })
  .refine((value) => !value.includes('\r'), {
    message: 'Text must use LF line endings',
  });

const labelSchema = normalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim(), {
    message: 'Label must not have surrounding whitespace',
  });

export const cardCoreVersionSchema = z.string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  .refine(
    (value) => semver.valid(value) === value,
    'Expected a canonical core SemVer',
  );

export const cardComponentIdSchema = z.string().regex(
  /^daoyuan\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
  'Expected a stable DaoYuan CardComponent ID',
).refine((value) => value.normalize('NFC') === value, {
  message: 'CardComponent ID must use NFC normalization',
});

const dlcPackageIdSchema = z.string().regex(
  /^dlc:daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/,
);

const modPackageIdSchema = z.string().regex(
  /^mod:pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/,
);

export const resolverNodeIdSchema = z.union([
  cardComponentIdSchema,
  dlcPackageIdSchema,
  modPackageIdSchema,
]);

export const builtinEntryIdSchema = z.string().regex(
  /^daoyuan\.(?:worldbook|character|regex)\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
  'Expected a stable DaoYuan built-in entry ID',
).refine((value) => value.normalize('NFC') === value, {
  message: 'Built-in entry ID must use NFC normalization',
});

const worldbookEntryIdSchema = z.string().regex(
  /^daoyuan\.worldbook\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
).refine((value) => value.normalize('NFC') === value);

const characterEntryIdSchema = z.string().regex(
  /^daoyuan\.character\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
).refine((value) => value.normalize('NFC') === value);

const regexEntryIdSchema = z.string().regex(
  /^daoyuan\.regex\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
).refine((value) => value.normalize('NFC') === value);

export const sourceContentHashSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const cardSourceDescriptorSchemaV1 = z.strictObject({
  catalogVersion: z.enum(REGISTERED_VERSION_KEYS),
  cardName: normalizedTextSchema.min(1),
  contentHash: sourceContentHashSchema,
});

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  { message: 'Source Regex ID must be a lowercase UUIDv4' },
);

export const worldbookSourceBindingSchemaV1 = z.strictObject({
  sourceType: z.literal('worldbook'),
  sourceId: z.number().int().nonnegative(),
  sourceName: normalizedTextSchema.min(1),
  contentHash: sourceContentHashSchema,
});

export const regexSourceBindingSchemaV1 = z.strictObject({
  sourceType: z.literal('regex'),
  sourceId: lowercaseUuidV4Schema,
  sourceName: normalizedTextSchema.min(1),
  contentHash: sourceContentHashSchema,
});

export const sourceBindingSchemaV1 = z.discriminatedUnion('sourceType', [
  worldbookSourceBindingSchemaV1,
  regexSourceBindingSchemaV1,
]);

export const managedEntryDefinitionSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    entryId: worldbookEntryIdSchema,
    kind: z.literal('worldbook'),
    defaultEnabled: z.boolean(),
    sourceBinding: worldbookSourceBindingSchemaV1,
  }),
  z.strictObject({
    entryId: characterEntryIdSchema,
    kind: z.literal('character'),
    defaultEnabled: z.boolean(),
    sourceBinding: worldbookSourceBindingSchemaV1,
  }),
  z.strictObject({
    entryId: regexEntryIdSchema,
    kind: z.literal('regex'),
    defaultEnabled: z.boolean(),
    sourceBinding: regexSourceBindingSchemaV1,
  }),
]);

const semverRangeSchema = z.string().min(1).refine(
  (value) => semver.validRange(value) !== null,
  'Expected a valid SemVer range',
);

function addDuplicateIssues(
  values: readonly string[],
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) {
      context.addIssue({
        code: 'custom',
        path: [index],
        message: `Duplicate value: ${value}`,
      });
      return;
    }
    seen.add(value);
  });
}

export const cardComponentSchemaV1 = z.strictObject({
  id: cardComponentIdSchema,
  displayName: labelSchema,
  description: normalizedTextSchema,
  required: z.boolean(),
  memberEntryIds: z.array(builtinEntryIdSchema)
    .superRefine(addDuplicateIssues),
  dependencies: z.record(resolverNodeIdSchema, semverRangeSchema),
  conflicts: z.record(resolverNodeIdSchema, semverRangeSchema),
}).superRefine((component, context) => {
  for (const dependencyId of Object.keys(component.dependencies)) {
    if (dependencyId === component.id) {
      context.addIssue({
        code: 'custom',
        path: ['dependencies', dependencyId],
        message: 'A CardComponent cannot depend on itself',
      });
    }
    if (Object.hasOwn(component.conflicts, dependencyId)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', dependencyId],
        message: 'A node cannot be both a dependency and a conflict',
      });
    }
  }

  if (Object.hasOwn(component.conflicts, component.id)) {
    context.addIssue({
      code: 'custom',
      path: ['conflicts', component.id],
      message: 'A CardComponent cannot conflict with itself',
    });
  }
});

const cardManifestDataBaseSchemaV1 = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  source: cardSourceDescriptorSchemaV1,
  components: z.array(cardComponentSchemaV1),
  entries: z.array(managedEntryDefinitionSchemaV1),
});

function componentReachesCoreOrExternalPackage(
  componentId: string,
  componentsById: ReadonlyMap<string, z.infer<typeof cardComponentSchemaV1>>,
): boolean {
  const pending = [componentId];
  const visited = new Set<string>();

  while (pending.length > 0) {
    const currentId = pending.pop();
    if (!currentId || visited.has(currentId)) continue;
    if (currentId === DAOYUAN_CORE_COMPONENT_ID) return true;
    visited.add(currentId);

    const component = componentsById.get(currentId);
    if (!component) continue;
    for (const dependencyId of Object.keys(component.dependencies)) {
      // Package edges can only be completed once the release registry is
      // available to the resolver. Defer that path instead of declaring the
      // built-in component dead at the manifest-only validation boundary.
      if (dependencyId.startsWith('dlc:') || dependencyId.startsWith('mod:')) {
        return true;
      }
      if (componentsById.has(dependencyId)) pending.push(dependencyId);
    }
  }

  return false;
}

function findComponentDependencyCycle(
  componentsById: ReadonlyMap<string, z.infer<typeof cardComponentSchemaV1>>,
): readonly string[] | null {
  const complete = new Set<string>();
  const active = new Set<string>();
  const path: string[] = [];

  const visit = (componentId: string): readonly string[] | null => {
    if (complete.has(componentId)) return null;
    if (active.has(componentId)) {
      const cycleStart = path.indexOf(componentId);
      return [...path.slice(cycleStart), componentId];
    }

    const component = componentsById.get(componentId);
    if (!component) return null;
    active.add(componentId);
    path.push(componentId);
    for (const dependencyId of Object.keys(component.dependencies)) {
      if (!componentsById.has(dependencyId)) continue;
      const cycle = visit(dependencyId);
      if (cycle) return cycle;
    }
    path.pop();
    active.delete(componentId);
    complete.add(componentId);
    return null;
  };

  for (const componentId of componentsById.keys()) {
    const cycle = visit(componentId);
    if (cycle) return cycle;
  }
  return null;
}

export const cardManifestDataSchemaV1 = cardManifestDataBaseSchemaV1
  .superRefine((manifest, context) => {
    const extractedCoreVersion = extractDaoYuanCoreVersion(manifest.source.cardName);
    if (
      !extractedCoreVersion.success
      || extractedCoreVersion.coreVersion !== manifest.coreVersion
    ) {
      context.addIssue({
        code: 'custom',
        path: ['source', 'cardName'],
        message: `Source card name must identify exact core ${manifest.coreVersion}`,
      });
    }

    const registeredCoreVersion = getCatalogVersionRegistration(
      manifest.source.catalogVersion,
    ).coreVersion;
    if (registeredCoreVersion !== manifest.coreVersion) {
      context.addIssue({
        code: 'custom',
        path: ['source', 'catalogVersion'],
        message: `Catalog version does not publish core ${manifest.coreVersion}`,
      });
    }

    const componentsById = new Map<string, z.infer<typeof cardComponentSchemaV1>>();
    manifest.components.forEach((component, index) => {
      if (componentsById.has(component.id)) {
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'id'],
          message: `Duplicate CardComponent ID: ${component.id}`,
        });
        return;
      }
      componentsById.set(component.id, component);
    });

    const dependencyCycle = findComponentDependencyCycle(componentsById);
    if (dependencyCycle) {
      context.addIssue({
        code: 'custom',
        path: ['components'],
        message: `CardComponent dependency cycle: ${dependencyCycle.join(' -> ')}`,
      });
    }

    const core = componentsById.get(DAOYUAN_CORE_COMPONENT_ID);
    if (!core) {
      context.addIssue({
        code: 'custom',
        path: ['components'],
        message: 'CardManifest must contain daoyuan.core',
      });
    } else if (!core.required) {
      context.addIssue({
        code: 'custom',
        path: ['components', manifest.components.indexOf(core), 'required'],
        message: 'daoyuan.core must be required',
      });
    }
    if (core && Object.keys(core.dependencies).length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['components', manifest.components.indexOf(core), 'dependencies'],
        message: 'daoyuan.core cannot depend on another resolver node',
      });
    }

    manifest.components.forEach((component, index) => {
      if (component.id !== DAOYUAN_CORE_COMPONENT_ID && component.required) {
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'required'],
          message: 'daoyuan.core is the only required CardComponent',
        });
      }

      for (const [dependencyId, range] of Object.entries(component.dependencies)) {
        if (!dependencyId.startsWith('daoyuan.')) continue;
        if (!componentsById.has(dependencyId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'dependencies', dependencyId],
            message: `Unknown CardComponent dependency: ${dependencyId}`,
          });
          continue;
        }
        if (!semver.satisfies(manifest.coreVersion, range)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'dependencies', dependencyId],
            message: `Dependency range does not include core ${manifest.coreVersion}`,
          });
        }
      }

      for (const conflictId of Object.keys(component.conflicts)) {
        if (conflictId.startsWith('daoyuan.') && !componentsById.has(conflictId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'conflicts', conflictId],
            message: `Unknown CardComponent conflict: ${conflictId}`,
          });
        }
      }

      if (
        component.id !== DAOYUAN_CORE_COMPONENT_ID
        && !componentReachesCoreOrExternalPackage(component.id, componentsById)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'dependencies'],
          message: 'Every non-root CardComponent must reach daoyuan.core',
        });
      }
    });

    const entriesById = new Map<string, number>();
    const sourceOwners = new Map<string, string>();
    manifest.entries.forEach((entry, index) => {
      if (entriesById.has(entry.entryId)) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'entryId'],
          message: `Duplicate managed entry ID: ${entry.entryId}`,
        });
        return;
      }
      entriesById.set(entry.entryId, index);

      const sourceKey = `${entry.sourceBinding.sourceType}:${entry.sourceBinding.sourceId}`;
      const existingSourceOwner = sourceOwners.get(sourceKey);
      if (existingSourceOwner) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'sourceBinding', 'sourceId'],
          message: `Source entry already has stable identity ${existingSourceOwner}`,
        });
        return;
      }
      sourceOwners.set(sourceKey, entry.entryId);
    });

    const entryOwners = new Map<string, string>();
    manifest.components.forEach((component, componentIndex) => {
      component.memberEntryIds.forEach((entryId, memberIndex) => {
        if (!entriesById.has(entryId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', componentIndex, 'memberEntryIds', memberIndex],
            message: `Unknown managed entry: ${entryId}`,
          });
          return;
        }

        const existingOwner = entryOwners.get(entryId);
        if (existingOwner) {
          context.addIssue({
            code: 'custom',
            path: ['components', componentIndex, 'memberEntryIds', memberIndex],
            message: `Managed entry already belongs to ${existingOwner}`,
          });
          return;
        }
        entryOwners.set(entryId, component.id);
      });
    });

    manifest.entries.forEach((entry, index) => {
      if (!entryOwners.has(entry.entryId)) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'entryId'],
          message: 'Every managed entry must belong to exactly one CardComponent',
        });
      }
    });
  });

export const cardManifestEnvelopeSchemaV1 = z.strictObject({
  schemaVersion: z.literal(CARD_MANIFEST_SCHEMA_VERSION),
  data: cardManifestDataSchemaV1,
});

export const cardManifestCodec = createVersionedEnvelopeCodec({
  schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
  dataSchema: cardManifestDataSchemaV1,
  persistedSchema: cardManifestEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type CardCoreVersion = z.infer<typeof cardCoreVersionSchema>;
export type CardComponentId = z.infer<typeof cardComponentIdSchema>;
export type BuiltinEntryId = z.infer<typeof builtinEntryIdSchema>;
export type SourceContentHash = z.infer<typeof sourceContentHashSchema>;
export type CardSourceDescriptorV1 = z.infer<typeof cardSourceDescriptorSchemaV1>;
export type WorldbookSourceBindingV1 = z.infer<typeof worldbookSourceBindingSchemaV1>;
export type RegexSourceBindingV1 = z.infer<typeof regexSourceBindingSchemaV1>;
export type SourceBindingV1 = z.infer<typeof sourceBindingSchemaV1>;
export type ManagedEntryDefinitionV1 = z.infer<typeof managedEntryDefinitionSchemaV1>;
export type CardComponentV1 = z.infer<typeof cardComponentSchemaV1>;
export type CardManifestDataV1 = z.infer<typeof cardManifestDataSchemaV1>;
export type CardManifestEnvelopeV1 = SchemaEnvelope<
  typeof CARD_MANIFEST_SCHEMA_VERSION,
  CardManifestDataV1
>;
