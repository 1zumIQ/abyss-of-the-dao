import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'DaoYuan Scripts',
  robots: { index: false, follow: false },
};

export default async function ScriptsRootLayout({ children }: { children: ReactNode }) {
  await connection();

  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
