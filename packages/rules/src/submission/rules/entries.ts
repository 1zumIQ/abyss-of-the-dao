import 'server-only';

import { scopeRule } from '@daoyuan/rule-engine/engine';

import {
  authoringTavernInstallabilityBinding,
  characterNameRule as authoringCharacterNameRule,
  type AuthoringEntryFinding,
} from '@daoyuan/rules/entry';
import {
  jsonPointerFromPath,
} from '@daoyuan/rules/findings/locators';
import {
  type ValidationSnapshotDataV2,
} from '@daoyuan/domain/submission/validation-snapshot';

import { entryLocator, ruleFinding } from '../findings';

const snapshotEntryScope = {
  select: (snapshot: ValidationSnapshotDataV2) => (
    Object.entries(snapshot.draft.data.entries).map(([entryId, entry]) => ({
      input: entry,
      scope: entryId,
    }))
  ),
  mapFinding: (finding: AuthoringEntryFinding, entryId: string) => ruleFinding(
    finding.code,
    finding.message,
    entryLocator(entryId, jsonPointerFromPath(finding.path)),
  ),
};

export const characterNameRule = scopeRule(
  authoringCharacterNameRule,
  snapshotEntryScope,
);

export const tavernInstallabilityRule = scopeRule(
  authoringTavernInstallabilityBinding,
  snapshotEntryScope,
);
