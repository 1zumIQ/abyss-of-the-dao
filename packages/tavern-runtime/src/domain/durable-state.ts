import {
  workshopTavernCapturedComponentSelectionSchemaV1,
  workshopTavernCapturedInstallationSummarySchemaV2,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernInstallationSummarySchemaV2,
  workshopTavernInstallationSummarySchemaV3,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernCapturedInstallationSummaryV2,
  type WorkshopTavernCapturedComponentSelectionV1,
  type WorkshopTavernObservedWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const utf8Encoder = new TextEncoder();
const controlEntryUidSchema = z.number().int().nonnegative().safe();

export const WORKSHOP_TAVERN_BINDING_ENTRY_NAME =
  'DaoYuan Workshop · Character Binding' as const;
export const WORKSHOP_TAVERN_LEDGER_ENTRY_NAME =
  'DaoYuan Workshop · Installation Ledger' as const;
export const WORKSHOP_TAVERN_WORLD_BOOK_PREFIX =
  'DaoYuan Workshop · ' as const;
export const WORKSHOP_TAVERN_EXTRA_KEY = 'daoyuanWorkshop' as const;
export const WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY =
  'daoyuanWorkshopComponentSelection' as const;

/**
 * Unicode code points of the host identities the runtime reads, requests and
 * records. They never leave it: maintenance and snapshots name characters and
 * Worldbooks by bounded display names.
 */
export const WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS = Object.freeze({
  /** A character ID (the card's avatar file name) and its link key. */
  characterId: 1_024,
  /** A Worldbook name. */
  worldbookName: 1_024,
} as const);

/** A host character ID, wherever the runtime reads, requests or records one. */
export const workshopTavernCharacterIdSchema = z.string()
  .min(1)
  .max(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId)
  .refine(
    (value) => !/[\p{Cc}\p{Cs}]/u.test(value),
    'Character ID cannot contain control characters',
  );

/** A host Worldbook name, wherever the runtime reads, requests or writes one. */
export const workshopTavernWorldbookNameSchema = z.string()
  .min(1)
  .max(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.worldbookName)
  .refine(
    (value) => !/[\p{Cc}\p{Cs}]/u.test(value),
    'Worldbook name cannot contain control characters',
  );

/**
 * JSON bytes of one Workshop control entry's `extra` (Binding, Ledger and
 * component selection), checked before a write and before a decode. It bounds
 * no snapshot.
 */
const CONTROL_ENTRY_EXTRA_MAX_BYTES = 16 * 1_024 * 1_024;

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  'Expected a lowercase UUIDv4',
);
const characterBindingSchemaV1 = z.strictObject({
  kind: z.literal('character-binding'),
  installationId: lowercaseUuidV4Schema,
  characterId: workshopTavernCharacterIdSchema,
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

/**
 * Ledger V3 data: a package inventory may record the host ID of each managed
 * Tavern Helper script. Native scripts drop unknown fields, so this record is
 * the script's only ownership evidence. Ledger V1/V2 data stays unchanged.
 */
const workshopTavernInstallationLedgerDataSchemaV2 =
  workshopTavernInstallationLedgerDataSchemaV1.extend({
    packages: workshopTavernInstallationSummarySchemaV2.shape.packages,
  });

const workshopTavernInstallationLedgerDataSchemaV4 =
  workshopTavernInstallationLedgerDataSchemaV1.extend({
    packages: workshopTavernInstallationSummarySchemaV3.shape.packages,
  });
const ledgerEnvelopeV3 = createEnvelopeSchema(3, workshopTavernInstallationLedgerDataSchemaV2);

export const workshopTavernCharacterBindingCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: characterBindingSchemaV1,
  });

const workshopTavernInstallationLedgerEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  workshopTavernInstallationLedgerDataSchemaV1,
);

/** Write the lowest exact Ledger version that retains scripts and character switches. */
export const workshopTavernInstallationLedgerCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: 4,
    dataSchema: workshopTavernInstallationLedgerDataSchemaV4,
    persistedSchema: z.discriminatedUnion('schemaVersion', [
      createEnvelopeSchema(1, workshopTavernInstallationLedgerDataSchemaV1),
      workshopTavernInstallationLedgerEnvelopeSchemaV2,
      ledgerEnvelopeV3,
      createEnvelopeSchema(4, workshopTavernInstallationLedgerDataSchemaV4),
    ]),
    migrate: (persisted) => persisted.data,
    downlevel: [{
      schemaVersion: 2,
      envelopeSchema: workshopTavernInstallationLedgerEnvelopeSchemaV2,
      lower: (data) => data,
    }, {
      schemaVersion: 3,
      envelopeSchema: ledgerEnvelopeV3,
      lower: (data) => data,
    }],
  });

export const workshopTavernComponentSelectionCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: workshopTavernCapturedComponentSelectionSchemaV1,
  });

// Reserved legacy wire placeholder, not a CardManifest digest or component identity.
// It lets old V1 snapshot/plan readers carry recovered preferences unchanged.
const UNKNOWN_CARD_MANIFEST_HASH = `sha256:${'0'.repeat(64)}`;
const recoverableComponentSelectionV1 = createEnvelopeSchema(1,
  workshopTavernCapturedComponentSelectionSchemaV1.extend({
    cardManifestHash: workshopTavernCapturedComponentSelectionSchemaV1.shape.cardManifestHash
      .catch(UNKNOWN_CARD_MANIFEST_HASH),
  }),
);

export type WorkshopTavernCharacterBindingV1 = z.infer<
  typeof characterBindingSchemaV1
>;
export type WorkshopTavernInstallationLedger =
  z.infer<typeof workshopTavernInstallationLedgerDataSchemaV4>;
export type WorkshopTavernComponentSelection =
  WorkshopTavernCapturedComponentSelectionV1;

export type WorkshopTavernHostWorldbookEntry =
  WorkshopTavernObservedWorldbookEntryV2 & Readonly<{
    extra?: Readonly<Record<string, unknown>>;
  }>;

type ControlEntryKind = 'binding' | 'ledger';

function controlEntryName(kind: ControlEntryKind): string {
  return kind === 'binding'
    ? WORKSHOP_TAVERN_BINDING_ENTRY_NAME
    : WORKSHOP_TAVERN_LEDGER_ENTRY_NAME;
}

/** Classify a Worldbook entry name (host `comment`) as a Workshop control entry. */
export function controlEntryKindOf(name: unknown): ControlEntryKind | null {
  if (name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME) return 'binding';
  if (name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME) return 'ledger';
  return null;
}

/**
 * A raw Worldbook without its Binding control entries, everything else as
 * stored. Detach writes it, and maintenance verification expects it back.
 */
export function withoutBindingEntries(
  raw: Readonly<Record<string, unknown>> & Readonly<{ entries: Readonly<Record<string, unknown>> }>,
): Readonly<Record<string, unknown>> {
  return {
    ...raw,
    entries: Object.fromEntries(Object.entries(raw.entries).filter(([, entry]) => (
      typeof entry !== 'object' || entry === null || Array.isArray(entry)
      || controlEntryKindOf((entry as Readonly<Record<string, unknown>>).comment) !== 'binding'
    ))),
  };
}

/**
 * The key SillyTavern stores a card's saved Worldbook links under: its
 * avatar file name, which is the Binding's character ID, without the extension.
 */
export function workshopTavernCharacterLinkKey(characterId: string): string {
  return characterId.replace(/\.[^/.]+$/u, '');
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
  kind: ControlEntryKind,
  uid: number,
  data: WorkshopTavernCharacterBindingV1 | WorkshopTavernInstallationLedger,
  componentSelection?: WorkshopTavernComponentSelection,
): WorkshopTavernHostWorldbookEntry {
  const envelope = kind === 'binding'
    ? workshopTavernCharacterBindingCodec.encode(
      characterBindingSchemaV1.parse(data),
    )
    : workshopTavernInstallationLedgerCodec.encode(
      workshopTavernInstallationLedgerDataSchemaV4.parse(data),
    );
  const entry = workshopTavernWorldbookEntrySchemaV2.parse({
    uid: controlEntryUidSchema.parse(uid),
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
    const ledger = workshopTavernInstallationLedgerDataSchemaV4.parse(data);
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
  if (!fitsControlEntryBudget(extra)) {
    throw new TypeError('Workshop Tavern control entry exceeds its byte budget');
  }
  return Object.freeze({
    ...entry,
    extra: Object.freeze(extra),
  });
}

function controlEntryBaseMatches(
  entry: WorkshopTavernHostWorldbookEntry,
  kind: ControlEntryKind,
): boolean {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  const parsed = workshopTavernWorldbookEntrySchemaV2.safeParse(projection);
  return parsed.success
    && entry.name === controlEntryName(kind)
    && entry.enabled === false
    && entry.content === ''; // Other prompt settings do not identify a disabled, empty control.
}

function fitsControlEntryBudget(value: unknown): boolean {
  try {
    return utf8Encoder.encode(JSON.stringify(value)).byteLength
      <= CONTROL_ENTRY_EXTRA_MAX_BYTES;
  } catch {
    return false;
  }
}

function extraRecord(
  entry: WorkshopTavernHostWorldbookEntry,
): Readonly<Record<string, unknown>> | undefined {
  const extra = entry.extra;
  return typeof extra === 'object' && extra !== null && !Array.isArray(extra)
    ? extra
    : undefined;
}

function readWorkshopExtra(
  entry: WorkshopTavernHostWorldbookEntry,
): unknown {
  const raw = extraRecord(entry)?.[WORKSHOP_TAVERN_EXTRA_KEY];
  return fitsControlEntryBudget(raw) ? raw : undefined;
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

type ComponentSelectionInspection =
  | Readonly<{ status: 'missing' }>
  | Readonly<{ status: 'invalid' }>
  | Readonly<{
    status: 'valid';
    data: WorkshopTavernComponentSelection;
  }>;

export function inspectWorkshopTavernComponentSelectionEntry(
  entry: WorkshopTavernHostWorldbookEntry,
): ComponentSelectionInspection {
  if (!controlEntryBaseMatches(entry, 'ledger')) return { status: 'invalid' };
  const extra = extraRecord(entry);
  if (extra === undefined) return { status: 'invalid' };
  if (!Object.hasOwn(extra, WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY)) {
    return { status: 'missing' };
  }
  const raw = extra[WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY];
  if (!fitsControlEntryBudget(raw)) return { status: 'invalid' };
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
): WorkshopTavernCapturedInstallationSummaryV2 {
  return workshopTavernCapturedInstallationSummarySchemaV2.parse({
    installationId: ledger.installationId,
    revision: ledger.revision,
    registry: ledger.registry,
    planHash: ledger.planHash,
    // The page's snapshot only needs locators and presentation metadata.
    packages: ledger.packages.map((pkg) => ({
      ...pkg,
      entries: pkg.entries.map((entry) => entry.kind === 'character'
        ? { entryId: entry.entryId, kind: entry.kind, displayName: entry.displayName, images: entry.images }
        : entry),
    })),
  });
}
