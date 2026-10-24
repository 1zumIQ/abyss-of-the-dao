import { WORKSHOP_TAVERN_READ_LIMITS } from './read-limits';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { imageSchemaV2 } from '@daoyuan/catalog/images';
import { EMBED_THEMES } from '../embed-theme';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '../workshop-character-regex-contract';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '../workshop-dymod/media-types';
import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
} from '../workshop-dymod/identity-contracts';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '../workshop-registry-authority';

export { WORKSHOP_TAVERN_READ_LIMITS } from './read-limits';
export { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '../workshop-character-regex-contract';

// This published v1 protocol is a compatibility boundary shared by the
// independently deployed Workshop and Scripts applications.
export const WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION = 1 as const;
const WORKSHOP_TAVERN_FRAME_MESSAGE_SCHEMA_VERSION =
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION;
export const WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION = 8 as const;
export const WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION = 5 as const;
/**
 * Historical environment metadata retained for existing consumers. Current
 * admission checks the owner bridge capabilities, not this version range.
 */
export const WORKSHOP_TAVERN_SUPPORTED_SILLY_TAVERN_VERSION_RANGE =
  '>=1.17.0' as const;
export const WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-frame' as const;
export const WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-host' as const;

/**
 * One installation's release and entry closure, shared by the Tavern host and
 * the Workshop browser preview. `packages` bounds the installed set, an apply
 * plan's source/target, the selected components, and the plan evidence alike;
 * `entries` bounds one plan's logical entry closure. The preview derives its
 * client profile from these two values instead of carrying its own numbers, so
 * a previewable closure is always appliable. Raising either only widens what a
 * reader admits.
 */
export const WORKSHOP_TAVERN_PROTOCOL_LIMITS = Object.freeze({
  artifactAggregateBytes: 128 * 1_024 * 1_024,
  registryDescriptorBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registryIndexBytes: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  diagnostics: 256,
  entries: 10_240,
  identifier: 256,
  packages: 768,
  snapshotBytes: 16 * 1_024 * 1_024,
  text: 1_024 * 1_024,
} as const);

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

// Portless discovery is independent of the shipped business-message lineages.
// Older hosts ignore it and continue sending unsolicited ready offers.
export const workshopTavernConnectionRequestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    source: z.literal(WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE),
    type: z.literal('request-connection'),
  }),
});

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  'Expected a lowercase UUIDv4',
);
const lowercaseSha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const boundedIdentifierSchema = z.string()
  .min(1)
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier)
  .refine(
    (value) => value === value.trim() && !/[\p{Cc}\p{Cs}]/u.test(value),
    'Expected a trimmed identifier without control characters',
  );
const cardComponentIdSchema = boundedIdentifierSchema.regex(
  /^daoyuan\.[^\s:]+$/u,
);
const sourceContentHashSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const boundedTextSchema = z.string()
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.text);
const observedTextSchema = z.string()
  .max(WORKSHOP_TAVERN_READ_LIMITS.text);
const observedKeywordsSchema = z.array(z.string().max(WORKSHOP_TAVERN_READ_LIMITS.keyword))
  .max(WORKSHOP_TAVERN_READ_LIMITS.keywords);
const positiveSafeIntegerSchema = z.number().int().positive().safe();
const nonNegativeSafeIntegerSchema = z.number().int().nonnegative().safe();
const nullablePositiveSafeIntegerSchema = positiveSafeIntegerSchema.nullable();
const finiteSafeNumberSchema = z.number().finite()
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);
const positiveFiniteSafeNumberSchema = finiteSafeNumberSchema.positive();
const nullablePositiveFiniteSafeNumberSchema =
  positiveFiniteSafeNumberSchema.nullable();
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

const workshopManagedEntryMarkerSchemaV1 = z.strictObject({
  title: z.string().min(1).max(256).refine(
    (value) => !value.includes('[') && !value.includes(']'),
  ),
  packageType: z.enum(['dlc', 'mod']),
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifactSha256Prefix: z.string().regex(/^[0-9a-f]{16}$/u),
  entryId: boundedIdentifierSchema,
}).superRefine((marker, context) => {
  if (!marker.packageId.startsWith(`${marker.packageType}:`)) {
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

const worldbookKeywordSchema = z.string().max(4_096);
const worldbookKeywordsSchema = z.array(worldbookKeywordSchema).max(256);
const workshopTavernWorldbookTriggersSchema = z.array(z.enum([
  'normal',
  'continue',
  'impersonate',
  'swipe',
  'regenerate',
  'quiet',
])).max(6).refine((values) => new Set(values).size === values.length);

export const workshopTavernWorldbookEntrySchemaV1 = z.strictObject({
  uid: nonNegativeSafeIntegerSchema,
  name: z.string().max(1_024),
  enabled: z.boolean(),
  strategy: z.strictObject({
    type: z.enum(['constant', 'selective', 'vectorized']),
    keys: worldbookKeywordsSchema,
    keysSecondary: z.strictObject({
      logic: z.enum(['and_any', 'and_all', 'not_all', 'not_any']),
      keys: worldbookKeywordsSchema,
    }),
    scanDepth: z.union([
      z.literal('same_as_global'),
      nonNegativeSafeIntegerSchema,
    ]),
  }),
  position: z.strictObject({
    type: z.enum([
      'before_character_definition',
      'after_character_definition',
      'before_example_messages',
      'after_example_messages',
      'before_author_note',
      'after_author_note',
      'at_depth',
      'outlet',
    ]),
    role: z.enum(['system', 'assistant', 'user']),
    depth: nonNegativeSafeIntegerSchema,
    order: z.number().int().safe(),
  }),
  content: boundedTextSchema,
  probability: z.number().int().min(0).max(100),
  recursion: z.strictObject({
    preventIncoming: z.boolean(),
    preventOutgoing: z.boolean(),
    delayUntil: nullablePositiveSafeIntegerSchema,
  }),
  effect: z.strictObject({
    sticky: nullablePositiveSafeIntegerSchema,
    cooldown: nullablePositiveSafeIntegerSchema,
    delay: nullablePositiveSafeIntegerSchema,
  }),
});

/**
 * Current normalized Worldbook contract. V1 is a shipped compatibility
 * baseline and intentionally remains unchanged; V2 adds behavior that the
 * JS-Slash-Runner writer already persists even though its public TypeScript
 * WorldbookEntry contract does not declare these fields.
 */
export const workshopTavernWorldbookEntrySchemaV2 =
  workshopTavernWorldbookEntrySchemaV1.extend({
    outletName: boundedTextSchema,
    group: boundedTextSchema,
    groupOverride: z.boolean(),
    groupWeight: positiveSafeIntegerSchema,
    useGroupScoring: z.union([
      z.literal('same_as_global'),
      z.boolean(),
    ]),
    matchWholeWords: z.boolean().nullable(),
    caseSensitive: z.boolean().nullable(),
    automationId: boundedTextSchema,
    matchPersonaDescription: z.boolean(),
    matchCharacterDescription: z.boolean(),
    matchCharacterPersonality: z.boolean(),
    matchCharacterDepthPrompt: z.boolean(),
    matchScenario: z.boolean(),
    matchCreatorNotes: z.boolean(),
    triggers: workshopTavernWorldbookTriggersSchema,
    ignoreBudget: z.boolean(),
  });

/**
 * Bounded read model for values already accepted by the Tavern runtime. The
 * current read capacity also accepts historical observations without changing
 * their values or the strict package/write contracts above.
 */
export const workshopTavernObservedWorldbookEntrySchemaV1 =
  workshopTavernWorldbookEntrySchemaV1.extend({
    content: observedTextSchema,
    strategy: workshopTavernWorldbookEntrySchemaV1.shape.strategy.extend({
      keys: observedKeywordsSchema,
      keysSecondary: workshopTavernWorldbookEntrySchemaV1.shape.strategy.shape.keysSecondary.extend({
        keys: observedKeywordsSchema,
      }),
      scanDepth: z.union([
        z.literal('same_as_global'),
        finiteSafeNumberSchema,
      ]),
    }),
    position: workshopTavernWorldbookEntrySchemaV1.shape.position.extend({
      depth: finiteSafeNumberSchema,
      order: finiteSafeNumberSchema,
    }),
    probability: finiteSafeNumberSchema,
    recursion: workshopTavernWorldbookEntrySchemaV1.shape.recursion.extend({
      delayUntil: nullablePositiveFiniteSafeNumberSchema,
    }),
    effect: workshopTavernWorldbookEntrySchemaV1.shape.effect.extend({
      sticky: nullablePositiveFiniteSafeNumberSchema,
      cooldown: nullablePositiveFiniteSafeNumberSchema,
      delay: nullablePositiveFiniteSafeNumberSchema,
    }),
  });

export const workshopTavernObservedWorldbookEntrySchemaV2 =
  workshopTavernObservedWorldbookEntrySchemaV1.extend({
    outletName: observedTextSchema,
    group: observedTextSchema,
    groupOverride: z.boolean(),
    groupWeight: finiteSafeNumberSchema,
    useGroupScoring: z.union([
      z.literal('same_as_global'),
      z.boolean(),
    ]),
    matchWholeWords: z.boolean().nullable(),
    caseSensitive: z.boolean().nullable(),
    automationId: observedTextSchema,
    matchPersonaDescription: z.boolean(),
    matchCharacterDescription: z.boolean(),
    matchCharacterPersonality: z.boolean(),
    matchCharacterDepthPrompt: z.boolean(),
    matchScenario: z.boolean(),
    matchCreatorNotes: z.boolean(),
    triggers: workshopTavernWorldbookTriggersSchema,
    ignoreBudget: z.boolean(),
  });

function migrateWorkshopTavernObservedWorldbookEntryV1(
  input: z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV1>,
): z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV2> {
  const entry = workshopTavernObservedWorldbookEntrySchemaV1.parse(input);
  return workshopTavernObservedWorldbookEntrySchemaV2.parse({
    ...entry,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    // The shipped V1 writer omitted this hidden field, so JS-Slash-Runner
    // persisted its actual null/default value rather than an explicit false.
    useGroupScoring: 'same_as_global',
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
}

export const workshopTavernRegexSchemaV1 = z.strictObject({
  id: lowercaseUuidV4Schema,
  scriptName: z.string().max(1_024),
  enabled: z.boolean(),
  findRegex: boundedTextSchema,
  replaceString: boundedTextSchema,
  trimStrings: z.array(z.string().max(4_096)).max(256),
  source: z.strictObject({
    userInput: z.boolean(),
    aiOutput: z.boolean(),
    slashCommand: z.boolean(),
    worldInfo: z.boolean(),
    reasoning: z.boolean(),
  }),
  destination: z.strictObject({
    display: z.boolean(),
    prompt: z.boolean(),
  }),
  runOnEdit: z.boolean(),
  minDepth: z.number().int().safe().nullable(),
  maxDepth: z.number().int().safe().nullable(),
});

/** Current Regex write contract; the shipped V1 shape remains unchanged. */
export const workshopTavernRegexSchemaV2 =
  workshopTavernRegexSchemaV1.extend({
    substituteRegex: z.number().int().min(0).max(2),
  });

/**
 * Character snapshots observe host-compatible identities and numeric behavior.
 * NaN is intentionally rejected here and normalized at the SillyTavern owner.
 */
export const workshopTavernObservedRegexSchemaV1 =
  workshopTavernRegexSchemaV1.extend({
    id: boundedIdentifierSchema,
    findRegex: observedTextSchema,
    replaceString: observedTextSchema,
    trimStrings: observedKeywordsSchema,
    substituteRegex: z.number().int().min(0).max(2).default(0),
    minDepth: finiteSafeNumberSchema.nullable(),
    maxDepth: finiteSafeNumberSchema.nullable(),
  });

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
    : migrateWorkshopTavernObservedWorldbookEntryV1(input);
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
  if (parsed.kind === 'regex') {
    return createWorkshopTavernObservableEntryV1(parsed);
  }
  return createWorkshopTavernObservableEntryV1({
    kind: 'worldbook',
    content: {
      strategy: parsed.content.strategy,
      position: parsed.content.position,
      content: parsed.content.content,
      probability: parsed.content.probability,
      recursion: parsed.content.recursion,
      effect: parsed.content.effect,
    },
  });
}

export function workshopTavernObservableHashPayloadV1(
  entry: WorkshopTavernObservableEntryV1,
): Readonly<{
  domain: typeof WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1;
  entry: WorkshopTavernObservableEntryV1;
}> {
  return Object.freeze({
    domain: WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1,
    entry: workshopTavernObservableEntrySchemaV1.parse(entry),
  });
}

const workshopTavernManagedEntryIdentitySchemaV1 = z.strictObject({
  packageId: boundedIdentifierSchema,
  version: boundedIdentifierSchema,
  artifactSha256: lowercaseSha256Schema,
  entryId: boundedIdentifierSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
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

export const workshopTavernExternalRegexSchemaV1 = z.strictObject({
  scope: z.enum(['global', 'preset']),
  regex: workshopTavernObservedRegexSchemaV1,
});

export type WorkshopTavernExternalRegexV1 = z.infer<
  typeof workshopTavernExternalRegexSchemaV1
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
    name: z.string().min(1).max(1_024).refine(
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

export const workshopTavernSnapshotSchemaV1 = z.strictObject({
  snapshotId: opaqueIdSchema,
  cardName: z.string().max(1_024),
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

function migrateWorkshopTavernSnapshotV1(
  input: WorkshopTavernSnapshotV1,
): WorkshopTavernSnapshotV2 {
  const snapshot = workshopTavernSnapshotSchemaV1.parse(input);
  return workshopTavernSnapshotSchemaV2.parse({
    ...snapshot,
    worldbookEntries: snapshot.worldbookEntries.map((entry) => ({
      ...entry,
      entry: migrateWorkshopTavernObservedWorldbookEntryV1(entry.entry),
    })),
  });
}

/** Normalizes all shipped in-memory snapshot shapes without inventing evidence. */
export function normalizeWorkshopTavernSnapshot(
  input: unknown,
): WorkshopTavernSnapshotV3 {
  const current = workshopTavernSnapshotSchemaV3.safeParse(input);
  return current.success
    ? current.data
    : migrateWorkshopTavernSnapshotV1(
        workshopTavernSnapshotSchemaV1.parse(input),
      );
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
const workshopTavernSnapshotEnvelopeSchemaV5 = createEnvelopeSchema(
  WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION,
  workshopTavernSnapshotSchemaV3,
);
const workshopTavernSnapshotPersistedSchema = z.union([
  workshopTavernSnapshotEnvelopeSchemaV5,
  workshopTavernSnapshotCodecV4.currentSchema,
  workshopTavernSnapshotCodecV3.currentSchema,
  workshopTavernSnapshotCodecV2.currentSchema,
  createUnversionedLegacySchema(workshopTavernSnapshotSchemaV1),
]);
const workshopTavernSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION,
  dataSchema: workshopTavernSnapshotSchemaV3,
  persistedSchema: workshopTavernSnapshotPersistedSchema,
  migrate: (persisted) => (
    'schemaVersion' in persisted
      ? persisted.data
      : migrateWorkshopTavernSnapshotV1(persisted)
  ),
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

/** Preserves the shipped raw V1 bytes for historical compatibility fixtures. */
export function encodeWorkshopTavernSnapshotBytesV1(
  input: unknown,
): Uint8Array {
  return encodeBoundedCanonicalSnapshot(
    workshopTavernSnapshotSchemaV1.parse(input),
    WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes,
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
    WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes,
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
    WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes,
  );
}

/** Preserves the shipped V4 Envelope for historical compatibility fixtures. */
export function encodeWorkshopTavernSnapshotBytesV4(input: unknown): Uint8Array {
  return encodeBoundedCanonicalSnapshot(workshopTavernSnapshotCodecV4.encode(
    workshopTavernSnapshotSchemaV3.parse(input),
  ), WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes);
}

/** The only runtime writer: Envelope v5 admits the shared host read capacity. */
export function encodeWorkshopTavernSnapshotBytesV5(input: unknown): Uint8Array {
  return encodeBoundedCanonicalSnapshot(workshopTavernSnapshotCodec.encode(
    workshopTavernSnapshotSchemaV3.parse(input),
  ));
}

/** Reads shipped raw V1 and Envelope V2/V3/V4/V5 bytes into the current data shape. */
export function decodeWorkshopTavernSnapshotBytes(
  input: unknown,
): WorkshopTavernSnapshotV3 {
  const bytes = transferableSnapshotBytesSchema.parse(input);
  let raw: unknown;
  let canonical: string;
  try {
    canonical = fatalUtf8Decoder.decode(bytes);
    raw = JSON.parse(canonical) as unknown;
  } catch {
    throw new TypeError('Workshop Tavern snapshot bytes are invalid');
  }
  const persisted = workshopTavernSnapshotPersistedSchema.parse(raw);
  if (canonicalizeJson(persisted) !== canonical) {
    throw new TypeError('Workshop Tavern snapshot bytes are not canonical');
  }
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
  kind: z.enum(['worldbook', 'character', 'regex']),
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
 * Apply rules shared by the Workshop planner and the Scripts host. The host
 * still verifies every plan itself; both sides call these definitions so a
 * plan Workshop builds is judged by the same rule the host enforces.
 */
type WorkshopTavernEntryInventoryIdentityV1 = Readonly<{
  entryId: string;
  kind: z.infer<typeof workshopTavernPlanSourceEntrySchemaV1>['kind'];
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
    scriptName: z.string().min(1).max(1_024),
  }),
  enabled: z.boolean(),
  content: workshopTavernRegexObservableContentSchemaV1,
});

const workshopTavernPrimaryWorldbookStateSchemaV1 = z.strictObject({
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

function addCardRegexTransitionIssues(
  source: readonly z.infer<typeof workshopTavernCardRegexStateSchemaV1>[],
  target: readonly z.infer<typeof workshopTavernCardRegexStateSchemaV1>[],
  context: z.RefinementCtx,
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
      || canonicalizeJson(desired.sourceIdentity)
        !== canonicalizeJson(initial.sourceIdentity)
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
        || canonicalizeJson(initial.content) !== canonicalizeJson(desired.content)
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
      context.addIssue({
        code: 'custom',
        path: ['target', 'cardRegexes', index, 'componentId'],
        message: 'Card Regex implementation transition must change component',
      });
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
    || canonicalizeJson(transition.source.content)
      !== canonicalizeJson(transition.target.content)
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

function addPrimaryWorldbookTransitionIssues(
  source: readonly z.infer<typeof workshopTavernPrimaryWorldbookStateSchemaV1>[],
  target: readonly z.infer<typeof workshopTavernPrimaryWorldbookStateSchemaV1>[],
  context: z.RefinementCtx,
): void {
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
      path: ['target', 'primaryWorldbooks'],
      message: 'Primary Worldbook source and target scopes must be identical',
    });
    return;
  }
  const sourceById = new Map(source.map((state) => [state.sourceId, state]));
  for (const [index, desired] of target.entries()) {
    if (sourceById.get(desired.sourceId)?.enabled === desired.enabled) {
      context.addIssue({
        code: 'custom',
        path: ['target', 'primaryWorldbooks', index, 'enabled'],
        message: 'Primary Worldbook transitions must change enabled',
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
  primaryWorldbooks: z.array(workshopTavernPrimaryWorldbookStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

const workshopTavernApplyTargetSchemaV1 = z.strictObject({
  componentSelection: workshopTavernComponentSelectionStateSchemaV1.nullable(),
  packages: z.array(workshopTavernPlanTargetPackageSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  cardRegexes: z.array(workshopTavernCardRegexStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  primaryWorldbooks: z.array(workshopTavernPrimaryWorldbookStateSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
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

const workshopTavernSourceTargetApplyPlanSchemaV1 = z.strictObject({
  kind: z.literal('source-target'),
  snapshotId: opaqueIdSchema,
  registry: workshopTavernRegistryIdentitySchemaV1,
  evidence: z.array(workshopTavernReleaseIdentitySchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  source: workshopTavernApplySourceSchemaV1,
  target: workshopTavernApplyTargetSchemaV1,
}).superRefine((plan, context) => {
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
  addCardRegexTransitionIssues(
    plan.source.cardRegexes,
    plan.target.cardRegexes,
    context,
  );
  addPrimaryWorldbookTransitionIssues(
    plan.source.primaryWorldbooks,
    plan.target.primaryWorldbooks,
    context,
  );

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
});

export const workshopTavernApplyPlanSchemaV1 =
  workshopTavernSourceTargetApplyPlanSchemaV1;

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

export const workshopTavernFrameMessageDataSchemaV1 = z.discriminatedUnion(
  'type',
  [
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
      type: z.literal('prepare-apply'),
      actionId: actionIdSchema,
      plan: workshopTavernApplyPlanSchemaV1,
      registrySnapshot: workshopTavernRegistrySnapshotTransferSchemaV1,
      artifacts: workshopTavernArtifactTransfersSchemaV1,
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

/** At most this many apply writes or owned host requests; the rest are counted. */
export const WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT = 16;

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
  persistence: z.union([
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
        target: workshopTavernApplyWriteTargetSchemaV1,
        outcome: z.enum(['confirmed', 'not-submitted', 'conflict-not-applied', 'unknown']),
        elapsedMs: nonNegativeSafeIntegerSchema,
      })).max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
      omittedWriteCount: nonNegativeSafeIntegerSchema,
    }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]).optional(),
  /** Final verification after every write returned, with its readback slot. */
  verification: z.union([
    z.strictObject({ status: z.literal('not-reached') }),
    z.strictObject({
      status: z.literal('unreadable'),
      /** Null when the final capture itself could not be read. */
      slot: workshopTavernApplyReadbackSlotSchemaV1.nullable(),
    }),
    z.strictObject({
      status: z.enum(['mismatch', 'uncomparable']),
      slot: workshopTavernApplyReadbackSlotSchemaV1,
    }),
    z.strictObject({
      status: z.literal('session-invalidated'),
      invalidation: z.enum(['character-changed', 'closed', 'reloaded', 'session-closed']),
    }),
    z.strictObject({ status: z.literal('failed') }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]).optional(),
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

/**
 * Validates each evidence section on its own. A section outside its schema is
 * replaced by an `omitted` marker with its issue count, so one bad fact never
 * withholds the others or the failure that carries them.
 */
export function boundWorkshopTavernFailureEvidenceV1(
  input: Readonly<Partial<Record<keyof WorkshopTavernFailureEvidenceV1, unknown>>>,
): WorkshopTavernFailureEvidenceV1 {
  const shape = workshopTavernFailureEvidenceSchemaV1.shape;
  const evidence: Record<string, unknown> = {};
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const value = input[key];
    if (value === undefined) continue;
    const parsed = shape[key].unwrap().safeParse(value);
    evidence[key] = parsed.success
      ? parsed.data
      : { status: 'omitted', reason: 'schema-invalid', issueCount: Math.max(1, parsed.error.issues.length) };
  }
  return workshopTavernFailureEvidenceSchemaV1.parse(evidence);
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

const workshopTavernHostNonFailureMessages = [
  workshopTavernHostReadyMessageSchemaV1,
  workshopTavernHostTerminalReadyMessageSchema,
  workshopTavernHostSnapshotMessageSchemaV1,
  workshopTavernHostPreparedMessageSchema,
  workshopTavernHostApplyStateMessageSchema,
  workshopTavernHostResultMessageSchema,
  workshopTavernHostSessionInvalidatedMessageSchema,
  workshopTavernHostModalStateMessageSchemaV1,
  workshopTavernHostThemeMessageSchemaV1,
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

export const workshopTavernFrameMessageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_FRAME_MESSAGE_SCHEMA_VERSION,
  dataSchema: workshopTavernFrameMessageDataSchemaV1,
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
  WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  workshopTavernHostMessageDataSchemaV4,
);

export const workshopTavernHostMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  dataSchema: workshopTavernHostMessageDataSchemaV4,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workshopTavernHostMessageEnvelopeSchemaV1,
    workshopTavernHostMessageEnvelopeSchemaV2,
    workshopTavernHostMessageEnvelopeSchemaV3,
    workshopTavernHostMessageEnvelopeSchemaV4,
    workshopTavernHostMessageEnvelopeSchemaV5,
    workshopTavernHostMessageEnvelopeSchemaV6,
    workshopTavernHostMessageEnvelopeSchemaV7,
    workshopTavernHostMessageEnvelopeSchemaV8,
  ]),
  // A v1-v7 host could not send failure evidence: unavailable, never empty.
  migrate: (persisted): WorkshopTavernHostMessage => {
    if (persisted.schemaVersion === WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION) return persisted.data;
    const data = persisted.data;
    return data.type === 'failure' ? { ...data, evidence: null } : data;
  },
});

/** The newest host message version a page that sent no reader announcement decodes. */
export const WORKSHOP_TAVERN_SHIPPED_HOST_MESSAGE_SCHEMA_VERSION = 7 as const;

export type WorkshopTavernHostMessageReaderVersion =
  | typeof WORKSHOP_TAVERN_SHIPPED_HOST_MESSAGE_SCHEMA_VERSION
  | typeof WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION;

// Shipped pages read only v1-v7 and fail the connection on a v8 message.
const workshopTavernShippedHostMessageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_TAVERN_SHIPPED_HOST_MESSAGE_SCHEMA_VERSION,
  dataSchema: workshopTavernHostMessageDataSchemaV3,
});

/**
 * Encodes one host message for the version its page reads: v8 after that
 * page announced it, otherwise shipped v7 without the v8 failure evidence.
 */
export function encodeWorkshopTavernHostMessage(
  data: WorkshopTavernHostMessage,
  readerVersion: WorkshopTavernHostMessageReaderVersion,
) {
  if (readerVersion === WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION) {
    return workshopTavernHostMessageCodec.encode(data);
  }
  if (data.type !== 'failure') return workshopTavernShippedHostMessageCodec.encode(data);
  const { evidence: _evidence, ...shipped } = data;
  return workshopTavernShippedHostMessageCodec.encode(shipped);
}

/**
 * Portless and connection-bound frame announcement of the newest host message
 * version the page decodes, sent before its handshake. It is independent of
 * the shipped business lineages: older hosts ignore it and keep sending v7,
 * and a host that never receives it keeps v7 too.
 */
export const workshopTavernHostMessageReaderCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    source: z.literal(WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE),
    type: z.literal('host-message-reader'),
    connectionActionId: connectionAttemptIdSchema,
    channelId: safeTokenSchema,
    sessionNonce: safeTokenSchema,
    maxSchemaVersion: positiveSafeIntegerSchema,
  }),
});

/** The host message version to send after a page's reader announcement. */
export function negotiateWorkshopTavernHostMessageVersion(
  maxSchemaVersion: number,
): WorkshopTavernHostMessageReaderVersion {
  return maxSchemaVersion >= WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION
    ? WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION
    : WORKSHOP_TAVERN_SHIPPED_HOST_MESSAGE_SCHEMA_VERSION;
}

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
export type WorkshopTavernCardRegexStateV1 = z.infer<
  typeof workshopTavernCardRegexStateSchemaV1
>;
export type WorkshopTavernSourceTargetApplyPlanV1 = z.infer<
  typeof workshopTavernSourceTargetApplyPlanSchemaV1
>;
export type WorkshopTavernApplyPlanV1 = WorkshopTavernSourceTargetApplyPlanV1;
export type WorkshopTavernArtifactTransferV1 = z.infer<
  typeof workshopTavernArtifactTransferSchemaV1
>;
export type WorkshopTavernFrameMessageV1 = z.infer<
  typeof workshopTavernFrameMessageDataSchemaV1
>;
export type WorkshopTavernFrameMessage = WorkshopTavernFrameMessageV1;
export type WorkshopTavernFailureDiagnostic = z.infer<
  typeof workshopTavernFailureDiagnosticSchemaV3
>;
export type WorkshopTavernHostMessage = z.infer<
  typeof workshopTavernHostMessageDataSchemaV4
>;
