import { workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import { scriptEntrySchemaV1, type ScriptEntryV1 } from '@daoyuan/domain/entry-content/kind-content';

import { describeSignedDocument, type RulesDraftEntry, type RulesEntryKind } from './behavior';

export const scriptRulesKind: RulesEntryKind<'script'> = {
  parseContent: (content) => scriptEntrySchemaV1.safeParse(content),
  // Native Tavern Helper scripts store every released field unchanged, so
  // the lossy Worldbook and Regex Tavern projections have no script analogue.
  tavernProjections: () => [],
  // A patched result passed the published body schema, which an authored body shares.
  patchedResultAsAddition: (content) => ({ type: 'script', operation: 'add', content }) as RulesDraftEntry<'script'>,
  signedDocument: {
    // Native script IDs are host locators, never part of the signed body.
    describe: describeSignedDocument((document: ScriptEntryV1) => ({
      defaultEnabled: workshopEntryDefaultEnabled({ type: 'script', content: document }),
      localId: null,
      imageUrls: [],
    })),
    localIdIssue: null,
    defaultEnabledMessage: 'Script defaultEnabled must be derived from enabled',
  },
};
