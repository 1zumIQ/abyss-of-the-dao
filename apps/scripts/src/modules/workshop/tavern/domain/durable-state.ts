import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernRegistryIdentitySchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  type WorkshopTavernInstallationSummaryV1,
  type WorkshopTavernWorldbookEntryV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  workshopDymodDisplayLabelSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION = 2 as const;
export const WORKSHOP_TAVERN_BINDING_ENTRY_NAME =
  'DaoYuan Workshop · Character Binding' as const;
export const WORKSHOP_TAVERN_LEDGER_ENTRY_NAME =
  'DaoYuan Workshop · Installation Ledger' as const;
export const WORKSHOP_TAVERN_WORLD_BOOK_PREFIX =
  'DaoYuan Workshop · ' as const;
export const WORKSHOP_TAVERN_EXTRA_KEY = 'daoyuanWorkshop' as const;

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  'Expected a lowercase UUIDv4',
);
const lowercaseSha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const boundedIdentifierSchema = z.string().min(1).max(256);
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

export const workshopTavernInstallationLedgerDataSchemaV2 = z.strictObject({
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
const ledgerEnvelopeSchemaV2 = createEnvelopeSchema(
  WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION,
  workshopTavernInstallationLedgerDataSchemaV2,
);

export const workshopTavernCharacterBindingCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION,
  dataSchema: workshopTavernCharacterBindingDataSchemaV1,
  persistedSchema: bindingEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const workshopTavernInstallationLedgerCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION,
  dataSchema: workshopTavernInstallationLedgerDataSchemaV2,
  persistedSchema: z.union([ledgerEnvelopeSchemaV1, ledgerEnvelopeSchemaV2]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        ...persisted.data,
        packages: persisted.data.packages.map((pkg) => ({
          ...pkg,
          imageAssets: null,
          entries: pkg.entries.map((entry) => entry.kind === 'character'
            ? {
                ...entry,
                displayName: entry.displayName ?? null,
                images: null,
              }
            : entry),
        })),
      }
    : persisted.data,
});

export type WorkshopTavernCharacterBindingV1 = z.infer<
  typeof workshopTavernCharacterBindingDataSchemaV1
>;
export type WorkshopTavernInstallationLedger = z.infer<
  typeof workshopTavernInstallationLedgerDataSchemaV2
>;

export type WorkshopTavernHostWorldbookEntryV1 =
  WorkshopTavernWorldbookEntryV1 & Readonly<{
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
): WorkshopTavernHostWorldbookEntryV1;
export function createWorkshopTavernControlEntry(
  kind: WorkshopTavernControlEntryKind,
  uid: number,
  data: WorkshopTavernCharacterBindingV1 | WorkshopTavernInstallationLedger,
): WorkshopTavernHostWorldbookEntryV1 {
  const envelope = kind === 'binding'
    ? workshopTavernCharacterBindingCodec.encode(
      workshopTavernCharacterBindingDataSchemaV1.parse(data),
    )
    : workshopTavernInstallationLedgerCodec.encode(
      workshopTavernInstallationLedgerDataSchemaV2.parse(data),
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
  const encodedBytes = new TextEncoder().encode(JSON.stringify(envelope));
  if (encodedBytes.byteLength > WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes) {
    throw new TypeError('Workshop Tavern control entry exceeds its byte budget');
  }
  return Object.freeze({
    ...entry,
    extra: Object.freeze({
      [WORKSHOP_TAVERN_EXTRA_KEY]: envelope,
    }),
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
  const decoded = workshopTavernInstallationLedgerCodec.safeDecode(
    readWorkshopExtra(entry),
  );
  return decoded.success ? decoded.data.data : null;
}

export function toWorkshopTavernInstallationSummary(
  ledger: WorkshopTavernInstallationLedger,
): WorkshopTavernInstallationSummaryV1 {
  return {
    installationId: ledger.installationId,
    revision: ledger.revision,
    registry: ledger.registry,
    planHash: ledger.planHash,
    packages: ledger.packages,
  };
}
