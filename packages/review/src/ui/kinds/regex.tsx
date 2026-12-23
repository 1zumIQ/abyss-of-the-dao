import { translate, type Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import {
  regexEntrySchemaV1,
  type RegexEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { formatDepthRange } from '@daoyuan/release-presentation/domain/format-depth-range';
import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import { entryEnabledBadgeVariant } from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { Badge } from '@daoyuan/ui/badge';

import { messages as modalMessages } from '../client/messages';
import { messages as detailMessages } from '../display/messages';
import type { ReviewEntryKind, ReviewEntryModalProps } from './behavior';
import { reviewEntryKindLabel } from './labels';

const PLACEMENT_LABEL_KEYS = {
  1: 'regexplacementlabels.userInput',
  2: 'regexplacementlabels.aiOutput',
  3: 'regexplacementlabels.quickCommand',
  5: 'regexplacementlabels.worldbook',
  6: 'regexplacementlabels.reasoningContent',
} as const satisfies Record<RegexEntryV1['placement'][number], string>;

/** What the script applies to, as the page and its modal both list it. */
function regexPlacements(regex: RegexEntryV1, locale: Locale): string {
  return regex.placement
    .map((placement) => translate(detailMessages, locale, PLACEMENT_LABEL_KEYS[placement]))
    .join(locale === 'zh' ? '、' : ', ');
}

function RegexEntryContent({
  regex,
}: Readonly<{ regex: RegexEntryV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(detailMessages);
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{regex.scriptName}</h3>
        <div className="c-review-section__badges">
          <Badge variant={entryEnabledBadgeVariant(!regex.disabled)}>
            {regex.disabled ? translateCopy("worldbookentrycontent.disable") : translateCopy("worldbookentrycontent.enable")}
          </Badge>
          {regex.runOnEdit ? <Badge variant="outline">{translateCopy("regexentrycontent.runWhileEditing")}</Badge> : null}
          {regex.markdownOnly ? <Badge variant="outline">{translateCopy("regexentrycontent.markdownOnly")}</Badge> : null}
          {regex.promptOnly ? <Badge variant="outline">{translateCopy("regexentrycontent.promptOnly")}</Badge> : null}
        </div>
      </div>

      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy("regexentrycontent.appliesTo")}</dt>
          <dd>
            {regexPlacements(regex, locale)}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("regexentrycontent.depthRange")}</dt>
          <dd>{formatDepthRange(regex, locale)}</dd>
        </div>
      </dl>

      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>{translateCopy("regexentrycontent.findRegex")}</h3>
        </div>
        <pre className="c-review-source"><code>{regex.findRegex}</code></pre>
      </div>
      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>{translateCopy("regexentrycontent.replaceWith")}</h3>
        </div>
        <pre className="c-review-source"><code>{regex.replaceString}</code></pre>
      </div>
    </>
  );
}

function RegexSettings({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(modalMessages);
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{translateCopy("entrysettings.detailedSettings")}</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy("regexsettings.appliesTo")}</dt>
          <dd>
            {regexPlacements(regex, locale)}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("regexsettings.depthRange")}</dt>
          <dd>{formatDepthRange(regex, locale)}</dd>
        </div>
      </dl>
    </details>
  );
}

function RegexModalContent({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  const translateCopy = useTranslations(modalMessages);
  return (
    <div className="c-pub-entry-detail">
      <div className="c-pub-entry-detail__field">
        <h2>{translateCopy("regexmodalcontent.findRegex")}</h2>
        <pre className="c-pub-content__source"><code>{regex.findRegex}</code></pre>
      </div>
      {regex.replaceString.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h2>{translateCopy("regexmodalcontent.replaceWith")}</h2>
          <pre className="c-pub-content__source"><code>{regex.replaceString}</code></pre>
        </div>
      ) : null}
      <RegexSettings regex={regex} />
    </div>
  );
}

function RegexModal({ onClose, raw, regex }: ReviewEntryModalProps & Readonly<{ regex: RegexEntryV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(modalMessages);
  return (
    <ModalEntryLayout
      ariaLabel={regex.scriptName}
      dialogClassName="c-workshop-modal"
      onRequestClose={onClose}
      resetKey={`review-modal:entry:${raw.entryId}`}
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <EntryModalSummaryHead kindLabel={reviewEntryKindLabel('regex', locale)} title={regex.scriptName}>
          <div className="c-pub-entry-modal__badges">
            <Badge variant={entryEnabledBadgeVariant(!regex.disabled)}>
              {regex.disabled ? translateCopy("entrysummarybadges.disable") : translateCopy("entrysummarybadges.enable")}
            </Badge>
            {regex.runOnEdit ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.runWhileEditing")}</Badge> : null}
            {regex.markdownOnly ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.markdownOnly")}</Badge> : null}
            {regex.promptOnly ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.promptOnly")}</Badge> : null}
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <RegexModalContent regex={regex} />
    </ModalEntryLayout>
  );
}

function parseRegex(content: unknown): RegexEntryV1 | null {
  const result = regexEntrySchemaV1.safeParse(content);
  return result.success ? result.data : null;
}

export const regexReviewKind: ReviewEntryKind = {
  detail(entry) {
    const regex = parseRegex(entry.content);
    return regex === null ? null : <RegexEntryContent regex={regex} />;
  },
  modal(props) {
    const regex = parseRegex(props.raw.content);
    return regex === null ? null : <RegexModal {...props} regex={regex} />;
  },
};
