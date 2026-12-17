import { openingFortunes } from '../opening-fortunes';
import { z } from 'zod';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { getOpeningEffectiveSpiritRoot } from '@daoyuan/rules/opening';
import { type OpeningDraft } from '@daoyuan/domain/opening/draft';
import { readAbortReason } from '@daoyuan/tavern-runtime/host-operations';
import { jsonObjectSchema, openingMvuResultSchema } from '../persistence/contracts';
import { CreatorError } from '../i18n';

type JsonObject = z.infer<typeof jsonObjectSchema>;
type JsonValue = z.infer<ReturnType<typeof z.json>>;
export type OpeningMvuCommand = { type: 'set'; full_match: string; args: [string, string]; reason: string };
export type ValidateOpeningMvu = (variables: JsonObject, commands: OpeningMvuCommand[]) => Promise<void>;
const equal = (a: JsonValue, b: JsonValue) => canonicalizeJson(a) === canonicalizeJson(b);
// The variables were decoded as JSON once; reading them needs only a record check.
const object = (value: unknown): JsonObject | undefined => (
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
);
const read = (data: JsonObject, path: string[]): JsonValue | undefined =>
  path.reduce<JsonValue | undefined>((value, key) => {
    const parent = object(value);
    return parent && Object.hasOwn(parent, key) ? parent[key] : undefined;
  }, data);

/**
 * Same paths only. Native MVU Zod validates copies; no live message is changed
 * here. An ended opening stops before its next field's validation.
 */
export async function prepareOpeningMvu(input: unknown, draft: OpeningDraft, validate: ValidateOpeningMvu, signal: AbortSignal, coreVersion?: string) {
  const variables = jsonObjectSchema.parse(input);
  const parsed = jsonObjectSchema.safeParse(variables.stat_data);
  if (!parsed.success) throw new CreatorError('MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.');
  const statData = parsed.data;
  const skipped: string[] = [];
  const skip = (path: string[], reason: string) => { skipped.push(`${path.join('.')}: ${reason}; variable write skipped.`); };

  async function apply(path: string[], value: JsonValue, newEntry = false) {
    if (signal.aborted) throw readAbortReason(signal);
    const parent = path.slice(0, -1).reduce<JsonObject | undefined>((data, key) => data && object(data[key]), statData);
    const key = path.at(-1)!;
    if (!parent || (!newEntry && !Object.hasOwn(parent, key))) { skip(path, 'The current variables do not contain this field'); return; }
    const old = read(statData, path);
    const nullableCounter = old === null && key === '剩余次数' && value === 1;
    if (old !== undefined && !nullableCounter && (typeof old !== typeof value || Array.isArray(old) !== Array.isArray(value)
      || (old === null) !== (value === null))) { skip(path, 'The current field type does not match'); return; }
    if (old !== undefined && equal(old, value)) return;
    // Native validation mutates its candidate, so each field gets an isolated
    // copy. The tree was decoded as JSON once; copying it needs no new decode.
    const candidate: JsonObject = structuredClone({ ...variables, stat_data: statData });
    // Lodash bracket paths escape quotes and backslashes, leaving controls literal.
    const commandPath = path.map((part) => `["${part.replace(/\\/gu, '\\\\').replace(/"/gu, '\\"')}"]`).join('');
    const commands: OpeningMvuCommand[] = [{ type: 'set', full_match: `Opening settings ${path.join('.')}`,
      args: [commandPath, JSON.stringify(value)], reason: 'Opening character settings' }];
    await validate(candidate, commands);
    const accepted = object(candidate.stat_data);
    const result = accepted && read(accepted, path);
    if (commands.length || result === undefined) { skip(path, 'The current MVU schema rejected this value'); return; }
    if (newEntry) {
      if (!object(result)) { skip(path, 'The current MVU schema rejected this type'); return; }
    } else if (!equal(result, value)) {
      // Zod catch/coercion must not silently replace the user's requested value.
      skip(path, 'The current MVU schema rejected this value'); return;
    }
    set(path, result);
  }

  /** `statData` is this preparation's own copy, so an accepted value is set in place. */
  function set(path: string[], value: JsonValue) {
    const parent = path.slice(0, -1).reduce<JsonObject | undefined>((data, key) => data && object(data[key]), statData);
    // `apply` found this parent before validating; nothing else changes it meanwhile.
    if (!parent) throw new TypeError(`The MVU field parent ${path.slice(0, -1).join('.')} is not an object.`);
    Object.defineProperty(parent, path.at(-1)!, { value, enumerable: true, writable: true, configurable: true });
  }

  const p = draft.protagonist;
  for (const [key, value] of Object.entries({ 姓名: p.name, 性别: p.gender, 容貌: p.appearance,
    境界: p.realm, 灵根: getOpeningEffectiveSpiritRoot(draft) })) {
    if (value) await apply(['主角', key], value);
  }
  async function entry(path: string[], fields: Record<string, JsonValue | undefined>) {
    if (read(statData, path) === undefined) {
      // Let the actual schema create a new named record's defaults. We do not
      // invent an extension's shape or fill absent properties ourselves.
      await apply(path, {}, true);
      if (read(statData, path) === undefined) return;
    }
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && value !== '') await apply([...path, key], value);
    }
  }
  for (const technique of p.techniques) {
    await entry(['主角', '功法', technique.name], {
      描述: technique.description, 类型: technique.type, 境界: technique.realm, 熟练度: technique.proficiency,
    });
  }
  for (const fortune of openingFortunes(draft, coreVersion)) {
    const path = ['主角', '气运', fortune.name];
    await entry(path, { 效果: fortune.description });
    // The base 5.7 ZOD script omits this field. Preserve its one-use prose in all hosts.
    const counter = [...path, '剩余次数'];
    if (fortune.remaining !== undefined && read(statData, counter) !== undefined) {
      await apply(counter, fortune.remaining);
    }
  }
  for (const companion of draft.companions) {
    await entry(['道侣', companion.name], {
      性别: companion.gender, 种族: companion.race, 境界: companion.realm,
      性格: companion.personality, 外观: companion.appearance,
      神通: companion.abilities, 背景: companion.backstory,
    });
  }
  return openingMvuResultSchema.parse({ statData, skipped });
}
