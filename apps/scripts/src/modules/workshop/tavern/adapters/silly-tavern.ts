import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernRegexSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  type WorkshopTavernRegexV1,
} from '@daoyuan/catalog/embed/protocol';
import { z } from 'zod';

import type { WorkshopTavernHostWorldbookEntryV1 } from '../domain';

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
const capturedWorldbookSchema = z.strictObject({
  name: worldbookNameSchema,
  entries: z.array(z.custom<WorkshopTavernHostWorldbookEntryV1>())
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});
const captureSchema = z.strictObject({
  characterId: characterIdSchema,
  cardName: z.string().max(1_024),
  bindings: characterBindingsSchema,
  worldbooks: z.array(capturedWorldbookSchema)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.worldbooks),
  regexes: z.array(workshopTavernRegexSchemaV1)
    .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

export type WorkshopTavernCharacterBindings = z.infer<
  typeof characterBindingsSchema
>;
export type CapturedWorkshopTavernState = z.infer<typeof captureSchema>;

export type WorkshopTavernAdapter = Readonly<{
  getCurrentCharacterId(): Promise<string>;
  capture(): Promise<CapturedWorkshopTavernState>;
  replaceCharacterRegexes(regexes: readonly WorkshopTavernRegexV1[]): Promise<void>;
  replaceWorldbook(
    name: string,
    entries: readonly WorkshopTavernHostWorldbookEntryV1[],
  ): Promise<void>;
  rebindCurrentCharacter(bindings: WorkshopTavernCharacterBindings): Promise<void>;
}>;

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
  return value as SillyTavernHost;
}

function normalizeKeyword(value: unknown): string {
  if (typeof value === 'string') return z.string().max(4_096).parse(value);
  if (
    isRecord(value)
    && typeof value.source === 'string'
    && typeof value.flags === 'string'
    && /^[dgimsuvy]*$/u.test(value.flags)
  ) {
    return z.string().max(4_096).parse(`/${value.source}/${value.flags}`);
  }
  throw new TypeError('Worldbook keyword is not serializable');
}

function arrayOfUnknown(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new TypeError('Expected an array');
  return value;
}

function nestedRecord(
  value: Readonly<Record<string, unknown>>,
  key: string,
): Readonly<Record<string, unknown>> {
  const nested = value[key];
  if (!isRecord(nested)) throw new TypeError(`Expected ${key}`);
  return nested;
}

function normalizeWorldbookEntry(
  input: unknown,
): WorkshopTavernHostWorldbookEntryV1 {
  if (!isRecord(input)) throw new TypeError('Worldbook entry is invalid');
  const strategy = nestedRecord(input, 'strategy');
  const secondary = nestedRecord(strategy, 'keys_secondary');
  const position = nestedRecord(input, 'position');
  const recursion = nestedRecord(input, 'recursion');
  const effect = nestedRecord(input, 'effect');
  const entry = workshopTavernWorldbookEntrySchemaV1.parse({
    uid: input.uid,
    name: input.name,
    enabled: input.enabled,
    strategy: {
      type: strategy.type,
      keys: arrayOfUnknown(strategy.keys).map(normalizeKeyword),
      keysSecondary: {
        logic: secondary.logic,
        keys: arrayOfUnknown(secondary.keys).map(normalizeKeyword),
      },
      scanDepth: strategy.scan_depth,
    },
    position: {
      type: position.type,
      role: position.role,
      depth: position.depth,
      order: position.order,
    },
    content: input.content,
    probability: input.probability,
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
  const extra = isRecord(input.extra)
    ? Object.freeze({ [String('daoyuanWorkshop')]: input.extra.daoyuanWorkshop })
    : undefined;
  return extra === undefined ? entry : Object.freeze({ ...entry, extra });
}

function normalizeRegex(input: unknown): WorkshopTavernRegexV1 {
  if (!isRecord(input)) throw new TypeError('Regex is invalid');
  const source = nestedRecord(input, 'source');
  const destination = nestedRecord(input, 'destination');
  return workshopTavernRegexSchemaV1.parse({
    id: input.id,
    scriptName: input.script_name,
    enabled: input.enabled,
    findRegex: input.find_regex,
    replaceString: input.replace_string,
    trimStrings: input.trim_strings,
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
    runOnEdit: input.run_on_edit,
    minDepth: input.min_depth,
    maxDepth: input.max_depth,
  });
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

export function createSillyTavernWorkshopAdapter(
  source: unknown,
): WorkshopTavernAdapter {
  const host = requireHost(source);

  return Object.freeze({
    async getCurrentCharacterId(): Promise<string> {
      return characterIdSchema.parse(
        await withDeadline(host.getCurrentCharacterId()),
      );
    },

    async capture(): Promise<CapturedWorkshopTavernState> {
      const characterId = await this.getCurrentCharacterId();
      const cardName = z.string().max(1_024).parse(
        await withDeadline(host.getCurrentCharacterName()),
      );
      const bindings = characterBindingsSchema.parse(
        await withDeadline(host.getCharWorldbookNames('current')),
      );
      const names = z.array(worldbookNameSchema)
        .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.worldbooks)
        .parse(await withDeadline(host.getWorldbookNames()));
      if (new Set(names).size !== names.length) {
        throw new TypeError('Worldbook names are not unique');
      }

      let entryCount = 0;
      const worldbooks = [];
      for (const name of names) {
        const rawEntries = arrayOfUnknown(
          await withDeadline(host.getWorldbook(name as never)),
        );
        entryCount += rawEntries.length;
        if (entryCount > WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries) {
          throw new TypeError('Worldbook entry limit exceeded');
        }
        worldbooks.push({
          name,
          entries: rawEntries.map(normalizeWorldbookEntry),
        });
      }
      const regexes = arrayOfUnknown(
        await withDeadline(host.getTavernRegexes({
          type: 'character',
          name: 'current',
        })),
      ).map(normalizeRegex);

      return captureSchema.parse({
        characterId,
        cardName,
        bindings,
        worldbooks,
        regexes,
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
