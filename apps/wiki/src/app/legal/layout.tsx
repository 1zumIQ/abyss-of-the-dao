import { LegalHeader } from './_components/LegalHeader';
import type { ReactNode } from 'react';

import './legal.css';

export const dynamic = 'force-static';
export const revalidate = false;

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="c-legal-site">
      <LegalHeader />
      <main className="c-legal-site__main">{children}</main>
    </div>
  );
}
