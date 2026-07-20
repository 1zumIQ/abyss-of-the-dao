import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  cardManifestAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
} from './routes';

export type AdministrationSection = 'card-manifests' | 'packages' | 'publishers';

export function AdministrationPage({
  title,
  lead,
  section,
  children,
  showAdminLinks = true,
}: Readonly<{
  title: string;
  lead: string;
  section?: AdministrationSection;
  children: ReactNode;
  showAdminLinks?: boolean;
}>) {
  return (
    <div className="l-container l-stack l-stack--lg">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">{title}</h1>
          <p className="c-page-head__description">{lead}</p>
        </div>
        <div className="c-page-head__actions">
          <Button asChild variant="ghost">
            <Link href="/workshop/review">审核工作台</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/workshop/dashboard">创作中心</Link>
          </Button>
        </div>
      </header>
      <nav aria-label="管理区导航" className="c-admin-tabs">
        <div className="c-segmented" role="group">
          <Link
            aria-current={section === 'packages' ? 'page' : undefined}
            className="c-segmented__item"
            href={packageGovernanceRoute()}
          >
            内容治理
          </Link>
          {showAdminLinks ? (
            <>
              <Link
                aria-current={section === 'publishers' ? 'page' : undefined}
                className="c-segmented__item"
                href={publisherAdministrationListRoute()}
              >
                发布者治理
              </Link>
              <Link
                aria-current={section === 'card-manifests' ? 'page' : undefined}
                className="c-segmented__item"
                href={cardManifestAdministrationRoute()}
              >
                CardManifest
              </Link>
            </>
          ) : null}
        </div>
      </nav>
      {children}
    </div>
  );
}
