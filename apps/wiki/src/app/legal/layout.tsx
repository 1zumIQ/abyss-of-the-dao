import type { ReactNode } from 'react';

import './legal.css';

const LEGAL_NAVIGATION = [
  { href: '/legal/terms', label: '用户协议' },
  { href: '/legal/privacy', label: '隐私政策' },
  { href: '/legal/disclaimer', label: '免责声明' },
] as const;

export const dynamic = 'force-static';
export const revalidate = false;

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="c-legal-site">
      <header className="c-legal-site__header">
        <div className="c-legal-site__header-inner">
          <a className="c-legal-site__brand" href="/">道渊 WIKI</a>
          <nav aria-label="法律文件">
            {LEGAL_NAVIGATION.map((item) => (
              <a key={item.href} href={item.href}>{item.label}</a>
            ))}
          </nav>
          <a className="c-legal-site__workshop" href="/workshop">进入 Workshop</a>
        </div>
      </header>
      <main className="c-legal-site__main">{children}</main>
    </div>
  );
}
