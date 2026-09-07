import {
  WORKSHOP_TAVERN_HELPER_EXTENSION_ID,
  WORKSHOP_TAVERN_HELPER_VERSION_RANGE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernEnvironmentSchemaV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernEnvironmentV1,
  type WorkshopTavernExternalRegexV1,
  type WorkshopTavernFailureDiagnosticV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  WORKSHOP_TAVERN_ENTRY_EXTRA_KEY,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  type WorkshopTavernHostWorldbookEntry,
} from '../domain';

const HOST_OPERATION_TIMEOUT_MS = 20_000;
const HOST_MUTATION_CONFLICT_CODE = 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT';
const HOST_MUTATION_CONFLICT_OWNER = 'daoyuan-workshop-tavern-owner';
const CHARACTER_REGEX_PLACEMENTS = new Set([1, 2, 3, 5, 6]);

const characterIdSchema = z.string()
  .min(1)
  .max(1_024)
  .refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value));
const worldbookNameSchema = z.string()
  .min(1)
  .max(1_024)
  .refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value));
export const workshopTavernCharacterBindingsSchema = z.strictObject({
  primary: worldbookNameSchema.nullable(),
  additional: z.array(worldbookNameSchema)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.worldbooks)
    .refine((names) => new Set(names).size === names.length),
});
const characterSessionIndexSchema = z.union([
  z.string(),
  z.number().finite(),
]);
const characterRegexTargetSchema = z.object({
  sessionIndex: characterSessionIndexSchema,
  avatar: characterIdSchema,
});
const characterRegexCaptureSchema = z.object({
  target: characterRegexTargetSchema,
  rawRegexes: z.array(z.unknown())
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});
const worldbookSnapshotSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('absent') }),
  z.strictObject({
    status: z.literal('present'),
    raw: z.unknown(),
    entries: z.array(z.unknown())
      .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
  }),
]);
export type WorkshopTavernCharacterBindings = z.infer<
  typeof workshopTavernCharacterBindingsSchema
>;
export type WorkshopTavernControlEntryScan =
  | Readonly<{
    kind: 'binding' | 'ledger';
    status: 'valid';
    entry: WorkshopTavernHostWorldbookEntry;
  }>
  | Readonly<{
    kind: 'binding' | 'ledger';
    status: 'invalid';
  }>;
export type WorkshopTavernOwnershipWorldbookScan = Readonly<{
  name: string;
  controls: readonly WorkshopTavernControlEntryScan[];
}>;
export type WorkshopTavernOwnershipScan = Readonly<{
  characterId: string;
  cardName: string;
  bindings: WorkshopTavernCharacterBindings;
  worldbookNames: readonly string[];
  ownershipWorldbooks: readonly WorkshopTavernOwnershipWorldbookScan[];
}>;
export type WorkshopTavernWorldbookProjection = Readonly<{
  name: string;
  entries: readonly WorkshopTavernHostWorldbookEntry[];
  rawFingerprint: string;
}>;
export type WorkshopTavernCharacterRegexTarget = Readonly<{
  sessionIndex: string | number;
  avatar: string;
}>;
export type WorkshopTavernCharacterRegexCapture = Readonly<{
  target: WorkshopTavernCharacterRegexTarget;
  rawRegexes: readonly unknown[];
  regexes: readonly WorkshopTavernObservedRegexV1[];
}>;
export type CapturedWorkshopTavernState =
  WorkshopTavernOwnershipScan & Readonly<{
    worldbooks: readonly WorkshopTavernWorldbookProjection[];
    regexes: readonly WorkshopTavernObservedRegexV1[];
    externalRegexes: readonly WorkshopTavernExternalRegexV1[];
    environment: WorkshopTavernEnvironmentV1;
    coverage: WorkshopTavernSnapshotCoverageV1;
  }>;

export type WorkshopTavernEnvironmentCapture = Readonly<{
  environment: WorkshopTavernEnvironmentV1;
  coverage: Readonly<{
    runtime: boolean;
    extensions: boolean;
    regexExecution: boolean;
  }>;
}>;

export type WorkshopTavernCharacterRegexMutation = Readonly<{
  target: WorkshopTavernCharacterRegexTarget;
  expectedRawRegexes: readonly unknown[];
  removals: readonly Readonly<{
    expected: WorkshopTavernObservedRegexV1;
  }>[];
  updates: readonly (
    | Readonly<{
      kind: 'enabled';
      expected: WorkshopTavernObservedRegexV1;
      enabled: boolean;
    }>
    | Readonly<{
      kind: 'content';
      expected: WorkshopTavernObservedRegexV1 | null;
      regex: WorkshopTavernObservedRegexV1;
      preserveUnknownFields: boolean;
    }>
  )[];
  managedOrderIds: readonly string[];
}>;

export type WorkshopTavernWorldbookEnabledChange = Readonly<{
  uid: number;
  expectedEnabled: boolean;
  enabled: boolean;
}>;

export type WorkshopTavernReader = Readonly<{
  getCurrentCharacterId(): Promise<string>;
  scanOwnership(): Promise<WorkshopTavernOwnershipScan>;
  readWorldbook(name: string): Promise<WorkshopTavernWorldbookProjection>;
  captureCharacterRegexes(): Promise<WorkshopTavernCharacterRegexCapture>;
  readCharacterRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]>;
  readGlobalRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]>;
  readPresetRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]>;
  readEnvironment(): Promise<WorkshopTavernEnvironmentCapture>;
}>;

export type WorkshopTavernAdapter = WorkshopTavernReader & Readonly<{
  createReadScope(): WorkshopTavernReader;
  /** Mutation methods resolve only after the owning host confirms persistence. */
  mutateCharacterRegexes(
    mutation: WorkshopTavernCharacterRegexMutation,
  ): Promise<void>;
  setWorldbookEntriesEnabled(
    name: string,
    changes: readonly WorkshopTavernWorldbookEnabledChange[],
  ): Promise<void>;
  replaceWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    entries: readonly WorkshopTavernHostWorldbookEntry[],
  ): Promise<void>;
  rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
  ): Promise<void>;
}>;

export class WorkshopTavernAdapterError extends Error {
  readonly code = 'WORKSHOP_TAVERN_ADAPTER_INCOMPATIBLE' as const;

  constructor(
    readonly diagnostic: WorkshopTavernFailureDiagnosticV1,
    options?: ErrorOptions,
  ) {
    super('Workshop Tavern host data is incompatible', options);
    this.name = 'WorkshopTavernAdapterError';
  }
}

export class WorkshopTavernMutationConflictError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop Tavern mutation target changed', options);
    this.name = 'WorkshopTavernMutationConflictError';
  }
}

type HostFunction = (...args: unknown[]) => unknown;

type SillyTavernHost = Readonly<{
  createWorkshopReadScope?: HostFunction;
  getCurrentCharacterId: HostFunction;
  getCurrentCharacterName: HostFunction;
  getWorldbookNames: HostFunction;
  getCharWorldbookNames: HostFunction;
  getWorldbook: HostFunction;
  readWorkshopWorldbookSnapshot: HostFunction;
  captureWorkshopCharacterRegexes: HostFunction;
  captureWorkshopRegexExecution: HostFunction;
  getWorkshopGlobalRegexes: HostFunction;
  getWorkshopPresetRegexes: HostFunction;
  mutateWorkshopCharacterRegexes: HostFunction;
  setWorkshopWorldbookEntriesEnabled: HostFunction;
  createOrReplaceWorldbook: HostFunction;
  rebindWorkshopCharacterWorldbooks: HostFunction;
  getCharacter?: HostFunction;
  getTavernVersion?: HostFunction;
  getTavernHelperVersion?: HostFunction;
  getExtensionType?: HostFunction;
  isInstalledExtension?: HostFunction;
}>;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHostMutationConflict(error: unknown): boolean {
  return isRecord(error)
    && error.code === HOST_MUTATION_CONFLICT_CODE
    && error.owner === HOST_MUTATION_CONFLICT_OWNER;
}

function requireHost(value: unknown): SillyTavernHost {
  if (!isRecord(value)) throw new TypeError('SillyTavern host is unavailable');
  const functionNames = [
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getWorldbookNames',
    'getCharWorldbookNames',
    'getWorldbook',
    'readWorkshopWorldbookSnapshot',
    'captureWorkshopCharacterRegexes',
    'captureWorkshopRegexExecution',
    'getWorkshopGlobalRegexes',
    'getWorkshopPresetRegexes',
    'mutateWorkshopCharacterRegexes',
    'setWorkshopWorldbookEntriesEnabled',
    'createOrReplaceWorldbook',
    'rebindWorkshopCharacterWorldbooks',
  ] as const;
  if (functionNames.some((name) => typeof value[name] !== 'function')) {
    throw new TypeError('SillyTavern host is incompatible');
  }
  const optionalFunctionNames = [
    'createWorkshopReadScope',
    'getCharacter',
    'getTavernVersion',
    'getTavernHelperVersion',
    'getExtensionType',
    'isInstalledExtension',
  ] as const;
  return Object.freeze({
    ...Object.fromEntries(functionNames.map((name) => [name, value[name]])),
    ...Object.fromEntries(optionalFunctionNames.flatMap((name) => (
      typeof value[name] === 'function' ? [[name, value[name]]] : []
    ))),
  }) as SillyTavernHost;
}

function normalizeKeyword(value: unknown): unknown {
  if (typeof value === 'string') return value;
  if (
    isRecord(value)
    && typeof value.source === 'string'
    && typeof value.flags === 'string'
    && /^[dgimsuvy]*$/u.test(value.flags)
  ) {
    return `/${value.source}/${value.flags}`;
  }
  return value;
}

function normalizeKeywords(value: unknown): unknown {
  return Array.isArray(value) ? value.map(normalizeKeyword) : value;
}

function recordOrEmpty(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

function normalizeFiniteNumber(value: unknown, fallback: number): unknown {
  return typeof value === 'number' && !Number.isFinite(value)
    ? fallback
    : value;
}

function normalizeNullablePositiveNumber(value: unknown): unknown {
  return typeof value === 'number' && !Number.isFinite(value)
    ? null
    : value;
}

function normalizeScanDepth(value: unknown): unknown {
  return typeof value === 'number' && !Number.isFinite(value)
    ? 'same_as_global'
    : value;
}

function projectControlledWorldbookExtra(
  input: unknown,
): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(input)) return undefined;

  const extra = {
    ...(Object.hasOwn(input, WORKSHOP_TAVERN_ENTRY_EXTRA_KEY)
      ? { [WORKSHOP_TAVERN_ENTRY_EXTRA_KEY]: input[WORKSHOP_TAVERN_ENTRY_EXTRA_KEY] }
      : {}),
    ...(Object.hasOwn(input, WORKSHOP_TAVERN_EXTRA_KEY)
      ? { [WORKSHOP_TAVERN_EXTRA_KEY]: input[WORKSHOP_TAVERN_EXTRA_KEY] }
      : {}),
    ...(Object.hasOwn(input, WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY)
      ? {
          [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]:
            input[WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY],
        }
      : {}),
  };
  return Object.keys(extra).length === 0
    ? undefined
    : Object.freeze(extra);
}

function normalizeWorldbookEntry(
  input: unknown,
  diagnostic: WorkshopTavernFailureDiagnosticV1,
): WorkshopTavernHostWorldbookEntry {
  const raw = recordOrEmpty(input);
  const strategy = recordOrEmpty(raw.strategy);
  const secondary = recordOrEmpty(strategy.keys_secondary);
  const position = recordOrEmpty(raw.position);
  const recursion = recordOrEmpty(raw.recursion);
  const effect = recordOrEmpty(raw.effect);
  const parsed = workshopTavernObservedWorldbookEntrySchemaV2.safeParse({
    uid: raw.uid,
    name: raw.name,
    enabled: raw.enabled,
    strategy: {
      type: strategy.type,
      keys: normalizeKeywords(strategy.keys),
      keysSecondary: {
        // SillyTavern treats a missing legacy selectiveLogic as AND_ANY.
        logic: secondary.logic ?? 'and_any',
        keys: normalizeKeywords(secondary.keys),
      },
      scanDepth: normalizeScanDepth(strategy.scan_depth),
    },
    position: {
      type: position.type,
      role: position.role,
      depth: normalizeFiniteNumber(position.depth, 4),
      order: normalizeFiniteNumber(position.order, 100),
    },
    content: raw.content,
    probability: normalizeFiniteNumber(raw.probability, 100),
    recursion: {
      preventIncoming: recursion.prevent_incoming,
      preventOutgoing: recursion.prevent_outgoing,
      delayUntil: normalizeNullablePositiveNumber(recursion.delay_until),
    },
    effect: {
      sticky: normalizeNullablePositiveNumber(effect.sticky),
      cooldown: normalizeNullablePositiveNumber(effect.cooldown),
      delay: normalizeNullablePositiveNumber(effect.delay),
    },
    group: raw.group ?? '',
    groupOverride: raw.groupOverride ?? false,
    groupWeight: normalizeFiniteNumber(raw.groupWeight ?? 100, 100),
    useGroupScoring: raw.useGroupScoring ?? 'same_as_global',
    outletName: raw.outletName ?? '',
    matchWholeWords: raw.matchWholeWords ?? null,
    caseSensitive: raw.caseSensitive ?? null,
    automationId: raw.automationId ?? '',
    matchPersonaDescription: raw.matchPersonaDescription ?? false,
    matchCharacterDescription: raw.matchCharacterDescription ?? false,
    matchCharacterPersonality: raw.matchCharacterPersonality ?? false,
    matchCharacterDepthPrompt: raw.matchCharacterDepthPrompt ?? false,
    matchScenario: raw.matchScenario ?? false,
    matchCreatorNotes: raw.matchCreatorNotes ?? false,
    triggers: raw.triggers ?? [],
    ignoreBudget: raw.ignoreBudget ?? false,
  });
  if (!parsed.success) {
    const field = parsed.error.issues.some(
      (issue) => issue.path.join('.')
        === 'strategy.keysSecondary.logic',
    )
      ? 'worldbook-entry.strategy.keys-secondary.logic' as const
      : diagnostic.field;
    throw new WorkshopTavernAdapterError(
      field === undefined ? diagnostic : { ...diagnostic, field },
      { cause: parsed.error },
    );
  }
  const extra = projectControlledWorldbookExtra(raw.extra);
  return extra === undefined
    ? parsed.data
    : Object.freeze({ ...parsed.data, extra });
}

function normalizeOptionalDepth(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  return value;
}

function normalizePlacement(
  value: unknown,
  diagnostic: WorkshopTavernFailureDiagnosticV1,
): readonly number[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new WorkshopTavernAdapterError({
      ...diagnostic,
      field: 'character-regex.placement',
    });
  }
  const placements: number[] = [];
  for (const placement of value) {
    if (
      typeof placement !== 'number'
      || !CHARACTER_REGEX_PLACEMENTS.has(placement)
    ) {
      throw new WorkshopTavernAdapterError({
        ...diagnostic,
        field: 'character-regex.placement',
      });
    }
    placements.push(placement);
  }
  return placements;
}

function enabledFromDisabled(value: unknown): unknown {
  if (value === undefined) return true;
  return typeof value === 'boolean' ? !value : value;
}

function characterRegexFailureDiagnostic(
  error: z.ZodError,
  fallback: WorkshopTavernFailureDiagnosticV1,
): WorkshopTavernFailureDiagnosticV1 {
  const issue = error.issues[0];
  const root = issue?.path[0];
  const field = root === 'id' || root === 'scriptName'
    ? 'character-regex.identity' as const
    : root === 'source' || root === 'destination'
      ? 'character-regex.placement' as const
      : root === 'findRegex'
        ? 'character-regex.find-regex' as const
        : root === 'replaceString'
          ? 'character-regex.replace-string' as const
          : root === 'substituteRegex'
            ? 'character-regex.substitute-mode' as const
            : root === 'minDepth' || root === 'maxDepth'
              ? 'character-regex.depth' as const
              : fallback.field;
  const reason = issue?.code === 'too_big'
    && (root === 'findRegex' || root === 'replaceString')
    ? 'size-limit-exceeded' as const
    : undefined;

  return {
    stage: fallback.stage,
    ...(field === undefined ? {} : { field }),
    ...(reason === undefined ? {} : { reason }),
  };
}

function normalizeCharacterRegex(
  input: unknown,
  diagnostic: WorkshopTavernFailureDiagnosticV1,
): WorkshopTavernObservedRegexV1 {
  const raw = recordOrEmpty(input);
  const placement = normalizePlacement(raw.placement, diagnostic);
  const parsed = workshopTavernObservedRegexSchemaV1.safeParse({
    id: raw.id,
    scriptName: raw.scriptName ?? '',
    enabled: enabledFromDisabled(raw.disabled),
    findRegex: raw.findRegex ?? '',
    replaceString: raw.replaceString ?? '',
    trimStrings: raw.trimStrings ?? [],
    source: {
      userInput: placement.includes(1),
      aiOutput: placement.includes(2),
      slashCommand: placement.includes(3),
      worldInfo: placement.includes(5),
      reasoning: placement.includes(6),
    },
    destination: {
      display: raw.markdownOnly ?? false,
      prompt: raw.promptOnly ?? false,
    },
    runOnEdit: raw.runOnEdit ?? false,
    substituteRegex: raw.substituteRegex ?? 0,
    minDepth: normalizeOptionalDepth(raw.minDepth),
    maxDepth: normalizeOptionalDepth(raw.maxDepth),
  });
  if (!parsed.success) {
    throw new WorkshopTavernAdapterError(
      characterRegexFailureDiagnostic(parsed.error, diagnostic),
      { cause: parsed.error },
    );
  }
  return parsed.data;
}

function sameObservedRegex(
  left: WorkshopTavernObservedRegexV1,
  right: WorkshopTavernObservedRegexV1,
): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function sameWorldbookProjection(
  left: WorkshopTavernWorldbookProjection,
  right: WorkshopTavernWorldbookProjection,
): boolean {
  return left.name === right.name
    && left.rawFingerprint === right.rawFingerprint
    && requireCanonicalJson(left.entries) === requireCanonicalJson(right.entries);
}

function normalizeWorldbookSnapshot(
  name: string,
  input: unknown,
): Readonly<{
  projection: WorkshopTavernWorldbookProjection | null;
  raw: unknown | null;
}> {
  const snapshot = worldbookSnapshotSchema.parse(input);
  if (snapshot.status === 'absent') {
    return Object.freeze({ projection: null, raw: null });
  }
  const rawFingerprint = requireCanonicalJson(snapshot.raw);
  return Object.freeze({
    raw: snapshot.raw,
    projection: Object.freeze({
      name,
      entries: Object.freeze(snapshot.entries.map((entry) => (
        normalizeWorldbookEntry(entry, {
          stage: 'content-projection',
          field: 'worldbook-entry',
        })
      ))),
      rawFingerprint,
    }),
  });
}

function normalizeCharacterRegexCapture(
  input: unknown,
): WorkshopTavernCharacterRegexCapture {
  const capture = characterRegexCaptureSchema.parse(input);
  const rawRegexes = Object.freeze(capture.rawRegexes);
  return Object.freeze({
    target: Object.freeze(capture.target),
    rawRegexes,
    regexes: Object.freeze(rawRegexes.map((regex) => normalizeCharacterRegex(regex, {
      stage: 'content-projection',
      field: 'character-regex',
    }))),
  });
}

async function captureRawCharacterRegexes(
  host: SillyTavernHost,
): Promise<WorkshopTavernCharacterRegexCapture> {
  return normalizeCharacterRegexCapture(
    await withDeadline(host.captureWorkshopCharacterRegexes()),
  );
}

async function readRegexCollection(
  operation: () => unknown,
  field: 'character-regex' | 'regexes',
): Promise<readonly WorkshopTavernObservedRegexV1[]> {
  return withDiagnostic(
    { stage: 'content-projection', field },
    async () => {
      const rawRegexes = z.array(z.unknown())
        .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
        .parse(await withDeadline(operation()));
      return Object.freeze(rawRegexes.map((regex) => normalizeCharacterRegex(
        regex,
        { stage: 'content-projection', field },
      )));
    },
  );
}

function declaresTavernHelper(input: unknown): boolean {
  const character = recordOrEmpty(input);
  const body = isRecord(character.data) ? character.data : character;
  const extensions = recordOrEmpty(body.extensions);
  return Object.prototype.hasOwnProperty.call(extensions, 'tavern_helper');
}

async function readRuntimeEnvironment(
  host: SillyTavernHost,
): Promise<WorkshopTavernEnvironmentV1['runtime']> {
  if (!host.getTavernVersion || !host.getTavernHelperVersion) return null;
  try {
    return workshopTavernEnvironmentSchemaV1.shape.runtime.unwrap().parse({
      sillyTavernVersion: await withDeadline(host.getTavernVersion()),
      tavernHelperVersion: await withDeadline(host.getTavernHelperVersion()),
    });
  } catch {
    return null;
  }
}

async function readDeclaredExtensions(
  host: SillyTavernHost,
): Promise<WorkshopTavernEnvironmentV1['extensions'] | null> {
  if (!host.getCharacter) return null;
  try {
    const character = await withDeadline(host.getCharacter('current'));
    if (!declaresTavernHelper(character)) return [];
    if (!host.isInstalledExtension) return null;
    const installed = z.boolean().parse(await withDeadline(
      host.isInstalledExtension(WORKSHOP_TAVERN_HELPER_EXTENSION_ID),
    ));
    if (!installed) {
      return workshopTavernEnvironmentSchemaV1.shape.extensions.parse([{
        id: WORKSHOP_TAVERN_HELPER_EXTENSION_ID,
        versionRange: WORKSHOP_TAVERN_HELPER_VERSION_RANGE,
        installed: false,
      }]);
    }
    if (
      !host.getExtensionType
      || !host.getTavernHelperVersion
    ) {
      return null;
    }
    const [type, version] = await Promise.all([
      withDeadline(host.getExtensionType(WORKSHOP_TAVERN_HELPER_EXTENSION_ID)),
      withDeadline(host.getTavernHelperVersion()),
    ]);
    return workshopTavernEnvironmentSchemaV1.shape.extensions.parse([{
      id: WORKSHOP_TAVERN_HELPER_EXTENSION_ID,
      versionRange: WORKSHOP_TAVERN_HELPER_VERSION_RANGE,
      installed: true,
      // This adapter is executing inside JS-Slash-Runner, so an installed
      // declaration is necessarily active for this capture.
      enabled: true,
      type: z.enum(['local', 'global', 'system']).parse(type),
      version,
    }]);
  } catch {
    return null;
  }
}

async function readRegexExecution(
  host: SillyTavernHost,
): Promise<WorkshopTavernEnvironmentV1['regexExecution']> {
  try {
    return workshopTavernEnvironmentSchemaV1.shape.regexExecution.unwrap()
      .parse(await withDeadline(host.captureWorkshopRegexExecution()));
  } catch {
    return null;
  }
}

function toHostWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntry,
): Readonly<Record<string, unknown>> {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  const parsed = workshopTavernWorldbookEntrySchemaV2.parse(projection);
  const extra = projectControlledWorldbookExtra(entry.extra);
  return {
    uid: parsed.uid,
    name: parsed.name,
    enabled: parsed.enabled,
    strategy: {
      type: parsed.strategy.type,
      keys: [...parsed.strategy.keys],
      keys_secondary: {
        logic: parsed.strategy.keysSecondary.logic,
        keys: [...parsed.strategy.keysSecondary.keys],
      },
      scan_depth: parsed.strategy.scanDepth,
    },
    position: { ...parsed.position },
    content: parsed.content,
    probability: parsed.probability,
    recursion: {
      prevent_incoming: parsed.recursion.preventIncoming,
      prevent_outgoing: parsed.recursion.preventOutgoing,
      delay_until: parsed.recursion.delayUntil,
    },
    effect: { ...parsed.effect },
    group: parsed.group,
    groupOverride: parsed.groupOverride,
    groupWeight: parsed.groupWeight,
    useGroupScoring: parsed.useGroupScoring === 'same_as_global'
      ? null
      : parsed.useGroupScoring,
    outletName: parsed.outletName,
    matchWholeWords: parsed.matchWholeWords,
    caseSensitive: parsed.caseSensitive,
    automationId: parsed.automationId,
    matchPersonaDescription: parsed.matchPersonaDescription,
    matchCharacterDescription: parsed.matchCharacterDescription,
    matchCharacterPersonality: parsed.matchCharacterPersonality,
    matchCharacterDepthPrompt: parsed.matchCharacterDepthPrompt,
    matchScenario: parsed.matchScenario,
    matchCreatorNotes: parsed.matchCreatorNotes,
    triggers: [...parsed.triggers],
    ignoreBudget: parsed.ignoreBudget,
    ...(extra === undefined ? {} : { extra }),
  };
}

function toRawCharacterRegex(
  regex: WorkshopTavernObservedRegexV1,
): Readonly<Record<string, unknown>> {
  const parsed = workshopTavernObservedRegexSchemaV1.parse(regex);
  return {
    id: parsed.id,
    scriptName: parsed.scriptName,
    disabled: !parsed.enabled,
    runOnEdit: parsed.runOnEdit,
    findRegex: parsed.findRegex,
    trimStrings: [...parsed.trimStrings],
    replaceString: parsed.replaceString,
    placement: [
      ...(parsed.source.userInput ? [1] : []),
      ...(parsed.source.aiOutput ? [2] : []),
      ...(parsed.source.slashCommand ? [3] : []),
      ...(parsed.source.worldInfo ? [5] : []),
      ...(parsed.source.reasoning ? [6] : []),
    ],
    substituteRegex: parsed.substituteRegex,
    minDepth: parsed.minDepth,
    maxDepth: parsed.maxDepth,
    markdownOnly: parsed.destination.display,
    promptOnly: parsed.destination.prompt,
  };
}

async function withDeadline<Value>(
  operation: PromiseLike<Value> | Value,
): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(operation),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('SillyTavern host operation timed out')),
          HOST_OPERATION_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function withMutationConflict<Value>(
  operation: () => PromiseLike<Value> | Value,
): Promise<Value> {
  try {
    return await operation();
  } catch (error) {
    if (isHostMutationConflict(error)) {
      throw new WorkshopTavernMutationConflictError({ cause: error });
    }
    throw error;
  }
}

async function withDiagnostic<Value>(
  diagnostic: WorkshopTavernFailureDiagnosticV1,
  operation: () => Promise<Value>,
): Promise<Value> {
  try {
    return await operation();
  } catch (error) {
    if (
      error instanceof WorkshopTavernAdapterError
      || error instanceof WorkshopTavernMutationConflictError
    ) throw error;
    throw new WorkshopTavernAdapterError(diagnostic, { cause: error });
  }
}

function controlEntryKind(
  input: unknown,
): 'binding' | 'ledger' | null {
  if (!isRecord(input)) return null;
  if (input.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME) return 'binding';
  if (input.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME) return 'ledger';
  return null;
}

function createReadAdapter(host: SillyTavernHost): WorkshopTavernReader {
  return Object.freeze({
    async getCurrentCharacterId(): Promise<string> {
      return withDiagnostic(
        { stage: 'character-session', field: 'character-id' },
        async () => characterIdSchema.parse(
          await withDeadline(host.getCurrentCharacterId()),
        ),
      );
    },

    async scanOwnership(): Promise<WorkshopTavernOwnershipScan> {
      const [
        characterId,
        cardName,
        bindings,
        names,
      ] = await Promise.all([
        this.getCurrentCharacterId(),
        withDiagnostic(
          { stage: 'character-session', field: 'card-name' },
          async () => z.string().max(1_024).parse(
            await withDeadline(host.getCurrentCharacterName()),
          ),
        ),
        withDiagnostic(
          { stage: 'ownership-scan', field: 'worldbook-bindings' },
          async () => workshopTavernCharacterBindingsSchema.parse(
            await withDeadline(host.getCharWorldbookNames('current')),
          ),
        ),
        withDiagnostic(
          { stage: 'ownership-scan', field: 'worldbook-names' },
          async () => z.array(worldbookNameSchema)
            .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
            .parse(await withDeadline(host.getWorldbookNames())),
        ),
      ]);
      const uniqueNames = [...new Set(names)];
      if (bindings.additional.some((name) => (
        name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
        && !uniqueNames.includes(name)
      ))) {
        throw new WorkshopTavernAdapterError({
          stage: 'ownership-scan',
          field: 'worldbook-bindings',
        });
      }
      const candidateNames = uniqueNames.filter((name) => (
        bindings.additional.includes(name)
        || name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
      ));
      if (candidateNames.length > WORKSHOP_TAVERN_PROTOCOL_LIMITS.worldbooks) {
        throw new WorkshopTavernAdapterError({
          stage: 'ownership-scan',
          field: 'worldbook-names',
        });
      }
      const candidateNameSet = new Set(candidateNames);
      if (names.some((name, index) => (
        candidateNameSet.has(name) && names.indexOf(name) !== index
      ))) {
        throw new WorkshopTavernAdapterError({
          stage: 'ownership-scan',
          field: 'worldbook-names',
        });
      }

      let entryCount = 0;
      const ownershipWorldbooks: WorkshopTavernOwnershipWorldbookScan[] = [];
      for (const name of candidateNames) {
        const rawEntries = await withDiagnostic(
          { stage: 'ownership-scan', field: 'worldbook-control-entry' },
          async () => z.array(z.unknown()).parse(
            await withDeadline(host.getWorldbook(name as never)),
          ),
        );
        entryCount += rawEntries.length;
        if (entryCount > WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries) {
          throw new WorkshopTavernAdapterError({
            stage: 'ownership-scan',
            field: 'worldbook-control-entry',
          });
        }
        const controls: WorkshopTavernControlEntryScan[] = [];
        for (const rawEntry of rawEntries) {
          const kind = controlEntryKind(rawEntry);
          if (kind === null) continue;
          try {
            const entry = normalizeWorldbookEntry(rawEntry, {
              stage: 'ownership-scan',
              field: 'worldbook-control-entry',
            });
            const strictEntry: Record<string, unknown> = { ...entry };
            delete strictEntry.extra;
            if (!workshopTavernWorldbookEntrySchemaV2.safeParse(strictEntry).success) {
              controls.push({ kind, status: 'invalid' });
              continue;
            }
            controls.push({
              kind,
              status: 'valid',
              entry,
            });
          } catch {
            controls.push({ kind, status: 'invalid' });
          }
        }
        ownershipWorldbooks.push(Object.freeze({
          name,
          controls: Object.freeze(controls),
        }));
      }

      return Object.freeze({
        characterId,
        cardName,
        bindings,
        worldbookNames: Object.freeze(uniqueNames),
        ownershipWorldbooks: Object.freeze(ownershipWorldbooks),
      });
    },

    async readWorldbook(name: string): Promise<WorkshopTavernWorldbookProjection> {
      const parsedName = await withDiagnostic(
        { stage: 'content-projection', field: 'worldbook' },
        async () => worldbookNameSchema.parse(name),
      );
      return withDiagnostic(
        { stage: 'content-projection', field: 'worldbook-entry' },
        async () => {
          const snapshot = normalizeWorldbookSnapshot(
            parsedName,
            await withDeadline(
              host.readWorkshopWorldbookSnapshot(parsedName as never),
            ),
          );
          if (snapshot.projection === null) {
            throw new TypeError('SillyTavern Worldbook is unavailable');
          }
          return snapshot.projection;
        },
      );
    },

    async captureCharacterRegexes(): Promise<WorkshopTavernCharacterRegexCapture> {
      return withDiagnostic(
        { stage: 'content-projection', field: 'character-regex' },
        async () => captureRawCharacterRegexes(host),
      );
    },

    async readCharacterRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
      return (await this.captureCharacterRegexes()).regexes;
    },

    async readGlobalRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
      return readRegexCollection(
        () => host.getWorkshopGlobalRegexes(),
        'regexes',
      );
    },

    async readPresetRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
      return readRegexCollection(
        () => host.getWorkshopPresetRegexes(),
        'regexes',
      );
    },

    async readEnvironment(): Promise<WorkshopTavernEnvironmentCapture> {
      const [runtime, extensions, regexExecution] = await Promise.all([
        readRuntimeEnvironment(host),
        readDeclaredExtensions(host),
        readRegexExecution(host),
      ]);
      return Object.freeze({
        environment: workshopTavernEnvironmentSchemaV1.parse({
          runtime,
          extensions: extensions ?? [],
          regexExecution,
        }),
        coverage: Object.freeze({
          runtime: runtime !== null,
          extensions: extensions !== null,
          regexExecution: regexExecution !== null,
        }),
      });
    },
  });
}

export function createSillyTavernWorkshopAdapter(
  source: unknown,
): WorkshopTavernAdapter {
  const host = requireHost(source);
  const reader = createReadAdapter(host);

  return Object.freeze({
    ...reader,
    createReadScope(): WorkshopTavernReader {
      // A cached controller can still receive a bridge from an older release.
      if (host.createWorkshopReadScope === undefined) return reader;
      const scope = host.createWorkshopReadScope();
      const names = [
        'getCharWorldbookNames',
        'getWorldbookNames',
        'getWorldbook',
        'readWorkshopWorldbookSnapshot',
        'captureWorkshopCharacterRegexes',
      ] as const;
      if (!isRecord(scope) || names.some((name) => typeof scope[name] !== 'function')) {
        throw new TypeError('SillyTavern read scope is incompatible');
      }
      const reads = Object.fromEntries(names.map((name) => [name, scope[name]])) as Pick<
        SillyTavernHost, typeof names[number]
      >;
      return createReadAdapter({ ...host, ...reads });
    },

    async mutateCharacterRegexes(
      mutation: WorkshopTavernCharacterRegexMutation,
    ): Promise<void> {
      await withDiagnostic(
        { stage: 'apply-write', field: 'regexes' },
        async () => {
          const capture = normalizeCharacterRegexCapture({
            target: mutation.target,
            rawRegexes: mutation.expectedRawRegexes,
          });
          const exactTarget = (
            expectedInput: WorkshopTavernObservedRegexV1,
          ): Readonly<{ expected: WorkshopTavernObservedRegexV1; raw: unknown }> => {
            const expected = workshopTavernObservedRegexSchemaV1.parse(expectedInput);
            const indexes = capture.regexes.flatMap((candidate, index) => (
              candidate.id === expected.id
                || candidate.scriptName === expected.scriptName
                ? [index]
                : []
            ));
            const index = indexes[0];
            const observed = index === undefined
              ? undefined
              : capture.regexes[index];
            if (
              indexes.length !== 1
              || index === undefined
              || observed === undefined
              || observed.id !== expected.id
              || observed.scriptName !== expected.scriptName
              || !sameObservedRegex(observed, expected)
            ) {
              throw new WorkshopTavernMutationConflictError();
            }
            return { expected, raw: capture.rawRegexes[index] };
          };
          const removals = mutation.removals.map(({ expected }) => {
            const target = exactTarget(expected);
            return {
              id: target.expected.id,
              scriptName: target.expected.scriptName,
              expected: target.raw,
            };
          });
          const updates = mutation.updates.map((update) => {
            if (update.kind === 'enabled') {
              const target = exactTarget(update.expected);
              return {
                id: target.expected.id,
                scriptName: target.expected.scriptName,
                expectedScriptName: target.expected.scriptName,
                expected: target.raw,
                mode: 'merge' as const,
                fields: { disabled: !z.boolean().parse(update.enabled) },
              };
            }
            const regex = workshopTavernObservedRegexSchemaV1.parse(update.regex);
            const target = update.expected === null
              ? null
              : exactTarget(update.expected);
            if (
              target === null
              && capture.regexes.some((candidate) => (
                candidate.id === regex.id
                || candidate.scriptName === regex.scriptName
              ))
            ) {
              throw new WorkshopTavernMutationConflictError();
            }
            return {
              id: regex.id,
              scriptName: regex.scriptName,
              expectedScriptName: target?.expected.scriptName ?? null,
              expected: target?.raw ?? null,
              mode: update.preserveUnknownFields ? 'merge' as const : 'replace' as const,
              fields: toRawCharacterRegex(regex),
            };
          });
          const managedOrderIds = z.array(z.string().min(1).max(256))
            .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
            .parse(mutation.managedOrderIds);
          await withMutationConflict(() => host.mutateWorkshopCharacterRegexes({
            target: characterRegexTargetSchema.parse(mutation.target),
            expectedRawRegexes: capture.rawRegexes,
            removals,
            updates,
            managedOrderIds,
          }));
        },
      );
    },

    async setWorldbookEntriesEnabled(
      name: string,
      changes: readonly WorkshopTavernWorldbookEnabledChange[],
    ): Promise<void> {
      const parsedChanges = z.array(z.strictObject({
        uid: z.number().int().nonnegative().safe(),
        expectedEnabled: z.boolean(),
        enabled: z.boolean(),
      })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries).parse(changes);
      await withMutationConflict(() => host.setWorkshopWorldbookEntriesEnabled(
        worldbookNameSchema.parse(name),
        parsedChanges,
      ));
    },

    async replaceWorldbook(
      name: string,
      expected: WorkshopTavernWorldbookProjection | null,
      entries: readonly WorkshopTavernHostWorldbookEntry[],
    ): Promise<void> {
      const parsedName = worldbookNameSchema.parse(name);
      const snapshot = await withDiagnostic(
        { stage: 'apply-write', field: 'worldbook-entry' },
        async () => normalizeWorldbookSnapshot(
          parsedName,
          await withDeadline(host.readWorkshopWorldbookSnapshot(parsedName)),
        ),
      );
      if (expected === null) {
        if (snapshot.projection !== null) {
          throw new WorkshopTavernMutationConflictError();
        }
      } else {
        if (
          snapshot.projection === null
          ||
          expected.name !== parsedName
          || !sameWorldbookProjection(snapshot.projection, expected)
        ) {
          throw new WorkshopTavernMutationConflictError();
        }
      }
      await withMutationConflict(() => host.createOrReplaceWorldbook(
        parsedName,
        entries.map(toHostWorldbookEntry),
        { render: 'debounced' },
        snapshot.raw,
      ));
    },

    async rebindCurrentCharacter(
      expectedCharacterId: string,
      expectedBindings: WorkshopTavernCharacterBindings,
      targetBindings: WorkshopTavernCharacterBindings,
    ): Promise<void> {
      await withMutationConflict(() => host.rebindWorkshopCharacterWorldbooks(
        characterIdSchema.parse(expectedCharacterId),
        workshopTavernCharacterBindingsSchema.parse(expectedBindings),
        workshopTavernCharacterBindingsSchema.parse(targetBindings),
      ));
    },
  });
}
