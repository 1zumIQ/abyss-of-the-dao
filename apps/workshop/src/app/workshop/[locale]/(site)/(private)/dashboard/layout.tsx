import type { ReactNode } from 'react';

import { WorkshopImageAdapterProvider } from '@/platform/image/client/provider';

import '@daoyuan/editor/authoring/ui/dashboard/dashboard.css';

export default function AuthoringDashboardLayout({ children }: { children: ReactNode }) {
  return <WorkshopImageAdapterProvider>{children}</WorkshopImageAdapterProvider>;
}
