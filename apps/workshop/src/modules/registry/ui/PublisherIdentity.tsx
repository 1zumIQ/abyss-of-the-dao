import Link from 'next/link';

import {
  publisherInitial,
  publisherPageRoute,
  type PublicPublisherSummaryV1,
} from '@/modules/registry/domain';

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
      <span className="c-publisher-identity c-publisher-identity--official">
        <span className="c-publisher-identity__avatar" aria-hidden="true">道</span>
        <span>
          <strong>道渊官方</strong>
          <small>Official release</small>
        </span>
      </span>
    );
  }

  const content = (
    <>
      <span className="c-publisher-identity__avatar" aria-hidden="true">
        {publisherInitial(publisher.currentDisplayName)}
      </span>
      <span>
        <strong>{publisher.currentDisplayName}</strong>
        <small>{publisher.publisherId}</small>
      </span>
    </>
  );

  return linked ? (
    <Link
      className="c-publisher-identity"
      href={publisherPageRoute(publisher.publisherId)}
    >
      {content}
    </Link>
  ) : (
    <span className="c-publisher-identity">{content}</span>
  );
}
