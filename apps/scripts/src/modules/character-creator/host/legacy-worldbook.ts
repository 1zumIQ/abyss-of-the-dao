import { openingDraftSchema, createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { jsonObjectSchema, OPENING_OWNERSHIP_KEY, openingOwnershipCodec } from '../persistence/contracts';
import { createOpeningSettingEntries } from './opening-setting';
import { worldbookSchema, type OpeningWorldbook } from './tavern-adapter';

const prefix = '本聊天开局设定（人物事实）：\n';
const legacyFactsSchema = openingDraftSchema.pick({ protagonist: true, companions: true });

export function convertLegacyOpeningSetting(content: string) {
  if (!content.startsWith(prefix)) return null;
  let raw: unknown;
  try { raw = JSON.parse(content.slice(prefix.length)); } catch { return null; }
  const decoded = legacyFactsSchema.safeParse(raw);
  // Leave unfamiliar or user-extended JSON intact rather than dropping fields.
  if (!decoded.success || canonicalizeJson(decoded.data) !== canonicalizeJson(raw)) return null;
  return createOpeningSettingEntries({ ...createOpeningDraft('simple'), ...decoded.data });
}

/** Shipped JSON prose is durable user data. Convert only positively identified entries. */
export function convertLegacyOpeningWorldbook(input: unknown): { worldbook: OpeningWorldbook; converted: number } {
  const source = worldbookSchema.parse(input);
  const entries = { ...source.entries };
  const used = new Set(Object.values(entries).map((entry) => entry.uid));
  let nextUid = 0;
  let converted = 0;
  for (const [key, entry] of Object.entries(source.entries)) {
    if (typeof entry.content !== 'string' || !entry.content.startsWith(prefix)) continue;
    const extra = jsonObjectSchema.safeParse(entry.extra);
    const ownership = openingOwnershipCodec.safeDecode(extra.success ? extra.data[OPENING_OWNERSHIP_KEY] : undefined);
    if (!ownership.success) continue;
    const settings = convertLegacyOpeningSetting(entry.content);
    if (!settings) continue;
    for (const [index, setting] of settings.entries()) {
      if (index === 0) entries[key] = { ...entry, ...setting };
      else {
        while (used.has(nextUid) || Object.hasOwn(entries, String(nextUid))) nextUid += 1;
        const uid = nextUid; used.add(uid);
        entries[String(uid)] = { ...entry, uid, displayIndex: Object.keys(entries).length, ...setting };
      }
    }
    converted += 1;
  }
  return { worldbook: { ...source, entries }, converted };
}
