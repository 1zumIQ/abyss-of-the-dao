import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import {
  regexEntrySchemaV1,
  type RegexEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { entryEnabledBadgeVariant } from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { Badge } from '@daoyuan/ui/badge';

import { messages as modalMessages } from '../client/messages';
import { messages as detailMessages } from '../display/messages';
import type { ReviewEntryKind, ReviewEntryModalProps } from './behavior';
import { reviewEntryKindLabel } from './labels';
import { ModalSummaryHead } from './modal-summary-head';

function formatDepthRange(
  minDepth: RegexEntryV1['minDepth'],
  maxDepth: RegexEntryV1['maxDepth'], locale: Locale = DEFAULT_LOCALE,
): string {
  const min = minDepth === null || minDepth < 0 ? translate(detailMessages, locale, "formatdepthrange.unlimited") : String(minDepth);
  const max = maxDepth === null ? translate(detailMessages, locale, "formatdepthrange.unlimited") : String(maxDepth);
  return `${min} ~ ${max}`;
}

function RegexEntryContent({
  regex,
}: Readonly<{ regex: RegexEntryV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(detailMessages);
  const regexPlacementLabels: Readonly<
  Record<RegexEntryV1['placement'][number], string>
> = {
  1: translateCopy("regexplacementlabels.userInput"),
  2: translateCopy("regexplacementlabels.aiOutput"),
  3: translateCopy("regexplacementlabels.quickCommand"),
  5: translateCopy("regexplacementlabels.worldbook"),
  6: translateCopy("regexplacementlabels.reasoningContent"),
};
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
            {regex.placement.map((placement) => regexPlacementLabels[placement])
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("regexentrycontent.depthRange")}</dt>
          <dd>{formatDepthRange(regex.minDepth, regex.maxDepth, locale)}</dd>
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
  const translateCopy = useTranslations(modalMessages);
  const regexPlacementLabels: Readonly<
    Record<RegexEntryV1['placement'][number], string>
  > = {
    1: translateCopy("regexsettings.userInput"),
    2: translateCopy("regexsettings.aiOutput"),
    3: translateCopy("regexsettings.quickCommand"),
    5: translateCopy("regexsettings.worldbook"),
    6: translateCopy("regexsettings.reasoningContent"),
  };
  const min = regex.minDepth === null || regex.minDepth < 0
    ? translateCopy("regexsettings.unlimited")
    : String(regex.minDepth);
  const max = regex.maxDepth === null ? translateCopy("regexsettings.unlimited") : String(regex.maxDepth);

  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{translateCopy("entrysettings.detailedSettings")}</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy("regexsettings.appliesTo")}</dt>
          <dd>
            {regex.placement
              .map((placement) => regexPlacementLabels[placement] ?? String(placement))
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("regexsettings.depthRange")}</dt>
          <dd>{min} ~ {max}</dd>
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
  const translateCopy = useTranslations(modalMessages);
  return (
    <ModalEntryLayout
      ariaLabel={regex.scriptName}
      dialogClassName="c-workshop-modal"
      onRequestClose={onClose}
      resetKey={`review-modal:entry:${raw.entryId}`}
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <ModalSummaryHead badge={translateCopy("reviewsubmissionmodal.regexScript")} title={regex.scriptName}>
          <div className="c-pub-entry-modal__badges">
            <Badge variant={entryEnabledBadgeVariant(!regex.disabled)}>
              {regex.disabled ? translateCopy("entrysummarybadges.disable") : translateCopy("entrysummarybadges.enable")}
            </Badge>
            {regex.runOnEdit ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.runWhileEditing")}</Badge> : null}
            {regex.markdownOnly ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.markdownOnly")}</Badge> : null}
            {regex.promptOnly ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.promptOnly")}</Badge> : null}
          </div>
        </ModalSummaryHead>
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
  label: reviewEntryKindLabel('regex'),
  detail(entry) {
    const regex = parseRegex(entry.content);
    return regex === null ? null : <RegexEntryContent regex={regex} />;
  },
  modal(props) {
    const regex = parseRegex(props.raw.content);
    return regex === null ? null : <RegexModal {...props} regex={regex} />;
  },
};
