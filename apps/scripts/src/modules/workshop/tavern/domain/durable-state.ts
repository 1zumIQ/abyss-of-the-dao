import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernCapturedComponentSelectionSchemaV1,
  workshopTavernComponentSelectionStateSchemaV1,
  workshopTavernCapturedInstallationSummarySchemaV1,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernCapturedInstallationSummaryV1,
  type WorkshopTavernCapturedComponentSelectionV1,
  type WorkshopTavernObservedWorldbookEntryV2,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION = 2 as const;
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

export const workshopTavernInstallationLedgerDataSchemaV1 = z.strictObject({
  kind: z.literal('installation-ledger'),
  installationId:
    workshopTavernInstallationSummarySchemaV1.shape.installationId,
  revision: workshopTavernInstallationSummarySchemaV1.shape.revision,
  registry: workshopTavernInstallationSummarySchemaV1.shape.registry,
  planHash: workshopTavernInstallationSummarySchemaV1.shape.planHash,
  packages: workshopTavernInstallationSummarySchemaV1.shape.packages,
});

export const workshopTavernCharacterBindingCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WORKSHOP_TAVERN_BINDING_SCHEMA_VERSION,
    dataSchema: workshopTavernCharacterBindingDataSchemaV1,
  });

export const workshopTavernInstallationLedgerCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WORKSHOP_TAVERN_LEDGER_SCHEMA_VERSION,
    dataSchema: workshopTavernInstallationLedgerDataSchemaV1,
    persistedSchema: z.discriminatedUnion('schemaVersion', [
      createEnvelopeSchema(1, workshopTavernInstallationLedgerDataSchemaV1),
      createEnvelopeSchema(2, workshopTavernInstallationLedgerDataSchemaV1),
    ]),
    migrate: (persisted) => persisted.data,
  });

export const workshopTavernComponentSelectionCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WORKSHOP_TAVERN_COMPONENT_SELECTION_SCHEMA_VERSION,
    dataSchema: workshopTavernCapturedComponentSelectionSchemaV1,
  });

// Reserved legacy wire placeholder, not a CardManifest digest or component identity.
// It lets old V1 snapshot/plan readers carry recovered preferences unchanged.
const UNKNOWN_CARD_MANIFEST_HASH = `sha256:${'0'.repeat(64)}`;
const recoverableComponentSelectionV1 = createEnvelopeSchema(1,
  workshopTavernCapturedComponentSelectionSchemaV1.extend({
    cardManifestHash: workshopTavernCapturedComponentSelectionSchemaV1.shape.cardManifestHash
      .catch(UNKNOWN_CARD_MANIFEST_HASH),
  }).refine((selection) => workshopTavernComponentSelectionStateSchemaV1.safeParse({
    coreVersion: selection.coreVersion,
    cardManifestHash: selection.cardManifestHash,
    selectedComponentIds: selection.selectedComponentIds,
  }).success, { path: ['selectedComponentIds'], message: 'Component IDs must be unique and sorted' }),
);

export type WorkshopTavernCharacterBindingV1 = z.infer<
  typeof workshopTavernCharacterBindingDataSchemaV1
>;
export type WorkshopTavernInstallationLedger =
  z.infer<typeof workshopTavernInstallationLedgerDataSchemaV1>;
export type WorkshopTavernComponentSelection =
  WorkshopTavernCapturedComponentSelectionV1;

export type WorkshopTavernHostWorldbookEntry =
  WorkshopTavernObservedWorldbookEntryV2 & Readonly<{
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
): WorkshopTavernHostWorldbookEntry;
export function createWorkshopTavernControlEntry(
  kind: 'ledger',
  uid: number,
  data: WorkshopTavernInstallationLedger,
  componentSelection?: WorkshopTavernComponentSelection,
): WorkshopTavernHostWorldbookEntry;
export function createWorkshopTavernControlEntry(
  kind: WorkshopTavernControlEntryKind,
  uid: number,
  data: WorkshopTavernCharacterBindingV1 | WorkshopTavernInstallationLedger,
  componentSelection?: WorkshopTavernComponentSelection,
): WorkshopTavernHostWorldbookEntry {
  const envelope = kind === 'binding'
    ? workshopTavernCharacterBindingCodec.encode(
      workshopTavernCharacterBindingDataSchemaV1.parse(data),
    )
    : workshopTavernInstallationLedgerCodec.encode(
      workshopTavernInstallationLedgerDataSchemaV1.parse(data),
    );
  const entry = workshopTavernWorldbookEntrySchemaV2.parse({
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
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
    outletName: '',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  });
  let selectionEnvelope: ReturnType<
    typeof workshopTavernComponentSelectionCodec.encode
  > | undefined;
  if (componentSelection !== undefined) {
    if (kind !== 'ledger') {
      throw new TypeError('Only the ledger control can carry component selection');
    }
    const ledger = workshopTavernInstallationLedgerDataSchemaV1.parse(data);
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
  entry: WorkshopTavernHostWorldbookEntry,
  kind: WorkshopTavernControlEntryKind,
): boolean {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  const parsed = workshopTavernWorldbookEntrySchemaV2.safeParse(projection);
  return parsed.success
    && entry.name === controlEntryName(kind)
    && entry.enabled === false
    && entry.content === ''; // Other prompt settings do not identify a disabled, empty control.
}

function readWorkshopExtra(
  entry: WorkshopTavernHostWorldbookEntry,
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
  entry: WorkshopTavernHostWorldbookEntry,
): WorkshopTavernCharacterBindingV1 | null {
  if (!controlEntryBaseMatches(entry, 'binding')) return null;
  const decoded = workshopTavernCharacterBindingCodec.safeDecode(
    readWorkshopExtra(entry),
  );
  return decoded.success ? decoded.data.data : null;
}

export function decodeWorkshopTavernLedgerEntry(
  entry: WorkshopTavernHostWorldbookEntry,
): WorkshopTavernInstallationLedger | null {
  if (!controlEntryBaseMatches(entry, 'ledger')) return null;
  const decoded = workshopTavernInstallationLedgerCodec.safeDecode(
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
  entry: WorkshopTavernHostWorldbookEntry,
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
  if (decoded.success) return { status: 'valid', data: decoded.data.data };
  // Recover only non-authoritative hash damage in known V1 storage. No write
  // occurs here; the next successful apply uses the existing canonical writer.
  const recovered = recoverableComponentSelectionV1.safeParse(raw);
  return recovered.success
    ? { status: 'valid', data: recovered.data.data }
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
