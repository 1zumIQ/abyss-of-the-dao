import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import {
  scriptEntrySchemaV1,
  type ScriptEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import { entryEnabledBadgeVariant } from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { ScriptEntryDetails } from '@daoyuan/release-presentation/ui/ScriptEntryDetails';
import { reviewSubmissionEntryApiPath } from '@daoyuan/review/ui/routes';
import { Badge } from '@daoyuan/ui/badge';

import { messages as modalMessages } from '../client/messages';
import { messages as detailMessages } from '../display/messages';
import type { ReviewEntryKind, ReviewEntryModalProps } from './behavior';
import { reviewEntryKindLabel } from './labels';

function ScriptEntryContent({
  entryId,
  script,
}: Readonly<{ entryId: string; script: ScriptEntryV1 }>) {
  const translateCopy = useTranslations(detailMessages);
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{script.name}</h3>
        <div className="c-review-section__badges">
          <Badge variant={entryEnabledBadgeVariant(script.enabled)}>
            {script.enabled ? translateCopy("worldbookentrycontent.enable") : translateCopy("worldbookentrycontent.disable")}
          </Badge>
        </div>
      </div>
      <ScriptEntryDetails fragmentIdPrefix={`review-entry-${entryId}-`} script={script} />
    </>
  );
}

function ScriptModal({
  onClose,
  raw,
  script,
  submissionId,
}: ReviewEntryModalProps & Readonly<{ script: ScriptEntryV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(modalMessages);
  return (
    <ModalEntryLayout
      ariaLabel={script.name}
      dialogClassName="c-workshop-modal"
      onRequestClose={onClose}
      resetKey={`review-modal:entry:${raw.entryId}`}
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <EntryModalSummaryHead kindLabel={reviewEntryKindLabel('script', locale)} title={script.name}>
          <div className="c-pub-entry-modal__badges">
            <Badge variant={entryEnabledBadgeVariant(script.enabled)}>
              {script.enabled ? translateCopy("entrysummarybadges.enable") : translateCopy("entrysummarybadges.disable")}
            </Badge>
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <ScriptEntryDetails fragmentIdPrefix={`review-modal-${raw.entryId}-`} script={script} />
      <div>
        <a
          href={reviewSubmissionEntryApiPath(submissionId, raw.entryId)}
          rel="noopener"
          target="_blank"
        >
          {translateCopy("entrymodalbody.openCompleteEntryJson")}</a>
      </div>
    </ModalEntryLayout>
  );
}

function parseScript(content: unknown): ScriptEntryV1 | null {
  const result = scriptEntrySchemaV1.safeParse(content);
  return result.success ? result.data : null;
}

export const scriptReviewKind: ReviewEntryKind = {
  detail(entry) {
    const script = parseScript(entry.content);
    return script === null ? null : <ScriptEntryContent entryId={entry.entryId} script={script} />;
  },
  modal(props) {
    const script = parseScript(props.raw.content);
    return script === null ? null : <ScriptModal {...props} script={script} />;
  },
};
