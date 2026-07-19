import Link from 'next/link';
import type { ReactNode } from 'react';

import styles from './administration.module.css';
import {
  cardManifestAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
} from './routes';

export function AdministrationPage({
  title,
  lead,
  children,
  showAdminLinks = true,
}: Readonly<{
  title: string;
  lead: string;
  children: ReactNode;
  showAdminLinks?: boolean;
}>) {
  return (
    <div className={styles.cAdministrationPage}>
      <header className={styles.cAdministrationHero}>
        <p className={styles.cAdministrationEyebrow}>Workshop Administration</p>
        <h1>{title}</h1>
        <p>{lead}</p>
        <nav aria-label="Workshop 管理导航" className={styles.cAdministrationNav}>
          <Link href={packageGovernanceRoute()}>内容治理</Link>
          {showAdminLinks ? (
            <>
              <Link href={publisherAdministrationListRoute()}>发布者治理</Link>
              <Link href={cardManifestAdministrationRoute()}>CardManifest</Link>
            </>
          ) : null}
          <Link href="/workshop/review">审核工作台</Link>
          <Link href="/workshop/dashboard">创作中心</Link>
        </nav>
      </header>
      <div className={styles.cAdministrationStack}>{children}</div>
    </div>
  );
}
