import Link from 'next/link';

import {
  publisherInitial,
  publisherPageRoute,
} from '@/modules/registry/domain/presentation';
import type { PublicPublisherSummaryV1 } from '@/modules/registry/domain/contracts';

export interface PublisherIdentityProps {
  publisher: PublicPublisherSummaryV1 | null;
  linked?: boolean;
}

export function PublisherIdentity({
  publisher,
  linked = true,
}: PublisherIdentityProps) {
  if (!publisher) {
    return (
      <span className="c-pub-byline c-pub-byline--official">
        <span className="c-pub-byline__avatar" aria-hidden="true">道</span>
        <span className="c-pub-byline__text">
          <strong>道渊官方</strong>
          <small>官方发布</small>
        </span>
      </span>
    );
  }

  const content = (
    <>
      <span className="c-pub-byline__avatar" aria-hidden="true">
        {publisherInitial(publisher.currentDisplayName)}
      </span>
      <span className="c-pub-byline__text">
        <strong>{publisher.currentDisplayName}</strong>
        <small>{publisher.publisherId}</small>
      </span>
    </>
  );

  return linked ? (
    <Link
      className="c-pub-byline"
      href={publisherPageRoute(publisher.publisherId)}
    >
      {content}
    </Link>
  ) : (
    <span className="c-pub-byline">{content}</span>
  );
}
