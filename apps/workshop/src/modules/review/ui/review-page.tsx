'use client';
import './review.css';
import '@/modules/registry/ui/registry.css';

import type { ReactNode } from 'react';

import { ManagementPage } from '@daoyuan/workshop-governance/administration/ui/administration-navigation';

type ReviewPageProps = Readonly<{
  title: string;
  lead: string;
  children?: ReactNode;
  busy?: boolean;
}>;

export function ReviewPage({ title, lead, children, busy = false }: ReviewPageProps) {
  return <ManagementPage busy={busy} lead={lead} section="review" title={title}>{children}</ManagementPage>;
}
