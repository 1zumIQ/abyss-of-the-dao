'use client';

import { Check } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';

import type {
  MobileShellMenuRegistration,
  MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import {
  cardManifestAdministrationRoute,
  cleanupAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
} from '@/modules/administration/routes';
import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';
import {
  useWorkshopEmbedMode,
  type WorkshopEmbedMode,
} from '@/modules/shell/ui/useWorkshopEmbedMode';

export type AdministrationSection =
  | 'card-manifests'
  | 'cleanup'
  | 'packages'
  | 'publishers';

export type ManagementNavigationSection = 'review' | AdministrationSection;

export const workshopReviewPath = '/workshop/review' as Route;

export type ManagementNavigationDestination = Readonly<{
  section: ManagementNavigationSection;
  label: string;
  href: Route;
}>;

/**
 * 管理区与审核工作台共享的唯一导航来源:桌面分段控件与移动端顶栏菜单
 * 都由这份描述生成,避免两处链接各自维护。
 */
export const MANAGEMENT_NAVIGATION_DESTINATIONS: readonly ManagementNavigationDestination[] = [
  { section: 'review', label: '审核工作台', href: workshopReviewPath },
  { section: 'packages', label: '内容管理', href: packageGovernanceRoute() },
  { section: 'publishers', label: '发布者管理', href: publisherAdministrationListRoute() },
  { section: 'cleanup', label: '清理异常', href: cleanupAdministrationRoute() },
  { section: 'card-manifests', label: '卡片清单', href: cardManifestAdministrationRoute() },
];

function opensAdministrationInNewWindow(
  href: Route,
  embedMode: WorkshopEmbedMode,
): boolean {
  return embedMode === 'embed' && href.startsWith('/workshop/admin');
}

/**
 * 移动端顶栏菜单注册:统一 5 项管理导航,当前区块带勾选标记。
 * 嵌入模式(Tavern iframe)下管理区目的地经新窗口打开,与主导航规则一致。
 */
export function useManagementNavigationMenu(
  section: ManagementNavigationSection | undefined,
): MobileShellMenuRegistration {
  const router = useRouter();
  const embedMode = useWorkshopEmbedMode();

  const items = useMemo<readonly MobileShellMenuItem[]>(
    () => MANAGEMENT_NAVIGATION_DESTINATIONS.map((destination) => ({
      kind: 'action',
      key: destination.section,
      label: destination.label,
      trailing: section === destination.section ? <Check aria-hidden="true" /> : undefined,
      onSelect: () => {
        if (opensAdministrationInNewWindow(destination.href, embedMode)) {
          window.open(destination.href, '_blank', 'noopener,noreferrer');
        } else {
          router.push(destination.href);
        }
      },
    })),
    [embedMode, router, section],
  );

  return { label: '管理区导航与设置', items };
}

/** 桌面端管理区导航:分段控件渲染全部管理目的地,当前区以 aria-current 标记。 */
export function AdministrationTabs({
  section,
}: Readonly<{ section?: ManagementNavigationSection }>) {
  const embedMode = useWorkshopEmbedMode();

  return (
    <nav aria-label="管理区导航" className="c-admin-tabs">
      <div className="c-segmented" role="group">
        {MANAGEMENT_NAVIGATION_DESTINATIONS
          .map((destination) => {
            const openInNewWindow = opensAdministrationInNewWindow(
              destination.href,
              embedMode,
            );
            return (
              <WorkshopNavigationLink
                key={destination.section}
                aria-current={section === destination.section ? 'page' : undefined}
                className="c-segmented__item"
                href={destination.href}
                {...(openInNewWindow
                  ? { target: '_blank', rel: 'noopener noreferrer' }
                  : {})}
              >
                {destination.label}
                {openInNewWindow ? (
                  <span className="sr-only">（在新窗口打开）</span>
                ) : null}
              </WorkshopNavigationLink>
            );
          })}
      </div>
    </nav>
  );
}
