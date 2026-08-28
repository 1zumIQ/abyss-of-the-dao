'use client';

import type { ReactNode } from 'react';

export function ReviewNotice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p className="c-review-note">{children}</p>
  );
}
