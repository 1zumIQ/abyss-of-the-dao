import {
  WORKSHOP_TAVERN_HELPER_EXTENSION_ID,
  WORKSHOP_TAVERN_HELPER_VERSION_RANGE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernEnvironmentSchemaV1,
  workshopTavernRegexSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  type WorkshopTavernEnvironmentV1,
  type WorkshopTavernExternalRegexV1,
  type WorkshopTavernFailureDiagnosticV2,
  type WorkshopTavernRegexV1,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { z } from 'zod';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  type WorkshopTavernHostWorldbookEntryV1,
} from '../domain';

const HOST_OPERATION_TIMEOUT_MS = 20_000;

const characterIdSchema = z.string()
  .min(1)
  .max(1_024)
  .refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value));
const worldbookNameSchema = z.string()
  .min(1)
  .max(1_024)
  .refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value));
const characterBindingsSchema = z.strictObject({
  primary: worldbookNameSchema.nullable(),
  additional: z.array(worldbookNameSchema)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.worldbooks),
});
export type WorkshopTavernCharacterBindings = z.infer<
  typeof characterBindingsSchema
>;
export type WorkshopTavernControlEntryScan =
  | Readonly<{
    kind: 'binding' | 'ledger';
    status: 'valid';
    entry: WorkshopTavernHostWorldbookEntryV1;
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
  entries: readonly WorkshopTavernHostWorldbookEntryV1[];
}>;
export type CapturedWorkshopTavernState =
  WorkshopTavernOwnershipScan & Readonly<{
    worldbooks: readonly WorkshopTavernWorldbookProjection[];
    regexes: readonly WorkshopTavernRegexV1[];
    externalRegexes: readonly WorkshopTavernExternalRegexV1[];
    environment: WorkshopTavernEnvironmentV1;
    coverage: WorkshopTavernSnapshotCoverageV1;
  }>;

export type WorkshopTavernEnvironmentCapture = Readonly<{
  environment: WorkshopTavernEnvironmentV1;
  coverage: Readonly<{
    runtime: boolean;
    extensions: boolean;
  }>;
}>;

export type WorkshopTavernAdapter = Readonly<{
  getCurrentCharacterId(): Promise<string>;
  scanOwnership(): Promise<WorkshopTavernOwnershipScan>;
  readCurrentCharacterBindings(): Promise<WorkshopTavernCharacterBindings>;
  readWorldbook(name: string): Promise<WorkshopTavernWorldbookProjection>;
  readCharacterRegexes(): Promise<readonly WorkshopTavernRegexV1[]>;
  readGlobalRegexes(): Promise<readonly WorkshopTavernRegexV1[]>;
  readPresetRegexes(): Promise<readonly WorkshopTavernRegexV1[]>;
  readEnvironment(): Promise<WorkshopTavernEnvironmentCapture>;
  replaceCharacterRegexes(regexes: readonly WorkshopTavernRegexV1[]): Promise<void>;
  replaceWorldbook(
    name: string,
    entries: readonly WorkshopTavernHostWorldbookEntryV1[],
  ): Promise<void>;
  rebindCurrentCharacter(bindings: WorkshopTavernCharacterBindings): Promise<void>;
}>;

export class WorkshopTavernAdapterError extends Error {
  readonly code = 'WORKSHOP_TAVERN_ADAPTER_INCOMPATIBLE' as const;

  constructor(
    readonly diagnostic: WorkshopTavernFailureDiagnosticV2,
    options?: ErrorOptions,
  ) {
    super('Workshop Tavern host data is incompatible', options);
    this.name = 'WorkshopTavernAdapterError';
  }
}

type HostFunction = (...args: unknown[]) => unknown;

type SillyTavernHost = Readonly<{
  getCurrentCharacterId: HostFunction;
  getCurrentCharacterName: HostFunction;
  getWorldbookNames: HostFunction;
  getCharWorldbookNames: HostFunction;
  getWorldbook: HostFunction;
  getTavernRegexes: HostFunction;
  replaceTavernRegexes: HostFunction;
  createOrReplaceWorldbook: HostFunction;
  rebindCharWorldbooks: HostFunction;
  getCharacter?: HostFunction;
  getTavernVersion?: HostFunction;
  getTavernHelperVersion?: HostFunction;
  getExtensionType?: HostFunction;
  getExtensionStatus?: HostFunction;
  isInstalledExtension?: HostFunction;
}>;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireHost(value: unknown): SillyTavernHost {
  if (!isRecord(value)) throw new TypeError('SillyTavern host is unavailable');
  const functionNames = [
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getWorldbookNames',
    'getCharWorldbookNames',
    'getWorldbook',
    'getTavernRegexes',
    'replaceTavernRegexes',
    'createOrReplaceWorldbook',
    'rebindCharWorldbooks',
  ] as const;
  if (functionNames.some((name) => typeof value[name] !== 'function')) {
    throw new TypeError('SillyTavern host is incompatible');
  }
  const optionalFunctionNames = [
    'getCharacter',
    'getTavernVersion',
    'getTavernHelperVersion',
    'getExtensionType',
    'getExtensionStatus',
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

function normalizeWorldbookEntry(
  input: unknown,
  diagnostic: WorkshopTavernFailureDiagnosticV2,
): WorkshopTavernHostWorldbookEntryV1 {
  const raw = recordOrEmpty(input);
  const strategy = recordOrEmpty(raw.strategy);
  const secondary = recordOrEmpty(strategy.keys_secondary);
  const position = recordOrEmpty(raw.position);
  const recursion = recordOrEmpty(raw.recursion);
  const effect = recordOrEmpty(raw.effect);
  const parsed = workshopTavernWorldbookEntrySchemaV1.safeParse({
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
      scanDepth: strategy.scan_depth,
    },
    position: {
      type: position.type,
      role: position.role,
      depth: position.depth,
      order: position.order,
    },
    content: raw.content,
    probability: raw.probability,
    recursion: {
      preventIncoming: recursion.prevent_incoming,
      preventOutgoing: recursion.prevent_outgoing,
      delayUntil: recursion.delay_until,
    },
    effect: {
      sticky: effect.sticky,
      cooldown: effect.cooldown,
      delay: effect.delay,
    },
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
  const extra = isRecord(raw.extra)
    ? Object.freeze({ [String('daoyuanWorkshop')]: raw.extra.daoyuanWorkshop })
    : undefined;
  return extra === undefined
    ? parsed.data
    : Object.freeze({ ...parsed.data, extra });
}

function normalizeRegex(
  input: unknown,
  diagnostic: WorkshopTavernFailureDiagnosticV2,
): WorkshopTavernRegexV1 {
  const raw = recordOrEmpty(input);
  const source = recordOrEmpty(raw.source);
  const destination = recordOrEmpty(raw.destination);
  const parsed = workshopTavernRegexSchemaV1.safeParse({
    id: raw.id,
    scriptName: raw.script_name,
    enabled: raw.enabled,
    findRegex: raw.find_regex,
    replaceString: raw.replace_string,
    trimStrings: raw.trim_strings,
    source: {
      userInput: source.user_input,
      aiOutput: source.ai_output,
      slashCommand: source.slash_command,
      worldInfo: source.world_info,
      reasoning: source.reasoning,
    },
    destination: {
      display: destination.display,
      prompt: destination.prompt,
    },
    runOnEdit: raw.run_on_edit,
    minDepth: raw.min_depth,
    maxDepth: raw.max_depth,
  });
  if (!parsed.success) {
    throw new WorkshopTavernAdapterError(diagnostic, { cause: parsed.error });
  }
  return parsed.data;
}

async function readRegexCollection(
  host: SillyTavernHost,
  option: Readonly<Record<string, string>>,
  field: 'character-regex' | 'regexes',
): Promise<readonly WorkshopTavernRegexV1[]> {
  return withDiagnostic(
    { stage: 'content-projection', field },
    async () => {
      const rawRegexes = z.array(z.unknown())
        .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
        .parse(await withDeadline(host.getTavernRegexes(option)));
      return Object.freeze(rawRegexes.map((regex) => normalizeRegex(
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
        enabled: false,
        type: null,
        version: null,
        upToDate: null,
      }]);
    }
    if (
      !host.getExtensionType
      || !host.getExtensionStatus
      || !host.getTavernHelperVersion
    ) {
      return null;
    }
    const [type, status, version] = await Promise.all([
      withDeadline(host.getExtensionType(WORKSHOP_TAVERN_HELPER_EXTENSION_ID)),
      withDeadline(host.getExtensionStatus(WORKSHOP_TAVERN_HELPER_EXTENSION_ID)),
      withDeadline(host.getTavernHelperVersion()),
    ]);
    const installation = z.looseObject({
      is_up_to_date: z.boolean(),
    }).parse(status);
    return workshopTavernEnvironmentSchemaV1.shape.extensions.parse([{
      id: WORKSHOP_TAVERN_HELPER_EXTENSION_ID,
      versionRange: WORKSHOP_TAVERN_HELPER_VERSION_RANGE,
      installed: true,
      // This adapter is executing inside JS-Slash-Runner, so an installed
      // declaration is necessarily active for this capture.
      enabled: true,
      type: z.enum(['local', 'global', 'system']).parse(type),
      version,
      upToDate: installation.is_up_to_date,
    }]);
  } catch {
    return null;
  }
}

function toHostWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntryV1,
): Readonly<Record<string, unknown>> {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  const parsed = workshopTavernWorldbookEntrySchemaV1.parse(projection);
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
    ...(entry.extra === undefined ? {} : { extra: entry.extra }),
  };
}

function toHostRegex(
  regex: WorkshopTavernRegexV1,
): Readonly<Record<string, unknown>> {
  const parsed = workshopTavernRegexSchemaV1.parse(regex);
  return {
    id: parsed.id,
    script_name: parsed.scriptName,
    enabled: parsed.enabled,
    find_regex: parsed.findRegex,
    replace_string: parsed.replaceString,
    trim_strings: [...parsed.trimStrings],
    source: {
      user_input: parsed.source.userInput,
      ai_output: parsed.source.aiOutput,
      slash_command: parsed.source.slashCommand,
      world_info: parsed.source.worldInfo,
      reasoning: parsed.source.reasoning,
    },
    destination: { ...parsed.destination },
    run_on_edit: parsed.runOnEdit,
    min_depth: parsed.minDepth,
    max_depth: parsed.maxDepth,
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

async function withDiagnostic<Value>(
  diagnostic: WorkshopTavernFailureDiagnosticV2,
  operation: () => Promise<Value>,
): Promise<Value> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof WorkshopTavernAdapterError) throw error;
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

export function createSillyTavernWorkshopAdapter(
  source: unknown,
): WorkshopTavernAdapter {
  const host = requireHost(source);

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
          async () => characterBindingsSchema.parse(
            await withDeadline(host.getCharWorldbookNames('current')),
          ),
        ),
        withDiagnostic(
          { stage: 'ownership-scan', field: 'worldbook-names' },
          async () => z.array(worldbookNameSchema)
            .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.worldbooks)
            .parse(await withDeadline(host.getWorldbookNames())),
        ),
      ]);
      if (new Set(names).size !== names.length) {
        throw new WorkshopTavernAdapterError({
          stage: 'ownership-scan',
          field: 'worldbook-names',
        });
      }

      let entryCount = 0;
      const ownershipWorldbooks: WorkshopTavernOwnershipWorldbookScan[] = [];
      for (const name of names) {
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
            controls.push({
              kind,
              status: 'valid',
              entry: normalizeWorldbookEntry(rawEntry, {
                stage: 'ownership-scan',
                field: 'worldbook-control-entry',
              }),
            });
          } catch (error) {
            if (!(error instanceof WorkshopTavernAdapterError)) throw error;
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
        worldbookNames: Object.freeze([...names]),
        ownershipWorldbooks: Object.freeze(ownershipWorldbooks),
      });
    },

    async readCurrentCharacterBindings(): Promise<WorkshopTavernCharacterBindings> {
      return withDiagnostic(
        { stage: 'content-projection', field: 'worldbook-bindings' },
        async () => characterBindingsSchema.parse(
          await withDeadline(host.getCharWorldbookNames('current')),
        ),
      );
    },

    async readWorldbook(name: string): Promise<WorkshopTavernWorldbookProjection> {
      const parsedName = await withDiagnostic(
        { stage: 'content-projection', field: 'worldbook' },
        async () => worldbookNameSchema.parse(name),
      );
      return withDiagnostic(
        { stage: 'content-projection', field: 'worldbook-entry' },
        async () => {
          const rawEntries = z.array(z.unknown())
            .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
            .parse(
              await withDeadline(host.getWorldbook(parsedName as never)),
            );
          return Object.freeze({
            name: parsedName,
            entries: Object.freeze(rawEntries.map((entry) => (
              normalizeWorldbookEntry(entry, {
                stage: 'content-projection',
                field: 'worldbook-entry',
              })
            ))),
          });
        },
      );
    },

    async readCharacterRegexes(): Promise<readonly WorkshopTavernRegexV1[]> {
      return readRegexCollection(
        host,
        { type: 'character', name: 'current' },
        'character-regex',
      );
    },

    async readGlobalRegexes(): Promise<readonly WorkshopTavernRegexV1[]> {
      return readRegexCollection(host, { type: 'global' }, 'regexes');
    },

    async readPresetRegexes(): Promise<readonly WorkshopTavernRegexV1[]> {
      return readRegexCollection(
        host,
        { type: 'preset', name: 'in_use' },
        'regexes',
      );
    },

    async readEnvironment(): Promise<WorkshopTavernEnvironmentCapture> {
      const [runtime, extensions] = await Promise.all([
        readRuntimeEnvironment(host),
        readDeclaredExtensions(host),
      ]);
      return Object.freeze({
        environment: workshopTavernEnvironmentSchemaV1.parse({
          runtime,
          extensions: extensions ?? [],
        }),
        coverage: Object.freeze({
          runtime: runtime !== null,
          extensions: extensions !== null,
        }),
      });
    },

    async replaceCharacterRegexes(
      regexes: readonly WorkshopTavernRegexV1[],
    ): Promise<void> {
      await withDeadline(host.replaceTavernRegexes(
        regexes.map(toHostRegex),
        { type: 'character', name: 'current' },
      ));
    },

    async replaceWorldbook(
      name: string,
      entries: readonly WorkshopTavernHostWorldbookEntryV1[],
    ): Promise<void> {
      await withDeadline(host.createOrReplaceWorldbook(
        worldbookNameSchema.parse(name),
        entries.map(toHostWorldbookEntry),
        { render: 'none' },
      ));
    },

    async rebindCurrentCharacter(
      bindings: WorkshopTavernCharacterBindings,
    ): Promise<void> {
      await withDeadline(host.rebindCharWorldbooks(
        'current',
        characterBindingsSchema.parse(bindings),
      ));
    },
  });
}
