import { Button } from '@daoyuan/ui/button';
import type { ReactNode } from 'react';

import { WorkshopNavigationLink } from '@/modules/shell/ui';

import {
  cardManifestAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
} from '@/modules/administration/routes';
import { WorkshopLandingPageIntro } from '@/modules/shell/ui';

export type AdministrationSection = 'card-manifests' | 'packages' | 'publishers';

export function AdministrationPage({
  title,
  lead,
  section,
  children,
}: Readonly<{
  title: string;
  lead: string;
  section?: AdministrationSection;
  children: ReactNode;
}>) {
  return (
    <div className="l-container l-stack l-stack--lg">
      <WorkshopLandingPageIntro
        title={title}
        description={lead}
        actions={
          <>
            <Button asChild variant="ghost">
              <WorkshopNavigationLink href="/workshop/review">
                审核工作台
              </WorkshopNavigationLink>
            </Button>
            <Button asChild variant="ghost">
              <WorkshopNavigationLink href="/workshop/dashboard">
                创作中心
              </WorkshopNavigationLink>
            </Button>
          </>
        }
      />
      <nav aria-label="管理区导航" className="c-admin-tabs">
        <div className="c-segmented" role="group">
          <WorkshopNavigationLink
            aria-current={section === 'packages' ? 'page' : undefined}
            className="c-segmented__item"
            href={packageGovernanceRoute()}
          >
            内容管理
          </WorkshopNavigationLink>
          <WorkshopNavigationLink
            aria-current={section === 'publishers' ? 'page' : undefined}
            className="c-segmented__item"
            href={publisherAdministrationListRoute()}
          >
            发布者管理
          </WorkshopNavigationLink>
          <WorkshopNavigationLink
            aria-current={section === 'card-manifests' ? 'page' : undefined}
            className="c-segmented__item"
            href={cardManifestAdministrationRoute()}
          >
            卡片清单
          </WorkshopNavigationLink>
        </div>
      </nav>
      {children}
    </div>
  );
}
