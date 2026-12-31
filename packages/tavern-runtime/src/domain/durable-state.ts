import {
  isAutomaticBuiltinSubset,
  workshopTavernCapturedInstallationSummarySchemaV3,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernInstallationSummarySchemaV2,
  workshopTavernInstallationSummarySchemaV3,
  workshopTavernInstallationSummarySchemaV4,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernCapturedInstallationSummaryV3,
  type WorkshopTavernObservedWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const utf8Encoder = new TextEncoder();
const controlEntryUidSchema = z.number().int().nonnegative().safe();

export const WORKSHOP_TAVERN_BINDING_ENTRY_NAME =
  'DaoYuan Workshop · Character Binding' as const;
export const WORKSHOP_TAVERN_LEDGER_ENTRY_NAME =
  'DaoYuan Workshop · Installation Ledger' as const;
export const WORKSHOP_TAVERN_WORLD_BOOK_PREFIX =
  'DaoYuan Workshop · ' as const;

/** Whether a Worldbook is in the Workshop namespace, the only books Workshop detaches or deletes. */
export function isWorkshopWorldbookName(name: string): boolean {
  return name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX);
}
export const WORKSHOP_TAVERN_EXTRA_KEY = 'daoyuanWorkshop' as const;
/**
 * The Ledger entry key of the retired CardComponent selection sidecar. No
 * runtime writes it any more. A Ledger entry an earlier runtime left with it
 * is read as if the key were absent: it never fails a capture, never blocks a
 * write, never turns an entry on or off and never reaches a snapshot. The
 * next rewrite of the Ledger entry drops it, as Workshop owns the key.
 */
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
 * JSON bytes of one Workshop control entry's `extra` (Binding and Ledger),
 * checked before a write and before a decode. It bounds no snapshot.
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
/**
 * Ledger V5 data: the installed in-place replacements. A package that only
 * patches other entries keeps its Ledger package with an empty inventory.
 */
const workshopTavernInstallationLedgerDataSchemaV5 = z.strictObject({
  kind: z.literal('installation-ledger'),
  ...workshopTavernInstallationSummarySchemaV4.shape,
}).refine(
  data => (data.installedBuiltinDlcs === undefined) === (data.coreVersion === undefined),
  'Built-in membership names the card it was recorded on',
).refine(isAutomaticBuiltinSubset, 'Automatic built-in DLCs must be installed');
const ledgerEnvelopeV3 = createEnvelopeSchema(3, workshopTavernInstallationLedgerDataSchemaV2);
const ledgerEnvelopeV4 = createEnvelopeSchema(4, workshopTavernInstallationLedgerDataSchemaV4);

export const workshopTavernCharacterBindingCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: characterBindingSchemaV1,
  });

const workshopTavernInstallationLedgerEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  workshopTavernInstallationLedgerDataSchemaV1,
);

type WorkshopTavernInstallationLedgerV5 = z.infer<typeof workshopTavernInstallationLedgerDataSchemaV5>;

/** A Ledger written before in-place replacement records none. */
function migrateLedgerV4(
  data: z.infer<typeof workshopTavernInstallationLedgerDataSchemaV4>,
): WorkshopTavernInstallationLedgerV5 {
  return { ...data, replacements: [] };
}

/**
 * Exact for a Ledger without replacements, which then keeps the version and
 * bytes an earlier runtime wrote; a recorded replacement stays in place, so
 * the earlier Envelope rejects the value and the codec writes v5.
 */
function lowerLedgerV4(data: WorkshopTavernInstallationLedgerV5): unknown {
  if (data.replacements.length > 0) return data;
  const { replacements: _replacements, ...ledger } = data;
  return ledger;
}

/**
 * Write the lowest exact Ledger version that retains scripts, character
 * switches and replacements: v2 without either, v3 with managed scripts, v4
 * with character injection switches, v5 with in-place replacements or explicit bundle membership.
 */
export const workshopTavernInstallationLedgerCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: 5,
    dataSchema: workshopTavernInstallationLedgerDataSchemaV5,
    persistedSchema: z.discriminatedUnion('schemaVersion', [
      createEnvelopeSchema(1, workshopTavernInstallationLedgerDataSchemaV1),
      workshopTavernInstallationLedgerEnvelopeSchemaV2,
      ledgerEnvelopeV3,
      ledgerEnvelopeV4,
      createEnvelopeSchema(5, workshopTavernInstallationLedgerDataSchemaV5),
    ]),
    migrate: (persisted) => migrateLedgerV4(persisted.data),
    downlevel: [{
      schemaVersion: 2,
      envelopeSchema: workshopTavernInstallationLedgerEnvelopeSchemaV2,
      lower: lowerLedgerV4,
    }, {
      schemaVersion: 3,
      envelopeSchema: ledgerEnvelopeV3,
      lower: lowerLedgerV4,
    }, {
      schemaVersion: 4,
      envelopeSchema: ledgerEnvelopeV4,
      lower: lowerLedgerV4,
    }],
  });

export type WorkshopTavernCharacterBindingV1 = z.infer<
  typeof characterBindingSchemaV1
>;
export type WorkshopTavernInstallationLedger = WorkshopTavernInstallationLedgerV5;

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
): WorkshopTavernHostWorldbookEntry;
export function createWorkshopTavernControlEntry(
  kind: ControlEntryKind,
  uid: number,
  data: WorkshopTavernCharacterBindingV1 | WorkshopTavernInstallationLedger,
): WorkshopTavernHostWorldbookEntry {
  const envelope = kind === 'binding'
    ? workshopTavernCharacterBindingCodec.encode(
      characterBindingSchemaV1.parse(data),
    )
    : workshopTavernInstallationLedgerCodec.encode(
      workshopTavernInstallationLedgerDataSchemaV5.parse(data),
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
  const extra = { [WORKSHOP_TAVERN_EXTRA_KEY]: envelope };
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
    // A value that is not JSON has no size a control entry can hold.
    return false;
  }
}

function readWorkshopExtra(
  entry: WorkshopTavernHostWorldbookEntry,
): unknown {
  const raw = entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY];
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

export function toWorkshopTavernInstallationSummary(
  ledger: WorkshopTavernInstallationLedger,
): WorkshopTavernCapturedInstallationSummaryV3 {
  return workshopTavernCapturedInstallationSummarySchemaV3.parse({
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
    replacements: ledger.replacements,
    ...(ledger.installedBuiltinDlcs && { installedBuiltinDlcs: ledger.installedBuiltinDlcs }),
    ...(ledger.automaticBuiltinDlcs && { automaticBuiltinDlcs: ledger.automaticBuiltinDlcs }),
    ...(ledger.coreVersion && { coreVersion: ledger.coreVersion }),
  });
}
