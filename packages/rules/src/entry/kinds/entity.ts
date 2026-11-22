import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryContentSchemaAt } from '@daoyuan/domain/entry-content';
import {
  workshopEntryDefaultEnabled,
  workshopEntryLocalId,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { prepareWorkshopDymodTavernProjection } from '@daoyuan/rules/tavern-projection';

import type { AuthoringEntryFinding, RulesEntryKind } from './behavior';

export const ENTRY_RECURSION_ACTIVATION_FINDING_CODE = 'entry_recursion_activation_enabled';

/**
 * Worldbook and Character entries share the entity body: one Worldbook entry
 * in Tavern, package images and Markdown content.
 */
export function entityRulesKind(
  kind: WorkshopEntityEntryKind,
): RulesEntryKind<WorkshopEntityEntryKind> {
  const released = workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'released', kind);
  return {
    parseContent: (content) => released.safeParse(content),
    tavernProjections(entry) {
      const parsed = released.safeParse(entry.content);
      return parsed.success ? [{
        input: prepareWorkshopDymodTavernProjection({ kind, content: parsed.data.worldbook }),
        scope: ['content', 'worldbook'],
      }] : [];
    },
    signedDocument: {
      parse(document, version) {
        const parsed = workshopEntryContentSchemaAt(version, 'published', kind).safeParse(document);
        if (!parsed.success) return { success: false, issues: parsed.error.issues };
        const entry = { type: kind, content: parsed.data };
        return {
          success: true,
          defaultEnabled: workshopEntryDefaultEnabled(entry),
          localId: workshopEntryLocalId(entry),
          imageUrls: parsed.data.images.map((image) => image.url),
        };
      },
      localIdIssue: {
        path: ['worldbook', 'id'],
        message: 'Worldbook numeric IDs must be unique across Worldbook and Character entries',
      },
      defaultEnabledMessage: 'Worldbook defaultEnabled must be derived from enabled',
    },
    recursionFindings(entry): readonly AuthoringEntryFinding[] {
      const { exclude_recursion, prevent_recursion } = entry.content.worldbook.extensions;
      if (exclude_recursion !== true || prevent_recursion !== true) {
        return [{
          code: ENTRY_RECURSION_ACTIVATION_FINDING_CODE,
          message: 'Recursive activation is enabled for this entry. Review and confirm it.',
          path: [
            'content',
            'worldbook',
            'extensions',
            prevent_recursion !== true ? 'prevent_recursion' : 'exclude_recursion',
          ],
        }];
      }
      return [];
    },
  };
}
