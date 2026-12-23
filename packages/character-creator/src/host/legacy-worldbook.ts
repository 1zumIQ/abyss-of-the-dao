import { openingDraftSchema, createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { LEGACY_OPENING_SETTING_PREFIX, jsonObjectSchema, OPENING_OWNERSHIP_KEY, openingOwnershipCodec } from '../persistence/contracts';
import { createOpeningSettingEntries } from './opening-setting';
import { worldbookSchema, type OpeningWorldbook } from './tavern-adapter';

const legacyFactsSchema = openingDraftSchema.pick({ protagonist: true, companions: true });

export function convertLegacyOpeningSetting(content: string) {
  if (!content.startsWith(LEGACY_OPENING_SETTING_PREFIX)) return null;
  let raw: unknown;
  try { raw = JSON.parse(content.slice(LEGACY_OPENING_SETTING_PREFIX.length)); } catch { return null; }
  const decoded = legacyFactsSchema.safeParse(raw);
  // Leave unfamiliar or user-extended JSON intact rather than dropping fields.
  if (!decoded.success || !canonicalJsonEquals(decoded.data, raw)) return null;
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
    if (typeof entry.content !== 'string' || !entry.content.startsWith(LEGACY_OPENING_SETTING_PREFIX)) continue;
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
