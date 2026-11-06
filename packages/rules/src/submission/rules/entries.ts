import 'server-only';

import { scopeRule } from '@daoyuan/rule-engine/engine';

import {
  authoringTavernInstallabilityBinding,
  characterNameRule as authoringCharacterNameRule,
  characterAuthoringRule as authoringCharacterRule,
  scriptCodeRule as authoringScriptCodeRule,
  type AuthoringEntryFinding,
} from '@daoyuan/rules/entry';
import {
  jsonPointerFromPath,
} from '@daoyuan/rules/findings/locators';
import {
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { entryLocator, ruleFinding } from '../findings';

const snapshotEntryScope = {
  select: (snapshot: ValidationSnapshotDataV3) => (
    Object.entries(snapshot.draft.data.entries).map(([entryId, entry]) => ({
      input: entry,
      scope: entryId,
    }))
  ),
  mapFinding: (finding: AuthoringEntryFinding, entryId: string) => ruleFinding(
    finding.code,
    finding.message,
    entryLocator(entryId, jsonPointerFromPath(finding.path)),
    finding.textRange === undefined ? {} : { textRange: finding.textRange },
  ),
};

export const characterNameRule = scopeRule(
  authoringCharacterNameRule,
  snapshotEntryScope,
);

export const characterAuthoringRule = scopeRule(
  authoringCharacterRule,
  snapshotEntryScope,
);

export const tavernInstallabilityRule = scopeRule(
  authoringTavernInstallabilityBinding,
  snapshotEntryScope,
);

export const scriptCodeRule = scopeRule(
  authoringScriptCodeRule,
  snapshotEntryScope,
);
