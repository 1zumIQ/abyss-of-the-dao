import { translate, type Locale } from '@daoyuan/i18n/core';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';

import type { WorkshopDraftUpdatePreview } from '@daoyuan/editor/authoring/domain';

import { validationLocatorPath } from '../../routes';
import { messages } from './messages';
import type { ReleaseChangeRow } from './release-changes';

type UpdatedEntry = WorkshopDraftUpdatePreview['entries'][number];

const OUTCOME_ROW = {
  'stays-on': { op: 'changed', key: () => 'updatechanges.staysOn' },
  'stays-off': { op: 'changed', key: () => 'updatechanges.staysOff' },
  removed: { op: 'removed', key: () => 'updatechanges.removed' },
  added: { op: 'added', key: ({ draftDefault }) => (draftDefault ? 'updatechanges.startsOn' : 'updatechanges.startsOff') },
} as const satisfies Record<UpdatedEntry['outcome'], {
  op: ReleaseChangeRow['op'];
  key: (entry: UpdatedEntry) => keyof (typeof messages)['en'];
}>;

/** The rows of an update preview. Each entry that the Draft still has links to its editor. */
export function updateChangeRows({ draftId, entries, overlaps, unchecked }: WorkshopDraftUpdatePreview, locale: Locale) {
  const entryHref = (entryId: string) => validationLocatorPath(draftId, {
    area: 'entries', target: { kind: 'entry', entryId }, pointer: '',
  });
  return {
    entries: entries.map((entry): ReleaseChangeRow => {
      const { op, key } = OUTCOME_ROW[entry.outcome];
      return {
        key: entry.entryId, op, label: entry.label, path: `/entries/${entry.entryId}`,
        value: translate(messages, locale, key(entry)),
        ...(op !== 'removed' && { href: entryHref(entry.entryId) }),
      };
    }),
    overlaps: overlaps.map(({ entryId, label, replacementId, replacementLabel, fields, sharedKeys }): ReleaseChangeRow => ({
      key: `${entryId}:${replacementId}`, op: 'changed', label, href: entryHref(entryId),
      path: `/entries/${entryId} · /entries/${replacementId}`,
      value: [
        ...(fields.includes('/content/worldbook/content') ? [translate(messages, locale, 'updatechanges.sameText', { value1: replacementLabel })] : []),
        ...(sharedKeys.length > 0
          ? [translate(messages, locale, 'updatechanges.sharedKeys', { value1: replacementLabel, value2: sharedKeys.join(', ') })]
          : []),
      ].join(' · '),
    })),
    unchecked: unchecked.map(({ entryId, target, reasons }): ReleaseChangeRow => ({
      key: entryId, op: 'changed', label: target.entryId, path: `/entries/${entryId}`, href: entryHref(entryId),
      value: reasons.map(({ code }) => presentFindingCode(code, locale)).join(' ') || translate(messages, locale, 'updatechanges.invalidRange'),
    })),
  };
}
