'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { ModalEntryLayout } from '@daoyuan/modal/entry';

import type {
  ConsumerReleaseStyleDetailPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import { formatBytes } from '@daoyuan/release-presentation/domain/format-bytes';

import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import { ConsumerReleaseTextFragment } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseTextFragment';

interface StyleModalProps {
  detail: ConsumerReleaseStyleDetailPageV1;
  detailOffsetCount: number;
  pending: boolean;
  onClose(): void;
  onPrevious(): void;
  onNext(): void;
}

/** Single-column style preview without a media panel; the body is paginated source code. */
export function StyleModal({
  detail,
  detailOffsetCount,
  onClose,
  onNext,
  onPrevious,
  pending,
}: StyleModalProps) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <ModalEntryLayout
      ariaLabel={detail.path}
      resetKey={detail.path}
      onRequestClose={onClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <EntryModalSummaryHead
          kindLabel={t("styles")}
          title={detail.path}
          titleClassName="c-pub-style-modal__title"
        />
      )}
    >
      <ConsumerReleaseTextFragment
        caption={t("style_code_value", { value1: formatBytes(detail.page.totalByteLength, locale) })}
        nextOffset={detail.page.nextOffset}
        pending={pending}
        previousAvailable={detailOffsetCount > 1}
        source={detail.page.source}
        onPrevious={onPrevious}
        onNext={onNext}
      />
    </ModalEntryLayout>
  );
}
