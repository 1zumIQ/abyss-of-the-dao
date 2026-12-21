import {
  requireNativeWorkshopEntry,
  workshopEntryDefaultEnabled,
  workshopEntryLocalId,
} from '@daoyuan/domain/entry-content/facts';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import { entryTavernProjections } from './effective';

import { signedDocumentFacts, type RulesDraftEntry, type RulesEntryKind } from './behavior';

export const regexRulesKind: RulesEntryKind<'regex'> = {
  parseContent: (content) => regexEntrySchemaV1.safeParse(content),
  tavernProjections(entry) {
    // An invalid native body has no projection; a reference is a caller error.
    const parsed = regexEntrySchemaV1.safeParse(requireNativeWorkshopEntry(entry, 'Regex Tavern projection').content);
    return parsed.success ? entryTavernProjections('regex', parsed.data) : [];
  },
  // A patched result passed the published body schema, which an authored body shares.
  patchedResultAsAddition: (content) => ({ type: 'regex', operation: 'add', content }) as RulesDraftEntry<'regex'>,
  signedDocument: {
    ...signedDocumentFacts(
      () => regexEntrySchemaV1,
      (document) => {
        const entry = { type: 'regex' as const, content: document };
        return {
          defaultEnabled: workshopEntryDefaultEnabled(entry),
          localId: workshopEntryLocalId(entry),
          imageUrls: [],
        };
      },
    ),
    localIdIssue: { path: ['id'], message: 'Regex UUIDs must be unique within a release' },
    defaultEnabledMessage: 'Regex defaultEnabled must be derived from disabled',
  },
};
