import {
  tavernRegexCardContent,
  tavernWorldbookCardContent,
  type WorkshopTavernObservableEntryV2,
} from '@daoyuan/domain/tavern';

import { isRecord, type LocalJsonObject } from './bounded-json';

/**
 * Projects the normalized Tavern API back into the legacy DYM body used by
 * package restore/edit payloads. Values that DYM cannot represent use one
 * canonical representation; current equality must compare V2 identities.
 */
export function projectWorkshopTavernObservableToCompatibilityContentV1(
  observable: WorkshopTavernObservableEntryV2,
): LocalJsonObject {
  if (observable.kind === 'regex') return tavernRegexCardContent(observable.content);

  const { content } = observable;
  return tavernWorldbookCardContent(content, {
    selective: content.strategy.type === 'selective',
    useGroupScoring: content.useGroupScoring === 'same_as_global' ? false : content.useGroupScoring,
  });
}

/**
 * The same field layout for showing a change between two observables. It keeps
 * the setting DYM cannot represent, so two different records never look equal.
 */
export function projectWorkshopTavernObservableToDistinctContent(
  observable: WorkshopTavernObservableEntryV2,
): LocalJsonObject {
  const content = projectWorkshopTavernObservableToCompatibilityContentV1(observable);
  if (observable.kind === 'regex') return content;
  return {
    ...content,
    extensions: {
      ...(isRecord(content.extensions) ? content.extensions : {}),
      use_group_scoring: observable.content.useGroupScoring,
    },
  };
}
