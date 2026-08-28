'use client';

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

/** 样式预览模态:无媒体位的单列阅读布局,正文为分页代码原文。 */
export function ConsumerReleaseStyleModal({
  detail,
  detailOffsetCount,
  onClose,
  onNext,
  onPrevious,
  pending,
}: ConsumerReleaseStyleModalProps) {
  return (
    <ModalEntryLayout
      ariaLabel={detail.path}
      resetKey={detail.path}
      onRequestClose={onClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <header className="c-workshop-modal__header">
          <span className="c-workshop-modal__badge">样式</span>
          <h1 className="c-workshop-modal__title c-pub-style-modal__title">
            {detail.path}
          </h1>
        </header>
      )}
    >
      <ConsumerReleaseTextFragment
        caption={`样式代码，${formatBytes(detail.page.totalByteLength)}`}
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
