import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryUnion } from '@daoyuan/domain/entry-content';
import { WorkshopAuthoringEntryCommandSchemaVersion, withDerivedEntryFields } from '@daoyuan/editor/domain/entry-mutations';
import { updateDraftBasicBodySchemaV1, updateDraftRelationsBodySchemaV1 } from '@daoyuan/editor/domain/section-mutations';
import { parseTavernJsonImport, type TavernJsonImportExistingEntry } from '@daoyuan/editor/domain/tavern-json-import';
import type { WorkshopAuthoringProvision } from '@daoyuan/app-manifest/provisions';

/** Use Editor's native importer and normalization for every supported entry kind. */
export const workshopAuthoring = {
  prepareUpdate(section, value, expectedRevision) {
    const schema = section === 'basic' ? updateDraftBasicBodySchemaV1 : updateDraftRelationsBodySchemaV1;
    return schema.parse({ schemaVersion: 1, data: { ...(value as object), expectedRevision } });
  },
  prepareConversion(entry, targetType) {
    // Only additions convert; an entry read without an operation is one.
    return withDerivedEntryFields(workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft')
      .parse({ operation: 'add', ...(entry as object), type: targetType }));
  },
  prepareImport({ text, existingEntries }) {
    const preview = parseTavernJsonImport(text, {
      mode: 'append',
      existingEntries: existingEntries as readonly TavernJsonImportExistingEntry[],
      // The target server still enforces its script editing availability on writes.
      scriptEditingEnabled: true,
    });
    return {
      canImport: preview.canImport,
      format: preview.format,
      counts: preview.counts,
      issues: preview.issues,
      commandVersion: WorkshopAuthoringEntryCommandSchemaVersion,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entries: preview.entries.filter((entry) => entry.type === 'worldbook'),
      resources: preview.entries.flatMap((entry) => {
        if (entry.type === 'worldbook') return [];
        return [{
          resourceKind: entry.type,
          nativeJson: JSON.stringify(entry.type === 'regex'
            ? { ...entry.content, ...(entry.sourceId ? { id: entry.sourceId } : {}) }
            : { type: 'script', ...entry.content }),
        }];
      }),
    };
  },
} satisfies WorkshopAuthoringProvision;
