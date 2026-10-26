import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';

import {
  AuthoringDashboardData,
} from '@daoyuan/editor/authoring/ui/dashboard/AuthoringDashboardData';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import {
  loadAuthoringDashboardInitialState,
} from '../../../../_lib/authoring-dashboard-page';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.creationCenter'),
  };
}

export default async function AuthoringDashboardPage() {
  const initial = assertWorkshopBrowserJsonSize(
    await loadAuthoringDashboardInitialState(),
  );
  return <AuthoringDashboardData initial={initial} />;
}
