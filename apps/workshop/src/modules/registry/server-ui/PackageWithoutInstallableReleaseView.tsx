import 'server-only';

import Link from 'next/link';

import type { PublicPublisherSummaryV1 } from '@/modules/registry/domain';
import { PageIntro } from '@/modules/shell/static-ui';

import {
  PackageTypeBadge,
  PublisherIdentity,
  RegistryBadge,
  ReleaseHistory,
  type ReleaseHistoryProps,
} from '@/modules/registry/ui';

export interface PackageWithoutInstallableReleaseViewProps {
  packageId: string;
  type: 'dlc' | 'mod';
  publisher: PublicPublisherSummaryV1 | null;
  history: ReleaseHistoryProps['history'];
}

export function PackageWithoutInstallableReleaseView({
  packageId,
  type,
  publisher,
  history,
}: PackageWithoutInstallableReleaseViewProps) {
  return (
    <div className="l-container l-stack l-stack--lg">
      <nav className="c-pub-breadcrumbs" aria-label="面包屑">
        <Link href="/workshop">公开目录</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{packageId}</span>
      </nav>

      <PageIntro
        title={packageId}
        description="这个 package 的正式版本均已撤回，当前没有可安装版本。"
      />

      <section className="c-panel c-pub-identity" aria-label="Package 信息">
        <div className="c-pub-identity__main">
          <div className="c-pub-identity__badges">
            <PackageTypeBadge type={type} />
            <RegistryBadge tone="secondary">没有可安装版本</RegistryBadge>
          </div>
          <code className="c-pub-identity__id c-truncate">{packageId}</code>
          <PublisherIdentity publisher={publisher} />
        </div>
      </section>

      <div className="c-pub-release__layout">
        <section className="c-empty" role="status">
          <h2 className="c-empty__title">没有可安装版本</h2>
          <p className="c-empty__description">
            版本历史仍可用于只读诊断，但所有已撤回版本都禁止新安装。
          </p>
        </section>
        <aside className="c-pub-release__sidebar">
          <ReleaseHistory
            history={history}
            selectedVersion={null}
            latestAvailableVersion={null}
          />
        </aside>
      </div>
    </div>
  );
}
