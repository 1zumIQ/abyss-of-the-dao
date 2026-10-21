import 'server-only';

import { scopeRule } from '@daoyuan/rule-engine/engine';

import {
  authoringTavernInstallabilityBinding,
  characterNameRule as authoringCharacterNameRule,
  type AuthoringEntryFinding,
} from '@/modules/content/domain/entry-rules';
import {
  jsonPointerFromPath,
  type ValidationSnapshotDataV2,
} from '@/modules/validation/domain';

import { entryLocator, ruleFinding } from '../rule-findings';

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
