import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';

import {
  AuthoringDashboardData,
} from '@daoyuan/editor/authoring/ui/dashboard/AuthoringDashboardData';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  loadAuthoringDashboardInitialState,
} from '../../../../_lib/authoring-dashboard-page';

export const dynamic = 'force-dynamic';
export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'metadata.creationCenter'),
    };
  }));
}

export default function AuthoringDashboardPage() {
  return runPromise(Effect.gen(function* () {
    const initial = assertWorkshopBrowserJsonSize(
      (yield* portStep(() => loadAuthoringDashboardInitialState())),
    );
    return <AuthoringDashboardData initial={initial} />;
  }));
}
