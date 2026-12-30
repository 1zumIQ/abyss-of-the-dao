import { scriptEntrySchemaV1, type ScriptEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { ScriptEntryBody, ScriptEntryModal } from '@daoyuan/release-presentation/ui/client/entry-preview/ScriptEntry';
import { DefaultSwitchBadge } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';

import type { ReviewEntryKind } from './behavior';
import { EntryHeading } from './EntryHeading';
import { ExactText } from './ExactText';

function parseScript(content: unknown): ScriptEntryV1 | null {
  const result = scriptEntrySchemaV1.safeParse(content);
  return result.success ? result.data : null;
}

export const scriptReviewKind: ReviewEntryKind = {
  patched(content, entryId) {
    const script = parseScript(content);
    return script === null ? null : (
      <>
        <EntryHeading name={script.name}><DefaultSwitchBadge on={script.enabled} /></EntryHeading>
        <ScriptEntryBody fragmentIdPrefix={`review-entry-${entryId}-`} script={script} />
        <ExactText of="notes" source={script.info} />
      </>
    );
  },
  modal({ frame, raw }) {
    const script = parseScript(raw.content);
    return script === null ? null : (
      <ScriptEntryModal
        {...frame}
        fragmentIdPrefix={`review-modal-${raw.entryId}-`}
        footer={<><ExactText of="notes" source={script.info} />{frame.footer}</>}
        script={script}
      />
    );
  },
};
