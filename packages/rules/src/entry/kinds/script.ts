import { requireNativeWorkshopEntry, workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import { scriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';

import { signedDocumentFacts, type RulesDraftEntry, type RulesEntryKind } from './behavior';
import { analyzeTavernHelperScriptCode } from './script-code';

export const scriptRulesKind: RulesEntryKind<'script'> = {
  parseContent: (content) => scriptEntrySchemaV1.safeParse(content),
  // Native Tavern Helper scripts store every released field unchanged, so
  // the lossy Worldbook and Regex Tavern projections have no script analogue.
  tavernProjections: () => [],
  // A patched result passed the published body schema, which an authored body shares.
  patchedResultAsAddition: (content) => ({ type: 'script', operation: 'add', content }) as RulesDraftEntry<'script'>,
  signedDocument: {
    ...signedDocumentFacts(
      () => scriptEntrySchemaV1,
      (document) => {
        // Native script IDs are host locators, never part of the signed body.
        return {
          defaultEnabled: workshopEntryDefaultEnabled({ type: 'script', content: document }),
          localId: null,
          imageUrls: [],
        };
      },
    ),
    localIdIssue: null,
    defaultEnabledMessage: 'Script defaultEnabled must be derived from enabled',
  },
  /**
   * Advisory diagnostics for the inline module Tavern Helper embeds, including
   * syntax limitations and module-loading risks; these do not block publication.
   */
  codeFindings: (entry) => analyzeTavernHelperScriptCode(
    requireNativeWorkshopEntry(entry, 'Script code analysis').content.content,
  ).map((finding) => ({
    code: finding.code,
    message: finding.message,
    path: ['content', 'content'],
    textRange: finding.textRange,
  })),
};
