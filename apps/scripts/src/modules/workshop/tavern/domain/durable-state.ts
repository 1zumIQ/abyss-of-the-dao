import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernCapturedComponentSelectionSchemaV1,
  workshopTavernCapturedInstallationSummarySchemaV1,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernRegistryIdentitySchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  type WorkshopTavernCapturedInstallationSummaryV1,
  type WorkshopTavernCapturedComponentSelectionV1,
  type WorkshopTavernObservedWorldbookEntryV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  imageCommentSchema,
  imageNameSchema,
  imageUrlSchema,
} from '@daoyuan/catalog/images';
import {
  workshopDymodAssetIdSchemaV1,
  workshopDymodDisplayLabelSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION = 3 as const;
export const WORKSHOP_TAVERN_COMPONENT_SELECTION_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_TAVERN_BINDING_ENTRY_NAME =
  'DaoYuan Workshop · Character Binding' as const;
export const WORKSHOP_TAVERN_LEDGER_ENTRY_NAME =
  'DaoYuan Workshop · Installation Ledger' as const;
export const WORKSHOP_TAVERN_WORLD_BOOK_PREFIX =
  'DaoYuan Workshop · ' as const;
export const WORKSHOP_TAVERN_EXTRA_KEY = 'daoyuanWorkshop' as const;
export const WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY =
  'daoyuanWorkshopComponentSelection' as const;

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  'Expected a lowercase UUIDv4',
);
const lowercaseSha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const boundedIdentifierSchema = z.string().min(1).max(256);
const LEGACY_WORKSHOP_TAVERN_IMAGE_ASSET_LIMIT = 100;
const boundedCharacterIdSchema = z.string()
  .min(1)
  .max(1_024)
  .refine(
    (value) => !/[\p{Cc}\p{Cs}]/u.test(value),
    'Character ID cannot contain control characters',
  );

export const workshopTavernCharacterBindingDataSchemaV1 = z.strictObject({
  kind: z.literal('character-binding'),
  installationId: lowercaseUuidV4Schema,
  characterId: boundedCharacterIdSchema,
});

export const workshopTavernLedgerEntryInventorySchemaV1 = z.strictObject({
  entryId: boundedIdentifierSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
  regexId: lowercaseUuidV4Schema.optional(),
  displayName: workshopDymodDisplayLabelSchemaV1.optional(),
}).superRefine((entry, context) => {
  if ((entry.kind === 'regex') !== (entry.regexId !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['regexId'],
      message: 'Only Regex inventory entries carry regexId',
    });
  }
  if (entry.kind !== 'character' && entry.displayName !== undefined) {
    context.addIssue({
      code: 'custom',
      path: ['displayName'],
      message: 'Only Character inventory entries carry displayName',
    });
  }
});

export const workshopTavernLedgerPackageSchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifactSha256: lowercaseSha256Schema,
  releaseDocumentSha256: lowercaseSha256Schema,
  entries: z.array(workshopTavernLedgerEntryInventorySchemaV1).max(4_096),
});

export const workshopTavernInstallationLedgerDataSchemaV1 = z.strictObject({
  kind: z.literal('installation-ledger'),
  installationId: lowercaseUuidV4Schema,
  revision: z.number().int().positive().safe(),
  registry: workshopTavernRegistryIdentitySchemaV1,
  planHash: lowercaseSha256Schema,
  packages: z.array(workshopTavernLedgerPackageSchemaV1).max(256),
});

const workshopTavernLegacyImageReferenceSchemaV2 = z.strictObject({
  assetId: workshopDymodAssetIdSchemaV1,
  theme: imageNameSchema,
  comment: imageCommentSchema.optional(),
});

const workshopTavernLegacyLedgerEntryInventorySchemaV2 = z.strictObject({
  entryId: boundedIdentifierSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
  regexId: lowercaseUuidV4Schema.optional(),
  displayName: workshopDymodDisplayLabelSchemaV1.nullable().optional(),
  images: z.array(workshopTavernLegacyImageReferenceSchemaV2)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries).nullable().optional(),
}).superRefine((entry, context) => {
  if ((entry.kind === 'regex') !== (entry.regexId !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['regexId'],
      message: 'Only Regex inventory entries carry regexId',
    });
  }
  if ((entry.kind === 'character') !== (entry.displayName !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['displayName'],
      message: 'Character inventory entries must exclusively carry displayName',
    });
  }
  if ((entry.kind === 'character') !== (entry.images !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['images'],
      message: 'Character inventory entries must exclusively carry images',
    });
  }
});

const workshopTavernLegacyImageAssetMapSchemaV2 = z.record(
  workshopDymodAssetIdSchemaV1,
  imageUrlSchema,
).refine(
  (assets) => (
    Object.keys(assets).length <= LEGACY_WORKSHOP_TAVERN_IMAGE_ASSET_LIMIT
  ),
  'Workshop image asset map exceeds its entry budget',
);

type LegacyWorkshopTavernImageInventoryEntry = Readonly<{
  kind: 'worldbook' | 'character' | 'regex';
  images?: readonly Readonly<{ assetId: string }>[] | null;
}>;

function addLegacyImageInventoryClosureIssues(
  imageAssets: Readonly<Record<string, string>> | null,
  entries: readonly LegacyWorkshopTavernImageInventoryEntry[],
  context: z.RefinementCtx,
): void {
  const characterImages = entries
    .filter((entry) => entry.kind === 'character')
    .map((entry) => entry.images);
  if (imageAssets === null) {
    if (characterImages.some((images) => images !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['imageAssets'],
        message: 'Unknown image assets require unknown Character images',
      });
    }
    return;
  }
  if (characterImages.some((images) => images === null)) {
    context.addIssue({
      code: 'custom',
      path: ['imageAssets'],
      message: 'Exact image assets require exact Character images',
    });
    return;
  }
  const referenced = new Set(characterImages.flatMap((images) => (
    images?.map(({ assetId }) => assetId) ?? []
  )));
  const assetIds = Object.keys(imageAssets);
  if (
    referenced.size !== assetIds.length
    || assetIds.some((assetId) => !referenced.has(assetId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['imageAssets'],
      message: 'Image assets must exactly match Character image references',
    });
  }
}

const workshopTavernLegacyLedgerPackageSchemaV2 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifactSha256: lowercaseSha256Schema,
  releaseDocumentSha256: lowercaseSha256Schema,
  imageAssets: workshopTavernLegacyImageAssetMapSchemaV2.nullable(),
  entries: z.array(workshopTavernLegacyLedgerEntryInventorySchemaV2)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
}).superRefine((pkg, context) => {
  addLegacyImageInventoryClosureIssues(pkg.imageAssets, pkg.entries, context);
});

const workshopTavernLegacyInstallationLedgerDataSchemaV2 = z.strictObject({
  kind: z.literal('installation-ledger'),
  installationId:
    workshopTavernCapturedInstallationSummarySchemaV1.shape.installationId,
  revision: workshopTavernCapturedInstallationSummarySchemaV1.shape.revision,
  registry: workshopTavernCapturedInstallationSummarySchemaV1.shape.registry,
  planHash: workshopTavernCapturedInstallationSummarySchemaV1.shape.planHash,
  packages: z.array(workshopTavernLegacyLedgerPackageSchemaV2)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
});

export const workshopTavernInstallationLedgerDataSchemaV3 = z.strictObject({
  kind: z.literal('installation-ledger'),
  installationId:
    workshopTavernInstallationSummarySchemaV1.shape.installationId,
  revision: workshopTavernInstallationSummarySchemaV1.shape.revision,
  registry: workshopTavernInstallationSummarySchemaV1.shape.registry,
  planHash: workshopTavernInstallationSummarySchemaV1.shape.planHash,
  packages: workshopTavernInstallationSummarySchemaV1.shape.packages,
});

const bindingEnvelopeSchemaV1 = createEnvelopeSchema(
  WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION,
  workshopTavernCharacterBindingDataSchemaV1,
);
const ledgerEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  workshopTavernInstallationLedgerDataSchemaV1,
);
const legacyLedgerEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  workshopTavernLegacyInstallationLedgerDataSchemaV2,
);
const exactLedgerEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  workshopTavernInstallationLedgerDataSchemaV3,
);
const ledgerEnvelopeSchemaV3 = createEnvelopeSchema(
  WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION,
  workshopTavernInstallationLedgerDataSchemaV3,
);
const componentSelectionEnvelopeSchemaV1 = createEnvelopeSchema(
  WORKSHOP_TAVERN_COMPONENT_SELECTION_SCHEMA_VERSION,
  workshopTavernCapturedComponentSelectionSchemaV1,
);

export const workshopTavernCharacterBindingCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION,
  dataSchema: workshopTavernCharacterBindingDataSchemaV1,
  persistedSchema: bindingEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const workshopTavernInstallationLedgerCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION,
  dataSchema: workshopTavernInstallationLedgerDataSchemaV3,
  persistedSchema: ledgerEnvelopeSchemaV3,
  migrate: (persisted) => persisted.data,
});

export const workshopTavernComponentSelectionCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_COMPONENT_SELECTION_SCHEMA_VERSION,
  dataSchema: workshopTavernCapturedComponentSelectionSchemaV1,
  persistedSchema: componentSelectionEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const decodedInstallationLedgerSchema = z.strictObject({
  kind: z.literal('installation-ledger'),
  installationId:
    workshopTavernCapturedInstallationSummarySchemaV1.shape.installationId,
  revision: workshopTavernCapturedInstallationSummarySchemaV1.shape.revision,
  registry: workshopTavernCapturedInstallationSummarySchemaV1.shape.registry,
  planHash: workshopTavernCapturedInstallationSummarySchemaV1.shape.planHash,
  packages: workshopTavernCapturedInstallationSummarySchemaV1.shape.packages,
});
type DecodedWorkshopTavernInstallationLedger = z.infer<
  typeof decodedInstallationLedgerSchema
>;
const workshopTavernInstallationLedgerDecoder = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION,
  dataSchema: decodedInstallationLedgerSchema,
  persistedSchema: z.union([
    ledgerEnvelopeSchemaV1.transform(({ data }) => ({
      format: 'v1' as const,
      data,
    })),
    exactLedgerEnvelopeSchemaV2.transform(({ data }) => ({
      format: 'exact-v2' as const,
      data,
    })),
    legacyLedgerEnvelopeSchemaV2.transform(({ data }) => ({
      format: 'legacy-v2' as const,
      data,
    })),
    ledgerEnvelopeSchemaV3.transform(({ data }) => ({
      format: 'v3' as const,
      data,
    })),
  ]),
  migrate: (persisted): DecodedWorkshopTavernInstallationLedger => {
    if (persisted.format === 'v1') {
      return {
        ...persisted.data,
        packages: persisted.data.packages.map((pkg) => ({
          ...pkg,
          entries: pkg.entries.map((entry) => {
            if (entry.kind === 'regex') {
              return {
                entryId: entry.entryId,
                kind: entry.kind,
                regexId: entry.regexId!,
              };
            }
            if (entry.kind === 'character') {
              return {
                entryId: entry.entryId,
                kind: entry.kind,
                displayName: entry.displayName ?? null,
                images: null,
              };
            }
            return {
              entryId: entry.entryId,
              kind: entry.kind,
              displayName: null,
              images: null,
            };
          }),
        })),
      };
    }
    if (persisted.format === 'legacy-v2') {
      return {
        ...persisted.data,
        packages: persisted.data.packages.map((pkg) => ({
          packageId: pkg.packageId,
          version: pkg.version,
          artifactSha256: pkg.artifactSha256,
          releaseDocumentSha256: pkg.releaseDocumentSha256,
          entries: pkg.entries.map((entry) => {
            if (entry.kind === 'regex') {
              return {
                entryId: entry.entryId,
                kind: entry.kind,
                regexId: entry.regexId!,
              };
            }
            if (entry.kind === 'character') {
              return {
                entryId: entry.entryId,
                kind: entry.kind,
                displayName: entry.displayName ?? null,
                images: null,
              };
            }
            return {
              entryId: entry.entryId,
              kind: entry.kind,
              displayName: null,
              images: null,
            };
          }),
        })),
      };
    }
    return persisted.data;
  },
});

export type WorkshopTavernCharacterBindingV1 = z.infer<
  typeof workshopTavernCharacterBindingDataSchemaV1
>;
export type WorkshopTavernInstallationLedger =
  DecodedWorkshopTavernInstallationLedger;
export type WorkshopTavernComponentSelection =
  WorkshopTavernCapturedComponentSelectionV1;

export type WorkshopTavernHostWorldbookEntryV1 =
  WorkshopTavernObservedWorldbookEntryV1 & Readonly<{
    extra?: Readonly<Record<string, unknown>>;
  }>;

export type WorkshopTavernControlEntryKind = 'binding' | 'ledger';

function controlEntryName(kind: WorkshopTavernControlEntryKind): string {
  return kind === 'binding'
    ? WORKSHOP_TAVERN_BINDING_ENTRY_NAME
    : WORKSHOP_TAVERN_LEDGER_ENTRY_NAME;
}

export function workshopTavernWorldbookName(installationId: string): string {
  return `${WORKSHOP_TAVERN_WORLD_BOOK_PREFIX}${lowercaseUuidV4Schema.parse(
    installationId,
  )}`;
}

export function createWorkshopTavernControlEntry(
  kind: 'binding',
  uid: number,
  data: WorkshopTavernCharacterBindingV1,
): WorkshopTavernHostWorldbookEntryV1;
export function createWorkshopTavernControlEntry(
  kind: 'ledger',
  uid: number,
  data: WorkshopTavernInstallationLedger,
  componentSelection?: WorkshopTavernComponentSelection,
): WorkshopTavernHostWorldbookEntryV1;
export function createWorkshopTavernControlEntry(
  kind: WorkshopTavernControlEntryKind,
  uid: number,
  data: WorkshopTavernCharacterBindingV1 | WorkshopTavernInstallationLedger,
  componentSelection?: WorkshopTavernComponentSelection,
): WorkshopTavernHostWorldbookEntryV1 {
  const envelope = kind === 'binding'
    ? workshopTavernCharacterBindingCodec.encode(
      workshopTavernCharacterBindingDataSchemaV1.parse(data),
    )
    : workshopTavernInstallationLedgerCodec.encode(
      workshopTavernInstallationLedgerDataSchemaV3.parse(data),
    );
  const entry = workshopTavernWorldbookEntrySchemaV1.parse({
    uid: z.number().int().nonnegative().safe().parse(uid),
    name: controlEntryName(kind),
    enabled: false,
    strategy: {
      type: 'selective',
      keys: [],
      keysSecondary: { logic: 'and_any', keys: [] },
      scanDepth: 'same_as_global',
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: 4,
      order: 100,
    },
    content: '',
    probability: 0,
    recursion: {
      preventIncoming: true,
      preventOutgoing: true,
      delayUntil: null,
    },
    effect: {
      sticky: null,
      cooldown: null,
      delay: null,
    },
  });
  let selectionEnvelope: ReturnType<
    typeof workshopTavernComponentSelectionCodec.encode
  > | undefined;
  if (componentSelection !== undefined) {
    if (kind !== 'ledger') {
      throw new TypeError('Only the ledger control can carry component selection');
    }
    const ledger = workshopTavernInstallationLedgerDataSchemaV3.parse(data);
    const selection = workshopTavernCapturedComponentSelectionSchemaV1.parse(
      componentSelection,
    );
    if (
      selection.installationId !== ledger.installationId
      || selection.revision !== ledger.revision
      || selection.planHash !== ledger.planHash
    ) {
      throw new TypeError('Component selection must match the package ledger revision');
    }
    selectionEnvelope = workshopTavernComponentSelectionCodec.encode(selection);
  }
  const extra = {
    [WORKSHOP_TAVERN_EXTRA_KEY]: envelope,
    ...(selectionEnvelope === undefined
      ? {}
      : { [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: selectionEnvelope }),
  };
  const encodedBytes = new TextEncoder().encode(JSON.stringify(extra));
  if (encodedBytes.byteLength > WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes) {
    throw new TypeError('Workshop Tavern control entry exceeds its byte budget');
  }
  return Object.freeze({
    ...entry,
    extra: Object.freeze(extra),
  });
}

function controlEntryBaseMatches(
  entry: WorkshopTavernHostWorldbookEntryV1,
  kind: WorkshopTavernControlEntryKind,
): boolean {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  const parsed = workshopTavernWorldbookEntrySchemaV1.safeParse(projection);
  return parsed.success
    && entry.name === controlEntryName(kind)
    && entry.enabled === false
    && entry.content === ''
    && entry.strategy.type === 'selective'
    && entry.strategy.keys.length === 0
    && entry.strategy.keysSecondary.keys.length === 0
    && entry.probability === 0
    && entry.recursion.preventIncoming
    && entry.recursion.preventOutgoing;
}

function readWorkshopExtra(
  entry: WorkshopTavernHostWorldbookEntryV1,
): unknown {
  const extra = entry.extra;
  if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) {
    return undefined;
  }
  const raw = extra[WORKSHOP_TAVERN_EXTRA_KEY];
  try {
    if (
      new TextEncoder().encode(JSON.stringify(raw)).byteLength
        > WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes
    ) return undefined;
  } catch {
    return undefined;
  }
  return raw;
}

export function decodeWorkshopTavernBindingEntry(
  entry: WorkshopTavernHostWorldbookEntryV1,
): WorkshopTavernCharacterBindingV1 | null {
  if (!controlEntryBaseMatches(entry, 'binding')) return null;
  const decoded = workshopTavernCharacterBindingCodec.safeDecode(
    readWorkshopExtra(entry),
  );
  return decoded.success ? decoded.data.data : null;
}

export function decodeWorkshopTavernLedgerEntry(
  entry: WorkshopTavernHostWorldbookEntryV1,
): WorkshopTavernInstallationLedger | null {
  if (!controlEntryBaseMatches(entry, 'ledger')) return null;
  const decoded = workshopTavernInstallationLedgerDecoder.safeDecode(
    readWorkshopExtra(entry),
  );
  return decoded.success ? decoded.data.data : null;
}

export type WorkshopTavernComponentSelectionInspection =
  | Readonly<{ status: 'missing' }>
  | Readonly<{ status: 'invalid' }>
  | Readonly<{
    status: 'valid';
    data: WorkshopTavernComponentSelection;
  }>;

export function inspectWorkshopTavernComponentSelectionEntry(
  entry: WorkshopTavernHostWorldbookEntryV1,
): WorkshopTavernComponentSelectionInspection {
  if (!controlEntryBaseMatches(entry, 'ledger')) return { status: 'invalid' };
  const extra = entry.extra;
  if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) {
    return { status: 'invalid' };
  }
  if (!Object.hasOwn(extra, WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY)) {
    return { status: 'missing' };
  }
  const raw = extra[WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY];
  try {
    if (
      new TextEncoder().encode(JSON.stringify(raw)).byteLength
        > WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes
    ) return { status: 'invalid' };
  } catch {
    return { status: 'invalid' };
  }
  const decoded = workshopTavernComponentSelectionCodec.safeDecode(raw);
  return decoded.success
    ? { status: 'valid', data: decoded.data.data }
    : { status: 'invalid' };
}

export function toWorkshopTavernInstallationSummary(
  ledger: WorkshopTavernInstallationLedger,
): WorkshopTavernCapturedInstallationSummaryV1 {
  return workshopTavernCapturedInstallationSummarySchemaV1.parse({
    installationId: ledger.installationId,
    revision: ledger.revision,
    registry: ledger.registry,
    planHash: ledger.planHash,
    packages: ledger.packages,
  });
}
