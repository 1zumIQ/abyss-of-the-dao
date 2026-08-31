import 'server-only';

import {
  inspectWorkshopDymodTavernInstallability,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';

import {
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
} from '@/modules/content/domain';
import { jsonPointerFromPath } from '@/modules/validation/domain';

import { defineValidationRule } from '../types';
import { entryLocator, ruleFinding } from './helpers';

export const tavernInstallabilityRule = defineValidationRule({
  ruleId: 'tavern.installability',
  ruleVersion: '1',
  target: 'entries',
  evaluate(snapshot) {
    return Object.entries(snapshot.draft.data.entries).flatMap(
      ([entryId, entry]) => {
        const parsed = entry.type === 'regex'
          ? regexEntrySchemaV1.safeParse(entry.content)
          : worldbookEntitySchemaV1.safeParse(entry.content);
        if (!parsed.success) return [];

        let findings: ReturnType<
          typeof inspectWorkshopDymodTavernInstallability
        >;
        let pathPrefix: readonly string[];
        if ('worldbook' in parsed.data) {
          findings = inspectWorkshopDymodTavernInstallability({
            kind: entry.type === 'character' ? 'character' : 'worldbook',
            content: parsed.data.worldbook,
          });
          pathPrefix = ['content', 'worldbook'];
        } else {
          findings = inspectWorkshopDymodTavernInstallability({
            kind: 'regex',
            content: parsed.data,
          });
          pathPrefix = ['content'];
        }
        return findings.map((finding) => ruleFinding(
          finding.code,
          finding.message,
          entryLocator(
            entryId,
            jsonPointerFromPath([...pathPrefix, ...finding.path]),
          ),
        ));
      },
    );
  },
});
