import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryContentSchemaAt,
  type WorkshopEntryContent,
} from '@daoyuan/domain/entry-content';
import {
  workshopEntryDefaultEnabled,
  workshopEntryLocalId,
  worldbookRecursionDisabled,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { entryTavernProjections } from './effective';

import {
  describeSignedDocument,
  type AuthoringEntryFinding,
  type RulesDraftEntry,
  type RulesEntryKind,
} from './behavior';

export const ENTRY_RECURSION_ACTIVATION_FINDING_CODE = 'entry_recursion_activation_enabled';

/**
 * A patched entity as the addition the entity hooks judge. Patched images may
 * keep the target's published URLs, which an authored body cannot hold; the
 * patched-content schema and the resource rules judge them, and the other
 * entity hooks never read images.
 */
export function entityPatchedResultAsAddition<Kind extends WorkshopEntityEntryKind>(
  kind: Kind,
  content: unknown,
): RulesDraftEntry<Kind> {
  return {
    type: kind,
    operation: 'add',
    content: { ...(content as Readonly<Record<string, unknown>>), images: [] },
  } as unknown as RulesDraftEntry<Kind>;
}

/**
 * Worldbook and Character entries share the entity body: one Worldbook entry
 * in Tavern, package images and Markdown content.
 */
export function entityRulesKind(
  kind: WorkshopEntityEntryKind,
): Omit<RulesEntryKind<WorkshopEntityEntryKind>, 'patchedResultAsAddition'> {
  const released = workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'released', kind);
  return {
    parseContent: (content) => released.safeParse(content),
    tavernProjections(entry) {
      const parsed = released.safeParse(entry.content);
      return parsed.success ? entryTavernProjections(kind, parsed.data) : [];
    },
    signedDocument: {
      describe: describeSignedDocument((document: WorkshopEntryContent<WorkshopEntityEntryKind>) => {
        const entry = { type: kind, content: document };
        return {
          defaultEnabled: workshopEntryDefaultEnabled(entry),
          localId: workshopEntryLocalId(entry),
          imageUrls: document.images.map((image) => image.url),
        };
      }),
      localIdIssue: {
        path: ['worldbook', 'id'],
        message: 'Worldbook numeric IDs must be unique across Worldbook and Character entries',
      },
      defaultEnabledMessage: 'Worldbook defaultEnabled must be derived from enabled',
    },
    recursionFindings(entry): readonly AuthoringEntryFinding[] {
      const { extensions } = entry.content.worldbook;
      if (!worldbookRecursionDisabled(extensions)) {
        return [{
          code: ENTRY_RECURSION_ACTIVATION_FINDING_CODE,
          message: 'Recursive activation is enabled for this entry. Review and confirm it.',
          path: [
            'content',
            'worldbook',
            'extensions',
            extensions.prevent_recursion !== true ? 'prevent_recursion' : 'exclude_recursion',
          ],
        }];
      }
      return [];
    },
  };
}
