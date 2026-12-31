import { regexEntrySchemaV1, type RegexEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { RegexEntryBody, RegexEntryModal } from '@daoyuan/release-presentation/ui/client/entry-preview/RegexEntry';
import { DefaultSwitchBadge } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';

import type { ReviewEntryKind } from './behavior';
import { EntryHeading } from './EntryHeading';

function parseRegex(content: unknown): RegexEntryV1 | null {
  const result = regexEntrySchemaV1.safeParse(content);
  return result.success ? result.data : null;
}

export const regexReviewKind: ReviewEntryKind = {
  patched(content) {
    const regex = parseRegex(content);
    return regex === null ? null : (
      <>
        <EntryHeading name={regex.scriptName}><DefaultSwitchBadge on={!regex.disabled} /></EntryHeading>
        <RegexEntryBody regex={regex} />
      </>
    );
  },
  modal({ frame, raw }) {
    const regex = parseRegex(raw.content);
    return regex === null ? null : <RegexEntryModal {...frame} regex={regex} />;
  },
};
