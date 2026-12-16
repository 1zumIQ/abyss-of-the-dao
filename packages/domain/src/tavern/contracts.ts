import { WORKSHOP_TAVERN_READ_LIMITS } from './read-limits';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { canonicalizeJson, canonicalJsonByteLength, canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { characterInjectionSchema } from '@daoyuan/domain/entry-content/kind-content';
import { imageSchemaV2 } from '@daoyuan/content/images';
import { WORKSHOP_PACKAGE_TYPES, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { EMBED_THEMES } from '@daoyuan/embed/protocol/theme';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  upgradeWorkshopCharacterPoolSupersededRegex,
} from './character-regex-contract';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
} from '@daoyuan/domain/dymod/identity-contracts';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindSchemaAt,
  workshopEntryContentVersionHasOperations,
  workshopEntryKindSchemaAt,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { workshopTavernObservedScriptSchemaV1 } from './helper-script';
import { WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE } from './discovery';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  boundedIdentifierSchema,
  lowercaseUuidV4Schema,
  nonNegativeSafeIntegerSchema,
  positiveSafeIntegerSchema,
} from './host-primitives';
import {
  migrateWorkshopTavernObservedWorldbookEntryV1,
  workshopTavernObservedWorldbookEntrySchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
} from './worldbook';
import {
  workshopTavernObservedRegexSchemaV1,
  workshopTavernRegexSchemaV1,
  workshopTavernRegexSchemaV2,
} from './regex';
import {
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  workshopTavernInstallationOwnerSchemaV1,
  workshopTavernInstallationReasonSchemaV1,
  workshopTavernInstallationRecordActionSchemaV1,
  workshopTavernInstallationStatusSchemaV1,
  workshopTavernMaintenanceDisplayNameSchemaV1,
  workshopTavernMaintenanceHandleSchemaV1,
  workshopTavernMaintenanceRepairsSchemaV1,
  workshopTavernMaintenanceSummarySchemaV1,
} from './maintenance';

export { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from './host-primitives';
export {
  observableWorkshopTavernWorldbookSecondaryKeys,
  type WorkshopTavernWorldbookStrategyType,
  workshopTavernObservedWorldbookEntrySchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
} from './worldbook';
export {
  workshopTavernObservedRegexSchemaV1,
  workshopTavernRegexEnabledFromDisabled,
  workshopTavernRegexSchemaV1,
  workshopTavernRegexSchemaV2,
} from './regex';
export * from './maintenance';
export * from './discovery';

// This published v1 protocol is a compatibility boundary shared by the
// independently deployed Workshop and Scripts applications.
export const WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION = 1 as const;
const WORKSHOP_TAVERN_FRAME_MESSAGE_SCHEMA_VERSION = 3 as const;
export const WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION = 12 as const;
export const WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION = 7 as const;
/** The last snapshot Envelope that captured a component selection. */
const WORKSHOP_TAVERN_COMPONENT_SNAPSHOT_SCHEMA_VERSION = 6 as const;
export const WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-host' as const;


export const WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS = 60_000;
// Document/bridge startup is independent of the bounded handshake round trip.
export const WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS = 20_000;
export const WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS = 5_000;

const safeTokenSchema = z.string()
  .min(8)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/u);
const opaqueIdSchema = safeTokenSchema;
const actionIdSchema = safeTokenSchema;
/**
 * The connection attempt identity is carried in the existing `actionId` wire
 * slot. A host window `ready` offer, the frame `handshake`, and the controller
 * port `ready` acknowledgement must echo this value unchanged. Business
 * actions allocate their own action IDs only after that three-message closure.
 */
const connectionAttemptIdSchema = actionIdSchema;

const lowercaseSha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const cardComponentIdSchema = boundedIdentifierSchema.regex(
  /^daoyuan\.[^\s:]+$/u,
);
const sourceContentHashSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const registryGenerationSchema = z.string().regex(/^[1-9][0-9]*$/u);
const transferableBytesSchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array
    && value.byteLength > 0
    && value.byteLength
      <= WORKSHOP_TAVERN_PROTOCOL_LIMITS.artifactAggregateBytes,
  'Expected bounded transferable bytes',
);
const transferableSnapshotBytesSchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array
    && value.byteLength > 0
    && value.byteLength <= WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes,
  'Expected bounded transferable snapshot bytes',
);

const transferableRegistryDescriptorBytesSchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array
    && value.byteLength > 0
    && value.byteLength
      <= WORKSHOP_TAVERN_PROTOCOL_LIMITS.registryDescriptorBytes,
  'Expected bounded RegistrySnapshot descriptor bytes',
);
const transferableRegistryIndexBytesSchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array
    && value.byteLength > 0
    && value.byteLength <= WORKSHOP_TAVERN_PROTOCOL_LIMITS.registryIndexBytes,
  'Expected bounded Registry Index bytes',
);

export const workshopTavernRegistryIdentitySchemaV1 = z.strictObject({
  trustDomain: z.enum(['production', 'preview']),
  generation: registryGenerationSchema,
  indexSha256: lowercaseSha256Schema,
});

/**
 * Canonical signed RegistrySnapshot bytes. The identity carried by an apply
 * plan becomes authoritative only after the Tavern verifier validates this
 * descriptor, its referenced Index, and every selected Release membership.
 */
export const workshopTavernRegistrySnapshotTransferSchemaV1 = z.strictObject({
  descriptorBytes: transferableRegistryDescriptorBytesSchema,
  indexBytes: transferableRegistryIndexBytesSchema,
});

// Normalize the field itself so .shape/.extend composition cannot drop the rule.
// Apply the input budget before deduplication; all readers and writers emit the
// same V1 representation while accepting equivalent historical ID sets.
const workshopTavernSelectedComponentIdsSchemaV1 = z.array(cardComponentIdSchema)
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages)
  .transform((ids) => [...new Set(ids)].sort());

export const workshopTavernComponentSelectionStateSchemaV1 = z.strictObject({
  coreVersion: boundedIdentifierSchema,
  cardManifestHash: sourceContentHashSchema,
  selectedComponentIds: workshopTavernSelectedComponentIdsSchemaV1,
});

export const workshopTavernCapturedComponentSelectionSchemaV1 =
  z.strictObject({
    kind: z.literal('component-selection'),
    installationId: lowercaseUuidV4Schema,
    revision: positiveSafeIntegerSchema,
    planHash: lowercaseSha256Schema,
    ...workshopTavernComponentSelectionStateSchemaV1.shape,
  });

export const workshopTavernArtifactIdentitySchemaV1 = z.strictObject({
  sha256: lowercaseSha256Schema,
  byteLength: positiveSafeIntegerSchema,
  mediaType: z.literal(DYMOD_ARTIFACT_MEDIA_TYPE),
});

export const workshopTavernReleaseIdentitySchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifact: workshopTavernArtifactIdentitySchemaV1,
  releaseDocumentSha256: lowercaseSha256Schema,
});

// A `]` ends a marker segment and the first `#` of the artifact segment splits
// the package ID from its hash, so a value holding either would format into a
// marker that no longer parses. Parsing never yields such a value.
const markerSegmentSchema = boundedIdentifierSchema.refine((value) => !value.includes(']'));
const workshopManagedEntryMarkerSchemaV1 = z.strictObject({
  title: z.string().min(1).max(256).refine(
    (value) => !value.includes('[') && !value.includes(']'),
  ),
  packageType: z.enum(WORKSHOP_PACKAGE_TYPES),
  packageId: markerSegmentSchema.refine((value) => !value.includes('#')),
  version: markerSegmentSchema,
  artifactSha256Prefix: z.string().regex(/^[0-9a-f]{16}$/u),
  entryId: markerSegmentSchema,
}).superRefine((marker, context) => {
  if (workshopPackageTypeOf(marker.packageId) !== marker.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Marker namespace does not match package ID',
    });
  }
});

export type WorkshopManagedEntryMarkerV1 = z.infer<
  typeof workshopManagedEntryMarkerSchemaV1
>;

function splitWorkshopManagedEntryMarker(
  value: string,
): readonly string[] | null {
  if (!value.startsWith('[') || !value.endsWith(']')) return null;
  const segments: string[] = [];
  let cursor = 0;
  while (cursor < value.length) {
    if (value[cursor] !== '[') return null;
    const end = value.indexOf(']', cursor + 1);
    if (end <= cursor + 1) return null;
    segments.push(value.slice(cursor + 1, end));
    cursor = end + 1;
  }
  return segments.length === 5 ? segments : null;
}

export function parseWorkshopManagedEntryMarkerV1(
  input: unknown,
): WorkshopManagedEntryMarkerV1 | null {
  if (typeof input !== 'string') return null;
  const segments = splitWorkshopManagedEntryMarker(input);
  if (!segments) return null;
  const [namespace, title, version, artifactClaim, entryId] = segments;
  const separator = artifactClaim.indexOf('#');
  if (
    separator <= 0
    || separator !== artifactClaim.lastIndexOf('#')
    || separator === artifactClaim.length - 1
  ) {
    return null;
  }
  const parsed = workshopManagedEntryMarkerSchemaV1.safeParse({
    title,
    packageType: namespace.toLowerCase(),
    version,
    packageId: artifactClaim.slice(0, separator),
    artifactSha256Prefix: artifactClaim.slice(separator + 1),
    entryId,
  });
  return parsed.success ? parsed.data : null;
}

export function formatWorkshopManagedEntryMarkerV1(
  input: WorkshopManagedEntryMarkerV1,
): string {
  const marker = workshopManagedEntryMarkerSchemaV1.parse(input);
  return `[${marker.packageType.toUpperCase()}][${marker.title}]`
    + `[${marker.version}]`
    + `[${marker.packageId}#${marker.artifactSha256Prefix}]`
    + `[${marker.entryId}]`;
}


export const WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1 =
  'daoyuan.workshop.tavern-observable.v1' as const;

const workshopTavernWorldbookObservableContentSchemaV1 =
  workshopTavernObservedWorldbookEntrySchemaV1.omit({
    uid: true,
    name: true,
    enabled: true,
  });
const workshopTavernObservedWorldbookEntryCompatibilitySchema = z.union([
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernObservedWorldbookEntrySchemaV1,
]);
const workshopTavernRegexObservableContentSchemaV1 =
  workshopTavernObservedRegexSchemaV1.omit({
    id: true,
    scriptName: true,
    enabled: true,
  });
const workshopTavernWorldbookObservableContentSchemaV2 =
  workshopTavernObservedWorldbookEntrySchemaV2.omit({
    uid: true,
    name: true,
    enabled: true,
  });

export const WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS =
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds;

export const workshopTavernObservableEntrySchemaV1 =
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('worldbook'),
      content: workshopTavernWorldbookObservableContentSchemaV1,
    }),
    z.strictObject({
      kind: z.literal('regex'),
      content: workshopTavernRegexObservableContentSchemaV1,
    }),
  ]);

export type WorkshopTavernObservableEntryV1 = z.infer<
  typeof workshopTavernObservableEntrySchemaV1
>;

export const workshopTavernObservableEntrySchemaV2 =
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('worldbook'),
      content: workshopTavernWorldbookObservableContentSchemaV2,
    }),
    z.strictObject({
      kind: z.literal('regex'),
      content: workshopTavernRegexObservableContentSchemaV1,
    }),
  ]);

export type WorkshopTavernObservableEntryV2 = z.infer<
  typeof workshopTavernObservableEntrySchemaV2
>;

export function createWorkshopTavernObservableEntryV1(
  input:
    | Readonly<{
      kind: 'worldbook';
      content: z.input<typeof workshopTavernWorldbookObservableContentSchemaV1>;
    }>
    | Readonly<{
      kind: 'regex';
      content: z.input<typeof workshopTavernRegexObservableContentSchemaV1>;
    }>,
): WorkshopTavernObservableEntryV1 {
  return workshopTavernObservableEntrySchemaV1.parse(input);
}

export function createWorkshopTavernObservableEntryV2(
  input:
    | Readonly<{
      kind: 'worldbook';
      content: z.input<typeof workshopTavernWorldbookObservableContentSchemaV2>;
    }>
    | Readonly<{
      kind: 'regex';
      content: z.input<typeof workshopTavernRegexObservableContentSchemaV1>;
    }>,
): WorkshopTavernObservableEntryV2 {
  return workshopTavernObservableEntrySchemaV2.parse(input);
}

export function projectWorkshopTavernWorldbookObservableV1(
  input: WorkshopTavernObservedWorldbookEntryV1
    | WorkshopTavernObservedWorldbookEntryV2,
): WorkshopTavernObservableEntryV1 {
  const parsed = workshopTavernObservedWorldbookEntryCompatibilitySchema
    .parse(input);
  return createWorkshopTavernObservableEntryV1({
    kind: 'worldbook',
    content: {
      strategy: parsed.strategy,
      position: parsed.position,
      content: parsed.content,
      probability: parsed.probability,
      recursion: parsed.recursion,
      effect: parsed.effect,
    },
  });
}

export function projectWorkshopTavernWorldbookObservableV2(
  input: WorkshopTavernObservedWorldbookEntryV1
    | WorkshopTavernObservedWorldbookEntryV2,
): WorkshopTavernObservableEntryV2 {
  const current = workshopTavernObservedWorldbookEntrySchemaV2.safeParse(input);
  const parsed = current.success
    ? current.data
    : migrateWorkshopTavernObservedWorldbookEntryV1(workshopTavernObservedWorldbookEntrySchemaV1.parse(input));
  return createWorkshopTavernObservableEntryV2({
    kind: 'worldbook',
    content: workshopTavernWorldbookObservableContentSchemaV2.strip().parse(
      parsed,
    ),
  });
}

export function projectWorkshopTavernRegexObservableV1(
  input: WorkshopTavernObservedRegexV1 | WorkshopTavernRegexV1,
): WorkshopTavernObservableEntryV1 {
  const parsed = workshopTavernObservedRegexSchemaV1.parse({
    ...input,
    substituteRegex: 'substituteRegex' in input
      ? input.substituteRegex
      : 0,
  });
  return createWorkshopTavernObservableEntryV1({
    kind: 'regex',
    content: {
      findRegex: parsed.findRegex,
      replaceString: parsed.replaceString,
      trimStrings: parsed.trimStrings,
      source: parsed.source,
      destination: parsed.destination,
      runOnEdit: parsed.runOnEdit,
      substituteRegex: parsed.substituteRegex,
      minDepth: parsed.minDepth,
      maxDepth: parsed.maxDepth,
    },
  });
}

export function projectWorkshopTavernRegexObservableV2(
  input: WorkshopTavernObservedRegexV1 | WorkshopTavernRegexV2,
): WorkshopTavernObservableEntryV2 {
  const parsed = workshopTavernObservedRegexSchemaV1.parse(input);
  return createWorkshopTavernObservableEntryV2({
    kind: 'regex',
    content: {
      findRegex: parsed.findRegex,
      replaceString: parsed.replaceString,
      trimStrings: parsed.trimStrings,
      source: parsed.source,
      destination: parsed.destination,
      runOnEdit: parsed.runOnEdit,
      substituteRegex: parsed.substituteRegex,
      minDepth: parsed.minDepth,
      maxDepth: parsed.maxDepth,
    },
  });
}

/** Explicitly preserves the shipped CardManifest V1 observable hash lineage. */
export function projectWorkshopTavernObservableV2ToV1(
  input: WorkshopTavernObservableEntryV2,
): WorkshopTavernObservableEntryV1 {
  const parsed = workshopTavernObservableEntrySchemaV2.parse(input);
  // Regex has the same schema in both versions. Worldbook V2 adds fields.
  if (parsed.kind === 'regex') return parsed;
  const { strategy, position, content, probability, recursion, effect } = parsed.content;
  return {
    kind: 'worldbook',
    content: { strategy, position, content, probability, recursion, effect },
  };
}

/**
 * Builds the shared CardManifest fingerprint input. Published Worldbook
 * sources already require NFC and LF. Bring the observed body into that form
 * for comparison while keeping the original text in the Tavern snapshot.
 */
export function workshopTavernObservableHashPayloadV1(
  entry: WorkshopTavernObservableEntryV1,
): Readonly<{
  domain: typeof WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1;
  entry: WorkshopTavernObservableEntryV1;
}> {
  const fingerprintEntry = workshopTavernObservableEntrySchemaV1.parse(entry);
  if (fingerprintEntry.kind === 'worldbook') {
    fingerprintEntry.content.content = fingerprintEntry.content.content
      .replaceAll(/\r\n?/gu, '\n')
      .normalize('NFC');
  }
  return Object.freeze({
    domain: WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1,
    entry: fingerprintEntry,
  });
}

/**
 * Frozen with snapshot V1, whose managed Worldbook entries and Regexes carry
 * the entry-content 1 kinds. Scripts (entry-content 2) are captured in their
 * own collection, whose identity replaces `kind` with `'script'`.
 */
const workshopTavernManagedEntryIdentitySchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifactSha256: lowercaseSha256Schema,
  entryId: boundedIdentifierSchema,
  kind: workshopEntryKindSchemaAt(1),
});

export const workshopTavernSnapshotWorldbookEntrySchemaV1 = z.strictObject({
  sourceId: opaqueIdSchema,
  source: z.enum(['primary', 'managed-additional']),
  managed: workshopTavernManagedEntryIdentitySchemaV1.nullable(),
  entry: workshopTavernObservedWorldbookEntrySchemaV1,
});

export const workshopTavernSnapshotWorldbookEntrySchemaV2 =
  workshopTavernSnapshotWorldbookEntrySchemaV1.extend({
    entry: workshopTavernObservedWorldbookEntrySchemaV2,
  });

export const workshopTavernSnapshotRegexSchemaV1 = z.strictObject({
  sourceId: opaqueIdSchema,
  managed: workshopTavernManagedEntryIdentitySchemaV1
    .extend({ regexId: lowercaseUuidV4Schema })
    .nullable(),
  regex: workshopTavernObservedRegexSchemaV1,
});

/**
 * One top-level script of the current character's Tavern Helper collection.
 * Only the Installation Ledger's recorded script ID makes it managed; its
 * name, code or an imported ID never do.
 */
export const workshopTavernSnapshotScriptSchemaV1 = z.strictObject({
  sourceId: opaqueIdSchema,
  managed: workshopTavernManagedEntryIdentitySchemaV1
    .extend({ kind: z.literal('script'), scriptId: lowercaseUuidV4Schema })
    .nullable(),
  script: workshopTavernObservedScriptSchemaV1,
});

export const workshopTavernSnapshotCoverageSchemaV1 = z.strictObject({
  primaryWorldbook: z.boolean(),
  managedWorldbooks: z.boolean(),
  characterRegexes: z.boolean(),
  globalRegexes: z.boolean(),
  presetRegexes: z.boolean(),
  runtime: z.boolean(),
  extensions: z.boolean(),
  regexExecution: z.boolean(),
});

export type WorkshopTavernSnapshotCoverageV1 = z.infer<
  typeof workshopTavernSnapshotCoverageSchemaV1
>;

/**
 * Snapshot data V4 coverage. `characterScripts` is false when the host could
 * not read the current character's Tavern Helper scripts, which never means
 * the character has none.
 */
export const workshopTavernSnapshotCoverageSchemaV2 =
  workshopTavernSnapshotCoverageSchemaV1.extend({
    characterScripts: z.boolean(),
    scriptExecution: z.boolean(),
  });

export type WorkshopTavernSnapshotCoverageV2 = z.infer<
  typeof workshopTavernSnapshotCoverageSchemaV2
>;

export const workshopTavernExternalRegexSchemaV1 = z.strictObject({
  scope: z.enum(['global', 'preset']),
  regex: workshopTavernObservedRegexSchemaV1,
});

export type WorkshopTavernExternalRegexV1 = z.infer<
  typeof workshopTavernExternalRegexSchemaV1
>;

/**
 * Fields shared by every unusable item: a stored item a capture accounts for
 * but cannot represent. It names the item in its host collection, never its
 * body. Locators are an extension point: a later writer may add facts, such as
 * why an item is unusable, without a new version; readers keep fields they do
 * not know and ignore them. A field, once defined, keeps its meaning.
 */
const workshopTavernUnusableItemShapeV1 = {
  /** 1-based position in the host's stored collection. */
  position: positiveSafeIntegerSchema,
  /** Null when the stored name is unreadable. */
  name: z.string().max(160).refine(value => !/[\p{Cc}\p{Cs}]/u.test(value)).nullable(),
  /** The switch as SillyTavern reads it; null when the item has none. */
  enabled: z.boolean().nullable(),
};

export const workshopTavernUnusableWorldbookEntrySchemaV1 = z.looseObject({
  ...workshopTavernUnusableItemShapeV1,
  /** The entry UID; null when it is unreadable. */
  id: nonNegativeSafeIntegerSchema.nullable(),
});

export type WorkshopTavernUnusableWorldbookEntryV1 = z.infer<
  typeof workshopTavernUnusableWorldbookEntrySchemaV1
>;

export const workshopTavernUnusableRegexSchemaV1 = z.looseObject({
  ...workshopTavernUnusableItemShapeV1,
  /** The Regex ID; null when it is not a readable identifier. */
  id: boundedIdentifierSchema.nullable(),
});

export type WorkshopTavernUnusableRegexV1 = z.infer<typeof workshopTavernUnusableRegexSchemaV1>;

/**
 * An unusable item of one covered collection. Its scope is the coverage key
 * of that collection, so the snapshot accounts for every item it covers.
 */
export const workshopTavernSnapshotUnusableItemSchemaV1 = z.discriminatedUnion('scope', [
  z.looseObject({
    ...workshopTavernUnusableWorldbookEntrySchemaV1.shape,
    scope: z.literal('primaryWorldbook'),
  }),
  z.looseObject({
    ...workshopTavernUnusableRegexSchemaV1.shape,
    scope: z.enum(['characterRegexes', 'globalRegexes', 'presetRegexes']),
  }),
]);

export type WorkshopTavernSnapshotUnusableItemV1 = z.infer<
  typeof workshopTavernSnapshotUnusableItemSchemaV1
>;

export const workshopTavernRuntimeEnvironmentSchemaV1 = z.strictObject({
  sillyTavernVersion: boundedIdentifierSchema,
  tavernHelperVersion: boundedIdentifierSchema,
});

const workshopTavernDeclaredExtensionIdentitySchemaV1 = z.strictObject({
  id: boundedIdentifierSchema,
  versionRange: z.string().min(1).max(128),
});

export const workshopTavernDeclaredExtensionSchemaV1 = z.discriminatedUnion(
  'installed',
  [
    workshopTavernDeclaredExtensionIdentitySchemaV1.extend({
      installed: z.literal(false),
    }),
    workshopTavernDeclaredExtensionIdentitySchemaV1.extend({
      installed: z.literal(true),
      enabled: z.boolean(),
      type: z.enum(['local', 'global', 'system']),
      version: boundedIdentifierSchema,
    }),
  ],
);

export const workshopTavernRegexExecutionSchemaV1 = z.strictObject({
  extensionEnabled: z.boolean(),
  characterAllowed: z.boolean(),
  activePreset: z.strictObject({
    apiId: boundedIdentifierSchema,
    name: workshopContentNameSchema.min(1).refine(
      (value) => value === value.trim() && !/[\p{Cc}\p{Cs}]/u.test(value),
      'Expected a trimmed preset name without control characters',
    ),
    allowed: z.boolean(),
  }).nullable(),
});

export const workshopTavernEnvironmentSchemaV1 = z.strictObject({
  runtime: workshopTavernRuntimeEnvironmentSchemaV1.nullable(),
  extensions: z.array(workshopTavernDeclaredExtensionSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  regexExecution: workshopTavernRegexExecutionSchemaV1.nullable(),
});

export type WorkshopTavernEnvironmentV1 = z.infer<
  typeof workshopTavernEnvironmentSchemaV1
>;

/**
 * Tavern Helper's character-script master switch: whether the current
 * character's avatar is listed in `script.enabled.characters`. Helper runs no
 * character script while it is off, whatever each script's own switch says.
 */
export const workshopTavernScriptExecutionSchemaV1 = z.strictObject({
  characterEnabled: z.boolean(),
});

export type WorkshopTavernScriptExecutionV1 = z.infer<
  typeof workshopTavernScriptExecutionSchemaV1
>;

export const workshopTavernEnvironmentSchemaV2 =
  workshopTavernEnvironmentSchemaV1.extend({
    scriptExecution: workshopTavernScriptExecutionSchemaV1.nullable(),
  });

export type WorkshopTavernEnvironmentV2 = z.infer<
  typeof workshopTavernEnvironmentSchemaV2
>;

const workshopTavernEntityInventoryFieldsV1 = {
  entryId: boundedIdentifierSchema,
  displayName: workshopDymodEntityDisplayNameSchemaV1,
  images: z.array(imageSchemaV2)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
} as const;

const workshopTavernLedgerInventoryEntrySchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    ...workshopTavernEntityInventoryFieldsV1,
    kind: z.literal('worldbook'),
  }),
  z.strictObject({
    ...workshopTavernEntityInventoryFieldsV1,
    kind: z.literal('character'),
  }),
  z.strictObject({
    entryId: boundedIdentifierSchema,
    kind: z.literal('regex'),
    regexId: lowercaseUuidV4Schema,
  }),
]);

const workshopTavernCapturedLedgerInventoryEntrySchemaV1 =
  z.discriminatedUnion('kind', [
    z.strictObject({
      entryId: boundedIdentifierSchema,
      kind: z.literal('worldbook'),
      displayName: workshopDymodEntityDisplayNameSchemaV1.nullable(),
      images: z.array(imageSchemaV2)
        .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
        .nullable(),
    }),
    z.strictObject({
      entryId: boundedIdentifierSchema,
      kind: z.literal('character'),
      displayName: workshopDymodEntityDisplayNameSchemaV1.nullable(),
      images: z.array(imageSchemaV2)
        .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
        .nullable(),
    }),
    z.strictObject({
      entryId: boundedIdentifierSchema,
      kind: z.literal('regex'),
      regexId: lowercaseUuidV4Schema,
    }),
  ]);

/** A managed script entry: the Ledger alone records which host ID it owns. */
const workshopTavernScriptLedgerInventoryEntrySchemaV1 = z.strictObject({
  entryId: boundedIdentifierSchema,
  kind: z.literal('script'),
  scriptId: lowercaseUuidV4Schema,
});

const workshopTavernLedgerInventoryEntrySchemaV2 = z.discriminatedUnion('kind', [
  ...workshopTavernLedgerInventoryEntrySchemaV1.options,
  workshopTavernScriptLedgerInventoryEntrySchemaV1,
]);

const workshopTavernCapturedLedgerInventoryEntrySchemaV2 =
  z.discriminatedUnion('kind', [
    ...workshopTavernCapturedLedgerInventoryEntrySchemaV1.options,
    workshopTavernScriptLedgerInventoryEntrySchemaV1,
  ]);

export const workshopTavernInstallationOwnershipSchemaV1 = z.enum([
  'manual',
  'automatic',
]);

export const workshopTavernInstallationSummarySchemaV1 = z.strictObject({
  installationId: lowercaseUuidV4Schema,
  revision: positiveSafeIntegerSchema,
  registry: workshopTavernRegistryIdentitySchemaV1,
  planHash: lowercaseSha256Schema,
  packages: z.array(z.strictObject({
    packageId: boundedIdentifierSchema,
    displayName: workshopDymodPackageDisplayNameSchemaV1,
    installationOwnership: workshopTavernInstallationOwnershipSchemaV1,
    version: boundedIdentifierSchema,
    artifactSha256: lowercaseSha256Schema,
    releaseDocumentSha256: lowercaseSha256Schema,
    entries: z.array(workshopTavernLedgerInventoryEntrySchemaV1)
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
});

/**
 * Capture-only projection of durable installation ownership. Historical
 * ledgers retain exact package and entry identity while unavailable entity
 * presentation metadata remains explicitly unknown and therefore non-reusable.
 */
export const workshopTavernCapturedInstallationSummarySchemaV1 = z.strictObject({
  installationId: lowercaseUuidV4Schema,
  revision: positiveSafeIntegerSchema,
  registry: workshopTavernRegistryIdentitySchemaV1,
  planHash: lowercaseSha256Schema,
  packages: z.array(z.strictObject({
    packageId: boundedIdentifierSchema,
    displayName: workshopDymodPackageDisplayNameSchemaV1,
    installationOwnership: workshopTavernInstallationOwnershipSchemaV1,
    version: boundedIdentifierSchema,
    artifactSha256: lowercaseSha256Schema,
    releaseDocumentSha256: lowercaseSha256Schema,
    entries: z.array(workshopTavernCapturedLedgerInventoryEntrySchemaV1)
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
});

/** Installation Ledger V3 summary: package inventories may record scripts. */
export const workshopTavernInstallationSummarySchemaV2 =
  workshopTavernInstallationSummarySchemaV1.extend({
    packages: z.array(
      workshopTavernInstallationSummarySchemaV1.shape.packages.element.extend({
        entries: z.array(workshopTavernLedgerInventoryEntrySchemaV2)
          .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
      }),
    ).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  });

/** Ledger v4 records the signed switches only on Character inventory entries. */
const [ledgerWorldbook, ledgerCharacter, ledgerRegex] = workshopTavernLedgerInventoryEntrySchemaV1.options;
export const workshopTavernInstallationSummarySchemaV3 =
  workshopTavernInstallationSummarySchemaV2.extend({
    packages: z.array(workshopTavernInstallationSummarySchemaV2.shape.packages.element.extend({
      entries: z.array(z.discriminatedUnion('kind', [
        ledgerWorldbook,
        ledgerCharacter.extend({ injection: characterInjectionSchema.optional() }),
        ledgerRegex,
        workshopTavernScriptLedgerInventoryEntrySchemaV1,
      ])).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
    })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  });

export const workshopTavernCapturedInstallationSummarySchemaV2 =
  workshopTavernCapturedInstallationSummarySchemaV1.extend({
    packages: z.array(
      workshopTavernCapturedInstallationSummarySchemaV1.shape.packages.element.extend({
        entries: z.array(workshopTavernCapturedLedgerInventoryEntrySchemaV2)
          .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
      }),
    ).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  });

/**
 * One existing entry that installed packages patch in place, as the Ledger
 * records it: the target by its stable identity, the exact owner version its
 * expected content was computed from (the core version of a `daoyuan.core`
 * target, the owner release's version of a package target) and every
 * installed declaration that patches it, in merge order. Content matching a
 * patched body never proves a provider is installed; this record does. Entity
 * targets also carry the final image list, which the runtime image index
 * reads; no overwritten body, edit history or merge state is kept.
 */
export const workshopTavernReplacementTargetSchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  entryId: boundedIdentifierSchema,
});
export const workshopTavernReplacementDeclarationSchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  entryId: boundedIdentifierSchema,
});
const installableEntryKindSchema = installableWorkshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
export const workshopTavernReplacementRecordSchemaV1 = z.strictObject({
  target: workshopTavernReplacementTargetSchemaV1,
  kind: installableEntryKindSchema,
  ownerVersion: boundedIdentifierSchema,
  declarations: z.array(workshopTavernReplacementDeclarationSchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  images: z.array(imageSchemaV2).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries).optional(),
});

function addReplacementRecordIssues(
  replacements: readonly z.infer<typeof workshopTavernReplacementRecordSchemaV1>[],
  context: z.RefinementCtx,
): void {
  const targets = new Set<string>();
  const declarations = new Set<string>();
  replacements.forEach((replacement, index) => {
    const targetKey = `${replacement.target.packageId}\u0000${replacement.target.entryId}`;
    if (targets.has(targetKey)) {
      context.addIssue({ code: 'custom', path: [index, 'target'], message: 'Replacement targets must be unique' });
    }
    targets.add(targetKey);
    for (const declaration of replacement.declarations) {
      const key = `${declaration.packageId}\u0000${declaration.entryId}`;
      if (declarations.has(key)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'declarations'],
          message: 'A replacement declaration patches exactly one target',
        });
      }
      declarations.add(key);
    }
  });
}

const workshopTavernReplacementRecordsSchemaV1 = z.array(workshopTavernReplacementRecordSchemaV1)
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
  .superRefine(addReplacementRecordIssues);

/**
 * Installation Ledger v5 summary: the installed in-place replacements. A
 * package that only patches other entries keeps its Ledger identity with an
 * empty inventory.
 */
export const workshopTavernInstallationSummarySchemaV4 =
  workshopTavernInstallationSummarySchemaV3.extend({
    replacements: workshopTavernReplacementRecordsSchemaV1,
  });

export const workshopTavernCapturedInstallationSummarySchemaV3 =
  workshopTavernCapturedInstallationSummarySchemaV2.extend({
    replacements: workshopTavernReplacementRecordsSchemaV1,
  });

export const workshopTavernSnapshotSchemaV1 = z.strictObject({
  snapshotId: opaqueIdSchema,
  cardName: workshopContentNameSchema,
  installation: workshopTavernCapturedInstallationSummarySchemaV1.nullable(),
  componentSelection:
    workshopTavernCapturedComponentSelectionSchemaV1.nullable(),
  worldbookEntries: z.array(workshopTavernSnapshotWorldbookEntrySchemaV1)
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  regexes: z.array(workshopTavernSnapshotRegexSchemaV1)
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  externalRegexes: z.array(workshopTavernExternalRegexSchemaV1)
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  coverage: workshopTavernSnapshotCoverageSchemaV1,
  environment: workshopTavernEnvironmentSchemaV1,
  diagnostics: z.array(z.strictObject({
    code: z.enum([
      'host-incompatible',
      'component-selection-invalid',
      'installation-drift',
      'installation-recovery-required',
      'orphan-binding-marker',
      'ownership-ambiguous',
      'primary-worldbook-unreadable',
      'resource-limit-exceeded',
    ]),
  })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.diagnostics),
}).superRefine((snapshot, context) => {
  if (
    snapshot.worldbookEntries.length + snapshot.regexes.length
      + snapshot.externalRegexes.length > WORKSHOP_TAVERN_READ_LIMITS.entries
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Workshop Tavern snapshot exceeds its combined record budget',
    });
  }
  if (
    snapshot.coverage.regexExecution
    !== (snapshot.environment.regexExecution !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['coverage', 'regexExecution'],
      message: 'Regex execution coverage must match the captured environment',
    });
  }
});

export const workshopTavernSnapshotSchemaV2 =
  workshopTavernSnapshotSchemaV1.safeExtend({
    worldbookEntries: z.array(workshopTavernSnapshotWorldbookEntrySchemaV2)
      .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  });

/** Safe local locator facts only: no ledger payload, identifiers, or entry bodies. */
export const workshopTavernOwnershipEvidenceSchema = z.strictObject({
  candidates: z.array(z.strictObject({
    worldbookName: z.string().max(160).refine(value => !/[\p{Cc}\p{Cs}]/u.test(value)),
    nameTruncated: z.boolean(),
    bound: z.boolean(),
    bindingCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
    ledgerCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
    validBindingCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
    validLedgerCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
    characterMatches: z.boolean().nullable(),
    installationMatches: z.boolean().nullable(),
    expectedNameMatches: z.boolean().nullable(),
    reasons: z.array(z.enum([
      'unbound', 'binding-count', 'ledger-count', 'invalid-binding', 'invalid-ledger',
      'character-mismatch', 'installation-mismatch', 'name-mismatch', 'multiple-candidates',
    ])).max(9),
  })).max(16),
  omittedCandidateCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks),
});
export type WorkshopTavernOwnershipEvidence = z.infer<typeof workshopTavernOwnershipEvidenceSchema>;

/** Envelope v4 adds evidence; the shipped v1/v2 data schemas remain strict and unchanged. */
export const workshopTavernSnapshotSchemaV3 = workshopTavernSnapshotSchemaV2.safeExtend({
  diagnostics: z.array(workshopTavernSnapshotSchemaV1.shape.diagnostics.element.extend({
    ownership: workshopTavernOwnershipEvidenceSchema.optional(),
  })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.diagnostics),
});
export type WorkshopTavernSnapshotV3 = z.infer<typeof workshopTavernSnapshotSchemaV3>;

/**
 * The codes this writer emits. The notice code is open, so readers accept any
 * other code too: a newer writer may add codes without a new version.
 */
export const WORKSHOP_TAVERN_SNAPSHOT_NOTICE_CODES = Object.freeze([
  ...workshopTavernSnapshotSchemaV1.shape.diagnostics.element.shape.code.options,
  'third-party-scripts-unreadable',
  'primary-worldbook-missing',
  'component-selection-reset',
  'script-activation-unconfirmed',
] as const);

export type WorkshopTavernSnapshotNoticeCode = typeof WORKSHOP_TAVERN_SNAPSHOT_NOTICE_CODES[number];

const unmanagedWorldbookEntriesEvidenceSchema = z.strictObject({
  entries: z.array(z.strictObject({
    uid: z.number().int().nonnegative().safe(),
    name: z.string().max(160).refine(value => !/[\p{Cc}\p{Cs}]/u.test(value)),
  })).min(1).max(16),
  omittedCount: z.number().int().nonnegative().max(WORKSHOP_TAVERN_READ_LIMITS.entries),
});

/**
 * A condition a capture reports, beside what it observed. Notices are an
 * extension point: a later writer may add codes and fields without a new
 * version. A reader keeps a notice it does not know and never treats the
 * capture as clean because of it; it ignores fields it does not know. A code
 * or field, once defined, keeps its meaning. Host write safety never depends
 * on a reader understanding a notice: the controller enforces it.
 */
export const workshopTavernSnapshotNoticeSchemaV1 = z.looseObject({
  code: z.string().max(64).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u),
  ownership: workshopTavernOwnershipEvidenceSchema.optional(),
  unmanagedWorldbookEntries: unmanagedWorldbookEntriesEvidenceSchema.optional(),
});

/** A notice this writer emits. */
export type WorkshopTavernSnapshotKnownNoticeV1 = Readonly<{
  code: WorkshopTavernSnapshotNoticeCode;
  ownership?: WorkshopTavernOwnershipEvidence;
  unmanagedWorldbookEntries?: z.infer<typeof unmanagedWorldbookEntriesEvidenceSchema>;
}>;

/** The records a v6 snapshot holds, which share one capacity. */
export function countWorkshopTavernSnapshotRecords(snapshot: Readonly<{
  worldbookEntries: readonly unknown[];
  regexes: readonly unknown[];
  externalRegexes: readonly unknown[];
  scripts: readonly unknown[];
  unusableItems: readonly unknown[];
}>): number {
  return snapshot.worldbookEntries.length + snapshot.regexes.length
    + snapshot.externalRegexes.length + snapshot.scripts.length
    + snapshot.unusableItems.length;
}

/**
 * Envelope v6 data, the capture's account of the current character's Tavern
 * state. Observed content is strict: every reader must understand it, so a new
 * kind of content or coverage is a new version. Each coverage key is true only
 * when the snapshot accounts for every stored item of that collection, as
 * content or as an unusable item; `false` never means empty. Notices and
 * unusable-item locators are the extension points described on their schemas.
 * The shipped V1-V3 data schemas remain strict and unchanged.
 */
const workshopTavernSnapshotShapeV4 = {
  ...workshopTavernSnapshotSchemaV3.shape,
  installation: workshopTavernCapturedInstallationSummarySchemaV2.nullable(),
  scripts: z.array(workshopTavernSnapshotScriptSchemaV1)
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  unusableItems: z.array(workshopTavernSnapshotUnusableItemSchemaV1)
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  coverage: workshopTavernSnapshotCoverageSchemaV2,
  environment: workshopTavernEnvironmentSchemaV2,
  diagnostics: z.array(workshopTavernSnapshotNoticeSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.diagnostics),
} as const;

type WorkshopTavernSnapshotRefinementInput = Readonly<{
  coverage: z.infer<typeof workshopTavernSnapshotCoverageSchemaV2>;
  environment: z.infer<typeof workshopTavernEnvironmentSchemaV2>;
  scripts: readonly unknown[];
  unusableItems: readonly z.infer<typeof workshopTavernSnapshotUnusableItemSchemaV1>[];
}> & Parameters<typeof countWorkshopTavernSnapshotRecords>[0];

function addWorkshopTavernSnapshotIssues(
  snapshot: WorkshopTavernSnapshotRefinementInput,
  context: z.RefinementCtx,
): void {
  if (
    snapshot.coverage.regexExecution
    !== (snapshot.environment.regexExecution !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['coverage', 'regexExecution'],
      message: 'Regex execution coverage must match the captured environment',
    });
  }
  if (countWorkshopTavernSnapshotRecords(snapshot) > WORKSHOP_TAVERN_READ_LIMITS.entries) {
    context.addIssue({
      code: 'custom',
      message: 'Workshop Tavern snapshot exceeds its combined record budget',
    });
  }
  if (!snapshot.coverage.characterScripts && snapshot.scripts.length > 0) {
    context.addIssue({
      code: 'custom',
      path: ['coverage', 'characterScripts'],
      message: 'Scripts require character script coverage',
    });
  }
  if (
    snapshot.coverage.scriptExecution
    !== (snapshot.environment.scriptExecution !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['coverage', 'scriptExecution'],
      message: 'Script execution coverage must match the captured environment',
    });
  }
  const positions = new Set<string>();
  snapshot.unusableItems.forEach(({ scope, position }, index) => {
    const key = `${scope}:${position}`;
    if (!snapshot.coverage[scope] || positions.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['unusableItems', index],
        message: 'An unusable item names one position of a covered collection',
      });
    }
    positions.add(key);
  });
}

export const workshopTavernSnapshotSchemaV4 = z.strictObject(workshopTavernSnapshotShapeV4)
  .superRefine(addWorkshopTavernSnapshotIssues);
export type WorkshopTavernSnapshotV4 = z.infer<typeof workshopTavernSnapshotSchemaV4>;

/**
 * Snapshot data V5, Envelope v7. The card is one core, so no component
 * selection is captured: a selection sidecar an earlier runtime left is never
 * read into the snapshot and never turns an entry on or off. The installation
 * summary names the installed in-place replacements.
 */
const { componentSelection: _componentSelectionV4, ...workshopTavernSnapshotShapeV5Base } = workshopTavernSnapshotShapeV4;
export const workshopTavernSnapshotSchemaV5 = z.strictObject({
  ...workshopTavernSnapshotShapeV5Base,
  installation: workshopTavernCapturedInstallationSummarySchemaV3.nullable(),
}).superRefine(addWorkshopTavernSnapshotIssues);
export type WorkshopTavernSnapshotV5 = z.infer<typeof workshopTavernSnapshotSchemaV5>;
/** The current captured snapshot. */
export type WorkshopTavernSnapshot = WorkshopTavernSnapshotV5;

/** Reads validated V1 data; the caller validates the migrated snapshot once. */
function migrateWorkshopTavernSnapshotV1(
  snapshot: WorkshopTavernSnapshotV1,
): WorkshopTavernSnapshotV2 {
  return {
    ...snapshot,
    worldbookEntries: snapshot.worldbookEntries.map((entry) => ({
      ...entry,
      entry: migrateWorkshopTavernObservedWorldbookEntryV1(entry.entry),
    })),
  };
}

/**
 * A host that wrote data V1-V3 never read character scripts: their coverage
 * is unknown, not empty, and the master switch is unobserved. Reads validated
 * data; the caller validates the migrated snapshot once.
 */
function migrateWorkshopTavernSnapshotV3(
  snapshot: WorkshopTavernSnapshotV3,
): WorkshopTavernSnapshotV4 {
  return {
    ...snapshot,
    scripts: [],
    unusableItems: [],
    coverage: { ...snapshot.coverage, characterScripts: false, scriptExecution: false },
    environment: { ...snapshot.environment, scriptExecution: null },
  };
}

/**
 * Data V4 read as the current snapshot: the captured component selection is
 * dropped unread, and a Ledger written before in-place replacement records
 * none.
 */
function migrateWorkshopTavernSnapshotV4(
  { componentSelection: _componentSelection, ...snapshot }: WorkshopTavernSnapshotV4,
): WorkshopTavernSnapshotV5 {
  return {
    ...snapshot,
    installation: snapshot.installation === null
      ? null
      : { ...snapshot.installation, replacements: [] },
  };
}

/**
 * The current snapshot as Envelope v6 data. It represents a snapshot exactly
 * when the installation records no replacement; an earlier page then reads it
 * as a card without a saved component selection, which it already supports.
 */
function lowerWorkshopTavernSnapshotV4(snapshot: WorkshopTavernSnapshotV5): unknown {
  if (snapshot.installation === null) return { ...snapshot, componentSelection: null };
  const { replacements, ...installation } = snapshot.installation;
  return {
    ...snapshot,
    // A recorded replacement stays in place, so Envelope v6 rejects the value.
    installation: replacements.length === 0 ? installation : snapshot.installation,
    componentSelection: null,
  };
}

/** Normalizes all shipped in-memory snapshot shapes without inventing evidence. */
export function normalizeWorkshopTavernSnapshot(
  input: unknown,
): WorkshopTavernSnapshot {
  const current = workshopTavernSnapshotSchemaV5.safeParse(input);
  if (current.success) return current.data;
  const v4 = workshopTavernSnapshotSchemaV4.safeParse(input);
  if (v4.success) return workshopTavernSnapshotSchemaV5.parse(migrateWorkshopTavernSnapshotV4(v4.data));
  const v3 = workshopTavernSnapshotSchemaV3.safeParse(input);
  return workshopTavernSnapshotSchemaV5.parse(migrateWorkshopTavernSnapshotV4(migrateWorkshopTavernSnapshotV3(
    v3.success ? v3.data : migrateWorkshopTavernSnapshotV1(workshopTavernSnapshotSchemaV1.parse(input)),
  )));
}

const workshopTavernSnapshotCodecV2 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workshopTavernSnapshotSchemaV2,
});
const workshopTavernSnapshotCodecV3 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: workshopTavernSnapshotSchemaV2,
});
const workshopTavernSnapshotCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 4,
  dataSchema: workshopTavernSnapshotSchemaV3,
});
const workshopTavernSnapshotCodecV5 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 5,
  dataSchema: workshopTavernSnapshotSchemaV3,
});
const workshopTavernSnapshotEnvelopeSchemaV6 = createEnvelopeSchema(
  WORKSHOP_TAVERN_COMPONENT_SNAPSHOT_SCHEMA_VERSION,
  workshopTavernSnapshotSchemaV4,
);
const workshopTavernSnapshotEnvelopeSchemaV7 = createEnvelopeSchema(
  WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION,
  workshopTavernSnapshotSchemaV5,
);
const workshopTavernSnapshotPersistedSchema = z.union([
  workshopTavernSnapshotEnvelopeSchemaV7,
  workshopTavernSnapshotEnvelopeSchemaV6,
  workshopTavernSnapshotCodecV5.currentSchema,
  workshopTavernSnapshotCodecV4.currentSchema,
  workshopTavernSnapshotCodecV3.currentSchema,
  workshopTavernSnapshotCodecV2.currentSchema,
  createUnversionedLegacySchema(workshopTavernSnapshotSchemaV1),
]);
/**
 * Scripts writes Envelope v6 for every snapshot it represents exactly, so a
 * Workshop page released before in-place replacement keeps reading captures
 * until an installation records one; such a page then fails the connection
 * and reloads.
 */
const workshopTavernSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION,
  dataSchema: workshopTavernSnapshotSchemaV5,
  persistedSchema: workshopTavernSnapshotPersistedSchema,
  migrate: (persisted) => {
    if (!('schemaVersion' in persisted)) {
      return migrateWorkshopTavernSnapshotV4(migrateWorkshopTavernSnapshotV3(migrateWorkshopTavernSnapshotV1(persisted)));
    }
    return persisted.schemaVersion === WORKSHOP_TAVERN_COMPONENT_SNAPSHOT_SCHEMA_VERSION
      ? migrateWorkshopTavernSnapshotV4(persisted.data)
      : migrateWorkshopTavernSnapshotV4(migrateWorkshopTavernSnapshotV3(persisted.data));
  },
  downlevel: [{
    schemaVersion: WORKSHOP_TAVERN_COMPONENT_SNAPSHOT_SCHEMA_VERSION,
    envelopeSchema: workshopTavernSnapshotEnvelopeSchemaV6,
    lower: lowerWorkshopTavernSnapshotV4,
  }],
});

const utf8Encoder = new TextEncoder();
const fatalUtf8Decoder = new TextDecoder('utf-8', { fatal: true });

/** Local resource failure; malformed observations remain ordinary schema errors. */
export class WorkshopTavernSnapshotLimitError extends TypeError {
  readonly resource = 'snapshotBytes' as const;

  constructor(readonly limit: number, readonly actual: number, options?: ErrorOptions) {
    super('Workshop Tavern snapshot exceeds its byte budget', options);
    this.name = 'WorkshopTavernSnapshotLimitError';
  }
}

function encodeBoundedCanonicalSnapshot(
  snapshot: unknown,
  byteLimit: number = WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes,
): Uint8Array {
  const bytes = utf8Encoder.encode(canonicalizeJson(snapshot));
  if (bytes.byteLength > byteLimit) {
    throw new WorkshopTavernSnapshotLimitError(byteLimit, bytes.byteLength);
  }
  return bytes;
}

/**
 * The byte ceiling the shipped V1-V4 writers enforced, kept by their historical
 * fixture writers below. No current snapshot is bounded by it: the v5 and v6
 * writers, the transfer schema and every reader use the read limit.
 */
const SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES = 16 * 1_024 * 1_024;

/** Preserves the shipped raw V1 bytes for historical compatibility fixtures. */
export function encodeWorkshopTavernSnapshotBytesV1(
  input: unknown,
): Uint8Array {
  return encodeBoundedCanonicalSnapshot(
    workshopTavernSnapshotSchemaV1.parse(input),
    SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES,
  );
}

/** Decodes one transferred canonical snapshot exactly once at its owner. */
export function decodeWorkshopTavernSnapshotBytesV1(
  input: unknown,
): WorkshopTavernSnapshotV1 {
  const bytes = transferableSnapshotBytesSchema.parse(input);
  let raw: unknown;
  let canonical: string;
  try {
    canonical = fatalUtf8Decoder.decode(bytes);
    raw = JSON.parse(canonical) as unknown;
  } catch {
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- JSON.parse's SyntaxError quotes the user's Tavern chat content.
    throw new TypeError('Workshop Tavern snapshot bytes are invalid');
  }
  const snapshot = workshopTavernSnapshotSchemaV1.parse(raw);
  if (canonicalizeJson(snapshot) !== canonical) {
    throw new TypeError('Workshop Tavern snapshot bytes are not canonical');
  }
  return snapshot;
}

/** Preserves the shipped V2 Envelope for historical compatibility fixtures. */
export function encodeWorkshopTavernSnapshotBytesV2(
  input: unknown,
): Uint8Array {
  const snapshot = workshopTavernSnapshotSchemaV2.parse(input);
  return encodeBoundedCanonicalSnapshot(
    workshopTavernSnapshotCodecV2.encode(snapshot),
    SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES,
  );
}

/**
 * Historical v3 writer fixture, whose reader must use managed Worldbook
 * identities independently of readable display names. Its data shape is V2.
 */
export function encodeWorkshopTavernSnapshotBytesV3(
  input: unknown,
): Uint8Array {
  const snapshot = workshopTavernSnapshotSchemaV2.parse(input);
  return encodeBoundedCanonicalSnapshot(
    workshopTavernSnapshotCodecV3.encode(snapshot),
    SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES,
  );
}

/** Preserves the shipped V4 Envelope for historical compatibility fixtures. */
export function encodeWorkshopTavernSnapshotBytesV4(input: unknown): Uint8Array {
  return encodeBoundedCanonicalSnapshot(workshopTavernSnapshotCodecV4.encode(
    workshopTavernSnapshotSchemaV3.parse(input),
  ), SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES);
}

/** Preserves the shipped V5 Envelope, which admits the shared host read capacity. */
export function encodeWorkshopTavernSnapshotBytesV5(input: unknown): Uint8Array {
  return encodeBoundedCanonicalSnapshot(workshopTavernSnapshotCodecV5.encode(
    workshopTavernSnapshotSchemaV3.parse(input),
  ));
}

/** Preserves the shipped V6 Envelope for historical compatibility fixtures. */
export function encodeWorkshopTavernSnapshotBytesV6(input: unknown): Uint8Array {
  return encodeBoundedCanonicalSnapshot({
    schemaVersion: WORKSHOP_TAVERN_COMPONENT_SNAPSHOT_SCHEMA_VERSION,
    data: workshopTavernSnapshotSchemaV4.parse(input),
  });
}
/**
 * The only runtime writer: Envelope v7, or v6 when it represents the
 * snapshot exactly.
 */
export function encodeWorkshopTavernSnapshotBytes(input: unknown): Uint8Array {
  return encodeBoundedCanonicalSnapshot(
    workshopTavernSnapshotCodec.encode(workshopTavernSnapshotSchemaV5.parse(input)),
  );
}

/**
 * The byte length the runtime writer would produce for an already typed
 * snapshot, without validating it again or allocating the encoded bytes.
 * Admission only: bytes that cross a boundary come from the writer above.
 */
export function measureWorkshopTavernSnapshotBytes(snapshot: WorkshopTavernSnapshot): number {
  const limit = WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes;
  // Measures the Envelope the writer chooses: v6 adds `componentSelection`, so
  // it is longer than v7 for the same snapshot and v7 cannot bound it.
  const downLevel = snapshot.installation === null || snapshot.installation.replacements.length === 0;
  const byteLength = canonicalJsonByteLength(downLevel
    ? { schemaVersion: WORKSHOP_TAVERN_COMPONENT_SNAPSHOT_SCHEMA_VERSION, data: lowerWorkshopTavernSnapshotV4(snapshot) }
    : { schemaVersion: WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION, data: snapshot });
  if (byteLength > limit) throw new WorkshopTavernSnapshotLimitError(limit, byteLength);
  return byteLength;
}

/** Reads shipped raw V1 and Envelope V2-V7 bytes into the current data shape. */
export function decodeWorkshopTavernSnapshotBytes(
  input: unknown,
): WorkshopTavernSnapshot {
  const bytes = transferableSnapshotBytesSchema.parse(input);
  let raw: unknown;
  let canonical: string;
  try {
    canonical = fatalUtf8Decoder.decode(bytes);
    raw = JSON.parse(canonical) as unknown;
  } catch {
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- JSON.parse's SyntaxError quotes the user's Tavern chat content.
    throw new TypeError('Workshop Tavern snapshot bytes are invalid');
  }
  const persisted = workshopTavernSnapshotPersistedSchema.parse(raw);
  if (canonicalizeJson(persisted) !== canonical) {
    throw new TypeError('Workshop Tavern snapshot bytes are not canonical');
  }
  if ('schemaVersion' in persisted && persisted.schemaVersion === WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION) return persisted.data;
  return workshopTavernSnapshotCodec.decode(persisted).data;
}

export const workshopTavernPlanEntryBodySchemaV1 = z.strictObject({
  mode: z.enum(['preserve-current', 'restore-signed']),
});

export const workshopTavernPlanReleaseSchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifactSha256: lowercaseSha256Schema,
  releaseDocumentSha256: lowercaseSha256Schema,
});

const workshopTavernPlanSourceEntrySchemaV1 = z.strictObject({
  entryId: boundedIdentifierSchema,
  kind: workshopEntryKindSchemaAt(1),
  enabled: z.boolean(),
});

const workshopTavernPlanTargetEntrySchemaV1 =
  workshopTavernPlanSourceEntrySchemaV1.extend({
  body: workshopTavernPlanEntryBodySchemaV1,
});

export const workshopTavernPlanSourcePackageSchemaV1 = z.strictObject({
  release: workshopTavernPlanReleaseSchemaV1,
  entries: z.array(workshopTavernPlanSourceEntrySchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

export const workshopTavernPlanTargetPackageSchemaV1 = z.strictObject({
  release: workshopTavernPlanReleaseSchemaV1,
  installationOwnership: workshopTavernInstallationOwnershipSchemaV1,
  entries: z.array(workshopTavernPlanTargetEntrySchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

/**
 * Plan V2 packages name the entry-content version of their release
 * (`contentVersion`) and the installable entry kinds of that version; entries
 * the host does not install never appear in a plan. The host checks the tag
 * against the signed ReleaseDocument. V1 packages imply entry-content 1.
 */
function workshopTavernPlanSourceEntrySchemaAt(version: WorkshopEntryContentVersion) {
  return workshopTavernPlanSourceEntrySchemaV1.extend({ kind: installableWorkshopEntryKindSchemaAt(version) });
}

export const workshopTavernPlanSourcePackageSchemaV2 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopTavernPlanSourcePackageSchemaV1.extend({
    contentVersion: z.literal(version),
    entries: z.array(workshopTavernPlanSourceEntrySchemaAt(version))
      .min(1)
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  }),
);

export const workshopTavernPlanTargetPackageSchemaV2 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopTavernPlanTargetPackageSchemaV1.extend({
    contentVersion: z.literal(version),
    entries: z.array(workshopTavernPlanSourceEntrySchemaAt(version).extend({
      body: workshopTavernPlanEntryBodySchemaV1,
    }))
      .min(1)
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  }),
);

/**
 * Apply rules shared by the Workshop planner and the Scripts host. The host
 * still verifies every plan itself; both sides call these definitions so a
 * plan Workshop builds is judged by the same rule the host enforces.
 */
type WorkshopTavernEntryInventoryIdentityV1 = Readonly<{
  entryId: string;
  kind: WorkshopTavernPlanSourcePackageV2['entries'][number]['kind'];
}>;

/** One Registry release coordinate: a package version, not its exact bytes. */
export function workshopTavernReleaseCoordinateKeyV1(
  packageId: string,
  version: string,
): string {
  return `${packageId}\u0000${version}`;
}

/** The exact four-field release identity a plan, ledger or evidence names. */
export function workshopTavernPlanReleaseKeyV1(
  release: WorkshopTavernPlanReleaseV1,
): string {
  return workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version)
    + `\u0000${release.artifactSha256}\u0000${release.releaseDocumentSha256}`;
}

/**
 * Whether an installed ledger package is exactly the plan release. The version
 * coordinate alone is not enough: current content stands for a release only
 * when its artifact and ReleaseDocument hashes match too.
 */
export function isWorkshopTavernPlanReleaseExactV1<
  Installed extends WorkshopTavernPlanReleaseV1,
>(
  installed: Installed | undefined,
  release: WorkshopTavernPlanReleaseV1,
): installed is Installed {
  return installed !== undefined
    && installed.packageId === release.packageId
    && installed.version === release.version
    && installed.artifactSha256 === release.artifactSha256
    && installed.releaseDocumentSha256 === release.releaseDocumentSha256;
}

/**
 * Whether two inventories hold the same entries with the same kinds in the
 * same order. A signed release lists Worldbook entries and then Regex entries
 * in ReleaseDocument order, and the ledgers and plan targets written from it
 * keep that order, so order is part of a complete inventory.
 */
export function isWorkshopTavernEntryInventoryExactV1(
  actual: readonly WorkshopTavernEntryInventoryIdentityV1[],
  expected: readonly WorkshopTavernEntryInventoryIdentityV1[],
): boolean {
  return actual.length === expected.length
    && actual.every((entry, index) => {
      const desired = expected[index];
      return desired !== undefined
        && entry.entryId === desired.entryId
        && entry.kind === desired.kind;
    });
}

/**
 * Whether every entry appears, with the same kind, in an inventory whose entry
 * IDs are unique. It does not require completeness or order. A plan source
 * describes the captured physical entries, which can be fewer than the ledger
 * lists after a partial apply or a local deletion, and recovery restores the
 * missing entries from signed material. Use the exact check where an
 * inventory must be complete.
 */
export function isWorkshopTavernEntryInventoryContainedV1(
  entries: readonly WorkshopTavernEntryInventoryIdentityV1[],
  inventory: readonly WorkshopTavernEntryInventoryIdentityV1[],
): boolean {
  const kinds = new Map(inventory.map(({ entryId, kind }) => (
    [entryId, kind] as const
  )));
  return kinds.size === inventory.length
    && entries.every(({ entryId, kind }) => kinds.get(entryId) === kind);
}

const workshopTavernCardRegexStateSchemaV1 = z.strictObject({
  sourceId: opaqueIdSchema,
  entryId: boundedIdentifierSchema,
  componentId: z.enum([
    WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
    WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
  ]).nullable(),
  sourceIdentity: z.strictObject({
    id: lowercaseUuidV4Schema,
    scriptName: workshopContentNameSchema.min(1),
  }),
  enabled: z.boolean(),
  content: workshopTavernRegexObservableContentSchemaV1,
});

const workshopTavernSourceSwitchStateSchemaV1 = z.strictObject({
  sourceId: opaqueIdSchema,
  enabled: z.boolean(),
});

function addDuplicateCardRegexIdentityIssues(
  states: readonly z.infer<typeof workshopTavernCardRegexStateSchemaV1>[],
  context: z.RefinementCtx,
  statePath: 'source' | 'target',
): void {
  const sourceIds = new Set<string>();
  const regexIds = new Set<string>();
  for (const [index, state] of states.entries()) {
    for (const [set, value, fieldPath] of [
      [sourceIds, state.sourceId, ['sourceId']],
      [regexIds, state.sourceIdentity.id, ['sourceIdentity', 'id']],
    ] as const) {
      if (set.has(value)) {
        context.addIssue({
          code: 'custom',
          path: [statePath, 'cardRegexes', index, ...fieldPath],
          message: 'Card Regex state identities must be unique',
        });
      }
      set.add(value);
    }
  }
}

/**
 * Whether one Workshop carrier member only trades a superseded generated
 * replacement for the current reviewed form of the same slot and core version,
 * keeping every field the Workshop does not own.
 */
function isWorkshopTavernCardRegexReviewedUpgradeV1(
  initial: z.infer<typeof workshopTavernCardRegexStateSchemaV1>,
  desired: z.infer<typeof workshopTavernCardRegexStateSchemaV1>,
): boolean {
  const slotIndex = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.findIndex(
    ({ generatedEntryId }) => generatedEntryId === initial.entryId,
  );
  const upgraded = slotIndex < 0
    ? null
    : upgradeWorkshopCharacterPoolSupersededRegex(slotIndex, initial.content);
  return initial.componentId === WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop
    && desired.componentId === initial.componentId
    && desired.entryId === initial.entryId
    && upgraded !== null
    && canonicalizeJson(upgraded) === canonicalizeJson(desired.content);
}

function addCardRegexTransitionIssues(
  source: readonly z.infer<typeof workshopTavernCardRegexStateSchemaV1>[],
  target: readonly z.infer<typeof workshopTavernCardRegexStateSchemaV1>[],
  context: z.RefinementCtx,
  reviewedUpgrades: boolean,
): void {
  addDuplicateCardRegexIdentityIssues(source, context, 'source');
  addDuplicateCardRegexIdentityIssues(target, context, 'target');
  const targetBySourceId = new Map(target.map((state) => (
    [state.sourceId, state] as const
  )));
  if (targetBySourceId.size !== source.length || target.length !== source.length) {
    context.addIssue({
      code: 'custom',
      path: ['target', 'cardRegexes'],
      message: 'Card Regex source and target scopes must be identical',
    });
    return;
  }
  const implementationTransitions: Array<Readonly<{
    source: z.infer<typeof workshopTavernCardRegexStateSchemaV1>;
    target: z.infer<typeof workshopTavernCardRegexStateSchemaV1>;
  }>> = [];
  for (const [index, initial] of source.entries()) {
    const desired = targetBySourceId.get(initial.sourceId);
    if (
      desired === undefined
      || !canonicalJsonEquals(desired.sourceIdentity, initial.sourceIdentity)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['target', 'cardRegexes', index],
        message: 'Card Regex target must preserve its captured identity',
      });
      continue;
    }
    if (initial.componentId === null || desired.componentId === null) {
      if (
        initial.componentId !== null
        || desired.componentId !== null
        || initial.entryId !== desired.entryId
        || !canonicalJsonEquals(initial.content, desired.content)
        || initial.enabled === desired.enabled
      ) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'cardRegexes', index],
          message: 'Ordinary Card Regex transitions may only change enabled',
        });
      }
      continue;
    }
    if (initial.componentId === desired.componentId) {
      if (
        !reviewedUpgrades
        || !isWorkshopTavernCardRegexReviewedUpgradeV1(initial, desired)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'cardRegexes', index, 'componentId'],
          message: reviewedUpgrades
            ? 'Card Regex transition must change component or be a reviewed upgrade'
            : 'Card Regex implementation transition must change component',
        });
      }
      continue;
    }
    implementationTransitions.push({ source: initial, target: desired });
  }
  if (implementationTransitions.length === 0) return;
  const implementation = {
    sourceComponentId: implementationTransitions[0]!.source.componentId!,
    targetComponentId: implementationTransitions[0]!.target.componentId!,
  };
  const sameImplementation = implementationTransitions.every((transition) => (
    transition.source.componentId === implementation.sourceComponentId
    && transition.target.componentId === implementation.targetComponentId
  ));
  const expectedMembers = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;
  const membersAreReviewed = expectedMembers.every((reviewed) => {
    const expectedTargetEntryId = implementation.targetComponentId
      === WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy
      ? reviewed.sourceEntryId
      : reviewed.generatedEntryId;
    return implementationTransitions.some((transition) => (
      transition.source.entryId === reviewed.sourceEntryId
      && transition.target.entryId === expectedTargetEntryId
    ));
  });
  const hasMutation = implementationTransitions.some((transition) => (
    transition.source.entryId !== transition.target.entryId
    || transition.source.enabled !== transition.target.enabled
    || !canonicalJsonEquals(transition.source.content, transition.target.content)
  ));
  if (
    implementationTransitions.length !== expectedMembers.length
    || !sameImplementation
    || !membersAreReviewed
    || !hasMutation
  ) {
    context.addIssue({
      code: 'custom',
      path: ['target', 'cardRegexes'],
      message: 'Card Regex implementation must use one reviewed group',
    });
  }
}

function addPlanPackageIssues(
  packages: readonly Readonly<{
    release: z.infer<typeof workshopTavernPlanReleaseSchemaV1>;
    entries: readonly Readonly<{ entryId: string }>[];
  }>[],
  context: z.RefinementCtx,
  path: 'source' | 'target',
): void {
  const packageIds = new Set<string>();
  const releaseKeys = new Set<string>();
  const entryIds = new Set<string>();
  for (const [packageIndex, pkg] of packages.entries()) {
    const releaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    if (releaseKeys.has(releaseKey)) {
      context.addIssue({
        code: 'custom',
        path: [path, 'packages', packageIndex, 'release'],
        message: 'Plan release identities must be unique',
      });
    }
    releaseKeys.add(releaseKey);
    if (path === 'target' && packageIds.has(pkg.release.packageId)) {
      context.addIssue({
        code: 'custom',
        path: [path, 'packages', packageIndex, 'release', 'packageId'],
        message: 'Target package IDs must be unique',
      });
    }
    packageIds.add(pkg.release.packageId);
    for (const [entryIndex, entry] of pkg.entries.entries()) {
      if (entryIds.has(entry.entryId)) {
        context.addIssue({
          code: 'custom',
          path: [path, 'packages', packageIndex, 'entries', entryIndex, 'entryId'],
          message: 'Plan entry IDs must be unique',
        });
      }
      entryIds.add(entry.entryId);
    }
  }
}

function addSourceSwitchTransitionIssues(
  source: readonly z.infer<typeof workshopTavernSourceSwitchStateSchemaV1>[],
  target: readonly z.infer<typeof workshopTavernSourceSwitchStateSchemaV1>[],
  context: z.RefinementCtx,
  scope: 'primaryWorldbooks' | 'cardScripts' | 'cardRegexes' = 'primaryWorldbooks',
): void {
  const label = scope === 'primaryWorldbooks'
    ? 'Primary Worldbook'
    : scope === 'cardScripts' ? 'Card script' : 'Card Regex';
  const sourceIds = new Set(source.map(({ sourceId }) => sourceId));
  const targetIds = new Set(target.map(({ sourceId }) => sourceId));
  if (
    sourceIds.size !== source.length
    || targetIds.size !== target.length
    || sourceIds.size !== targetIds.size
    || [...sourceIds].some((sourceId) => !targetIds.has(sourceId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['target', scope],
      message: `${label} source and target scopes must be identical`,
    });
    return;
  }
  const sourceById = new Map(source.map((state) => [state.sourceId, state]));
  for (const [index, desired] of target.entries()) {
    if (sourceById.get(desired.sourceId)?.enabled === desired.enabled) {
      context.addIssue({
        code: 'custom',
        path: ['target', scope, index, 'enabled'],
        message: `${label} transitions must change enabled`,
      });
    }
  }
}

const workshopTavernApplySourceSchemaV1 = z.strictObject({
  componentSelection: workshopTavernComponentSelectionStateSchemaV1.nullable(),
  packages: z.array(workshopTavernPlanSourcePackageSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  cardRegexes: z.array(workshopTavernCardRegexStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  primaryWorldbooks: z.array(workshopTavernSourceSwitchStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

const workshopTavernApplyTargetSchemaV1 = z.strictObject({
  componentSelection: workshopTavernComponentSelectionStateSchemaV1.nullable(),
  packages: z.array(workshopTavernPlanTargetPackageSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  cardRegexes: z.array(workshopTavernCardRegexStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  primaryWorldbooks: z.array(workshopTavernSourceSwitchStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

const cardScriptSwitchesSchema = z.array(workshopTavernSourceSwitchStateSchemaV1)
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries).optional();

const workshopTavernApplySourceSchemaV2 = workshopTavernApplySourceSchemaV1.extend({
  cardScripts: cardScriptSwitchesSchema,
  packages: z.array(workshopTavernPlanSourcePackageSchemaV2)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
});

const workshopTavernApplyTargetSchemaV2 = workshopTavernApplyTargetSchemaV1.extend({
  cardScripts: cardScriptSwitchesSchema,
  packages: z.array(workshopTavernPlanTargetPackageSchemaV2)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
});

function evidenceReleaseKey(
  release: z.infer<typeof workshopTavernReleaseIdentitySchemaV1>,
): string {
  return workshopTavernPlanReleaseKeyV1({
    packageId: release.packageId,
    version: release.version,
    artifactSha256: release.artifact.sha256,
    releaseDocumentSha256: release.releaseDocumentSha256,
  });
}

function exceedsArtifactAggregateBudget(
  byteLengths: Iterable<number>,
): boolean {
  let remaining = WORKSHOP_TAVERN_PROTOCOL_LIMITS.artifactAggregateBytes;
  for (const byteLength of byteLengths) {
    if (byteLength > remaining) return true;
    remaining -= byteLength;
  }
  return false;
}

const workshopTavernSourceTargetApplyPlanFieldsV1 = {
  kind: z.literal('source-target'),
  snapshotId: opaqueIdSchema,
  registry: workshopTavernRegistryIdentitySchemaV1,
  evidence: z.array(workshopTavernReleaseIdentitySchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  source: workshopTavernApplySourceSchemaV1,
  target: workshopTavernApplyTargetSchemaV1,
} as const;

type WorkshopTavernSourceTargetApplyPlanShapeV2 = Readonly<{
  evidence: readonly z.infer<typeof workshopTavernReleaseIdentitySchemaV1>[];
  // V1 packages carry no tag; the rules read only release and entries.
  source: Omit<z.infer<typeof workshopTavernApplySourceSchemaV2>, 'packages'> & Readonly<{
    packages: readonly Omit<WorkshopTavernPlanSourcePackageV2, 'contentVersion'>[];
  }>;
  target: Omit<z.infer<typeof workshopTavernApplyTargetSchemaV2>, 'packages'> & Readonly<{
    packages: readonly Omit<WorkshopTavernPlanTargetPackageV2, 'contentVersion'>[];
  }>;
}>;

/** The release, evidence and body rules every source-target plan version shares. */
function addPlanReleaseClosureIssues(
  plan: Readonly<{
    evidence: readonly z.infer<typeof workshopTavernReleaseIdentitySchemaV1>[];
    source: Readonly<{ packages: readonly Omit<WorkshopTavernPlanSourcePackageV2, 'contentVersion'>[] }>;
    target: Readonly<{ packages: readonly Omit<WorkshopTavernPlanTargetPackageV2, 'contentVersion'>[] }>;
  }>,
  context: z.RefinementCtx,
): void {
  if (exceedsArtifactAggregateBudget(
    plan.evidence.map(({ artifact }) => artifact.byteLength),
  )) {
    context.addIssue({
      code: 'custom',
      path: ['evidence'],
      message: 'Plan artifact closure exceeds its aggregate byte budget',
    });
  }
  addPlanPackageIssues(plan.source.packages, context, 'source');
  addPlanPackageIssues(plan.target.packages, context, 'target');
  const sourceReleases = new Map(plan.source.packages.map((pkg) => (
    [workshopTavernPlanReleaseKeyV1(pkg.release), pkg] as const
  )));
  const targetReleases = new Map(plan.target.packages.map((pkg) => (
    [workshopTavernPlanReleaseKeyV1(pkg.release), pkg] as const
  )));
  for (const [key, sourcePackage] of sourceReleases) {
    const targetPackage = targetReleases.get(key);
    if (targetPackage === undefined) continue;
    const targetKinds = new Map(targetPackage.entries.map((entry) => (
      [entry.entryId, entry.kind] as const
    )));
    for (const sourceEntry of sourcePackage.entries) {
      const targetKind = targetKinds.get(sourceEntry.entryId);
      if (targetKind !== undefined && targetKind !== sourceEntry.kind) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'packages'],
          message: 'Shared source and target entries must keep one kind',
        });
      }
    }
  }
  const selectedReleaseKeys = new Set([
    ...sourceReleases.keys(),
    ...targetReleases.keys(),
  ]);
  const releaseIdentityByCoordinate = new Map<string, string>();
  for (const state of [plan.source, plan.target]) {
    for (const pkg of state.packages) {
      const coordinate = workshopTavernReleaseCoordinateKeyV1(
        pkg.release.packageId,
        pkg.release.version,
      );
      const identity = workshopTavernPlanReleaseKeyV1(pkg.release);
      const existing = releaseIdentityByCoordinate.get(coordinate);
      if (existing !== undefined && existing !== identity) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'packages'],
          message: 'One release coordinate must have one exact identity',
        });
      }
      releaseIdentityByCoordinate.set(coordinate, identity);
    }
  }
  if (selectedReleaseKeys.size > WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages) {
    context.addIssue({
      code: 'custom',
      path: ['target', 'packages'],
      message: 'Plan release closure exceeds its aggregate limit',
    });
  }

  const evidenceKeys = new Set<string>();
  for (const [index, release] of plan.evidence.entries()) {
    const key = evidenceReleaseKey(release);
    if (evidenceKeys.has(key) || !selectedReleaseKeys.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['evidence', index],
        message: 'Plan evidence must be unique and selected by source or target',
      });
    }
    evidenceKeys.add(key);
  }

  for (const [packageIndex, pkg] of plan.target.packages.entries()) {
    const sourcePackage = sourceReleases.get(
      workshopTavernPlanReleaseKeyV1(pkg.release),
    );
    for (const [entryIndex, entry] of pkg.entries.entries()) {
      if (entry.body.mode === 'restore-signed') {
        if (!evidenceKeys.has(workshopTavernPlanReleaseKeyV1(pkg.release))) {
          context.addIssue({
            code: 'custom',
            path: ['target', 'packages', packageIndex, 'entries', entryIndex, 'body'],
            message: 'Signed restore requires plan evidence',
          });
        }
        continue;
      }
      const sourceEntry = sourcePackage?.entries.find((candidate) => (
        candidate.entryId === entry.entryId
      ));
      if (sourceEntry?.kind !== entry.kind) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'packages', packageIndex, 'entries', entryIndex, 'body'],
          message: 'Preserve-current requires the exact source entry',
        });
      }
    }
  }
}

/**
 * One set of source-target rules for plans V1 and V2. Only plan V2 admits a
 * reviewed character-pool upgrade that keeps the Workshop implementation.
 */
function addSourceTargetApplyPlanIssues(
  plan: WorkshopTavernSourceTargetApplyPlanShapeV2,
  context: z.RefinementCtx,
  reviewedUpgrades: boolean,
): void {
  addPlanReleaseClosureIssues(plan, context);
  addCardRegexTransitionIssues(
    plan.source.cardRegexes,
    plan.target.cardRegexes,
    context,
    reviewedUpgrades,
  );
  addSourceSwitchTransitionIssues(
    plan.source.primaryWorldbooks,
    plan.target.primaryWorldbooks,
    context,
  );

  addSourceSwitchTransitionIssues(plan.source.cardScripts ?? [], plan.target.cardScripts ?? [], context, 'cardScripts');

  const logicalEntryKeys = new Set<string>();
  for (const state of [plan.source, plan.target]) {
    for (const pkg of state.packages) {
      for (const entry of pkg.entries) {
        logicalEntryKeys.add(`${pkg.release.packageId}\u0000${entry.entryId}`);
      }
    }
    for (const entry of state.cardRegexes) {
      logicalEntryKeys.add(`card-regex\u0000${entry.sourceId}`);
    }
    for (const entry of state.cardScripts ?? []) {
      logicalEntryKeys.add(`card-script\u0000${entry.sourceId}`);
    }
    for (const entry of state.primaryWorldbooks) {
      logicalEntryKeys.add(`primary-worldbook\u0000${entry.sourceId}`);
    }
  }
  if (logicalEntryKeys.size > WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries) {
    context.addIssue({
      code: 'custom',
      path: ['target'],
      message: 'Plan entry closure exceeds its aggregate limit',
    });
  }

}

export const workshopTavernApplyPlanSchemaV1 = z.strictObject(
  workshopTavernSourceTargetApplyPlanFieldsV1,
).superRefine((plan, context) => (
  addSourceTargetApplyPlanIssues(plan, context, false)
));

/**
 * Plan V2 adds tagged package inventories, including scripts, and reviewed
 * in-place character-pool upgrades to shipped V1. Both changes belong to one
 * Production release; the intermediate Preview-only plan has no reader.
 */
export const workshopTavernApplyPlanSchemaV2 = z.strictObject({
  ...workshopTavernSourceTargetApplyPlanFieldsV1,
  source: workshopTavernApplySourceSchemaV2,
  target: workshopTavernApplyTargetSchemaV2,
}).superRefine((plan, context) => (
  addSourceTargetApplyPlanIssues(plan, context, true)
));

/**
 * A `replace` entry a plan package declares: its own entry ID, its kind and
 * the existing entry it patches. The host checks each against the signed
 * ReleaseDocument; the ordered patch itself stays in that signed evidence.
 */
function workshopTavernPlanPatchSchemaAt(version: WorkshopEntryContentVersion) {
  return z.strictObject({
    entryId: boundedIdentifierSchema,
    kind: installableWorkshopEntryKindSchemaAt(version),
    target: workshopTavernReplacementTargetSchemaV1,
  });
}

/** Only a release of a version with operations declares replacements. */
function workshopTavernPlanPatchesSchemaAt(version: WorkshopEntryContentVersion) {
  return z.array(workshopTavernPlanPatchSchemaAt(version))
    .max(workshopEntryContentVersionHasOperations(version) ? WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries : 0);
}

/**
 * Plan V3 packages. `entries` are the physical entries a package adds;
 * `patches` are its replacements, which own no physical entry. A release that
 * only patches other entries is installable with an empty `entries`.
 */
export const workshopTavernPlanSourcePackageSchemaV3 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopTavernPlanSourcePackageSchemaV1.extend({
    contentVersion: z.literal(version),
    entries: z.array(workshopTavernPlanSourceEntrySchemaAt(version))
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
    patches: workshopTavernPlanPatchesSchemaAt(version),
  }),
);

export const workshopTavernPlanTargetPackageSchemaV3 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopTavernPlanTargetPackageSchemaV1.extend({
    contentVersion: z.literal(version),
    entries: z.array(workshopTavernPlanSourceEntrySchemaAt(version).extend({
      body: workshopTavernPlanEntryBodySchemaV1,
    }))
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
    patches: workshopTavernPlanPatchesSchemaAt(version),
  }),
);

/** A built-in Regex switch: the captured identity and the native switch, never a body. */
const workshopTavernCardRegexSwitchSchemaV1 = z.strictObject({
  sourceId: opaqueIdSchema,
  entryId: boundedIdentifierSchema,
  sourceIdentity: z.strictObject({
    id: lowercaseUuidV4Schema,
    scriptName: workshopContentNameSchema.min(1),
  }),
  enabled: z.boolean(),
});

/**
 * One existing entry the plan keeps in step with its providers.
 * `ownerVersion` is the exact owner version the plan installs, whose original
 * the expected content is computed from. `declarations` is the complete final
 * provider set in merge order; empty restores the owner's original. `contentSha256` is the SHA-256 of the canonical expected
 * content, which preview and host each derive from the same verified releases
 * and must agree on before any write. `reconcile` writes only when the
 * expected content changes between source and target, preserving local
 * edits; `restore` also overwrites content that differs from the expected.
 * Either way the target keeps its owner, physical ID, name and live switch.
 */
export const workshopTavernPlanReplacementSchemaV1 = z.strictObject({
  target: workshopTavernReplacementTargetSchemaV1,
  kind: installableEntryKindSchema,
  ownerVersion: boundedIdentifierSchema,
  declarations: z.array(workshopTavernReplacementDeclarationSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  contentSha256: lowercaseSha256Schema,
  write: z.enum(['reconcile', 'restore']),
});

/**
 * The providers the captured Ledger records for one target and the owner
 * version their expected content was computed from. When it differs from the
 * target's, the host recomputes from the new original instead of preserving
 * local edits.
 */
const workshopTavernPlanSourceReplacementSchemaV1 = z.strictObject({
  target: workshopTavernReplacementTargetSchemaV1,
  kind: installableEntryKindSchema,
  ownerVersion: boundedIdentifierSchema,
  declarations: z.array(workshopTavernReplacementDeclarationSchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

const switchScopeSchema = z.array(workshopTavernSourceSwitchStateSchemaV1)
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries);

const workshopTavernApplySourceSchemaV3 = z.strictObject({
  packages: z.array(workshopTavernPlanSourcePackageSchemaV3)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  cardRegexes: z.array(workshopTavernCardRegexSwitchSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  primaryWorldbooks: switchScopeSchema,
  cardScripts: switchScopeSchema,
  replacements: z.array(workshopTavernPlanSourceReplacementSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

const workshopTavernApplyTargetSchemaV3 = z.strictObject({
  packages: z.array(workshopTavernPlanTargetPackageSchemaV3)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  cardRegexes: z.array(workshopTavernCardRegexSwitchSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  primaryWorldbooks: switchScopeSchema,
  cardScripts: switchScopeSchema,
  replacements: z.array(workshopTavernPlanReplacementSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

function replacementTargetKey(target: z.infer<typeof workshopTavernReplacementTargetSchemaV1>): string {
  return `${target.packageId}\u0000${target.entryId}`;
}

/**
 * Each replacement of one plan side names the owner version that side
 * installs: the release version of a target package on that side, and one
 * card core version for every `daoyuan.core` target.
 */
function addReplacementOwnerVersionIssues(
  side: 'source' | 'target',
  packages: readonly Readonly<{ release: Readonly<{ packageId: string; version: string }> }>[],
  replacements: readonly Readonly<{
    target: z.infer<typeof workshopTavernReplacementTargetSchemaV1>;
    ownerVersion: string;
  }>[],
  context: z.RefinementCtx,
): void {
  const ownerVersions = new Map(packages.map(({ release }) => [release.packageId, release.version] as const));
  let coreVersion: string | undefined;
  replacements.forEach((replacement, index) => {
    const { packageId } = replacement.target;
    const expected = packageId === 'daoyuan.core'
      ? coreVersion ??= replacement.ownerVersion
      : ownerVersions.get(packageId);
    // A source target whose owner the source does not list has nothing to compare;
    // the target side lists every package owner (`addPlanReplacementIssues`).
    if (expected !== undefined && expected !== replacement.ownerVersion) {
      context.addIssue({
        code: 'custom',
        path: [side, 'replacements', index, 'ownerVersion'],
        message: 'A replacement names the owner version its plan side installs',
      });
    }
  });
}

/**
 * Replacement rules of a plan V3. Every patch a target package declares takes
 * part in exactly one replacement, and a replacement names only such patches:
 * the provider set is complete, so nothing is silently dropped. A target a
 * package owns must be a physical entry of that package in the target.
 */
function addPlanReplacementIssues(
  plan: Readonly<{
    evidence: readonly z.infer<typeof workshopTavernReleaseIdentitySchemaV1>[];
    source: z.infer<typeof workshopTavernApplySourceSchemaV3>;
    target: z.infer<typeof workshopTavernApplyTargetSchemaV3>;
  }>,
  context: z.RefinementCtx,
): void {
  // The host re-derives each expected content from signed material, so every
  // provider and every package owner of a replacement must be in the evidence.
  const evidenced = new Set(plan.evidence.map(evidenceReleaseKey));
  const hasEvidence = new Map(plan.target.packages.map((pkg) => [
    pkg.release.packageId,
    evidenced.has(workshopTavernPlanReleaseKeyV1(pkg.release)),
  ] as const));
  const sourceTargets = new Set<string>();
  plan.source.replacements.forEach((replacement, index) => {
    const key = replacementTargetKey(replacement.target);
    if (sourceTargets.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['source', 'replacements', index, 'target'],
        message: 'Replacement targets must be unique',
      });
    }
    sourceTargets.add(key);
  });

  const declared = new Map<string, Readonly<{ kind: string; targetKey: string }>>();
  const ownedEntries = new Map<string, string>();
  plan.target.packages.forEach((pkg, packageIndex) => {
    if (pkg.entries.length + pkg.patches.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['target', 'packages', packageIndex],
        message: 'A target package must add or replace at least one entry',
      });
    }
    for (const entry of pkg.entries) {
      ownedEntries.set(`${pkg.release.packageId}\u0000${entry.entryId}`, entry.kind);
    }
    pkg.patches.forEach((patch, patchIndex) => {
      const key = `${pkg.release.packageId}\u0000${pkg.release.version}\u0000${patch.entryId}`;
      if (declared.has(key) || pkg.entries.some(({ entryId }) => entryId === patch.entryId)) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'packages', packageIndex, 'patches', patchIndex, 'entryId'],
          message: 'Plan entry IDs must be unique',
        });
      }
      if (patch.target.packageId === pkg.release.packageId) {
        context.addIssue({
          code: 'custom',
          path: ['target', 'packages', packageIndex, 'patches', patchIndex, 'target'],
          message: 'A replacement cannot target an entry of its own package',
        });
      }
      declared.set(key, { kind: patch.kind, targetKey: replacementTargetKey(patch.target) });
    });
  });

  addReplacementOwnerVersionIssues('source', plan.source.packages, plan.source.replacements, context);
  addReplacementOwnerVersionIssues('target', plan.target.packages, plan.target.replacements, context);

  const targets = new Set<string>();
  const used = new Set<string>();
  plan.target.replacements.forEach((replacement, index) => {
    const path = ['target', 'replacements', index] as const;
    const targetKey = replacementTargetKey(replacement.target);
    if (targets.has(targetKey)) {
      context.addIssue({ code: 'custom', path: [...path, 'target'], message: 'Replacement targets must be unique' });
    }
    targets.add(targetKey);
    const ownedKind = ownedEntries.get(targetKey);
    if (replacement.target.packageId !== 'daoyuan.core' && ownedKind !== replacement.kind) {
      context.addIssue({
        code: 'custom',
        path: [...path, 'target'],
        message: 'A package target must be a physical entry of a target package with the same kind',
      });
    }
    for (const declaration of replacement.declarations) {
      const key = `${declaration.packageId}\u0000${declaration.version}\u0000${declaration.entryId}`;
      const patch = declared.get(key);
      if (
        patch === undefined
        || patch.kind !== replacement.kind
        || patch.targetKey !== targetKey
        || used.has(key)
      ) {
        context.addIssue({
          code: 'custom',
          path: [...path, 'declarations'],
          message: 'A replacement names each patch its target packages declare for it exactly once',
        });
      }
      used.add(key);
    }
    const evidenceOwners = [
      ...replacement.declarations.map(({ packageId }) => packageId),
      ...(replacement.target.packageId === 'daoyuan.core' ? [] : [replacement.target.packageId]),
    ];
    if (evidenceOwners.some((packageId) => hasEvidence.get(packageId) !== true)) {
      context.addIssue({
        code: 'custom',
        path: [...path, 'declarations'],
        message: 'A replacement requires plan evidence for its providers and its package owner',
      });
    }
    if (replacement.declarations.length === 0 && replacement.write === 'reconcile' && !sourceTargets.has(targetKey)) {
      context.addIssue({
        code: 'custom',
        path: [...path, 'declarations'],
        message: 'Restoring an original needs a removed provider or an explicit restore',
      });
    }
  });
  if (used.size !== declared.size) {
    context.addIssue({
      code: 'custom',
      path: ['target', 'replacements'],
      message: 'Every declared patch must take part in a replacement',
    });
  }
}

/** A built-in Regex switch keeps its captured identity and flips its switch. */
function addCardRegexSwitchIssues(
  source: readonly z.infer<typeof workshopTavernCardRegexSwitchSchemaV1>[],
  target: readonly z.infer<typeof workshopTavernCardRegexSwitchSchemaV1>[],
  context: z.RefinementCtx,
): void {
  addSourceSwitchTransitionIssues(source, target, context, 'cardRegexes');
  const sourceById = new Map(source.map((state) => [state.sourceId, state] as const));
  target.forEach((desired, index) => {
    const initial = sourceById.get(desired.sourceId);
    if (
      initial !== undefined
      && (initial.entryId !== desired.entryId || !canonicalJsonEquals(initial.sourceIdentity, desired.sourceIdentity))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['target', 'cardRegexes', index],
        message: 'Card Regex target must preserve its captured identity',
      });
    }
  });
}

/**
 * Plan V3: the card is one core. It carries no component selection and no
 * implementation switch. Built-in entries change only their native switch
 * here; every content change to an existing entry, built-in or package-owned,
 * is a replacement the host re-derives from signed evidence.
 */
export const workshopTavernApplyPlanSchemaV3 = z.strictObject({
  kind: z.literal('source-target'),
  snapshotId: opaqueIdSchema,
  registry: workshopTavernRegistryIdentitySchemaV1,
  evidence: z.array(workshopTavernReleaseIdentitySchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  source: workshopTavernApplySourceSchemaV3,
  target: workshopTavernApplyTargetSchemaV3,
}).superRefine((plan, context) => {
  addPlanReleaseClosureIssues(plan, context);
  addCardRegexSwitchIssues(plan.source.cardRegexes, plan.target.cardRegexes, context);
  addSourceSwitchTransitionIssues(plan.source.primaryWorldbooks, plan.target.primaryWorldbooks, context);
  addSourceSwitchTransitionIssues(plan.source.cardScripts, plan.target.cardScripts, context, 'cardScripts');
  addPlanReplacementIssues(plan, context);

  const logicalEntryKeys = new Set<string>();
  for (const state of [plan.source, plan.target]) {
    for (const pkg of state.packages) {
      for (const entry of [...pkg.entries, ...pkg.patches]) {
        logicalEntryKeys.add(`${pkg.release.packageId}\u0000${entry.entryId}`);
      }
    }
    for (const entry of state.cardRegexes) logicalEntryKeys.add(`card-regex\u0000${entry.sourceId}`);
    for (const entry of state.cardScripts) logicalEntryKeys.add(`card-script\u0000${entry.sourceId}`);
    for (const entry of state.primaryWorldbooks) logicalEntryKeys.add(`primary-worldbook\u0000${entry.sourceId}`);
    for (const { target } of state.replacements) logicalEntryKeys.add(`replacement\u0000${replacementTargetKey(target)}`);
  }
  if (logicalEntryKeys.size > WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries) {
    context.addIssue({
      code: 'custom',
      path: ['target'],
      message: 'Plan entry closure exceeds its aggregate limit',
    });
  }
});

export const workshopTavernArtifactTransferSchemaV1 = z.strictObject({
  release: workshopTavernReleaseIdentitySchemaV1,
  releaseDocumentBytes: transferableBytesSchema,
  artifactBytes: transferableBytesSchema,
});

export const workshopTavernArtifactTransfersSchemaV1 = z.array(
  workshopTavernArtifactTransferSchemaV1,
).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages).superRefine(
  (artifacts, context) => {
    if (exceedsArtifactAggregateBudget(
      artifacts.map(({ artifactBytes }) => artifactBytes.byteLength),
    )) {
      context.addIssue({
        code: 'custom',
        message: 'Artifact transfers exceed their aggregate byte budget',
      });
    }
  },
);

const frameMessageBase = {
  source: z.literal(WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE),
  channelId: safeTokenSchema,
  sessionNonce: safeTokenSchema,
};

const hostMessageBase = {
  source: z.literal(WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE),
  channelId: safeTokenSchema,
  sessionNonce: safeTokenSchema,
};

const workshopTavernFrameOtherMessageSchemasV1 = [
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('handshake'),
    actionId: connectionAttemptIdSchema,
    capabilities: z.strictObject({
      pageOwnedChrome: z.literal(true),
    }),
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('capture-snapshot'),
    actionId: actionIdSchema,
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('apply-prepared'),
    actionId: actionIdSchema,
    previewId: opaqueIdSchema,
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('terminal-ack'),
    actionId: actionIdSchema,
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('cancel'),
    actionId: actionIdSchema,
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('dismiss-modal'),
    actionId: connectionAttemptIdSchema,
  }),
] as const;

const workshopTavernFramePrepareApplyMessageSchemaV1 = z.strictObject({
  ...frameMessageBase,
  type: z.literal('prepare-apply'),
  actionId: actionIdSchema,
  plan: workshopTavernApplyPlanSchemaV1,
  registrySnapshot: workshopTavernRegistrySnapshotTransferSchemaV1,
  artifacts: workshopTavernArtifactTransfersSchemaV1,
});

export const workshopTavernFrameMessageDataSchemaV1 = z.discriminatedUnion(
  'type',
  [
    ...workshopTavernFrameOtherMessageSchemasV1,
    workshopTavernFramePrepareApplyMessageSchemaV1,
  ],
);

/**
 * Installation maintenance commands. A frame sends them only to a host whose
 * ready capabilities announce `installationMaintenance`; an older host fails
 * the connection on an unknown message.
 */
const workshopTavernFrameMaintenanceMessageSchemasV1 = [
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('inspect-installations'),
    actionId: actionIdSchema,
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('prepare-maintenance'),
    actionId: actionIdSchema,
    inspectionId: opaqueIdSchema,
    repairs: workshopTavernMaintenanceRepairsSchemaV1,
  }),
  z.strictObject({
    ...frameMessageBase,
    type: z.literal('apply-maintenance'),
    actionId: actionIdSchema,
    previewId: opaqueIdSchema,
    planHash: lowercaseSha256Schema,
  }),
] as const;

/**
 * Frame V2 prepares a plan V2 and adds the installation maintenance commands,
 * which frame v1 cannot hold, so they always encode as v2.
 */
export const workshopTavernFrameMessageDataSchemaV2 = z.discriminatedUnion(
  'type',
  [
    ...workshopTavernFrameOtherMessageSchemasV1,
    ...workshopTavernFrameMaintenanceMessageSchemasV1,
    workshopTavernFramePrepareApplyMessageSchemaV1.extend({
      plan: workshopTavernApplyPlanSchemaV2,
    }),
  ],
);

/** Frame V3 prepares a plan V3; every other command keeps its frame V2 shape. */
export const workshopTavernFrameMessageDataSchemaV3 = z.discriminatedUnion(
  'type',
  [
    ...workshopTavernFrameOtherMessageSchemasV1,
    ...workshopTavernFrameMaintenanceMessageSchemasV1,
    workshopTavernFramePrepareApplyMessageSchemaV1.extend({
      plan: workshopTavernApplyPlanSchemaV3,
    }),
  ],
);

const workshopTavernFailureCodeSchemaV1 = z.enum([
  'busy',
  'cancelled',
  'host-incompatible',
  'input-invalid',
  'ownership-ambiguous',
  'partial-apply',
  'replay',
  'session-invalid',
  'stale',
  'verification-failed',
  'write-failed',
]);

export const workshopTavernFailureDiagnosticSchemaV1 = z.strictObject({
  stage: z.enum([
    'character-session',
    'ownership-scan',
    'content-projection',
    'action-input',
    'artifact-verification',
    'apply-preflight',
    'apply-write',
    'apply-readback',
    'apply-final-verification',
  ]),
  field: z.enum([
    'character-id',
    'card-name',
    'worldbook-bindings',
    'worldbook-names',
    'worldbook-control-entry',
    'worldbook-entry',
    'worldbook-entry.strategy.keys-secondary.logic',
    'character-regex',
    'character-regex.identity',
    'character-regex.placement',
    'character-regex.find-regex',
    'character-regex.replace-string',
    'character-regex.substitute-mode',
    'character-regex.depth',
    'plan',
    'registry-snapshot',
    'artifacts',
    'snapshot',
    'worldbook',
    'regexes',
  ]).optional(),
  reason: z.enum([
    'size-limit-exceeded',
  ]).optional(),
}).superRefine((diagnostic, context) => {
  if (
    diagnostic.reason === 'size-limit-exceeded'
    && diagnostic.field !== 'character-regex.find-regex'
    && diagnostic.field !== 'character-regex.replace-string'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['reason'],
      message: 'Expected a Regex text field for the size-limit reason',
    });
  }
});

/** Host v6 expands diagnostics; shipped v1-v5 keep their strict vocabulary. */
export const workshopTavernFailureDiagnosticSchemaV2 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV1.shape,
  stage: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV1.shape.stage.options,
    'snapshot-encoding',
    'plan-validation',
    'target-materialization',
  ]),
  reason: z.enum([
    'size-limit-exceeded',
    'schema-invalid',
    'host-capability-unavailable',
    'host-request-failed',
    'host-http-error',
    'host-response-invalid',
    'host-json-invalid',
    'host-operation-timeout',
    'worldbook-binding-missing',
    'worldbook-missing',
    'worldbook-name-duplicate',
    'worldbook-response-invalid',
    'worldbook-entry-invalid',
    'settings-response-invalid',
    'settings-json-invalid',
    'character-binding-record-duplicate',
    'character-bindings-invalid',
    'character-bindings-unsynchronized',
    'character-changed',
    'character-unavailable',
    'character-response-invalid',
    'snapshot-unavailable',
    'target-not-writable',
    'artifact-invalid',
    'CRYPTO_UNAVAILABLE',
    'CRYPTO_ALGORITHM_UNSUPPORTED',
    'CRYPTO_OPERATION_FAILED',
    'unexpected-error',
  ]).optional(),
  providerStatus: z.number().int().min(100).max(599).optional(),
});

/**
 * Host v7 names each concrete target-materialization and final-readback
 * rejection, the readback slot, and the affected package entry when known.
 */
export const workshopTavernFailureDiagnosticSchemaV3 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV2.shape,
  field: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV1.shape.field.unwrap().options,
    'primary-worldbooks',
    'snapshot-blocked',
  ]).optional(),
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV2.shape.reason.unwrap().options,
    'target-worldbook-entry-not-writable',
    'target-bindings-not-writable',
    'regex-id-allocation-exhausted',
    'worldbook-uid-exhausted',
    'source-regex-ledger-mismatch',
    'source-regex-ledger-id-absent',
    'source-worldbook-ledger-mismatch',
    'source-marker-package-unverified',
    'source-marker-regex-mismatch',
    'source-marker-worldbook-mismatch',
    'source-marker-kind-mismatch',
    'source-marker-regex-uncovered',
    'source-marker-worldbook-uncovered',
    'preserved-regex-unavailable',
    'preserved-worldbook-unavailable',
    'preserved-regex-ledger-mismatch',
    'target-regex-id-unavailable',
    'target-regex-id-duplicate',
    'target-regex-local-collision',
    'signed-regex-body-unavailable',
    'signed-worldbook-body-unavailable',
    'readback-mismatch',
    'readback-uncomparable',
    'readback-unreadable',
    'session-closed',
    'session-reloaded',
  ]).optional(),
  packageId: boundedIdentifierSchema.optional(),
  entryId: boundedIdentifierSchema.optional(),
});

/**
 * Host v9 names the current character's Tavern Helper script collection, its
 * materialization rejections and the host-synchronization failures around it,
 * including a character Regex collection that differs from the saved card,
 * and the installation maintenance stage with its inspection and repair
 * rejections.
 */
export const workshopTavernFailureDiagnosticSchemaV4 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV3.shape,
  stage: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV3.shape.stage.options,
    'installation-maintenance',
  ]),
  field: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV3.shape.field.unwrap().options,
    'character-scripts',
    'inspection',
    'repair-selection',
    'repair-target',
  ]).optional(),
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV3.shape.reason.unwrap().options,
    'character-scripts-unsynchronized',
    'character-regexes-unsynchronized',
    'target-scripts-not-writable',
    'script-id-allocation-exhausted',
    'source-script-ledger-mismatch',
    'source-script-uncovered',
    'preserved-script-unavailable',
    'signed-script-body-unavailable',
    'inspection-expired',
    'repair-unsupported',
    'repair-postcondition',
  ]).optional(),
});

/**
 * Host v10 names the owner comparison that refused a write before anything
 * was submitted: a host working copy that differs from the admitted document,
 * a target to create that already exists, or a stored target that changed.
 * `conflict-unclassified` is a refusal from an owner released before it
 * named its comparison.
 */
export const workshopTavernFailureDiagnosticSchemaV5 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV4.shape,
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV4.shape.reason.unwrap().options,
    'conflict-cache-diverged',
    'conflict-target-exists',
    'conflict-target-changed',
    'conflict-unclassified',
  ]).optional(),
});

/**
 * Host v11 names a script write refused because the installed Tavern Helper
 * keys character scripts by display name (before 4.11.0) and another
 * character shares this one's name, so its save could reach the namesake.
 */
export const workshopTavernFailureDiagnosticSchemaV6 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV5.shape,
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV5.shape.reason.unwrap().options,
    'character-scripts-namesake',
  ]).optional(),
});

/**
 * Host v12 names why an in-place replacement blocked a plan before any
 * write: a target the exact selected owner lacks, an original the host
 * cannot obtain from registered card source or verified release content, a
 * patch that fails on its own, valid patches that cannot coexist, an expected
 * content that differs from the one the plan was reviewed with, and a plan of
 * an earlier frame that has no current form.
 */
export const workshopTavernFailureDiagnosticSchemaV7 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV6.shape,
  field: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV6.shape.field.unwrap().options,
    'replacements',
  ]).optional(),
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV6.shape.reason.unwrap().options,
    'replacement-target-unavailable',
    'replacement-original-unavailable',
    'replacement-patch-invalid',
    'replacement-conflict',
    'replacement-content-mismatch',
    'plan-unsupported',
  ]).optional(),
});

/** At most this many apply writes or owned host requests; the rest are counted. */
export const WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT = 16;

/** At most this many representative cache-conflict differences; more set `truncated`. */
export const WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT = 8;

/** Bounded identifier field name for cache-conflict evidence; non-identifier keys are masked as null. */
export const workshopTavernCacheConflictFieldNameSchemaV1 = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u);

const cacheConflictFieldChangeSchemaV1 = z.enum(['cached-only', 'expected-only', 'changed']);

/** One bounded difference from the expected revision, without entry bodies, field values or book names. */
const workshopTavernCacheConflictDifferenceSchemaV1 = z.union([
  z.strictObject({
    scope: z.literal('book'),
    change: z.enum(['uncomparable', 'shape-mismatch']),
  }),
  z.strictObject({
    scope: z.literal('book'),
    change: cacheConflictFieldChangeSchemaV1,
    field: workshopTavernCacheConflictFieldNameSchemaV1.nullable(),
  }),
  z.strictObject({
    scope: z.literal('entry'),
    uid: nonNegativeSafeIntegerSchema.nullable(),
    change: z.enum(['cached-only', 'expected-only', 'shape-mismatch']),
  }),
  z.strictObject({
    scope: z.literal('entry'),
    uid: nonNegativeSafeIntegerSchema.nullable(),
    change: cacheConflictFieldChangeSchemaV1,
    field: workshopTavernCacheConflictFieldNameSchemaV1.nullable(),
  }),
]);

export type WorkshopTavernCacheConflictDifferenceV1 = z.infer<
  typeof workshopTavernCacheConflictDifferenceSchemaV1
>;

/**
 * A section the host held but could not state within its schema. Its facts
 * are omitted, never guessed, and the failure itself is still delivered.
 */
const workshopTavernOmittedFailureEvidenceSchemaV1 = z.strictObject({
  status: z.literal('omitted'),
  reason: z.literal('schema-invalid'),
  issueCount: positiveSafeIntegerSchema,
});

const workshopTavernApplyWriteTargetSchemaV1 = z.enum([
  'character-regexes',
  'primary-worldbook',
  'managed-worldbook',
  'character-binding',
]);

const workshopTavernApplyReadbackSlotSchemaV1 = z.enum([
  'character-id',
  'bindings',
  'managed-worldbook',
  'workshop-regexes',
  'card-regexes',
  'primary-worldbooks',
  'blocked',
]);

/** Host v9 adds the script write and installation maintenance's book deletion. */
const workshopTavernApplyWriteTargetSchemaV2 = z.enum([
  ...workshopTavernApplyWriteTargetSchemaV1.options,
  'character-scripts',
  'worldbook-deletion',
]);

/** Host v9 adds the script slot and the maintenance re-inspection. */
const workshopTavernApplyReadbackSlotSchemaV2 = z.enum([
  ...workshopTavernApplyReadbackSlotSchemaV1.options,
  'workshop-scripts',
  'installations',
]);

function workshopTavernPersistenceEvidenceSchema<Target extends z.ZodType<string>>(
  target: Target,
) {
  return z.union([
    z.strictObject({
      status: z.literal('recorded'),
      confirmedWriteCount: nonNegativeSafeIntegerSchema,
      completion: z.enum([
        'not-submitted',
        'confirmed',
        'partial-confirmed',
        'partial-unknown',
        'unknown',
      ]),
      writes: z.array(z.strictObject({
        target,
        outcome: z.enum(['confirmed', 'not-submitted', 'conflict-not-applied', 'unknown']),
        elapsedMs: nonNegativeSafeIntegerSchema,
      })).max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
      omittedWriteCount: nonNegativeSafeIntegerSchema,
    }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]);
}

function workshopTavernVerificationEvidenceSchema<Slot extends z.ZodType<string>>(
  slot: Slot,
) {
  return z.union([
    z.strictObject({ status: z.literal('not-reached') }),
    z.strictObject({
      status: z.literal('unreadable'),
      /** Null when the final capture itself could not be read. */
      slot: slot.nullable(),
    }),
    z.strictObject({
      status: z.enum(['mismatch', 'uncomparable']),
      slot,
    }),
    z.strictObject({
      status: z.literal('session-invalidated'),
      invalidation: z.enum(['character-changed', 'closed', 'reloaded', 'session-closed']),
    }),
    z.strictObject({ status: z.literal('failed') }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]);
}

/**
 * Host v8 failure evidence: what the Tavern runtime knew when the action
 * failed. Every section is optional because a failure reports only the facts
 * its action reached; an absent section is not an empty one. Values are
 * opaque IDs, counts, timings and fixed vocabularies, never Tavern content.
 */
export const workshopTavernFailureEvidenceSchemaV1 = z.strictObject({
  /** Whether the captured Installation Ledger was read, absent or never obtained. */
  ledger: z.union([
    z.strictObject({
      status: z.literal('read'),
      installationId: lowercaseUuidV4Schema,
      revision: positiveSafeIntegerSchema,
      packageCount: nonNegativeSafeIntegerSchema,
      entryCount: nonNegativeSafeIntegerSchema,
    }),
    z.strictObject({ status: z.literal('no-installation') }),
    z.strictObject({ status: z.literal('not-read') }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]).optional(),
  /**
   * Submitted writes in order. `unknown` failed after submission, so it may
   * or may not have taken effect; `partial-confirmed` means some writes were
   * confirmed and the failed one is known not to have been applied. Over the
   * limit, writes are omitted from the middle so the terminal write stays
   * last; `confirmedWriteCount` counts every confirmed write.
   */
  persistence: workshopTavernPersistenceEvidenceSchema(
    workshopTavernApplyWriteTargetSchemaV1,
  ).optional(),
  /** Final verification after every write returned, with its readback slot. */
  verification: workshopTavernVerificationEvidenceSchema(
    workshopTavernApplyReadbackSlotSchemaV1,
  ).optional(),
  /**
   * The host read that failed, how and when, and the owned bridge requests it
   * was waiting for. `requests` is null when the bridge reported no timing.
   */
  hostRead: z.union([
    z.strictObject({
      status: z.enum(['timed-out', 'settled-with-error']),
      operation: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/u),
      elapsedMs: nonNegativeSafeIntegerSchema,
      deadlineMs: positiveSafeIntegerSchema,
      requests: z.array(z.strictObject({
        endpoint: z.enum(['settings', 'character', 'worldbook']),
        phase: z.enum(['awaiting-response', 'reading-body', 'settled', 'failed']),
        elapsedMs: nonNegativeSafeIntegerSchema,
        responseMs: nonNegativeSafeIntegerSchema.optional(),
      })).max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT).nullable(),
      omittedRequestCount: nonNegativeSafeIntegerSchema,
    }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]).optional(),
});

export type WorkshopTavernFailureEvidenceV1 = z.infer<
  typeof workshopTavernFailureEvidenceSchemaV1
>;

/** Host v9 evidence adds the character script write and readback slot. */
export const workshopTavernFailureEvidenceSchemaV2 = workshopTavernFailureEvidenceSchemaV1.extend({
  persistence: workshopTavernPersistenceEvidenceSchema(
    workshopTavernApplyWriteTargetSchemaV2,
  ).optional(),
  verification: workshopTavernVerificationEvidenceSchema(
    workshopTavernApplyReadbackSlotSchemaV2,
  ).optional(),
});

export type WorkshopTavernFailureEvidenceV2 = z.infer<
  typeof workshopTavernFailureEvidenceSchemaV2
>;

/**
 * Bounded Worldbook cache-conflict evidence: entry counts when both sides hold
 * an `entries` record, plus up to eight representative differences that caused
 * the refusal, never entry bodies or field values.
 */
export const workshopTavernCacheConflictEvidenceSchemaV1 = z.union([
  z.strictObject({
    status: z.literal('recorded'),
    entryCounts: z.strictObject({
      cached: nonNegativeSafeIntegerSchema,
      expected: nonNegativeSafeIntegerSchema,
    }).optional(),
    baseline: z.literal('superseded').optional(),
    differences: z.array(workshopTavernCacheConflictDifferenceSchemaV1)
      .min(1)
      .max(WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT),
    truncated: z.boolean(),
  }),
  workshopTavernOmittedFailureEvidenceSchemaV1,
]);

export type WorkshopTavernCacheConflictEvidenceV1 = z.infer<
  typeof workshopTavernCacheConflictEvidenceSchemaV1
>;

export type WorkshopTavernRecordedCacheConflictEvidenceV1 = Extract<
  WorkshopTavernCacheConflictEvidenceV1,
  { status: 'recorded' }
>;

/** Host v11 evidence adds bounded Worldbook cache-conflict differences. */
export const workshopTavernFailureEvidenceSchemaV3 = workshopTavernFailureEvidenceSchemaV2.extend({
  cacheConflict: workshopTavernCacheConflictEvidenceSchemaV1.optional(),
});

export type WorkshopTavernFailureEvidenceV3 = z.infer<
  typeof workshopTavernFailureEvidenceSchemaV3
>;

/**
 * Validates each evidence section on its own. A section outside its schema is
 * replaced by an `omitted` marker with its issue count, so one bad fact never
 * withholds the others or the failure that carries them.
 */
export function boundWorkshopTavernFailureEvidenceV3(
  input: Readonly<Partial<Record<keyof WorkshopTavernFailureEvidenceV3, unknown>>>,
): WorkshopTavernFailureEvidenceV3 {
  const shape = workshopTavernFailureEvidenceSchemaV3.shape;
  const evidence: Record<string, unknown> = {};
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const value = input[key];
    if (value === undefined) continue;
    const parsed = shape[key].unwrap().safeParse(value);
    evidence[key] = parsed.success
      ? parsed.data
      : { status: 'omitted', reason: 'schema-invalid', issueCount: Math.max(1, parsed.error.issues.length) };
  }
  return workshopTavernFailureEvidenceSchemaV3.parse(evidence);
}

const workshopTavernHostReadyMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('ready'),
  actionId: connectionAttemptIdSchema,
  releaseId: boundedIdentifierSchema,
  generation: positiveSafeIntegerSchema,
  capabilities: z.strictObject({
    captureSnapshot: z.literal(true),
    prepareApply: z.literal(true),
    applyPrepared: z.literal(true),
    transferableArtifacts: z.literal(true),
    transferableSnapshots: z.literal(true),
    pageOwnedChrome: z.literal(true),
  }),
});
const workshopTavernHostTerminalReadyMessageSchema = z.strictObject({
  ...hostMessageBase,
  type: z.literal('terminal-ready'),
  actionId: connectionAttemptIdSchema,
  releaseId: boundedIdentifierSchema,
  generation: positiveSafeIntegerSchema,
  terminalActionId: actionIdSchema,
});
const workshopTavernHostSnapshotMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('snapshot'),
  actionId: actionIdSchema,
  snapshotId: opaqueIdSchema,
  snapshotBytes: transferableSnapshotBytesSchema,
});
const workshopTavernHostPreparedMessageSchema = z.strictObject({
  ...hostMessageBase,
  type: z.literal('prepared'),
  actionId: actionIdSchema,
  snapshotId: opaqueIdSchema,
  previewId: opaqueIdSchema,
  planHash: lowercaseSha256Schema,
});
export const workshopTavernApplyPhaseSchemaV1 = z.enum([
  'preflight',
  'mutating',
  'verifying',
]);

export type WorkshopTavernApplyPhaseV1 = z.infer<
  typeof workshopTavernApplyPhaseSchemaV1
>;

export function isWorkshopTavernApplyPhaseDismissible(
  phase: WorkshopTavernApplyPhaseV1,
): boolean {
  return phase === 'preflight';
}

const workshopTavernHostApplyStateMessageSchema = z.strictObject({
  ...hostMessageBase,
  type: z.literal('apply-state'),
  actionId: actionIdSchema,
  state: workshopTavernApplyPhaseSchemaV1,
});
const workshopTavernHostResultMessageSchema = z.strictObject({
  ...hostMessageBase,
  type: z.literal('result'),
  actionId: actionIdSchema,
  sourceSnapshotId: opaqueIdSchema,
  snapshotId: opaqueIdSchema,
  snapshotBytes: transferableSnapshotBytesSchema,
  partial: z.literal(false),
});
const workshopTavernHostSessionInvalidatedMessageSchema = z.strictObject({
  ...hostMessageBase,
  type: z.literal('session-invalidated'),
  actionId: actionIdSchema,
  reason: z.enum(['character-changed', 'closed', 'reloaded']),
});
const workshopTavernHostModalStateMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('modal-state'),
  actionId: connectionAttemptIdSchema,
  dismissible: z.boolean(),
});
const workshopTavernHostThemeMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('theme'),
  actionId: connectionAttemptIdSchema,
  theme: z.enum(EMBED_THEMES),
});

/** The non-failure messages every version shares after ready. */
const workshopTavernHostCommonMessages = [
  workshopTavernHostTerminalReadyMessageSchema,
  workshopTavernHostSnapshotMessageSchemaV1,
  workshopTavernHostPreparedMessageSchema,
  workshopTavernHostApplyStateMessageSchema,
  workshopTavernHostResultMessageSchema,
  workshopTavernHostSessionInvalidatedMessageSchema,
  workshopTavernHostModalStateMessageSchemaV1,
  workshopTavernHostThemeMessageSchemaV1,
] as const;
const workshopTavernHostNonFailureMessages = [
  workshopTavernHostReadyMessageSchemaV1,
  ...workshopTavernHostCommonMessages,
] as const;
/**
 * Host v9 ready may announce installation maintenance. Absent, as from every
 * v1-v8 host, it means unsupported; v1-v8 ready messages keep their strict
 * shipped capabilities.
 */
const workshopTavernHostReadyMessageSchemaV2 = workshopTavernHostReadyMessageSchemaV1.extend({
  capabilities: workshopTavernHostReadyMessageSchemaV1.shape.capabilities.extend({
    installationMaintenance: z.boolean().optional(),
  }),
});

/** A decoded installation Ledger as maintenance presents it: package identity only. */
const workshopTavernInspectedInstallationSchemaV1 = z.strictObject({
  revision: positiveSafeIntegerSchema,
  packages: z.array(z.strictObject({
    packageId: boundedIdentifierSchema,
    displayName: workshopDymodPackageDisplayNameSchemaV1,
    version: boundedIdentifierSchema,
    installationOwnership: workshopTavernInstallationOwnershipSchemaV1,
  })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
});

export const workshopTavernInstallationRecordSchemaV1 = z.strictObject({
  handle: workshopTavernMaintenanceHandleSchemaV1,
  worldbookName: workshopTavernMaintenanceDisplayNameSchemaV1,
  nameTruncated: z.boolean(),
  status: workshopTavernInstallationStatusSchemaV1,
  reasons: z.array(workshopTavernInstallationReasonSchemaV1)
    .max(workshopTavernInstallationReasonSchemaV1.options.length),
  owner: workshopTavernInstallationOwnerSchemaV1,
  /** Null without exactly one valid Ledger. */
  installation: workshopTavernInspectedInstallationSchemaV1.nullable(),
  /** A failed content or binding check for this Worldbook, in the failure vocabulary. */
  diagnostic: workshopTavernFailureDiagnosticSchemaV4.optional(),
  actions: z.array(workshopTavernInstallationRecordActionSchemaV1)
    .max(workshopTavernInstallationRecordActionSchemaV1.options.length),
}).superRefine((record, context) => {
  for (const [key, values] of [['reasons', record.reasons], ['actions', record.actions]] as const) {
    if (new Set<string>(values).size !== values.length) {
      context.addIssue({ code: 'custom', path: [key], message: 'Expected distinct values' });
    }
  }
});

/**
 * One durable inspection of every Workshop managed Worldbook. Handles are
 * valid only for the inspection that issued them and only in this session.
 */
export const workshopTavernInstallationInspectionSchemaV1 = z.strictObject({
  inspectionId: opaqueIdSchema,
  coverage: z.strictObject({
    /**
     * False when unreadable names or budgets left Workshop books unlisted, or
     * a listed book could not be read and its ownership is unknown.
     */
    worldbooksComplete: z.boolean(),
    omittedWorldbookCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames),
    /** `current-card` when other cards' saved links could not be read. */
    characterLinks: z.enum(['all-cards', 'current-card']),
  }),
  currentCard: z.strictObject({
    displayName: workshopTavernMaintenanceDisplayNameSchemaV1,
    /** The record of the one installation the card owns, if any. */
    managedHandle: workshopTavernMaintenanceHandleSchemaV1.nullable(),
    ownershipBlocked: z.boolean(),
  }),
  records: z.array(workshopTavernInstallationRecordSchemaV1)
    .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  omittedRecordCount: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames),
}).superRefine((inspection, context) => {
  const handles = new Set(inspection.records.map(({ handle }) => handle));
  if (handles.size !== inspection.records.length) {
    context.addIssue({ code: 'custom', path: ['records'], message: 'Expected distinct record handles' });
  }
  const managed = inspection.currentCard.managedHandle;
  if (managed !== null && !handles.has(managed)) {
    context.addIssue({
      code: 'custom',
      path: ['currentCard', 'managedHandle'],
      message: 'Expected the handle of a listed record',
    });
  }
});

const workshopTavernHostInstallationsMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('installations'),
  actionId: actionIdSchema,
  inspection: workshopTavernInstallationInspectionSchemaV1,
});
const workshopTavernHostMaintenancePreparedMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('maintenance-prepared'),
  actionId: actionIdSchema,
  inspectionId: opaqueIdSchema,
  previewId: opaqueIdSchema,
  planHash: lowercaseSha256Schema,
  summary: workshopTavernMaintenanceSummarySchemaV1,
});
/** The mutation terminal of a maintenance apply, carrying its verifying inspection. */
const workshopTavernHostMaintenanceResultMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('maintenance-result'),
  actionId: actionIdSchema,
  previewId: opaqueIdSchema,
  inspection: workshopTavernInstallationInspectionSchemaV1,
});

const workshopTavernHostNonFailureMessagesV2 = [
  workshopTavernHostReadyMessageSchemaV2,
  ...workshopTavernHostCommonMessages,
  workshopTavernHostInstallationsMessageSchemaV1,
  workshopTavernHostMaintenancePreparedMessageSchemaV1,
  workshopTavernHostMaintenanceResultMessageSchemaV1,
] as const;

const workshopTavernHostFailureMessageSchemaV1 = z.strictObject({
  ...hostMessageBase,
  type: z.literal('failure'),
  actionId: actionIdSchema,
  code: workshopTavernFailureCodeSchemaV1,
  partial: z.boolean(),
  diagnostic: workshopTavernFailureDiagnosticSchemaV1.optional(),
});
export const workshopTavernHostMessageDataSchemaV1 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessages,
  workshopTavernHostFailureMessageSchemaV1,
]);
const workshopTavernHostMessageDataSchemaV2 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessages,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV2.optional(),
  }),
]);
export const workshopTavernHostMessageDataSchemaV3 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessages,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV3.optional(),
  }),
]);
/**
 * Host v8 adds failure evidence. Null means it is unavailable: a v1-v7 host
 * could not send it. A v8 host always sends an object, empty when its failure
 * reached none of the evidence sections.
 */
export const workshopTavernHostMessageDataSchemaV4 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessages,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV3.optional(),
    evidence: workshopTavernFailureEvidenceSchemaV1.nullable(),
  }),
]);

/**
 * Host v9 adds the script failure vocabulary and evidence and installation
 * maintenance; v8 decodes unchanged.
 */
export const workshopTavernHostMessageDataSchemaV5 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessagesV2,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV4.optional(),
    evidence: workshopTavernFailureEvidenceSchemaV2.nullable(),
  }),
]);

/** Host v10 adds the write-conflict reasons; v9 decodes unchanged. */
export const workshopTavernHostMessageDataSchemaV6 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessagesV2,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV5.optional(),
    evidence: workshopTavernFailureEvidenceSchemaV2.nullable(),
  }),
]);

/** Host v11 adds the script namesake reason and cache-conflict differences; v9 and v10 decode unchanged. */
export const workshopTavernHostMessageDataSchemaV7 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessagesV2,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV6.optional(),
    evidence: workshopTavernFailureEvidenceSchemaV3.nullable(),
  }),
]);

export const workshopTavernHostMessageDataSchemaV8 = z.discriminatedUnion('type', [
  ...workshopTavernHostNonFailureMessagesV2,
  workshopTavernHostFailureMessageSchemaV1.extend({
    diagnostic: workshopTavernFailureDiagnosticSchemaV7.optional(),
    evidence: workshopTavernFailureEvidenceSchemaV3.nullable(),
  }),
]);

const workshopTavernFrameMessageEnvelopeSchemaV1 = createEnvelopeSchema(
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
  workshopTavernFrameMessageDataSchemaV1,
);
const workshopTavernFrameMessageEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  workshopTavernFrameMessageDataSchemaV2,
);
const workshopTavernFrameMessageEnvelopeSchemaV3 = createEnvelopeSchema(
  WORKSHOP_TAVERN_FRAME_MESSAGE_SCHEMA_VERSION,
  workshopTavernFrameMessageDataSchemaV3,
);

/**
 * A plan of an earlier frame asks for something the single core does not
 * have: switching the character-pool implementation or upgrading its
 * generated bodies. The page that built it must reload.
 */
export class WorkshopTavernUnsupportedPlanError extends TypeError {
  override readonly name = 'WorkshopTavernUnsupportedPlanError';
}

/**
 * Reads a plan V2 as the plan V3 that means the same. A captured component
 * selection is dropped unread: it is neither a precondition nor a write, so
 * it never turns an entry on or off. An ordinary Card Regex switch keeps its
 * meaning. A plan that changes a Card Regex body or implementation has no V3
 * form, because only the character-pool DLC patches those Regex now.
 */
function migrateWorkshopTavernApplyPlanV2(plan: WorkshopTavernApplyPlanV2): WorkshopTavernApplyPlanV3 {
  const sourceRegexes = new Map(plan.source.cardRegexes.map((state) => [state.sourceId, state] as const));
  const cardRegexSwitch = (state: WorkshopTavernApplyPlanV2['source']['cardRegexes'][number]) => {
    const initial = sourceRegexes.get(state.sourceId);
    if (
      initial === undefined
      || initial.componentId !== state.componentId
      || initial.entryId !== state.entryId
      || !canonicalJsonEquals(initial.content, state.content)
    ) {
      throw new WorkshopTavernUnsupportedPlanError(
        'This plan changes a Card Regex body, which only the character-pool DLC does now',
      );
    }
    return {
      sourceId: state.sourceId,
      entryId: state.entryId,
      sourceIdentity: state.sourceIdentity,
      enabled: state.enabled,
    };
  };
  return {
    kind: plan.kind,
    snapshotId: plan.snapshotId,
    registry: plan.registry,
    evidence: plan.evidence,
    source: {
      packages: plan.source.packages.map((pkg) => ({ ...pkg, patches: [] })),
      cardRegexes: plan.source.cardRegexes.map(cardRegexSwitch),
      primaryWorldbooks: plan.source.primaryWorldbooks,
      cardScripts: plan.source.cardScripts ?? [],
      replacements: [],
    },
    target: {
      packages: plan.target.packages.map((pkg) => ({ ...pkg, patches: [] })),
      cardRegexes: plan.target.cardRegexes.map(cardRegexSwitch),
      primaryWorldbooks: plan.target.primaryWorldbooks,
      cardScripts: plan.target.cardScripts ?? [],
      replacements: [],
    },
  };
}

function migrateWorkshopTavernFrameMessageV2(message: WorkshopTavernFrameMessageV2): WorkshopTavernFrameMessageV3 {
  return message.type === 'prepare-apply'
    ? { ...message, plan: migrateWorkshopTavernApplyPlanV2(message.plan) }
    : message;
}

/** Frame v1 plan packages imply entry-content 1. */
function migrateWorkshopTavernFrameMessageV1(message: WorkshopTavernFrameMessageV1): WorkshopTavernFrameMessageV2 {
  if (message.type !== 'prepare-apply') return message;
  const { plan } = message;
  return {
    ...message,
    plan: {
      ...plan,
      source: {
        ...plan.source,
        packages: plan.source.packages.map((pkg) => ({ ...pkg, contentVersion: 1 as const })),
      },
      target: {
        ...plan.target,
        packages: plan.target.packages.map((pkg) => ({ ...pkg, contentVersion: 1 as const })),
      },
    },
  };
}

/**
 * A message other than `prepare-apply` has the same data in every frame
 * version that holds it, so an earlier Scripts host keeps answering captures,
 * cancellations and maintenance. A plan V3 has no earlier form: an earlier
 * frame rejects it, and the codec writes v3.
 */
function lowerWorkshopTavernFrameMessageV3(message: WorkshopTavernFrameMessageV3): unknown {
  return message;
}

/**
 * Scripts reads frame Envelope v1–v3. A v1 plan's packages read as
 * entry-content 1, and a v1 or v2 plan reads as the plan V3 that means the
 * same; one that switches or upgrades the character-pool implementation has
 * none and fails to decode, so the page reloads. Workshop writes the lowest
 * version that represents a message exactly: v1 or v2 for everything but a
 * plan, which is always v3. A host released before v3 rejects that plan at the
 * message port before preparing it, and the page reports an incompatible
 * controller; reloading Tavern loads current Scripts.
 */
export const workshopTavernFrameMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_FRAME_MESSAGE_SCHEMA_VERSION,
  dataSchema: workshopTavernFrameMessageDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workshopTavernFrameMessageEnvelopeSchemaV1,
    workshopTavernFrameMessageEnvelopeSchemaV2,
    workshopTavernFrameMessageEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => migrateWorkshopTavernFrameMessageV2(
    persisted.schemaVersion === 2 ? persisted.data : migrateWorkshopTavernFrameMessageV1(persisted.data),
  ),
  downlevel: [{
    schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
    envelopeSchema: workshopTavernFrameMessageEnvelopeSchemaV1,
    lower: lowerWorkshopTavernFrameMessageV3,
  }, {
    schemaVersion: 2,
    envelopeSchema: workshopTavernFrameMessageEnvelopeSchemaV2,
    lower: lowerWorkshopTavernFrameMessageV3,
  }],
});

const workshopTavernHostMessageEnvelopeSchemaV1 = createEnvelopeSchema(
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
  workshopTavernHostMessageDataSchemaV1,
);
const workshopTavernHostMessageEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  workshopTavernHostMessageDataSchemaV1,
);
const workshopTavernHostMessageEnvelopeSchemaV3 = createEnvelopeSchema(
  3,
  workshopTavernHostMessageDataSchemaV1,
);

const workshopTavernHostMessageEnvelopeSchemaV4 = createEnvelopeSchema(
  4,
  workshopTavernHostMessageDataSchemaV1,
);
const workshopTavernHostMessageEnvelopeSchemaV5 = createEnvelopeSchema(
  5,
  workshopTavernHostMessageDataSchemaV1,
);

const workshopTavernHostMessageEnvelopeSchemaV6 = createEnvelopeSchema(
  6,
  workshopTavernHostMessageDataSchemaV2,
);

const workshopTavernHostMessageEnvelopeSchemaV7 = createEnvelopeSchema(
  7,
  workshopTavernHostMessageDataSchemaV3,
);

const workshopTavernHostMessageEnvelopeSchemaV8 = createEnvelopeSchema(
  8,
  workshopTavernHostMessageDataSchemaV4,
);

const workshopTavernHostMessageEnvelopeSchemaV9 = createEnvelopeSchema(
  9,
  workshopTavernHostMessageDataSchemaV5,
);

const workshopTavernHostMessageEnvelopeSchemaV10 = createEnvelopeSchema(
  10,
  workshopTavernHostMessageDataSchemaV6,
);

const workshopTavernHostMessageEnvelopeSchemaV11 = createEnvelopeSchema(
  11,
  workshopTavernHostMessageDataSchemaV7,
);
const workshopTavernHostMessageEnvelopeSchemaV12 = createEnvelopeSchema(
  WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  workshopTavernHostMessageDataSchemaV8,
);

/**
 * Scripts writes the lowest version that represents a message exactly: v9,
 * which every Workshop page since installation maintenance reads, for all
 * but a failure that names its write conflict, which needs v10, a script
 * namesake or cache-conflict differences, which need v11, or a failure that
 * names an in-place replacement, which only v12 can hold. A page that reads
 * only an earlier version fails the connection on that one terminal.
 */
export const workshopTavernHostMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  dataSchema: workshopTavernHostMessageDataSchemaV8,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workshopTavernHostMessageEnvelopeSchemaV1,
    workshopTavernHostMessageEnvelopeSchemaV2,
    workshopTavernHostMessageEnvelopeSchemaV3,
    workshopTavernHostMessageEnvelopeSchemaV4,
    workshopTavernHostMessageEnvelopeSchemaV5,
    workshopTavernHostMessageEnvelopeSchemaV6,
    workshopTavernHostMessageEnvelopeSchemaV7,
    workshopTavernHostMessageEnvelopeSchemaV8,
    workshopTavernHostMessageEnvelopeSchemaV9,
    workshopTavernHostMessageEnvelopeSchemaV10,
    workshopTavernHostMessageEnvelopeSchemaV11,
    workshopTavernHostMessageEnvelopeSchemaV12,
  ]),
  // A v1-v7 host could not send failure evidence: unavailable, never empty.
  // V8-v11 vocabulary and evidence are subsets of v12's.
  migrate: (persisted): WorkshopTavernHostMessage => {
    if (
      persisted.schemaVersion === 8 || persisted.schemaVersion === 9 || persisted.schemaVersion === 10
      || persisted.schemaVersion === 11
    ) return persisted.data;
    const data = persisted.data;
    return data.type === 'failure' ? { ...data, evidence: null } : data;
  },
  downlevel: [{
    schemaVersion: 9,
    envelopeSchema: workshopTavernHostMessageEnvelopeSchemaV9,
    lower: (message: WorkshopTavernHostMessage) => message,
  }, {
    schemaVersion: 10,
    envelopeSchema: workshopTavernHostMessageEnvelopeSchemaV10,
    lower: (message: WorkshopTavernHostMessage) => message,
  }, {
    schemaVersion: 11,
    envelopeSchema: workshopTavernHostMessageEnvelopeSchemaV11,
    lower: (message: WorkshopTavernHostMessage) => message,
  }],
});

export type WorkshopTavernRegistryIdentityV1 = z.infer<
  typeof workshopTavernRegistryIdentitySchemaV1
>;
export type WorkshopTavernRegistrySnapshotTransferV1 = z.infer<
  typeof workshopTavernRegistrySnapshotTransferSchemaV1
>;
export type WorkshopTavernCapturedComponentSelectionV1 = z.infer<
  typeof workshopTavernCapturedComponentSelectionSchemaV1
>;
export type WorkshopTavernArtifactIdentityV1 = z.infer<
  typeof workshopTavernArtifactIdentitySchemaV1
>;
export type WorkshopTavernReleaseIdentityV1 = z.infer<
  typeof workshopTavernReleaseIdentitySchemaV1
>;
export type WorkshopTavernWorldbookEntryV1 = z.infer<
  typeof workshopTavernWorldbookEntrySchemaV1
>;
export type WorkshopTavernWorldbookEntryV2 = z.infer<
  typeof workshopTavernWorldbookEntrySchemaV2
>;
export type WorkshopTavernObservedWorldbookEntryV1 = z.infer<
  typeof workshopTavernObservedWorldbookEntrySchemaV1
>;
export type WorkshopTavernObservedWorldbookEntryV2 = z.infer<
  typeof workshopTavernObservedWorldbookEntrySchemaV2
>;
export type WorkshopTavernRegexV1 = z.infer<
  typeof workshopTavernRegexSchemaV1
>;
export type WorkshopTavernRegexV2 = z.infer<
  typeof workshopTavernRegexSchemaV2
>;
export type WorkshopTavernObservedRegexV1 = z.infer<
  typeof workshopTavernObservedRegexSchemaV1
>;
export type WorkshopTavernRegexExecutionV1 = z.infer<
  typeof workshopTavernRegexExecutionSchemaV1
>;
export type WorkshopTavernInstallationSummaryV1 = z.infer<
  typeof workshopTavernInstallationSummarySchemaV1
>;
export type WorkshopTavernCapturedInstallationSummaryV1 = z.infer<
  typeof workshopTavernCapturedInstallationSummarySchemaV1
>;
export type WorkshopTavernInstallationSummaryV2 = z.infer<
  typeof workshopTavernInstallationSummarySchemaV2
>;
export type WorkshopTavernCapturedInstallationSummaryV2 = z.infer<
  typeof workshopTavernCapturedInstallationSummarySchemaV2
>;
export type WorkshopTavernSnapshotScriptV1 = z.infer<
  typeof workshopTavernSnapshotScriptSchemaV1
>;
export type WorkshopTavernSnapshotV1 = z.infer<
  typeof workshopTavernSnapshotSchemaV1
>;
export type WorkshopTavernSnapshotV2 = z.infer<
  typeof workshopTavernSnapshotSchemaV2
>;
export type WorkshopTavernPlanReleaseV1 = z.infer<
  typeof workshopTavernPlanReleaseSchemaV1
>;
export type WorkshopTavernPlanSourcePackageV1 = z.infer<
  typeof workshopTavernPlanSourcePackageSchemaV1
>;
export type WorkshopTavernPlanTargetPackageV1 = z.infer<
  typeof workshopTavernPlanTargetPackageSchemaV1
>;
export type WorkshopTavernPlanSourcePackageV2 = z.infer<
  typeof workshopTavernPlanSourcePackageSchemaV2
>;
export type WorkshopTavernPlanTargetPackageV2 = z.infer<
  typeof workshopTavernPlanTargetPackageSchemaV2
>;
export type WorkshopTavernCardRegexStateV1 = z.infer<
  typeof workshopTavernCardRegexStateSchemaV1
>;
export type WorkshopTavernSourceTargetApplyPlanV1 = z.infer<
  typeof workshopTavernApplyPlanSchemaV1
>;
export type WorkshopTavernApplyPlanV1 = WorkshopTavernSourceTargetApplyPlanV1;
export type WorkshopTavernApplyPlanV2 = z.infer<
  typeof workshopTavernApplyPlanSchemaV2
>;
export type WorkshopTavernApplyPlanV3 = z.infer<
  typeof workshopTavernApplyPlanSchemaV3
>;
/** The current source-target apply plan. */
export type WorkshopTavernApplyPlan = WorkshopTavernApplyPlanV3;
export type WorkshopTavernPlanSourcePackageV3 = z.infer<typeof workshopTavernPlanSourcePackageSchemaV3>;
export type WorkshopTavernPlanTargetPackageV3 = z.infer<typeof workshopTavernPlanTargetPackageSchemaV3>;
export type WorkshopTavernPlanReplacementV1 = z.infer<typeof workshopTavernPlanReplacementSchemaV1>;
export type WorkshopTavernReplacementRecordV1 = z.infer<typeof workshopTavernReplacementRecordSchemaV1>;
export type WorkshopTavernReplacementTargetV1 = z.infer<typeof workshopTavernReplacementTargetSchemaV1>;
export type WorkshopTavernReplacementDeclarationV1 = z.infer<typeof workshopTavernReplacementDeclarationSchemaV1>;
export type WorkshopTavernInstallationSummaryV4 = z.infer<typeof workshopTavernInstallationSummarySchemaV4>;
export type WorkshopTavernCapturedInstallationSummaryV3 = z.infer<
  typeof workshopTavernCapturedInstallationSummarySchemaV3
>;
export type WorkshopTavernArtifactTransferV1 = z.infer<
  typeof workshopTavernArtifactTransferSchemaV1
>;
export type WorkshopTavernFrameMessageV1 = z.infer<
  typeof workshopTavernFrameMessageDataSchemaV1
>;
export type WorkshopTavernFrameMessageV2 = z.infer<
  typeof workshopTavernFrameMessageDataSchemaV2
>;
export type WorkshopTavernFrameMessageV3 = z.infer<
  typeof workshopTavernFrameMessageDataSchemaV3
>;
export type WorkshopTavernFrameMessage = WorkshopTavernFrameMessageV3;
export type WorkshopTavernFailureDiagnostic = z.infer<
  typeof workshopTavernFailureDiagnosticSchemaV7
>;
export type WorkshopTavernHostMessage = z.infer<
  typeof workshopTavernHostMessageDataSchemaV8
>;
export type WorkshopTavernInstallationRecordV1 = z.infer<
  typeof workshopTavernInstallationRecordSchemaV1
>;
export type WorkshopTavernInstallationInspectionV1 = z.infer<
  typeof workshopTavernInstallationInspectionSchemaV1
>;
