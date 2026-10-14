'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';

import type {
  ConsumerReleaseStyleDetailPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { formatBytes } from '@/modules/registry/domain/presentation';

import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';

export interface ConsumerReleaseStyleModalProps {
  detail: ConsumerReleaseStyleDetailPageV1;
  detailOffsetCount: number;
  pending: boolean;
  onClose(): void;
  onPrevious(): void;
  onNext(): void;
}

/** Single-column style preview without a media panel; the body is paginated source code. */
export function ConsumerReleaseStyleModal({
  detail,
  detailOffsetCount,
  onClose,
  onNext,
  onPrevious,
  pending,
}: ConsumerReleaseStyleModalProps) {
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
        <header className="c-workshop-modal__header">
          <span className="c-workshop-modal__badge">{t("styles")}</span>
          <h1 className="c-workshop-modal__title c-pub-style-modal__title">
            {detail.path}
          </h1>
        </header>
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
