import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import type { ConsumerReleaseEntryDetailPageV1 } from '@daoyuan/registry/domain/release-document-presentation';
import {
  entryKindLabelForLocale,
  regexPlacementLabelsForLocale,
} from '@daoyuan/registry/domain/presentation';
import { registryMessages } from '@daoyuan/registry/messages';
import { entryEnabledBadgeVariant } from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { Badge } from '@daoyuan/ui/badge';

import type { RegistryEntryKind, RegistryEntrySourceModalProps } from './behavior';
import { EntryDetailSettings, EntryModalSummaryHead } from './modal-parts';
import { parseCompleteSource } from './source';

type MessageTranslator = (key: keyof typeof registryMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(registryMessages, DEFAULT_LOCALE, key, params);

type RegexEntry = ReturnType<typeof regexEntrySchemaV1.parse>;

function formatDepthRange(
  minDepth: RegexEntry['minDepth'],
  maxDepth: RegexEntry['maxDepth'], t: MessageTranslator = englishTranslation
): string {
  const min = minDepth === null || minDepth < 0 ? t("unlimited") : String(minDepth);
  const max = maxDepth === null ? t("unlimited") : String(maxDepth);
  return `${min} ~ ${max}`;
}

function RegexEntryModalContent({
  detail,
  regex,
}: Readonly<{
  detail: ConsumerReleaseEntryDetailPageV1;
  regex: RegexEntry;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <div className="c-pub-entry-detail">
      <div className="c-pub-entry-detail__field">
        <h2>{t("find_regex")}</h2>
        <pre className="c-pub-content__source"><code>{regex.findRegex}</code></pre>
      </div>
      {regex.replaceString.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h2>{t("replace_with")}</h2>
          <pre className="c-pub-content__source"><code>{regex.replaceString}</code></pre>
        </div>
      ) : null}
      <EntryDetailSettings entryId={detail.entryId}>
        <div className="c-facts__row">
          <dt>{t("applies_to")}</dt>
          <dd>
            {regex.placement
              .map((placement) => regexPlacementLabelsForLocale(locale)[placement] ?? String(placement))
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{t("depth_range")}</dt>
          <dd>{formatDepthRange(regex.minDepth, regex.maxDepth, t)}</dd>
        </div>
      </EntryDetailSettings>
    </div>
  );
}

function RegexSourceModal({
  detail,
  onClose,
  regex,
}: RegistryEntrySourceModalProps & Readonly<{ regex: RegexEntry }>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <ModalEntryLayout
      ariaLabel={regex.scriptName}
      resetKey={detail.entryId}
      onRequestClose={onClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <EntryModalSummaryHead
          kindLabel={entryKindLabelForLocale('regex', locale)}
          title={regex.scriptName}
        >
          <div className="c-pub-entry-modal__badges">
            <Badge variant={entryEnabledBadgeVariant(!regex.disabled)}>
              {regex.disabled ? t("deactivate") : t("enable")}
            </Badge>
            {regex.runOnEdit ? (
              <Badge variant="outline">{t("run_on_edit")}</Badge>
            ) : null}
            {regex.markdownOnly ? (
              <Badge variant="outline">{t("markdown_only")}</Badge>
            ) : null}
            {regex.promptOnly ? (
              <Badge variant="outline">{t("prompt_only")}</Badge>
            ) : null}
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <RegexEntryModalContent detail={detail} regex={regex} />
    </ModalEntryLayout>
  );
}

export const regexRegistryKind: RegistryEntryKind = {
  sourceModal(props) {
    const result = regexEntrySchemaV1.safeParse(parseCompleteSource(props.detail));
    return result.success ? <RegexSourceModal {...props} regex={result.data} /> : null;
  },
};
