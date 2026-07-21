'use client';

import {
  formatBytes,
  type ConsumerReleaseContentV1,
  type ConsumerReleaseReadmePageV1,
} from '@/modules/registry/domain';
import { SafeReadme } from '@/modules/registry/ui';
import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';

export function ConsumerReleaseReadmeSection({
  onContinue,
  onNext,
  onPrevious,
  page,
  pending,
  readme,
  regionId,
  visitedOffsetCount,
}: Readonly<{
  onContinue(offset: number): void;
  onNext(): void;
  onPrevious(): void;
  page: ConsumerReleaseReadmePageV1 | null;
  pending: boolean;
  readme: ConsumerReleaseContentV1['readme'];
  regionId: string;
  visitedOffsetCount: number;
}>) {
  return (
    <section className="c-pub-content__section" aria-labelledby={`${regionId}-readme`}>
      <h3 id={`${regionId}-readme`}>版本说明</h3>
      {readme.preview === null ? (
        <p className="c-pub-note">作者没有为这个版本提供说明。</p>
      ) : page?.page ? (
        <ConsumerReleaseTextFragment
          caption={`Markdown 原文片段 · ${formatBytes(page.page.totalByteLength)}`}
          nextOffset={page.page.nextOffset}
          pending={pending}
          previousAvailable={visitedOffsetCount > 0}
          source={page.page.source}
          onPrevious={onPrevious}
          onNext={onNext}
        />
      ) : (
        <>
          <SafeReadme
            source={readme.preview}
            allowedImageUrls={readme.allowedImageUrls}
          />
          {readme.truncated ? (
            <button
              className="c-btn c-btn--ghost c-btn--sm"
              type="button"
              disabled={pending}
              onClick={() => onContinue(readme.preview?.length ?? 0)}
            >
              继续查看 Markdown 原文片段
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
